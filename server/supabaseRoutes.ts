import crypto from 'crypto';
import type express from 'express';
import { createClient, type SupabaseClient, type User } from '@supabase/supabase-js';
import {
  GatewaySchemaMissingError,
  buildMaskedGatewayStatus,
  maskSecretValue,
  probePaymentGatewayAuth,
  readScopeSecrets,
  resolvePaymentGatewayCredentials,
  resolvePlatformSmsCredentials,
  writeScopeSecrets,
  type StoredPaymentCredentials,
  type StoredPlatformSecrets,
} from './gatewayConfigStore';
import {
  sanitizeSenderId,
  syncAndAutoRegisterSchoolSenderId,
  validateArkeselSenderId,
} from './arkeselSenderService';
import {
  applyClassroomAction,
  authorizeAndGetClassroomRoom,
  buildParticipantList,
  buildRoomSyncPayload,
} from './classroomState';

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

let cachedAdminClient: { key: string; client: SupabaseClient; url: string } | null = null;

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
  const cacheKey = `${url}|${serviceKey.slice(-16)}`;
  if (cachedAdminClient && cachedAdminClient.key === cacheKey) {
    return { ok: true, client: cachedAdminClient.client, url: cachedAdminClient.url };
  }
  const client = createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  cachedAdminClient = { key: cacheKey, client, url };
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
  if (/^[235]\d{8}$/.test(cleaned)) return `+233${cleaned}`;
  return cleaned;
}

async function sendServerSms(params: {
  adminClient?: SupabaseClient;
  senderId?: string;
  recipient: string;
  message: string;
}): Promise<{
  status: 'delivered' | 'requires_credentials' | 'failed';
  detail: string;
  sandbox?: boolean;
  senderUsed?: string;
  recipient?: string;
}> {
  const creds = await resolvePlatformSmsCredentials(params.adminClient);
  const apiKey = creds.apiKey;
  const phone = normalizeSmsPhone(params.recipient);
  if (phone.length < 9 || phone.length > 16) {
    return {
      status: 'failed',
      detail: `Invalid recipient phone number: "${params.recipient || ''}". Use Ghana format (e.g. 0556804408 or +233556804408).`,
      recipient: phone,
    };
  }
  if (!apiKey) {
    return {
      status: 'requires_credentials',
      detail: 'Platform Arkesel SMS API Key is not configured yet in Super Admin → Gateways.',
      recipient: phone,
    };
  }
  const defaultEnvSender = sanitizeSenderId(creds.defaultSenderId);
  const rawSender =
    !params.senderId || (params.senderId.trim().toUpperCase() === 'EDUGAP' && defaultEnvSender)
      ? defaultEnvSender || params.senderId || 'EDUGAP'
      : params.senderId;
  const cleanSender = sanitizeSenderId(rawSender) || 'EDUGAP';
  const sandbox = creds.sandbox;

  const extractArkeselError = (data: Record<string, unknown>, httpStatus: number): string => {
    const direct = String(data.message || data.error || '').trim();
    if (direct) return direct;
    if (data.errors && typeof data.errors === 'object') {
      const flattened = Object.entries(data.errors as Record<string, unknown>)
        .map(([k, v]) => `${k}: ${Array.isArray(v) ? v.join(', ') : String(v)}`)
        .join('; ');
      if (flattened) return flattened;
    }
    return `Arkesel returned HTTP ${httpStatus}`;
  };

  const trySend = async (senderToUse: string, recipientToUse: string) => {
    const bodyPayload: Record<string, unknown> = {
      sender: senderToUse,
      message: params.message.slice(0, 918),
      recipients: [recipientToUse],
    };
    if (sandbox) bodyPayload.sandbox = true;
    const response = await fetch('https://sms.arkesel.com/api/v2/sms/send', {
      method: 'POST',
      headers: {
        'api-key': apiKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(bodyPayload),
      signal: typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
        ? AbortSignal.timeout(15000)
        : undefined,
    });
    const rawText = await response.text();
    let data: Record<string, unknown> = {};
    try {
      data = rawText ? (JSON.parse(rawText) as Record<string, unknown>) : {};
    } catch {
      data = { message: rawText.slice(0, 240) };
    }
    const apiStatus = String(data.status || '').toLowerCase();
    return {
      ok: response.ok && apiStatus !== 'error' && apiStatus !== 'fail' && apiStatus !== 'failed',
      httpStatus: response.status,
      senderUsed: senderToUse,
      recipientUsed: recipientToUse,
      data,
    };
  };

  try {
    const primaryAttempt = await trySend(cleanSender, phone);
    let finalAttempt = primaryAttempt;

    if (!finalAttempt.ok) {
      const msg = extractArkeselError(primaryAttempt.data, primaryAttempt.httpStatus).toLowerCase();

      // Retry digits-only format (233...) if Arkesel rejects the leading '+' format
      const digitsOnlyPhone = phone.replace(/^\+/, '');
      const isPhoneFormatErr =
        digitsOnlyPhone !== phone &&
        (msg.includes('recipient') || msg.includes('phone') || msg.includes('number') || msg.includes('msisdn'));
      if (isPhoneFormatErr) {
        const phoneRetry = await trySend(cleanSender, digitsOnlyPhone);
        if (phoneRetry.ok) {
          finalAttempt = phoneRetry;
        }
      }

      // Only retry with fallback sender IDs when Arkesel actually reports a sender ID issue —
      // and never overwrite the primary error if fallbacks also fail.
      if (!finalAttempt.ok) {
        const isSenderErr =
          msg.includes('sender') ||
          msg.includes('not registered') ||
          msg.includes('unapproved') ||
          msg.includes('not approved') ||
          msg.includes('not active');
        if (isSenderErr) {
          const fallbackCandidates = [defaultEnvSender, 'EDUGAP']
            .map((s) => sanitizeSenderId(s))
            .filter((s) => s.replace(/\s+/g, '').length >= 3 && s !== cleanSender);
          for (const fallbackSender of fallbackCandidates) {
            const retry = await trySend(fallbackSender, phone);
            if (retry.ok) {
              finalAttempt = retry;
              break;
            }
          }
        }
      }
    }

    if (!finalAttempt.ok) {
      const errText = extractArkeselError(primaryAttempt.data, primaryAttempt.httpStatus);
      return {
        status: 'failed',
        detail: `${errText} (Sender: "${cleanSender}", To: ${phone})`,
        sandbox,
        senderUsed: cleanSender,
        recipient: phone,
      };
    }

    const firstRow = Array.isArray(finalAttempt.data.data)
      ? (finalAttempt.data.data[0] as Record<string, unknown> | undefined)
      : undefined;
    const msgId = firstRow?.id ? String(firstRow.id) : '';
    if (sandbox) {
      return {
        status: 'delivered',
        sandbox: true,
        senderUsed: finalAttempt.senderUsed,
        recipient: finalAttempt.recipientUsed,
        detail:
          'Simulated in Sandbox Mode — no real text message was sent to the phone. Disable Arkesel Sandbox Mode in Gateways to deliver live SMS.',
      };
    }
    return {
      status: 'delivered',
      sandbox: false,
      senderUsed: finalAttempt.senderUsed,
      recipient: finalAttempt.recipientUsed,
      detail: `Accepted by Arkesel for ${finalAttempt.recipientUsed} via sender "${finalAttempt.senderUsed}"${
        msgId ? ` (ID: ${msgId})` : ''
      }.`,
    };
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : 'SMS dispatch error';
    return {
      status: 'failed',
      detail: `Could not reach Arkesel SMS API: ${errMsg}`,
      sandbox,
      senderUsed: cleanSender,
      recipient: phone,
    };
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

const ADMIN_INVITE_ROLES = new Set([
  'School Administrator',
  'School Proprietor',
  'Headteacher/Principal',
]);

const STAFF_INVITE_ROLES = new Set([
  'School Administrator',
  'School Proprietor',
  'Headteacher/Principal',
  'Teacher',
  'Class Teacher',
  'Departmental Head',
  'Accountant',
  'Bursar',
  'Financial Officer',
  'Account Officer',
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
  | 'existing_signup'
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
      detail: 'CEO of EduGap account retains its existing credentials.',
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

export type ServerPlatformStaffRole =
  | 'System Administrator'
  | 'Sales Manager'
  | 'Technical Support'
  | 'Hiring Officer';

export type ServerPlatformPermissionKey =
  | 'view_overview'
  | 'manage_applications'
  | 'view_schools'
  | 'manage_schools'
  | 'delete_schools'
  | 'manage_users'
  | 'manage_leads'
  | 'manage_packages'
  | 'manage_tickets'
  | 'manage_announcements'
  | 'manage_privacy'
  | 'manage_recruitment'
  | 'view_activities'
  | 'manage_gateways'
  | 'manage_migration'
  | 'manage_team';

export interface StoredPlatformTeamMember {
  userId: string;
  email: string;
  fullName: string;
  phone?: string;
  role: ServerPlatformStaffRole;
  permissions: ServerPlatformPermissionKey[];
  status: 'active' | 'suspended';
  notes?: string;
  createdByUid?: string;
  createdByEmail?: string;
  createdAt: string;
  updatedAt: string;
  lastLoginAt?: string;
}

const PLATFORM_TEAM_SCOPE = 'platform_team_registry';

const VALID_PLATFORM_STAFF_ROLES = new Set<ServerPlatformStaffRole>([
  'System Administrator',
  'Sales Manager',
  'Technical Support',
  'Hiring Officer',
]);

const ASSIGNABLE_PLATFORM_PERMS = new Set<ServerPlatformPermissionKey>([
  'view_overview',
  'manage_applications',
  'view_schools',
  'manage_schools',
  'delete_schools',
  'manage_users',
  'manage_leads',
  'manage_packages',
  'manage_tickets',
  'manage_announcements',
  'manage_privacy',
  'manage_recruitment',
  'view_activities',
]);

const ALL_PLATFORM_PERMS: ServerPlatformPermissionKey[] = [
  ...Array.from(ASSIGNABLE_PLATFORM_PERMS),
  'manage_gateways',
  'manage_migration',
  'manage_team',
];

function sanitizeServerPlatformPermissions(raw: unknown): ServerPlatformPermissionKey[] {
  if (!Array.isArray(raw)) return [];
  const out = new Set<ServerPlatformPermissionKey>();
  for (const item of raw) {
    const key = String(item || '').trim() as ServerPlatformPermissionKey;
    if (ASSIGNABLE_PLATFORM_PERMS.has(key)) out.add(key);
  }
  return Array.from(out);
}

async function readPlatformTeamMembers(adminClient: SupabaseClient): Promise<StoredPlatformTeamMember[]> {
  try {
    const stored = await readScopeSecrets<{ membersJson?: string }>(adminClient, PLATFORM_TEAM_SCOPE);
    if (!stored?.membersJson) return [];
    const parsed = JSON.parse(stored.membersJson);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((m) => m && typeof m === 'object' && m.userId && m.email)
      .map((m) => ({
        userId: String(m.userId),
        email: String(m.email).trim().toLowerCase(),
        fullName: String(m.fullName || '').trim(),
        phone: m.phone ? String(m.phone).trim() : undefined,
        role: VALID_PLATFORM_STAFF_ROLES.has(m.role) ? m.role : 'Technical Support',
        permissions: sanitizeServerPlatformPermissions(m.permissions),
        status: m.status === 'suspended' ? 'suspended' : 'active',
        notes: m.notes ? String(m.notes).trim() : undefined,
        createdByUid: m.createdByUid ? String(m.createdByUid) : undefined,
        createdByEmail: m.createdByEmail ? String(m.createdByEmail) : undefined,
        createdAt: String(m.createdAt || new Date().toISOString()),
        updatedAt: String(m.updatedAt || new Date().toISOString()),
        lastLoginAt: m.lastLoginAt ? String(m.lastLoginAt) : undefined,
      }));
  } catch {
    return [];
  }
}

async function writePlatformTeamMembers(
  adminClient: SupabaseClient,
  members: StoredPlatformTeamMember[],
  actorEmail: string
): Promise<void> {
  await writeScopeSecrets<{ membersJson: string }>(
    adminClient,
    PLATFORM_TEAM_SCOPE,
    { membersJson: JSON.stringify(members) },
    [],
    actorEmail || 'platform-owner'
  );
  invalidatePlatformAuthCache();
}

export interface AuthContext {
  user: User;
  isPlatformAdmin: boolean; // True ONLY for the single System Owner
  isPlatformStaff: boolean; // True for System Owner OR active hired team member
  platformRole: string;
  platformPermissions: ServerPlatformPermissionKey[];
  adminClient: SupabaseClient;
}

export function hasPlatformPermission(
  ctx: AuthContext,
  perm: ServerPlatformPermissionKey
): boolean {
  if (ctx.isPlatformAdmin) return true;
  if (!ctx.isPlatformStaff) return false;
  if (perm === 'manage_team' || perm === 'manage_gateways' || perm === 'manage_migration') {
    return false;
  }
  return ctx.platformPermissions.includes(perm);
}

const BEARER_USER_CACHE_TTL_MS = 25_000;
const BEARER_USER_CACHE_MAX = 400;
const PLATFORM_AUTH_META_TTL_MS = 20_000;

const bearerUserCache = new Map<string, { user: User; expiresAt: number }>();
let platformAuthMetaCache: {
  activeAdminIds: Set<string>;
  teamMembers: StoredPlatformTeamMember[];
  expiresAt: number;
} | null = null;

export function invalidatePlatformAuthCache(): void {
  platformAuthMetaCache = null;
}

export function invalidateBearerUserCache(targetUid?: string): void {
  if (!targetUid) {
    bearerUserCache.clear();
    return;
  }
  for (const [k, entry] of bearerUserCache.entries()) {
    if (entry.user.id === targetUid) {
      bearerUserCache.delete(k);
    }
  }
}

function readJwtExpMs(token: string): number {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return 0;
    const payloadJson = Buffer.from(parts[1], 'base64url').toString('utf8');
    const payload = JSON.parse(payloadJson) as { exp?: number };
    return typeof payload.exp === 'number' ? payload.exp * 1000 : 0;
  } catch {
    return 0;
  }
}

async function getPlatformAuthMeta(adminClient: SupabaseClient): Promise<{
  activeAdminIds: Set<string>;
  teamMembers: StoredPlatformTeamMember[];
}> {
  const now = Date.now();
  if (platformAuthMetaCache && platformAuthMetaCache.expiresAt > now) {
    return {
      activeAdminIds: platformAuthMetaCache.activeAdminIds,
      teamMembers: platformAuthMetaCache.teamMembers,
    };
  }
  const [{ data: activeAdmins }, teamMembers] = await Promise.all([
    adminClient
      .from('platform_admins')
      .select('user_id, status')
      .eq('status', 'active')
      .limit(5),
    readPlatformTeamMembers(adminClient),
  ]);
  const activeAdminIds = new Set<string>(
    (activeAdmins || []).map((row) => String(row.user_id)).filter(Boolean)
  );
  platformAuthMetaCache = {
    activeAdminIds,
    teamMembers,
    expiresAt: now + PLATFORM_AUTH_META_TTL_MS,
  };
  return { activeAdminIds, teamMembers };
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

  const now = Date.now();
  const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
  const cachedUserEntry = bearerUserCache.get(tokenHash);
  let verifiedUser: User | null =
    cachedUserEntry && cachedUserEntry.expiresAt > now ? cachedUserEntry.user : null;

  let authMetaPromise: Promise<{
    activeAdminIds: Set<string>;
    teamMembers: StoredPlatformTeamMember[];
  }> | null = null;

  if (!verifiedUser) {
    // Run platform metadata lookup in parallel with auth.getUser to shave a full RTT
    authMetaPromise = getPlatformAuthMeta(adminRes.client);
    const { data, error } = await adminRes.client.auth.getUser(token);
    if (error || !data.user) {
      bearerUserCache.delete(tokenHash);
      res.status(401).json({ error: error?.message || 'Invalid or expired Supabase session.' });
      return null;
    }
    verifiedUser = data.user;
    const jwtExpMs = readJwtExpMs(token);
    const cacheExpiry =
      jwtExpMs > now ? Math.min(now + BEARER_USER_CACHE_TTL_MS, jwtExpMs - 2_000) : now + 10_000;
    if (cacheExpiry > now) {
      if (bearerUserCache.size >= BEARER_USER_CACHE_MAX) {
        const oldestKey = bearerUserCache.keys().next().value;
        if (oldestKey) bearerUserCache.delete(oldestKey);
      }
      bearerUserCache.set(tokenHash, { user: verifiedUser, expiresAt: cacheExpiry });
    }
  }

  if (!verifiedUser.email_confirmed_at) {
    res.status(403).json({ error: 'Please verify your email address before continuing.' });
    return null;
  }

  const { activeAdminIds, teamMembers } = await (
    authMetaPromise || getPlatformAuthMeta(adminRes.client)
  );
  const email = (verifiedUser.email || '').toLowerCase();
  const isOwnerEmail = email === getPlatformOwnerEmail();
  const hasRegisteredOwner = activeAdminIds.size > 0;
  const matchesRegisteredOwner = activeAdminIds.has(verifiedUser.id);
  // Single-owner guarantee: if an owner is already registered in platform_admins, ONLY that user_id is owner.
  const isPlatformAdmin = hasRegisteredOwner ? matchesRegisteredOwner : isOwnerEmail;

  let isPlatformStaff = isPlatformAdmin;
  let platformRole = isPlatformAdmin ? 'Platform Super Admin' : '';
  let platformPermissions: ServerPlatformPermissionKey[] = isPlatformAdmin ? ALL_PLATFORM_PERMS : [];

  if (!isPlatformAdmin) {
    const matched = teamMembers.find(
      (m) => m.status === 'active' && (m.userId === verifiedUser!.id || m.email === email)
    );
    if (matched) {
      isPlatformStaff = true;
      platformRole = matched.role;
      platformPermissions = sanitizeServerPlatformPermissions(matched.permissions);
    }
  }

  return {
    user: verifiedUser,
    isPlatformAdmin,
    isPlatformStaff,
    platformRole,
    platformPermissions,
    adminClient: adminRes.client,
  };
}

export type ServerFeePool = 'academic' | 'bus' | 'feeding';

const SERVER_FEE_ADMIN_ROLES = new Set([
  'School Proprietor',
  'Headteacher/Principal',
  'School Administrator',
  'Assistant Administrator',
]);

const SERVER_FINANCE_OFFICER_ROLES = new Set([
  'Accountant',
  'Bursar',
  'Financial Officer',
  'Account Officer',
]);

const ALLOWED_FEE_CATEGORIES = new Set([
  'Tuition',
  'Admission',
  'Registration',
  'Examination',
  'ICT',
  'PTA',
  'Development',
  'Library',
  'Sports',
  'Feeding',
  'Transport',
  'Classes',
  'Boarding',
  'Uniform',
  'Other',
]);

function roundMoney2(n: number): number {
  return Math.round((Number.isFinite(n) ? n : 0) * 100) / 100;
}

function inferServerClassDeptHelper(className: string, schoolType?: string): string {
  const norm = String(className || '').trim().toLowerCase();
  if (/creche|nursery|kg\s*\d*|kindergarten|pre[- ]?school|playgroup|daycare|reception/.test(norm)) {
    return 'Pre School';
  }
  if (/\b(?:basic|primary|pry|grade|class|year|bs|b|p)\s*[123]\b/.test(norm) || /^(?:b|p)[123]$/.test(norm)) {
    return 'Lower Primary';
  }
  if (/\b(?:basic|primary|pry|grade|class|year|bs|b|p)\s*[456]\b/.test(norm) || /^(?:b|p)[456]$/.test(norm)) {
    return 'Upper Primary';
  }
  if (/jhs|junior\s*high|jss|\b(?:basic|bs|b)\s*[789]\b/.test(norm) || /^(?:jhs|b)[123789]$/.test(norm)) {
    return 'Junior High';
  }
  if (schoolType === 'Basic School' || schoolType === 'Primary School') return 'Lower Primary';
  if (schoolType === 'Nursery and Kindergarten') return 'Pre School';
  return 'General Studies';
}

function normServerDeptHelper(raw?: string): string {
  const c = String(raw || '').trim().toLowerCase();
  if (!c) return '';
  if (/pre[- ]?school|preschool|kindergarten|nursery|creche/.test(c)) return 'Pre School';
  if (/lower\s*primary/.test(c)) return 'Lower Primary';
  if (/upper\s*primary/.test(c)) return 'Upper Primary';
  if (/junior\s*high|jhs/.test(c)) return 'Junior High';
  return String(raw || '').trim();
}

export function resolveServerFeePool(categoryOrPool?: string, explicitPool?: string): ServerFeePool {
  if (explicitPool === 'bus' || explicitPool === 'feeding' || explicitPool === 'academic') {
    return explicitPool;
  }
  const cat = String(categoryOrPool || '').trim().toLowerCase();
  if (cat === 'transport' || cat === 'bus' || cat === 'bus fee') return 'bus';
  if (cat === 'feeding' || cat === 'canteen' || cat === 'feeding fee') return 'feeding';
  return 'academic';
}

export function resolveServerInvoiceFeePool(invData: Record<string, unknown>): ServerFeePool {
  const rawPool = String(invData.feePool || '');
  if (rawPool === 'bus' || rawPool === 'feeding' || rawPool === 'academic') {
    return rawPool;
  }
  const invNum = String(invData.invoiceNumber || '').toUpperCase();
  if (invNum.startsWith('BUS-')) return 'bus';
  if (invNum.startsWith('FEED-')) return 'feeding';
  const items = Array.isArray(invData.items) ? (invData.items as Record<string, unknown>[]) : [];
  if (items.length > 0) {
    const pools = new Set<ServerFeePool>(
      items.map((it) => {
        if (it.feePool === 'bus' || it.feePool === 'feeding' || it.feePool === 'academic') {
          return it.feePool;
        }
        if (it.category) return resolveServerFeePool(String(it.category));
        const lbl = String(it.label || '').toLowerCase();
        if (lbl.includes('bus fee') || lbl.includes('school bus') || lbl.includes('transport fee')) return 'bus';
        if (lbl.includes('feeding fee') || lbl.includes('canteen fee')) return 'feeding';
        return 'academic';
      })
    );
    if (pools.size === 1) return Array.from(pools)[0];
  }
  return 'academic';
}

function getSegregatedLedgerAccounts(pool: ServerFeePool, paymentMethod = 'Cash') {
  if (pool === 'bus') {
    return {
      cashCode: '1040',
      cashName: 'Bus Fee Dedicated Fund',
      receivableCode: '1240',
      receivableName: 'Bus Fee Receivable (Segregated)',
      incomeCode: '4040',
      incomeName: 'Bus & Transport Fee Income',
      expenseCode: '5040',
      expenseName: 'Bus & Fleet Operations Expense',
      invoicePrefix: 'BUS-INV',
      receiptPrefix: 'BUS',
      poolLabel: 'Bus Fee Fund (Segregated)',
    };
  }
  if (pool === 'feeding') {
    return {
      cashCode: '1050',
      cashName: 'Feeding Fee Dedicated Fund',
      receivableCode: '1250',
      receivableName: 'Feeding Fee Receivable (Segregated)',
      incomeCode: '4050',
      incomeName: 'Feeding & Canteen Fee Income',
      expenseCode: '5050',
      expenseName: 'School Feeding & Canteen Expense',
      invoicePrefix: 'FEED-INV',
      receiptPrefix: 'FEED',
      poolLabel: 'Feeding Fee Fund (Segregated)',
    };
  }
  const cashCode =
    paymentMethod === 'Cash' ? '1010' : paymentMethod === 'Bank Transfer' ? '1020' : '1030';
  const cashName =
    paymentMethod === 'Cash'
      ? 'Cash on Hand'
      : paymentMethod === 'Bank Transfer'
        ? 'School Bank Account'
        : 'Mobile Money Clearing (MoMo)';
  return {
    cashCode,
    cashName,
    receivableCode: '1200',
    receivableName: 'Accounts Receivable (Student Fees)',
    incomeCode: '4010',
    incomeName: 'Tuition & Academic Fee Income',
    expenseCode: '5020',
    expenseName: 'Utilities, Supplies & Operations',
    invoicePrefix: 'INV',
    receiptPrefix: 'RCPT',
    poolLabel: 'Academic School Fees Pool',
  };
}

async function ensureSegregatedCoaAccounts(adminClient: SupabaseClient, schoolId: string) {
  try {
    const { data: existing } = await adminClient
      .from('chart_of_accounts')
      .select('data')
      .eq('school_id', schoolId);
    const existingCodes = new Set(
      (existing || []).map((r) => String(((r.data || {}) as Record<string, unknown>).code || ''))
    );
    const required = [
      { code: '1040', name: 'Bus Fee Dedicated Fund', type: 'Asset' },
      { code: '1050', name: 'Feeding Fee Dedicated Fund', type: 'Asset' },
      { code: '1240', name: 'Bus Fee Receivable (Segregated)', type: 'Asset' },
      { code: '1250', name: 'Feeding Fee Receivable (Segregated)', type: 'Asset' },
      { code: '4040', name: 'Bus & Transport Fee Income', type: 'Income' },
      { code: '4050', name: 'Feeding & Canteen Fee Income', type: 'Income' },
      { code: '5040', name: 'Bus & Fleet Operations Expense', type: 'Expense' },
      { code: '5050', name: 'School Feeding & Canteen Expense', type: 'Expense' },
    ];
    const toInsert = required
      .filter((a) => !existingCodes.has(a.code))
      .map((a) => {
        const id = genId('coa');
        return {
          id,
          school_id: schoolId,
          data: { id, schoolId, ...a, balance: 0 },
        };
      });
    if (toInsert.length > 0) {
      await adminClient.from('chart_of_accounts').insert(toInsert);
    }
  } catch {
    // non-fatal if COA already exists
  }
}

function doesServerFeeApplyToStudent(params: {
  fee: Record<string, unknown>;
  student: Record<string, unknown>;
  classMap: Map<string, Record<string, unknown>>;
  schoolType?: string;
}): boolean {
  const { fee, student, classMap, schoolType } = params;
  const stuBoarding = String(student.boardingStatus || '');
  const feeBoarding = String(fee.boardingStatus || 'All');
  if (feeBoarding !== 'All' && stuBoarding && feeBoarding !== stuBoarding) {
    return false;
  }

  const stuClassId = String(student.classId || '');
  const targetClassIds = Array.from(
    new Set([
      ...(Array.isArray(fee.classIds) ? (fee.classIds as unknown[]).map(String) : []),
      ...(fee.classId ? [String(fee.classId)] : []),
    ].filter(Boolean))
  );
  const scopeType = String(fee.scopeType || '');
  if (scopeType === 'class' || targetClassIds.length > 0) {
    return Boolean(stuClassId && targetClassIds.includes(stuClassId));
  }

  if (scopeType === 'department' || fee.departmentName) {
    const targetDept = normServerDeptHelper(String(fee.departmentName || ''));
    if (!targetDept) return true;
    const clsData = stuClassId ? classMap.get(stuClassId) : undefined;
    if (!clsData) return false;
    const stuDept =
      normServerDeptHelper(String(clsData.department || '')) ||
      inferServerClassDeptHelper(String(clsData.name || ''), schoolType);
    return stuDept.toLowerCase() === targetDept.toLowerCase();
  }

  return true;
}

function getSchoolExpiryString(row: { data?: unknown }): string | undefined {
  const extra = row.data && typeof row.data === 'object' ? (row.data as Record<string, unknown>) : {};
  const raw = extra.subscriptionExpiresAt || extra.trialEndsAt;
  return raw ? String(raw).trim() : undefined;
}

function isSchoolSubscriptionExpired(row?: {
  subscription_status?: unknown;
  data?: unknown;
} | null): boolean {
  if (!row) return false;
  if (String(row.subscription_status || '').toLowerCase() === 'expired') return true;
  const raw = getSchoolExpiryString(row);
  if (!raw) return false;
  const endMs = /^\d{4}-\d{2}-\d{2}$/.test(raw)
    ? new Date(`${raw}T23:59:59.999Z`).getTime()
    : new Date(raw).getTime();
  if (!Number.isFinite(endMs)) return false;
  return endMs <= Date.now();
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
    .select('id, approved, subscription_status, owner_uid, data')
    .eq('id', schoolId)
    .maybeSingle();
  if (
    !sch ||
    sch.approved !== true ||
    sch.subscription_status === 'suspended' ||
    isSchoolSubscriptionExpired(sch)
  ) {
    return false;
  }
  if (sch.owner_uid && String(sch.owner_uid) === uid) {
    return true;
  }
  const { data: mem } = await client
    .from('school_members')
    .select('role, status')
    .eq('school_id', schoolId)
    .eq('uid', uid)
    .maybeSingle();
  if (!mem || mem.status !== 'active') return false;
  return SERVER_FEE_ADMIN_ROLES.has(String(mem.role));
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
    .select('id, approved, subscription_status, owner_uid, data')
    .eq('id', schoolId)
    .maybeSingle();
  if (
    !sch ||
    sch.approved !== true ||
    sch.subscription_status === 'suspended' ||
    isSchoolSubscriptionExpired(sch)
  ) {
    return { allowed: false };
  }
  const { data: mem } = await client
    .from('school_members')
    .select('role, status, linked_student_ids, employee_id')
    .eq('school_id', schoolId)
    .eq('uid', uid)
    .maybeSingle();
  if (!mem || mem.status !== 'active') {
    if (sch.owner_uid && String(sch.owner_uid) === uid) {
      return { allowed: true, role: 'School Proprietor', linkedStudentIds: [] };
    }
    return { allowed: false };
  }
  if (String(mem.role) === 'Non-Teaching Staff') {
    return { allowed: false, role: 'Non-Teaching Staff' };
  }
  return {
    allowed: true,
    role: String(mem.role),
    linkedStudentIds: Array.isArray(mem.linked_student_ids)
      ? (mem.linked_student_ids as unknown[]).map((v) => String(v))
      : [],
    employeeId: mem.employee_id ? String(mem.employee_id) : undefined,
  };
}

export async function verifyFeeAuthority(
  client: SupabaseClient,
  schoolId: string,
  uid: string,
  isPlatformAdmin: boolean
): Promise<{ allowed: boolean; role?: string }> {
  if (isPlatformAdmin) return { allowed: true, role: 'Platform Super Admin' };
  const [isAdmin, member] = await Promise.all([
    verifySchoolAdminAccess(client, schoolId, uid, isPlatformAdmin),
    verifySchoolMemberAccess(client, schoolId, uid, isPlatformAdmin),
  ]);
  if (isAdmin) {
    return { allowed: true, role: member.role || 'School Administrator' };
  }
  if (member.allowed && member.role && SERVER_FINANCE_OFFICER_ROLES.has(member.role)) {
    return { allowed: true, role: member.role };
  }
  return { allowed: false, role: member.role };
}

function mapSchoolRowToModel(row: Record<string, unknown>): Record<string, unknown> {
  const rawExtra = (row.data && typeof row.data === 'object' ? row.data : {}) as Record<string, unknown>;
  const { biometricSecretHash: _strippedHash, ...extra } = rawExtra;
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
    subscriptionExpired: isSchoolSubscriptionExpired(row),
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
  reopeningDate?: string,
  schoolType?: string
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

  const isBasicSchool = schoolType === 'Basic School';
  const basicStarterClasses = [
    { name: 'Nursery 1', department: 'Pre School' },
    { name: 'KG 1', department: 'Pre School' },
    { name: 'Basic 1', department: 'Lower Primary' },
    { name: 'Basic 4', department: 'Upper Primary' },
    { name: 'JHS 1', department: 'Junior High' },
  ];
  const defaultClasses = isBasicSchool
    ? basicStarterClasses
    : ['Basic 1', 'Basic 2', 'Basic 3', 'JHS 1'].map((name) => ({ name, department: '' }));

  const classesToSeed = defaultClasses.map((entry, idx) => {
    const id = genId('cls');
    return {
      id,
      school_id: schoolId,
      data: {
        id,
        schoolId,
        name: entry.name,
        ...(entry.department ? { department: entry.department } : {}),
        levelOrder: idx + 1,
        arms: ['A'],
        capacity: 40,
      },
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

  const defaultBasicDepartments = isBasicSchool
    ? [
        {
          id: 'dept_preschool',
          name: 'Pre School',
          shortCode: 'PRE',
          description: 'Creche, Nursery 1–2 & Kindergarten (KG 1–2)',
          order: 1,
        },
        {
          id: 'dept_lower_primary',
          name: 'Lower Primary',
          shortCode: 'LP',
          description: 'Basic 1 – Basic 3 (Primary 1–3)',
          order: 2,
        },
        {
          id: 'dept_upper_primary',
          name: 'Upper Primary',
          shortCode: 'UP',
          description: 'Basic 4 – Basic 6 (Primary 4–6)',
          order: 3,
        },
        {
          id: 'dept_junior_high',
          name: 'Junior High',
          shortCode: 'JHS',
          description: 'JHS 1 – JHS 3 (Basic 7–9)',
          order: 4,
        },
      ]
    : undefined;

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
        ...(defaultBasicDepartments && !Array.isArray(prevData.academicDepartments)
          ? { academicDepartments: defaultBasicDepartments }
          : {}),
      },
    })
    .eq('id', schoolId);

  return { ayId, termId };
}

export function registerSupabaseRoutes(
  app: express.Express,
  checkRateLimit: (key: string, maxRequests?: number, windowMs?: number) => boolean
) {
  const getReqIp = (req: express.Request): string =>
    String(req.headers['cf-connecting-ip'] || req.headers['x-forwarded-for'] || req.ip || 'unknown')
      .split(',')[0]
      .trim()
      .slice(0, 64);

  const safeSecretEqual = (provided: string, expected: string): boolean => {
    const a = crypto.createHash('sha256').update(provided, 'utf8').digest();
    const b = crypto.createHash('sha256').update(expected, 'utf8').digest();
    return crypto.timingSafeEqual(a, b);
  };

  // Strict per-IP failed-attempt lockout for /api/auth/owner-verify (5 failures / 15 min -> 15 min block)
  const ownerVerifyFailMap = new Map<string, { count: number; firstAt: number; lockedUntil: number }>();
  const OWNER_FAIL_WINDOW_MS = 15 * 60 * 1000;
  const OWNER_LOCKOUT_MS = 15 * 60 * 1000;
  const OWNER_MAX_FAILURES = 5;

  const readJwtAalClaim = (req: express.Request): string => {
    const authHeader = String(req.headers.authorization || '');
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const parts = token.split('.');
    if (parts.length !== 3) return '';
    try {
      const normalized = parts[1].replace(/-/g, '+').replace(/_/g, '/');
      const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
      const decoded = JSON.parse(Buffer.from(padded, 'base64').toString('utf8')) as { aal?: string };
      return String(decoded.aal || '');
    } catch {
      return '';
    }
  };

  app.get('/api/supabase/status', async (_req, res) => {
    const url = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').trim();
    const anon = (process.env.VITE_SUPABASE_ANON_KEY || '').trim();
    const service = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
    const ownerAccessCodeRequired = Boolean((process.env.OWNER_ACCESS_CODE || '').trim());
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
    }

    res.json({
      configured: Boolean(url && service),
      clientConfigured: Boolean((process.env.VITE_SUPABASE_URL || '').trim() && anon),
      serverConfigured: Boolean(url && service),
      schemaReady,
      ownerAccountExists,
      ownerAccessCodeRequired,
    });
  });

  // Single-Owner Lockout Guard: check whether owner initialization is still permitted
  app.post('/api/auth/owner-init-check', async (req, res) => {
    const ip = getReqIp(req);
    if (!checkRateLimit(`owner_init:${ip}`, 10, 60000)) {
      return res.status(429).json({ allowed: false, error: 'Too many requests. Please wait and try again.' });
    }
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
        error: 'Owner account initialization is permanently disabled.',
      });
    }
    const requiredAccessCode = (process.env.OWNER_ACCESS_CODE || '').trim();
    const providedAccessCode = String(req.body?.accessCode || '').trim();
    if (requiredAccessCode && (!providedAccessCode || !safeSecretEqual(providedAccessCode, requiredAccessCode))) {
      return res.status(403).json({
        allowed: false,
        ownerAccountExists: false,
        error: 'Owner account initialization is restricted.',
      });
    }
    if (requestedEmail && requestedEmail !== expectedOwnerEmail) {
      return res.status(403).json({
        allowed: false,
        ownerAccountExists: false,
        error: 'Owner account initialization is restricted.',
      });
    }
    return res.json({ allowed: true, ownerAccountExists: false });
  });

  // SMS OTP verification helpers (stored encrypted in RLS-locked gateway_secrets table)
  const getOtpScopeId = (normalizedPhone: string) =>
    `sms_otp:${crypto.createHash('sha256').update(normalizedPhone).digest('hex').slice(0, 32)}`;

  const hashOtpCode = (normalizedPhone: string, cleanEmail: string, otp: string) => {
    const secret =
      (process.env.GATEWAY_ENCRYPTION_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim() ||
      crypto.randomBytes(32).toString('hex');
    return crypto
      .createHmac('sha256', `edugap:sms_otp:v1:${secret}`)
      .update(`${normalizedPhone}|${cleanEmail}|${otp}`)
      .digest('hex');
  };

  const maskPhoneForUi = (normalizedPhone: string) => {
    if (normalizedPhone.length <= 6) return '••••';
    return `${normalizedPhone.slice(0, 5)}••••${normalizedPhone.slice(-3)}`;
  };

  // Send 6-digit SMS OTP for account signup (requires Security, Acknowledgement & Agreement acceptance)
  app.post('/api/auth/sms-otp/send', async (req, res) => {
    const ip = getReqIp(req);
    if (!checkRateLimit(`sms_otp_send:${ip}`, 8, 60000)) {
      return res.status(429).json({ error: 'Too many verification code requests. Please wait a minute and try again.' });
    }
    const adminRes = getSupabaseAdminClient();
    if (!adminRes.ok || !adminRes.client) {
      return res.status(412).json({ error: adminRes.error || 'Supabase server not configured.' });
    }
    const adminClient = adminRes.client;
    const body = (req.body || {}) as {
      fullName?: string;
      email?: string;
      phone?: string;
      password?: string;
      agreementAccepted?: boolean;
      agreementTitle?: string;
    };

    if (body.agreementAccepted !== true) {
      return res.status(400).json({
        error: 'You must read and accept the Security, Acknowledgement & Agreement Note before requesting a verification code.',
      });
    }

    const cleanName = String(body.fullName || '').trim();
    const cleanEmail = String(body.email || '').trim().toLowerCase();
    const rawPhone = String(body.phone || '').trim();
    const normalizedPhone = normalizeSmsPhone(rawPhone);
    const password = String(body.password || '');

    if (cleanName.length < 2) {
      return res.status(400).json({ error: 'Please enter your full name.' });
    }
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return res.status(400).json({ error: 'Please enter a valid email address.' });
    }
    if (cleanEmail === getPlatformOwnerEmail()) {
      return res.status(403).json({ error: 'This email address is reserved for the CEO of EduGap. Use CEO Sign-In.' });
    }
    if (normalizedPhone.length < 9 || normalizedPhone.length > 16) {
      return res.status(400).json({ error: 'Please enter a valid phone number (e.g. 0556804408 or +233556804408).' });
    }
    if (password.length < 6) {
      return res.status(400).json({ error: 'Password must be at least 6 characters long.' });
    }

    try {
      // Avoid wasting SMS credits when account already exists
      const { data: existingProf } = await adminClient
        .from('users_profile')
        .select('uid')
        .ilike('email', cleanEmail)
        .maybeSingle();
      if (existingProf?.uid) {
        return res.status(409).json({
          error: `An account with ${cleanEmail} already exists. Switch to "Sign In" or use "Reset Password".`,
        });
      }

      const scopeId = getOtpScopeId(normalizedPhone);
      const now = Date.now();
      const existing = await readScopeSecrets<{
        sentAt?: number;
        windowStart?: number;
        sendCount?: number;
      }>(adminClient, scopeId);

      const lastSentAt = Number(existing.sentAt || 0);
      if (lastSentAt && now - lastSentAt < 60_000) {
        const waitSecs = Math.max(1, Math.ceil((60_000 - (now - lastSentAt)) / 1000));
        return res.status(429).json({
          error: `Please wait ${waitSecs} seconds before requesting another SMS verification code.`,
        });
      }

      const windowStart = Number(existing.windowStart || 0);
      const inSameHour = windowStart > 0 && now - windowStart < 60 * 60 * 1000;
      const sendCount = inSameHour ? Number(existing.sendCount || 0) : 0;
      if (sendCount >= 5) {
        return res.status(429).json({
          error: 'Hourly SMS OTP limit reached for this phone number. Please try again later.',
        });
      }

      const otp = String(crypto.randomInt(100000, 1000000));
      const otpHash = hashOtpCode(normalizedPhone, cleanEmail, otp);
      const expiresAt = now + 10 * 60 * 1000;

      await writeScopeSecrets(
        adminClient,
        scopeId,
        {
          otpHash,
          email: cleanEmail,
          phone: normalizedPhone,
          fullName: cleanName.slice(0, 120),
          agreementTitle: String(body.agreementTitle || 'EDUGAP Security, Acknowledgement & Agreement Note').slice(0, 160),
          expiresAt: String(expiresAt),
          sentAt: String(now),
          windowStart: String(inSameHour ? windowStart : now),
          sendCount: String(sendCount + 1),
          attempts: '0',
          consumed: false,
        },
        [],
        'sms-otp-system'
      );

      const smsRes = await sendServerSms({
        adminClient,
        recipient: normalizedPhone,
        message: `EDUGAP Verification Code: ${otp}. Enter this 6-digit code to verify your account. Expires in 10 minutes. Do not share this code.`,
      });

      if (smsRes.status !== 'delivered') {
        // Remove challenge if SMS could not be sent so the user isn't blocked by cooldown
        await adminClient.from('gateway_secrets').delete().eq('scope_id', scopeId);
        return res.status(502).json({
          error: smsRes.detail || 'Could not send SMS verification code via Arkesel.',
        });
      }

      return res.json({
        ok: true,
        phoneMasked: maskPhoneForUi(normalizedPhone),
        expiresInSeconds: 600,
        cooldownSeconds: 60,
        sandbox: Boolean(smsRes.sandbox),
        detail: smsRes.detail,
      });
    } catch (err) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to send SMS verification code right now.',
      });
    }
  });

  // Verify 6-digit SMS OTP and create confirmed Supabase account (no email verification required)
  app.post('/api/auth/sms-otp/verify-signup', async (req, res) => {
    const ip = getReqIp(req);
    if (!checkRateLimit(`sms_otp_verify:${ip}`, 15, 60000)) {
      return res.status(429).json({ error: 'Too many verification attempts. Please wait a minute and try again.' });
    }
    const adminRes = getSupabaseAdminClient();
    if (!adminRes.ok || !adminRes.client) {
      return res.status(412).json({ error: adminRes.error || 'Supabase server not configured.' });
    }
    const adminClient = adminRes.client;
    const body = (req.body || {}) as {
      fullName?: string;
      email?: string;
      phone?: string;
      password?: string;
      otp?: string;
      agreementAccepted?: boolean;
      agreementTitle?: string;
    };

    if (body.agreementAccepted !== true) {
      return res.status(400).json({
        error: 'You must read and accept the Security, Acknowledgement & Agreement Note before creating an account.',
      });
    }

    const cleanName = String(body.fullName || '').trim();
    const cleanEmail = String(body.email || '').trim().toLowerCase();
    const normalizedPhone = normalizeSmsPhone(String(body.phone || '').trim());
    const password = String(body.password || '');
    const otp = String(body.otp || '').replace(/\D/g, '');

    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return res.status(400).json({ error: 'Please enter a valid email address.' });
    }
    if (cleanEmail === getPlatformOwnerEmail()) {
      return res.status(403).json({ error: 'This email address is reserved for the CEO of EduGap.' });
    }
    if (normalizedPhone.length < 9 || normalizedPhone.length > 16) {
      return res.status(400).json({ error: 'Please enter a valid phone number.' });
    }
    if (password.length < 6) {
      return res.status(400).json({ error: 'Password must be at least 6 characters long.' });
    }
    if (!/^\d{6}$/.test(otp)) {
      return res.status(400).json({ error: 'Enter the 6-digit verification code sent to your phone.' });
    }

    try {
      const scopeId = getOtpScopeId(normalizedPhone);
      const record = await readScopeSecrets<{
        otpHash?: string;
        email?: string;
        phone?: string;
        fullName?: string;
        agreementTitle?: string;
        expiresAt?: string;
        attempts?: string;
        consumed?: boolean;
      }>(adminClient, scopeId);

      if (!record.otpHash || record.consumed) {
        return res.status(400).json({ error: 'No active SMS verification code found. Click "Send Code" first.' });
      }

      const expiresAt = Number(record.expiresAt || 0);
      if (!expiresAt || Date.now() > expiresAt) {
        await adminClient.from('gateway_secrets').delete().eq('scope_id', scopeId);
        return res.status(400).json({ error: 'Verification code expired. Please request a new SMS code.' });
      }

      if (record.email !== cleanEmail || record.phone !== normalizedPhone) {
        return res.status(400).json({
          error: 'Email or phone number changed after sending the code. Request a new SMS verification code.',
        });
      }

      const attempts = Number(record.attempts || 0);
      if (attempts >= 5) {
        await adminClient.from('gateway_secrets').delete().eq('scope_id', scopeId);
        return res.status(429).json({
          error: 'Too many incorrect code attempts. Please request a new SMS verification code.',
        });
      }

      const expectedHash = hashOtpCode(normalizedPhone, cleanEmail, otp);
      const matches = safeSecretEqual(expectedHash, record.otpHash);
      if (!matches) {
        const nextAttempts = attempts + 1;
        if (nextAttempts >= 5) {
          await adminClient.from('gateway_secrets').delete().eq('scope_id', scopeId);
          return res.status(429).json({
            error: 'Too many incorrect code attempts. Please request a new SMS verification code.',
          });
        }
        await writeScopeSecrets(
          adminClient,
          scopeId,
          { ...record, attempts: String(nextAttempts) },
          [],
          'sms-otp-system'
        );
        return res.status(400).json({
          error: `Incorrect verification code. ${5 - nextAttempts} attempt(s) remaining.`,
        });
      }

      // Consume/delete OTP before account creation to prevent replay attacks
      await adminClient.from('gateway_secrets').delete().eq('scope_id', scopeId);

      const finalName = cleanName || record.fullName || cleanEmail.split('@')[0];
      const nowIso = new Date().toISOString();
      const agreementTitle =
        String(body.agreementTitle || record.agreementTitle || 'EDUGAP Security, Acknowledgement & Agreement Note').slice(0, 160);

      const { data: created, error: createErr } = await adminClient.auth.admin.createUser({
        email: cleanEmail,
        password,
        phone: normalizedPhone,
        email_confirm: true,
        phone_confirm: true,
        user_metadata: {
          displayName: finalName,
          phone: normalizedPhone,
          phoneVerified: true,
          verificationMethod: 'sms_otp',
          agreementAcceptedAt: nowIso,
          agreementTitle,
        },
      });

      if (createErr || !created?.user?.id) {
        const msg = createErr?.message || 'Unable to create account.';
        if (msg.toLowerCase().includes('already') || msg.toLowerCase().includes('exists')) {
          return res.status(409).json({
            error: `An account with ${cleanEmail} already exists. Switch to "Sign In" or use "Reset Password".`,
          });
        }
        return res.status(400).json({ error: msg });
      }

      const newUid = created.user.id;
      await adminClient.from('users_profile').upsert({
        uid: newUid,
        email: cleanEmail,
        display_name: finalName,
        role: 'Unassigned',
        school_id: '',
        status: 'active',
        updated_at: nowIso,
      });

      await adminClient
        .from('platform_activities')
        .insert({
          id: genId('act'),
          actor_uid: newUid,
          actor_email: cleanEmail,
          action: 'USER_AGREEMENT_AND_SMS_OTP_VERIFIED',
          target_type: 'user',
          target_id: newUid,
          summary: `${finalName} accepted "${agreementTitle}" and verified phone ${maskPhoneForUi(normalizedPhone)} via SMS OTP.`,
        })
        .then(() => null, () => null);

      return res.json({
        ok: true,
        uid: newUid,
        email: cleanEmail,
        phone: normalizedPhone,
      });
    } catch (err) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to verify SMS code right now.',
      });
    }
  });

  // SMS OTP Password Reset helpers (isolated scope from signup OTP)
  const getResetOtpScopeId = (cleanEmail: string, phoneKey9: string) =>
    `sms_pw_reset:${crypto.createHash('sha256').update(`${cleanEmail}|${phoneKey9}`).digest('hex').slice(0, 32)}`;

  const hashResetOtpCode = (cleanEmail: string, phoneKey9: string, otp: string) => {
    const secret =
      (process.env.GATEWAY_ENCRYPTION_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim() ||
      crypto.randomBytes(32).toString('hex');
    return crypto
      .createHmac('sha256', `edugap:sms_pw_reset:v1:${secret}`)
      .update(`${cleanEmail}|${phoneKey9}|${otp}`)
      .digest('hex');
  };

  // Send 6-digit SMS OTP for password reset (strictly matches a registered phone on the account)
  app.post('/api/auth/password-reset/sms/send', async (req, res) => {
    const ip = getReqIp(req);
    if (!checkRateLimit(`sms_pw_reset_send:${ip}`, 8, 60000)) {
      return res.status(429).json({ error: 'Too many password reset requests. Please wait a minute and try again.' });
    }
    const adminRes = getSupabaseAdminClient();
    if (!adminRes.ok || !adminRes.client) {
      return res.status(412).json({ error: adminRes.error || 'Supabase server not configured.' });
    }
    const adminClient = adminRes.client;
    const body = (req.body || {}) as { email?: string; phone?: string };
    const cleanEmail = String(body.email || '').trim().toLowerCase();
    const normalizedPhone = normalizeSmsPhone(String(body.phone || '').trim());
    const phoneKey9 = normalizedPhone.slice(-9);

    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return res.status(400).json({ error: 'Please enter a valid account email address.' });
    }
    if (normalizedPhone.length < 9 || normalizedPhone.length > 16) {
      return res.status(400).json({ error: 'Please enter a valid registered phone number (e.g. 0556804408 or +233556804408).' });
    }

    const genericSuccess = {
      ok: true,
      phoneMasked: maskPhoneForUi(normalizedPhone),
      expiresInSeconds: 600,
      cooldownSeconds: 60,
      message: 'If an account matches that email and registered phone number, a 6-digit reset code has been sent via SMS.',
    };

    try {
      const scopeId = getResetOtpScopeId(cleanEmail, phoneKey9);
      const now = Date.now();
      const existing = await readScopeSecrets<{
        sentAt?: string;
        windowStart?: string;
        sendCount?: string;
      }>(adminClient, scopeId);

      const lastSentAt = Number(existing.sentAt || 0);
      if (lastSentAt && now - lastSentAt < 60_000) {
        const waitSecs = Math.max(1, Math.ceil((60_000 - (now - lastSentAt)) / 1000));
        return res.status(429).json({
          error: `Please wait ${waitSecs} seconds before requesting another SMS reset code.`,
        });
      }

      const windowStart = Number(existing.windowStart || 0);
      const inSameHour = windowStart > 0 && now - windowStart < 60 * 60 * 1000;
      const sendCount = inSameHour ? Number(existing.sendCount || 0) : 0;
      if (sendCount >= 5) {
        return res.status(429).json({
          error: 'Hourly SMS reset limit reached. Please try again later or use Email Verification.',
        });
      }

      const { data: prof } = await adminClient
        .from('users_profile')
        .select('uid, email, school_id, role')
        .ilike('email', cleanEmail)
        .maybeSingle();

      if (!prof?.uid) {
        return res.json(genericSuccess);
      }

      // Gather all authoritative phone numbers linked to this account
      const candidateRawPhones: string[] = [];
      try {
        const authRes = await adminClient.auth.admin.getUserById(String(prof.uid));
        const au = authRes.data?.user;
        if (au?.phone) candidateRawPhones.push(String(au.phone));
        const meta = (au?.user_metadata && typeof au.user_metadata === 'object' ? au.user_metadata : {}) as Record<string, unknown>;
        if (typeof meta.phone === 'string') candidateRawPhones.push(meta.phone);
      } catch {
        // Ignore auth lookup errors and rely on DB records
      }

      const { data: memberRows } = await adminClient
        .from('school_members')
        .select('school_id, phone, linked_student_ids')
        .eq('uid', prof.uid);
      const schoolIds = new Set<string>();
      const linkedStudentIds: string[] = [];
      if (prof.school_id) schoolIds.add(String(prof.school_id));
      for (const m of memberRows || []) {
        if (m.school_id) schoolIds.add(String(m.school_id));
        if (m.phone) candidateRawPhones.push(String(m.phone));
        if (Array.isArray(m.linked_student_ids)) {
          for (const sid of m.linked_student_ids) {
            if (sid) linkedStudentIds.push(String(sid));
          }
        }
      }

      if (schoolIds.size > 0) {
        const schoolIdList = Array.from(schoolIds);
        const { data: empRows } = await adminClient
          .from('employees')
          .select('data')
          .in('school_id', schoolIdList)
          .ilike('email', cleanEmail);
        for (const emp of empRows || []) {
          const ed = (emp.data && typeof emp.data === 'object' ? emp.data : {}) as Record<string, unknown>;
          if (typeof ed.phone === 'string') candidateRawPhones.push(ed.phone);
          if (typeof ed.contactPhone === 'string') candidateRawPhones.push(ed.contactPhone);
        }

        const { data: schRows } = await adminClient
          .from('schools')
          .select('phone, data')
          .in('id', schoolIdList);
        for (const sch of schRows || []) {
          const sd = (sch.data && typeof sch.data === 'object' ? sch.data : {}) as Record<string, unknown>;
          const adminEmailMatch =
            String(sd.adminEmail || '').trim().toLowerCase() === cleanEmail ||
            String(sd.email || '').trim().toLowerCase() === cleanEmail ||
            String(sd.ownerEmail || '').trim().toLowerCase() === cleanEmail;
          if (adminEmailMatch) {
            if (typeof sch.phone === 'string') candidateRawPhones.push(sch.phone);
            if (typeof sd.phone === 'string') candidateRawPhones.push(sd.phone);
            if (typeof sd.adminPhone === 'string') candidateRawPhones.push(sd.adminPhone);
          }
        }
      }

      if (linkedStudentIds.length > 0) {
        const { data: stuRows } = await adminClient
          .from('students')
          .select('data')
          .in('id', linkedStudentIds.slice(0, 20));
        for (const stu of stuRows || []) {
          const sd = (stu.data && typeof stu.data === 'object' ? stu.data : {}) as Record<string, unknown>;
          if (typeof sd.guardianPhone === 'string') candidateRawPhones.push(sd.guardianPhone);
          if (typeof sd.fatherPhone === 'string') candidateRawPhones.push(sd.fatherPhone);
          if (typeof sd.motherPhone === 'string') candidateRawPhones.push(sd.motherPhone);
          if (typeof sd.emergencyContactPhone === 'string') candidateRawPhones.push(sd.emergencyContactPhone);
          if (Array.isArray(sd.extraGuardians)) {
            for (const g of sd.extraGuardians as Array<{ phone?: string }>) {
              if (g?.phone) candidateRawPhones.push(String(g.phone));
            }
          }
        }
      }

      if (cleanEmail === getPlatformOwnerEmail()) {
        const { data: cfg } = await adminClient
          .from('platform_config')
          .select('pricing_rules')
          .eq('id', 'global')
          .maybeSingle();
        const rules = (cfg?.pricing_rules && typeof cfg.pricing_rules === 'object' ? cfg.pricing_rules : {}) as Record<string, unknown>;
        if (typeof rules.ownerPhone === 'string') candidateRawPhones.push(rules.ownerPhone);
        if (typeof rules.ownerWhatsAppPhone === 'string') candidateRawPhones.push(rules.ownerWhatsAppPhone);
      }

      const candidateKeys = new Set(
        candidateRawPhones
          .map((p) => normalizeSmsPhone(p).slice(-9))
          .filter((k) => k.length >= 9)
      );

      if (!candidateKeys.has(phoneKey9)) {
        // Non-enumerating response: never disclose whether email/phone matched
        return res.json(genericSuccess);
      }

      const otp = String(crypto.randomInt(100000, 1000000));
      const otpHash = hashResetOtpCode(cleanEmail, phoneKey9, otp);
      const expiresAt = now + 10 * 60 * 1000;

      await writeScopeSecrets(
        adminClient,
        scopeId,
        {
          otpHash,
          uid: String(prof.uid),
          email: cleanEmail,
          phoneKey9,
          expiresAt: String(expiresAt),
          sentAt: String(now),
          windowStart: String(inSameHour ? windowStart : now),
          sendCount: String(sendCount + 1),
          attempts: '0',
        },
        [],
        'sms-pw-reset-system'
      );

      const smsRes = await sendServerSms({
        adminClient,
        recipient: normalizedPhone,
        message: `EDUGAP Password Reset Code: ${otp}. Enter this 6-digit code to reset your password. Expires in 10 minutes. If you did not request this, ignore this message.`,
      });

      if (smsRes.status !== 'delivered') {
        await adminClient.from('gateway_secrets').delete().eq('scope_id', scopeId);
        return res.status(502).json({
          error: smsRes.detail || 'Could not deliver SMS reset code via Arkesel. Try Email Verification instead.',
        });
      }

      return res.json({
        ...genericSuccess,
        sandbox: Boolean(smsRes.sandbox),
      });
    } catch (err) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to send SMS password reset code right now.',
      });
    }
  });

  // Verify 6-digit SMS OTP and update user password securely on the server
  app.post('/api/auth/password-reset/sms/verify', async (req, res) => {
    const ip = getReqIp(req);
    if (!checkRateLimit(`sms_pw_reset_verify:${ip}`, 15, 60000)) {
      return res.status(429).json({ error: 'Too many verification attempts. Please wait a minute and try again.' });
    }
    const adminRes = getSupabaseAdminClient();
    if (!adminRes.ok || !adminRes.client) {
      return res.status(412).json({ error: adminRes.error || 'Supabase server not configured.' });
    }
    const adminClient = adminRes.client;
    const body = (req.body || {}) as {
      email?: string;
      phone?: string;
      otp?: string;
      newPassword?: string;
    };

    const cleanEmail = String(body.email || '').trim().toLowerCase();
    const normalizedPhone = normalizeSmsPhone(String(body.phone || '').trim());
    const phoneKey9 = normalizedPhone.slice(-9);
    const otp = String(body.otp || '').replace(/\D/g, '');
    const newPassword = String(body.newPassword || '');

    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return res.status(400).json({ error: 'Please enter a valid account email address.' });
    }
    if (normalizedPhone.length < 9 || normalizedPhone.length > 16) {
      return res.status(400).json({ error: 'Please enter your registered phone number.' });
    }
    if (!/^\d{6}$/.test(otp)) {
      return res.status(400).json({ error: 'Enter the 6-digit verification code sent to your phone.' });
    }
    if (newPassword.length < 6) {
      return res.status(400).json({ error: 'New password must be at least 6 characters long.' });
    }
    if (newPassword.length > 128) {
      return res.status(400).json({ error: 'Password is too long.' });
    }

    try {
      const scopeId = getResetOtpScopeId(cleanEmail, phoneKey9);
      const record = await readScopeSecrets<{
        otpHash?: string;
        uid?: string;
        email?: string;
        phoneKey9?: string;
        expiresAt?: string;
        attempts?: string;
      }>(adminClient, scopeId);

      if (!record.otpHash || !record.uid) {
        return res.status(400).json({ error: 'Invalid or expired reset code. Request a new SMS code.' });
      }

      const expiresAt = Number(record.expiresAt || 0);
      if (!expiresAt || Date.now() > expiresAt) {
        await adminClient.from('gateway_secrets').delete().eq('scope_id', scopeId);
        return res.status(400).json({ error: 'Verification code expired. Please request a new SMS reset code.' });
      }

      if (record.email !== cleanEmail || record.phoneKey9 !== phoneKey9) {
        return res.status(400).json({ error: 'Email or phone number does not match the active reset code.' });
      }

      const attempts = Number(record.attempts || 0);
      if (attempts >= 5) {
        await adminClient.from('gateway_secrets').delete().eq('scope_id', scopeId);
        return res.status(429).json({
          error: 'Too many incorrect code attempts. Please request a new SMS reset code.',
        });
      }

      const expectedHash = hashResetOtpCode(cleanEmail, phoneKey9, otp);
      if (!safeSecretEqual(expectedHash, record.otpHash)) {
        const nextAttempts = attempts + 1;
        if (nextAttempts >= 5) {
          await adminClient.from('gateway_secrets').delete().eq('scope_id', scopeId);
          return res.status(429).json({
            error: 'Too many incorrect code attempts. Please request a new SMS reset code.',
          });
        }
        await writeScopeSecrets(
          adminClient,
          scopeId,
          { ...record, attempts: String(nextAttempts) },
          [],
          'sms-pw-reset-system'
        );
        return res.status(400).json({
          error: `Incorrect verification code. ${5 - nextAttempts} attempt(s) remaining.`,
        });
      }

      // Delete challenge BEFORE updating password to prevent replay attacks
      await adminClient.from('gateway_secrets').delete().eq('scope_id', scopeId);

      const { error: updErr } = await adminClient.auth.admin.updateUserById(record.uid, {
        password: newPassword,
      });
      if (updErr) {
        return res.status(400).json({ error: updErr.message || 'Unable to update password.' });
      }

      await adminClient
        .from('platform_activities')
        .insert({
          id: genId('act'),
          actor_uid: record.uid,
          actor_email: cleanEmail,
          action: 'USER_PASSWORD_RESET_SMS_OTP',
          target_type: 'user',
          target_id: record.uid,
          summary: `Password reset completed via SMS OTP for ${cleanEmail} (${maskPhoneForUi(normalizedPhone)}).`,
        })
        .then(() => null, () => null);

      return res.json({
        ok: true,
        message: 'Your password has been updated successfully. You can now sign in with your new password.',
      });
    } catch (err) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to reset password right now.',
      });
    }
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
      const [ownerCheckRes, profRes, memberRes, ownedRes] = await Promise.all([
        isPlatformAdmin && email.toLowerCase() === getPlatformOwnerEmail()
          ? adminClient.from('platform_admins').select('user_id, status').eq('status', 'active').limit(5)
          : Promise.resolve({ data: null }),
        adminClient.from('users_profile').select('*').eq('uid', user.id).maybeSingle(),
        adminClient.from('school_members').select('*').eq('uid', user.id),
        isPlatformAdmin
          ? adminClient.from('schools').select('*').order('created_at', { ascending: false })
          : adminClient.from('schools').select('*').eq('owner_uid', user.id),
      ]);

      let grantOwnerRole = false;
      if (isPlatformAdmin && email.toLowerCase() === getPlatformOwnerEmail()) {
        const existingOwners = ownerCheckRes.data as { user_id: string }[] | null;
        const otherActiveOwner = existingOwners?.some((row) => String(row.user_id) !== user.id);
        const alreadyRegistered = existingOwners?.some((row) => String(row.user_id) === user.id);
        if (!otherActiveOwner) {
          grantOwnerRole = true;
          if (!alreadyRegistered) {
            await adminClient.from('platform_admins').upsert({
              user_id: user.id,
              email,
              display_name: displayName || 'Platform Super Admin',
              role: 'Platform Super Admin',
              status: 'active',
            });
            invalidatePlatformAuthCache();
          }
        }
      }

      const { data: existingProf, error: profSelErr } = profRes;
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

      const memberRows = memberRes.data || [];
      let schoolRows: Record<string, unknown>[] = [];
      if (isPlatformAdmin) {
        schoolRows = (ownedRes.data || []) as Record<string, unknown>[];
      } else {
        const memberSchoolIds = memberRows.map((m) => String(m.school_id));
        const profileSchoolId = String(profileRow.school_id || '');
        if (profileSchoolId && profileSchoolId !== 'platform' && profileSchoolId !== 'platform_staff' && !memberSchoolIds.includes(profileSchoolId)) {
          memberSchoolIds.push(profileSchoolId);
        }
        const byId = new Map<string, Record<string, unknown>>();
        for (const r of (ownedRes.data || []) as Record<string, unknown>[]) {
          byId.set(String(r.id), r);
        }
        const missingIds = memberSchoolIds.filter((id) => !byId.has(id));
        if (missingIds.length > 0) {
          const { data: memberSchools } = await adminClient
            .from('schools')
            .select('*')
            .in('id', missingIds);
          for (const r of (memberSchools || []) as Record<string, unknown>[]) {
            byId.set(String(r.id), r);
          }
        }
        schoolRows = Array.from(byId.values());
      }

      return res.json({
        profile: mapProfileRowToModel(profileRow),
        isPlatformAdmin,
        isPlatformStaff: ctx.isPlatformStaff,
        platformRole: ctx.platformRole,
        platformPermissions: ctx.platformPermissions,
        memberships: (memberRows || []).map((m) => mapMemberRowToModel(m as Record<string, unknown>)),
        schools: schoolRows.map(mapSchoolRowToModel),
      });
    } catch (err) {
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to synchronize user profile.' });
    }
  });

  // Strict Platform Owner verification endpoint for /owner-login
  app.post('/api/auth/owner-verify', async (req, res) => {
    const ip = getReqIp(req);
    const now = Date.now();
    const failEntry = ownerVerifyFailMap.get(ip);
    if (failEntry && failEntry.lockedUntil > now) {
      const retryMinutes = Math.max(1, Math.ceil((failEntry.lockedUntil - now) / 60000));
      return res.status(429).json({
        ok: false,
        error: `Too many failed verification attempts. Owner login is temporarily locked for ${retryMinutes} minute${retryMinutes === 1 ? '' : 's'}.`,
      });
    }
    if (!checkRateLimit(`owner_verify:${ip}`, 10, 60000)) {
      return res.status(429).json({
        ok: false,
        error: 'Too many verification attempts. Please wait a minute and try again.',
      });
    }
    const ctx = await authenticateBearer(req, res);
    if (!ctx) return;

    const recordOwnerFailure = () => {
      const current = ownerVerifyFailMap.get(ip);
      if (!current || now - current.firstAt > OWNER_FAIL_WINDOW_MS) {
        ownerVerifyFailMap.set(ip, { count: 1, firstAt: now, lockedUntil: 0 });
      } else {
        const nextCount = current.count + 1;
        ownerVerifyFailMap.set(ip, {
          count: nextCount,
          firstAt: current.firstAt,
          lockedUntil: nextCount >= OWNER_MAX_FAILURES ? now + OWNER_LOCKOUT_MS : 0,
        });
      }
      if (ownerVerifyFailMap.size > 500) {
        for (const [k, v] of ownerVerifyFailMap.entries()) {
          if (now - v.firstAt > OWNER_FAIL_WINDOW_MS && v.lockedUntil < now) {
            ownerVerifyFailMap.delete(k);
          }
        }
      }
    };

    const requiredAccessCode = (process.env.OWNER_ACCESS_CODE || '').trim();
    const providedAccessCode = String(req.body?.accessCode || '').trim();
    const accessCodeOk =
      !ctx.isPlatformAdmin ||
      !requiredAccessCode ||
      (Boolean(providedAccessCode) && safeSecretEqual(providedAccessCode, requiredAccessCode));

    if (!ctx.isPlatformStaff || !accessCodeOk) {
      recordOwnerFailure();
      try {
        await ctx.adminClient.from('platform_activities').insert({
          id: genId('act'),
          actor_uid: ctx.user.id,
          actor_email: ctx.user.email || 'unknown',
          action: 'OWNER_LOGIN_DENIED',
          target_type: 'auth',
          target_id: 'owner-login',
          summary: `Blocked unauthorized console login attempt from IP ${ip} (${!ctx.isPlatformStaff ? 'non-staff account' : 'invalid access passcode'}).`,
        });
      } catch {
        // Do not block denial response if activity logging fails
      }
      return res.status(403).json({
        ok: false,
        error: 'Invalid platform console credentials.',
      });
    }

    // Enforce Authenticator App 2FA (aal2) when the user has a verified TOTP factor enrolled
    let hasVerifiedTotp = false;
    try {
      const { data: mfaData } = await ctx.adminClient.auth.admin.mfa.listFactors({ userId: ctx.user.id });
      const factors = Array.isArray(mfaData?.factors) ? mfaData.factors : [];
      hasVerifiedTotp = factors.some(
        (f) => String(f.factor_type || '').toLowerCase() === 'totp' && String(f.status || '').toLowerCase() === 'verified'
      );
    } catch {
      hasVerifiedTotp = false;
    }

    if (hasVerifiedTotp) {
      const jwtAal = readJwtAalClaim(req);
      if (jwtAal !== 'aal2') {
        return res.status(403).json({
          ok: false,
          code: 'MFA_REQUIRED',
          mfaEnrolled: true,
          error: 'Two-factor authentication required. Enter the 6-digit code from your authenticator app.',
        });
      }
    }

    // Record lastLoginAt for hired team members
    if (!ctx.isPlatformAdmin && ctx.isPlatformStaff) {
      try {
        const members = await readPlatformTeamMembers(ctx.adminClient);
        const nowIso = new Date().toISOString();
        const emailLower = (ctx.user.email || '').toLowerCase();
        const nextMembers = members.map((m) =>
          m.userId === ctx.user.id || m.email === emailLower
            ? { ...m, userId: ctx.user.id, lastLoginAt: nowIso }
            : m
        );
        await writePlatformTeamMembers(ctx.adminClient, nextMembers, ctx.user.email || 'staff-login');
      } catch {
        // Non-blocking audit timestamp update
      }
    }

    ownerVerifyFailMap.delete(ip);
    return res.json({
      ok: true,
      ownerEmail: ctx.user.email,
      uid: ctx.user.id,
      isPlatformAdmin: ctx.isPlatformAdmin,
      isPlatformStaff: ctx.isPlatformStaff,
      platformRole: ctx.platformRole,
      platformPermissions: ctx.platformPermissions,
      mfaEnrolled: hasVerifiedTotp,
      accessCodeEnabled: Boolean(requiredAccessCode),
    });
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
        reopening,
        String(payload.schoolType || 'Primary School')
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

  // In-memory rate limit bucket for public school registration submissions
  const appSubmitRateMap = new Map<string, number[]>();

  function slugifySchoolName(raw: string): string {
    return String(raw || '')
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 56) || 'school';
  }

  async function resolveUniqueSchoolSlug(
    adminClient: SupabaseClient,
    schoolName: string,
    schoolCode: string
  ): Promise<string> {
    const base = slugifySchoolName(schoolName);
    const { data: allSch } = await adminClient.from('schools').select('id, school_code, name, data');
    const used = new Set<string>();
    for (const row of allSch || []) {
      const r = row as { name?: string; school_code?: string; data?: Record<string, unknown> };
      const existingSlug = String(r.data?.portalSlug || '').trim().toLowerCase();
      if (existingSlug) used.add(existingSlug);
    }
    if (!used.has(base)) return base;
    const codeSuffix = slugifySchoolName(schoolCode).replace(/^sch-/, '');
    const withCode = `${base}-${codeSuffix || crypto.randomBytes(2).toString('hex')}`;
    if (!used.has(withCode)) return withCode;
    return `${base}-${crypto.randomBytes(2).toString('hex')}`;
  }

  const SCHOOL_ICONS_BUCKET = 'school-icons';
  const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

  function computeShortLogoVersion(raw: string): string {
    const str = String(raw || '');
    if (!str) return '';
    let hash = 5381;
    for (let i = 0; i < str.length; i += 1) {
      hash = ((hash << 5) + hash + str.charCodeAt(i)) >>> 0;
    }
    return `${str.length.toString(36)}_${hash.toString(16)}`;
  }

  function getImageDimensions(buf: Buffer, mimeType: string): { width: number; height: number } | null {
    try {
      if (mimeType === 'image/png' && buf.length >= 24 && buf.subarray(0, 8).equals(PNG_MAGIC)) {
        return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
      }
      if (mimeType === 'image/gif' && buf.length >= 10) {
        return { width: buf.readUInt16LE(6), height: buf.readUInt16LE(8) };
      }
      if (mimeType === 'image/jpeg' && buf.length >= 4 && buf[0] === 0xff && buf[1] === 0xd8) {
        let offset = 2;
        while (offset + 9 < buf.length) {
          if (buf[offset] !== 0xff) {
            offset += 1;
            continue;
          }
          const marker = buf[offset + 1];
          if (marker === 0xd8 || marker === 0xd9 || (marker >= 0xd0 && marker <= 0xd7)) {
            offset += 2;
            continue;
          }
          const segLen = buf.readUInt16BE(offset + 2);
          if (segLen < 2 || offset + 2 + segLen > buf.length) break;
          if (
            marker === 0xc0 ||
            marker === 0xc1 ||
            marker === 0xc2 ||
            marker === 0xc3
          ) {
            return {
              height: buf.readUInt16BE(offset + 5),
              width: buf.readUInt16BE(offset + 7),
            };
          }
          offset += 2 + segLen;
        }
      }
      if (
        mimeType === 'image/webp' &&
        buf.length >= 30 &&
        buf.toString('ascii', 0, 4) === 'RIFF' &&
        buf.toString('ascii', 8, 12) === 'WEBP'
      ) {
        const chunk = buf.toString('ascii', 12, 16);
        if (chunk === 'VP8X' && buf.length >= 30) {
          const w = 1 + (buf[24] | (buf[25] << 8) | (buf[26] << 16));
          const h = 1 + (buf[27] | (buf[28] << 8) | (buf[29] << 16));
          return { width: w, height: h };
        }
        if (chunk === 'VP8 ' && buf.length >= 30) {
          return {
            width: buf.readUInt16LE(26) & 0x3fff,
            height: buf.readUInt16LE(28) & 0x3fff,
          };
        }
        if (chunk === 'VP8L' && buf.length >= 25) {
          const bits = buf.readUInt32LE(21);
          return {
            width: (bits & 0x3fff) + 1,
            height: ((bits >> 14) & 0x3fff) + 1,
          };
        }
      }
    } catch {
      return null;
    }
    return null;
  }

  function parseImageDataUrl(rawUrl: string): { buffer: Buffer; mimeType: string; width?: number; height?: number } | null {
    const trimmed = String(rawUrl || '').trim();
    if (!trimmed.startsWith('data:image/')) return null;
    const b64Match = trimmed.match(/^data:(image\/(?:png|jpeg|jpg|webp|gif|svg\+xml));base64,([A-Za-z0-9+/=\s]+)$/i);
    if (b64Match) {
      const mimeType = b64Match[1].toLowerCase() === 'image/jpg' ? 'image/jpeg' : b64Match[1].toLowerCase();
      const buffer = Buffer.from(b64Match[2].replace(/\s+/g, ''), 'base64');
      if (buffer.length === 0 || buffer.length > 600_000) return null;
      const dims = getImageDimensions(buffer, mimeType);
      return { buffer, mimeType, width: dims?.width, height: dims?.height };
    }
    const svgMatch = trimmed.match(/^data:(image\/svg\+xml)(?:;charset=[^;,]+)?,(.*)$/i);
    if (svgMatch) {
      try {
        const buffer = Buffer.from(decodeURIComponent(svgMatch[2]), 'utf8');
        if (buffer.length === 0 || buffer.length > 300_000) return null;
        return { buffer, mimeType: 'image/svg+xml' };
      } catch {
        return null;
      }
    }
    return null;
  }

  const portalSlugIdCache = new Map<string, { schoolId: string; expiresAt: number }>();

  async function findSchoolByPortalSlug(
    adminClient: NonNullable<ReturnType<typeof getSupabaseAdminClient>['client']>,
    rawSlug: string,
    selectCols: string
  ): Promise<Record<string, unknown> | undefined> {
    const now = Date.now();
    const cached = portalSlugIdCache.get(rawSlug);
    if (cached && cached.expiresAt > now) {
      const { data: byId } = await adminClient
        .from('schools')
        .select(selectCols)
        .eq('id', cached.schoolId)
        .maybeSingle();
      if (byId) return byId as unknown as Record<string, unknown>;
      portalSlugIdCache.delete(rawSlug);
    }

    // Lightweight index scan without pulling heavy base64 logo data for every school
    let matchedId = '';
    const { data: lightRows, error: lightErr } = await adminClient
      .from('schools')
      .select('id, name, school_code, portal_slug:data->>portalSlug');
    if (!lightErr && Array.isArray(lightRows)) {
      const hit = lightRows.find((row) => {
        const r = row as unknown as {
          id?: string;
          name?: string;
          school_code?: string;
          portal_slug?: string | null;
        };
        const storedSlug = String(r.portal_slug || '').trim().toLowerCase();
        if (storedSlug && storedSlug === rawSlug) return true;
        if (slugifySchoolName(String(r.name || '')) === rawSlug) return true;
        if (slugifySchoolName(String(r.school_code || '')) === rawSlug) return true;
        return false;
      }) as { id?: string } | undefined;
      if (hit?.id) matchedId = String(hit.id);
    } else {
      const { data: rows, error } = await adminClient.from('schools').select(selectCols);
      if (error) throw error;
      const found = (rows || []).find((row) => {
        const r = row as unknown as { name?: string; school_code?: string; data?: Record<string, unknown> };
        const storedSlug = String(r.data?.portalSlug || '').trim().toLowerCase();
        if (storedSlug && storedSlug === rawSlug) return true;
        if (slugifySchoolName(String(r.name || '')) === rawSlug) return true;
        if (slugifySchoolName(String(r.school_code || '')) === rawSlug) return true;
        return false;
      }) as Record<string, unknown> | undefined;
      if (found?.id) {
        portalSlugIdCache.set(rawSlug, { schoolId: String(found.id), expiresAt: now + 60_000 });
      }
      return found;
    }

    if (!matchedId) return undefined;
    portalSlugIdCache.set(rawSlug, { schoolId: matchedId, expiresAt: now + 60_000 });
    const { data: matchedRow, error: matchErr } = await adminClient
      .from('schools')
      .select(selectCols)
      .eq('id', matchedId)
      .maybeSingle();
    if (matchErr) throw matchErr;
    return matchedRow ? (matchedRow as unknown as Record<string, unknown>) : undefined;
  }

  function extractSchoolPwaIcons(d: Record<string, unknown>): {
    version: string;
    icon180Path: string;
    icon192Path: string;
    icon512Path: string;
    maskable512Path: string;
  } | null {
    const raw = d.pwaIcons;
    if (!raw || typeof raw !== 'object') return null;
    const p = raw as Record<string, unknown>;
    const version = String(p.version || '').trim();
    const icon180Path = String(p.icon180Path || '').trim();
    const icon192Path = String(p.icon192Path || '').trim();
    const icon512Path = String(p.icon512Path || '').trim();
    const maskable512Path = String(p.maskable512Path || '').trim();
    if (!version || !icon192Path || !icon512Path || !maskable512Path) return null;
    return {
      version,
      icon180Path: icon180Path || icon192Path,
      icon192Path,
      icon512Path,
      maskable512Path,
    };
  }

  function isPwaIconsCurrent(
    pwaIcons: ReturnType<typeof extractSchoolPwaIcons>,
    rawLogo: string
  ): boolean {
    if (!pwaIcons) return false;
    const expectedVersion = computeShortLogoVersion(rawLogo);
    if (!expectedVersion) return true;
    return pwaIcons.version === expectedVersion;
  }

  function guessImageMimeFromUrl(rawUrl: string): string {
    const clean = rawUrl.split('?')[0].split('#')[0].toLowerCase();
    if (clean.endsWith('.svg')) return 'image/svg+xml';
    if (clean.endsWith('.webp')) return 'image/webp';
    if (clean.endsWith('.jpg') || clean.endsWith('.jpeg')) return 'image/jpeg';
    if (clean.endsWith('.gif')) return 'image/gif';
    return 'image/png';
  }

  // Authenticated: upload square padded PNG app icons for a school (used when installing the PWA)
  app.post('/api/schools/:schoolId/pwa-icons', async (req, res) => {
    const ctx = await authenticateBearer(req, res);
    if (!ctx) return;

    const schoolId = String(req.params.schoolId || '').trim();
    if (!schoolId) return res.status(400).json({ error: 'schoolId is required.' });

    const isAdminUser = await verifySchoolAdminAccess(
      ctx.adminClient,
      schoolId,
      ctx.user.id,
      ctx.isPlatformAdmin
    );
    if (!isAdminUser) {
      return res.status(403).json({
        error: 'Only a School Administrator or Platform Admin may update school app icons.',
      });
    }

    const body = (req.body || {}) as {
      clear?: boolean;
      version?: string;
      icon180?: string;
      icon192?: string;
      icon512?: string;
      maskable512?: string;
    };

    try {
      const { data: sch, error: schErr } = await ctx.adminClient
        .from('schools')
        .select('id, data')
        .eq('id', schoolId)
        .maybeSingle();
      if (schErr) throw schErr;
      if (!sch) return res.status(404).json({ error: 'School not found.' });

      const prevData = (sch.data && typeof sch.data === 'object' ? sch.data : {}) as Record<string, unknown>;

      if (body.clear === true) {
        const nextData = { ...prevData };
        delete nextData.pwaIcons;
        const { error: updErr } = await ctx.adminClient
          .from('schools')
          .update({ data: nextData, updated_at: new Date().toISOString() })
          .eq('id', schoolId);
        if (updErr) throw updErr;
        return res.json({ ok: true, cleared: true });
      }

      const rawVersion = String(body.version || '').trim();
      if (!/^[A-Za-z0-9_-]{3,48}$/.test(rawVersion)) {
        return res.status(400).json({ error: 'Invalid icon version identifier.' });
      }

      const parsedEntries = [
        { key: '180', raw: String(body.icon180 || '') },
        { key: '192', raw: String(body.icon192 || '') },
        { key: '512', raw: String(body.icon512 || '') },
        { key: 'maskable-512', raw: String(body.maskable512 || '') },
      ].map((entry) => {
        const parsed = parseImageDataUrl(entry.raw);
        return { key: entry.key, parsed };
      });

      for (const item of parsedEntries) {
        if (
          !item.parsed ||
          item.parsed.mimeType !== 'image/png' ||
          item.parsed.buffer.length > 450_000 ||
          !item.parsed.buffer.subarray(0, 8).equals(PNG_MAGIC)
        ) {
          return res.status(400).json({ error: `Invalid PNG payload for ${item.key} icon.` });
        }
      }

      const { data: buckets } = await ctx.adminClient.storage.listBuckets();
      if (!buckets?.some((b) => b.name === SCHOOL_ICONS_BUCKET)) {
        const { error: bucketErr } = await ctx.adminClient.storage.createBucket(SCHOOL_ICONS_BUCKET, {
          public: true,
          fileSizeLimit: 2 * 1024 * 1024,
        });
        if (bucketErr && !bucketErr.message.toLowerCase().includes('already exists')) {
          throw bucketErr;
        }
      }

      const safeSchoolFolder = schoolId.replace(/[^A-Za-z0-9_-]/g, '_');
      const paths: Record<string, string> = {};
      for (const item of parsedEntries) {
        const objectPath = `${safeSchoolFolder}/${rawVersion}/${item.key}.png`;
        const { error: uploadErr } = await ctx.adminClient.storage
          .from(SCHOOL_ICONS_BUCKET)
          .upload(objectPath, item.parsed!.buffer, {
            contentType: 'image/png',
            cacheControl: '31536000',
            upsert: true,
          });
        if (uploadErr) throw uploadErr;
        paths[item.key] = objectPath;
      }

      const pwaIcons = {
        version: rawVersion,
        icon180Path: paths['180'],
        icon192Path: paths['192'],
        icon512Path: paths['512'],
        maskable512Path: paths['maskable-512'],
        updatedAt: new Date().toISOString(),
      };

      const { error: updErr } = await ctx.adminClient
        .from('schools')
        .update({
          data: { ...prevData, pwaIcons },
          updated_at: new Date().toISOString(),
        })
        .eq('id', schoolId);
      if (updErr) throw updErr;

      return res.json({ ok: true, pwaIcons });
    } catch (err) {
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to save school app icons.' });
    }
  });

  // Public school portal lookup by school-name slug (safe non-sensitive branding metadata only)
  app.get('/api/public/school-portal/:slug', async (req, res) => {
    const adminRes = getSupabaseAdminClient();
    if (!adminRes.ok || !adminRes.client) {
      return res.status(412).json({ error: adminRes.error || 'Supabase server not configured.' });
    }
    const rawSlug = slugifySchoolName(String(req.params.slug || ''));
    if (!rawSlug || rawSlug.length < 2) {
      return res.status(400).json({ error: 'Invalid school portal link.' });
    }
    try {
      const matched = await findSchoolByPortalSlug(
        adminRes.client,
        rawSlug,
        'id, school_code, name, school_type, approved, subscription_status, data'
      );

      if (!matched) {
        return res.status(404).json({ error: 'School portal not found. Please check the link sent to your SMS.' });
      }
      const d = (matched.data && typeof matched.data === 'object' ? matched.data : {}) as Record<string, unknown>;
      const logoUrl = String(d.logoUrl || '');
      const pwaIcons = extractSchoolPwaIcons(d);
      const hasCurrentIcons = isPwaIconsCurrent(pwaIcons, logoUrl);
      const expired = isSchoolSubscriptionExpired(matched);
      res.setHeader('Cache-Control', 'public, max-age=15, stale-while-revalidate=30');
      return res.json({
        id: String(matched.id),
        name: String(matched.name || d.name || ''),
        schoolCode: String(matched.school_code || d.schoolCode || ''),
        portalSlug: String(d.portalSlug || slugifySchoolName(String(matched.name || ''))),
        logoUrl,
        logoVersion: hasCurrentIcons ? pwaIcons!.version : computeShortLogoVersion(logoUrl),
        hasCustomPwaIcons: hasCurrentIcons,
        schoolType: String(matched.school_type || d.schoolType || ''),
        country: String(d.country || 'Ghana'),
        region: String(d.region || ''),
        town: String(d.town || ''),
        primaryColor: String(d.primaryColor || '#064e3b'),
        approved: matched.approved === true,
        subscriptionStatus: String(matched.subscription_status || d.subscriptionStatus || 'active'),
        subscriptionExpired: expired,
        expiredAt: getSchoolExpiryString(matched) || undefined,
      });
    } catch (err) {
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Unable to load school portal.' });
    }
  });

  // Public per-school PWA icon (serves square padded PNG from storage when synced, else school logo or fallback)
  app.get('/api/public/school-icon/:slug', async (req, res) => {
    const rawVariant = String(req.query.variant || '512').trim().toLowerCase();
    const fallbackUrl =
      rawVariant === '180' || rawVariant === 'apple'
        ? '/apple-touch-icon.png'
        : rawVariant === '192'
          ? '/pwa-192x192.png'
          : rawVariant === 'maskable'
            ? '/pwa-maskable-512x512.png'
            : '/pwa-512x512.png';

    const adminRes = getSupabaseAdminClient();
    if (!adminRes.ok || !adminRes.client) {
      return res.redirect(302, fallbackUrl);
    }
    const rawSlug = slugifySchoolName(String(req.params.slug || ''));
    if (!rawSlug || rawSlug.length < 2) {
      return res.redirect(302, fallbackUrl);
    }
    try {
      const matched = await findSchoolByPortalSlug(
        adminRes.client,
        rawSlug,
        'id, school_code, name, approved, data'
      );
      if (!matched || matched.approved !== true) {
        return res.redirect(302, fallbackUrl);
      }

      const d = (matched.data && typeof matched.data === 'object' ? matched.data : {}) as Record<string, unknown>;
      const rawLogo = String(d.logoUrl || '').trim();
      const pwaIcons = extractSchoolPwaIcons(d);
      const hasCurrentIcons = isPwaIconsCurrent(pwaIcons, rawLogo);
      const requestedV = typeof req.query.v === 'string' ? req.query.v.trim() : '';

      if (pwaIcons && hasCurrentIcons) {
        const storagePath =
          rawVariant === '180' || rawVariant === 'apple'
            ? pwaIcons.icon180Path
            : rawVariant === '192'
              ? pwaIcons.icon192Path
              : rawVariant === 'maskable'
                ? pwaIcons.maskable512Path
                : pwaIcons.icon512Path;
        const { data: blob, error: dlErr } = await adminRes.client.storage
          .from(SCHOOL_ICONS_BUCKET)
          .download(storagePath);
        if (!dlErr && blob) {
          const buf = Buffer.from(await blob.arrayBuffer());
          res.setHeader('Content-Type', 'image/png');
          res.setHeader(
            'Cache-Control',
            requestedV && requestedV === pwaIcons.version
              ? 'public, max-age=86400, immutable'
              : 'public, max-age=300'
          );
          return res.send(buf);
        }
      }

      if (rawLogo) {
        const parsed = parseImageDataUrl(rawLogo);
        if (parsed) {
          res.setHeader('Content-Type', parsed.mimeType);
          res.setHeader('Cache-Control', 'public, max-age=300');
          return res.send(parsed.buffer);
        }
        if (/^https:\/\//i.test(rawLogo)) {
          return res.redirect(302, rawLogo);
        }
      }

      return res.redirect(302, fallbackUrl);
    } catch {
      return res.redirect(302, fallbackUrl);
    }
  });

  // Dynamic EDUGAP Platform / Owner Web App Manifest (attached ONLY after sign-in / owner portal — keeps main public site non-installable)
  app.get('/api/public/platform-manifest', (_req, res) => {
    res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=300');
    return res.json({
      id: '/platform',
      name: 'EDUGAP — School Management System',
      short_name: 'EDUGAP',
      description: 'EDUGAP CEO of EduGap and school management console.',
      start_url: '/?portal=owner',
      scope: '/',
      display: 'standalone',
      orientation: 'any',
      theme_color: '#064e3b',
      background_color: '#ffffff',
      icons: [
        { src: '/pwa-192x192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
        { src: '/pwa-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
        { src: '/pwa-maskable-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
      ],
    });
  });

  // Dynamic per-school Web App Manifest (ONLY for approved school login links — keeps main site non-installable)
  app.get('/api/public/school-manifest/:slug', async (req, res) => {
    const adminRes = getSupabaseAdminClient();
    if (!adminRes.ok || !adminRes.client) {
      return res.status(412).json({ error: adminRes.error || 'Supabase server not configured.' });
    }
    const rawSlug = slugifySchoolName(String(req.params.slug || ''));
    if (!rawSlug || rawSlug.length < 2) {
      return res.status(400).json({ error: 'Invalid school portal link.' });
    }
    try {
      const matched = await findSchoolByPortalSlug(
        adminRes.client,
        rawSlug,
        'id, school_code, name, approved, data'
      );

      if (!matched) {
        return res.status(404).json({ error: 'School portal not found.' });
      }
      if (matched.approved !== true) {
        return res.status(403).json({ error: 'This school has not been approved yet.' });
      }

      const d = (matched.data && typeof matched.data === 'object' ? matched.data : {}) as Record<string, unknown>;
      const schoolName = String(matched.name || d.name || 'EDUGAP School').trim();
      const portalSlug = slugifySchoolName(String(d.portalSlug || schoolName || matched.school_code || rawSlug)) || rawSlug;
      const rawColor = String(d.primaryColor || '').trim();
      const themeColor = /^#[0-9a-fA-F]{6}$/.test(rawColor) ? rawColor : '#064e3b';

      // Optional invite or join token sanitized to prevent injection / open redirect
      const rawInvite = typeof req.query.invite === 'string' ? req.query.invite.trim() : '';
      const safeInvite = /^[A-Za-z0-9_-]{3,120}$/.test(rawInvite) ? rawInvite : '';
      const rawJoin = typeof req.query.join === 'string' ? req.query.join.trim() : '';
      const safeJoin = /^[A-Za-z0-9_-]{3,120}$/.test(rawJoin) ? rawJoin : '';
      const startUrl = safeJoin
        ? `/join-school/${encodeURIComponent(safeJoin)}`
        : safeInvite
          ? `/school/${encodeURIComponent(portalSlug)}?invite=${encodeURIComponent(safeInvite)}`
          : `/school/${encodeURIComponent(portalSlug)}`;

      const pwaIcons = extractSchoolPwaIcons(d);
      const rawLogo = String(d.logoUrl || '').trim();
      const hasCurrentIcons = isPwaIconsCurrent(pwaIcons, rawLogo);
      const logoVersion = hasCurrentIcons ? pwaIcons!.version : computeShortLogoVersion(rawLogo);
      const encodedSlug = encodeURIComponent(portalSlug);
      const versionParam = logoVersion ? `&v=${encodeURIComponent(logoVersion)}` : '';

      let icons: Array<{ src: string; sizes: string; type: string; purpose: string }>;
      if (pwaIcons && hasCurrentIcons) {
        icons = [
          {
            src: `/api/public/school-icon/${encodedSlug}?variant=192${versionParam}`,
            sizes: '192x192',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: `/api/public/school-icon/${encodedSlug}?variant=512${versionParam}`,
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: `/api/public/school-icon/${encodedSlug}?variant=maskable${versionParam}`,
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ];
      } else if (rawLogo) {
        icons = [];
        const parsedLogo = parseImageDataUrl(rawLogo);
        const iconUrl = `/api/public/school-icon/${encodedSlug}?variant=512${versionParam}`;
        if (parsedLogo && parsedLogo.mimeType === 'image/svg+xml') {
          icons.push({
            src: iconUrl,
            sizes: 'any',
            type: 'image/svg+xml',
            purpose: 'any',
          });
          icons.push(
            { src: '/pwa-192x192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
            { src: '/pwa-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'any' }
          );
        } else if (parsedLogo && parsedLogo.width && parsedLogo.height) {
          icons.push({
            src: iconUrl,
            sizes: `${parsedLogo.width}x${parsedLogo.height}`,
            type: parsedLogo.mimeType,
            purpose: 'any',
          });
          const minDim = Math.min(parsedLogo.width, parsedLogo.height);
          const isSquare = parsedLogo.width === parsedLogo.height;
          if (!isSquare || minDim < 192) {
            icons.push(
              { src: '/pwa-192x192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
              { src: '/pwa-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'any' }
            );
          }
        } else if (/^https:\/\//i.test(rawLogo)) {
          const mime = guessImageMimeFromUrl(rawLogo);
          icons.push({
            src: iconUrl,
            sizes: mime === 'image/svg+xml' ? 'any' : '512x512',
            type: mime,
            purpose: 'any',
          });
          icons.push({ src: '/pwa-192x192.png', sizes: '192x192', type: 'image/png', purpose: 'any' });
        } else {
          icons.push(
            { src: '/pwa-192x192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
            { src: '/pwa-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
            { src: '/pwa-maskable-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' }
          );
        }
      } else {
        icons = [
          { src: '/pwa-192x192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: '/pwa-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: '/pwa-maskable-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ];
      }

      res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
      res.setHeader('Cache-Control', 'public, max-age=300');
      return res.json({
        id: `/school/${portalSlug}`,
        name: schoolName,
        short_name: schoolName,
        description: `Official ${schoolName} portal.`,
        start_url: startUrl,
        scope: '/',
        display: 'standalone',
        orientation: 'any',
        theme_color: themeColor,
        background_color: '#ffffff',
        icons,
      });
    } catch (err) {
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Unable to generate school manifest.' });
    }
  });

  // Authenticated school registration submission (users must sign up first before registering a school)
  app.post('/api/applications/submit', async (req, res) => {
    const ctx = await authenticateBearer(req, res);
    if (!ctx) return;
    const { user: applicantUser, adminClient } = ctx;

    const ipKey = String(req.headers['cf-connecting-ip'] || req.headers['x-forwarded-for'] || req.ip || 'unknown')
      .split(',')[0]
      .trim();
    const nowMs = Date.now();
    const windowMs = 15 * 60 * 1000;
    const recent = (appSubmitRateMap.get(ipKey) || []).filter((t) => nowMs - t < windowMs);
    if (recent.length >= 10) {
      return res.status(429).json({ error: 'Too many school registration submissions. Please wait 15 minutes and try again.' });
    }
    recent.push(nowMs);
    appSubmitRateMap.set(ipKey, recent);

    const b = (req.body || {}) as Record<string, unknown>;
    if (b.termsAccepted !== true) {
      return res.status(400).json({ error: 'You must accept the EDUGAP Terms and Conditions to submit an application.' });
    }

    const schoolName = String(b.schoolName || '').trim();
    const country = String(b.country || 'Ghana').trim() || 'Ghana';
    const region = String(b.region || '').trim();
    const district = String(b.district || '').trim();
    const town = String(b.town || '').trim();
    const address = String(b.address || '').trim();
    const officialEmail = String(b.officialEmail || '').trim().toLowerCase();
    const phone = String(b.phone || '').trim();
    const headteacherName = String(b.headteacherName || '').trim();
    const applicantEmail = String(applicantUser.email || '').trim().toLowerCase();
    const proposedAdminName = String(
      b.proposedAdminName ||
        (applicantUser.user_metadata?.displayName as string | undefined) ||
        applicantEmail.split('@')[0] ||
        ''
    ).trim();
    const proposedAdminEmail = String(b.proposedAdminEmail || applicantEmail).trim().toLowerCase();
    const proposedAdminPhone = String(b.proposedAdminPhone || '').trim();

    if (!schoolName || schoolName.length < 2) {
      return res.status(400).json({ error: 'School name is required.' });
    }
    if (!region || !district || !town || !address) {
      return res.status(400).json({ error: 'School region, district, town, and address are required.' });
    }
    if (!officialEmail.includes('@') || !proposedAdminEmail.includes('@')) {
      return res.status(400).json({ error: 'Valid official and proposed administrator email addresses are required.' });
    }
    if (!phone || !proposedAdminPhone) {
      return res.status(400).json({ error: 'School phone and proposed administrator phone number are required.' });
    }
    if (!headteacherName || !proposedAdminName) {
      return res.status(400).json({ error: 'Headteacher and proposed administrator names are required.' });
    }

    const appId = genId('app');
    const referenceNumber = `APP-EDG-${crypto.randomInt(100000, 1000000)}`;
    const nowIso = new Date().toISOString();
    const logoUrlRaw = typeof b.logoUrl === 'string' && b.logoUrl.length <= 450000 ? b.logoUrl : '';

    const fullApp = {
      id: appId,
      referenceNumber,
      schoolName,
      logoUrl: logoUrlRaw,
      schoolType: String(b.schoolType || 'Primary School'),
      registrationNumber: String(b.registrationNumber || '').trim(),
      country,
      region,
      district,
      town,
      address,
      officialEmail,
      phone,
      headteacherName,
      proposedAdminName,
      proposedAdminEmail,
      proposedAdminPhone,
      applicantUid: applicantUser.id,
      applicantEmail,
      studentCount: Math.max(0, Number(b.studentCount) || 0),
      staffCount: Math.max(0, Number(b.staffCount) || 0),
      additionalInfo: String(b.additionalInfo || '').trim().slice(0, 2000),
      termsAccepted: true,
      status: 'Pending Review',
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    try {
      const { error: insErr } = await adminClient.from('school_applications').insert({
        id: appId,
        reference_number: referenceNumber,
        school_name: schoolName,
        official_email: officialEmail,
        proposed_admin_email: proposedAdminEmail,
        status: 'Pending Review',
        data: fullApp,
      });
      if (insErr) throw insErr;

      await adminClient.from('application_statuses').insert({
        id: referenceNumber,
        reference_number: referenceNumber,
        school_name: schoolName,
        status: 'Pending Review',
      });

      await adminClient.from('platform_activities').insert({
        id: genId('act'),
        actor_uid: applicantUser.id,
        actor_email: applicantEmail || proposedAdminEmail,
        action: 'SCHOOL_APPLICATION_SUBMITTED',
        target_type: 'schoolApplication',
        target_id: referenceNumber,
        summary: `New school application submitted: ${schoolName} (${referenceNumber})`,
        created_at: nowIso,
      });

      // Send applicant reference SMS via server Arkesel credentials
      const applicantSmsMsg = `EDUGAP: Thank you for applying on behalf of ${schoolName}. Your application reference number is ${referenceNumber}. Track status anytime on EDUGAP.`;
      const sentSms = await sendServerSms({
        adminClient,
        senderId: 'EDUGAP',
        recipient: proposedAdminPhone || phone,
        message: applicantSmsMsg,
      });

      // Send System Owner email alert via Resend
      const ownerEmail = getPlatformOwnerEmail();
      const resendApiKey = (process.env.RESEND_API_KEY || '').trim();
      const resendFrom = (process.env.RESEND_FROM_EMAIL || '').trim();
      let ownerEmailResult: { status: 'sent' | 'skipped' | 'failed'; detail: string } = {
        status: 'skipped',
        detail: 'RESEND_API_KEY or RESEND_FROM_EMAIL is not configured on the server.',
      };

      if (ownerEmail && resendApiKey && resendFrom) {
        try {
          const safeSchool = escapeHtmlText(schoolName);
          const safeRef = escapeHtmlText(referenceNumber);
          const safeType = escapeHtmlText(fullApp.schoolType);
          const safeLoc = escapeHtmlText(`${town}, ${district}, ${region}`);
          const safeAdmin = escapeHtmlText(proposedAdminName);
          const safeAdminEmail = escapeHtmlText(proposedAdminEmail);
          const safeAdminPhone = escapeHtmlText(proposedAdminPhone);
          const safeHead = escapeHtmlText(headteacherName);
          const safeOfficialEmail = escapeHtmlText(officialEmail);
          const safePhone = escapeHtmlText(phone);
          const reviewUrl = escapeHtmlText(`${getSafeOrigin(req)}/owner-login`);

          const htmlBody = `
            <div style="font-family:Inter,Arial,sans-serif;max-width:580px;margin:0 auto;padding:24px;border:1px solid #e2e8f0;border-radius:12px;color:#0f172a;">
              <h2 style="margin:0 0 10px;color:#064e3b;">New School Registration Request</h2>
              <p style="margin:0 0 16px;color:#334155;font-size:14px;">A new school has submitted a registration application on EDUGAP and is awaiting your review and approval.</p>
              <div style="background:#f8fafc;border:1px solid #cbd5e1;border-radius:8px;padding:14px;font-size:13px;line-height:1.6;">
                <p style="margin:4px 0;"><strong>Reference:</strong> ${safeRef}</p>
                <p style="margin:4px 0;"><strong>School Name:</strong> ${safeSchool} (${safeType})</p>
                <p style="margin:4px 0;"><strong>Location:</strong> ${safeLoc}</p>
                <p style="margin:4px 0;"><strong>School Contact:</strong> ${safeOfficialEmail} · ${safePhone}</p>
                <p style="margin:4px 0;"><strong>Headteacher:</strong> ${safeHead}</p>
                <p style="margin:4px 0;"><strong>Proposed Admin:</strong> ${safeAdmin} · ${safeAdminEmail} · ${safeAdminPhone}</p>
                <p style="margin:4px 0;"><strong>Estimated Size:</strong> ${fullApp.studentCount} students · ${fullApp.staffCount} staff</p>
              </div>
              <p style="margin:18px 0 0;">
                <a href="${reviewUrl}" style="display:inline-block;background:#065f46;color:#ffffff;text-decoration:none;padding:10px 18px;border-radius:8px;font-weight:600;font-size:13px;">Open Owner Console to Review</a>
              </p>
            </div>
          `;
          const textBody = [
            `EDUGAP - New School Registration Request`,
            `Reference: ${referenceNumber}`,
            `School: ${schoolName} (${fullApp.schoolType})`,
            `Location: ${town}, ${district}, ${region}`,
            `School Email/Phone: ${officialEmail} | ${phone}`,
            `Headteacher: ${headteacherName}`,
            `Proposed Admin: ${proposedAdminName} | ${proposedAdminEmail} | ${proposedAdminPhone}`,
            `Size: ${fullApp.studentCount} students, ${fullApp.staffCount} staff`,
            `Review & Approve at: ${getSafeOrigin(req)}/owner-login`,
          ].join('\n');

          const rRes = await fetch('https://api.resend.com/emails', {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${resendApiKey}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              from: resendFrom,
              to: [ownerEmail],
              subject: `EDUGAP: New School Registration — ${schoolName} (${referenceNumber})`,
              html: htmlBody,
              text: textBody,
            }),
          });
          if (rRes.ok) {
            ownerEmailResult = {
              status: 'sent',
              detail: `Owner notification email sent to ${ownerEmail}.`,
            };
          } else {
            const errTxt = await rRes.text().catch(() => '');
            ownerEmailResult = {
              status: 'failed',
              detail: `Resend rejected owner email (HTTP ${rRes.status})${errTxt ? `: ${errTxt.slice(0, 180)}` : ''}.`,
            };
          }
        } catch (emailErr) {
          ownerEmailResult = {
            status: 'failed',
            detail: emailErr instanceof Error ? emailErr.message : 'Failed to send owner notification email.',
          };
        }
      }

      return res.json({
        application: fullApp,
        smsResult: {
          status: sentSms.status,
          error: sentSms.status !== 'delivered' ? sentSms.detail : undefined,
        },
        ownerEmailResult,
      });
    } catch (err) {
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to submit school application.' });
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
      if (String(inviteRow.role) === 'Non-Teaching Staff') {
        return res.status(403).json({
          error: 'Non-teaching staff do not log in to this portal. Please use the payslip link sent to your phone by SMS to view and download your payslips.',
        });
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
      if (!isPlatformAdmin && isSchoolSubscriptionExpired(schoolRow)) {
        const expiredAt = getSchoolExpiryString(schoolRow);
        return res.status(403).json({
          code: 'SUBSCRIPTION_EXPIRED',
          schoolId: String(schoolRow.id),
          schoolName: String(schoolRow.name || ''),
          schoolCode: String(schoolRow.school_code || ''),
          expiredAt: expiredAt || null,
          error:
            'Your subscription is expired. Reactivate your plan to regain access to your school workspace.',
        });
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
        if (existingMember?.role === 'Non-Teaching Staff') {
          return res.status(403).json({
            error: 'Non-teaching staff do not log in to this portal. Please open the payslip link sent to your phone by SMS to view and download your payslips.',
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
      let inviteLinked = Array.isArray(inviteRow.linked_student_ids)
        ? (inviteRow.linked_student_ids as string[])
        : [];
      let verifiedParentPhone = '';

      // Parent registration strictly verifies child full name, date of birth, and admission parent phone
      if (String(inviteRow.role) === 'Parent') {
        const rawChildName = String(req.body?.childFullName || '').trim();
        const rawChildDob = String(req.body?.childDob || '').trim().slice(0, 10);
        const rawParentPhone = String(req.body?.parentPhone || '').trim();

        if (!rawChildName || !rawChildDob || !rawParentPhone) {
          return res.status(400).json({
            error:
              'Please enter your child’s full name, date of birth, and the parent telephone number used during admission to link your child’s profile.',
          });
        }
        if (!/^\d{4}-\d{2}-\d{2}$/.test(rawChildDob)) {
          return res.status(400).json({
            error: 'Please enter a valid child date of birth (YYYY-MM-DD).',
          });
        }

        const normalizedInputPhone = normalizeSmsPhone(rawParentPhone);
        const inputPhoneKey = normalizedInputPhone.slice(-9);
        if (inputPhoneKey.length < 9) {
          return res.status(400).json({
            error: 'Please enter a valid parent telephone number used during admission.',
          });
        }

        const normalizeName = (val: string) =>
          val
            .toLowerCase()
            .replace(/[^a-z0-9\s]/g, ' ')
            .replace(/\s+/g, ' ')
            .trim();
        const targetNameNorm = normalizeName(rawChildName);

        const { data: studentRows, error: stuErr } = await adminClient
          .from('students')
          .select('id, data')
          .eq('school_id', schoolId);
        if (stuErr) throw stuErr;

        const matchedIds: string[] = [];
        for (const sRow of studentRows || []) {
          const sd = (sRow.data && typeof sRow.data === 'object' ? sRow.data : {}) as Record<string, unknown>;
          const dobVal = String(sd.dateOfBirth || sd.dob || '').trim().slice(0, 10);
          if (dobVal !== rawChildDob) continue;

          const first = String(sd.firstName || '').trim();
          const middle = String(sd.otherNames || '').trim();
          const last = String(sd.lastName || '').trim();
          const candidateNames = new Set(
            [
              normalizeName(String(sd.fullName || '')),
              normalizeName(`${first} ${last}`),
              normalizeName(`${first} ${middle} ${last}`),
              normalizeName(`${last} ${first}`),
              normalizeName(`${last} ${first} ${middle}`),
            ].filter(Boolean)
          );
          if (!candidateNames.has(targetNameNorm)) continue;

          const candidatePhones = [
            String(sd.guardianPhone || ''),
            String(sd.fatherPhone || ''),
            String(sd.motherPhone || ''),
            String(sd.emergencyContactPhone || ''),
            ...(Array.isArray(sd.extraGuardians)
              ? (sd.extraGuardians as Array<{ phone?: string }>).map((g) => String(g?.phone || ''))
              : []),
          ]
            .map((p) => normalizeSmsPhone(p).slice(-9))
            .filter((k) => k.length >= 9);

          if (candidatePhones.includes(inputPhoneKey)) {
            matchedIds.push(String(sRow.id));
          }
        }

        if (matchedIds.length === 0) {
          return res.status(403).json({
            error:
              'We could not match a student record with that full name, date of birth, and parent telephone number. Please verify the exact details used during admission or contact your school.',
          });
        }

        inviteLinked = Array.from(new Set([...inviteLinked, ...matchedIds]));
        verifiedParentPhone = rawParentPhone;
      }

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
            phone: verifiedParentPhone || inviteRow.target_phone || existingMember?.phone || null,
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
          linked_student_ids: mergedLinked,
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
        const phoneToUpdate = verifiedParentPhone || String(inviteRow.target_phone || '');
        if (phoneToUpdate) {
          await adminClient
            .from('guardians')
            .update({ email: user.email })
            .eq('school_id', schoolId)
            .eq('phone', phoneToUpdate);
        }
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
      const { data: schMeta } = await adminRes.client
        .from('schools')
        .select('name, school_code, subscription_status, data')
        .eq('id', String(meta.school_id))
        .maybeSingle();
      const schData = (schMeta?.data && typeof schMeta.data === 'object' ? schMeta.data : {}) as Record<string, unknown>;
      const invLogoUrl = String(schData.logoUrl || meta.logo_url || '');
      const invPwaIcons = extractSchoolPwaIcons(schData);
      const invHasCurrentIcons = isPwaIconsCurrent(invPwaIcons, invLogoUrl);
      const invPortalSlug = String(
        schData.portalSlug || slugifySchoolName(String(schMeta?.name || meta.school_name || meta.school_code || ''))
      );
      return res.json({
        id: meta.id,
        inviteCode: meta.invite_code,
        schoolId: meta.school_id,
        schoolName: String(schMeta?.name || meta.school_name || 'EDUGAP School'),
        schoolCode: String(schMeta?.school_code || meta.school_code || ''),
        portalSlug: invPortalSlug || undefined,
        primaryColor: String(schData.primaryColor || '#064e3b'),
        logoUrl: invLogoUrl,
        logoVersion: invHasCurrentIcons ? invPwaIcons!.version : computeShortLogoVersion(invLogoUrl),
        hasCustomPwaIcons: invHasCurrentIcons,
        role: meta.default_role_hint || 'Teacher',
        inviteType: meta.invite_type,
        status: meta.status,
        expiresAt: meta.expires_at || undefined,
        maxUses: meta.max_uses ?? null,
        usageCount: meta.usage_count ?? 0,
        requiredFields: Array.isArray(meta.required_fields) ? meta.required_fields : [],
        defaultRoleHint: meta.default_role_hint || 'Teacher',
        subscriptionExpired: schMeta ? isSchoolSubscriptionExpired(schMeta) : false,
        subscriptionExpiresAt: schMeta ? getSchoolExpiryString(schMeta) : undefined,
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
      .select('name, school_code, subscription_status, data')
      .eq('id', String(invRow.school_id))
      .maybeSingle();
    const invExtra = (invRow.data && typeof invRow.data === 'object' ? invRow.data : {}) as Record<string, unknown>;
    const schExtra = (sch?.data && typeof sch.data === 'object' ? sch.data : {}) as Record<string, unknown>;

    const fbLogoUrl = String(schExtra.logoUrl || '');
    const fbPwaIcons = extractSchoolPwaIcons(schExtra);
    const fbHasCurrentIcons = isPwaIconsCurrent(fbPwaIcons, fbLogoUrl);
    const fbPortalSlug = String(
      schExtra.portalSlug || slugifySchoolName(String(sch?.name || invExtra.schoolName || invExtra.schoolCode || ''))
    );

    return res.json({
      id: invRow.id,
      inviteCode: invRow.invite_code,
      schoolId: invRow.school_id,
      schoolName: String(sch?.name || invExtra.schoolName || 'EDUGAP School'),
      schoolCode: String(sch?.school_code || invExtra.schoolCode || ''),
      portalSlug: fbPortalSlug || undefined,
      primaryColor: String(schExtra.primaryColor || '#064e3b'),
      logoUrl: fbLogoUrl,
      logoVersion: fbHasCurrentIcons ? fbPwaIcons!.version : computeShortLogoVersion(fbLogoUrl),
      hasCustomPwaIcons: fbHasCurrentIcons,
      role: String(invRow.role || 'Teacher'),
      inviteType: invRow.invite_type || 'direct',
      status: invRow.status,
      expiresAt: invRow.expires_at || undefined,
      maxUses: invRow.max_uses ?? null,
      usageCount: invRow.usage_count ?? 0,
      requiredFields: Array.isArray(invRow.required_fields) ? invRow.required_fields : [],
      defaultRoleHint: String(invRow.role || 'Teacher'),
      subscriptionExpired: sch ? isSchoolSubscriptionExpired(sch) : false,
      subscriptionExpiresAt: sch ? getSchoolExpiryString(sch) : undefined,
      createdAt: invRow.created_at,
    });
  });

  // Rate-limited subscription reactivation request (for expired/suspended schools from login modal or lock screen)
  app.post('/api/subscriptions/reactivate-request', async (req, res) => {
    const ip = getReqIp(req);
    if (!checkRateLimit(`reactivate_req:${ip}`, 6, 15 * 60 * 1000)) {
      return res.status(429).json({
        error: 'Too many reactivation requests. Please wait a few minutes before trying again.',
      });
    }
    const adminRes = getSupabaseAdminClient();
    if (!adminRes.ok || !adminRes.client) {
      return res.status(412).json({ error: adminRes.error || 'Supabase server not configured.' });
    }
    const adminClient = adminRes.client;
    const body = (req.body || {}) as {
      schoolId?: string;
      inviteCode?: string;
      contactName?: string;
      contactEmail?: string;
      contactPhone?: string;
      billingCycle?: string;
      note?: string;
    };

    const schoolId = String(body.schoolId || '').trim();
    const contactName = String(body.contactName || '').trim().slice(0, 120);
    const contactPhone = String(body.contactPhone || '').trim().slice(0, 40);
    const contactEmail = String(body.contactEmail || '').trim().toLowerCase().slice(0, 160);
    const billingCycle = ['monthly', 'quarterly', 'annual'].includes(String(body.billingCycle || ''))
      ? String(body.billingCycle)
      : 'annual';
    const note = String(body.note || '').trim().slice(0, 1000);
    const inviteCode = String(body.inviteCode || '').trim().slice(0, 120);

    if (!schoolId || !contactName || !contactPhone) {
      return res.status(400).json({
        error: 'schoolId, contactName, and contactPhone are required.',
      });
    }

    try {
      const { data: sch } = await adminClient
        .from('schools')
        .select('id, name, school_code, owner_uid, subscription_status, data')
        .eq('id', schoolId)
        .maybeSingle();
      if (!sch) {
        return res.status(404).json({ error: 'School record not found.' });
      }

      // Authorize caller via authenticated school membership OR a valid invite belonging to this school
      let authorized = false;
      const authHeader = String(req.headers.authorization || '');
      let requesterUid = '';
      if (authHeader.startsWith('Bearer ')) {
        const token = authHeader.slice(7).trim();
        const { data: userRes } = await adminClient.auth.getUser(token);
        if (userRes?.user) {
          requesterUid = userRes.user.id;
          if (String(sch.owner_uid || '') === requesterUid) {
            authorized = true;
          } else {
            const { data: mem } = await adminClient
              .from('school_members')
              .select('id')
              .eq('school_id', schoolId)
              .eq('uid', requesterUid)
              .maybeSingle();
            if (mem) authorized = true;
          }
        }
      }
      if (!authorized && inviteCode && /^[a-zA-Z0-9_-]{4,80}$/.test(inviteCode)) {
        const { data: inv } = await adminClient
          .from('portal_invites')
          .select('id, school_id, status')
          .or(`id.eq.${inviteCode},invite_code.eq.${inviteCode}`)
          .eq('school_id', schoolId)
          .neq('status', 'revoked')
          .maybeSingle();
        if (inv) authorized = true;
      }

      if (!authorized) {
        return res.status(403).json({
          error: 'Sign in with your school account or provide your school invite link to request reactivation.',
        });
      }

      const schoolName = String(sch.name || 'EDUGAP School');
      const schoolCode = String(sch.school_code || '');
      const ticketId = genId('tkt');
      const nowIso = new Date().toISOString();
      const expiredAt = getSchoolExpiryString(sch) || 'N/A';

      const ticketPayload = {
        id: ticketId,
        schoolId,
        schoolName,
        createdByUid: requesterUid || 'expired_login_requester',
        createdByName: contactName,
        category: 'billing_reactivation',
        subject: `Subscription Reactivation Request · ${schoolName} (${schoolCode})`,
        message: [
          `Preferred Renewal Cycle: ${billingCycle}`,
          `Contact Name: ${contactName}`,
          `Contact Phone: ${contactPhone}`,
          contactEmail ? `Contact Email: ${contactEmail}` : '',
          `Expired On: ${expiredAt}`,
          note ? `Notes / Payment Ref: ${note}` : '',
        ]
          .filter(Boolean)
          .join('\n'),
        priority: 'high',
        status: 'open',
        createdAt: nowIso,
      };

      await adminClient.from('support_tickets').insert({
        id: ticketId,
        school_id: schoolId,
        status: 'open',
        data: ticketPayload,
      });

      await adminClient.from('platform_activities').insert({
        id: genId('act'),
        actor_uid: requesterUid || 'expired_user',
        actor_email: contactEmail || 'unauthenticated-invite',
        action: 'SUBSCRIPTION_REACTIVATION_REQUESTED',
        target_type: 'school',
        target_id: schoolId,
        summary: `Reactivation requested for ${schoolName} (${schoolCode}) by ${contactName} (${contactPhone}) · Cycle: ${billingCycle}.`,
      });

      // Notify Platform Owner via Resend if configured (best-effort)
      const resendApiKey = (process.env.RESEND_API_KEY || '').trim();
      const resendFrom = (process.env.RESEND_FROM_EMAIL || '').trim();
      const ownerEmail = getPlatformOwnerEmail();
      if (resendApiKey && resendFrom && ownerEmail) {
        fetch('https://api.resend.com/emails', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${resendApiKey}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            from: resendFrom,
            to: [ownerEmail],
            subject: `Subscription Reactivation Request: ${schoolName} (${schoolCode})`,
            text: `${ticketPayload.subject}\n\n${ticketPayload.message}\n\nTicket ID: ${ticketId}`,
          }),
        }).catch(() => {});
      }

      return res.json({ ok: true, ticketId });
    } catch (err) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to submit reactivation request.',
      });
    }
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
      sendSms?: boolean;
      departmentName?: string;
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
    if (role === 'Non-Teaching Staff' && inviteType === 'direct') {
      return res.status(400).json({
        error: 'Non-teaching staff cannot log in to the portal. Open HR & Payroll and click "Send Payslip SMS" to send them their personal payslip download link.',
      });
    }

    const adminAllowed = await verifySchoolAdminAccess(adminClient, schoolId, user.id, isPlatformAdmin);
    if (!adminAllowed) {
      return res.status(403).json({ error: 'Only School Administrators or the CEO of EduGap may issue portal invitations.' });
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
        ...(body.departmentName ? { departmentName: String(body.departmentName).trim() } : {}),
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
      const schoolPortalSlug = slugifySchoolName(
        String(schoolExtra.portalSlug || schoolName || schoolRow?.school_code || '')
      );
      const signupUrl =
        inviteType === 'staff_join_link'
          ? `${originHeader}/join-school/${inviteId}`
          : schoolPortalSlug
            ? `${originHeader}/school/${encodeURIComponent(schoolPortalSlug)}?invite=${encodeURIComponent(inviteId)}&role=${encodeURIComponent(role)}`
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
      let smsResult:
        | {
            status: 'delivered' | 'requires_credentials' | 'failed' | 'skipped';
            detail: string;
            error?: string;
            sandbox?: boolean;
          }
        | undefined;
      const isStaffOrAdminInvite = inviteType !== 'staff_join_link' && STAFF_INVITE_ROLES.has(role);

      if (isStaffOrAdminInvite) {
        // School Administrators and Staff receive their login link and temporary password via SMS
        emailResult = {
          status: 'skipped',
          detail: `${role} login link and temporary password are delivered via SMS instead of email.`,
        };
        if (body.sendSms !== false && targetPhone) {
          // Use the school's custom Sender ID only after Arkesel approval; otherwise use the platform's approved default Sender ID
          const approvedSchoolSender =
            String(schoolExtra.smsSenderStatus || '').toLowerCase() === 'approved' && schoolExtra.smsSenderId
              ? sanitizeSenderId(String(schoolExtra.smsSenderId))
              : undefined;
          const deptLabel = String(body.departmentName || '').trim();
          const deptSuffix = deptLabel ? ` for ${deptLabel}` : '';
          const isHodRole = role === 'Departmental Head';
          const smsMessage = isHodRole
            ? temporaryPassword
              ? `EDUGAP (${schoolName}): You are appointed Departmental Head${deptSuffix}. Login Link: ${signupUrl}${
                  targetEmail ? ` | Email: ${targetEmail}` : ''
                } | Temp Password: ${temporaryPassword}. Log in to change your password and draw the academic timetable for learning.`
              : accountStatus === 'existing_active_account'
                ? `EDUGAP (${schoolName}): You are appointed Departmental Head${deptSuffix}. Login Link: ${signupUrl}. Sign in with your existing password and draw the academic timetable for learning.`
                : `EDUGAP (${schoolName}): You are appointed Departmental Head${deptSuffix}. Login Link: ${signupUrl}. Please sign in and draw the academic timetable for learning.`
            : temporaryPassword
              ? `EDUGAP (${schoolName}): Your ${role} account is ready. Login Link: ${signupUrl}${
                  targetEmail ? ` | Email: ${targetEmail}` : ''
                } | Temp Password: ${temporaryPassword} (Change password after login)`
              : accountStatus === 'existing_active_account'
                ? `EDUGAP (${schoolName}): Your ${role} portal link is ready. Sign in with your existing password: ${signupUrl}`
                : `EDUGAP (${schoolName}): Your ${role} portal link is ready. Activate here: ${signupUrl}`;
          const sentSms = await sendServerSms({
            adminClient,
            senderId: approvedSchoolSender,
            recipient: targetPhone,
            message: smsMessage,
          });
          smsResult = {
            status: sentSms.status,
            detail: sentSms.detail,
            sandbox: sentSms.sandbox,
            error: sentSms.status !== 'delivered' ? sentSms.detail : undefined,
          };
        } else if (body.sendSms !== false && !targetPhone) {
          smsResult = {
            status: 'skipped',
            detail: 'No phone number provided for SMS delivery.',
            error: 'Enter a phone number to send the login link and temporary password via SMS.',
          };
        }
      } else if (inviteType !== 'staff_join_link' && targetEmail) {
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
        smsResult,
      });
    } catch (err) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to provision portal invite.',
      });
    }
  });

  // Resend SMS for an existing pending portal invite (e.g. School Administrator or Staff)
  app.post('/api/invites/resend-sms', async (req, res) => {
    const ip = getReqIp(req);
    if (!checkRateLimit(`resend_sms:${ip}`, 15, 60000)) {
      return res.status(429).json({ error: 'Too many SMS resend requests. Please wait a moment.' });
    }
    const ctx = await authenticateBearer(req, res);
    if (!ctx) return;

    const { schoolId, inviteId, phone, appOrigin, regeneratePassword } = (req.body || {}) as {
      schoolId?: string;
      inviteId?: string;
      phone?: string;
      appOrigin?: string;
      regeneratePassword?: boolean;
    };

    const cleanSchoolId = String(schoolId || '').trim();
    const cleanInviteId = String(inviteId || '').trim();
    if (!cleanSchoolId || !cleanInviteId) {
      return res.status(400).json({ error: 'schoolId and inviteId are required.' });
    }

    const adminAllowed =
      hasPlatformPermission(ctx, 'manage_schools') ||
      (await verifySchoolAdminAccess(ctx.adminClient, cleanSchoolId, ctx.user.id, ctx.isPlatformAdmin));
    if (!adminAllowed) {
      return res.status(403).json({ error: 'Only School Administrators or authorized platform staff may resend invite SMS.' });
    }

    try {
      const { data: invRow } = await ctx.adminClient
        .from('portal_invites')
        .select('*')
        .eq('id', cleanInviteId)
        .eq('school_id', cleanSchoolId)
        .maybeSingle();

      if (!invRow) {
        return res.status(404).json({ error: 'Portal invite not found.' });
      }
      const inviteStatus = String(invRow.status || '');
      const invRole = String(invRow.role || 'Staff');
      const isClaimedSchoolAdmin = inviteStatus === 'claimed' && invRole === 'School Administrator';
      if (inviteStatus !== 'pending' && !isClaimedSchoolAdmin) {
        return res.status(400).json({ error: 'Only pending invitations (or approved School Administrator links) can have their SMS resent.' });
      }

      const recipientPhone = String(phone || invRow.target_phone || '').trim();
      if (!recipientPhone) {
        return res.status(400).json({
          ok: false,
          smsResult: {
            status: 'skipped',
            detail: 'No phone number provided for SMS delivery.',
            error: 'Enter a valid phone number before resending SMS.',
          },
        });
      }

      const { data: schoolRow } = await ctx.adminClient
        .from('schools')
        .select('*')
        .eq('id', cleanSchoolId)
        .maybeSingle();
      const schoolExtra = (schoolRow?.data && typeof schoolRow.data === 'object' ? schoolRow.data : {}) as Record<string, unknown>;
      const schoolName = String(schoolRow?.name || schoolExtra.name || 'EDUGAP School');
      const schoolCode = String(schoolRow?.school_code || schoolExtra.schoolCode || '');
      const invExtra = (invRow.data && typeof invRow.data === 'object' ? invRow.data : {}) as Record<string, unknown>;
      let portalSlug = String(schoolExtra.portalSlug || invExtra.portalSlug || '').trim();
      if (!portalSlug && invRole === 'School Administrator' && schoolName) {
        portalSlug = await resolveUniqueSchoolSlug(ctx.adminClient, schoolName, schoolCode || cleanSchoolId);
        await ctx.adminClient
          .from('schools')
          .update({ data: { ...schoolExtra, portalSlug } })
          .eq('id', cleanSchoolId);
      }

      if (phone && phone.trim() !== String(invRow.target_phone || '').trim()) {
        const nextData = {
          ...invExtra,
          targetPhone: recipientPhone,
        };
        await ctx.adminClient
          .from('portal_invites')
          .update({ target_phone: recipientPhone, data: nextData })
          .eq('id', cleanInviteId);
      }

      const originHeader =
        typeof appOrigin === 'string' && /^https?:\/\/[a-zA-Z0-9.-]+(:\d+)?$/.test(appOrigin.trim())
          ? appOrigin.trim()
          : getSafeOrigin(req);
      const role = invRole;
      const targetEmail = String(invRow.target_email || '').trim().toLowerCase();
      const targetName = String(invRow.target_name || '').trim();
      const inviteType = String(invRow.invite_type || 'direct');
      const resolvedPortalSlug = slugifySchoolName(portalSlug || schoolName || '');
      const signupUrl =
        inviteType === 'staff_join_link'
          ? `${originHeader}/join-school/${cleanInviteId}`
          : role === 'School Administrator' && resolvedPortalSlug && isClaimedSchoolAdmin
            ? `${originHeader}/school/${encodeURIComponent(resolvedPortalSlug)}`
            : resolvedPortalSlug
              ? `${originHeader}/school/${encodeURIComponent(resolvedPortalSlug)}?invite=${encodeURIComponent(cleanInviteId)}&role=${encodeURIComponent(role)}`
              : `${originHeader}/?invite=${encodeURIComponent(cleanInviteId)}&role=${encodeURIComponent(role)}`;

      let temporaryPassword: string | undefined;
      let accountStatus: ProvisionAccountStatus | undefined;
      let accountDetail: string | undefined;

      // Never overwrite the password of an already-claimed School Administrator signup account
      if (isClaimedSchoolAdmin) {
        accountStatus = 'existing_signup';
        accountDetail = 'Linked to the applicant’s signup account — they sign in at the school portal link with the email and password they signed up with.';
      } else if (regeneratePassword && inviteType !== 'staff_join_link' && STAFF_INVITE_ROLES.has(role) && targetEmail) {
        const provisioned = await provisionStaffAuthWithTempPassword({
          adminClient: ctx.adminClient,
          email: targetEmail,
          displayName: targetName,
          schoolId: cleanSchoolId,
          inviteId: cleanInviteId,
          role,
        });
        temporaryPassword = provisioned.temporaryPassword;
        accountStatus = provisioned.accountStatus;
        accountDetail = provisioned.detail;
      }

      const approvedSchoolSender =
        String(schoolExtra.smsSenderStatus || '').toLowerCase() === 'approved' && schoolExtra.smsSenderId
          ? sanitizeSenderId(String(schoolExtra.smsSenderId))
          : undefined;

      const resendDeptLabel = String(invExtra.departmentName || '').trim();
      const resendDeptSuffix = resendDeptLabel ? ` for ${resendDeptLabel}` : '';
      const isHodResend = role === 'Departmental Head';
      const smsMessage = isClaimedSchoolAdmin
        ? `EDUGAP Approved: ${schoolName} is active! Sign in to your school portal using the email and password you signed up with: ${signupUrl}`
        : isHodResend
          ? temporaryPassword
            ? `EDUGAP (${schoolName}): You are appointed Departmental Head${resendDeptSuffix}. Login Link: ${signupUrl}${
                targetEmail ? ` | Email: ${targetEmail}` : ''
              } | Temp Password: ${temporaryPassword}. Log in to change your password and draw the academic timetable for learning.`
            : accountStatus === 'existing_active_account'
              ? `EDUGAP (${schoolName}): You are appointed Departmental Head${resendDeptSuffix}. Login Link: ${signupUrl}. Sign in with your existing password and draw the academic timetable for learning.`
              : `EDUGAP (${schoolName}): You are appointed Departmental Head${resendDeptSuffix}. Login Link: ${signupUrl}. Please sign in and draw the academic timetable for learning.`
          : temporaryPassword
            ? `EDUGAP (${schoolName}): Your ${role} account is ready. Login Link: ${signupUrl}${
                targetEmail ? ` | Email: ${targetEmail}` : ''
              } | Temp Password: ${temporaryPassword} (Change password after login)`
            : accountStatus === 'existing_active_account'
              ? `EDUGAP (${schoolName}): Your ${role} portal link is ready. Sign in with your existing password: ${signupUrl}`
              : `EDUGAP (${schoolName}): Your ${role} portal link is ready. Sign in here: ${signupUrl}`;

      const sentSms = await sendServerSms({
        adminClient: ctx.adminClient,
        senderId: approvedSchoolSender,
        recipient: recipientPhone,
        message: smsMessage,
      });

      const smsResult = {
        status: sentSms.status,
        detail: sentSms.detail,
        sandbox: sentSms.sandbox,
        senderUsed: sentSms.senderUsed,
        recipient: sentSms.recipient,
        error: sentSms.status !== 'delivered' ? sentSms.detail : undefined,
      };

      return res.json({
        ok: sentSms.status === 'delivered' && !sentSms.sandbox,
        inviteId: cleanInviteId,
        targetPhone: recipientPhone,
        signupUrl,
        temporaryPassword,
        accountStatus,
        accountDetail,
        smsResult,
      });
    } catch (err) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to resend invite SMS.',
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
      return res.status(403).json({ error: 'Only School Administrators or the CEO of EduGap may dispatch portal invitations.' });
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
      .select('name, school_code, data')
      .eq('id', schoolId)
      .maybeSingle();

    const origin = getSafeOrigin(req);
    const schData = (sch?.data && typeof sch.data === 'object' ? sch.data : {}) as Record<string, unknown>;
    const schSlug = slugifySchoolName(String(schData.portalSlug || sch?.name || sch?.school_code || ''));
    const resolvedLink =
      signupUrl && signupUrl.startsWith(origin) && !signupUrl.includes('/?invite=')
        ? signupUrl
        : schSlug
          ? `${origin}/school/${encodeURIComponent(schSlug)}?invite=${encodeURIComponent(inviteId)}&role=${encodeURIComponent(role || String(inv.role))}`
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
      return res.status(403).json({ error: 'Only School Administrators or the CEO of EduGap may link guardians to students.' });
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
      const { data: sch } = await ctx.adminClient
        .from('schools')
        .select('id, name, school_code, data')
        .eq('id', schoolId)
        .maybeSingle();
      const schExtra = (sch?.data && typeof sch.data === 'object' ? sch.data : {}) as Record<string, unknown>;
      if (existingInv && existingInv.status !== 'revoked') {
        await ctx.adminClient
          .from('portal_invites')
          .update({ linked_student_ids: mergedIds })
          .eq('id', inviteId);
      } else {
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

      const parentPortalSlug = slugifySchoolName(
        String(schExtra.portalSlug || sch?.name || sch?.school_code || '')
      );
      return res.json({
        inviteId,
        signupUrl: parentPortalSlug
          ? `${origin}/school/${encodeURIComponent(parentPortalSlug)}?invite=${encodeURIComponent(inviteId)}&role=Parent`
          : `${origin}/?invite=${encodeURIComponent(inviteId)}&role=Parent`,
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
          finalRole === 'Non-Teaching Staff'
            ? 'Non-Teaching'
            : finalRole === 'Teacher' || finalRole === 'Class Teacher' || finalRole === 'Departmental Head'
              ? 'Teaching'
              : appData.staffCategory === 'Teaching'
                ? 'Teaching'
                : 'Non-Teaching';

        const isNonTeachingOnly = finalRole === 'Non-Teaching Staff';
        const nowIso = new Date().toISOString();
        const origin = getSafeOrigin(req);
        const payslipToken = isNonTeachingOnly
          ? `psl_${crypto.randomBytes(18).toString('hex')}`
          : undefined;
        const payslipLink = payslipToken
          ? `${origin}/payslip/${encodeURIComponent(payslipToken)}`
          : undefined;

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
          department: String(appData.department || appData.departmentOrSubject || (isNonTeachingOnly ? 'Support Services' : 'Academics')),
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
          ...(payslipToken
            ? {
                payslipToken,
                payslipTokenCreatedAt: nowIso,
                noPortalLogin: true,
              }
            : {}),
        };

        await adminClient.from('employees').insert({
          id: empId,
          school_id: schoolId,
          email: String(appRow.email || ''),
          data: empData,
        });

        // Non-teaching staff do NOT receive portal login access — only an SMS link to view & download their payslips.
        if (isNonTeachingOnly && payslipLink) {
          await adminClient.from('school_members').upsert(
            {
              id: String(appRow.applicant_uid),
              school_id: schoolId,
              uid: String(appRow.applicant_uid),
              email: String(appRow.email),
              display_name: String(appRow.full_name),
              phone: String(appRow.phone || ''),
              role: 'Non-Teaching Staff',
              employee_id: empId,
              status: 'suspended',
            },
            { onConflict: 'school_id,uid' }
          );

          await adminClient
            .from('users_profile')
            .update({
              role: 'Non-Teaching Staff',
              school_id: schoolId,
              employee_id: empId,
              status: 'suspended',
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
                noPortalLogin: true,
                payslipLink,
              },
            })
            .eq('id', applicationId);

          const sms = await sendServerSms({
            adminClient,
            senderId,
            recipient: String(appRow.phone || ''),
            message: `EDUGAP (${schoolName}): Welcome ${appRow.full_name}! You have been added as ${finalRole}. Non-teaching staff do not need to log in. Use this link anytime to view and download your payslips: ${payslipLink}`,
          });

          return res.json({
            employeeId: empId,
            noPortalLogin: true,
            payslipLink,
            sms,
          });
        }

        const personalInviteId = `inv_${crypto.randomBytes(4).toString('hex')}`;
        const expiresAt = new Date(Date.now() + 365 * 86400000).toISOString();
        const schExtra = (schoolRow?.data && typeof schoolRow.data === 'object' ? schoolRow.data : {}) as Record<string, unknown>;
        const staffPortalSlug = slugifySchoolName(
          String(schExtra.portalSlug || schoolRow?.name || schoolRow?.school_code || '')
        );
        const staffPortalLink = staffPortalSlug
          ? `${origin}/school/${encodeURIComponent(staffPortalSlug)}?invite=${encodeURIComponent(personalInviteId)}&role=${encodeURIComponent(finalRole)}`
          : `${origin}/?invite=${encodeURIComponent(personalInviteId)}&role=${encodeURIComponent(finalRole)}`;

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
            message: `EDUGAP (${schoolName}): Welcome ${appRow.full_name}! You have been approved as ${finalRole}. Log in here to view your welcome page and assigned duties: ${staffPortalLink}`,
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
      const nextRole = role || String(mem.role || '');
      if (nextRole === 'Non-Teaching Staff' && status === 'active') {
        return res.status(400).json({
          error: 'Non-teaching staff cannot have portal login access enabled. Send them their payslip SMS link from HR & Payroll instead.',
        });
      }

      const memUpdate: Record<string, unknown> = {};
      const userUpdate: Record<string, unknown> = {};
      if (role) {
        memUpdate.role = role;
        userUpdate.role = role;
      }
      if (nextRole === 'Non-Teaching Staff') {
        memUpdate.status = 'suspended';
        userUpdate.status = 'suspended';
      } else if (status === 'active' || status === 'suspended') {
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
    if (!hasPlatformPermission(ctx, 'manage_applications')) {
      return res.status(403).json({ error: 'Permission required: School Registration Requests.' });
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
      const portalSlug = await resolveUniqueSchoolSlug(adminClient, String(appRow.school_name || ''), schoolCode);
      const applicantUidRaw = String(appData.applicantUid || '').trim();
      let existingSignupUser: { id: string; email?: string; user_metadata?: Record<string, unknown> } | null = null;
      if (applicantUidRaw) {
        const { data: authLookup } = await adminClient.auth.admin.getUserById(applicantUidRaw).catch(() => ({ data: null }));
        if (authLookup?.user?.id) {
          existingSignupUser = authLookup.user;
        }
      }

      const schoolPortalUrl = `${origin}/school/${portalSlug}`;
      const activationLink = existingSignupUser
        ? schoolPortalUrl
        : `${schoolPortalUrl}?invite=${encodeURIComponent(inviteId)}&role=${encodeURIComponent('School Administrator')}&activate=admin`;
      const plan = subscriptionPlan || 'STANDARD';
      const nowIso = new Date().toISOString();
      const ownerUidForSchool = existingSignupUser ? existingSignupUser.id : user.id;

      const schoolData = {
        id: schoolId,
        schoolCode,
        portalSlug,
        name: appRow.school_name,
        schoolType: String(appData.schoolType || 'Primary School'),
        registrationNumber: String(appData.registrationNumber || ''),
        country: String(appData.country || 'Ghana'),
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
        ownerUid: ownerUidForSchool,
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
          owner_uid: ownerUidForSchool,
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

      await seedDefaultSchoolTables(
        adminClient,
        schoolId,
        schoolCode,
        undefined,
        String(appData.schoolType || 'Primary School')
      );

      const expiresAt = new Date(Date.now() + 30 * 86400000).toISOString();
      const invitePayload = {
        id: inviteId,
        inviteCode: inviteId,
        schoolId,
        schoolName: appRow.school_name,
        schoolCode,
        portalSlug,
        role: 'School Administrator',
        targetName: String(appData.proposedAdminName || 'School Administrator'),
        targetPhone: String(appData.proposedAdminPhone || appData.phone || ''),
        targetEmail: String(existingSignupUser?.email || appRow.proposed_admin_email || ''),
        inviteType: 'direct',
        activationCode,
        expiresAt,
        maxUses: 1,
        usageCount: existingSignupUser ? 1 : 0,
        status: existingSignupUser ? 'claimed' : 'pending',
        claimedByUid: existingSignupUser?.id,
        claimedByEmail: existingSignupUser?.email,
        createdByUid: user.id,
        createdAt: nowIso,
      };

      await adminClient.from('portal_invites').insert({
        id: inviteId,
        invite_code: inviteId,
        school_id: schoolId,
        role: 'School Administrator',
        invite_type: 'direct',
        status: existingSignupUser ? 'claimed' : 'pending',
        target_name: invitePayload.targetName,
        target_phone: invitePayload.targetPhone,
        target_email: invitePayload.targetEmail,
        activation_code: activationCode,
        expires_at: expiresAt,
        max_uses: 1,
        usage_count: existingSignupUser ? 1 : 0,
        claimed_by_uid: existingSignupUser?.id || null,
        claimed_by_email: existingSignupUser?.email || null,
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
        status: existingSignupUser ? 'claimed' : 'pending',
        expires_at: expiresAt,
        max_uses: 1,
        usage_count: existingSignupUser ? 1 : 0,
        required_fields: [],
        default_role_hint: 'School Administrator',
      });

      let adminProvision: { temporaryPassword?: string; accountStatus: string };
      if (existingSignupUser) {
        const applicantEmail = String(existingSignupUser.email || appRow.proposed_admin_email || '').trim().toLowerCase();
        const applicantDisplayName = String(
          invitePayload.targetName ||
            (existingSignupUser.user_metadata?.displayName as string | undefined) ||
            applicantEmail.split('@')[0] ||
            'School Administrator'
        );

        const { data: existingProf } = await adminClient
          .from('users_profile')
          .select('role, school_id')
          .eq('uid', existingSignupUser.id)
          .maybeSingle();

        const isOwnerSubmitting =
          existingProf?.role === 'Platform Super Admin' ||
          applicantEmail === getPlatformOwnerEmail();

        if (!isOwnerSubmitting) {
          await adminClient.from('users_profile').upsert({
            uid: existingSignupUser.id,
            email: applicantEmail,
            display_name: applicantDisplayName,
            role: 'School Administrator',
            school_id: schoolId,
            status: 'active',
            updated_at: nowIso,
          });
        }

        await adminClient.from('school_members').upsert(
          {
            school_id: schoolId,
            uid: existingSignupUser.id,
            email: applicantEmail,
            display_name: applicantDisplayName,
            role: 'School Administrator',
            status: 'active',
            invite_id: inviteId,
            data: {
              uid: existingSignupUser.id,
              schoolId,
              email: applicantEmail,
              displayName: applicantDisplayName,
              role: 'School Administrator',
              status: 'active',
              inviteId,
              joinedAt: nowIso,
            },
          },
          { onConflict: 'school_id,uid' }
        );

        adminProvision = { accountStatus: 'existing_signup' };
      } else {
        // Legacy applications submitted before signup requirement
        adminProvision = await provisionStaffAuthWithTempPassword({
          adminClient,
          email: String(appRow.proposed_admin_email || ''),
          displayName: invitePayload.targetName,
          schoolId,
          inviteId,
          role: 'School Administrator',
        });
      }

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
            portalSlug,
            portalUrl: activationLink,
            reviewedByUid: user.id,
            reviewedAt: nowIso,
          },
        })
        .eq('id', applicationId);

      await adminClient
        .from('application_statuses')
        .update({
          status: 'Approved',
          review_notes: existingSignupUser
            ? `Approved as ${schoolCode}. School portal link sent via SMS — sign in with your signup email and password.`
            : `Approved as ${schoolCode}. School Administrator login link sent via SMS.`,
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

      const emailRes = {
        status: 'skipped' as const,
        detail: 'School Administrator portal link is delivered via SMS.',
      };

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

      const smsMessage = existingSignupUser
        ? `EDUGAP Approved: ${appRow.school_name} is now active! Sign in to your school portal using the email and password you signed up with: ${schoolPortalUrl}`
        : adminProvision.temporaryPassword
          ? `EDUGAP Approved: ${appRow.school_name} (${schoolCode}) is active! Portal Login Link: ${activationLink} | Email: ${appRow.proposed_admin_email} | Temp Password: ${adminProvision.temporaryPassword} (Change password after login)`
          : `EDUGAP Approved: ${appRow.school_name} (${schoolCode}) is active! Activate School Admin portal: ${activationLink} Code: ${activationCode}`;

      const { data: latestSch } = await adminClient.from('schools').select('*').eq('id', schoolId).maybeSingle();
      const latestSchData = (latestSch?.data && typeof latestSch.data === 'object' ? latestSch.data : {}) as Record<string, unknown>;
      const approvedSchoolSender =
        String(latestSchData.smsSenderStatus || '').toLowerCase() === 'approved' && latestSchData.smsSenderId
          ? sanitizeSenderId(String(latestSchData.smsSenderId))
          : undefined;

      const sms = await sendServerSms({
        adminClient,
        senderId: approvedSchoolSender,
        recipient: invitePayload.targetPhone,
        message: smsMessage,
      });

      return res.json({
        school: mapSchoolRowToModel((latestSch || insertedSchool) as Record<string, unknown>),
        inviteId,
        targetPhone: invitePayload.targetPhone,
        portalSlug,
        activationCode,
        activationLink,
        temporaryPassword: adminProvision.temporaryPassword,
        accountStatus: adminProvision.accountStatus,
        smsStatus: sms.status,
        smsDetail: sms.detail,
        smsSandbox: sms.sandbox,
        smsSenderUsed: sms.senderUsed,
        smsRecipient: sms.recipient,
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
    if (!hasPlatformPermission(ctx, 'manage_applications')) {
      return res.status(403).json({ error: 'Permission required: School Registration Requests.' });
    }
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

  // Platform Owner: Suspend or Reactivate School (extends expiry if currently expired)
  app.post('/api/admin/schools/status', async (req, res) => {
    const ctx = await authenticateBearer(req, res);
    if (!ctx) return;
    if (!hasPlatformPermission(ctx, 'manage_schools')) {
      return res.status(403).json({ error: 'Permission required: Manage Schools.' });
    }
    const { user, adminClient } = ctx;
    const { schoolId, schoolName, subscriptionStatus, reason, extendDays } = req.body as {
      schoolId?: string;
      schoolName?: string;
      subscriptionStatus?: string;
      reason?: string;
      extendDays?: number;
    };
    if (!schoolId || !subscriptionStatus) {
      return res.status(400).json({ error: 'schoolId and subscriptionStatus are required.' });
    }
    try {
      let nextExpiryIso: string | undefined;
      const updatePayload: Record<string, unknown> = {
        approved: true,
        subscription_status: subscriptionStatus,
        status_reason: reason || null,
      };

      if (subscriptionStatus === 'active') {
        const { data: currentSch } = await adminClient
          .from('schools')
          .select('subscription_status, data')
          .eq('id', schoolId)
          .maybeSingle();
        const extra =
          currentSch?.data && typeof currentSch.data === 'object'
            ? { ...(currentSch.data as Record<string, unknown>) }
            : {};
        const wasExpired = currentSch ? isSchoolSubscriptionExpired(currentSch) : false;
        const requestedExtend =
          typeof extendDays === 'number' && Number.isFinite(extendDays) && extendDays > 0
            ? Math.min(3660, Math.floor(extendDays))
            : wasExpired
              ? 30
              : 0;
        if (requestedExtend > 0) {
          nextExpiryIso = new Date(Date.now() + requestedExtend * 86400000).toISOString();
          extra.subscriptionExpiresAt = nextExpiryIso;
          extra.trialEndsAt = nextExpiryIso;
          extra.subscriptionStatus = 'active';
          updatePayload.data = extra;
        }
      }

      await adminClient
        .from('schools')
        .update(updatePayload)
        .eq('id', schoolId);

      await adminClient.from('platform_activities').insert({
        id: genId('act'),
        actor_uid: user.id,
        actor_email: user.email || getPlatformOwnerEmail(),
        action: subscriptionStatus === 'suspended' ? 'SCHOOL_SUSPENDED' : 'SCHOOL_ACTIVATED',
        target_type: 'school',
        target_id: schoolId,
        summary: `${subscriptionStatus === 'suspended' ? 'Suspended' : 'Reactivated'} ${schoolName || schoolId}${
          nextExpiryIso ? ` (extended through ${nextExpiryIso.slice(0, 10)})` : ''
        }${reason ? ` — ${reason}` : ''}`,
      });

      return res.json({ ok: true, subscriptionExpiresAt: nextExpiryIso });
    } catch (err) {
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to update school status.' });
    }
  });

  // Full list of school-scoped Supabase tables to explicitly wipe when deleting a school
  const SCHOOL_SCOPED_PURGE_TABLES = [
    'academic_years',
    'attendance',
    'audit_logs',
    'boarding_houses',
    'book_issues',
    'chart_of_accounts',
    'chat_messages',
    'classes',
    'complaints',
    'employees',
    'expenses',
    'fee_structures',
    'guardians',
    'invoices',
    'journal_entries',
    'learning_materials',
    'library_books',
    'notifications',
    'payments',
    'payroll_runs',
    'portal_invites',
    'public_invite_meta',
    'school_members',
    'sms_topups',
    'staff_applications',
    'students',
    'subjects',
    'support_tickets',
    'terms',
    'timetables',
    'vehicles',
    'welfare_records',
  ];

  // Shared helper to safely ignore optional missing-table errors during cascade purges
  const safeSupabaseDelete = async (
    promiseLike: PromiseLike<{ error?: { message?: string } | null }>
  ) => {
    try {
      await promiseLike;
    } catch {
      // Continue wiping remaining tables even if an optional table is absent
    }
  };

  // Shared helper for permanently deleting a user and all associated records from Supabase + Auth
  const deleteUserCompletelyFromSupabase = async (params: {
    adminClient: SupabaseClient;
    targetUid: string;
    targetEmail?: string;
    targetPhone?: string;
  }): Promise<{ deletedAuthUser: boolean; deletedTables: number }> => {
    const { adminClient, targetUid } = params;
    let cleanEmail = String(params.targetEmail || '').trim().toLowerCase();
    let cleanPhone = String(params.targetPhone || '').trim();
    let deletedTables = 0;

    // Resolve email/phone from users_profile and auth.users before deleting them
    try {
      const { data: prof } = await adminClient
        .from('users_profile')
        .select('email')
        .eq('uid', targetUid)
        .maybeSingle();
      if (!cleanEmail && prof?.email) {
        cleanEmail = String(prof.email).trim().toLowerCase();
      }
    } catch {
      // Ignore profile lookup errors
    }

    try {
      const authRes = await adminClient.auth.admin.getUserById(targetUid);
      const au = authRes.data?.user;
      if (!cleanEmail && au?.email) cleanEmail = String(au.email).trim().toLowerCase();
      if (!cleanPhone && au?.phone) cleanPhone = String(au.phone).trim();
      const meta = (au?.user_metadata && typeof au.user_metadata === 'object' ? au.user_metadata : {}) as Record<string, unknown>;
      if (!cleanPhone && typeof meta.phone === 'string') cleanPhone = meta.phone.trim();
    } catch {
      // Auth user may already be removed
    }

    // Collect member phones & linked invite IDs for thorough cleanup
    const normalizedPhones = new Set<string>();
    if (cleanPhone) normalizedPhones.add(normalizeSmsPhone(cleanPhone));
    try {
      const { data: memRows } = await adminClient
        .from('school_members')
        .select('phone')
        .eq('uid', targetUid);
      for (const m of memRows || []) {
        if (m.phone) normalizedPhones.add(normalizeSmsPhone(String(m.phone)));
      }
    } catch {
      // Ignore
    }

    // Remove from platform team list if present
    try {
      const members = await readPlatformTeamMembers(adminClient);
      if (members.some((m) => m.userId === targetUid)) {
        const nextMembers = members.filter((m) => m.userId !== targetUid);
        await writePlatformTeamMembers(adminClient, nextMembers, 'system-delete');
      }
    } catch {
      // Ignore
    }

    // Remove school memberships
    await safeSupabaseDelete(adminClient.from('school_members').delete().eq('uid', targetUid));
    deletedTables += 1;

    // Remove staff applications submitted by this user
    await safeSupabaseDelete(adminClient.from('staff_applications').delete().eq('applicant_uid', targetUid));
    if (cleanEmail) {
      await safeSupabaseDelete(adminClient.from('staff_applications').delete().ilike('email', cleanEmail));
      // Remove pending/claimed personal portal invites and public metadata for this email
      try {
        const { data: invRows } = await adminClient
          .from('portal_invites')
          .select('id')
          .ilike('target_email', cleanEmail);
        const invIds = (invRows || []).map((r) => String(r.id || '')).filter(Boolean);
        if (invIds.length > 0) {
          await safeSupabaseDelete(adminClient.from('public_invite_meta').delete().in('id', invIds));
        }
      } catch {
        // Ignore
      }
      await safeSupabaseDelete(adminClient.from('portal_invites').delete().ilike('target_email', cleanEmail));
      await safeSupabaseDelete(adminClient.from('employees').delete().ilike('email', cleanEmail));
      await safeSupabaseDelete(adminClient.from('guardians').delete().ilike('email', cleanEmail));
      await safeSupabaseDelete(adminClient.from('patronage_leads').delete().ilike('email', cleanEmail));
      deletedTables += 5;
    }

    // Remove support tickets created by this user
    await safeSupabaseDelete(
      adminClient.from('support_tickets').delete().filter('data->>createdByUid', 'eq', targetUid)
    );
    if (cleanEmail) {
      await safeSupabaseDelete(
        adminClient.from('support_tickets').delete().filter('data->>createdByEmail', 'ilike', cleanEmail)
      );
    }

    // Remove SMS OTP secrets for this user's phone/email
    for (const normPhone of normalizedPhones) {
      if (normPhone.length >= 9) {
        const signupScope = `sms_otp:${crypto.createHash('sha256').update(normPhone).digest('hex').slice(0, 32)}`;
        await safeSupabaseDelete(adminClient.from('gateway_secrets').delete().eq('scope_id', signupScope));
        if (cleanEmail) {
          const phoneKey9 = normPhone.slice(-9);
          const resetScope = `sms_pw_reset:${crypto.createHash('sha256').update(`${cleanEmail}|${phoneKey9}`).digest('hex').slice(0, 32)}`;
          await safeSupabaseDelete(adminClient.from('gateway_secrets').delete().eq('scope_id', resetScope));
        }
      }
    }

    // Remove activity logs tied to this user
    await safeSupabaseDelete(adminClient.from('platform_activities').delete().eq('actor_uid', targetUid));
    await safeSupabaseDelete(adminClient.from('platform_activities').delete().eq('target_id', targetUid));

    // Delete user profile row
    await safeSupabaseDelete(adminClient.from('users_profile').delete().eq('uid', targetUid));
    deletedTables += 1;

    // Permanently delete Supabase Auth login
    let deletedAuthUser = false;
    try {
      const { error: authDelErr } = await adminClient.auth.admin.deleteUser(targetUid);
      if (!authDelErr) {
        deletedAuthUser = true;
      } else if (String(authDelErr.message || '').toLowerCase().includes('not found')) {
        deletedAuthUser = true;
      }
    } catch {
      deletedAuthUser = false;
    }

    invalidateBearerUserCache(targetUid);
    invalidatePlatformAuthCache();
    return { deletedAuthUser, deletedTables };
  };

  // Shared helper for permanently deleting a school tenant and ALL related records from Supabase + Auth
  const deleteSchoolTenantCascade = async (params: {
    adminClient: SupabaseClient;
    actorUid: string;
    actorEmail: string;
    schoolId: string;
    schoolName: string;
    schoolCode: string;
    excludeApplicationId?: string;
    deleteExclusiveUsers?: boolean;
  }): Promise<{ deletedUsersCount: number; deletedApplicationsCount: number }> => {
    const {
      adminClient,
      actorUid,
      actorEmail,
      schoolId,
      schoolName,
      schoolCode,
      excludeApplicationId,
      deleteExclusiveUsers = true,
    } = params;

    // Identify protected owner & active platform team UIDs (never delete them)
    const [{ data: adminRows }, teamMembers] = await Promise.all([
      adminClient.from('platform_admins').select('user_id').eq('status', 'active'),
      readPlatformTeamMembers(adminClient).catch(() => []),
    ]);
    const protectedUids = new Set(
      (adminRows || []).map((r) => String(r.user_id || '')).filter(Boolean)
    );
    for (const tm of teamMembers) {
      if (tm.userId) protectedUids.add(String(tm.userId));
    }
    protectedUids.add(actorUid);

    // Collect every user UID linked to this school via users_profile or school_members
    const [{ data: linkedProfiles }, { data: linkedMembers }] = await Promise.all([
      adminClient.from('users_profile').select('uid, email, role').eq('school_id', schoolId),
      adminClient.from('school_members').select('uid, email, phone').eq('school_id', schoolId),
    ]);

    const candidateUserMap = new Map<string, { email?: string; phone?: string }>();
    for (const p of linkedProfiles || []) {
      const uid = String(p.uid || '');
      if (uid && !protectedUids.has(uid) && p.role !== 'Platform Super Admin') {
        candidateUserMap.set(uid, { email: p.email ? String(p.email) : undefined });
      }
    }
    for (const m of linkedMembers || []) {
      const uid = String(m.uid || '');
      if (uid && !protectedUids.has(uid)) {
        const prev = candidateUserMap.get(uid) || {};
        candidateUserMap.set(uid, {
          email: prev.email || (m.email ? String(m.email) : undefined),
          phone: prev.phone || (m.phone ? String(m.phone) : undefined),
        });
      }
    }

    // Also wipe encrypted gateway secrets belonging to this school (exact scope_id or prefixed)
    await safeSupabaseDelete(adminClient.from('gateway_secrets').delete().eq('scope_id', schoolId));
    await safeSupabaseDelete(adminClient.from('gateway_secrets').delete().like('scope_id', `${schoolId}:%`));
    await safeSupabaseDelete(adminClient.from('gateway_secrets').delete().like('scope_id', `school:${schoolId}%`));

    // Delete linked school_applications and their public application_statuses rows
    let deletedApplicationsCount = 0;
    const { data: linkedApps } = await adminClient
      .from('school_applications')
      .select('id, reference_number')
      .eq('approved_school_id', schoolId);
    if (linkedApps && linkedApps.length > 0) {
      for (const appRow of linkedApps) {
        if (excludeApplicationId && String(appRow.id) === excludeApplicationId) continue;
        if (appRow.reference_number) {
          await safeSupabaseDelete(
            adminClient.from('application_statuses').delete().eq('reference_number', String(appRow.reference_number))
          );
        }
        await safeSupabaseDelete(adminClient.from('school_applications').delete().eq('id', String(appRow.id)));
        await safeSupabaseDelete(adminClient.from('platform_activities').delete().eq('target_id', String(appRow.id)));
        deletedApplicationsCount += 1;
      }
    }

    // Delete public_invite_meta rows linked to this school's portal_invites even if school_id isn't indexed
    try {
      const { data: schoolInvites } = await adminClient
        .from('portal_invites')
        .select('id')
        .eq('school_id', schoolId);
      const inviteIds = (schoolInvites || []).map((r) => String(r.id || '')).filter(Boolean);
      if (inviteIds.length > 0) {
        await safeSupabaseDelete(adminClient.from('public_invite_meta').delete().in('id', inviteIds));
      }
    } catch {
      // Ignore
    }

    // Explicitly purge ALL 32 school-scoped tables (never rely solely on DB FK cascades)
    for (const tbl of SCHOOL_SCOPED_PURGE_TABLES) {
      await safeSupabaseDelete(adminClient.from(tbl).delete().eq('school_id', schoolId));
    }

    // Purge platform activity logs targeting this school
    await safeSupabaseDelete(adminClient.from('platform_activities').delete().eq('target_id', schoolId));

    // Delete the school row itself from Supabase
    const { error: delErr } = await adminClient.from('schools').delete().eq('id', schoolId);
    if (delErr) throw delErr;

    // Handle users previously linked to this school:
    // If deleteExclusiveUsers=true and the user has NO other school membership, delete them completely (including Supabase Auth)
    let deletedUsersCount = 0;
    for (const [uid, info] of candidateUserMap.entries()) {
      const { data: otherMemberships } = await adminClient
        .from('school_members')
        .select('school_id')
        .eq('uid', uid)
        .limit(1);
      const otherSchoolId = otherMemberships?.[0]?.school_id ? String(otherMemberships[0].school_id) : '';

      if (!otherSchoolId && deleteExclusiveUsers) {
        await deleteUserCompletelyFromSupabase({
          adminClient,
          targetUid: uid,
          targetEmail: info.email,
          targetPhone: info.phone,
        });
        deletedUsersCount += 1;
      } else {
        await safeSupabaseDelete(
          adminClient
            .from('users_profile')
            .update({
              school_id: otherSchoolId || '',
              ...(otherSchoolId ? {} : { role: 'Unassigned', employee_id: null }),
            })
            .eq('uid', uid)
            .eq('school_id', schoolId)
            .neq('role', 'Platform Super Admin')
        );
      }
    }

    // Delete any orphaned reference to the school on actor's profile (e.g. if Owner was viewing it)
    if (protectedUids.has(actorUid)) {
      await safeSupabaseDelete(
        adminClient
          .from('users_profile')
          .update({ school_id: '' })
          .eq('uid', actorUid)
          .eq('school_id', schoolId)
      );
    }

    void schoolName;
    void schoolCode;

    return { deletedUsersCount, deletedApplicationsCount };
  };

  // Platform Owner: Permanently Delete a School Registration Application (and optionally its linked school tenant)
  app.delete('/api/admin/applications/:applicationId', async (req, res) => {
    const ctx = await authenticateBearer(req, res);
    if (!ctx) return;
    if (!hasPlatformPermission(ctx, 'delete_schools')) {
      return res.status(403).json({ error: 'Permission required: Delete Schools & Registration Requests.' });
    }
    const { user, adminClient } = ctx;
    const applicationId = String(req.params.applicationId || '').trim();
    const body = (req.body || {}) as {
      confirmText?: string;
      deleteLinkedSchool?: boolean;
      deleteExclusiveUsers?: boolean;
    };
    const confirmText = String(body.confirmText || req.query.confirm || '').trim();
    const deleteLinkedSchool = Boolean(body.deleteLinkedSchool);
    const deleteExclusiveUsers = body.deleteExclusiveUsers !== false;

    if (!applicationId) {
      return res.status(400).json({ error: 'applicationId is required.' });
    }

    try {
      const { data: appRow, error: fetchErr } = await adminClient
        .from('school_applications')
        .select('id, school_name, reference_number, approved_school_id, status')
        .eq('id', applicationId)
        .maybeSingle();
      if (fetchErr) throw fetchErr;
      if (!appRow) {
        return res.status(404).json({ error: 'School registration request not found.' });
      }

      const schoolName = String(appRow.school_name || '').trim();
      const refNum = String(appRow.reference_number || '').trim();
      const linkedSchoolId = String(appRow.approved_school_id || '').trim();

      let linkedSchoolRow: { id: string; name: string; school_code: string } | null = null;
      if (linkedSchoolId) {
        const { data: sRow } = await adminClient
          .from('schools')
          .select('id, name, school_code')
          .eq('id', linkedSchoolId)
          .maybeSingle();
        if (sRow) {
          linkedSchoolRow = {
            id: String(sRow.id),
            name: String(sRow.name || '').trim(),
            school_code: String(sRow.school_code || '').trim(),
          };
        }
      }

      const normalizedConfirm = confirmText.toLowerCase();
      const matchesTarget =
        Boolean(normalizedConfirm) &&
        (normalizedConfirm === schoolName.toLowerCase() ||
          (refNum && normalizedConfirm === refNum.toLowerCase()) ||
          (linkedSchoolRow &&
            (normalizedConfirm === linkedSchoolRow.name.toLowerCase() ||
              normalizedConfirm === linkedSchoolRow.school_code.toLowerCase())));
      if (!matchesTarget) {
        return res.status(400).json({
          error: `Confirmation mismatch. Enter "${schoolName}" or "${refNum}" to permanently delete this record.`,
        });
      }

      let deletedSchoolId: string | null = null;
      let deletedUsersCount = 0;
      if (deleteLinkedSchool && linkedSchoolRow) {
        const cascadeRes = await deleteSchoolTenantCascade({
          adminClient,
          actorUid: user.id,
          actorEmail: user.email || getPlatformOwnerEmail(),
          schoolId: linkedSchoolRow.id,
          schoolName: linkedSchoolRow.name,
          schoolCode: linkedSchoolRow.school_code,
          excludeApplicationId: applicationId,
          deleteExclusiveUsers,
        });
        deletedSchoolId = linkedSchoolRow.id;
        deletedUsersCount = cascadeRes.deletedUsersCount;
      }

      if (refNum) {
        await safeSupabaseDelete(adminClient.from('application_statuses').delete().eq('reference_number', refNum));
      }
      await safeSupabaseDelete(adminClient.from('platform_activities').delete().eq('target_id', applicationId));
      const { error: delAppErr } = await adminClient
        .from('school_applications')
        .delete()
        .eq('id', applicationId);
      if (delAppErr) throw delAppErr;

      return res.json({
        ok: true,
        deletedApplicationId: applicationId,
        deletedSchoolName: schoolName,
        deletedReferenceNumber: refNum,
        deletedLinkedSchoolId: deletedSchoolId,
        deletedUsersCount,
      });
    } catch (err) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to delete school registration request.',
      });
    }
  });

  // Platform Owner: Permanently Delete a School Tenant (and cascade ALL Supabase records + exclusive users)
  app.delete('/api/admin/schools/:schoolId', async (req, res) => {
    const ctx = await authenticateBearer(req, res);
    if (!ctx) return;
    if (!hasPlatformPermission(ctx, 'delete_schools')) {
      return res.status(403).json({ error: 'Permission required: Delete Schools.' });
    }
    const { user, adminClient } = ctx;
    const schoolId = String(req.params.schoolId || '').trim();
    const body = (req.body || {}) as { confirmText?: string; deleteExclusiveUsers?: boolean };
    const confirmText = String(body.confirmText || req.query.confirm || '').trim();
    const deleteExclusiveUsers = body.deleteExclusiveUsers !== false;

    if (!schoolId) {
      return res.status(400).json({ error: 'schoolId is required.' });
    }

    try {
      const { data: schoolRow, error: fetchErr } = await adminClient
        .from('schools')
        .select('id, name, school_code, approval_application_id')
        .eq('id', schoolId)
        .maybeSingle();
      if (fetchErr) throw fetchErr;
      if (!schoolRow) {
        return res.status(404).json({ error: 'School not found.' });
      }

      const schoolName = String(schoolRow.name || '').trim();
      const schoolCode = String(schoolRow.school_code || '').trim();
      const normalizedConfirm = confirmText.toLowerCase();
      if (
        !normalizedConfirm ||
        (normalizedConfirm !== schoolName.toLowerCase() &&
          normalizedConfirm !== schoolCode.toLowerCase())
      ) {
        return res.status(400).json({
          error: `Confirmation mismatch. Enter the exact school name ("${schoolName}") or code ("${schoolCode}") to permanently delete this school.`,
        });
      }

      const cascadeRes = await deleteSchoolTenantCascade({
        adminClient,
        actorUid: user.id,
        actorEmail: user.email || getPlatformOwnerEmail(),
        schoolId,
        schoolName,
        schoolCode,
        deleteExclusiveUsers,
      });

      return res.json({
        ok: true,
        deletedSchoolId: schoolId,
        deletedSchoolName: schoolName,
        deletedUsersCount: cascadeRes.deletedUsersCount,
        deletedApplicationsCount: cascadeRes.deletedApplicationsCount,
      });
    } catch (err) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to delete school.',
      });
    }
  });

  // Platform Owner: Suspend or Reactivate User
  app.post('/api/admin/users/status', async (req, res) => {
    const ctx = await authenticateBearer(req, res);
    if (!ctx) return;
    if (!hasPlatformPermission(ctx, 'manage_users')) {
      return res.status(403).json({ error: 'Permission required: Manage Platform Users.' });
    }
    const { uid, status } = req.body as { uid?: string; status?: 'active' | 'suspended' };
    if (!uid || (status !== 'active' && status !== 'suspended')) {
      return res.status(400).json({ error: 'uid and valid status are required.' });
    }
    // Never allow suspending the System Owner account or self-suspension
    if (uid === ctx.user.id) {
      return res.status(400).json({ error: 'You cannot change your own account status.' });
    }
    const { data: ownerRow } = await ctx.adminClient
      .from('platform_admins')
      .select('user_id')
      .eq('user_id', uid)
      .maybeSingle();
    if (ownerRow) {
      return res.status(403).json({ error: 'The CEO of EduGap account cannot be suspended.' });
    }
    const { error } = await ctx.adminClient.from('users_profile').update({ status }).eq('uid', uid);
    if (error) return res.status(500).json({ error: error.message });
    invalidateBearerUserCache(uid);
    return res.json({ ok: true });
  });

  // Platform Owner: Permanently Delete a User from System + Supabase Database + Auth
  app.delete('/api/admin/users/:uid', async (req, res) => {
    const ctx = await authenticateBearer(req, res);
    if (!ctx) return;
    if (!hasPlatformPermission(ctx, 'manage_users')) {
      return res.status(403).json({ error: 'Permission required: Manage Platform Users.' });
    }
    const targetUid = String(req.params.uid || '').trim();
    if (!targetUid) {
      return res.status(400).json({ error: 'uid is required.' });
    }
    if (targetUid === ctx.user.id) {
      return res.status(400).json({ error: 'You cannot delete your own account.' });
    }
    const { data: ownerRow } = await ctx.adminClient
      .from('platform_admins')
      .select('user_id')
      .eq('user_id', targetUid)
      .maybeSingle();
    if (ownerRow) {
      return res.status(403).json({ error: 'The CEO of EduGap account cannot be deleted.' });
    }

    try {
      const { data: prof } = await ctx.adminClient
        .from('users_profile')
        .select('uid, email, display_name')
        .eq('uid', targetUid)
        .maybeSingle();
      const targetEmail = String(prof?.email || req.body?.email || '').trim().toLowerCase();

      if (targetEmail && targetEmail === getPlatformOwnerEmail()) {
        return res.status(403).json({ error: 'The CEO of EduGap account cannot be deleted.' });
      }

      const result = await deleteUserCompletelyFromSupabase({
        adminClient: ctx.adminClient,
        targetUid,
        targetEmail,
      });

      return res.json({
        ok: true,
        deletedUid: targetUid,
        deletedEmail: targetEmail,
        deletedAuthUser: result.deletedAuthUser,
      });
    } catch (err) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to permanently delete user.',
      });
    }
  });

  // Platform Console: Aggregate counts across all schools
  app.post('/api/admin/counts', async (req, res) => {
    const ctx = await authenticateBearer(req, res);
    if (!ctx) return;
    if (!hasPlatformPermission(ctx, 'view_overview')) {
      return res.status(403).json({ error: 'Platform staff access required.' });
    }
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
    if (!ctx.isPlatformAdmin) return res.status(403).json({ error: 'CEO of EduGap privileges required.' });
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
    if (!ctx.isPlatformAdmin) return res.status(403).json({ error: 'CEO of EduGap privileges required.' });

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
    if (!ctx.isPlatformAdmin) return res.status(403).json({ error: 'CEO of EduGap privileges required.' });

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
        summary: 'CEO of EduGap updated encrypted SMS / platform billing gateway credentials.',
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
    if (!hasPlatformPermission(ctx, 'manage_schools')) {
      return res.status(403).json({ error: 'Permission required: Manage Schools.' });
    }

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
        smsEnabled: nextCredits > 0 && cleanLimit > 0,
        smsArkeselActive: nextCredits > 0 && cleanLimit > 0,
        ...(nextCredits > 0 && cleanLimit > 0
          ? { smsDeactivatedReason: '', smsDeactivatedAt: '' }
          : {
              smsDeactivatedAt: new Date().toISOString(),
              smsDeactivatedReason: 'SMS limit set to 0. Buy SMS credits to reactivate Arkesel.',
            }),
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
        summary: `Set SMS quota for ${String(sch.name)} — Limit: ${cleanLimit}, Available: ${nextCredits} credits (${nextCredits > 0 && cleanLimit > 0 ? 'Arkesel Active' : 'Arkesel Deactivated'}).`,
      });

      return res.json({
        ok: true,
        smsLimit: cleanLimit,
        smsCredits: nextCredits,
        smsEnabled: nextCredits > 0 && cleanLimit > 0,
        smsArkeselActive: nextCredits > 0 && cleanLimit > 0,
      });
    } catch (err) {
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to update school SMS quota.' });
    }
  });

  // CEO / Platform Admin: List all school Sender ID requests for review & Arkesel whitelisting
  app.get('/api/admin/sender-id-requests', async (req, res) => {
    const ctx = await authenticateBearer(req, res);
    if (!ctx) return;
    if (!hasPlatformPermission(ctx, 'manage_schools')) {
      return res.status(403).json({ error: 'Permission required: Manage Schools.' });
    }

    try {
      const { data: rows, error } = await ctx.adminClient
        .from('schools')
        .select('id, name, school_code, data, updated_at')
        .order('updated_at', { ascending: false });
      if (error) throw error;

      const requests = (rows || [])
        .map((row) => {
          const d = (row.data && typeof row.data === 'object' ? row.data : {}) as Record<string, unknown>;
          const senderId = String(d.smsSenderId || '').trim();
          const status = String(d.smsSenderStatus || 'not_registered');
          const hasSubmitted =
            Boolean(d.smsSenderSubmittedAt) ||
            Boolean(d.smsSenderHasAuthDoc) ||
            status === 'pending' ||
            status === 'manual_required' ||
            status === 'approved' ||
            status === 'rejected' ||
            (Boolean(senderId) && senderId.toUpperCase() !== 'EDUGAP');
          if (!hasSubmitted) return null;

          const smsCredits = Math.max(0, Number(d.smsCredits ?? 0));
          const smsLimit = Math.max(0, Number(d.smsLimit ?? 100));
          const activeFlag =
            smsCredits > 0 &&
            smsLimit > 0 &&
            d.smsEnabled !== false &&
            d.smsArkeselActive !== false;

          return {
            schoolId: String(row.id),
            schoolName: String(row.name || d.name || 'School'),
            schoolCode: String(row.school_code || d.schoolCode || ''),
            schoolEmail: String(d.email || ''),
            schoolPhone: String(d.phone || ''),
            senderId: senderId || 'EDUGAP',
            status: (['not_registered', 'pending', 'approved', 'rejected', 'manual_required'].includes(status)
              ? status
              : 'not_registered') as 'not_registered' | 'pending' | 'approved' | 'rejected' | 'manual_required',
            represents: String(d.smsSenderRepresents || 'School / Educational Institution'),
            message: String(d.smsSenderMessage || ''),
            rejectedReason: String(d.smsSenderRejectedReason || ''),
            submittedAt: d.smsSenderSubmittedAt ? String(d.smsSenderSubmittedAt) : undefined,
            approvedAt: d.smsSenderApprovedAt ? String(d.smsSenderApprovedAt) : undefined,
            approvedName: d.smsSenderApprovedName ? String(d.smsSenderApprovedName) : undefined,
            decidedBy: d.smsSenderDecidedBy ? String(d.smsSenderDecidedBy) : undefined,
            decidedAt: d.smsSenderDecidedAt ? String(d.smsSenderDecidedAt) : undefined,
            requestedByEmail: d.smsSenderRequestedByEmail ? String(d.smsSenderRequestedByEmail) : undefined,
            hasAuthDoc: Boolean(d.smsSenderHasAuthDoc || d.smsSenderAuthDocDataUrl),
            authDocName: d.smsSenderAuthDocName ? String(d.smsSenderAuthDocName) : undefined,
            authDocMime: d.smsSenderAuthDocMime ? String(d.smsSenderAuthDocMime) : undefined,
            authDocSize: d.smsSenderAuthDocSize ? Number(d.smsSenderAuthDocSize) : undefined,
            smsCredits,
            smsLimit,
            smsEnabled: d.smsEnabled !== false && smsCredits > 0 && smsLimit > 0,
            smsArkeselActive: activeFlag,
          };
        })
        .filter((item): item is NonNullable<typeof item> => Boolean(item))
        .sort((a, b) => {
          const priority = (st: string) =>
            st === 'manual_required' ? 0 : st === 'pending' ? 1 : st === 'not_registered' ? 2 : st === 'rejected' ? 3 : 4;
          const pDiff = priority(a.status) - priority(b.status);
          if (pDiff !== 0) return pDiff;
          return String(b.submittedAt || '').localeCompare(String(a.submittedAt || ''));
        });

      return res.json({ ok: true, requests });
    } catch (err) {
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to load Sender ID requests.' });
    }
  });

  // CEO / Platform Admin: Safely retrieve uploaded Letter of Authorization document for a school Sender ID request
  app.get('/api/admin/sender-id-requests/:schoolId/auth-doc', async (req, res) => {
    const ctx = await authenticateBearer(req, res);
    if (!ctx) return;
    if (!hasPlatformPermission(ctx, 'manage_schools')) {
      return res.status(403).json({ error: 'Permission required: Manage Schools.' });
    }
    const schoolId = String(req.params.schoolId || '').trim();
    if (!schoolId) return res.status(400).json({ error: 'schoolId is required.' });

    try {
      const { data: sch } = await ctx.adminClient
        .from('schools')
        .select('id, data')
        .eq('id', schoolId)
        .maybeSingle();
      if (!sch) return res.status(404).json({ error: 'School not found.' });
      const d = (sch.data && typeof sch.data === 'object' ? sch.data : {}) as Record<string, unknown>;
      const dataUrl = String(d.smsSenderAuthDocDataUrl || '').trim();
      if (!dataUrl || !/^data:(application\/pdf|image\/png|image\/jpeg|application\/msword|application\/vnd\.openxmlformats-officedocument\.wordprocessingml\.document);base64,/i.test(dataUrl)) {
        return res.status(404).json({ error: 'No Letter of Authorization uploaded for this request.' });
      }
      return res.json({
        ok: true,
        name: String(d.smsSenderAuthDocName || 'authorization-letter'),
        mimeType: String(d.smsSenderAuthDocMime || 'application/octet-stream'),
        size: Number(d.smsSenderAuthDocSize || 0),
        dataUrl,
      });
    } catch (err) {
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to load authorization letter.' });
    }
  });

  // CEO / Platform Admin: Approve, Reject, or Sync with Arkesel for a school Sender ID request
  app.post('/api/admin/sender-id-requests/:schoolId/decision', async (req, res) => {
    const ctx = await authenticateBearer(req, res);
    if (!ctx) return;
    if (!hasPlatformPermission(ctx, 'manage_schools')) {
      return res.status(403).json({ error: 'Permission required: Manage Schools.' });
    }

    const schoolId = String(req.params.schoolId || '').trim();
    const { action, reason, senderId } = (req.body || {}) as {
      action?: 'approve' | 'reject' | 'sync_arkesel';
      reason?: string;
      senderId?: string;
    };
    if (!schoolId || (action !== 'approve' && action !== 'reject' && action !== 'sync_arkesel')) {
      return res.status(400).json({ error: 'schoolId and valid action (approve | reject | sync_arkesel) are required.' });
    }

    try {
      const { data: sch } = await ctx.adminClient
        .from('schools')
        .select('id, name, data')
        .eq('id', schoolId)
        .maybeSingle();
      if (!sch) return res.status(404).json({ error: 'School not found.' });

      const prevData = (sch.data && typeof sch.data === 'object' ? sch.data : {}) as Record<string, unknown>;
      const targetSender = sanitizeSenderId(senderId || String(prevData.smsSenderId || ''));
      if (!targetSender || targetSender.length < 3) {
        return res.status(400).json({ error: 'School does not have a valid Sender ID to review.' });
      }

      if (action === 'sync_arkesel') {
        const syncRes = await syncAndAutoRegisterSchoolSenderId({
          adminClient: ctx.adminClient,
          schoolId,
          senderId: targetSender,
          schoolName: String(sch.name || 'School'),
          baseOrigin: getSafeOrigin(req),
          autoRegister: true,
        });
        return res.json({ ok: true, senderSync: syncRes });
      }

      const nowIso = new Date().toISOString();
      const actorEmail = ctx.user.email || getPlatformOwnerEmail();
      const cleanReason = String(reason || '').trim().slice(0, 400);

      if (action === 'approve') {
        const msg = `"${targetSender}" has been approved by the CEO of EduGap and Arkesel. All school SMS messages can now be sent using "${targetSender}".`;
        const nextData = {
          ...prevData,
          smsSenderId: targetSender,
          smsSenderStatus: 'approved',
          smsSenderApprovedName: targetSender,
          smsSenderApprovedAt: nowIso,
          smsSenderApprovalAck: false,
          smsSenderRejectedReason: '',
          smsSenderDecidedBy: actorEmail,
          smsSenderDecidedAt: nowIso,
          smsSenderMessage: msg,
          updatedAt: nowIso,
        };
        const { error: updErr } = await ctx.adminClient
          .from('schools')
          .update({ data: nextData, updated_at: nowIso })
          .eq('id', schoolId);
        if (updErr) throw updErr;

        await Promise.all([
          ctx.adminClient.from('notifications').insert({
            id: genId('not'),
            school_id: schoolId,
            data: {
              id: genId('not'),
              schoolId,
              category: 'System',
              title: `SMS Sender ID Approved: ${targetSender}`,
              body: `Your Sender ID "${targetSender}" has been approved and is now active on your administrator platform. You can now send school SMS using "${targetSender}".`,
              read: false,
              createdAt: nowIso,
            },
          }).then(() => null, () => null),
          ctx.adminClient.from('platform_activities').insert({
            id: genId('act'),
            actor_uid: ctx.user.id,
            actor_email: actorEmail,
            action: 'SENDER_ID_APPROVED',
            target_type: 'school',
            target_id: schoolId,
            summary: `Approved SMS Sender ID "${targetSender}" for ${String(sch.name)}.`,
          }).then(() => null, () => null),
        ]);

        return res.json({ ok: true, status: 'approved', senderId: targetSender, message: msg });
      }

      const rejectMsg = cleanReason
        ? `Sender ID "${targetSender}" was rejected: ${cleanReason}`
        : `Sender ID "${targetSender}" was rejected. Please review Arkesel Sender ID rules and submit a new request.`;
      const nextData = {
        ...prevData,
        smsSenderId: targetSender,
        smsSenderStatus: 'rejected',
        smsSenderRejectedReason: cleanReason || 'Did not meet Arkesel Sender ID guidelines.',
        smsSenderDecidedBy: actorEmail,
        smsSenderDecidedAt: nowIso,
        smsSenderMessage: rejectMsg,
        updatedAt: nowIso,
      };
      const { error: updErr } = await ctx.adminClient
        .from('schools')
        .update({ data: nextData, updated_at: nowIso })
        .eq('id', schoolId);
      if (updErr) throw updErr;

      await Promise.all([
        ctx.adminClient.from('notifications').insert({
          id: genId('not'),
          school_id: schoolId,
          data: {
            id: genId('not'),
            schoolId,
            category: 'System',
            title: `SMS Sender ID Rejected: ${targetSender}`,
            body: rejectMsg,
            read: false,
            createdAt: nowIso,
          },
        }).then(() => null, () => null),
        ctx.adminClient.from('platform_activities').insert({
          id: genId('act'),
          actor_uid: ctx.user.id,
          actor_email: actorEmail,
          action: 'SENDER_ID_REJECTED',
          target_type: 'school',
          target_id: schoolId,
          summary: `Rejected SMS Sender ID "${targetSender}" for ${String(sch.name)}${cleanReason ? ` (${cleanReason})` : ''}.`,
        }).then(() => null, () => null),
      ]);

      return res.json({ ok: true, status: 'rejected', senderId: targetSender, message: rejectMsg });
    } catch (err) {
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to update Sender ID decision.' });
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

    const validation = validateArkeselSenderId(smsSenderId);
    if (!validation.valid) {
      return res.status(400).json({ error: validation.error || 'Sender ID must be 3 to 11 valid characters.' });
    }
    const cleanSender = validation.senderId;

    try {
      const { data: sch } = await ctx.adminClient.from('schools').select('id, name, data').eq('id', schoolId).maybeSingle();
      if (!sch) return res.status(404).json({ error: 'School not found.' });

      const prevData = (sch.data && typeof sch.data === 'object' ? sch.data : {}) as Record<string, unknown>;
      const senderChanged = sanitizeSenderId(String(prevData.smsSenderId || '')) !== cleanSender;
      const nowIso = new Date().toISOString();
      const remaining = Math.min(Math.max(0, Number(prevData.smsCredits ?? 0)), Math.max(0, Number(prevData.smsLimit ?? 100)));
      const effectiveSmsEnabled =
        typeof smsEnabled === 'boolean' ? (remaining > 0 ? smsEnabled : false) : prevData.smsEnabled;

      const updatedData: Record<string, unknown> = {
        ...prevData,
        smsSenderId: cleanSender,
        ...(effectiveSmsEnabled !== undefined ? { smsEnabled: effectiveSmsEnabled } : {}),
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
        isExplicitRequest: senderChanged,
        requestedByEmail: ctx.user.email || '',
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
        feeStructuresRes,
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
        ctx.adminClient.from('fee_structures').select('id, school_id, data, created_at').eq('school_id', schoolId),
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

      const feeStructures = (feeStructuresRes.data || []).map((r) =>
        mapSimpleRow(r as Record<string, unknown>)
      );

      return res.json({
        wardTeachers,
        wardWelfare,
        libraryBooks,
        wardBookIssues,
        wardTransport,
        wardBoarding,
        feeStructures,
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
    const isTeacherUser = ['Teacher', 'Class Teacher', 'Departmental Head'].includes(memberAccess.role || '');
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
    const isTeacherUser = ['Teacher', 'Class Teacher', 'Departmental Head'].includes(memberAccess.role || '');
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

  // Helper: compute assigned class IDs & active employee for a teacher user
  const resolveTeacherContext = async (
    adminClient: SupabaseClient,
    schoolId: string,
    user: User,
    memberEmployeeId?: string,
    requestedEmployeeId?: string
  ) => {
    const [empRes, clsRes, subRes, ttRes] = await Promise.all([
      adminClient.from('employees').select('id, email, data').eq('school_id', schoolId),
      adminClient.from('classes').select('id, data').eq('school_id', schoolId),
      adminClient.from('subjects').select('id, data').eq('school_id', schoolId),
      adminClient.from('timetables').select('id, data').eq('school_id', schoolId),
    ]);

    const employees = (empRes.data || []).map((r) => ({
      id: String(r.id),
      email: String(r.email || (r.data as Record<string, unknown>)?.email || ''),
      data: (r.data && typeof r.data === 'object' ? r.data : {}) as Record<string, unknown>,
    }));

    let activeEmployee = employees.find((e) => memberEmployeeId && e.id === memberEmployeeId);
    if (!activeEmployee && user.email) {
      const lowerEmail = user.email.toLowerCase();
      activeEmployee = employees.find((e) => e.email.toLowerCase() === lowerEmail);
    }
    if (requestedEmployeeId) {
      const requested = employees.find((e) => e.id === requestedEmployeeId);
      if (requested) activeEmployee = requested;
    }

    const teacherId = activeEmployee?.id || '';
    const assignedClassIds = new Set<string>(
      Array.isArray(activeEmployee?.data.assignedClassIds)
        ? (activeEmployee.data.assignedClassIds as unknown[]).map(String)
        : []
    );

    if (teacherId) {
      (clsRes.data || []).forEach((c) => {
        const cData = (c.data && typeof c.data === 'object' ? c.data : {}) as Record<string, unknown>;
        if (
          cData.classTeacherId === teacherId ||
          (Array.isArray(cData.classTeacherIds) &&
            (cData.classTeacherIds as unknown[]).map(String).includes(teacherId))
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
      const empSubs = Array.isArray(activeEmployee?.data.subjectIds)
        ? (activeEmployee.data.subjectIds as unknown[]).map(String)
        : [];
      (subRes.data || []).forEach((s) => {
        const sData = (s.data && typeof s.data === 'object' ? s.data : {}) as Record<string, unknown>;
        const teachesSub =
          sData.teacherId === teacherId ||
          (Array.isArray(sData.teacherIds) &&
            (sData.teacherIds as unknown[]).map(String).includes(teacherId)) ||
          empSubs.includes(String(s.id));
        if (teachesSub && Array.isArray(sData.classIds)) {
          (sData.classIds as unknown[]).forEach((cid) => assignedClassIds.add(String(cid)));
        }
      });
    }

    return { activeEmployee, assignedClassIds };
  };

  // Student Portal: Self-service update of permitted personal & emergency contact fields
  app.post('/api/student/profile', async (req, res) => {
    const ctx = await authenticateBearer(req, res);
    if (!ctx) return;

    const {
      schoolId,
      studentId,
      photoUrl,
      address,
      phone,
      email,
      emergencyContactName,
      emergencyContactPhone,
      guardianPhone,
      guardianEmail,
      medicalNotes,
    } = (req.body || {}) as {
      schoolId?: string;
      studentId?: string;
      photoUrl?: string;
      address?: string;
      phone?: string;
      email?: string;
      emergencyContactName?: string;
      emergencyContactPhone?: string;
      guardianPhone?: string;
      guardianEmail?: string;
      medicalNotes?: string;
    };

    if (!schoolId || !studentId) {
      return res.status(400).json({ error: 'schoolId and studentId are required.' });
    }

    const memberAccess = await verifySchoolMemberAccess(
      ctx.adminClient,
      schoolId,
      ctx.user.id,
      ctx.isPlatformAdmin
    );
    if (!memberAccess.allowed) {
      return res.status(403).json({ error: 'Active school membership is required.' });
    }

    const isAdminUser = await verifySchoolAdminAccess(
      ctx.adminClient,
      schoolId,
      ctx.user.id,
      ctx.isPlatformAdmin
    );
    if (!isAdminUser) {
      if (memberAccess.role !== 'Student') {
        return res.status(403).json({ error: 'Only students or school administrators may update a student profile.' });
      }
      const linkedIds = memberAccess.linkedStudentIds || [];
      if (!linkedIds.includes(studentId)) {
        return res.status(403).json({ error: 'You can only update your own student profile.' });
      }
    }

    const cleanEmailCheck = (val: string) =>
      val === '' || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(val);

    if (typeof email === 'string' && !cleanEmailCheck(email.trim())) {
      return res.status(400).json({ error: 'Please provide a valid student email address.' });
    }
    if (typeof guardianEmail === 'string' && !cleanEmailCheck(guardianEmail.trim())) {
      return res.status(400).json({ error: 'Please provide a valid guardian email address.' });
    }
    if (typeof photoUrl === 'string' && photoUrl !== '') {
      const trimmedPhoto = photoUrl.trim();
      const validDataImage = /^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/i.test(trimmedPhoto);
      const validHttpsUrl = /^https:\/\/[^\s]+$/i.test(trimmedPhoto);
      if (!validDataImage && !validHttpsUrl) {
        return res.status(400).json({ error: 'Profile photo must be a valid JPEG, PNG, or WebP image.' });
      }
      if (trimmedPhoto.length > 550_000) {
        return res.status(400).json({ error: 'Profile photo exceeds maximum size limit.' });
      }
    }

    try {
      const { data: row, error: fetchErr } = await ctx.adminClient
        .from('students')
        .select('id, school_id, data, created_at')
        .eq('id', studentId)
        .eq('school_id', schoolId)
        .maybeSingle();
      if (fetchErr) throw fetchErr;
      if (!row) return res.status(404).json({ error: 'Student record not found.' });

      const prevData = (row.data && typeof row.data === 'object' ? row.data : {}) as Record<string, unknown>;
      const safeUpdates: Record<string, unknown> = {};
      if (typeof photoUrl === 'string') safeUpdates.photoUrl = photoUrl.trim();
      if (typeof address === 'string' && address.trim()) safeUpdates.address = address.trim().slice(0, 250);
      if (typeof phone === 'string') safeUpdates.phone = phone.trim().slice(0, 40);
      if (typeof email === 'string') safeUpdates.email = email.trim().toLowerCase().slice(0, 120);
      if (typeof emergencyContactName === 'string' && emergencyContactName.trim()) {
        safeUpdates.emergencyContactName = emergencyContactName.trim().slice(0, 120);
      }
      if (typeof emergencyContactPhone === 'string' && emergencyContactPhone.trim()) {
        safeUpdates.emergencyContactPhone = emergencyContactPhone.trim().slice(0, 40);
      }
      if (typeof guardianPhone === 'string' && guardianPhone.trim()) {
        safeUpdates.guardianPhone = guardianPhone.trim().slice(0, 40);
      }
      if (typeof guardianEmail === 'string') {
        safeUpdates.guardianEmail = guardianEmail.trim().toLowerCase().slice(0, 120);
      }
      if (typeof medicalNotes === 'string') {
        safeUpdates.medicalNotes = medicalNotes.trim().slice(0, 600);
      }

      const nowIso = new Date().toISOString();
      const merged = { ...prevData, ...safeUpdates, id: String(row.id), schoolId };
      const { error: updErr } = await ctx.adminClient
        .from('students')
        .update({ data: merged, updated_at: nowIso })
        .eq('id', studentId)
        .eq('school_id', schoolId);
      if (updErr) throw updErr;

      await ctx.adminClient.from('audit_logs').insert({
        id: genId('aud'),
        school_id: schoolId,
        data: {
          userUid: ctx.user.id,
          userEmail: ctx.user.email || '',
          action: 'STUDENT_PROFILE_UPDATED',
          entity: 'students',
          recordId: studentId,
          summary: `Updated profile contact/photo details for ${String(prevData.firstName || '')} ${String(prevData.lastName || '')}`.trim(),
        },
      });

      return res.json({
        ok: true,
        student: { ...merged, createdAt: row.created_at ? String(row.created_at) : nowIso },
      });
    } catch (err) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to update student profile.',
      });
    }
  });

  // School Administrator ONLY: Configure reopening date & continuing-student registration deadline
  app.post('/api/schools/:schoolId/reopening-settings', async (req, res) => {
    const ctx = await authenticateBearer(req, res);
    if (!ctx) return;

    const schoolId = String(req.params.schoolId || '').trim();
    if (!schoolId) return res.status(400).json({ error: 'schoolId is required.' });

    const isAdminUser = await verifySchoolAdminAccess(
      ctx.adminClient,
      schoolId,
      ctx.user.id,
      ctx.isPlatformAdmin
    );
    if (!isAdminUser) {
      return res.status(403).json({
        error: 'Only an active School Administrator may configure school reopening registration deadlines.',
      });
    }

    const {
      reopeningDate,
      reopeningRegistrationDeadline,
      reopeningTermLabel,
      reopeningRegistrationEnabled,
    } = (req.body || {}) as {
      reopeningDate?: string;
      reopeningRegistrationDeadline?: string;
      reopeningTermLabel?: string;
      reopeningRegistrationEnabled?: boolean;
    };

    const isIsoDate = (v?: string) => !v || /^\d{4}-\d{2}-\d{2}$/.test(v.trim());
    if (!isIsoDate(reopeningDate) || !isIsoDate(reopeningRegistrationDeadline)) {
      return res.status(400).json({ error: 'Dates must use YYYY-MM-DD format.' });
    }

    try {
      const { data: sch, error: schErr } = await ctx.adminClient
        .from('schools')
        .select('*')
        .eq('id', schoolId)
        .maybeSingle();
      if (schErr) throw schErr;
      if (!sch) return res.status(404).json({ error: 'School not found.' });

      const prevData = (sch.data && typeof sch.data === 'object' ? sch.data : {}) as Record<string, unknown>;
      const nowIso = new Date().toISOString();
      const updatedData: Record<string, unknown> = {
        ...prevData,
        ...(typeof reopeningDate === 'string' ? { reopeningDate: reopeningDate.trim() } : {}),
        ...(typeof reopeningRegistrationDeadline === 'string'
          ? { reopeningRegistrationDeadline: reopeningRegistrationDeadline.trim() }
          : {}),
        ...(typeof reopeningTermLabel === 'string'
          ? { reopeningTermLabel: reopeningTermLabel.trim().slice(0, 80) }
          : {}),
        ...(typeof reopeningRegistrationEnabled === 'boolean'
          ? { reopeningRegistrationEnabled }
          : {}),
        updatedAt: nowIso,
      };

      const { error: updErr } = await ctx.adminClient
        .from('schools')
        .update({ data: updatedData, updated_at: nowIso })
        .eq('id', schoolId);
      if (updErr) throw updErr;

      await ctx.adminClient.from('audit_logs').insert({
        id: genId('aud'),
        school_id: schoolId,
        data: {
          userUid: ctx.user.id,
          userEmail: ctx.user.email || '',
          action: 'REOPENING_REGISTRATION_CONFIGURED',
          entity: 'schools',
          recordId: schoolId,
          summary: `Configured school reopening (${String(updatedData.reopeningDate || 'TBA')}) & registration deadline (${String(updatedData.reopeningRegistrationDeadline || 'None')})`,
        },
      });

      const { data: freshRow } = await ctx.adminClient
        .from('schools')
        .select('*')
        .eq('id', schoolId)
        .maybeSingle();

      return res.json({
        ok: true,
        school: freshRow ? mapSchoolRowToModel(freshRow as Record<string, unknown>) : undefined,
      });
    } catch (err) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to save reopening registration settings.',
      });
    }
  });

  // School Administrator ONLY: Reset/clear or manually confirm reopening registrations for a new term
  app.post('/api/schools/:schoolId/reopening-reset', async (req, res) => {
    const ctx = await authenticateBearer(req, res);
    if (!ctx) return;

    const schoolId = String(req.params.schoolId || '').trim();
    if (!schoolId) return res.status(400).json({ error: 'schoolId is required.' });

    const isAdminUser = await verifySchoolAdminAccess(
      ctx.adminClient,
      schoolId,
      ctx.user.id,
      ctx.isPlatformAdmin
    );
    if (!isAdminUser) {
      return res.status(403).json({
        error: 'Only an active School Administrator may reset or override student reopening registrations.',
      });
    }

    const { scope, studentId } = (req.body || {}) as {
      scope?: 'all' | 'student';
      studentId?: string;
    };
    if (scope !== 'all' && !(scope === 'student' && studentId)) {
      return res.status(400).json({ error: 'Provide scope="all" or scope="student" with studentId.' });
    }

    try {
      let query = ctx.adminClient.from('students').select('id, data').eq('school_id', schoolId);
      if (scope === 'student' && studentId) {
        query = query.eq('id', studentId);
      }
      const { data: rows, error: selErr } = await query;
      if (selErr) throw selErr;

      const nowIso = new Date().toISOString();
      let updatedCount = 0;
      for (const r of rows || []) {
        const prev = (r.data && typeof r.data === 'object' ? r.data : {}) as Record<string, unknown>;
        if (!prev.reopeningRegistration) continue;
        const nextData = { ...prev };
        delete nextData.reopeningRegistration;
        const { error: uErr } = await ctx.adminClient
          .from('students')
          .update({ data: nextData, updated_at: nowIso })
          .eq('id', r.id)
          .eq('school_id', schoolId);
        if (!uErr) updatedCount += 1;
      }

      await ctx.adminClient.from('audit_logs').insert({
        id: genId('aud'),
        school_id: schoolId,
        data: {
          userUid: ctx.user.id,
          userEmail: ctx.user.email || '',
          action: 'REOPENING_REGISTRATION_RESET',
          entity: 'students',
          recordId: scope === 'student' && studentId ? studentId : schoolId,
          summary:
            scope === 'student'
              ? `Reset reopening registration for student ${studentId}`
              : `Cleared reopening registration status across ${updatedCount} student(s) for new term`,
        },
      });

      return res.json({ ok: true, clearedCount: updatedCount });
    } catch (err) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to reset reopening registrations.',
      });
    }
  });

  // Student Portal: Continuing student registration for school reopening (enforces admin deadline server-side)
  app.post('/api/student/reopening-register', async (req, res) => {
    const ctx = await authenticateBearer(req, res);
    if (!ctx) return;

    const {
      schoolId,
      studentId,
      boardingStatus,
      arrivalDate,
      guardianConfirmed,
      note,
    } = (req.body || {}) as {
      schoolId?: string;
      studentId?: string;
      boardingStatus?: 'Day' | 'Boarding';
      arrivalDate?: string;
      guardianConfirmed?: boolean;
      note?: string;
    };

    if (!schoolId || !studentId) {
      return res.status(400).json({ error: 'schoolId and studentId are required.' });
    }

    const memberAccess = await verifySchoolMemberAccess(
      ctx.adminClient,
      schoolId,
      ctx.user.id,
      ctx.isPlatformAdmin
    );
    if (!memberAccess.allowed) {
      return res.status(403).json({ error: 'Active school membership is required.' });
    }

    const isAdminUser = await verifySchoolAdminAccess(
      ctx.adminClient,
      schoolId,
      ctx.user.id,
      ctx.isPlatformAdmin
    );
    if (!isAdminUser) {
      if (memberAccess.role !== 'Student' && memberAccess.role !== 'Parent') {
        return res.status(403).json({ error: 'Only students, parents, or school administrators may register reopening attendance.' });
      }
      const linkedIds = memberAccess.linkedStudentIds || [];
      if (!linkedIds.includes(studentId)) {
        return res.status(403).json({ error: 'You may only register reopening status for your own linked student record.' });
      }
    }

    try {
      const [{ data: schRow, error: schErr }, { data: stuRow, error: stuErr }] = await Promise.all([
        ctx.adminClient.from('schools').select('id, name, data').eq('id', schoolId).maybeSingle(),
        ctx.adminClient
          .from('students')
          .select('id, school_id, data, created_at')
          .eq('id', studentId)
          .eq('school_id', schoolId)
          .maybeSingle(),
      ]);
      if (schErr) throw schErr;
      if (stuErr) throw stuErr;
      if (!schRow) return res.status(404).json({ error: 'School not found.' });
      if (!stuRow) return res.status(404).json({ error: 'Student record not found.' });

      const schData = (schRow.data && typeof schRow.data === 'object' ? schRow.data : {}) as Record<string, unknown>;
      const stuData = (stuRow.data && typeof stuRow.data === 'object' ? stuRow.data : {}) as Record<string, unknown>;

      if (String(stuData.status || 'active') !== 'active') {
        return res.status(403).json({
          error: 'Only active enrolled students can register for school reopening.',
        });
      }

      if (!isAdminUser) {
        if (schData.reopeningRegistrationEnabled === false) {
          return res.status(403).json({
            error: 'School reopening registration is currently closed by School Administration.',
          });
        }
        const deadlineStr =
          typeof schData.reopeningRegistrationDeadline === 'string'
            ? schData.reopeningRegistrationDeadline.trim()
            : '';
        if (/^\d{4}-\d{2}-\d{2}$/.test(deadlineStr)) {
          const todayUtc = new Date().toISOString().slice(0, 10);
          if (todayUtc > deadlineStr) {
            return res.status(403).json({
              error: `The school reopening registration deadline (${deadlineStr}) has passed. Please contact your School Administrator.`,
            });
          }
        }
      }

      const nowIso = new Date().toISOString();
      const validArrival =
        typeof arrivalDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(arrivalDate.trim())
          ? arrivalDate.trim()
          : typeof schData.reopeningDate === 'string'
            ? schData.reopeningDate.trim()
            : '';

      const registration = {
        status: 'registered' as const,
        termLabel: typeof schData.reopeningTermLabel === 'string' ? schData.reopeningTermLabel : '',
        reopeningDate: typeof schData.reopeningDate === 'string' ? schData.reopeningDate : '',
        boardingStatus:
          boardingStatus === 'Boarding' || boardingStatus === 'Day'
            ? boardingStatus
            : (stuData.boardingStatus as 'Day' | 'Boarding' | undefined) || 'Day',
        arrivalDate: validArrival,
        guardianConfirmed: Boolean(guardianConfirmed),
        note: typeof note === 'string' ? note.trim().slice(0, 300) : '',
        registeredAt: nowIso,
        registeredByUid: ctx.user.id,
        registeredByEmail: ctx.user.email || '',
      };

      const merged = {
        ...stuData,
        id: String(stuRow.id),
        schoolId,
        reopeningRegistration: registration,
      };

      const { error: updErr } = await ctx.adminClient
        .from('students')
        .update({ data: merged, updated_at: nowIso })
        .eq('id', studentId)
        .eq('school_id', schoolId);
      if (updErr) throw updErr;

      await ctx.adminClient.from('audit_logs').insert({
        id: genId('aud'),
        school_id: schoolId,
        data: {
          userUid: ctx.user.id,
          userEmail: ctx.user.email || '',
          action: 'STUDENT_REOPENING_REGISTERED',
          entity: 'students',
          recordId: studentId,
          summary: `${String(stuData.firstName || '')} ${String(stuData.lastName || '')} (${String(stuData.studentIdCode || '')}) confirmed continuing attendance for school reopening (${registration.reopeningDate || 'Next Term'}).`,
        },
      });

      return res.json({
        ok: true,
        student: { ...merged, createdAt: stuRow.created_at ? String(stuRow.created_at) : nowIso },
      });
    } catch (err) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to register for school reopening.',
      });
    }
  });

  const ALLOWED_MATERIAL_MIMES = new Set([
    'application/pdf',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.oasis.opendocument.text',
    'application/rtf',
    'text/rtf',
    'application/vnd.ms-powerpoint',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    'application/vnd.oasis.opendocument.presentation',
    'application/vnd.ms-excel',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'text/plain',
    'text/markdown',
    'text/csv',
    'image/png',
    'image/jpeg',
    'image/webp',
    'image/gif',
    'audio/mpeg',
    'audio/mp4',
    'audio/wav',
    'video/mp4',
    'video/webm',
  ]);
  const ALLOWED_MATERIAL_EXTS = new Set([
    'pdf',
    'doc',
    'docx',
    'odt',
    'rtf',
    'ppt',
    'pptx',
    'odp',
    'xls',
    'xlsx',
    'txt',
    'md',
    'csv',
    'png',
    'jpg',
    'jpeg',
    'webp',
    'gif',
    'mp3',
    'm4a',
    'wav',
    'mp4',
    'webm',
  ]);
  const MATERIALS_BUCKET = 'edugap-learning-materials';

  // Teacher / Admin / Exam Officer: Upload a real file attachment for Online Classrooms, Assignments, or Notes
  app.post('/api/teacher/materials/upload', async (req, res) => {
    const ctx = await authenticateBearer(req, res);
    if (!ctx) return;

    const { schoolId, classId, fileName, mimeType, base64Data } = (req.body || {}) as {
      schoolId?: string;
      classId?: string;
      fileName?: string;
      mimeType?: string;
      base64Data?: string;
    };

    if (!schoolId || !fileName || !base64Data) {
      return res.status(400).json({ error: 'schoolId, fileName, and file content are required.' });
    }

    const memberAccess = await verifySchoolMemberAccess(
      ctx.adminClient,
      schoolId,
      ctx.user.id,
      ctx.isPlatformAdmin
    );
    if (!memberAccess.allowed) {
      return res.status(403).json({ error: 'Active school membership is required.' });
    }

    const isAdminOrExam =
      (await verifySchoolAdminAccess(ctx.adminClient, schoolId, ctx.user.id, ctx.isPlatformAdmin)) ||
      memberAccess.role === 'Examination Officer';
    const isTeacherUser = ['Teacher', 'Class Teacher', 'Departmental Head'].includes(memberAccess.role || '');

    if (!isAdminOrExam && !isTeacherUser) {
      return res.status(403).json({ error: 'Teacher, Examination Officer, or Administrator access required to upload class files.' });
    }

    if (!isAdminOrExam && classId) {
      const { assignedClassIds } = await resolveTeacherContext(
        ctx.adminClient,
        schoolId,
        ctx.user,
        memberAccess.employeeId
      );
      if (!assignedClassIds.has(classId)) {
        return res.status(403).json({ error: 'You may only upload files for classes assigned to you.' });
      }
    }

    const rawName = String(fileName || 'material').trim();
    const ext = (rawName.split('.').pop() || '').toLowerCase();
    const cleanMime = String(mimeType || '').toLowerCase().split(';')[0].trim();

    if (!ALLOWED_MATERIAL_EXTS.has(ext) || (cleanMime && !ALLOWED_MATERIAL_MIMES.has(cleanMime) && cleanMime !== 'application/octet-stream')) {
      return res.status(400).json({
        error: 'Unsupported file type. Upload PDF, Word, PowerPoint, Excel, TXT, CSV, PNG/JPG/WebP, MP3/WAV, or MP4/WebM.',
      });
    }

    const strippedB64 = String(base64Data).includes(',')
      ? String(base64Data).split(',')[1]
      : String(base64Data);
    const buffer = Buffer.from(strippedB64, 'base64');
    if (!buffer.length || buffer.length > 6 * 1024 * 1024) {
      return res.status(400).json({
        error: 'File must be between 1 byte and 6 MB in size.',
      });
    }

    const effectiveMime =
      cleanMime && ALLOWED_MATERIAL_MIMES.has(cleanMime)
        ? cleanMime
        : ext === 'pdf'
          ? 'application/pdf'
          : 'application/octet-stream';

    const safeFileName = rawName.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 96);
    const objectPath = `${schoolId}/${Date.now()}_${crypto.randomBytes(4).toString('hex')}_${safeFileName}`;

    try {
      const { data: buckets } = await ctx.adminClient.storage.listBuckets();
      if (!buckets?.some((b) => b.name === MATERIALS_BUCKET)) {
        const { error: bucketErr } = await ctx.adminClient.storage.createBucket(MATERIALS_BUCKET, {
          public: true,
          fileSizeLimit: 8 * 1024 * 1024,
        });
        if (bucketErr && !bucketErr.message.toLowerCase().includes('already exists')) {
          throw bucketErr;
        }
      }

      const { error: uploadErr } = await ctx.adminClient.storage
        .from(MATERIALS_BUCKET)
        .upload(objectPath, buffer, {
          contentType: effectiveMime,
          upsert: false,
        });
      if (uploadErr) throw uploadErr;

      const { data: urlData } = ctx.adminClient.storage
        .from(MATERIALS_BUCKET)
        .getPublicUrl(objectPath);

      return res.json({
        ok: true,
        attachmentUrl: urlData.publicUrl,
        attachmentName: rawName.slice(0, 140),
        attachmentMime: effectiveMime,
        attachmentSizeBytes: buffer.length,
      });
    } catch (err) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to upload class file to storage.',
      });
    }
  });

  // Teacher / Admin / Exam Officer: Publish an Online Classroom, Assignment, PDF Note, or Quiz
  app.post('/api/teacher/materials', async (req, res) => {
    const ctx = await authenticateBearer(req, res);
    if (!ctx) return;

    const body = (req.body || {}) as {
      schoolId?: string;
      title?: string;
      subjectId?: string;
      classId?: string;
      type?: string;
      description?: string;
      resourceUrl?: string;
      attachmentUrl?: string;
      attachmentName?: string;
      attachmentMime?: string;
      attachmentSizeBytes?: number;
      dueDate?: string;
      platform?: string;
      meetingUrl?: string;
      roomCode?: string;
      scheduledDate?: string;
      scheduledTime?: string;
      durationMinutes?: number;
      isVacationClass?: boolean;
      quizQuestions?: unknown[];
      createdBy?: string;
    };

    const schoolId = String(body.schoolId || '').trim();
    const title = String(body.title || '').trim();
    const classId = String(body.classId || '').trim();

    if (!schoolId || !title) {
      return res.status(400).json({ error: 'schoolId and material title are required.' });
    }

    const memberAccess = await verifySchoolMemberAccess(
      ctx.adminClient,
      schoolId,
      ctx.user.id,
      ctx.isPlatformAdmin
    );
    if (!memberAccess.allowed) {
      return res.status(403).json({ error: 'Active school membership is required.' });
    }

    const isAdminOrExam =
      (await verifySchoolAdminAccess(ctx.adminClient, schoolId, ctx.user.id, ctx.isPlatformAdmin)) ||
      memberAccess.role === 'Examination Officer';
    const isTeacherUser = ['Teacher', 'Class Teacher', 'Departmental Head'].includes(memberAccess.role || '');

    if (!isAdminOrExam && !isTeacherUser) {
      return res.status(403).json({ error: 'Teacher, Examination Officer, or Administrator access required.' });
    }

    let creatorLabel = String(body.createdBy || '').trim() || ctx.user.email || 'Teacher';
    if (!isAdminOrExam) {
      if (!classId) {
        return res.status(400).json({ error: 'Please select an assigned target class.' });
      }
      const { activeEmployee, assignedClassIds } = await resolveTeacherContext(
        ctx.adminClient,
        schoolId,
        ctx.user,
        memberAccess.employeeId
      );
      if (!assignedClassIds.has(classId)) {
        return res.status(403).json({ error: 'You may only publish materials to classes assigned to you.' });
      }
      if (activeEmployee?.data.fullName) {
        creatorLabel = String(activeEmployee.data.fullName);
      }
    }

    const sanitizeHttpUrl = (raw?: string): string | undefined => {
      if (!raw || typeof raw !== 'string') return undefined;
      try {
        const parsed = new URL(raw.trim());
        if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
          return parsed.toString();
        }
      } catch {
        return undefined;
      }
      return undefined;
    };

    const allowedTypes = new Set([
      'PDF Note',
      'Slide Deck',
      'Video Lesson',
      'Assignment',
      'Online Quiz',
      'Online Classroom',
    ]);
    const matType = allowedTypes.has(String(body.type || ''))
      ? String(body.type)
      : 'PDF Note';

    const rawSlides = Array.isArray((body as { slides?: unknown[] }).slides)
      ? ((body as { slides?: unknown[] }).slides || []).slice(0, 60).map((raw, idx) => {
          const s = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
          return {
            id: String(s.id || `slide_${idx + 1}`).slice(0, 64),
            ...(typeof s.title === 'string' && s.title.trim() ? { title: s.title.trim().slice(0, 140) } : {}),
            ...(typeof s.bodyText === 'string' && s.bodyText.trim()
              ? { bodyText: s.bodyText.trim().slice(0, 2000) }
              : {}),
            ...(typeof s.imageUrl === 'string' && sanitizeHttpUrl(s.imageUrl)
              ? { imageUrl: sanitizeHttpUrl(s.imageUrl) }
              : {}),
            ...(typeof s.notes === 'string' && s.notes.trim() ? { notes: s.notes.trim().slice(0, 1500) } : {}),
            strokes: Array.isArray(s.strokes) ? s.strokes.slice(0, 800) : [],
          };
        })
      : undefined;

    const rawMaxScore = (body as { maxScore?: unknown }).maxScore;
    const maxScore =
      matType === 'Assignment'
        ? Math.min(1000, Math.max(1, Number(rawMaxScore || 100)))
        : undefined;

    const id = genId('lea');
    const nowIso = new Date().toISOString();
    const safeMeetingUrl = sanitizeHttpUrl(body.meetingUrl);
    const safeResourceUrl = sanitizeHttpUrl(body.resourceUrl) || safeMeetingUrl;
    const safeAttachmentUrl = sanitizeHttpUrl(body.attachmentUrl);

    const recordData: Record<string, unknown> = {
      id,
      schoolId,
      title: title.slice(0, 180),
      subjectId: String(body.subjectId || ''),
      classId,
      type: matType,
      description: String(body.description || '').trim().slice(0, 2000),
      ...(safeResourceUrl ? { resourceUrl: safeResourceUrl } : {}),
      ...(safeAttachmentUrl ? { attachmentUrl: safeAttachmentUrl } : {}),
      ...(body.attachmentName ? { attachmentName: String(body.attachmentName).slice(0, 140) } : {}),
      ...(body.attachmentMime ? { attachmentMime: String(body.attachmentMime).slice(0, 120) } : {}),
      ...(typeof body.attachmentSizeBytes === 'number' && Number.isFinite(body.attachmentSizeBytes)
        ? { attachmentSizeBytes: Math.max(0, Math.round(body.attachmentSizeBytes)) }
        : {}),
      ...(body.dueDate ? { dueDate: String(body.dueDate).slice(0, 20) } : {}),
      ...(maxScore !== undefined ? { maxScore } : {}),
      ...(rawSlides && rawSlides.length > 0 ? { slides: rawSlides } : {}),
      ...(matType === 'Online Classroom'
        ? {
            platform: String(body.platform || 'EDUGAP Live Board'),
            ...(safeMeetingUrl ? { meetingUrl: safeMeetingUrl } : {}),
            ...(body.roomCode ? { roomCode: String(body.roomCode).slice(0, 60) } : {}),
            ...(body.scheduledDate ? { scheduledDate: String(body.scheduledDate).slice(0, 20) } : {}),
            ...(body.scheduledTime ? { scheduledTime: String(body.scheduledTime).slice(0, 20) } : {}),
            durationMinutes: Math.min(360, Math.max(10, Number(body.durationMinutes || 45))),
            isVacationClass: Boolean(body.isVacationClass),
          }
        : {}),
      ...(matType === 'Online Quiz' && Array.isArray(body.quizQuestions)
        ? { quizQuestions: body.quizQuestions.slice(0, 20) }
        : {}),
      createdBy: creatorLabel,
      createdByUid: ctx.user.id,
      createdAt: nowIso,
    };

    try {
      const { error: insErr } = await ctx.adminClient.from('learning_materials').insert({
        id,
        school_id: schoolId,
        data: recordData,
      });
      if (insErr) throw insErr;

      return res.json({ ok: true, material: recordData });
    } catch (err) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to publish online class / learning material.',
      });
    }
  });

  // Teacher / Admin / Exam Officer: Save recorded teaching board slides & strokes for student offline review
  app.post('/api/teacher/materials/:materialId/save-board', async (req, res) => {
    const ctx = await authenticateBearer(req, res);
    if (!ctx) return;

    const materialId = String(req.params.materialId || '').trim();
    const { schoolId, slides, summaryNotes } = (req.body || {}) as {
      schoolId?: string;
      slides?: unknown[];
      summaryNotes?: string;
    };
    const cleanSchoolId = String(schoolId || '').trim();
    if (!cleanSchoolId || !materialId || !Array.isArray(slides)) {
      return res.status(400).json({ error: 'schoolId, materialId, and slides are required.' });
    }

    const memberAccess = await verifySchoolMemberAccess(
      ctx.adminClient,
      cleanSchoolId,
      ctx.user.id,
      ctx.isPlatformAdmin
    );
    if (!memberAccess.allowed) {
      return res.status(403).json({ error: 'Active school membership is required.' });
    }

    const isAdminOrExam =
      (await verifySchoolAdminAccess(ctx.adminClient, cleanSchoolId, ctx.user.id, ctx.isPlatformAdmin)) ||
      memberAccess.role === 'Examination Officer';
    const isTeacherUser = ['Teacher', 'Class Teacher', 'Departmental Head'].includes(memberAccess.role || '');
    if (!isAdminOrExam && !isTeacherUser) {
      return res.status(403).json({ error: 'Teacher or Administrator access required.' });
    }

    try {
      const { data: existing, error: fetchErr } = await ctx.adminClient
        .from('learning_materials')
        .select('id, data')
        .eq('id', materialId)
        .eq('school_id', cleanSchoolId)
        .maybeSingle();
      if (fetchErr) throw fetchErr;
      if (!existing) return res.status(404).json({ error: 'Classroom material not found.' });

      const mData = (existing.data && typeof existing.data === 'object' ? existing.data : {}) as Record<
        string,
        unknown
      >;
      let teacherLabel = String(mData.createdBy || ctx.user.email || 'Teacher');

      if (!isAdminOrExam) {
        const targetClassId = String(mData.classId || '');
        const { activeEmployee, assignedClassIds } = await resolveTeacherContext(
          ctx.adminClient,
          cleanSchoolId,
          ctx.user,
          memberAccess.employeeId
        );
        if (targetClassId && !assignedClassIds.has(targetClassId)) {
          return res.status(403).json({ error: 'You may only save lessons for classes assigned to you.' });
        }
        if (activeEmployee?.data.fullName) {
          teacherLabel = String(activeEmployee.data.fullName);
        }
      }

      const cleanedSlides = slides.slice(0, 60).map((raw, idx) => {
        const s = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
        return {
          id: String(s.id || `slide_${idx + 1}`).slice(0, 64),
          ...(typeof s.title === 'string' && s.title.trim() ? { title: s.title.trim().slice(0, 140) } : {}),
          ...(typeof s.bodyText === 'string' && s.bodyText.trim()
            ? { bodyText: s.bodyText.trim().slice(0, 2000) }
            : {}),
          ...(typeof s.imageUrl === 'string' && s.imageUrl.trim()
            ? { imageUrl: s.imageUrl.trim().slice(0, 1000) }
            : {}),
          ...(typeof s.notes === 'string' && s.notes.trim() ? { notes: s.notes.trim().slice(0, 1500) } : {}),
          strokes: Array.isArray(s.strokes) ? s.strokes.slice(0, 800) : [],
        };
      });

      const nowIso = new Date().toISOString();
      const updatedData = {
        ...mData,
        slides: cleanedSlides,
        recordedTeaching: {
          slides: cleanedSlides,
          summaryNotes: typeof summaryNotes === 'string' ? summaryNotes.trim().slice(0, 2000) : '',
          savedAt: nowIso,
          teacherName: teacherLabel,
        },
        updatedAt: nowIso,
      };

      const { error: updErr } = await ctx.adminClient
        .from('learning_materials')
        .update({ data: updatedData, updated_at: nowIso })
        .eq('id', materialId)
        .eq('school_id', cleanSchoolId);
      if (updErr) throw updErr;

      return res.json({ ok: true, material: updatedData });
    } catch (err) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to save teaching board lesson.',
      });
    }
  });

  // Student / Parent: Upload an assignment submission file
  app.post('/api/student/assignments/upload', async (req, res) => {
    const ctx = await authenticateBearer(req, res);
    if (!ctx) return;

    const { schoolId, studentId, fileName, mimeType, base64Data } = (req.body || {}) as {
      schoolId?: string;
      studentId?: string;
      fileName?: string;
      mimeType?: string;
      base64Data?: string;
    };

    if (!schoolId || !studentId || !fileName || !base64Data) {
      return res.status(400).json({ error: 'schoolId, studentId, fileName, and file content are required.' });
    }

    const memberAccess = await verifySchoolMemberAccess(
      ctx.adminClient,
      schoolId,
      ctx.user.id,
      ctx.isPlatformAdmin
    );
    if (!memberAccess.allowed) {
      return res.status(403).json({ error: 'Active school membership is required.' });
    }

    const isAdmin = await verifySchoolAdminAccess(
      ctx.adminClient,
      schoolId,
      ctx.user.id,
      ctx.isPlatformAdmin
    );
    if (!isAdmin && ['Parent', 'Student'].includes(memberAccess.role || '')) {
      const linked = memberAccess.linkedStudentIds || [];
      if (!linked.includes(studentId)) {
        return res.status(403).json({ error: 'You may only upload assignment files for your own linked student record.' });
      }
    } else if (!isAdmin) {
      return res.status(403).json({ error: 'Student or Parent portal membership required to upload assignment work.' });
    }

    const rawName = String(fileName || 'assignment').trim();
    const ext = (rawName.split('.').pop() || '').toLowerCase();
    const cleanMime = String(mimeType || '').toLowerCase().split(';')[0].trim();

    if (
      !ALLOWED_MATERIAL_EXTS.has(ext) ||
      (cleanMime && !ALLOWED_MATERIAL_MIMES.has(cleanMime) && cleanMime !== 'application/octet-stream')
    ) {
      return res.status(400).json({
        error: 'Unsupported file type. Upload PDF, Word, PowerPoint, Excel, TXT, PNG/JPG/WebP, or MP3/WAV.',
      });
    }

    const strippedB64 = String(base64Data).includes(',')
      ? String(base64Data).split(',')[1]
      : String(base64Data);
    const buffer = Buffer.from(strippedB64, 'base64');
    if (!buffer.length || buffer.length > 6 * 1024 * 1024) {
      return res.status(400).json({ error: 'File must be between 1 byte and 6 MB.' });
    }

    const effectiveMime =
      cleanMime && ALLOWED_MATERIAL_MIMES.has(cleanMime)
        ? cleanMime
        : ext === 'pdf'
          ? 'application/pdf'
          : 'application/octet-stream';

    const safeFileName = rawName.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 96);
    const objectPath = `submissions/${schoolId}/${studentId}/${Date.now()}_${crypto.randomBytes(4).toString('hex')}_${safeFileName}`;

    try {
      const { data: buckets } = await ctx.adminClient.storage.listBuckets();
      if (!buckets?.some((b) => b.name === MATERIALS_BUCKET)) {
        const { error: bucketErr } = await ctx.adminClient.storage.createBucket(MATERIALS_BUCKET, {
          public: true,
          fileSizeLimit: 8 * 1024 * 1024,
        });
        if (bucketErr && !bucketErr.message.toLowerCase().includes('already exists')) {
          throw bucketErr;
        }
      }

      const { error: uploadErr } = await ctx.adminClient.storage
        .from(MATERIALS_BUCKET)
        .upload(objectPath, buffer, {
          contentType: effectiveMime,
          upsert: false,
        });
      if (uploadErr) throw uploadErr;

      const { data: urlData } = ctx.adminClient.storage
        .from(MATERIALS_BUCKET)
        .getPublicUrl(objectPath);

      return res.json({
        ok: true,
        attachmentUrl: urlData.publicUrl,
        attachmentName: rawName.slice(0, 140),
        attachmentMime: effectiveMime,
        attachmentSizeBytes: buffer.length,
      });
    } catch (err) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to upload assignment file.',
      });
    }
  });

  // Student / Parent: Submit an assignment answer + optional file attachment
  app.post('/api/student/assignments/:materialId/submit', async (req, res) => {
    const ctx = await authenticateBearer(req, res);
    if (!ctx) return;

    const materialId = String(req.params.materialId || '').trim();
    const {
      schoolId,
      studentId,
      answerText,
      attachmentUrl,
      attachmentName,
      attachmentMime,
      attachmentSizeBytes,
    } = (req.body || {}) as {
      schoolId?: string;
      studentId?: string;
      answerText?: string;
      attachmentUrl?: string;
      attachmentName?: string;
      attachmentMime?: string;
      attachmentSizeBytes?: number;
    };

    const cleanSchoolId = String(schoolId || '').trim();
    const cleanStudentId = String(studentId || '').trim();
    const cleanAnswer = String(answerText || '').trim();

    if (!cleanSchoolId || !materialId || !cleanStudentId) {
      return res.status(400).json({ error: 'schoolId, materialId, and studentId are required.' });
    }
    if (!cleanAnswer && !attachmentUrl) {
      return res.status(400).json({ error: 'Please enter a written answer or attach your completed work file.' });
    }

    const memberAccess = await verifySchoolMemberAccess(
      ctx.adminClient,
      cleanSchoolId,
      ctx.user.id,
      ctx.isPlatformAdmin
    );
    if (!memberAccess.allowed) {
      return res.status(403).json({ error: 'Active school membership is required.' });
    }

    const isAdmin = await verifySchoolAdminAccess(
      ctx.adminClient,
      cleanSchoolId,
      ctx.user.id,
      ctx.isPlatformAdmin
    );
    if (!isAdmin && ['Parent', 'Student'].includes(memberAccess.role || '')) {
      const linked = memberAccess.linkedStudentIds || [];
      if (!linked.includes(cleanStudentId)) {
        return res.status(403).json({ error: 'You may only submit assignments for your own linked student record.' });
      }
    } else if (!isAdmin) {
      return res.status(403).json({ error: 'Student or Parent access required to submit assignments.' });
    }

    try {
      const [{ data: matRow, error: matErr }, { data: stuRow, error: stuErr }] = await Promise.all([
        ctx.adminClient
          .from('learning_materials')
          .select('id, data')
          .eq('id', materialId)
          .eq('school_id', cleanSchoolId)
          .maybeSingle(),
        ctx.adminClient
          .from('students')
          .select('id, data')
          .eq('id', cleanStudentId)
          .eq('school_id', cleanSchoolId)
          .maybeSingle(),
      ]);
      if (matErr) throw matErr;
      if (stuErr) throw stuErr;
      if (!matRow) return res.status(404).json({ error: 'Assignment not found.' });
      if (!stuRow) return res.status(404).json({ error: 'Student record not found.' });

      const mData = (matRow.data && typeof matRow.data === 'object' ? matRow.data : {}) as Record<
        string,
        unknown
      >;
      const sData = (stuRow.data && typeof stuRow.data === 'object' ? stuRow.data : {}) as Record<
        string,
        unknown
      >;

      if (mData.classId && String(sData.classId || '') !== String(mData.classId)) {
        return res.status(403).json({ error: 'This assignment does not belong to your current class.' });
      }

      let safeAttachmentUrl: string | undefined;
      if (attachmentUrl && typeof attachmentUrl === 'string') {
        try {
          const parsed = new URL(attachmentUrl.trim());
          if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
            safeAttachmentUrl = parsed.toString();
          }
        } catch {
          safeAttachmentUrl = undefined;
        }
      }

      const existingSubs = Array.isArray(mData.submissions)
        ? (mData.submissions as Record<string, unknown>[])
        : [];
      const prior = existingSubs.find((sub) => String(sub.studentId || '') === cleanStudentId);
      if (prior && prior.status === 'graded') {
        return res.status(409).json({
          error: 'This assignment has already been marked by your teacher and can no longer be edited.',
        });
      }

      const nowIso = new Date().toISOString();
      const studentName = `${String(sData.firstName || '')} ${String(sData.lastName || '')}`.trim() || 'Student';
      const submission = {
        id: prior ? String(prior.id) : genId('sub'),
        studentId: cleanStudentId,
        studentName,
        studentCode: String(sData.studentIdCode || ''),
        submittedByUid: ctx.user.id,
        answerText: cleanAnswer.slice(0, 4000),
        ...(safeAttachmentUrl ? { attachmentUrl: safeAttachmentUrl } : {}),
        ...(attachmentName ? { attachmentName: String(attachmentName).slice(0, 140) } : {}),
        ...(attachmentMime ? { attachmentMime: String(attachmentMime).slice(0, 120) } : {}),
        ...(typeof attachmentSizeBytes === 'number' && Number.isFinite(attachmentSizeBytes)
          ? { attachmentSizeBytes: Math.max(0, Math.round(attachmentSizeBytes)) }
          : {}),
        submittedAt: nowIso,
        status: 'submitted' as const,
      };

      const nextSubs = [
        ...existingSubs.filter((sub) => String(sub.studentId || '') !== cleanStudentId),
        submission,
      ];
      const updatedMaterial = {
        ...mData,
        submissions: nextSubs,
        updatedAt: nowIso,
      };

      const { error: updErr } = await ctx.adminClient
        .from('learning_materials')
        .update({ data: updatedMaterial, updated_at: nowIso })
        .eq('id', materialId)
        .eq('school_id', cleanSchoolId);
      if (updErr) throw updErr;

      return res.json({ ok: true, submission, material: updatedMaterial });
    } catch (err) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to submit assignment.',
      });
    }
  });

  // Teacher / Admin / Exam Officer: Mark & grade a student's assignment submission
  app.post('/api/teacher/assignments/:materialId/grade', async (req, res) => {
    const ctx = await authenticateBearer(req, res);
    if (!ctx) return;

    const materialId = String(req.params.materialId || '').trim();
    const { schoolId, studentId, score, feedback } = (req.body || {}) as {
      schoolId?: string;
      studentId?: string;
      score?: number;
      feedback?: string;
    };

    const cleanSchoolId = String(schoolId || '').trim();
    const cleanStudentId = String(studentId || '').trim();
    const numericScore = Number(score);

    if (!cleanSchoolId || !materialId || !cleanStudentId || !Number.isFinite(numericScore)) {
      return res.status(400).json({ error: 'schoolId, materialId, studentId, and numeric score are required.' });
    }

    const memberAccess = await verifySchoolMemberAccess(
      ctx.adminClient,
      cleanSchoolId,
      ctx.user.id,
      ctx.isPlatformAdmin
    );
    if (!memberAccess.allowed) {
      return res.status(403).json({ error: 'Active school membership is required.' });
    }

    const isAdminOrExam =
      (await verifySchoolAdminAccess(ctx.adminClient, cleanSchoolId, ctx.user.id, ctx.isPlatformAdmin)) ||
      memberAccess.role === 'Examination Officer';
    const isTeacherUser = ['Teacher', 'Class Teacher', 'Departmental Head'].includes(memberAccess.role || '');
    if (!isAdminOrExam && !isTeacherUser) {
      return res.status(403).json({ error: 'Teacher, Examination Officer, or Administrator access required.' });
    }

    try {
      const [{ data: matRow, error: matErr }, { data: stuRow }] = await Promise.all([
        ctx.adminClient
          .from('learning_materials')
          .select('id, data')
          .eq('id', materialId)
          .eq('school_id', cleanSchoolId)
          .maybeSingle(),
        ctx.adminClient
          .from('students')
          .select('id, data')
          .eq('id', cleanStudentId)
          .eq('school_id', cleanSchoolId)
          .maybeSingle(),
      ]);
      if (matErr) throw matErr;
      if (!matRow) return res.status(404).json({ error: 'Assignment not found.' });

      const mData = (matRow.data && typeof matRow.data === 'object' ? matRow.data : {}) as Record<
        string,
        unknown
      >;
      let graderLabel = ctx.user.email || 'Teacher';

      if (!isAdminOrExam) {
        const targetClassId = String(mData.classId || '');
        const { activeEmployee, assignedClassIds } = await resolveTeacherContext(
          ctx.adminClient,
          cleanSchoolId,
          ctx.user,
          memberAccess.employeeId
        );
        if (targetClassId && !assignedClassIds.has(targetClassId)) {
          return res.status(403).json({ error: 'You may only grade assignments for classes assigned to you.' });
        }
        if (activeEmployee?.data.fullName) {
          graderLabel = String(activeEmployee.data.fullName);
        }
      }

      const maxScore = Math.max(1, Number(mData.maxScore || 100));
      const clampedScore = Math.min(maxScore, Math.max(0, Number(numericScore.toFixed(1))));
      const nowIso = new Date().toISOString();

      const existingSubs = Array.isArray(mData.submissions)
        ? (mData.submissions as Record<string, unknown>[])
        : [];
      const prior = existingSubs.find((sub) => String(sub.studentId || '') === cleanStudentId);
      const sData = (stuRow?.data && typeof stuRow.data === 'object' ? stuRow.data : {}) as Record<
        string,
        unknown
      >;
      const fallbackName =
        `${String(sData.firstName || '')} ${String(sData.lastName || '')}`.trim() || 'Student';

      const gradedSub = {
        id: prior ? String(prior.id) : genId('sub'),
        studentId: cleanStudentId,
        studentName: prior ? String(prior.studentName || fallbackName) : fallbackName,
        studentCode: prior ? String(prior.studentCode || sData.studentIdCode || '') : String(sData.studentIdCode || ''),
        submittedByUid: prior ? String(prior.submittedByUid || ctx.user.id) : ctx.user.id,
        answerText: prior ? String(prior.answerText || '') : '',
        ...(prior?.attachmentUrl ? { attachmentUrl: String(prior.attachmentUrl) } : {}),
        ...(prior?.attachmentName ? { attachmentName: String(prior.attachmentName) } : {}),
        ...(prior?.attachmentMime ? { attachmentMime: String(prior.attachmentMime) } : {}),
        ...(typeof prior?.attachmentSizeBytes === 'number'
          ? { attachmentSizeBytes: prior.attachmentSizeBytes }
          : {}),
        submittedAt: prior ? String(prior.submittedAt || nowIso) : nowIso,
        status: 'graded' as const,
        score: clampedScore,
        maxScore,
        feedback: typeof feedback === 'string' ? feedback.trim().slice(0, 1000) : '',
        gradedAt: nowIso,
        gradedBy: graderLabel,
      };

      const nextSubs = [
        ...existingSubs.filter((sub) => String(sub.studentId || '') !== cleanStudentId),
        gradedSub,
      ];
      const updatedMaterial = {
        ...mData,
        submissions: nextSubs,
        updatedAt: nowIso,
      };

      const { error: updErr } = await ctx.adminClient
        .from('learning_materials')
        .update({ data: updatedMaterial, updated_at: nowIso })
        .eq('id', materialId)
        .eq('school_id', cleanSchoolId);
      if (updErr) throw updErr;

      return res.json({ ok: true, submission: gradedSub, material: updatedMaterial });
    } catch (err) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to save assignment score.',
      });
    }
  });

  // Teacher / Admin / Exam Officer: Delete a published learning material / online class
  app.delete('/api/teacher/materials/:materialId', async (req, res) => {
    const ctx = await authenticateBearer(req, res);
    if (!ctx) return;

    const materialId = String(req.params.materialId || '').trim();
    const schoolId = typeof req.query.schoolId === 'string' ? req.query.schoolId.trim() : '';
    if (!schoolId || !materialId) {
      return res.status(400).json({ error: 'schoolId and materialId are required.' });
    }

    const memberAccess = await verifySchoolMemberAccess(
      ctx.adminClient,
      schoolId,
      ctx.user.id,
      ctx.isPlatformAdmin
    );
    if (!memberAccess.allowed) {
      return res.status(403).json({ error: 'Active school membership is required.' });
    }

    const isAdminOrExam =
      (await verifySchoolAdminAccess(ctx.adminClient, schoolId, ctx.user.id, ctx.isPlatformAdmin)) ||
      memberAccess.role === 'Examination Officer';
    const isTeacherUser = ['Teacher', 'Class Teacher', 'Departmental Head'].includes(memberAccess.role || '');

    if (!isAdminOrExam && !isTeacherUser) {
      return res.status(403).json({ error: 'Insufficient permissions to delete learning material.' });
    }

    try {
      const { data: existing, error: fetchErr } = await ctx.adminClient
        .from('learning_materials')
        .select('id, data')
        .eq('id', materialId)
        .eq('school_id', schoolId)
        .maybeSingle();
      if (fetchErr) throw fetchErr;
      if (!existing) return res.status(404).json({ error: 'Learning material not found.' });

      if (!isAdminOrExam) {
        const mData = (existing.data && typeof existing.data === 'object' ? existing.data : {}) as Record<string, unknown>;
        const targetClassId = String(mData.classId || '');
        const { assignedClassIds } = await resolveTeacherContext(
          ctx.adminClient,
          schoolId,
          ctx.user,
          memberAccess.employeeId
        );
        if (targetClassId && !assignedClassIds.has(targetClassId)) {
          return res.status(403).json({ error: 'You may only remove materials belonging to your assigned classes.' });
        }
      }

      const { error: delErr } = await ctx.adminClient
        .from('learning_materials')
        .delete()
        .eq('id', materialId)
        .eq('school_id', schoolId);
      if (delErr) throw delErr;

      return res.json({ ok: true });
    } catch (err) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to delete learning material.',
      });
    }
  });

  // Same-origin authenticated proxy for class lesson files & slides (prevents browser iframe/CORS blocks)
  app.get('/api/materials/proxy', async (req, res) => {
    const ctx = await authenticateBearer(req, res);
    if (!ctx) return;

    const schoolId = typeof req.query.schoolId === 'string' ? req.query.schoolId.trim() : '';
    const materialId = typeof req.query.materialId === 'string' ? req.query.materialId.trim() : '';
    const rawUrl = typeof req.query.url === 'string' ? req.query.url.trim() : '';

    if (!schoolId || !rawUrl) {
      return res.status(400).json({ error: 'schoolId and url query parameters are required.' });
    }

    const memberAccess = await verifySchoolMemberAccess(
      ctx.adminClient,
      schoolId,
      ctx.user.id,
      ctx.isPlatformAdmin
    );
    if (!memberAccess.allowed) {
      return res.status(403).json({ error: 'Active school membership required.' });
    }

    let parsedUrl: URL;
    try {
      parsedUrl = new URL(rawUrl);
    } catch {
      return res.status(400).json({ error: 'Invalid resource URL.' });
    }
    if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
      return res.status(400).json({ error: 'Only HTTP/HTTPS URLs are permitted.' });
    }

    const hostLower = parsedUrl.hostname.toLowerCase();
    if (
      hostLower === 'localhost' ||
      hostLower.endsWith('.local') ||
      /^127\.|^10\.|^192\.168\.|^169\.254\.|^0\.|^172\.(1[6-9]|2\d|3[01])\./.test(hostLower) ||
      hostLower === '::1'
    ) {
      return res.status(400).json({ error: 'Private network URLs are not permitted.' });
    }

    try {
      const storagePrefix = `/storage/v1/object/public/${MATERIALS_BUCKET}/`;
      const signPrefix = `/storage/v1/object/${MATERIALS_BUCKET}/`;
      let storagePath = '';
      if (parsedUrl.pathname.includes(storagePrefix)) {
        storagePath = decodeURIComponent(parsedUrl.pathname.split(storagePrefix)[1] || '');
      } else if (parsedUrl.pathname.includes(signPrefix)) {
        storagePath = decodeURIComponent(parsedUrl.pathname.split(signPrefix)[1] || '');
      }

      if (storagePath) {
        const expectedSchoolPrefix = `${schoolId}/`;
        const expectedSubPrefix = `submissions/${schoolId}/`;
        if (
          !storagePath.startsWith(expectedSchoolPrefix) &&
          !storagePath.startsWith(expectedSubPrefix)
        ) {
          return res.status(403).json({ error: 'File does not belong to this school tenant.' });
        }

        const { data: blobData, error: dlErr } = await ctx.adminClient.storage
          .from(MATERIALS_BUCKET)
          .download(storagePath);
        if (dlErr || !blobData) {
          return res.status(404).json({ error: dlErr?.message || 'Stored class file not found.' });
        }
        const buf = Buffer.from(await blobData.arrayBuffer());
        const ext = (storagePath.split('.').pop() || '').toLowerCase();
        const fallbackMime =
          ext === 'pdf'
            ? 'application/pdf'
            : ext === 'png'
              ? 'image/png'
              : ext === 'jpg' || ext === 'jpeg'
                ? 'image/jpeg'
                : ext === 'webp'
                  ? 'image/webp'
                  : ext === 'mp4'
                    ? 'video/mp4'
                    : ext === 'mp3'
                      ? 'audio/mpeg'
                      : blobData.type || 'application/octet-stream';

        res.setHeader('Content-Type', fallbackMime);
        res.setHeader('Content-Disposition', 'inline');
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Cache-Control', 'private, max-age=300');
        return res.send(buf);
      }

      // If non-bucket URL, verify it is registered on the school's material
      if (!materialId) {
        return res.status(403).json({ error: 'materialId is required for external lesson URLs.' });
      }
      const { data: matRow } = await ctx.adminClient
        .from('learning_materials')
        .select('id, data')
        .eq('id', materialId)
        .eq('school_id', schoolId)
        .maybeSingle();
      if (!matRow) {
        return res.status(404).json({ error: 'Learning material not found.' });
      }
      const mData = (matRow.data && typeof matRow.data === 'object' ? matRow.data : {}) as Record<
        string,
        unknown
      >;
      const knownUrls = new Set<string>();
      if (typeof mData.attachmentUrl === 'string') knownUrls.add(mData.attachmentUrl);
      if (typeof mData.resourceUrl === 'string') knownUrls.add(mData.resourceUrl);
      if (Array.isArray(mData.slides)) {
        mData.slides.forEach((s) => {
          const sl = s as Record<string, unknown>;
          if (typeof sl?.imageUrl === 'string') knownUrls.add(sl.imageUrl);
        });
      }
      const rec = mData.recordedTeaching as Record<string, unknown> | undefined;
      if (Array.isArray(rec?.slides)) {
        rec.slides.forEach((s) => {
          const sl = s as Record<string, unknown>;
          if (typeof sl?.imageUrl === 'string') knownUrls.add(sl.imageUrl);
        });
      }
      if (!knownUrls.has(rawUrl)) {
        return res.status(403).json({ error: 'Requested URL is not linked to this class material.' });
      }

      const upstream = await fetch(parsedUrl.toString(), { redirect: 'manual' });
      if (!upstream.ok) {
        return res.status(upstream.status).json({ error: 'Unable to fetch class resource.' });
      }
      const buf = Buffer.from(await upstream.arrayBuffer());
      if (buf.length > 12 * 1024 * 1024) {
        return res.status(413).json({ error: 'Class file exceeds 12 MB preview limit.' });
      }
      res.setHeader(
        'Content-Type',
        upstream.headers.get('content-type') || 'application/octet-stream'
      );
      res.setHeader('Content-Disposition', 'inline');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'private, max-age=300');
      return res.send(buf);
    } catch (err) {
      return res.status(502).json({
        error: err instanceof Error ? err.message : 'Unable to stream class resource.',
      });
    }
  });

  // Live Classroom HTTP State Sync & Action Fallback (guarantees live board works even if WebSockets are blocked by a proxy)
  app.get('/api/classroom/:schoolId/:materialId/sync', async (req, res) => {
    const ctx = await authenticateBearer(req, res);
    if (!ctx) return;

    const schoolId = String(req.params.schoolId || '').trim();
    const materialId = String(req.params.materialId || '').trim();
    if (!schoolId || !materialId) {
      return res.status(400).json({ error: 'schoolId and materialId are required.' });
    }

    try {
      const authRes = await authorizeAndGetClassroomRoom({
        adminClient: ctx.adminClient,
        user: ctx.user,
        schoolId,
        materialId,
      });
      if (!authRes.ok) {
        return res.status(authRes.status).json({ error: authRes.message });
      }
      const { room, actor } = authRes;
      const existingHttp = room.httpParticipants.get(actor.uid);
      const hasWs = Array.from(room.participants.values()).some((p) => p.uid === actor.uid);
      if (!hasWs) {
        room.httpParticipants.set(actor.uid, {
          uid: actor.uid,
          displayName: actor.displayName,
          role: actor.role,
          handRaised: existingHttp?.handRaised || false,
          joinedAt: existingHttp?.joinedAt || new Date().toISOString(),
          lastSeenAt: Date.now(),
        });
      }
      return res.json(buildRoomSyncPayload(room, actor));
    } catch (err) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to synchronize classroom state.',
      });
    }
  });

  app.post('/api/classroom/:schoolId/:materialId/action', async (req, res) => {
    const ctx = await authenticateBearer(req, res);
    if (!ctx) return;

    const schoolId = String(req.params.schoolId || '').trim();
    const materialId = String(req.params.materialId || '').trim();
    const payload = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
      string,
      unknown
    >;

    if (!schoolId || !materialId) {
      return res.status(400).json({ error: 'schoolId and materialId are required.' });
    }

    try {
      const authRes = await authorizeAndGetClassroomRoom({
        adminClient: ctx.adminClient,
        user: ctx.user,
        schoolId,
        materialId,
      });
      if (!authRes.ok) {
        return res.status(authRes.status).json({ error: authRes.message });
      }
      const { room, actor } = authRes;
      const existingHttp = room.httpParticipants.get(actor.uid);
      const hasWs = Array.from(room.participants.values()).some((p) => p.uid === actor.uid);
      if (!hasWs) {
        room.httpParticipants.set(actor.uid, {
          uid: actor.uid,
          displayName: actor.displayName,
          role: actor.role,
          handRaised: existingHttp?.handRaised || false,
          joinedAt: existingHttp?.joinedAt || new Date().toISOString(),
          lastSeenAt: Date.now(),
        });
      }
      applyClassroomAction({ room, actor, msg: payload });
      return res.json({ ok: true, state: buildRoomSyncPayload(room, actor) });
    } catch (err) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to apply classroom action.',
      });
    }
  });

  // Staff Member (or Admin previewing a staff member): Fetch ONLY the authenticated staff member's own payslips
  app.get('/api/staff/payslips', async (req, res) => {
    const ctx = await authenticateBearer(req, res);
    if (!ctx) return;

    const schoolId = typeof req.query.schoolId === 'string' ? req.query.schoolId.trim() : '';
    const requestedEmployeeId = typeof req.query.employeeId === 'string' ? req.query.employeeId.trim() : '';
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
      return res.status(403).json({ error: 'Active school membership is required.' });
    }

    const isAdminUser = await verifySchoolAdminAccess(
      ctx.adminClient,
      schoolId,
      ctx.user.id,
      ctx.isPlatformAdmin
    );

    if (!isAdminUser && ['Parent', 'Student'].includes(memberAccess.role || '')) {
      return res.status(403).json({ error: 'Staff portal membership is required to access employee payslips.' });
    }

    try {
      const { data: empRows, error: empErr } = await ctx.adminClient
        .from('employees')
        .select('id, email, data, created_at')
        .eq('school_id', schoolId);
      if (empErr) throw empErr;

      const mappedEmployees = (empRows || []).map((r) => {
        const d = (r.data && typeof r.data === 'object' ? r.data : {}) as Record<string, unknown>;
        return {
          ...d,
          id: String(r.id),
          schoolId,
          email: String(r.email || d.email || ''),
        } as Record<string, unknown>;
      });

      const callerEmail = String(ctx.user.email || '').trim().toLowerCase();
      let targetEmployee: Record<string, unknown> | undefined;

      if (requestedEmployeeId && !isAdminUser) {
        const ownEmp =
          (memberAccess.employeeId
            ? mappedEmployees.find((e) => String(e.id) === memberAccess.employeeId)
            : undefined) ||
          (callerEmail
            ? mappedEmployees.find((e) => String(e.email || '').trim().toLowerCase() === callerEmail)
            : undefined);
        if (!ownEmp || String(ownEmp.id) !== requestedEmployeeId) {
          return res.status(403).json({
            error: 'Staff members may only view and download their own payslips.',
          });
        }
        targetEmployee = ownEmp;
      } else if (isAdminUser && requestedEmployeeId) {
        targetEmployee = mappedEmployees.find((e) => String(e.id) === requestedEmployeeId);
      } else {
        targetEmployee =
          (memberAccess.employeeId
            ? mappedEmployees.find((e) => String(e.id) === memberAccess.employeeId)
            : undefined) ||
          (callerEmail
            ? mappedEmployees.find((e) => String(e.email || '').trim().toLowerCase() === callerEmail)
            : undefined);
      }

      if (!targetEmployee) {
        return res.json({
          ok: true,
          employee: null,
          payslips: [],
        });
      }

      const targetEmpId = String(targetEmployee.id || '');
      const targetEmpName = String(targetEmployee.fullName || '').trim().toLowerCase();

      const { data: runRows, error: runErr } = await ctx.adminClient
        .from('payroll_runs')
        .select('id, data, created_at')
        .eq('school_id', schoolId);
      if (runErr) throw runErr;

      const payslips: Array<{
        runId: string;
        month: string;
        status: string;
        createdAt: string;
        item: Record<string, unknown>;
      }> = [];

      (runRows || []).forEach((row) => {
        const d = (row.data && typeof row.data === 'object' ? row.data : {}) as Record<string, unknown>;
        const status = String(d.status || 'approved');
        if (!isAdminUser && status === 'draft') return;
        const items = Array.isArray(d.items) ? (d.items as Record<string, unknown>[]) : [];
        const matchedItem = items.find((it) => {
          const itemEmpId = String(it.employeeId || '');
          if (itemEmpId && itemEmpId === targetEmpId) return true;
          if (!itemEmpId && targetEmpName && String(it.employeeName || '').trim().toLowerCase() === targetEmpName) {
            return true;
          }
          return false;
        });
        if (!matchedItem) return;

        payslips.push({
          runId: String(row.id),
          month: String(d.month || ''),
          status,
          createdAt: String(d.createdAt || row.created_at || ''),
          item: {
            ...matchedItem,
            employeeCode: matchedItem.employeeCode || targetEmployee?.employeeCode || '',
            department: matchedItem.department || targetEmployee?.department || '',
            roleTitle: matchedItem.roleTitle || targetEmployee?.roleTitle || '',
            taxNumber:
              matchedItem.taxNumber ||
              targetEmployee?.taxNumber ||
              targetEmployee?.ssnitNumber ||
              '',
          },
        });
      });

      payslips.sort((a, b) => (b.month || '').localeCompare(a.month || ''));

      const { payslipToken: _pt, payslipTokenCreatedAt: _ptAt, ...safeSelfEmployee } = targetEmployee;

      return res.json({
        ok: true,
        employee: safeSelfEmployee,
        payslips,
      });
    } catch (err) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to load staff payslips.',
      });
    }
  });

  // =========================================================================
  // SUBMITTED & PERMANENTLY LOCKED STUDENT ATTENDANCE ENDPOINT
  // =========================================================================
  app.post('/api/schools/:schoolId/attendance/submit', async (req, res) => {
    const ctx = await authenticateBearer(req, res);
    if (!ctx) return;

    const schoolId = String(req.params.schoolId || '').trim();
    const classId = String(req.body?.classId || '').trim();
    const date = String(req.body?.date || '').trim().slice(0, 10);
    const session = String(req.body?.session || 'Morning').trim();
    const rawRecords = Array.isArray(req.body?.records) ? req.body.records : [];

    if (!schoolId || !classId || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      return res.status(400).json({ error: 'Valid schoolId, classId, and date (YYYY-MM-DD) are required.' });
    }
    if (!['Morning', 'Afternoon', 'Full Day'].includes(session)) {
      return res.status(400).json({ error: 'Session must be Morning, Afternoon, or Full Day.' });
    }
    if (rawRecords.length === 0) {
      return res.status(400).json({ error: 'Please mark attendance for at least one student before submitting.' });
    }

    const memberAccess = await verifySchoolMemberAccess(
      ctx.adminClient,
      schoolId,
      ctx.user.id,
      ctx.isPlatformAdmin
    );
    if (!memberAccess.allowed) {
      return res.status(403).json({ error: 'Active school membership is required.' });
    }

    const isAdminUser = await verifySchoolAdminAccess(
      ctx.adminClient,
      schoolId,
      ctx.user.id,
      ctx.isPlatformAdmin
    );
    const isTeacherUser = ['Teacher', 'Class Teacher', 'Departmental Head'].includes(memberAccess.role || '');
    if (!isAdminUser && !isTeacherUser) {
      return res.status(403).json({ error: 'Only assigned teachers or administrators may submit class attendance.' });
    }

    try {
      const [{ data: clsRow }, { data: empRows }, { data: stuRows }, { data: existingAttRows }] = await Promise.all([
        ctx.adminClient.from('classes').select('id, data').eq('school_id', schoolId).eq('id', classId).maybeSingle(),
        ctx.adminClient.from('employees').select('id, email, data').eq('school_id', schoolId),
        ctx.adminClient.from('students').select('id, data').eq('school_id', schoolId),
        ctx.adminClient
          .from('attendance')
          .select('id, target_id, data')
          .eq('school_id', schoolId)
          .eq('attendance_type', 'student'),
      ]);

      if (!clsRow) {
        return res.status(404).json({ error: 'Selected class was not found.' });
      }

      const callerEmail = String(ctx.user.email || '').trim().toLowerCase();
      const callerEmp = (empRows || []).find((r) => {
        const d = (r.data && typeof r.data === 'object' ? r.data : {}) as Record<string, unknown>;
        return (
          (memberAccess.employeeId && String(r.id) === memberAccess.employeeId) ||
          (callerEmail && String(r.email || d.email || '').trim().toLowerCase() === callerEmail)
        );
      });
      const callerEmpId = callerEmp ? String(callerEmp.id) : '';
      const callerEmpData = (callerEmp?.data && typeof callerEmp.data === 'object' ? callerEmp.data : {}) as Record<string, unknown>;
      const clsData = (clsRow.data && typeof clsRow.data === 'object' ? clsRow.data : {}) as Record<string, unknown>;

      if (!isAdminUser) {
        const assignedClassIds = Array.isArray(callerEmpData.assignedClassIds)
          ? (callerEmpData.assignedClassIds as unknown[]).map((v) => String(v))
          : [];
        const classTeacherIds = Array.isArray(clsData.classTeacherIds)
          ? (clsData.classTeacherIds as unknown[]).map((v) => String(v))
          : [];
        const isAssignedClassTeacher =
          Boolean(callerEmpId) &&
          (String(clsData.classTeacherId || '') === callerEmpId ||
            classTeacherIds.includes(callerEmpId) ||
            assignedClassIds.includes(classId));

        if (!isAssignedClassTeacher) {
          return res.status(403).json({
            error: 'Only the assigned Class Teacher for this class or a School Administrator may submit its attendance register.',
          });
        }
      }

      // Check permanent lock: once submitted for this class + date + session, it CANNOT be modified again!
      const matchingExisting = (existingAttRows || []).filter((r) => {
        const d = (r.data && typeof r.data === 'object' ? r.data : {}) as Record<string, unknown>;
        return (
          String(d.classId || '') === classId &&
          String(d.date || '').slice(0, 10) === date &&
          String(d.session || '') === session
        );
      });
      const alreadyLocked = matchingExisting.some((r) => {
        const d = (r.data && typeof r.data === 'object' ? r.data : {}) as Record<string, unknown>;
        return Boolean(d.locked || d.submitted);
      });
      if (alreadyLocked) {
        return res.status(409).json({
          error: `Attendance for ${String(clsData.name || 'this class')} on ${date} (${session}) has already been submitted and locked. It cannot be edited again.`,
        });
      }

      const validStudentsMap = new Map<string, string>();
      (stuRows || []).forEach((s) => {
        const d = (s.data && typeof s.data === 'object' ? s.data : {}) as Record<string, unknown>;
        if (String(d.classId || '') === classId) {
          validStudentsMap.set(
            String(s.id),
            `${String(d.firstName || '').trim()} ${String(d.lastName || '').trim()}`.trim() || 'Student'
          );
        }
      });

      const allowedStatuses = new Set(['present', 'late', 'absent', 'excused']);
      const nowIso = new Date().toISOString();
      const submittedByName =
        String(callerEmpData.fullName || ctx.user.user_metadata?.displayName || ctx.user.email || 'Teacher').trim();

      const cleanedRecords: Array<{
        id: string;
        studentId: string;
        targetName: string;
        status: 'present' | 'late' | 'absent' | 'excused';
        reason?: string;
      }> = [];
      const seenStudentIds = new Set<string>();

      for (const raw of rawRecords) {
        const item = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
        const studentId = String(item.studentId || '').trim();
        const status = String(item.status || '').trim() as 'present' | 'late' | 'absent' | 'excused';
        if (!studentId || !validStudentsMap.has(studentId) || seenStudentIds.has(studentId)) continue;
        if (!allowedStatuses.has(status)) {
          return res.status(400).json({ error: `Invalid attendance status: ${status}` });
        }
        seenStudentIds.add(studentId);
        cleanedRecords.push({
          id: `att_${crypto.randomBytes(6).toString('hex')}`,
          studentId,
          targetName: validStudentsMap.get(studentId) || 'Student',
          status,
          ...(item.reason ? { reason: String(item.reason).trim().slice(0, 200) } : {}),
        });
      }

      if (cleanedRecords.length === 0) {
        return res.status(400).json({ error: 'No valid students from this class were included in the attendance submission.' });
      }

      // Remove any older unlocked drafts for the exact same class/date/session before locking the final set
      const staleIds = matchingExisting.map((r) => String(r.id)).filter(Boolean);
      if (staleIds.length > 0) {
        await ctx.adminClient
          .from('attendance')
          .delete()
          .eq('school_id', schoolId)
          .in('id', staleIds);
      }

      const rowsToInsert = cleanedRecords.map((rec) => ({
        id: rec.id,
        school_id: schoolId,
        target_id: rec.studentId,
        attendance_type: 'student',
        data: {
          id: rec.id,
          schoolId,
          type: 'student',
          targetId: rec.studentId,
          targetName: rec.targetName,
          classId,
          date,
          session,
          status: rec.status,
          ...(rec.reason ? { reason: rec.reason } : {}),
          submitted: true,
          locked: true,
          submittedAt: nowIso,
          submittedByUid: ctx.user.id,
          submittedByName,
        },
      }));

      const { error: insErr } = await ctx.adminClient.from('attendance').insert(rowsToInsert);
      if (insErr) throw insErr;

      await ctx.adminClient.from('audit_logs').insert({
        id: genId('aud'),
        school_id: schoolId,
        data: {
          userUid: ctx.user.id,
          userEmail: ctx.user.email || '',
          action: 'ATTENDANCE_SUBMITTED_LOCKED',
          entity: 'attendance',
          recordId: `${classId}:${date}:${session}`,
          summary: `${submittedByName} submitted and locked ${session} attendance for ${String(clsData.name || classId)} on ${date} (${cleanedRecords.length} students).`,
        },
      });

      return res.json({
        ok: true,
        submittedAt: nowIso,
        submittedByName,
        count: cleanedRecords.length,
        records: rowsToInsert.map((r) => r.data),
      });
    } catch (err) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to submit attendance register.',
      });
    }
  });

  // =========================================================================
  // SCHOOL STAFF CHAT DIRECTORY & PRIVATE DIRECT MESSAGES
  // =========================================================================
  async function resolveSchoolChatParticipants(
    adminClient: SupabaseClient,
    schoolId: string
  ): Promise<Array<{ id: string; name: string; role: string; email: string; department: string; isAdmin: boolean; uid?: string }>> {
    const [{ data: schoolRow }, { data: empRows }, { data: memRows }] = await Promise.all([
      adminClient.from('schools').select('id, owner_uid, name, data').eq('id', schoolId).maybeSingle(),
      adminClient.from('employees').select('id, email, data').eq('school_id', schoolId),
      adminClient
        .from('school_members')
        .select('uid, email, display_name, role, employee_id, status')
        .eq('school_id', schoolId)
        .eq('status', 'active'),
    ]);

    const participants: Array<{ id: string; name: string; role: string; email: string; department: string; isAdmin: boolean; uid?: string }> = [];
    const seenIds = new Set<string>();
    const seenEmails = new Set<string>();

    const schData = (schoolRow?.data && typeof schoolRow.data === 'object' ? schoolRow.data : {}) as Record<string, unknown>;
    if (schoolRow?.owner_uid) {
      const ownerId = `admin:${String(schoolRow.owner_uid)}`;
      participants.push({
        id: ownerId,
        name: String(schData.headteacherName || schData.proprietorName || 'School Administrator'),
        role: 'School Administrator',
        email: String(schData.email || ''),
        department: 'Administration',
        isAdmin: true,
        uid: String(schoolRow.owner_uid),
      });
      seenIds.add(ownerId);
    }

    (empRows || []).forEach((r) => {
      const d = (r.data && typeof r.data === 'object' ? r.data : {}) as Record<string, unknown>;
      // Skip non-teaching staff who cannot log in to chat
      if (String(d.roleTitle || '') === 'Non-Teaching Staff' || Boolean(d.noPortalLogin)) return;
      const empId = String(r.id);
      const email = String(r.email || d.email || '').trim().toLowerCase();
      if (seenIds.has(empId)) return;
      const matchedMem = (memRows || []).find(
        (m) =>
          (m.employee_id && String(m.employee_id) === empId) ||
          (email && String(m.email || '').trim().toLowerCase() === email)
      );
      participants.push({
        id: empId,
        name: String(d.fullName || 'Staff Member'),
        role: String(d.roleTitle || d.category || 'Teacher'),
        email,
        department: String(d.department || ''),
        isAdmin: SERVER_FEE_ADMIN_ROLES.has(String(matchedMem?.role || '')),
        uid: matchedMem?.uid ? String(matchedMem.uid) : undefined,
      });
      seenIds.add(empId);
      if (email) seenEmails.add(email);
    });

    // Include active admin/staff school_members who don't have an employee row (e.g. Assistant Admin)
    (memRows || []).forEach((m) => {
      const role = String(m.role || '');
      if (['Parent', 'Student', 'Non-Teaching Staff'].includes(role)) return;
      const uid = String(m.uid || '');
      const email = String(m.email || '').trim().toLowerCase();
      if (schoolRow?.owner_uid && uid === String(schoolRow.owner_uid)) return;
      if (m.employee_id && seenIds.has(String(m.employee_id))) return;
      if (email && seenEmails.has(email)) return;
      const memChatId = `member:${uid}`;
      if (seenIds.has(memChatId)) return;
      participants.push({
        id: memChatId,
        name: String(m.display_name || email.split('@')[0] || 'Staff Member'),
        role: role || 'Staff',
        email,
        department: SERVER_FEE_ADMIN_ROLES.has(role) ? 'Administration' : 'Staff',
        isAdmin: SERVER_FEE_ADMIN_ROLES.has(role),
        uid,
      });
      seenIds.add(memChatId);
      if (email) seenEmails.add(email);
    });

    return participants;
  }

  function resolveCallerChatParticipant(
    participants: Array<{ id: string; name: string; role: string; email: string; department: string; isAdmin: boolean; uid?: string }>,
    uid: string,
    email: string,
    employeeId?: string,
    fallbackName?: string,
    fallbackRole?: string
  ) {
    const emailLower = email.trim().toLowerCase();
    return (
      (employeeId ? participants.find((p) => p.id === employeeId) : undefined) ||
      participants.find((p) => p.uid === uid) ||
      (emailLower ? participants.find((p) => p.email && p.email.toLowerCase() === emailLower) : undefined) ||
      participants.find((p) => p.id === `admin:${uid}`) ||
      participants.find((p) => p.id === `member:${uid}`) || {
        id: `member:${uid}`,
        name: fallbackName || email.split('@')[0] || 'Staff Member',
        role: fallbackRole || 'Staff',
        email: emailLower,
        department: '',
        isAdmin: false,
        uid,
      }
    );
  }

  app.get('/api/schools/:schoolId/chat/directory', async (req, res) => {
    const ctx = await authenticateBearer(req, res);
    if (!ctx) return;

    const schoolId = String(req.params.schoolId || '').trim();
    if (!schoolId) return res.status(400).json({ error: 'schoolId is required.' });

    const memberAccess = await verifySchoolMemberAccess(
      ctx.adminClient,
      schoolId,
      ctx.user.id,
      ctx.isPlatformAdmin
    );
    if (!memberAccess.allowed || ['Parent', 'Student'].includes(memberAccess.role || '')) {
      return res.status(403).json({ error: 'Active school staff access is required for staff messaging.' });
    }

    try {
      const participants = await resolveSchoolChatParticipants(ctx.adminClient, schoolId);
      const self = resolveCallerChatParticipant(
        participants,
        ctx.user.id,
        String(ctx.user.email || ''),
        memberAccess.employeeId,
        String(ctx.user.user_metadata?.displayName || ''),
        memberAccess.role
      );
      return res.json({
        ok: true,
        selfId: self.id,
        participants: participants.map(({ id, name, role, email, department, isAdmin }) => ({
          id,
          name,
          role,
          email,
          department,
          isAdmin,
        })),
      });
    } catch (err) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to load staff chat directory.',
      });
    }
  });

  app.get('/api/schools/:schoolId/chat/messages', async (req, res) => {
    const ctx = await authenticateBearer(req, res);
    if (!ctx) return;

    const schoolId = String(req.params.schoolId || '').trim();
    if (!schoolId) return res.status(400).json({ error: 'schoolId is required.' });

    const memberAccess = await verifySchoolMemberAccess(
      ctx.adminClient,
      schoolId,
      ctx.user.id,
      ctx.isPlatformAdmin
    );
    if (!memberAccess.allowed || ['Parent', 'Student'].includes(memberAccess.role || '')) {
      return res.status(403).json({ error: 'Active school staff access is required for staff messaging.' });
    }

    try {
      const [participants, msgRes] = await Promise.all([
        resolveSchoolChatParticipants(ctx.adminClient, schoolId),
        ctx.adminClient
          .from('chat_messages')
          .select('id, sender_uid, data, created_at')
          .eq('school_id', schoolId)
          .order('created_at', { ascending: true }),
      ]);
      if (msgRes.error) throw msgRes.error;

      const self = resolveCallerChatParticipant(
        participants,
        ctx.user.id,
        String(ctx.user.email || ''),
        memberAccess.employeeId,
        String(ctx.user.user_metadata?.displayName || ''),
        memberAccess.role
      );

      // Strict privacy: show all group messages, and ONLY direct messages where caller is sender or recipient
      const myIds = new Set<string>([
        self.id,
        `member:${ctx.user.id}`,
        `user:${ctx.user.id}`,
        `admin:${ctx.user.id}`,
      ]);
      if (memberAccess.employeeId) myIds.add(memberAccess.employeeId);

      const messages = (msgRes.data || [])
        .map((row) => {
          const d = (row.data && typeof row.data === 'object' ? row.data : {}) as Record<string, unknown>;
          return {
            ...d,
            id: String(row.id),
            schoolId,
            senderUid: String(row.sender_uid || d.senderUid || ''),
            createdAt: String(d.createdAt || row.created_at || ''),
          } as Record<string, unknown>;
        })
        .filter((m) => {
          if (String(m.channelType || 'group') !== 'direct') return true;
          const sId = String(m.senderParticipantId || '');
          const rId = String(m.recipientParticipantId || '');
          const chId = String(m.channelId || '');
          if (String(m.senderUid || '') === ctx.user.id) return true;
          if (myIds.has(sId) || myIds.has(rId)) return true;
          if (chId.startsWith('dm:')) {
            const parts = chId.slice(3).split('__');
            if (parts.some((p) => myIds.has(p))) return true;
          }
          return false;
        });

      return res.json({
        ok: true,
        selfId: self.id,
        messages,
      });
    } catch (err) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to load messages.',
      });
    }
  });

  app.post('/api/schools/:schoolId/chat/send', async (req, res) => {
    const ctx = await authenticateBearer(req, res);
    if (!ctx) return;

    const schoolId = String(req.params.schoolId || '').trim();
    const channelType = req.body?.channelType === 'direct' ? 'direct' : 'group';
    const rawGroupChannelId = String(req.body?.channelId || '').trim();
    const recipientParticipantId = String(req.body?.recipientParticipantId || '').trim();
    const text = String(req.body?.text || '').trim().slice(0, 3000);

    if (!schoolId || !text) {
      return res.status(400).json({ error: 'schoolId and message text are required.' });
    }

    const memberAccess = await verifySchoolMemberAccess(
      ctx.adminClient,
      schoolId,
      ctx.user.id,
      ctx.isPlatformAdmin
    );
    if (!memberAccess.allowed || ['Parent', 'Student'].includes(memberAccess.role || '')) {
      return res.status(403).json({ error: 'Active school staff access is required to send messages.' });
    }

    try {
      const participants = await resolveSchoolChatParticipants(ctx.adminClient, schoolId);
      const isAdminUser = await verifySchoolAdminAccess(
        ctx.adminClient,
        schoolId,
        ctx.user.id,
        ctx.isPlatformAdmin
      );
      const requestedSenderId = String(req.body?.senderParticipantId || '').trim();
      const self =
        (isAdminUser && requestedSenderId
          ? participants.find((p) => p.id === requestedSenderId)
          : undefined) ||
        resolveCallerChatParticipant(
          participants,
          ctx.user.id,
          String(ctx.user.email || ''),
          memberAccess.employeeId,
          String(ctx.user.user_metadata?.displayName || ''),
          memberAccess.role
        );

      let channelId = rawGroupChannelId;
      let channelName = String(req.body?.channelName || 'Staff Chat');
      let recipient: { id: string; name: string; role: string } | undefined;

      if (channelType === 'direct') {
        const foundRecipient = participants.find((p) => p.id === recipientParticipantId);
        if (!foundRecipient) {
          return res.status(404).json({ error: 'Selected recipient was not found in this school.' });
        }
        if (foundRecipient.id === self.id) {
          return res.status(400).json({ error: 'Please select another person to message directly.' });
        }
        recipient = { id: foundRecipient.id, name: foundRecipient.name, role: foundRecipient.role };
        channelId = `dm:${[self.id, foundRecipient.id].sort().join('__')}`;
        channelName = `${self.name} ↔ ${foundRecipient.name}`;
      } else {
        const allowedGroups = new Map<string, string>([
          ['group:all_staff', 'All Staff & Teachers Group'],
          ['group:teachers', 'Teachers Staff Room'],
          ['group:admin', 'Leadership & Administration'],
        ]);
        if (!allowedGroups.has(channelId)) {
          channelId = 'group:all_staff';
        }
        channelName = allowedGroups.get(channelId) || 'All Staff & Teachers Group';
      }

      const msgId = `msg_${crypto.randomBytes(6).toString('hex')}`;
      const nowIso = new Date().toISOString();
      const msgData = {
        id: msgId,
        schoolId,
        channelType,
        channelId,
        channelName,
        senderUid: ctx.user.id,
        senderParticipantId: self.id,
        senderName: self.name,
        senderRole: self.role,
        ...(recipient
          ? {
              recipientParticipantId: recipient.id,
              recipientName: recipient.name,
              recipientRole: recipient.role,
            }
          : {}),
        text,
        createdAt: nowIso,
      };

      const { error: insErr } = await ctx.adminClient.from('chat_messages').insert({
        id: msgId,
        school_id: schoolId,
        sender_uid: ctx.user.id,
        data: msgData,
      });
      if (insErr) throw insErr;

      return res.json({ ok: true, message: msgData });
    } catch (err) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to send message right now.',
      });
    }
  });

  app.delete('/api/schools/:schoolId/chat/messages/:messageId', async (req, res) => {
    const ctx = await authenticateBearer(req, res);
    if (!ctx) return;

    const schoolId = String(req.params.schoolId || '').trim();
    const messageId = String(req.params.messageId || '').trim();
    if (!schoolId || !messageId) {
      return res.status(400).json({ error: 'schoolId and messageId are required.' });
    }

    try {
      const { data: msgRow } = await ctx.adminClient
        .from('chat_messages')
        .select('id, sender_uid')
        .eq('school_id', schoolId)
        .eq('id', messageId)
        .maybeSingle();
      if (!msgRow) return res.status(404).json({ error: 'Message not found.' });

      const isAdminUser = await verifySchoolAdminAccess(
        ctx.adminClient,
        schoolId,
        ctx.user.id,
        ctx.isPlatformAdmin
      );
      if (!isAdminUser && String(msgRow.sender_uid || '') !== ctx.user.id) {
        return res.status(403).json({ error: 'You can only delete your own messages.' });
      }

      const { error: delErr } = await ctx.adminClient
        .from('chat_messages')
        .delete()
        .eq('school_id', schoolId)
        .eq('id', messageId);
      if (delErr) throw delErr;

      return res.json({ ok: true, deletedId: messageId });
    } catch (err) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to delete message.',
      });
    }
  });

  // =========================================================================
  // ENCRYPTED SERVER-ONLY WORKFLOW STORE HELPERS
  // (Stored in RLS-locked gateway_secrets table so no direct client reads can leak private records)
  // =========================================================================
  async function readWorkflowItems<T>(adminClient: SupabaseClient, scopeId: string): Promise<T[]> {
    const raw = await readScopeSecrets<{ itemsJson?: string }>(adminClient, scopeId);
    if (!raw?.itemsJson || typeof raw.itemsJson !== 'string') return [];
    try {
      const parsed = JSON.parse(raw.itemsJson);
      return Array.isArray(parsed) ? (parsed as T[]) : [];
    } catch {
      return [];
    }
  }

  async function writeWorkflowItems<T>(
    adminClient: SupabaseClient,
    scopeId: string,
    items: T[],
    actorEmail: string
  ): Promise<void> {
    await writeScopeSecrets<{ itemsJson?: string }>(
      adminClient,
      scopeId,
      { itemsJson: JSON.stringify(items.slice(0, 400)) },
      [],
      actorEmail || 'workflow-system'
    );
  }

  function sanitizeHttpUrlServer(raw?: unknown): string | undefined {
    const s = String(raw || '').trim();
    if (!s) return undefined;
    try {
      const parsed = new URL(s);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        return parsed.toString();
      }
    } catch {
      return undefined;
    }
    return undefined;
  }

  async function resolveCallerSchoolIdentity(
    adminClient: SupabaseClient,
    schoolId: string,
    uid: string,
    userEmail: string,
    memberEmployeeId?: string,
    fallbackDisplayName?: string,
    fallbackRole?: string
  ): Promise<{
    employeeId: string;
    fullName: string;
    email: string;
    role: string;
    headedDeptNames: string[];
    assignedClassIds: string[];
    subjectIds: string[];
  }> {
    const [{ data: schRow }, { data: empRows }, { data: clsRows }, { data: subRows }, { data: ttRows }] =
      await Promise.all([
        adminClient.from('schools').select('id, school_type, data').eq('id', schoolId).maybeSingle(),
        adminClient.from('employees').select('id, email, data').eq('school_id', schoolId),
        adminClient.from('classes').select('id, data').eq('school_id', schoolId),
        adminClient.from('subjects').select('id, data').eq('school_id', schoolId),
        adminClient.from('timetables').select('id, data').eq('school_id', schoolId),
      ]);

    const emailLower = userEmail.trim().toLowerCase();
    const empRow = (empRows || []).find((r) => {
      const d = (r.data && typeof r.data === 'object' ? r.data : {}) as Record<string, unknown>;
      return (
        (memberEmployeeId && String(r.id) === memberEmployeeId) ||
        (emailLower && String(r.email || d.email || '').trim().toLowerCase() === emailLower)
      );
    });
    const empId = empRow ? String(empRow.id) : '';
    const empData = (empRow?.data && typeof empRow.data === 'object' ? empRow.data : {}) as Record<string, unknown>;
    const schData = (schRow?.data && typeof schRow.data === 'object' ? schRow.data : {}) as Record<string, unknown>;
    const depts = Array.isArray(schData.academicDepartments)
      ? (schData.academicDepartments as Array<Record<string, unknown>>)
      : [];

    const headedDeptNames: string[] = [];
    depts.forEach((dept) => {
      const deptName = normServerDept(String(dept.name || ''));
      if (!deptName) return;
      const headEmpId = String(dept.headEmployeeId || '');
      const headEmail = String(dept.headEmail || '').trim().toLowerCase();
      if ((empId && headEmpId === empId) || (emailLower && headEmail && headEmail === emailLower)) {
        if (!headedDeptNames.some((n) => n.toLowerCase() === deptName.toLowerCase())) {
          headedDeptNames.push(deptName);
        }
      }
    });
    if (
      headedDeptNames.length === 0 &&
      (fallbackRole === 'Departmental Head' || String(empData.roleTitle || '') === 'Departmental Head') &&
      empData.department
    ) {
      headedDeptNames.push(normServerDept(String(empData.department)));
    }
    const headedSet = new Set(headedDeptNames.map((n) => n.toLowerCase()));

    const assignedClassSet = new Set<string>(
      Array.isArray(empData.assignedClassIds)
        ? (empData.assignedClassIds as unknown[]).map((v) => String(v)).filter(Boolean)
        : []
    );
    const subjectSet = new Set<string>(
      Array.isArray(empData.subjectIds)
        ? (empData.subjectIds as unknown[]).map((v) => String(v)).filter(Boolean)
        : []
    );

    if (empId) {
      (clsRows || []).forEach((cls) => {
        const d = (cls.data && typeof cls.data === 'object' ? cls.data : {}) as Record<string, unknown>;
        const ctIds = Array.isArray(d.classTeacherIds) ? (d.classTeacherIds as unknown[]).map(String) : [];
        const deptName =
          normServerDept(String(d.department || '')) ||
          inferServerClassDept(String(d.name || ''), String(schRow?.school_type || ''));
        if (
          String(d.classTeacherId || '') === empId ||
          ctIds.includes(empId) ||
          headedSet.has(deptName.toLowerCase())
        ) {
          assignedClassSet.add(String(cls.id));
        }
      });

      (ttRows || []).forEach((slot) => {
        const d = (slot.data && typeof slot.data === 'object' ? slot.data : {}) as Record<string, unknown>;
        if (String(d.teacherId || '') === empId && d.classId) {
          assignedClassSet.add(String(d.classId));
          if (d.subjectId) subjectSet.add(String(d.subjectId));
        }
      });

      (subRows || []).forEach((sub) => {
        const d = (sub.data && typeof sub.data === 'object' ? sub.data : {}) as Record<string, unknown>;
        const tIds = Array.isArray(d.teacherIds) ? (d.teacherIds as unknown[]).map(String) : [];
        const rawMap =
          d.classTeacherMap && typeof d.classTeacherMap === 'object' && !Array.isArray(d.classTeacherMap)
            ? (d.classTeacherMap as Record<string, unknown>)
            : {};
        const mappedClassIds = Object.entries(rawMap)
          .filter(([, tid]) => String(tid || '') === empId)
          .map(([cid]) => cid);
        const isGeneralTeacher =
          String(d.teacherId || '') === empId ||
          tIds.includes(empId) ||
          subjectSet.has(String(sub.id));

        if (mappedClassIds.length > 0 || isGeneralTeacher) {
          subjectSet.add(String(sub.id));
          mappedClassIds.forEach((cid) => assignedClassSet.add(cid));
          if (isGeneralTeacher && Array.isArray(d.classIds)) {
            (d.classIds as unknown[]).forEach((cid) => {
              const cidStr = String(cid);
              const explicitOther = rawMap[cidStr] ? String(rawMap[cidStr]) : '';
              if (!explicitOther || explicitOther === empId) {
                assignedClassSet.add(cidStr);
              }
            });
          }
        }
      });
    }

    return {
      employeeId: empId,
      fullName: String(empData.fullName || fallbackDisplayName || userEmail.split('@')[0] || 'Staff Member').trim(),
      email: emailLower,
      role: String(empData.roleTitle || fallbackRole || 'Staff'),
      headedDeptNames,
      assignedClassIds: Array.from(assignedClassSet),
      subjectIds: Array.from(subjectSet),
    };
  }

  // =========================================================================
  // 1. TEACHER STUDENT RECORD EDIT REQUESTS (HOD / SCHOOL ADMIN APPROVAL)
  // =========================================================================
  const EDITABLE_STUDENT_FIELDS = new Set<string>([
    'firstName',
    'lastName',
    'gender',
    'dateOfBirth',
    'classArm',
    'boardingStatus',
    'guardianName',
    'guardianRelationship',
    'guardianPhone',
    'guardianEmail',
    'emergencyContactPhone',
    'address',
    'medicalNotes',
  ]);

  app.get('/api/schools/:schoolId/student-edit-requests', async (req, res) => {
    const ctx = await authenticateBearer(req, res);
    if (!ctx) return;
    const schoolId = String(req.params.schoolId || '').trim();
    if (!schoolId) return res.status(400).json({ error: 'schoolId is required.' });

    const memberAccess = await verifySchoolMemberAccess(ctx.adminClient, schoolId, ctx.user.id, ctx.isPlatformAdmin);
    if (!memberAccess.allowed || ['Parent', 'Student'].includes(memberAccess.role || '')) {
      return res.status(403).json({ error: 'Active school staff access is required.' });
    }

    try {
      const isAdminUser = await verifySchoolAdminAccess(ctx.adminClient, schoolId, ctx.user.id, ctx.isPlatformAdmin);
      const allItems = await readWorkflowItems<Record<string, unknown>>(
        ctx.adminClient,
        `student_edits:${schoolId}`
      );
      if (isAdminUser) {
        return res.json({ ok: true, requests: allItems });
      }
      const identity = await resolveCallerSchoolIdentity(
        ctx.adminClient,
        schoolId,
        ctx.user.id,
        String(ctx.user.email || ''),
        memberAccess.employeeId,
        String(ctx.user.user_metadata?.displayName || ''),
        memberAccess.role
      );
      const headedSet = new Set(identity.headedDeptNames.map((n) => n.toLowerCase()));
      const visible = allItems.filter((item) => {
        if (String(item.requestedByUid || '') === ctx.user.id) return true;
        if (identity.employeeId && String(item.requestedByEmployeeId || '') === identity.employeeId) return true;
        if (headedSet.size > 0 && headedSet.has(normServerDept(String(item.department || '')).toLowerCase())) {
          return true;
        }
        return false;
      });
      return res.json({ ok: true, requests: visible });
    } catch (err) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to load student edit requests.',
      });
    }
  });

  app.post('/api/schools/:schoolId/student-edit-requests', async (req, res) => {
    const ctx = await authenticateBearer(req, res);
    if (!ctx) return;
    const schoolId = String(req.params.schoolId || '').trim();
    const studentId = String(req.body?.studentId || '').trim();
    const rawChanges = (req.body?.proposedChanges && typeof req.body.proposedChanges === 'object'
      ? req.body.proposedChanges
      : {}) as Record<string, unknown>;
    const reason = String(req.body?.reason || '').trim().slice(0, 500);

    if (!schoolId || !studentId) {
      return res.status(400).json({ error: 'schoolId and studentId are required.' });
    }
    if (!reason) {
      return res.status(400).json({ error: 'Please explain why this student record should be updated.' });
    }

    const memberAccess = await verifySchoolMemberAccess(ctx.adminClient, schoolId, ctx.user.id, ctx.isPlatformAdmin);
    if (!memberAccess.allowed) {
      return res.status(403).json({ error: 'Active school membership is required.' });
    }
    const isAdminUser = await verifySchoolAdminAccess(ctx.adminClient, schoolId, ctx.user.id, ctx.isPlatformAdmin);
    const isTeacherUser = ['Teacher', 'Class Teacher', 'Departmental Head'].includes(memberAccess.role || '');
    if (!isAdminUser && !isTeacherUser) {
      return res.status(403).json({ error: 'Only assigned teachers, HODs, or administrators may submit student edit requests.' });
    }

    try {
      const [{ data: stuRow }, { data: schRow }] = await Promise.all([
        ctx.adminClient.from('students').select('id, data').eq('school_id', schoolId).eq('id', studentId).maybeSingle(),
        ctx.adminClient.from('schools').select('school_type').eq('id', schoolId).maybeSingle(),
      ]);
      if (!stuRow) return res.status(404).json({ error: 'Student not found in this school.' });

      const stuData = (stuRow.data && typeof stuRow.data === 'object' ? stuRow.data : {}) as Record<string, unknown>;
      const classId = String(stuData.classId || '');
      const { data: clsRow } = classId
        ? await ctx.adminClient.from('classes').select('id, data').eq('school_id', schoolId).eq('id', classId).maybeSingle()
        : { data: null };
      const clsData = (clsRow?.data && typeof clsRow.data === 'object' ? clsRow.data : {}) as Record<string, unknown>;
      const className = String(clsData.name || 'Class');
      const department =
        normServerDept(String(clsData.department || '')) ||
        inferServerClassDept(className, String(schRow?.school_type || '')) ||
        'General Studies';

      const identity = await resolveCallerSchoolIdentity(
        ctx.adminClient,
        schoolId,
        ctx.user.id,
        String(ctx.user.email || ''),
        memberAccess.employeeId,
        String(ctx.user.user_metadata?.displayName || ''),
        memberAccess.role
      );

      if (!isAdminUser && !identity.assignedClassIds.includes(classId)) {
        return res.status(403).json({
          error: 'You can only request record edits for students in your assigned classes.',
        });
      }

      const proposedChanges: Record<string, string> = {};
      const previousValues: Record<string, string> = {};
      for (const [key, rawVal] of Object.entries(rawChanges)) {
        if (!EDITABLE_STUDENT_FIELDS.has(key)) continue;
        const nextVal = String(rawVal ?? '').trim().slice(0, key === 'medicalNotes' || key === 'address' ? 400 : 160);
        const prevVal = String(stuData[key] ?? '').trim();
        if (nextVal !== prevVal) {
          if (key === 'gender' && nextVal !== 'Male' && nextVal !== 'Female') {
            return res.status(400).json({ error: 'Gender must be Male or Female.' });
          }
          if (key === 'boardingStatus' && nextVal !== 'Day' && nextVal !== 'Boarding') {
            return res.status(400).json({ error: 'Boarding status must be Day or Boarding.' });
          }
          if (key === 'dateOfBirth' && nextVal && !/^\d{4}-\d{2}-\d{2}$/.test(nextVal)) {
            return res.status(400).json({ error: 'Date of birth must be YYYY-MM-DD.' });
          }
          proposedChanges[key] = nextVal;
          previousValues[key] = prevVal;
        }
      }

      if (Object.keys(proposedChanges).length === 0) {
        return res.status(400).json({ error: 'No changes were detected compared to the current student record.' });
      }

      const nowIso = new Date().toISOString();
      const newRequest = {
        id: genId('ser'),
        schoolId,
        studentId,
        studentCode: String(stuData.studentIdCode || ''),
        studentName: `${String(stuData.firstName || '').trim()} ${String(stuData.lastName || '').trim()}`.trim() || 'Student',
        classId,
        className,
        department,
        proposedChanges,
        previousValues,
        reason,
        status: 'pending' as const,
        requestedByUid: ctx.user.id,
        requestedByEmployeeId: identity.employeeId || undefined,
        requestedByName: identity.fullName,
        requestedByEmail: identity.email,
        requestedAt: nowIso,
      };

      const existing = await readWorkflowItems<Record<string, unknown>>(ctx.adminClient, `student_edits:${schoolId}`);
      await writeWorkflowItems(ctx.adminClient, `student_edits:${schoolId}`, [newRequest, ...existing], ctx.user.email || '');

      await ctx.adminClient.from('audit_logs').insert({
        id: genId('aud'),
        school_id: schoolId,
        data: {
          userUid: ctx.user.id,
          userEmail: ctx.user.email || '',
          action: 'STUDENT_EDIT_REQUESTED',
          entity: 'students',
          recordId: studentId,
          summary: `${identity.fullName} requested student record edit for ${newRequest.studentName} (${Object.keys(proposedChanges).join(', ')}).`,
        },
      });

      return res.json({ ok: true, request: newRequest });
    } catch (err) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to submit student edit request.',
      });
    }
  });

  app.post('/api/schools/:schoolId/student-edit-requests/:requestId/review', async (req, res) => {
    const ctx = await authenticateBearer(req, res);
    if (!ctx) return;
    const schoolId = String(req.params.schoolId || '').trim();
    const requestId = String(req.params.requestId || '').trim();
    const decision = req.body?.decision === 'approve' ? 'approve' : req.body?.decision === 'reject' ? 'reject' : '';
    const reviewNote = String(req.body?.reviewNote || '').trim().slice(0, 400);

    if (!schoolId || !requestId || !decision) {
      return res.status(400).json({ error: 'schoolId, requestId, and decision (approve/reject) are required.' });
    }

    try {
      const items = await readWorkflowItems<Record<string, unknown>>(ctx.adminClient, `student_edits:${schoolId}`);
      const targetIdx = items.findIndex((x) => String(x.id || '') === requestId);
      if (targetIdx === -1) return res.status(404).json({ error: 'Student edit request not found.' });

      const target = items[targetIdx];
      if (String(target.status || '') !== 'pending') {
        return res.status(409).json({ error: 'This student edit request has already been reviewed.' });
      }

      const perm = await verifyDepartmentHeadOrAdmin({
        adminClient: ctx.adminClient,
        schoolId,
        uid: ctx.user.id,
        userEmail: String(ctx.user.email || ''),
        isPlatformAdmin: ctx.isPlatformAdmin,
        targetDepartment: normServerDept(String(target.department || 'General Studies')),
      });
      if (!perm.allowed) {
        return res.status(403).json({
          error: `Only the Head of Department for ${String(target.department || 'this department')} or a School Administrator can approve or reject this student record change.`,
        });
      }

      const nowIso = new Date().toISOString();
      let updatedStudent: Record<string, unknown> | undefined;
      if (decision === 'approve') {
        const studentId = String(target.studentId || '');
        const { data: stuRow } = await ctx.adminClient
          .from('students')
          .select('id, data')
          .eq('school_id', schoolId)
          .eq('id', studentId)
          .maybeSingle();
        if (!stuRow) return res.status(404).json({ error: 'Student record no longer exists.' });

        const prevStuData = (stuRow.data && typeof stuRow.data === 'object' ? stuRow.data : {}) as Record<string, unknown>;
        const changes = (target.proposedChanges && typeof target.proposedChanges === 'object'
          ? target.proposedChanges
          : {}) as Record<string, unknown>;
        const safeUpdates: Record<string, string> = {};
        for (const [k, v] of Object.entries(changes)) {
          if (EDITABLE_STUDENT_FIELDS.has(k)) {
            safeUpdates[k] = String(v ?? '').trim();
          }
        }
        const nextStuData: Record<string, unknown> = { ...prevStuData, ...safeUpdates, id: studentId, schoolId };
        const fullName = `${String(nextStuData.firstName || '').trim()} ${String(nextStuData.lastName || '').trim()}`.trim();
        const { error: stuUpdErr } = await ctx.adminClient
          .from('students')
          .update({
            data: nextStuData,
            ...(fullName ? { full_name: fullName } : {}),
            updated_at: nowIso,
          })
          .eq('school_id', schoolId)
          .eq('id', studentId);
        if (stuUpdErr) throw stuUpdErr;
        updatedStudent = nextStuData;
      }

      const reviewedRole = perm.isAdmin ? 'School Administrator' : 'Departmental Head';
      const reviewedName = perm.displayName || String(ctx.user.user_metadata?.displayName || ctx.user.email || reviewedRole);
      const updatedReq = {
        ...target,
        status: decision === 'approve' ? 'approved' : 'rejected',
        reviewedByUid: ctx.user.id,
        reviewedByName: reviewedName,
        reviewedByRole: reviewedRole,
        reviewNote: reviewNote || undefined,
        reviewedAt: nowIso,
      };
      const nextItems = [...items];
      nextItems[targetIdx] = updatedReq;
      await writeWorkflowItems(ctx.adminClient, `student_edits:${schoolId}`, nextItems, ctx.user.email || '');

      await ctx.adminClient.from('audit_logs').insert({
        id: genId('aud'),
        school_id: schoolId,
        data: {
          userUid: ctx.user.id,
          userEmail: ctx.user.email || '',
          action: decision === 'approve' ? 'STUDENT_EDIT_APPROVED' : 'STUDENT_EDIT_REJECTED',
          entity: 'students',
          recordId: String(target.studentId || ''),
          summary: `${reviewedName} (${reviewedRole}) ${decision === 'approve' ? 'approved & applied' : 'rejected'} student edit request for ${String(target.studentName || 'Student')}.`,
        },
      });

      return res.json({ ok: true, request: updatedReq, updatedStudent });
    } catch (err) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to review student edit request.',
      });
    }
  });

  // =========================================================================
  // 2. WEEKLY LESSON PLANS (TEACHERS SUBMIT -> HEADMASTER / ADMIN REVIEWS)
  // =========================================================================
  app.get('/api/schools/:schoolId/lesson-plans', async (req, res) => {
    const ctx = await authenticateBearer(req, res);
    if (!ctx) return;
    const schoolId = String(req.params.schoolId || '').trim();
    if (!schoolId) return res.status(400).json({ error: 'schoolId is required.' });

    const memberAccess = await verifySchoolMemberAccess(ctx.adminClient, schoolId, ctx.user.id, ctx.isPlatformAdmin);
    if (!memberAccess.allowed || ['Parent', 'Student'].includes(memberAccess.role || '')) {
      return res.status(403).json({ error: 'Active school staff access is required.' });
    }

    try {
      const isAdminUser = await verifySchoolAdminAccess(ctx.adminClient, schoolId, ctx.user.id, ctx.isPlatformAdmin);
      const allPlans = await readWorkflowItems<Record<string, unknown>>(
        ctx.adminClient,
        `lesson_plans:${schoolId}`
      );
      if (isAdminUser) {
        return res.json({ ok: true, plans: allPlans });
      }
      const identity = await resolveCallerSchoolIdentity(
        ctx.adminClient,
        schoolId,
        ctx.user.id,
        String(ctx.user.email || ''),
        memberAccess.employeeId,
        String(ctx.user.user_metadata?.displayName || ''),
        memberAccess.role
      );
      const headedSet = new Set(identity.headedDeptNames.map((n) => n.toLowerCase()));
      const visible = allPlans.filter((p) => {
        if (String(p.teacherUid || '') === ctx.user.id) return true;
        if (identity.employeeId && String(p.teacherEmployeeId || '') === identity.employeeId) return true;
        if (headedSet.size > 0 && headedSet.has(normServerDept(String(p.department || '')).toLowerCase())) {
          return true;
        }
        return false;
      });
      return res.json({ ok: true, plans: visible });
    } catch (err) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to load weekly lesson plans.',
      });
    }
  });

  app.post('/api/schools/:schoolId/lesson-plans', async (req, res) => {
    const ctx = await authenticateBearer(req, res);
    if (!ctx) return;
    const schoolId = String(req.params.schoolId || '').trim();
    const classId = String(req.body?.classId || '').trim();
    const subjectId = String(req.body?.subjectId || '').trim();
    const weekLabel = String(req.body?.weekLabel || '').trim().slice(0, 60);
    const weekStartDate = String(req.body?.weekStartDate || '').trim().slice(0, 10);
    const weekEndDate = String(req.body?.weekEndDate || weekStartDate).trim().slice(0, 10);
    const topic = String(req.body?.topic || '').trim().slice(0, 200);
    const objectives = String(req.body?.objectives || '').trim().slice(0, 2000);
    const activities = String(req.body?.activities || '').trim().slice(0, 2500);
    const resources = String(req.body?.resources || '').trim().slice(0, 600);
    const attachmentUrl = sanitizeHttpUrlServer(req.body?.attachmentUrl);
    const attachmentName = String(req.body?.attachmentName || '').trim().slice(0, 180);
    const existingPlanId = String(req.body?.planId || '').trim();

    if (!schoolId || !classId || !weekLabel || !weekStartDate || !topic || !objectives) {
      return res.status(400).json({
        error: 'Class, week label, week start date, topic, and learning objectives are required.',
      });
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(weekStartDate)) {
      return res.status(400).json({ error: 'Week start date must be in YYYY-MM-DD format.' });
    }

    const memberAccess = await verifySchoolMemberAccess(ctx.adminClient, schoolId, ctx.user.id, ctx.isPlatformAdmin);
    if (!memberAccess.allowed) {
      return res.status(403).json({ error: 'Active school membership is required.' });
    }
    const isAdminUser = await verifySchoolAdminAccess(ctx.adminClient, schoolId, ctx.user.id, ctx.isPlatformAdmin);
    const isTeacherUser = ['Teacher', 'Class Teacher', 'Departmental Head'].includes(memberAccess.role || '');
    if (!isAdminUser && !isTeacherUser) {
      return res.status(403).json({ error: 'Only teaching staff may submit weekly lesson plans.' });
    }

    try {
      const [{ data: clsRow }, { data: subRow }, { data: schRow }] = await Promise.all([
        ctx.adminClient.from('classes').select('id, data').eq('school_id', schoolId).eq('id', classId).maybeSingle(),
        subjectId
          ? ctx.adminClient.from('subjects').select('id, data').eq('school_id', schoolId).eq('id', subjectId).maybeSingle()
          : Promise.resolve({ data: null }),
        ctx.adminClient.from('schools').select('school_type').eq('id', schoolId).maybeSingle(),
      ]);
      if (!clsRow) return res.status(404).json({ error: 'Selected class was not found.' });

      const clsData = (clsRow.data && typeof clsRow.data === 'object' ? clsRow.data : {}) as Record<string, unknown>;
      const subData = (subRow?.data && typeof subRow.data === 'object' ? subRow.data : {}) as Record<string, unknown>;
      const className = String(clsData.name || 'Class');
      const subjectName = String(req.body?.subjectName || subData.name || 'General').trim().slice(0, 120);
      const department =
        normServerDept(String(clsData.department || '')) ||
        inferServerClassDept(className, String(schRow?.school_type || '')) ||
        'General Studies';

      const identity = await resolveCallerSchoolIdentity(
        ctx.adminClient,
        schoolId,
        ctx.user.id,
        String(ctx.user.email || ''),
        memberAccess.employeeId,
        String(ctx.user.user_metadata?.displayName || ''),
        memberAccess.role
      );

      if (!isAdminUser && !identity.assignedClassIds.includes(classId)) {
        return res.status(403).json({
          error: 'You can only submit weekly lesson plans for your assigned classes.',
        });
      }

      const existingPlans = await readWorkflowItems<Record<string, unknown>>(
        ctx.adminClient,
        `lesson_plans:${schoolId}`
      );
      const nowIso = new Date().toISOString();

      if (existingPlanId) {
        const idx = existingPlans.findIndex((p) => String(p.id || '') === existingPlanId);
        if (idx === -1) return res.status(404).json({ error: 'Lesson plan not found.' });
        const prev = existingPlans[idx];
        if (!isAdminUser && String(prev.teacherUid || '') !== ctx.user.id) {
          return res.status(403).json({ error: 'You can only update your own lesson plan.' });
        }
        const updatedPlan = {
          ...prev,
          classId,
          className,
          department,
          subjectId: subjectId || undefined,
          subjectName,
          weekLabel,
          weekStartDate,
          weekEndDate,
          topic,
          objectives,
          activities,
          resources: resources || undefined,
          ...(attachmentUrl ? { attachmentUrl, attachmentName: attachmentName || 'Lesson Plan File' } : {}),
          status: 'submitted' as const,
          updatedAt: nowIso,
        };
        const nextPlans = [...existingPlans];
        nextPlans[idx] = updatedPlan;
        await writeWorkflowItems(ctx.adminClient, `lesson_plans:${schoolId}`, nextPlans, ctx.user.email || '');
        return res.json({ ok: true, plan: updatedPlan });
      }

      const newPlan = {
        id: genId('lpn'),
        schoolId,
        teacherEmployeeId: identity.employeeId || undefined,
        teacherUid: ctx.user.id,
        teacherName: identity.fullName,
        teacherEmail: identity.email,
        department,
        classId,
        className,
        subjectId: subjectId || undefined,
        subjectName,
        weekLabel,
        weekStartDate,
        weekEndDate,
        topic,
        objectives,
        activities,
        resources: resources || undefined,
        attachmentUrl,
        attachmentName: attachmentUrl ? attachmentName || 'Lesson Plan File' : undefined,
        status: 'submitted' as const,
        submittedAt: nowIso,
      };

      await writeWorkflowItems(ctx.adminClient, `lesson_plans:${schoolId}`, [newPlan, ...existingPlans], ctx.user.email || '');

      await ctx.adminClient.from('audit_logs').insert({
        id: genId('aud'),
        school_id: schoolId,
        data: {
          userUid: ctx.user.id,
          userEmail: ctx.user.email || '',
          action: 'LESSON_PLAN_SUBMITTED',
          entity: 'lesson_plans',
          recordId: newPlan.id,
          summary: `${identity.fullName} submitted ${weekLabel} lesson plan for ${className} (${subjectName}): ${topic}`,
        },
      });

      return res.json({ ok: true, plan: newPlan });
    } catch (err) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to submit weekly lesson plan.',
      });
    }
  });

  app.post('/api/schools/:schoolId/lesson-plans/:planId/review', async (req, res) => {
    const ctx = await authenticateBearer(req, res);
    if (!ctx) return;
    const schoolId = String(req.params.schoolId || '').trim();
    const planId = String(req.params.planId || '').trim();
    const status =
      req.body?.status === 'approved'
        ? 'approved'
        : req.body?.status === 'needs_revision'
          ? 'needs_revision'
          : '';
    const headmasterComment = String(req.body?.headmasterComment || '').trim().slice(0, 800);

    if (!schoolId || !planId || !status) {
      return res.status(400).json({ error: 'schoolId, planId, and status (approved or needs_revision) are required.' });
    }

    try {
      const plans = await readWorkflowItems<Record<string, unknown>>(ctx.adminClient, `lesson_plans:${schoolId}`);
      const idx = plans.findIndex((p) => String(p.id || '') === planId);
      if (idx === -1) return res.status(404).json({ error: 'Lesson plan not found.' });
      const target = plans[idx];

      const perm = await verifyDepartmentHeadOrAdmin({
        adminClient: ctx.adminClient,
        schoolId,
        uid: ctx.user.id,
        userEmail: String(ctx.user.email || ''),
        isPlatformAdmin: ctx.isPlatformAdmin,
        targetDepartment: normServerDept(String(target.department || 'General Studies')),
      });
      if (!perm.allowed) {
        return res.status(403).json({
          error: 'Only the Headmaster / School Administrator (or assigned Departmental Head) can review lesson plans.',
        });
      }

      const nowIso = new Date().toISOString();
      const reviewedRole = perm.isAdmin ? 'Headmaster / Administrator' : 'Departmental Head';
      const reviewedName = perm.displayName || String(ctx.user.user_metadata?.displayName || ctx.user.email || reviewedRole);
      const updatedPlan = {
        ...target,
        status,
        headmasterComment: headmasterComment || undefined,
        reviewedByName: reviewedName,
        reviewedByRole: reviewedRole,
        reviewedAt: nowIso,
      };
      const nextPlans = [...plans];
      nextPlans[idx] = updatedPlan;
      await writeWorkflowItems(ctx.adminClient, `lesson_plans:${schoolId}`, nextPlans, ctx.user.email || '');

      await ctx.adminClient.from('audit_logs').insert({
        id: genId('aud'),
        school_id: schoolId,
        data: {
          userUid: ctx.user.id,
          userEmail: ctx.user.email || '',
          action: 'LESSON_PLAN_REVIEWED',
          entity: 'lesson_plans',
          recordId: planId,
          summary: `${reviewedName} marked ${String(target.teacherName || 'Teacher')}'s ${String(target.weekLabel || '')} lesson plan as ${status}.`,
        },
      });

      return res.json({ ok: true, plan: updatedPlan });
    } catch (err) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to review lesson plan.',
      });
    }
  });

  app.delete('/api/schools/:schoolId/lesson-plans/:planId', async (req, res) => {
    const ctx = await authenticateBearer(req, res);
    if (!ctx) return;
    const schoolId = String(req.params.schoolId || '').trim();
    const planId = String(req.params.planId || '').trim();
    if (!schoolId || !planId) {
      return res.status(400).json({ error: 'schoolId and planId are required.' });
    }

    try {
      const plans = await readWorkflowItems<Record<string, unknown>>(ctx.adminClient, `lesson_plans:${schoolId}`);
      const target = plans.find((p) => String(p.id || '') === planId);
      if (!target) return res.status(404).json({ error: 'Lesson plan not found.' });

      const isAdminUser = await verifySchoolAdminAccess(ctx.adminClient, schoolId, ctx.user.id, ctx.isPlatformAdmin);
      const isOwner = String(target.teacherUid || '') === ctx.user.id;
      if (!isAdminUser && !isOwner) {
        return res.status(403).json({ error: 'You can only remove your own lesson plans.' });
      }
      if (!isAdminUser && String(target.status || '') === 'approved') {
        return res.status(409).json({ error: 'Approved lesson plans cannot be deleted by teachers.' });
      }

      const nextPlans = plans.filter((p) => String(p.id || '') !== planId);
      await writeWorkflowItems(ctx.adminClient, `lesson_plans:${schoolId}`, nextPlans, ctx.user.email || '');
      return res.json({ ok: true, deletedId: planId });
    } catch (err) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to delete lesson plan.',
      });
    }
  });

  // =========================================================================
  // 3. HEADMASTER / ADMIN STAFF QUERIES & STAFF RESPONSES
  // =========================================================================
  const ALLOWED_QUERY_CATEGORIES = new Set([
    'Punctuality & Attendance',
    'Lesson Plan',
    'Conduct',
    'Academic Performance',
    'Administrative',
    'General',
  ]);

  app.get('/api/schools/:schoolId/staff-queries', async (req, res) => {
    const ctx = await authenticateBearer(req, res);
    if (!ctx) return;
    const schoolId = String(req.params.schoolId || '').trim();
    if (!schoolId) return res.status(400).json({ error: 'schoolId is required.' });

    const memberAccess = await verifySchoolMemberAccess(ctx.adminClient, schoolId, ctx.user.id, ctx.isPlatformAdmin);
    if (!memberAccess.allowed || ['Parent', 'Student'].includes(memberAccess.role || '')) {
      return res.status(403).json({ error: 'Active school staff access is required.' });
    }

    try {
      const isAdminUser = await verifySchoolAdminAccess(ctx.adminClient, schoolId, ctx.user.id, ctx.isPlatformAdmin);
      const allQueries = await readWorkflowItems<Record<string, unknown>>(
        ctx.adminClient,
        `staff_queries:${schoolId}`
      );
      if (isAdminUser) {
        return res.json({ ok: true, queries: allQueries });
      }

      const callerEmail = String(ctx.user.email || '').trim().toLowerCase();
      const { data: empRows } = await ctx.adminClient
        .from('employees')
        .select('id, email, data')
        .eq('school_id', schoolId);
      const matchedEmpIds = new Set<string>();
      if (memberAccess.employeeId) matchedEmpIds.add(memberAccess.employeeId);
      (empRows || []).forEach((r) => {
        const d = (r.data && typeof r.data === 'object' ? r.data : {}) as Record<string, unknown>;
        if (callerEmail && String(r.email || d.email || '').trim().toLowerCase() === callerEmail) {
          matchedEmpIds.add(String(r.id));
        }
      });

      const mine = allQueries.filter((q) => {
        if (matchedEmpIds.has(String(q.targetEmployeeId || ''))) return true;
        if (callerEmail && String(q.targetEmployeeEmail || '').trim().toLowerCase() === callerEmail) return true;
        return false;
      });
      return res.json({ ok: true, queries: mine });
    } catch (err) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to load staff queries.',
      });
    }
  });

  app.post('/api/schools/:schoolId/staff-queries', async (req, res) => {
    const ctx = await authenticateBearer(req, res);
    if (!ctx) return;
    const schoolId = String(req.params.schoolId || '').trim();
    const targetEmployeeId = String(req.body?.targetEmployeeId || '').trim();
    const subject = String(req.body?.subject || '').trim().slice(0, 180);
    const rawCat = String(req.body?.category || 'General').trim();
    const category = ALLOWED_QUERY_CATEGORIES.has(rawCat) ? rawCat : 'General';
    const severity =
      req.body?.severity === 'urgent'
        ? 'urgent'
        : req.body?.severity === 'warning'
          ? 'warning'
          : 'normal';
    const message = String(req.body?.message || '').trim().slice(0, 2500);
    const dueDate = String(req.body?.dueDate || '').trim().slice(0, 10);

    if (!schoolId || !targetEmployeeId || !subject || !message) {
      return res.status(400).json({ error: 'Staff recipient, subject, and query message are required.' });
    }
    if (dueDate && !/^\d{4}-\d{2}-\d{2}$/.test(dueDate)) {
      return res.status(400).json({ error: 'Response due date must be YYYY-MM-DD.' });
    }

    const isAdminUser = await verifySchoolAdminAccess(ctx.adminClient, schoolId, ctx.user.id, ctx.isPlatformAdmin);
    if (!isAdminUser) {
      return res.status(403).json({
        error: 'Only the Headmaster or School Administrator can issue a formal query to staff.',
      });
    }

    try {
      const [{ data: empRow }, { data: schRow }] = await Promise.all([
        ctx.adminClient.from('employees').select('id, email, data').eq('school_id', schoolId).eq('id', targetEmployeeId).maybeSingle(),
        ctx.adminClient.from('schools').select('data').eq('id', schoolId).maybeSingle(),
      ]);
      if (!empRow) return res.status(404).json({ error: 'Selected staff member was not found in this school.' });

      const empData = (empRow.data && typeof empRow.data === 'object' ? empRow.data : {}) as Record<string, unknown>;
      const schData = (schRow?.data && typeof schRow.data === 'object' ? schRow.data : {}) as Record<string, unknown>;
      const nowIso = new Date().toISOString();
      const issuedByName = String(
        ctx.user.user_metadata?.displayName || schData.headteacherName || schData.proprietorName || ctx.user.email || 'Headmaster'
      ).trim();

      const newQuery = {
        id: genId('qry'),
        schoolId,
        targetEmployeeId: String(empRow.id),
        targetEmployeeName: String(empData.fullName || 'Staff Member'),
        targetEmployeeRole: String(empData.roleTitle || empData.category || 'Staff'),
        targetEmployeeEmail: String(empRow.email || empData.email || '').trim().toLowerCase() || undefined,
        subject,
        category,
        severity,
        message,
        dueDate: dueDate || undefined,
        status: 'open' as const,
        issuedByUid: ctx.user.id,
        issuedByName,
        issuedByRole: 'Headmaster / Administrator',
        issuedAt: nowIso,
      };

      const existing = await readWorkflowItems<Record<string, unknown>>(ctx.adminClient, `staff_queries:${schoolId}`);
      await writeWorkflowItems(ctx.adminClient, `staff_queries:${schoolId}`, [newQuery, ...existing], ctx.user.email || '');

      await ctx.adminClient.from('audit_logs').insert({
        id: genId('aud'),
        school_id: schoolId,
        data: {
          userUid: ctx.user.id,
          userEmail: ctx.user.email || '',
          action: 'STAFF_QUERY_ISSUED',
          entity: 'employees',
          recordId: targetEmployeeId,
          summary: `${issuedByName} issued a formal query to ${newQuery.targetEmployeeName}: "${subject}"`,
        },
      });

      return res.json({ ok: true, query: newQuery });
    } catch (err) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to send staff query.',
      });
    }
  });

  app.post('/api/schools/:schoolId/staff-queries/:queryId/respond', async (req, res) => {
    const ctx = await authenticateBearer(req, res);
    if (!ctx) return;
    const schoolId = String(req.params.schoolId || '').trim();
    const queryId = String(req.params.queryId || '').trim();
    const staffResponse = String(req.body?.staffResponse || '').trim().slice(0, 3000);

    if (!schoolId || !queryId || !staffResponse) {
      return res.status(400).json({ error: 'Your written response is required.' });
    }

    const memberAccess = await verifySchoolMemberAccess(ctx.adminClient, schoolId, ctx.user.id, ctx.isPlatformAdmin);
    if (!memberAccess.allowed) {
      return res.status(403).json({ error: 'Active school membership is required.' });
    }

    try {
      const queries = await readWorkflowItems<Record<string, unknown>>(ctx.adminClient, `staff_queries:${schoolId}`);
      const idx = queries.findIndex((q) => String(q.id || '') === queryId);
      if (idx === -1) return res.status(404).json({ error: 'Query not found.' });
      const target = queries[idx];

      if (String(target.status || '') === 'closed') {
        return res.status(409).json({ error: 'This query has already been closed and can no longer be edited.' });
      }

      const callerEmail = String(ctx.user.email || '').trim().toLowerCase();
      const { data: empRows } = await ctx.adminClient
        .from('employees')
        .select('id, email, data')
        .eq('school_id', schoolId);
      const matchedEmpIds = new Set<string>();
      if (memberAccess.employeeId) matchedEmpIds.add(memberAccess.employeeId);
      let responderName = String(ctx.user.user_metadata?.displayName || callerEmail || 'Staff Member');
      (empRows || []).forEach((r) => {
        const d = (r.data && typeof r.data === 'object' ? r.data : {}) as Record<string, unknown>;
        const empEmail = String(r.email || d.email || '').trim().toLowerCase();
        if (
          (memberAccess.employeeId && String(r.id) === memberAccess.employeeId) ||
          (callerEmail && empEmail === callerEmail)
        ) {
          matchedEmpIds.add(String(r.id));
          if (d.fullName) responderName = String(d.fullName);
        }
      });

      const isTargetStaff =
        matchedEmpIds.has(String(target.targetEmployeeId || '')) ||
        (callerEmail && String(target.targetEmployeeEmail || '').trim().toLowerCase() === callerEmail);
      if (!isTargetStaff) {
        return res.status(403).json({ error: 'Only the staff member who received this query may submit a response.' });
      }

      const nowIso = new Date().toISOString();
      const updatedQuery = {
        ...target,
        staffResponse,
        respondedAt: nowIso,
        respondedByName: responderName,
        status: 'responded' as const,
      };
      const nextQueries = [...queries];
      nextQueries[idx] = updatedQuery;
      await writeWorkflowItems(ctx.adminClient, `staff_queries:${schoolId}`, nextQueries, ctx.user.email || '');

      await ctx.adminClient.from('audit_logs').insert({
        id: genId('aud'),
        school_id: schoolId,
        data: {
          userUid: ctx.user.id,
          userEmail: ctx.user.email || '',
          action: 'STAFF_QUERY_RESPONDED',
          entity: 'employees',
          recordId: String(target.targetEmployeeId || ''),
          summary: `${responderName} responded to Headmaster query: "${String(target.subject || '')}"`,
        },
      });

      return res.json({ ok: true, query: updatedQuery });
    } catch (err) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to submit response to query.',
      });
    }
  });

  app.post('/api/schools/:schoolId/staff-queries/:queryId/close', async (req, res) => {
    const ctx = await authenticateBearer(req, res);
    if (!ctx) return;
    const schoolId = String(req.params.schoolId || '').trim();
    const queryId = String(req.params.queryId || '').trim();
    const resolutionNote = String(req.body?.resolutionNote || '').trim().slice(0, 800);

    const isAdminUser = await verifySchoolAdminAccess(ctx.adminClient, schoolId, ctx.user.id, ctx.isPlatformAdmin);
    if (!isAdminUser) {
      return res.status(403).json({ error: 'Only the Headmaster or School Administrator can close a staff query.' });
    }

    try {
      const queries = await readWorkflowItems<Record<string, unknown>>(ctx.adminClient, `staff_queries:${schoolId}`);
      const idx = queries.findIndex((q) => String(q.id || '') === queryId);
      if (idx === -1) return res.status(404).json({ error: 'Query not found.' });
      const target = queries[idx];
      const nowIso = new Date().toISOString();
      const closedByName = String(ctx.user.user_metadata?.displayName || ctx.user.email || 'Headmaster').trim();

      const updatedQuery = {
        ...target,
        status: 'closed' as const,
        resolutionNote: resolutionNote || undefined,
        closedAt: nowIso,
        closedByName,
      };
      const nextQueries = [...queries];
      nextQueries[idx] = updatedQuery;
      await writeWorkflowItems(ctx.adminClient, `staff_queries:${schoolId}`, nextQueries, ctx.user.email || '');

      await ctx.adminClient.from('audit_logs').insert({
        id: genId('aud'),
        school_id: schoolId,
        data: {
          userUid: ctx.user.id,
          userEmail: ctx.user.email || '',
          action: 'STAFF_QUERY_CLOSED',
          entity: 'employees',
          recordId: String(target.targetEmployeeId || ''),
          summary: `${closedByName} closed staff query "${String(target.subject || '')}" for ${String(target.targetEmployeeName || 'Staff')}.`,
        },
      });

      return res.json({ ok: true, query: updatedQuery });
    } catch (err) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to close staff query.',
      });
    }
  });

  // Helper: ensure an employee has an unguessable CSPRNG payslip link token (supports rotation to revoke old links)
  async function ensureEmployeePayslipToken(
    adminClient: SupabaseClient,
    schoolId: string,
    employeeId: string,
    rotate = false
  ): Promise<{ token: string; employee: Record<string, unknown> }> {
    const { data: empRow, error: empErr } = await adminClient
      .from('employees')
      .select('id, school_id, email, data')
      .eq('school_id', schoolId)
      .eq('id', employeeId)
      .maybeSingle();
    if (empErr) throw empErr;
    if (!empRow) throw new Error('Employee not found.');

    const empData = (empRow.data && typeof empRow.data === 'object' ? empRow.data : {}) as Record<string, unknown>;
    const existingToken = typeof empData.payslipToken === 'string' ? empData.payslipToken.trim() : '';
    const isValidExisting = /^psl_[a-f0-9]{24,64}$/.test(existingToken);
    if (isValidExisting && !rotate) {
      return { token: existingToken, employee: { ...empData, id: String(empRow.id), email: String(empRow.email || empData.email || '') } };
    }

    const nextToken = `psl_${crypto.randomBytes(18).toString('hex')}`;
    const updatedData = {
      ...empData,
      payslipToken: nextToken,
      payslipTokenCreatedAt: new Date().toISOString(),
    };
    const { error: updErr } = await adminClient
      .from('employees')
      .update({ data: updatedData })
      .eq('school_id', schoolId)
      .eq('id', employeeId);
    if (updErr) throw updErr;

    return {
      token: nextToken,
      employee: { ...updatedData, id: String(empRow.id), email: String(empRow.email || empData.email || '') },
    };
  }

  async function verifyPayrollStaffSenderAccess(
    adminClient: SupabaseClient,
    schoolId: string,
    uid: string,
    isPlatformAdmin: boolean
  ): Promise<boolean> {
    if (isPlatformAdmin) return true;
    const isAdmin = await verifySchoolAdminAccess(adminClient, schoolId, uid, isPlatformAdmin);
    if (isAdmin) return true;
    const member = await verifySchoolMemberAccess(adminClient, schoolId, uid, isPlatformAdmin);
    if (!member.allowed || !member.role) return false;
    return (
      member.role === 'Human Resource Manager' ||
      SERVER_FINANCE_OFFICER_ROLES.has(member.role)
    );
  }

  // Generate / copy / rotate / SMS a personal payslip link for any employee (especially non-teaching staff)
  app.post('/api/schools/:schoolId/employees/:employeeId/payslip-link', async (req, res) => {
    const ctx = await authenticateBearer(req, res);
    if (!ctx) return;

    const schoolId = String(req.params.schoolId || '').trim();
    const employeeId = String(req.params.employeeId || '').trim();
    if (!schoolId || !employeeId) {
      return res.status(400).json({ error: 'schoolId and employeeId are required.' });
    }

    const allowed = await verifyPayrollStaffSenderAccess(
      ctx.adminClient,
      schoolId,
      ctx.user.id,
      ctx.isPlatformAdmin
    );
    if (!allowed) {
      return res.status(403).json({
        error: 'Only School Administrators, HR Managers, or Finance Officers may send payslip links.',
      });
    }

    try {
      const rotate = Boolean(req.body?.rotate);
      const sendSms = Boolean(req.body?.sendSms);
      const monthLabel = String(req.body?.month || '').trim();

      const { data: schoolRow } = await ctx.adminClient
        .from('schools')
        .select('id, name, school_code, data')
        .eq('id', schoolId)
        .maybeSingle();
      if (!schoolRow) return res.status(404).json({ error: 'School not found.' });

      const { token, employee } = await ensureEmployeePayslipToken(
        ctx.adminClient,
        schoolId,
        employeeId,
        rotate
      );

      const origin = getSafeOrigin(req);
      const payslipUrl = `${origin}/payslip/${encodeURIComponent(token)}`;
      const schoolExtra = (schoolRow.data && typeof schoolRow.data === 'object' ? schoolRow.data : {}) as Record<string, unknown>;
      const senderId = String(schoolExtra.smsSenderId || schoolRow.school_code || 'EDUGAP');
      const schoolName = String(schoolRow.name || 'Your School');
      const empName = String(employee.fullName || 'Staff Member');
      const phone = String(employee.phone || '').trim();

      let sms: { status: string; detail?: string } | undefined;
      if (sendSms) {
        if (!phone) {
          sms = { status: 'failed', detail: 'No phone number saved for this staff member.' };
        } else {
          const monthText = monthLabel ? ` for ${monthLabel}` : '';
          const msgText = `EDUGAP (${schoolName}): Hello ${empName}, your payslip${monthText} is ready. Open this link to view and download your PDF payslip (no login needed): ${payslipUrl}`;
          const segs = Math.max(1, Math.ceil(msgText.length / 160));
          const curCred = Math.max(0, Number(schoolExtra.smsCredits ?? 0));
          const curLim = Math.max(0, Number(schoolExtra.smsLimit ?? 100));
          const linkOff = schoolExtra.smsEnabled === false || schoolExtra.smsArkeselActive === false;
          if (linkOff || Math.min(curCred, curLim) < segs) {
            sms = {
              status: 'failed',
              detail: 'SMS limit finished and Arkesel link is deactivated. Buy SMS credit to send payslip SMS.',
            };
          } else {
            sms = await sendServerSms({
              adminClient: ctx.adminClient,
              senderId,
              recipient: phone,
              message: msgText,
            });
            if (sms.status === 'delivered') {
              const nextCred = Math.max(0, curCred - segs);
              const nextLim = Math.max(0, curLim - segs);
              const depleted = nextCred <= 0 || nextLim <= 0;
              const nowIso = new Date().toISOString();
              await ctx.adminClient
                .from('schools')
                .update({
                  data: {
                    ...schoolExtra,
                    smsCredits: nextCred,
                    smsLimit: nextLim,
                    smsTotalUsed: Math.max(0, Number(schoolExtra.smsTotalUsed ?? 0)) + segs,
                    smsEnabled: !depleted,
                    smsArkeselActive: !depleted,
                    ...(depleted
                      ? {
                          smsDeactivatedAt: nowIso,
                          smsDeactivatedReason: 'SMS limit exhausted. Buy SMS credits to reactivate Arkesel.',
                        }
                      : {}),
                    updatedAt: nowIso,
                  },
                  updated_at: nowIso,
                })
                .eq('id', schoolId)
                .then(() => null, () => null);
            }
          }
        }
      }

      return res.json({
        ok: true,
        payslipUrl,
        rotated: rotate,
        sms,
      });
    } catch (err) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to generate payslip link.',
      });
    }
  });

  // Batch-send payslip SMS links for a finalized payroll run (defaults to Non-Teaching staff)
  app.post('/api/schools/:schoolId/payroll-runs/:runId/send-payslip-sms', async (req, res) => {
    const ctx = await authenticateBearer(req, res);
    if (!ctx) return;

    const schoolId = String(req.params.schoolId || '').trim();
    const runId = String(req.params.runId || '').trim();
    if (!schoolId || !runId) {
      return res.status(400).json({ error: 'schoolId and runId are required.' });
    }

    const allowed = await verifyPayrollStaffSenderAccess(
      ctx.adminClient,
      schoolId,
      ctx.user.id,
      ctx.isPlatformAdmin
    );
    if (!allowed) {
      return res.status(403).json({
        error: 'Only School Administrators, HR Managers, or Finance Officers may send payslip SMS links.',
      });
    }

    try {
      const includeAll = Boolean(req.body?.includeAll);
      const [{ data: schoolRow }, { data: runRow }, { data: empRows }] = await Promise.all([
        ctx.adminClient.from('schools').select('id, name, school_code, data').eq('id', schoolId).maybeSingle(),
        ctx.adminClient.from('payroll_runs').select('id, school_id, data').eq('school_id', schoolId).eq('id', runId).maybeSingle(),
        ctx.adminClient.from('employees').select('id, email, data').eq('school_id', schoolId),
      ]);

      if (!schoolRow) return res.status(404).json({ error: 'School not found.' });
      if (!runRow) return res.status(404).json({ error: 'Payroll run not found.' });

      const runData = (runRow.data && typeof runRow.data === 'object' ? runRow.data : {}) as Record<string, unknown>;
      if (String(runData.status || 'approved') === 'draft') {
        return res.status(400).json({ error: 'Draft payroll runs cannot be sent to staff. Approve the payroll run first.' });
      }

      const items = Array.isArray(runData.items) ? (runData.items as Record<string, unknown>[]) : [];
      const monthLabel = String(runData.month || '').trim();
      const schoolExtra = (schoolRow.data && typeof schoolRow.data === 'object' ? schoolRow.data : {}) as Record<string, unknown>;
      const senderId = String(schoolExtra.smsSenderId || schoolRow.school_code || 'EDUGAP');
      const schoolName = String(schoolRow.name || 'Your School');
      const origin = getSafeOrigin(req);

      const empMap = new Map<string, Record<string, unknown>>();
      (empRows || []).forEach((r) => {
        const d = (r.data && typeof r.data === 'object' ? r.data : {}) as Record<string, unknown>;
        empMap.set(String(r.id), { ...d, id: String(r.id), email: String(r.email || d.email || '') });
      });

      let sentCount = 0;
      let skippedCount = 0;
      let failedCount = 0;
      let curCred = Math.max(0, Number(schoolExtra.smsCredits ?? 0));
      let curLim = Math.max(0, Number(schoolExtra.smsLimit ?? 100));
      let totalUsedNow = Math.max(0, Number(schoolExtra.smsTotalUsed ?? 0));
      let arkeselActiveNow = schoolExtra.smsEnabled !== false && schoolExtra.smsArkeselActive !== false && curCred > 0 && curLim > 0;
      let deductedAny = false;

      for (const item of items) {
        const empId = String(item.employeeId || '').trim();
        if (!empId) {
          skippedCount += 1;
          continue;
        }
        const emp = empMap.get(empId);
        if (!emp) {
          skippedCount += 1;
          continue;
        }
        const isNonTeaching =
          String(emp.category || '').toLowerCase() === 'non-teaching' ||
          String(emp.roleTitle || '').toLowerCase() === 'non-teaching staff' ||
          Boolean(emp.noPortalLogin);
        if (!includeAll && !isNonTeaching) {
          skippedCount += 1;
          continue;
        }
        const phone = String(emp.phone || '').trim();
        if (!phone) {
          skippedCount += 1;
          continue;
        }

        try {
          const { token } = await ensureEmployeePayslipToken(ctx.adminClient, schoolId, empId, false);
          const payslipUrl = `${origin}/payslip/${encodeURIComponent(token)}`;
          const empName = String(emp.fullName || item.employeeName || 'Staff Member');
          const msgText = `EDUGAP (${schoolName}): Hello ${empName}, your ${monthLabel || 'monthly'} payslip is ready. Open this link to view and download your PDF payslip: ${payslipUrl}`;
          const segs = Math.max(1, Math.ceil(msgText.length / 160));
          if (!arkeselActiveNow || Math.min(curCred, curLim) < segs) {
            failedCount += 1;
            continue;
          }
          const smsRes = await sendServerSms({
            adminClient: ctx.adminClient,
            senderId,
            recipient: phone,
            message: msgText,
          });
          if (smsRes.status === 'delivered') {
            sentCount += 1;
            curCred = Math.max(0, curCred - segs);
            curLim = Math.max(0, curLim - segs);
            totalUsedNow += segs;
            deductedAny = true;
            if (curCred <= 0 || curLim <= 0) {
              arkeselActiveNow = false;
            }
          } else {
            failedCount += 1;
          }
        } catch {
          failedCount += 1;
        }
      }

      if (deductedAny) {
        const nowIso = new Date().toISOString();
        await ctx.adminClient
          .from('schools')
          .update({
            data: {
              ...schoolExtra,
              smsCredits: curCred,
              smsLimit: curLim,
              smsTotalUsed: totalUsedNow,
              smsEnabled: arkeselActiveNow,
              smsArkeselActive: arkeselActiveNow,
              ...(!arkeselActiveNow
                ? {
                    smsDeactivatedAt: nowIso,
                    smsDeactivatedReason: 'SMS limit exhausted. Buy SMS credits to reactivate Arkesel.',
                  }
                : {}),
              updatedAt: nowIso,
            },
            updated_at: nowIso,
          })
          .eq('id', schoolId)
          .then(() => null, () => null);
      }

      return res.json({
        ok: true,
        month: monthLabel,
        sentCount,
        skippedCount,
        failedCount,
        remainingCredits: curCred,
        smsLimit: curLim,
        arkeselActive: arkeselActiveNow,
      });
    } catch (err) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to send payslip SMS links.',
      });
    }
  });

  // Public tokenized payslip viewer endpoint (no login required, strictly scoped to one employee)
  app.get('/api/public/payslip/:token', async (req, res) => {
    const token = String(req.params.token || '').trim();
    if (!/^psl_[a-f0-9]{24,64}$/.test(token)) {
      return res.status(400).json({ error: 'This payslip link is invalid.' });
    }

    try {
      const admin = getSupabaseAdminClient();
      if (!admin.ok || !admin.client) {
        return res.status(503).json({ error: admin.error || 'Payslip service is temporarily unavailable.' });
      }
      const adminClient = admin.client;
      const { data: empRow, error: empErr } = await adminClient
        .from('employees')
        .select('id, school_id, data')
        .filter('data->>payslipToken', 'eq', token)
        .limit(1)
        .maybeSingle();
      if (empErr) throw empErr;
      if (!empRow) {
        return res.status(404).json({
          error: 'This payslip link was not found or has been replaced with a newer link. Please contact your school office.',
        });
      }

      const schoolId = String(empRow.school_id || '');
      const empData = (empRow.data && typeof empRow.data === 'object' ? empRow.data : {}) as Record<string, unknown>;
      const [{ data: schoolRow }, { data: runRows, error: runErr }] = await Promise.all([
        adminClient
          .from('schools')
          .select('id, name, school_code, data')
          .eq('id', schoolId)
          .maybeSingle(),
        adminClient
          .from('payroll_runs')
          .select('id, data, created_at')
          .eq('school_id', schoolId),
      ]);
      if (runErr) throw runErr;
      if (!schoolRow) {
        return res.status(404).json({ error: 'School record not found for this payslip.' });
      }

      const schoolExtra = (schoolRow.data && typeof schoolRow.data === 'object' ? schoolRow.data : {}) as Record<string, unknown>;
      const safeSchool = {
        id: String(schoolRow.id),
        name: String(schoolRow.name || schoolExtra.name || 'School'),
        schoolCode: String(schoolRow.school_code || schoolExtra.schoolCode || ''),
        logoUrl: typeof schoolExtra.logoUrl === 'string' && schoolExtra.logoUrl.length <= 400000 ? schoolExtra.logoUrl : '',
        primaryColor: String(schoolExtra.primaryColor || '#081B5E'),
        secondaryColor: String(schoolExtra.secondaryColor || '#10B981'),
        motto: String(schoolExtra.motto || ''),
        address: String(schoolExtra.address || ''),
        phone: String(schoolExtra.phone || ''),
        email: String(schoolExtra.email || ''),
        currency: String(schoolExtra.currency || 'GHS'),
        portalSlug: String(schoolExtra.portalSlug || ''),
      };

      const rawAcct = String(empData.accountNumber || '').trim();
      const maskedAcct = rawAcct.length > 4 ? `••••${rawAcct.slice(-4)}` : rawAcct;

      const safeEmployee = {
        id: String(empRow.id),
        schoolId,
        employeeCode: String(empData.employeeCode || empData.staffCode || ''),
        fullName: String(empData.fullName || 'Staff Member'),
        department: String(empData.department || ''),
        roleTitle: String(empData.roleTitle || 'Non-Teaching Staff'),
        category: String(empData.category || 'Non-Teaching'),
        paymentMethod: String(empData.paymentMethod || ''),
        bankName: String(empData.bankName || ''),
        accountNumber: maskedAcct,
        taxNumber: String(empData.taxNumber || empData.ssnitNumber || ''),
      };

      const targetEmpId = String(empRow.id);
      const targetEmpName = safeEmployee.fullName.trim().toLowerCase();

      const payslips: Array<{
        runId: string;
        month: string;
        status: string;
        createdAt: string;
        item: Record<string, unknown>;
      }> = [];

      (runRows || []).forEach((row) => {
        const d = (row.data && typeof row.data === 'object' ? row.data : {}) as Record<string, unknown>;
        const status = String(d.status || 'approved');
        if (status === 'draft') return;
        const items = Array.isArray(d.items) ? (d.items as Record<string, unknown>[]) : [];
        const matchedItem = items.find((it) => {
          const itemEmpId = String(it.employeeId || '');
          if (itemEmpId && itemEmpId === targetEmpId) return true;
          if (!itemEmpId && targetEmpName && String(it.employeeName || '').trim().toLowerCase() === targetEmpName) {
            return true;
          }
          return false;
        });
        if (!matchedItem) return;

        payslips.push({
          runId: String(row.id),
          month: String(d.month || ''),
          status,
          createdAt: String(d.createdAt || row.created_at || ''),
          item: {
            ...matchedItem,
            employeeCode: matchedItem.employeeCode || safeEmployee.employeeCode,
            department: matchedItem.department || safeEmployee.department,
            roleTitle: matchedItem.roleTitle || safeEmployee.roleTitle,
            taxNumber: matchedItem.taxNumber || safeEmployee.taxNumber,
          },
        });
      });

      payslips.sort((a, b) => (b.month || '').localeCompare(a.month || ''));

      return res.json({
        ok: true,
        school: safeSchool,
        employee: safeEmployee,
        payslips,
      });
    } catch (err) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to load payslip right now.',
      });
    }
  });

  // Admin, School Owner, or Financial Officer: Configure Admission Fee & Daily/Weekly Fee Schedule Presets
  app.post('/api/schools/:schoolId/fee-config', async (req, res) => {
    const ctx = await authenticateBearer(req, res);
    if (!ctx) return;

    const schoolId = String(req.params.schoolId || '').trim();
    if (!schoolId) return res.status(400).json({ error: 'schoolId is required.' });

    const feeAuth = await verifyFeeAuthority(ctx.adminClient, schoolId, ctx.user.id, ctx.isPlatformAdmin);
    if (!feeAuth.allowed) {
      return res.status(403).json({
        error: 'Only a School Administrator, School Owner, or Financial Officer may configure school fees.',
      });
    }

    const body = (req.body || {}) as {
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
    };

    try {
      const { data: sch, error: schErr } = await ctx.adminClient
        .from('schools')
        .select('*')
        .eq('id', schoolId)
        .maybeSingle();
      if (schErr) throw schErr;
      if (!sch) return res.status(404).json({ error: 'School not found.' });

      await ensureSegregatedCoaAccounts(ctx.adminClient, schoolId);

      const prevData = (sch.data && typeof sch.data === 'object' ? sch.data : {}) as Record<string, unknown>;
      const nowIso = new Date().toISOString();
      const admissionAmount =
        body.admissionFeeAmount !== undefined
          ? Math.max(0, roundMoney2(Number(body.admissionFeeAmount) || 0))
          : Number(prevData.admissionFeeAmount || 0);
      const admissionEnabled =
        typeof body.admissionFeeEnabled === 'boolean'
          ? body.admissionFeeEnabled
          : Boolean(prevData.admissionFeeEnabled ?? admissionAmount > 0);
      const allowedCollectionModes = new Set(['termly', 'daily', 'weekly']);
      const feeCollectionMode =
        body.feeCollectionMode && allowedCollectionModes.has(body.feeCollectionMode)
          ? body.feeCollectionMode
          : (prevData.feeCollectionMode as 'termly' | 'daily' | 'weekly' | undefined) || 'termly';
      const termSchoolDays =
        body.termSchoolDays !== undefined
          ? Math.min(250, Math.max(1, Math.round(Number(body.termSchoolDays) || 60)))
          : Number(prevData.termSchoolDays || 60);

      const allowedCadences = new Set(['term', 'daily', 'weekly', 'mixed']);
      const cadence =
        body.defaultBillingCadence && allowedCadences.has(body.defaultBillingCadence)
          ? body.defaultBillingCadence
          : body.feeCollectionMode
            ? body.feeCollectionMode === 'termly'
              ? 'term'
              : body.feeCollectionMode
            : (prevData.defaultBillingCadence as string | undefined) || 'term';

      const updatedData: Record<string, unknown> = {
        ...prevData,
        admissionFeeAmount: admissionAmount,
        admissionFeeEnabled: admissionEnabled,
        defaultBillingCadence: cadence,
        feeCollectionMode,
        termSchoolDays,
        updatedAt: nowIso,
      };

      const { error: updErr } = await ctx.adminClient
        .from('schools')
        .update({ data: updatedData, updated_at: nowIso })
        .eq('id', schoolId);
      if (updErr) throw updErr;

      const { data: existingFees } = await ctx.adminClient
        .from('fee_structures')
        .select('id, data')
        .eq('school_id', schoolId);

      const upsertStructureItem = async (spec: {
        name: string;
        category: string;
        amount: number;
        billingFrequency: 'daily' | 'one_time';
        schoolDaysPerWeek?: number;
        matchFn: (d: Record<string, unknown>) => boolean;
      }) => {
        const feePool = resolveServerFeePool(spec.category);
        const match = (existingFees || []).find((r) => {
          const d = (r.data && typeof r.data === 'object' ? r.data : {}) as Record<string, unknown>;
          return spec.matchFn(d);
        });
        if (match) {
          const prevItem = (match.data && typeof match.data === 'object' ? match.data : {}) as Record<string, unknown>;
          await ctx.adminClient
            .from('fee_structures')
            .update({
              data: {
                ...prevItem,
                name: spec.name,
                category: spec.category,
                feePool,
                amount: spec.amount,
                billingFrequency: spec.billingFrequency,
                ...(spec.schoolDaysPerWeek ? { schoolDaysPerWeek: spec.schoolDaysPerWeek, allowWeeklyPayment: true } : {}),
                updatedAt: nowIso,
              },
              updated_at: nowIso,
            })
            .eq('id', String(match.id))
            .eq('school_id', schoolId);
        } else {
          const feeId = genId('fee');
          await ctx.adminClient.from('fee_structures').insert({
            id: feeId,
            school_id: schoolId,
            data: {
              id: feeId,
              schoolId,
              name: spec.name,
              category: spec.category,
              feePool,
              scopeType: 'all',
              amount: spec.amount,
              billingFrequency: spec.billingFrequency,
              ...(spec.schoolDaysPerWeek ? { schoolDaysPerWeek: spec.schoolDaysPerWeek, allowWeeklyPayment: true } : {}),
              boardingStatus: 'All',
              academicYearId: body.academicYearId || '',
              termId: body.termId || '',
              createdByRole: feeAuth.role || 'Administrator',
              updatedAt: nowIso,
            },
          });
        }
      };

      if (body.admissionFeeAmount !== undefined && admissionAmount > 0 && admissionEnabled) {
        await upsertStructureItem({
          name: 'Student Admission Fee',
          category: 'Admission',
          amount: admissionAmount,
          billingFrequency: 'one_time',
          matchFn: (d) => String(d.category || '') === 'Admission' && !d.classId && (!Array.isArray(d.classIds) || d.classIds.length === 0) && !d.departmentName,
        });
      }

      if (body.dailyRates && typeof body.dailyRates === 'object') {
        const daysPerWeek = Math.min(7, Math.max(1, Number(body.dailyRates.schoolDaysPerWeek || 5)));
        const presetDefs: Array<{
          val?: number;
          name: string;
          category: string;
        }> = [
          { val: body.dailyRates.tuition, name: 'Daily School Fees', category: 'Tuition' },
          { val: body.dailyRates.bus, name: 'Daily Bus Fee', category: 'Transport' },
          { val: body.dailyRates.classes, name: 'Daily Classes Fee', category: 'Classes' },
          { val: body.dailyRates.feeding, name: 'Daily Feeding Fee', category: 'Feeding' },
        ];
        for (const p of presetDefs) {
          if (p.val !== undefined && Number(p.val) > 0) {
            await upsertStructureItem({
              name: p.name,
              category: p.category,
              amount: roundMoney2(Number(p.val)),
              billingFrequency: 'daily',
              schoolDaysPerWeek: daysPerWeek,
              matchFn: (d) =>
                String(d.category || '') === p.category &&
                String(d.billingFrequency || '') === 'daily' &&
                !d.classId &&
                (!Array.isArray(d.classIds) || d.classIds.length === 0) &&
                !d.departmentName,
            });
          }
        }
      }

      await ctx.adminClient.from('audit_logs').insert({
        id: genId('aud'),
        school_id: schoolId,
        data: {
          userUid: ctx.user.id,
          userEmail: ctx.user.email || '',
          action: 'FEE_SCHEDULE_CONFIG_UPDATED',
          entity: 'schools',
          recordId: schoolId,
          summary: `${feeAuth.role || 'Finance'} updated Admission Fee (${admissionEnabled ? admissionAmount : 'disabled'}) & collection cadence (${cadence})`,
        },
      });

      const [{ data: freshRow }, { data: freshFees }] = await Promise.all([
        ctx.adminClient.from('schools').select('*').eq('id', schoolId).maybeSingle(),
        ctx.adminClient.from('fee_structures').select('id, school_id, data, created_at').eq('school_id', schoolId),
      ]);

      return res.json({
        ok: true,
        school: freshRow ? mapSchoolRowToModel(freshRow as Record<string, unknown>) : undefined,
        feeStructures: (freshFees || []).map((r) => ({
          ...((r.data && typeof r.data === 'object' ? r.data : {}) as Record<string, unknown>),
          id: String(r.id),
          schoolId,
        })),
      });
    } catch (err) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to save fee configuration.',
      });
    }
  });

  // Hardened Fee Structure CRUD (Strictly School Owner, Administrator, or Financial Officer)
  app.post('/api/schools/:schoolId/fee-structures', async (req, res) => {
    const ctx = await authenticateBearer(req, res);
    if (!ctx) return;

    const schoolId = String(req.params.schoolId || '').trim();
    if (!schoolId) return res.status(400).json({ error: 'schoolId is required.' });

    const feeAuth = await verifyFeeAuthority(ctx.adminClient, schoolId, ctx.user.id, ctx.isPlatformAdmin);
    if (!feeAuth.allowed) {
      return res.status(403).json({
        error: 'Security Policy: Only the Administrator, School Owner, or Financial Officer can set or modify school fees.',
      });
    }

    type FeeInputItem = {
      id?: string;
      name?: string;
      category?: string;
      amount?: number;
      billingFrequency?: 'term' | 'daily' | 'weekly' | 'one_time';
      schoolDaysPerWeek?: number;
      allowWeeklyPayment?: boolean;
      scopeType?: 'all' | 'department' | 'class';
      departmentName?: string;
      classId?: string;
      classIds?: string[];
      boardingStatus?: 'All' | 'Day' | 'Boarding';
      academicYearId?: string;
      termId?: string;
    };

    const body = (req.body || {}) as FeeInputItem & { items?: FeeInputItem[] };
    const rawItems: FeeInputItem[] = Array.isArray(body.items) && body.items.length > 0 ? body.items : [body];

    if (rawItems.length > 100) {
      return res.status(400).json({ error: 'Batch fee update limit is 100 items per request.' });
    }

    try {
      const [{ data: schRow }, { data: clsRows }, { data: existingFeeRows }] = await Promise.all([
        ctx.adminClient.from('schools').select('id').eq('id', schoolId).maybeSingle(),
        ctx.adminClient.from('classes').select('id').eq('school_id', schoolId),
        ctx.adminClient.from('fee_structures').select('id, data').eq('school_id', schoolId),
      ]);
      if (!schRow) return res.status(404).json({ error: 'School not found.' });

      await ensureSegregatedCoaAccounts(ctx.adminClient, schoolId);

      const validClassIds = new Set((clsRows || []).map((c) => String(c.id)));
      const existingIds = new Set((existingFeeRows || []).map((r) => String(r.id)));
      const nowIso = new Date().toISOString();
      const savedItems: Record<string, unknown>[] = [];

      for (const item of rawItems) {
        const cleanName = String(item.name || '').trim().slice(0, 120);
        const category = ALLOWED_FEE_CATEGORIES.has(String(item.category || ''))
          ? String(item.category)
          : 'Tuition';
        const amt = roundMoney2(Number(item.amount || 0));
        if (!cleanName || !Number.isFinite(amt) || amt <= 0 || amt > 1000000) {
          return res.status(400).json({
            error: `Invalid fee entry "${cleanName || 'Unnamed'}": positive amount (max 1,000,000) and name are required.`,
          });
        }

        const freq =
          item.billingFrequency === 'daily' ||
          item.billingFrequency === 'weekly' ||
          item.billingFrequency === 'one_time'
            ? item.billingFrequency
            : 'term';
        const dpw = Math.min(7, Math.max(1, Math.round(Number(item.schoolDaysPerWeek || 5))));

        const rawClassIds = Array.from(
          new Set([
            ...(Array.isArray(item.classIds) ? item.classIds.map(String) : []),
            ...(item.classId ? [String(item.classId)] : []),
          ].filter(Boolean))
        ).filter((cid) => validClassIds.has(cid));

        let scopeType: 'all' | 'department' | 'class' =
          item.scopeType === 'class' || item.scopeType === 'department' || item.scopeType === 'all'
            ? item.scopeType
            : rawClassIds.length > 0
              ? 'class'
              : item.departmentName
                ? 'department'
                : 'all';

        const departmentName =
          scopeType === 'department' ? normServerDeptHelper(item.departmentName || '') : undefined;

        if (scopeType === 'class' && rawClassIds.length === 0) {
          return res.status(400).json({ error: `Select at least one valid class for class-scoped fee "${cleanName}".` });
        }
        if (scopeType === 'department' && !departmentName) {
          return res.status(400).json({ error: `Select a department for departmental fee "${cleanName}".` });
        }
        if (scopeType !== 'class') {
          scopeType = scopeType === 'department' ? 'department' : 'all';
        }

        const feePool = resolveServerFeePool(category);
        const boardingStatus =
          item.boardingStatus === 'Day' || item.boardingStatus === 'Boarding' ? item.boardingStatus : 'All';

        const targetId = item.id && existingIds.has(String(item.id)) ? String(item.id) : '';
        const finalId = targetId || genId('fee');

        const payload: Record<string, unknown> = {
          id: finalId,
          schoolId,
          name: cleanName,
          category,
          feePool,
          scopeType,
          ...(departmentName ? { departmentName } : {}),
          ...(scopeType === 'class'
            ? {
                classIds: rawClassIds,
                ...(rawClassIds.length === 1 ? { classId: rawClassIds[0] } : {}),
              }
            : {}),
          amount: amt,
          billingFrequency: freq,
          ...(freq === 'daily' || freq === 'weekly'
            ? { schoolDaysPerWeek: dpw, allowWeeklyPayment: item.allowWeeklyPayment !== false }
            : {}),
          boardingStatus,
          academicYearId: String(item.academicYearId || ''),
          termId: String(item.termId || ''),
          createdByRole: feeAuth.role || 'Administrator',
          updatedAt: nowIso,
        };

        if (targetId) {
          const { error: updErr } = await ctx.adminClient
            .from('fee_structures')
            .update({ data: payload, updated_at: nowIso })
            .eq('id', finalId)
            .eq('school_id', schoolId);
          if (updErr) throw updErr;
        } else {
          const { error: insErr } = await ctx.adminClient.from('fee_structures').insert({
            id: finalId,
            school_id: schoolId,
            data: payload,
          });
          if (insErr) throw insErr;
        }
        savedItems.push(payload);
      }

      await ctx.adminClient.from('audit_logs').insert({
        id: genId('aud'),
        school_id: schoolId,
        data: {
          userUid: ctx.user.id,
          userEmail: ctx.user.email || '',
          action: savedItems.length > 1 ? 'FEE_STRUCTURES_BATCH_SAVED' : 'FEE_STRUCTURE_CREATED',
          entity: 'fee_structures',
          recordId: savedItems[0]?.id || schoolId,
          summary: `${feeAuth.role || 'Finance'} saved ${savedItems.length} fee schedule item(s) (${savedItems.map((s) => `${s.name}:${s.scopeType}:${s.feePool}`).slice(0, 3).join(', ')})`,
        },
      });

      return res.json({ ok: true, items: savedItems, item: savedItems[0] });
    } catch (err) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to save fee structure item(s).',
      });
    }
  });

  app.put('/api/schools/:schoolId/fee-structures/:feeId', async (req, res) => {
    const ctx = await authenticateBearer(req, res);
    if (!ctx) return;

    const schoolId = String(req.params.schoolId || '').trim();
    const feeId = String(req.params.feeId || '').trim();
    if (!schoolId || !feeId) return res.status(400).json({ error: 'schoolId and feeId are required.' });

    const feeAuth = await verifyFeeAuthority(ctx.adminClient, schoolId, ctx.user.id, ctx.isPlatformAdmin);
    if (!feeAuth.allowed) {
      return res.status(403).json({
        error: 'Security Policy: Only the Administrator, School Owner, or Financial Officer can modify school fees.',
      });
    }

    const body = (req.body || {}) as {
      name?: string;
      category?: string;
      amount?: number;
      billingFrequency?: 'term' | 'daily' | 'weekly' | 'one_time';
      schoolDaysPerWeek?: number;
      allowWeeklyPayment?: boolean;
      scopeType?: 'all' | 'department' | 'class';
      departmentName?: string;
      classId?: string;
      classIds?: string[];
      boardingStatus?: 'All' | 'Day' | 'Boarding';
      academicYearId?: string;
      termId?: string;
    };

    try {
      const [{ data: existingRow }, { data: clsRows }] = await Promise.all([
        ctx.adminClient.from('fee_structures').select('id, data').eq('id', feeId).eq('school_id', schoolId).maybeSingle(),
        ctx.adminClient.from('classes').select('id').eq('school_id', schoolId),
      ]);
      if (!existingRow) return res.status(404).json({ error: 'Fee structure item not found for this school.' });

      const prev = (existingRow.data && typeof existingRow.data === 'object' ? existingRow.data : {}) as Record<string, unknown>;
      const validClassIds = new Set((clsRows || []).map((c) => String(c.id)));
      const cleanName = String(body.name ?? prev.name ?? '').trim().slice(0, 120);
      const category = ALLOWED_FEE_CATEGORIES.has(String(body.category ?? prev.category ?? ''))
        ? String(body.category ?? prev.category)
        : 'Tuition';
      const amt = roundMoney2(Number(body.amount ?? prev.amount ?? 0));
      if (!cleanName || !Number.isFinite(amt) || amt <= 0 || amt > 1000000) {
        return res.status(400).json({ error: 'Valid name and positive amount (<= 1,000,000) are required.' });
      }

      const freq =
        body.billingFrequency === 'daily' ||
        body.billingFrequency === 'weekly' ||
        body.billingFrequency === 'one_time' ||
        body.billingFrequency === 'term'
          ? body.billingFrequency
          : (String(prev.billingFrequency || 'term') as 'term' | 'daily' | 'weekly' | 'one_time');
      const dpw = Math.min(7, Math.max(1, Math.round(Number(body.schoolDaysPerWeek ?? prev.schoolDaysPerWeek ?? 5))));
      const rawClassIds = Array.from(
        new Set([
          ...(Array.isArray(body.classIds) ? body.classIds.map(String) : []),
          ...(body.classId ? [String(body.classId)] : []),
        ].filter(Boolean))
      ).filter((cid) => validClassIds.has(cid));

      const scopeType: 'all' | 'department' | 'class' =
        body.scopeType === 'class' || body.scopeType === 'department' || body.scopeType === 'all'
          ? body.scopeType
          : rawClassIds.length > 0
            ? 'class'
            : body.departmentName
              ? 'department'
              : 'all';

      const departmentName =
        scopeType === 'department' ? normServerDeptHelper(body.departmentName || String(prev.departmentName || '')) : undefined;
      if (scopeType === 'class' && rawClassIds.length === 0) {
        return res.status(400).json({ error: 'Select at least one valid class.' });
      }
      if (scopeType === 'department' && !departmentName) {
        return res.status(400).json({ error: 'Select a valid department.' });
      }

      const feePool = resolveServerFeePool(category);
      const boardingStatus =
        body.boardingStatus === 'Day' || body.boardingStatus === 'Boarding' || body.boardingStatus === 'All'
          ? body.boardingStatus
          : String(prev.boardingStatus || 'All');

      const nowIso = new Date().toISOString();
      const updatedPayload: Record<string, unknown> = {
        id: feeId,
        schoolId,
        name: cleanName,
        category,
        feePool,
        scopeType,
        ...(departmentName ? { departmentName } : {}),
        ...(scopeType === 'class'
          ? {
              classIds: rawClassIds,
              ...(rawClassIds.length === 1 ? { classId: rawClassIds[0] } : {}),
            }
          : {}),
        amount: amt,
        billingFrequency: freq,
        ...(freq === 'daily' || freq === 'weekly'
          ? { schoolDaysPerWeek: dpw, allowWeeklyPayment: body.allowWeeklyPayment !== false }
          : {}),
        boardingStatus,
        academicYearId: String(body.academicYearId ?? prev.academicYearId ?? ''),
        termId: String(body.termId ?? prev.termId ?? ''),
        createdByRole: feeAuth.role || String(prev.createdByRole || 'Administrator'),
        updatedAt: nowIso,
      };

      const { error: updErr } = await ctx.adminClient
        .from('fee_structures')
        .update({ data: updatedPayload, updated_at: nowIso })
        .eq('id', feeId)
        .eq('school_id', schoolId);
      if (updErr) throw updErr;

      await ctx.adminClient.from('audit_logs').insert({
        id: genId('aud'),
        school_id: schoolId,
        data: {
          userUid: ctx.user.id,
          userEmail: ctx.user.email || '',
          action: 'FEE_STRUCTURE_UPDATED',
          entity: 'fee_structures',
          recordId: feeId,
          summary: `${feeAuth.role || 'Finance'} updated "${cleanName}" (${amt}, scope: ${scopeType}, pool: ${feePool})`,
        },
      });

      return res.json({ ok: true, item: updatedPayload });
    } catch (err) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to update fee structure item.',
      });
    }
  });

  app.delete('/api/schools/:schoolId/fee-structures/:feeId', async (req, res) => {
    const ctx = await authenticateBearer(req, res);
    if (!ctx) return;

    const schoolId = String(req.params.schoolId || '').trim();
    const feeId = String(req.params.feeId || '').trim();
    if (!schoolId || !feeId) return res.status(400).json({ error: 'schoolId and feeId are required.' });

    const feeAuth = await verifyFeeAuthority(ctx.adminClient, schoolId, ctx.user.id, ctx.isPlatformAdmin);
    if (!feeAuth.allowed) {
      return res.status(403).json({
        error: 'Security Policy: Only the Administrator, School Owner, or Financial Officer can remove school fees.',
      });
    }

    try {
      const { data: existingRow } = await ctx.adminClient
        .from('fee_structures')
        .select('id, data')
        .eq('id', feeId)
        .eq('school_id', schoolId)
        .maybeSingle();
      if (!existingRow) return res.status(404).json({ error: 'Fee structure item not found.' });

      const { error: delErr } = await ctx.adminClient
        .from('fee_structures')
        .delete()
        .eq('id', feeId)
        .eq('school_id', schoolId);
      if (delErr) throw delErr;

      const prevName = String(((existingRow.data || {}) as Record<string, unknown>).name || feeId);
      await ctx.adminClient.from('audit_logs').insert({
        id: genId('aud'),
        school_id: schoolId,
        data: {
          userUid: ctx.user.id,
          userEmail: ctx.user.email || '',
          action: 'FEE_STRUCTURE_DELETED',
          entity: 'fee_structures',
          recordId: feeId,
          summary: `${feeAuth.role || 'Finance'} deleted fee item "${prevName}"`,
        },
      });

      return res.json({ ok: true });
    } catch (err) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to delete fee structure item.',
      });
    }
  });

  // Hardened Server-Authoritative Student Invoice Issuance (auto-segregates Academic, Bus & Feeding pools)
  app.post('/api/schools/:schoolId/invoices', async (req, res) => {
    const ctx = await authenticateBearer(req, res);
    if (!ctx) return;

    const schoolId = String(req.params.schoolId || '').trim();
    if (!schoolId) return res.status(400).json({ error: 'schoolId is required.' });

    const feeAuth = await verifyFeeAuthority(ctx.adminClient, schoolId, ctx.user.id, ctx.isPlatformAdmin);
    if (!feeAuth.allowed) {
      return res.status(403).json({
        error: 'Only the Administrator, School Owner, or Financial Officer may issue student invoices.',
      });
    }

    const body = (req.body || {}) as {
      studentId?: string;
      selectedFeeIds?: string[];
      billingMode?: 'standard' | 'daily' | 'weekly' | 'custom_days';
      weeksCount?: number;
      daysCount?: number;
      discount?: number;
      scholarship?: number;
      dueDate?: string;
      academicYearId?: string;
      termId?: string;
    };

    const studentId = String(body.studentId || '').trim();
    const feeIds = Array.isArray(body.selectedFeeIds) ? body.selectedFeeIds.map(String).filter(Boolean) : [];
    if (!studentId || feeIds.length === 0) {
      return res.status(400).json({ error: 'studentId and at least one selectedFeeId are required.' });
    }

    try {
      const [{ data: stuRow }, { data: feeRows }] = await Promise.all([
        ctx.adminClient.from('students').select('id, data').eq('id', studentId).eq('school_id', schoolId).maybeSingle(),
        ctx.adminClient.from('fee_structures').select('id, data').eq('school_id', schoolId),
      ]);
      if (!stuRow) return res.status(404).json({ error: 'Student not found for this school.' });

      await ensureSegregatedCoaAccounts(ctx.adminClient, schoolId);

      const stuData = (stuRow.data && typeof stuRow.data === 'object' ? stuRow.data : {}) as Record<string, unknown>;
      const feeMap = new Map<string, Record<string, unknown>>();
      (feeRows || []).forEach((r) => {
        const d = (r.data && typeof r.data === 'object' ? r.data : {}) as Record<string, unknown>;
        feeMap.set(String(r.id), { ...d, id: String(r.id) });
      });

      const billingMode = body.billingMode || 'standard';
      const weeksCount = Math.min(20, Math.max(1, Math.round(Number(body.weeksCount) || 1)));
      const customDays = Math.min(120, Math.max(1, Math.round(Number(body.daysCount) || 1)));

      const poolGroups: Record<ServerFeePool, { label: string; amount: number; category: string; feePool: ServerFeePool }[]> = {
        academic: [],
        bus: [],
        feeding: [],
      };

      for (const fid of feeIds) {
        const f = feeMap.get(fid);
        if (!f) continue;
        const unit = roundMoney2(Number(f.amount || 0));
        if (unit <= 0) continue;
        const cat = String(f.category || 'Tuition');
        const pool = resolveServerFeePool(cat, String(f.feePool || ''));
        const freq = String(f.billingFrequency || 'term');
        const dpw = Math.min(7, Math.max(1, Number(f.schoolDaysPerWeek || 5)));

        let lineAmt = unit;
        let lineLabel = String(f.name || cat);
        if (freq === 'daily') {
          if (billingMode === 'weekly') {
            const days = weeksCount * dpw;
            lineAmt = roundMoney2(unit * days);
            lineLabel = `${lineLabel} — ${weeksCount} wk${weeksCount > 1 ? 's' : ''} (${days} school days)`;
          } else if (billingMode === 'custom_days') {
            lineAmt = roundMoney2(unit * customDays);
            lineLabel = `${lineLabel} — ${customDays} day${customDays > 1 ? 's' : ''}`;
          } else if (billingMode === 'daily') {
            lineLabel = `${lineLabel} — 1 day`;
          }
        } else if (freq === 'weekly' && billingMode === 'weekly') {
          lineAmt = roundMoney2(unit * weeksCount);
          lineLabel = `${lineLabel} — ${weeksCount} week${weeksCount > 1 ? 's' : ''}`;
        }

        poolGroups[pool].push({
          label: lineLabel,
          amount: lineAmt,
          category: cat,
          feePool: pool,
        });
      }

      const activePools = (['academic', 'bus', 'feeding'] as ServerFeePool[]).filter(
        (p) => poolGroups[p].length > 0
      );
      if (activePools.length === 0) {
        return res.status(400).json({ error: 'Selected fee items have no positive amount.' });
      }

      const rawDiscount = Math.max(0, roundMoney2(Number(body.discount) || 0));
      const rawScholarship = Math.max(0, roundMoney2(Number(body.scholarship) || 0));
      const nowIso = new Date().toISOString();
      const dueDate =
        String(body.dueDate || '').trim() ||
        new Date(Date.now() + (billingMode === 'daily' || billingMode === 'weekly' ? 7 : 21) * 86400000)
          .toISOString()
          .slice(0, 10);

      const createdInvoices: Record<string, unknown>[] = [];
      for (const pool of activePools) {
        const items = poolGroups[pool];
        const subtotal = roundMoney2(items.reduce((s, it) => s + it.amount, 0));
        const applyConcessions = pool === 'academic' || (activePools.length === 1 && pool === activePools[0]);
        const discount = applyConcessions ? Math.min(subtotal, rawDiscount) : 0;
        const scholarship = applyConcessions ? Math.min(Math.max(0, subtotal - discount), rawScholarship) : 0;
        const totalAmount = Math.max(0, roundMoney2(subtotal - discount - scholarship));

        const glMeta = getSegregatedLedgerAccounts(pool);
        const invId = genId('inv');
        const invoiceNumber = `${glMeta.invoicePrefix}-${Date.now().toString().slice(-6)}${activePools.length > 1 ? `-${pool[0].toUpperCase()}` : ''}`;

        const invData = {
          id: invId,
          schoolId,
          invoiceNumber,
          studentId,
          academicYearId: String(body.academicYearId || ''),
          termId: String(body.termId || ''),
          feePool: pool,
          billingMode: billingMode === 'standard' ? 'term' : billingMode === 'custom_days' ? 'daily' : billingMode,
          items,
          subtotal,
          discount,
          scholarship,
          totalAmount,
          paidAmount: 0,
          balance: totalAmount,
          status: totalAmount === 0 ? 'paid' : 'unpaid',
          dueDate,
          createdAt: nowIso,
        };

        const { error: invErr } = await ctx.adminClient.from('invoices').insert({
          id: invId,
          school_id: schoolId,
          student_id: studentId,
          data: invData,
        });
        if (invErr) throw invErr;

        if (totalAmount > 0) {
          const jrnId = genId('jrn');
          await ctx.adminClient.from('journal_entries').insert({
            id: jrnId,
            school_id: schoolId,
            data: {
              id: jrnId,
              schoolId,
              feePool: pool,
              entryNumber: `JRN-${Date.now().toString().slice(-6)}`,
              date: nowIso.slice(0, 10),
              description: `${glMeta.poolLabel} billing ${invoiceNumber} for ${String(stuData.firstName || '')} ${String(stuData.lastName || '')}`.trim(),
              reference: invoiceNumber,
              lines: [
                { accountCode: glMeta.receivableCode, accountName: glMeta.receivableName, debit: totalAmount, credit: 0 },
                { accountCode: glMeta.incomeCode, accountName: glMeta.incomeName, debit: 0, credit: totalAmount },
              ],
              createdBy: ctx.user.email || 'finance_officer',
              createdAt: nowIso,
            },
          });
        }

        await ctx.adminClient.from('audit_logs').insert({
          id: genId('aud'),
          school_id: schoolId,
          data: {
            userUid: ctx.user.id,
            userEmail: ctx.user.email || '',
            action: 'INVOICE_CREATED',
            entity: 'invoices',
            recordId: invId,
            summary: `${feeAuth.role || 'Finance'} issued ${invoiceNumber} [${pool}] (${totalAmount}) to ${String(stuData.studentIdCode || studentId)}`,
          },
        });

        createdInvoices.push(invData);
      }

      return res.json({
        ok: true,
        invoice: createdInvoices[0],
        invoices: createdInvoices,
      });
    } catch (err) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to issue student invoice.',
      });
    }
  });

  // Hardened Server-Authoritative Payment Recording & Segregated Bus/Feeding Collection Desk
  app.post('/api/schools/:schoolId/payments/record', async (req, res) => {
    const ctx = await authenticateBearer(req, res);
    if (!ctx) return;

    const schoolId = String(req.params.schoolId || '').trim();
    if (!schoolId) return res.status(400).json({ error: 'schoolId is required.' });

    const feeAuth = await verifyFeeAuthority(ctx.adminClient, schoolId, ctx.user.id, ctx.isPlatformAdmin);
    if (!feeAuth.allowed) {
      return res.status(403).json({
        error: 'Only the Administrator, School Owner, or Financial Officer may record or collect fee payments.',
      });
    }

    const body = (req.body || {}) as {
      invoiceId?: string;
      studentId?: string;
      feePool?: ServerFeePool;
      amount?: number;
      method?: string;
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
    };

    const amount = roundMoney2(Number(body.amount || 0));
    if (!Number.isFinite(amount) || amount <= 0 || amount > 1000000) {
      return res.status(400).json({ error: 'Payment amount must be a positive number (max 1,000,000).' });
    }

    try {
      await ensureSegregatedCoaAccounts(ctx.adminClient, schoolId);

      const { data: existingPays } = await ctx.adminClient
        .from('payments')
        .select('id, data')
        .eq('school_id', schoolId);

      let targetInvoiceId = String(body.invoiceId || '').trim();
      let invData: Record<string, unknown> | null = null;
      let studentId = String(body.studentId || '').trim();
      let resolvedPool: ServerFeePool =
        body.feePool === 'bus' || body.feePool === 'feeding' || body.feePool === 'academic'
          ? body.feePool
          : 'academic';

      const nowIso = new Date().toISOString();

      if (targetInvoiceId) {
        const { data: invRow } = await ctx.adminClient
          .from('invoices')
          .select('id, student_id, data')
          .eq('id', targetInvoiceId)
          .eq('school_id', schoolId)
          .maybeSingle();
        if (!invRow) return res.status(404).json({ error: 'Target invoice not found.' });
        invData = (invRow.data && typeof invRow.data === 'object' ? invRow.data : {}) as Record<string, unknown>;
        studentId = String(invRow.student_id || invData.studentId || studentId);
        resolvedPool = resolveServerInvoiceFeePool(invData);
      } else {
        // Direct Segregated Collection Desk (e.g. Bus Fee or Feeding Fee daily/weekly receipt)
        if (!studentId) {
          return res.status(400).json({ error: 'studentId is required when collecting directly into a segregated fund.' });
        }
        const { data: stuRow } = await ctx.adminClient
          .from('students')
          .select('id, data')
          .eq('id', studentId)
          .eq('school_id', schoolId)
          .maybeSingle();
        if (!stuRow) return res.status(404).json({ error: 'Student not found.' });
        const stuData = (stuRow.data && typeof stuRow.data === 'object' ? stuRow.data : {}) as Record<string, unknown>;

        const glMeta = getSegregatedLedgerAccounts(resolvedPool);
        targetInvoiceId = genId('inv');
        const invoiceNumber = `${glMeta.invoicePrefix}-${Date.now().toString().slice(-6)}`;
        const itemLabel =
          String(body.description || '').trim() ||
          (resolvedPool === 'bus'
            ? 'Bus Fee Collection (Segregated)'
            : resolvedPool === 'feeding'
              ? 'Feeding Fee Collection (Segregated)'
              : 'School Fee Collection');

        invData = {
          id: targetInvoiceId,
          schoolId,
          invoiceNumber,
          studentId,
          academicYearId: String(body.academicYearId || ''),
          termId: String(body.termId || ''),
          feePool: resolvedPool,
          billingMode: body.billingMode || 'daily',
          items: [
            {
              label: itemLabel,
              amount,
              category: resolvedPool === 'bus' ? 'Transport' : resolvedPool === 'feeding' ? 'Feeding' : 'Tuition',
              feePool: resolvedPool,
            },
          ],
          subtotal: amount,
          discount: 0,
          scholarship: 0,
          totalAmount: amount,
          paidAmount: 0,
          balance: amount,
          status: 'unpaid',
          dueDate: nowIso.slice(0, 10),
          createdAt: nowIso,
        };

        const { error: invErr } = await ctx.adminClient.from('invoices').insert({
          id: targetInvoiceId,
          school_id: schoolId,
          student_id: studentId,
          data: invData,
        });
        if (invErr) throw invErr;

        const jrnBillId = genId('jrn');
        await ctx.adminClient.from('journal_entries').insert({
          id: jrnBillId,
          school_id: schoolId,
          data: {
            id: jrnBillId,
            schoolId,
            feePool: resolvedPool,
            entryNumber: `JRN-${Date.now().toString().slice(-6)}`,
            date: nowIso.slice(0, 10),
            description: `${glMeta.poolLabel} voucher ${invoiceNumber} for ${String(stuData.firstName || '')} ${String(stuData.lastName || '')}`.trim(),
            reference: invoiceNumber,
            lines: [
              { accountCode: glMeta.receivableCode, accountName: glMeta.receivableName, debit: amount, credit: 0 },
              { accountCode: glMeta.incomeCode, accountName: glMeta.incomeName, debit: 0, credit: amount },
            ],
            createdBy: ctx.user.email || 'finance_officer',
            createdAt: nowIso,
          },
        });
      }

      const glMeta = getSegregatedLedgerAccounts(resolvedPool, String(body.method || 'Cash'));
      const reference =
        String(body.reference || '').trim().slice(0, 80) ||
        `${glMeta.receiptPrefix}-${Date.now().toString().slice(-7)}`;
      const idempotencyKey = String(body.idempotencyKey || `idem_${targetInvoiceId}_${reference}`).trim();

      const dup = (existingPays || []).some(
        (r) => String(((r.data || {}) as Record<string, unknown>).idempotencyKey || '') === idempotencyKey
      );
      if (dup) {
        return res.status(409).json({ error: 'Duplicate payment reference detected. Blocked by idempotency guard.' });
      }

      const verifiedStatus: 'verified' | 'pending' =
        body.verifiedStatus === 'pending' ? 'pending' : 'verified';
      const methodStr = String(body.method || 'Cash');
      const payId = genId('pay');

      const paymentData = {
        id: payId,
        schoolId,
        reference,
        idempotencyKey,
        invoiceId: targetInvoiceId,
        studentId,
        feePool: resolvedPool,
        amount,
        method: methodStr,
        status: verifiedStatus,
        receivedBy: ctx.user.email || feeAuth.role || 'Finance Officer',
        paidAt: nowIso,
        ...(verifiedStatus === 'verified' ? { verifiedAt: nowIso } : {}),
        ...(body.providerReference ? { providerReference: String(body.providerReference) } : {}),
        ...(body.checkoutUrl ? { checkoutUrl: String(body.checkoutUrl) } : {}),
        ...(body.gatewayReason ? { gatewayReason: String(body.gatewayReason) } : {}),
      };

      const { error: payErr } = await ctx.adminClient.from('payments').insert({
        id: payId,
        school_id: schoolId,
        student_id: studentId,
        reference,
        data: paymentData,
      });
      if (payErr) throw payErr;

      let updatedInv = invData;
      if (verifiedStatus === 'verified' && invData) {
        const nextPaid = roundMoney2(Number(invData.paidAmount || 0) + amount);
        const nextBalance = roundMoney2(Number(invData.totalAmount || 0) - nextPaid);
        const nextStatus = nextBalance < 0 ? 'overpaid' : nextBalance === 0 ? 'paid' : 'partial';

        updatedInv = {
          ...invData,
          id: targetInvoiceId,
          feePool: resolvedPool,
          paidAmount: nextPaid,
          balance: nextBalance,
          status: nextStatus,
        };

        await ctx.adminClient
          .from('invoices')
          .update({ data: updatedInv, updated_at: nowIso })
          .eq('id', targetInvoiceId)
          .eq('school_id', schoolId);

        const jrnId = genId('jrn');
        await ctx.adminClient.from('journal_entries').insert({
          id: jrnId,
          school_id: schoolId,
          data: {
            id: jrnId,
            schoolId,
            feePool: resolvedPool,
            entryNumber: `JRN-${Date.now().toString().slice(-6)}`,
            date: nowIso.slice(0, 10),
            description: `${glMeta.poolLabel} payment ${reference} (${methodStr})`,
            reference,
            lines: [
              { accountCode: glMeta.cashCode, accountName: glMeta.cashName, debit: amount, credit: 0 },
              { accountCode: glMeta.receivableCode, accountName: glMeta.receivableName, debit: 0, credit: amount },
            ],
            createdBy: ctx.user.email || 'finance_officer',
            createdAt: nowIso,
          },
        });
      }

      await ctx.adminClient.from('audit_logs').insert({
        id: genId('aud'),
        school_id: schoolId,
        data: {
          userUid: ctx.user.id,
          userEmail: ctx.user.email || '',
          action: 'PAYMENT_RECORDED',
          entity: 'payments',
          recordId: payId,
          summary: `${feeAuth.role || 'Finance'} recorded ${methodStr} ${resolvedPool} payment ${reference} (${amount}) [${verifiedStatus}]`,
        },
      });

      return res.json({ ok: true, payment: paymentData, invoice: updatedInv });
    } catch (err) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to record payment.',
      });
    }
  });

  app.post('/api/schools/:schoolId/payments/:paymentId/verify-manual', async (req, res) => {
    const ctx = await authenticateBearer(req, res);
    if (!ctx) return;

    const schoolId = String(req.params.schoolId || '').trim();
    const paymentId = String(req.params.paymentId || '').trim();
    if (!schoolId || !paymentId) return res.status(400).json({ error: 'schoolId and paymentId are required.' });

    const feeAuth = await verifyFeeAuthority(ctx.adminClient, schoolId, ctx.user.id, ctx.isPlatformAdmin);
    if (!feeAuth.allowed) {
      return res.status(403).json({
        error: 'Only the Administrator, School Owner, or Financial Officer may confirm fee payments.',
      });
    }

    try {
      const { data: payRow } = await ctx.adminClient
        .from('payments')
        .select('id, reference, data')
        .eq('id', paymentId)
        .eq('school_id', schoolId)
        .maybeSingle();
      if (!payRow) return res.status(404).json({ error: 'Payment record not found.' });

      await ensureSegregatedCoaAccounts(ctx.adminClient, schoolId);
      const settlement = await settleSchoolFeePaymentOnServer({
        adminClient: ctx.adminClient,
        schoolId,
        reference: String(payRow.reference),
        nextStatus: 'verified',
        gatewayMessage: `Confirmed by ${ctx.user.email || feeAuth.role || 'Finance Officer'}`,
        actorUid: ctx.user.id,
        actorEmail: ctx.user.email || '',
      });
      return res.json({
        ok: true,
        settledNow: settlement.settledNow,
        payment: settlement.payment,
        invoice: settlement.invoice,
      });
    } catch (err) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to confirm payment.',
      });
    }
  });

  app.post('/api/schools/:schoolId/payments/:paymentId/reverse', async (req, res) => {
    const ctx = await authenticateBearer(req, res);
    if (!ctx) return;

    const schoolId = String(req.params.schoolId || '').trim();
    const paymentId = String(req.params.paymentId || '').trim();
    const reason = String((req.body as { reason?: string } | undefined)?.reason || '').trim();
    if (!schoolId || !paymentId) return res.status(400).json({ error: 'schoolId and paymentId are required.' });
    if (reason.length < 3) {
      return res.status(400).json({ error: 'A detailed audit reason (min 3 characters) is required to reverse a payment.' });
    }

    const feeAuth = await verifyFeeAuthority(ctx.adminClient, schoolId, ctx.user.id, ctx.isPlatformAdmin);
    if (!feeAuth.allowed) {
      return res.status(403).json({
        error: 'Only the Administrator, School Owner, or Financial Officer may reverse fee payments.',
      });
    }

    try {
      const { data: payRow } = await ctx.adminClient
        .from('payments')
        .select('id, reference, data')
        .eq('id', paymentId)
        .eq('school_id', schoolId)
        .maybeSingle();
      if (!payRow) return res.status(404).json({ error: 'Payment record not found.' });

      const curPay = (payRow.data && typeof payRow.data === 'object' ? payRow.data : {}) as Record<string, unknown>;
      const prevStatus = String(curPay.status || '');
      if (prevStatus === 'reversed') {
        return res.status(409).json({ error: 'Payment has already been reversed.' });
      }

      const nowIso = new Date().toISOString();
      const payAmount = roundMoney2(Number(curPay.amount || 0));
      let invData: Record<string, unknown> | null = null;
      if (curPay.invoiceId) {
        const { data: invRow } = await ctx.adminClient
          .from('invoices')
          .select('id, data')
          .eq('id', String(curPay.invoiceId))
          .eq('school_id', schoolId)
          .maybeSingle();
        if (invRow) {
          invData = (invRow.data && typeof invRow.data === 'object' ? invRow.data : {}) as Record<string, unknown>;
        }
      }

      const resolvedPool: ServerFeePool =
        curPay.feePool === 'bus' || curPay.feePool === 'feeding' || curPay.feePool === 'academic'
          ? curPay.feePool
          : invData
            ? resolveServerInvoiceFeePool(invData)
            : resolveServerFeePool(String(payRow.reference || ''));

      const updatedPay = {
        ...curPay,
        id: paymentId,
        feePool: resolvedPool,
        status: 'reversed',
        reversedReason: reason,
        reversedBy: ctx.user.email || feeAuth.role || 'Finance Officer',
        reversedAt: nowIso,
      };

      await ctx.adminClient
        .from('payments')
        .update({ data: updatedPay, updated_at: nowIso })
        .eq('id', paymentId)
        .eq('school_id', schoolId);

      let updatedInv = invData || undefined;
      if (prevStatus === 'verified' && invData && curPay.invoiceId) {
        const nextPaid = Math.max(0, roundMoney2(Number(invData.paidAmount || 0) - payAmount));
        const nextBalance = roundMoney2(Number(invData.totalAmount || 0) - nextPaid);
        const nextStatus = nextPaid === 0 ? 'unpaid' : nextBalance <= 0 ? 'paid' : 'partial';
        updatedInv = {
          ...invData,
          id: String(curPay.invoiceId),
          paidAmount: nextPaid,
          balance: nextBalance,
          status: nextStatus,
        };
        await ctx.adminClient
          .from('invoices')
          .update({ data: updatedInv, updated_at: nowIso })
          .eq('id', String(curPay.invoiceId))
          .eq('school_id', schoolId);

        const glMeta = getSegregatedLedgerAccounts(resolvedPool, String(curPay.method || 'Bank Transfer'));
        const jrnId = genId('jrn');
        await ctx.adminClient.from('journal_entries').insert({
          id: jrnId,
          school_id: schoolId,
          data: {
            id: jrnId,
            schoolId,
            feePool: resolvedPool,
            entryNumber: `REV-${Date.now().toString().slice(-6)}`,
            date: nowIso.slice(0, 10),
            description: `Reversal of ${glMeta.poolLabel} payment ${String(payRow.reference)}: ${reason}`,
            reference: String(payRow.reference),
            lines: [
              { accountCode: glMeta.receivableCode, accountName: glMeta.receivableName, debit: payAmount, credit: 0 },
              { accountCode: glMeta.cashCode, accountName: glMeta.cashName, debit: 0, credit: payAmount },
            ],
            createdBy: ctx.user.email || 'finance_officer',
            createdAt: nowIso,
          },
        });
      }

      await ctx.adminClient.from('audit_logs').insert({
        id: genId('aud'),
        school_id: schoolId,
        data: {
          userUid: ctx.user.id,
          userEmail: ctx.user.email || '',
          action: 'PAYMENT_REVERSED',
          entity: 'payments',
          recordId: paymentId,
          summary: `${feeAuth.role || 'Finance'} reversed ${resolvedPool} payment ${String(payRow.reference)} (${payAmount}): ${reason}`,
        },
      });

      return res.json({ ok: true, payment: updatedPay, invoice: updatedInv });
    } catch (err) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to reverse payment.',
      });
    }
  });

  app.post('/api/schools/:schoolId/expenses', async (req, res) => {
    const ctx = await authenticateBearer(req, res);
    if (!ctx) return;

    const schoolId = String(req.params.schoolId || '').trim();
    if (!schoolId) return res.status(400).json({ error: 'schoolId is required.' });

    const feeAuth = await verifyFeeAuthority(ctx.adminClient, schoolId, ctx.user.id, ctx.isPlatformAdmin);
    if (!feeAuth.allowed) {
      return res.status(403).json({
        error: 'Only the Administrator, School Owner, or Financial Officer may record expenditure vouchers.',
      });
    }

    const body = (req.body || {}) as {
      category?: string;
      feePool?: ServerFeePool;
      supplierName?: string;
      description?: string;
      amount?: number;
      date?: string;
    };

    const description = String(body.description || '').trim().slice(0, 300);
    const amount = roundMoney2(Number(body.amount || 0));
    if (!description || !Number.isFinite(amount) || amount <= 0 || amount > 10000000) {
      return res.status(400).json({ error: 'Description and positive expense amount are required.' });
    }

    const category = String(body.category || 'Utilities').trim().slice(0, 80);
    const feePool: ServerFeePool =
      body.feePool === 'bus' || body.feePool === 'feeding' || body.feePool === 'academic'
        ? body.feePool
        : category.toLowerCase().includes('bus') || category.toLowerCase().includes('fuel')
          ? 'bus'
          : category.toLowerCase() === 'feeding'
            ? 'feeding'
            : 'academic';

    try {
      await ensureSegregatedCoaAccounts(ctx.adminClient, schoolId);
      const glMeta = getSegregatedLedgerAccounts(feePool, 'Bank Transfer');
      const nowIso = new Date().toISOString();
      const expId = genId('exp');
      const voucherNumber = `${feePool === 'bus' ? 'BUS-EXP' : feePool === 'feeding' ? 'FEED-EXP' : 'EXP'}-${Date.now().toString().slice(-6)}`;
      const expDate = String(body.date || nowIso.slice(0, 10)).slice(0, 10);
      const supplierName = String(body.supplierName || 'General Vendor').trim().slice(0, 120);

      const expData = {
        id: expId,
        schoolId,
        voucherNumber,
        date: expDate,
        category,
        feePool,
        supplierName,
        description,
        amount,
        paymentAccount: `${glMeta.cashCode} ${glMeta.cashName}`,
        status: 'paid' as const,
        approvedBy: ctx.user.email || feeAuth.role || 'Finance Officer',
      };

      const { error: expErr } = await ctx.adminClient.from('expenses').insert({
        id: expId,
        school_id: schoolId,
        data: expData,
      });
      if (expErr) throw expErr;

      const jrnId = genId('jrn');
      await ctx.adminClient.from('journal_entries').insert({
        id: jrnId,
        school_id: schoolId,
        data: {
          id: jrnId,
          schoolId,
          feePool,
          entryNumber: `JRN-${Date.now().toString().slice(-6)}`,
          date: expDate,
          description: `${voucherNumber} (${glMeta.poolLabel}): ${description}`,
          reference: voucherNumber,
          lines: [
            { accountCode: glMeta.expenseCode, accountName: glMeta.expenseName, debit: amount, credit: 0 },
            { accountCode: glMeta.cashCode, accountName: glMeta.cashName, debit: 0, credit: amount },
          ],
          createdBy: ctx.user.email || 'finance_officer',
          createdAt: nowIso,
        },
      });

      await ctx.adminClient.from('audit_logs').insert({
        id: genId('aud'),
        school_id: schoolId,
        data: {
          userUid: ctx.user.id,
          userEmail: ctx.user.email || '',
          action: 'EXPENSE_RECORDED',
          entity: 'expenses',
          recordId: expId,
          summary: `${feeAuth.role || 'Finance'} posted ${voucherNumber} [${feePool}] (${amount}) to ${supplierName}`,
        },
      });

      return res.json({ ok: true, expense: expData });
    } catch (err) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to record expense voucher.',
      });
    }
  });

  // Parent / Student / Finance: Create authoritative Daily or Weekly Fee Invoices (segregating Academic, Bus, and Feeding pools)
  app.post('/api/parent/daily-weekly-invoice', async (req, res) => {
    const ctx = await authenticateBearer(req, res);
    if (!ctx) return;

    const body = (req.body || {}) as {
      schoolId?: string;
      studentId?: string;
      billingCadence?: 'daily' | 'weekly' | 'custom_days';
      daysCount?: number;
      weeksCount?: number;
      selectedFeeIds?: string[];
      includeAdmissionFee?: boolean;
      academicYearId?: string;
      termId?: string;
    };

    const schoolId = String(body.schoolId || '').trim();
    const studentId = String(body.studentId || '').trim();
    if (!schoolId || !studentId) {
      return res.status(400).json({ error: 'schoolId and studentId are required.' });
    }

    const [feeAuth, memberAccess] = await Promise.all([
      verifyFeeAuthority(ctx.adminClient, schoolId, ctx.user.id, ctx.isPlatformAdmin),
      verifySchoolMemberAccess(ctx.adminClient, schoolId, ctx.user.id, ctx.isPlatformAdmin),
    ]);
    if (!memberAccess.allowed && !ctx.isPlatformAdmin) {
      return res.status(403).json({ error: 'Active school membership required.' });
    }

    if (!feeAuth.allowed) {
      const linked = memberAccess.linkedStudentIds || [];
      if (!linked.includes(studentId)) {
        return res.status(403).json({ error: 'You may only generate fee invoices for your linked ward.' });
      }
    }

    const feeIds = Array.isArray(body.selectedFeeIds)
      ? body.selectedFeeIds.map(String).filter(Boolean)
      : [];
    if (feeIds.length === 0 && !body.includeAdmissionFee) {
      return res.status(400).json({ error: 'Select at least one fee item.' });
    }

    try {
      const [{ data: schRow }, { data: stuRow }, { data: feeRows }, { data: clsRows }] = await Promise.all([
        ctx.adminClient.from('schools').select('*').eq('id', schoolId).maybeSingle(),
        ctx.adminClient.from('students').select('id, data').eq('id', studentId).eq('school_id', schoolId).maybeSingle(),
        ctx.adminClient.from('fee_structures').select('id, data').eq('school_id', schoolId),
        ctx.adminClient.from('classes').select('id, data').eq('school_id', schoolId),
      ]);
      if (!schRow || !stuRow) {
        return res.status(404).json({ error: 'School or student record not found.' });
      }

      await ensureSegregatedCoaAccounts(ctx.adminClient, schoolId);

      const schData = (schRow.data && typeof schRow.data === 'object' ? schRow.data : {}) as Record<string, unknown>;
      const stuData = (stuRow.data && typeof stuRow.data === 'object' ? stuRow.data : {}) as Record<string, unknown>;
      const classMap = new Map<string, Record<string, unknown>>();
      (clsRows || []).forEach((c) => {
        const d = (c.data && typeof c.data === 'object' ? c.data : {}) as Record<string, unknown>;
        classMap.set(String(c.id), { ...d, id: String(c.id) });
      });

      const feeMap = new Map<string, Record<string, unknown>>();
      (feeRows || []).forEach((r) => {
        const d = (r.data && typeof r.data === 'object' ? r.data : {}) as Record<string, unknown>;
        feeMap.set(String(r.id), { ...d, id: String(r.id) });
      });

      const cadence = body.billingCadence === 'weekly' || body.billingCadence === 'custom_days' ? body.billingCadence : 'daily';
      const rawWeeks = Math.min(12, Math.max(1, Math.round(Number(body.weeksCount) || 1)));
      const rawCustomDays = Math.min(60, Math.max(1, Math.round(Number(body.daysCount) || 1)));

      const poolGroups: Record<ServerFeePool, { label: string; amount: number; category: string; feePool: ServerFeePool }[]> = {
        academic: [],
        bus: [],
        feeding: [],
      };
      let totalEffectiveDays = cadence === 'daily' ? 1 : cadence === 'custom_days' ? rawCustomDays : rawWeeks * 5;

      for (const fid of feeIds) {
        const f = feeMap.get(fid);
        if (!f) continue;
        if (
          !doesServerFeeApplyToStudent({
            fee: f,
            student: stuData,
            classMap,
            schoolType: String(schRow.school_type || ''),
          })
        ) {
          continue;
        }
        const unitAmount = roundMoney2(Number(f.amount || 0));
        if (unitAmount <= 0) continue;
        const cat = String(f.category || 'Tuition');
        const pool = resolveServerFeePool(cat, String(f.feePool || ''));
        const freq = String(f.billingFrequency || 'term');
        const daysPerWeek = Math.min(7, Math.max(1, Number(f.schoolDaysPerWeek || 5)));

        if (freq === 'daily') {
          const days =
            cadence === 'weekly'
              ? rawWeeks * daysPerWeek
              : cadence === 'custom_days'
                ? rawCustomDays
                : 1;
          totalEffectiveDays = days;
          const total = roundMoney2(unitAmount * days);
          const periodLabel =
            cadence === 'weekly'
              ? `${rawWeeks} wk${rawWeeks > 1 ? 's' : ''} (${days} school days)`
              : `${days} day${days > 1 ? 's' : ''}`;
          poolGroups[pool].push({
            label: `${String(f.name || cat)} — ${periodLabel}`,
            amount: total,
            category: cat,
            feePool: pool,
          });
        } else if (freq === 'weekly') {
          const wks = cadence === 'weekly' ? rawWeeks : 1;
          const total = roundMoney2(unitAmount * wks);
          poolGroups[pool].push({
            label: `${String(f.name || cat)} — ${wks} week${wks > 1 ? 's' : ''}`,
            amount: total,
            category: cat,
            feePool: pool,
          });
        } else {
          poolGroups[pool].push({
            label: String(f.name || cat),
            amount: unitAmount,
            category: cat,
            feePool: pool,
          });
        }
      }

      if (body.includeAdmissionFee && schData.admissionFeeEnabled !== false && Number(schData.admissionFeeAmount || 0) > 0) {
        const alreadyHasAdmission = feeIds.some((fid) => String(feeMap.get(fid)?.category || '') === 'Admission');
        if (!alreadyHasAdmission) {
          poolGroups.academic.push({
            label: 'Student Admission Fee',
            amount: roundMoney2(Number(schData.admissionFeeAmount)),
            category: 'Admission',
            feePool: 'academic',
          });
        }
      }

      const activePools = (['academic', 'bus', 'feeding'] as ServerFeePool[]).filter(
        (p) => poolGroups[p].length > 0
      );
      if (activePools.length === 0) {
        return res.status(400).json({ error: 'Selected fee items are not applicable to this student or have zero amount.' });
      }

      const nowIso = new Date().toISOString();
      const dueDate = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10);
      const createdInvoices: Record<string, unknown>[] = [];

      for (const pool of activePools) {
        const lineItems = poolGroups[pool];
        const subtotal = roundMoney2(lineItems.reduce((s, l) => s + l.amount, 0));
        const glMeta = getSegregatedLedgerAccounts(pool);
        const invId = genId('inv');
        const invoiceNumber = `${glMeta.invoicePrefix}-${Date.now().toString().slice(-6)}`;

        const invoiceData = {
          id: invId,
          schoolId,
          invoiceNumber,
          studentId,
          academicYearId: body.academicYearId || '',
          termId: body.termId || '',
          feePool: pool,
          billingMode: cadence === 'weekly' ? 'weekly' : 'daily',
          billingDaysCount: totalEffectiveDays,
          ...(cadence === 'weekly' ? { billingWeeksCount: rawWeeks } : {}),
          items: lineItems,
          subtotal,
          discount: 0,
          scholarship: 0,
          totalAmount: subtotal,
          paidAmount: 0,
          balance: subtotal,
          status: 'unpaid' as const,
          dueDate,
          createdAt: nowIso,
        };

        const { error: invErr } = await ctx.adminClient.from('invoices').insert({
          id: invId,
          school_id: schoolId,
          student_id: studentId,
          data: invoiceData,
        });
        if (invErr) throw invErr;

        const jrnId = genId('jrn');
        await ctx.adminClient.from('journal_entries').insert({
          id: jrnId,
          school_id: schoolId,
          data: {
            id: jrnId,
            schoolId,
            feePool: pool,
            entryNumber: `JRN-${Date.now().toString().slice(-6)}`,
            date: nowIso.slice(0, 10),
            description: `${glMeta.poolLabel} (${cadence}) ${invoiceNumber} for ${String(stuData.firstName || '')} ${String(stuData.lastName || '')}`.trim(),
            reference: invoiceNumber,
            lines: [
              { accountCode: glMeta.receivableCode, accountName: glMeta.receivableName, debit: subtotal, credit: 0 },
              { accountCode: glMeta.incomeCode, accountName: glMeta.incomeName, debit: 0, credit: subtotal },
            ],
            createdBy: ctx.user.email || 'parent_portal',
            createdAt: nowIso,
          },
        });

        await ctx.adminClient.from('audit_logs').insert({
          id: genId('aud'),
          school_id: schoolId,
          data: {
            userUid: ctx.user.id,
            userEmail: ctx.user.email || '',
            action: 'DAILY_WEEKLY_INVOICE_CREATED',
            entity: 'invoices',
            recordId: invId,
            summary: `Generated ${cadence} [${pool}] invoice ${invoiceNumber} (${subtotal}) for ${String(stuData.studentIdCode || studentId)}`,
          },
        });

        createdInvoices.push(invoiceData);
      }

      return res.json({ ok: true, invoice: createdInvoices[0], invoices: createdInvoices });
    } catch (err) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to generate fee invoice.',
      });
    }
  });

  // Parent / Student / Finance: Ensure or retrieve the student's current Termly Bill invoice (Class/Dept aware, Academic Pool only)
  app.post('/api/parent/ensure-termly-invoice', async (req, res) => {
    const ctx = await authenticateBearer(req, res);
    if (!ctx) return;

    const body = (req.body || {}) as {
      schoolId?: string;
      studentId?: string;
      academicYearId?: string;
      termId?: string;
    };
    const schoolId = String(body.schoolId || '').trim();
    const studentId = String(body.studentId || '').trim();
    if (!schoolId || !studentId) {
      return res.status(400).json({ error: 'schoolId and studentId are required.' });
    }

    const [feeAuth, memberAccess] = await Promise.all([
      verifyFeeAuthority(ctx.adminClient, schoolId, ctx.user.id, ctx.isPlatformAdmin),
      verifySchoolMemberAccess(ctx.adminClient, schoolId, ctx.user.id, ctx.isPlatformAdmin),
    ]);
    if (!memberAccess.allowed && !ctx.isPlatformAdmin) {
      return res.status(403).json({ error: 'Active school membership is required.' });
    }
    if (!feeAuth.allowed && !(memberAccess.linkedStudentIds || []).includes(studentId)) {
      return res.status(403).json({ error: 'You may only access Termly Bills belonging to your linked ward.' });
    }

    try {
      const [{ data: schRow }, { data: stuRow }, { data: feeRows }, { data: existingInvRows }, { data: clsRows }] = await Promise.all([
        ctx.adminClient.from('schools').select('*').eq('id', schoolId).maybeSingle(),
        ctx.adminClient.from('students').select('id, data').eq('id', studentId).eq('school_id', schoolId).maybeSingle(),
        ctx.adminClient.from('fee_structures').select('id, data').eq('school_id', schoolId),
        ctx.adminClient.from('invoices').select('id, data').eq('school_id', schoolId).eq('student_id', studentId),
        ctx.adminClient.from('classes').select('id, data').eq('school_id', schoolId),
      ]);
      if (!schRow || !stuRow) {
        return res.status(404).json({ error: 'School or student record not found.' });
      }

      const schData = (schRow.data && typeof schRow.data === 'object' ? schRow.data : {}) as Record<string, unknown>;
      const stuData = (stuRow.data && typeof stuRow.data === 'object' ? stuRow.data : {}) as Record<string, unknown>;
      const classMap = new Map<string, Record<string, unknown>>();
      (clsRows || []).forEach((c) => {
        const d = (c.data && typeof c.data === 'object' ? c.data : {}) as Record<string, unknown>;
        classMap.set(String(c.id), { ...d, id: String(c.id) });
      });

      const resolvedTermId = String(body.termId || schData.activeTermId || '').trim();
      const resolvedYearId = String(body.academicYearId || schData.activeAcademicYearId || '').trim();

      // Reuse open non-daily/non-weekly ACADEMIC invoice for the current term if present
      const existingTermly = (existingInvRows || []).find((r) => {
        const d = (r.data && typeof r.data === 'object' ? r.data : {}) as Record<string, unknown>;
        if (resolveServerInvoiceFeePool(d) !== 'academic') return false;
        const mode = String(d.billingMode || 'term');
        if (mode === 'daily' || mode === 'weekly') return false;
        if (resolvedTermId && String(d.termId || '') && String(d.termId || '') !== resolvedTermId) return false;
        return Number(d.balance || 0) > 0;
      });
      if (existingTermly) {
        const d = (existingTermly.data && typeof existingTermly.data === 'object' ? existingTermly.data : {}) as Record<string, unknown>;
        return res.json({ ok: true, reused: true, invoice: { ...d, id: String(existingTermly.id) } });
      }

      const termSchoolDays = Math.min(250, Math.max(1, Math.round(Number(schData.termSchoolDays || 60))));
      const allFees = (feeRows || []).map((r) => {
        const d = (r.data && typeof r.data === 'object' ? r.data : {}) as Record<string, unknown>;
        return { ...d, id: String(r.id) } as Record<string, unknown>;
      });

      const matching = allFees.filter((f) => {
        if (Number(f.amount || 0) <= 0) return false;
        if (resolveServerFeePool(String(f.category || ''), String(f.feePool || '')) !== 'academic') return false;
        if (
          !doesServerFeeApplyToStudent({
            fee: f,
            student: stuData,
            classMap,
            schoolType: String(schRow.school_type || ''),
          })
        ) {
          return false;
        }
        if (resolvedTermId && f.termId && String(f.termId) !== resolvedTermId) return false;
        return true;
      });

      if (matching.length === 0) {
        return res.status(400).json({ error: 'Academic School Fee Structure has not been configured for this class/department yet.' });
      }

      const lineItems = matching.map((f) => {
        const amt = roundMoney2(Number(f.amount || 0));
        const freq = String(f.billingFrequency || 'term');
        let termlyAmount = amt;
        if (freq === 'daily') termlyAmount = roundMoney2(amt * termSchoolDays);
        else if (freq === 'weekly') {
          const dpw = Math.min(7, Math.max(1, Number(f.schoolDaysPerWeek || 5)));
          termlyAmount = roundMoney2((amt / dpw) * termSchoolDays);
        }
        return {
          label: String(f.name || f.category || 'School Fee'),
          amount: termlyAmount,
          category: String(f.category || 'Tuition'),
          feePool: 'academic' as const,
        };
      });

      const subtotal = roundMoney2(lineItems.reduce((s, l) => s + l.amount, 0));
      const invId = genId('inv');
      const invoiceNumber = `INV-${Date.now().toString().slice(-6)}`;
      const nowIso = new Date().toISOString();
      const dueDate = new Date(Date.now() + 21 * 86400000).toISOString().slice(0, 10);

      const invoiceData = {
        id: invId,
        schoolId,
        invoiceNumber,
        studentId,
        academicYearId: resolvedYearId,
        termId: resolvedTermId,
        feePool: 'academic' as const,
        billingMode: 'term' as const,
        items: lineItems,
        subtotal,
        discount: 0,
        scholarship: 0,
        totalAmount: subtotal,
        paidAmount: 0,
        balance: subtotal,
        status: 'unpaid' as const,
        dueDate,
        createdAt: nowIso,
      };

      const { error: invErr } = await ctx.adminClient.from('invoices').insert({
        id: invId,
        school_id: schoolId,
        student_id: studentId,
        data: invoiceData,
      });
      if (invErr) throw invErr;

      const jrnId = genId('jrn');
      await ctx.adminClient.from('journal_entries').insert({
        id: jrnId,
        school_id: schoolId,
        data: {
          id: jrnId,
          schoolId,
          feePool: 'academic',
          entryNumber: `JRN-${Date.now().toString().slice(-6)}`,
          date: nowIso.slice(0, 10),
          description: `Termly bill ${invoiceNumber} for ${String(stuData.firstName || '')} ${String(stuData.lastName || '')}`.trim(),
          reference: invoiceNumber,
          lines: [
            { accountCode: '1200', accountName: 'Accounts Receivable (Student Fees)', debit: subtotal, credit: 0 },
            { accountCode: '4010', accountName: 'Tuition & Academic Fee Income', debit: 0, credit: subtotal },
          ],
          createdBy: ctx.user.email || 'parent_portal',
          createdAt: nowIso,
        },
      });

      return res.json({ ok: true, reused: false, invoice: invoiceData });
    } catch (err) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to prepare termly bill invoice.',
      });
    }
  });

  // Parent / Student: Record pending gateway fee payment row safely via server validation
  app.post('/api/parent/record-fee-payment', async (req, res) => {
    const ctx = await authenticateBearer(req, res);
    if (!ctx) return;

    const body = (req.body || {}) as {
      schoolId?: string;
      invoiceId?: string;
      studentId?: string;
      amount?: number;
      method?: string;
      reference?: string;
      providerReference?: string;
      checkoutUrl?: string;
      gatewayReason?: string;
      idempotencyKey?: string;
    };

    const schoolId = String(body.schoolId || '').trim();
    const invoiceId = String(body.invoiceId || '').trim();
    const studentId = String(body.studentId || '').trim();
    const amount = roundMoney2(Number(body.amount || 0));
    const reference = String(body.reference || '').trim().slice(0, 80);
    const idempotencyKey = String(body.idempotencyKey || `idem_${invoiceId}_${reference}`).trim();

    if (!schoolId || !invoiceId || !studentId || !Number.isFinite(amount) || amount <= 0 || amount > 1000000 || !reference) {
      return res.status(400).json({ error: 'schoolId, invoiceId, studentId, positive amount, and reference are required.' });
    }

    const [feeAuth, memberAccess] = await Promise.all([
      verifyFeeAuthority(ctx.adminClient, schoolId, ctx.user.id, ctx.isPlatformAdmin),
      verifySchoolMemberAccess(ctx.adminClient, schoolId, ctx.user.id, ctx.isPlatformAdmin),
    ]);
    if (!memberAccess.allowed && !ctx.isPlatformAdmin) {
      return res.status(403).json({ error: 'Active school membership is required.' });
    }
    if (!feeAuth.allowed && !(memberAccess.linkedStudentIds || []).includes(studentId)) {
      return res.status(403).json({ error: 'You may only pay fee invoices belonging to your linked ward.' });
    }

    try {
      const [{ data: invRow }, { data: existingPays }] = await Promise.all([
        ctx.adminClient
          .from('invoices')
          .select('id, student_id, data')
          .eq('id', invoiceId)
          .eq('school_id', schoolId)
          .maybeSingle(),
        ctx.adminClient.from('payments').select('id, data').eq('school_id', schoolId),
      ]);
      if (!invRow) return res.status(404).json({ error: 'Target invoice not found.' });
      const invData = (invRow.data && typeof invRow.data === 'object' ? invRow.data : {}) as Record<string, unknown>;
      if (String(invRow.student_id || invData.studentId || '') !== studentId) {
        return res.status(403).json({ error: 'Invoice does not belong to the selected student.' });
      }
      const dup = (existingPays || []).some(
        (r) => String(((r.data || {}) as Record<string, unknown>).idempotencyKey || '') === idempotencyKey
      );
      if (dup) {
        return res.status(409).json({ error: 'Duplicate payment reference detected.' });
      }

      const feePool = resolveServerInvoiceFeePool(invData);
      const payId = genId('pay');
      const nowIso = new Date().toISOString();
      const paymentData = {
        id: payId,
        schoolId,
        reference,
        idempotencyKey,
        invoiceId,
        studentId,
        feePool,
        amount,
        method: String(body.method || 'MTN Mobile Money'),
        status: 'pending' as const,
        receivedBy: ctx.user.email || 'Parent Portal',
        paidAt: nowIso,
        ...(body.providerReference ? { providerReference: String(body.providerReference) } : {}),
        ...(body.checkoutUrl ? { checkoutUrl: String(body.checkoutUrl) } : {}),
        ...(body.gatewayReason ? { gatewayReason: String(body.gatewayReason) } : {}),
      };

      const { error: payErr } = await ctx.adminClient.from('payments').insert({
        id: payId,
        school_id: schoolId,
        student_id: studentId,
        reference,
        data: paymentData,
      });
      if (payErr) throw payErr;

      return res.json({ ok: true, payment: paymentData });
    } catch (err) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to record pending payment.',
      });
    }
  });

  // Helper to resolve HH:mm -> minutes since midnight & late evaluation
  const evaluateClockStatus = (
    clockTimeHHmm: string,
    workStartTime: string,
    graceMinutes: number
  ): 'present' | 'late' => {
    const parseMins = (t: string, fallback: number) => {
      const m = String(t || '').match(/^(\d{1,2}):(\d{2})/);
      if (!m) return fallback;
      return Number(m[1]) * 60 + Number(m[2]);
    };
    const actualMins = parseMins(clockTimeHHmm, 7 * 60 + 30);
    const startMins = parseMins(workStartTime, 7 * 60 + 30);
    return actualMins > startMins + Math.max(0, graceMinutes) ? 'late' : 'present';
  };

  // HR & Staff: Get Clock Timer / Biometric Terminal Configuration & Today's Self Clock Status
  app.get('/api/hr/biometric-config/:schoolId', async (req, res) => {
    const ctx = await authenticateBearer(req, res);
    if (!ctx) return;

    const schoolId = String(req.params.schoolId || '').trim();
    if (!schoolId) return res.status(400).json({ error: 'schoolId is required.' });

    const [isAdminUser, memberAccess] = await Promise.all([
      verifySchoolAdminAccess(ctx.adminClient, schoolId, ctx.user.id, ctx.isPlatformAdmin),
      verifySchoolMemberAccess(ctx.adminClient, schoolId, ctx.user.id, ctx.isPlatformAdmin),
    ]);
    if (!memberAccess.allowed && !ctx.isPlatformAdmin) {
      return res.status(403).json({ error: 'Active school membership required.' });
    }
    if (!isAdminUser && ['Parent', 'Student'].includes(String(memberAccess.role || ''))) {
      return res.status(403).json({ error: 'Staff membership required.' });
    }

    const isHrOrAdmin =
      isAdminUser || String(memberAccess.role || '') === 'Human Resource Manager';

    try {
      const [{ data: schRow }, { data: empRows }, { data: attRows }] = await Promise.all([
        ctx.adminClient.from('schools').select('*').eq('id', schoolId).maybeSingle(),
        ctx.adminClient.from('employees').select('id, email, data').eq('school_id', schoolId),
        ctx.adminClient
          .from('attendance')
          .select('id, target_id, attendance_type, data, created_at')
          .eq('school_id', schoolId)
          .eq('attendance_type', 'staff'),
      ]);
      if (!schRow) return res.status(404).json({ error: 'School not found.' });

      const schData = (schRow.data && typeof schRow.data === 'object' ? schRow.data : {}) as Record<string, unknown>;
      const callerEmail = String(ctx.user.email || '').trim().toLowerCase();
      const mappedEmps = (empRows || []).map((e) => {
        const d = (e.data && typeof e.data === 'object' ? e.data : {}) as Record<string, unknown>;
        return { ...d, id: String(e.id), email: String(e.email || d.email || '') } as Record<string, unknown>;
      });
      const myEmp =
        (memberAccess.employeeId ? mappedEmps.find((e) => String(e.id) === memberAccess.employeeId) : undefined) ||
        (callerEmail ? mappedEmps.find((e) => String(e.email || '').trim().toLowerCase() === callerEmail) : undefined) ||
        null;

      const todayStr = new Date().toISOString().slice(0, 10);
      const myTodayRecord = myEmp
        ? (attRows || [])
            .map(
              (r) =>
                ({
                  ...((r.data || {}) as Record<string, unknown>),
                  id: String(r.id),
                }) as Record<string, unknown>
            )
            .find((a) => String(a.targetId || '') === String(myEmp.id) && String(a.date || '') === todayStr) || null
        : null;

      const bioCfg = (schData.biometricTerminalConfig && typeof schData.biometricTerminalConfig === 'object'
        ? schData.biometricTerminalConfig
        : {}) as Record<string, unknown>;
      const webhookEndpoint = `${getSafeOrigin(req)}/api/biometric/webhook/${encodeURIComponent(schoolId)}`;

      return res.json({
        ok: true,
        workStartTime: String(schData.workStartTime || '07:30'),
        lateGraceMinutes: Number(schData.lateGraceMinutes ?? 15),
        expectedWorkDaysPerMonth: Number(schData.expectedWorkDaysPerMonth ?? 22),
        myEmployee: myEmp,
        myTodayRecord,
        ...(isHrOrAdmin
          ? {
              biometricTerminalConfig: {
                enabled: Boolean(bioCfg.enabled ?? true),
                terminalName: String(bioCfg.terminalName || 'Main Staff Gate Terminal'),
                deviceType: String(bioCfg.deviceType || 'ZKTeco / Hikvision / Generic REST Clock'),
                webhookEndpoint,
                keyPreview: bioCfg.keyPreview ? String(bioCfg.keyPreview) : '',
                hasKey: Boolean(schData.biometricSecretHash),
                lastSyncAt: bioCfg.lastSyncAt ? String(bioCfg.lastSyncAt) : undefined,
                lastSyncSummary: bioCfg.lastSyncSummary ? String(bioCfg.lastSyncSummary) : undefined,
                updatedAt: bioCfg.updatedAt ? String(bioCfg.updatedAt) : undefined,
              },
            }
          : {}),
      });
    } catch (err) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to load clock timer settings.',
      });
    }
  });

  // Admin / HR Manager: Save Work Start / Grace Rules & Generate/Rotate Biometric Terminal Secret Key
  app.post('/api/hr/biometric-config/:schoolId', async (req, res) => {
    const ctx = await authenticateBearer(req, res);
    if (!ctx) return;

    const schoolId = String(req.params.schoolId || '').trim();
    if (!schoolId) return res.status(400).json({ error: 'schoolId is required.' });

    const [isAdminUser, memberAccess] = await Promise.all([
      verifySchoolAdminAccess(ctx.adminClient, schoolId, ctx.user.id, ctx.isPlatformAdmin),
      verifySchoolMemberAccess(ctx.adminClient, schoolId, ctx.user.id, ctx.isPlatformAdmin),
    ]);
    const isHrOrAdmin =
      isAdminUser || (memberAccess.allowed && String(memberAccess.role || '') === 'Human Resource Manager');
    if (!isHrOrAdmin) {
      return res.status(403).json({
        error: 'Only School Administrators or Human Resource Managers may configure biometric attendance links.',
      });
    }

    const body = (req.body || {}) as {
      workStartTime?: string;
      lateGraceMinutes?: number;
      expectedWorkDaysPerMonth?: number;
      enabled?: boolean;
      terminalName?: string;
      deviceType?: string;
      rotateKey?: boolean;
    };

    try {
      const { data: schRow, error: schErr } = await ctx.adminClient
        .from('schools')
        .select('*')
        .eq('id', schoolId)
        .maybeSingle();
      if (schErr) throw schErr;
      if (!schRow) return res.status(404).json({ error: 'School not found.' });

      const prevData = (schRow.data && typeof schRow.data === 'object' ? schRow.data : {}) as Record<string, unknown>;
      const prevBio = (prevData.biometricTerminalConfig && typeof prevData.biometricTerminalConfig === 'object'
        ? prevData.biometricTerminalConfig
        : {}) as Record<string, unknown>;
      const nowIso = new Date().toISOString();

      const validTime =
        typeof body.workStartTime === 'string' && /^\d{2}:\d{2}$/.test(body.workStartTime.trim())
          ? body.workStartTime.trim()
          : String(prevData.workStartTime || '07:30');
      const graceMins =
        body.lateGraceMinutes !== undefined
          ? Math.min(180, Math.max(0, Math.round(Number(body.lateGraceMinutes) || 0)))
          : Number(prevData.lateGraceMinutes ?? 15);
      const expectedDays =
        body.expectedWorkDaysPerMonth !== undefined
          ? Math.min(31, Math.max(1, Math.round(Number(body.expectedWorkDaysPerMonth) || 22)))
          : Number(prevData.expectedWorkDaysPerMonth ?? 22);

      let generatedDeviceKey: string | undefined;
      let nextSecretHash = prevData.biometricSecretHash ? String(prevData.biometricSecretHash) : '';
      let nextKeyPreview = prevBio.keyPreview ? String(prevBio.keyPreview) : '';

      if (body.rotateKey || !nextSecretHash) {
        generatedDeviceKey = `bio_${crypto.randomBytes(20).toString('hex')}`;
        nextSecretHash = crypto.createHash('sha256').update(generatedDeviceKey).digest('hex');
        nextKeyPreview = `${generatedDeviceKey.slice(0, 8)}••••••••${generatedDeviceKey.slice(-4)}`;
      }

      const webhookEndpoint = `${getSafeOrigin(req)}/api/biometric/webhook/${encodeURIComponent(schoolId)}`;
      const nextBioConfig = {
        ...prevBio,
        enabled: typeof body.enabled === 'boolean' ? body.enabled : Boolean(prevBio.enabled ?? true),
        terminalName:
          typeof body.terminalName === 'string' && body.terminalName.trim()
            ? body.terminalName.trim().slice(0, 80)
            : String(prevBio.terminalName || 'Main Staff Gate Terminal'),
        deviceType:
          typeof body.deviceType === 'string' && body.deviceType.trim()
            ? body.deviceType.trim().slice(0, 80)
            : String(prevBio.deviceType || 'ZKTeco / Hikvision / Generic REST Clock'),
        webhookEndpoint,
        keyPreview: nextKeyPreview,
        updatedAt: nowIso,
      };

      const updatedData: Record<string, unknown> = {
        ...prevData,
        workStartTime: validTime,
        lateGraceMinutes: graceMins,
        expectedWorkDaysPerMonth: expectedDays,
        biometricSecretHash: nextSecretHash,
        biometricTerminalConfig: nextBioConfig,
        updatedAt: nowIso,
      };

      const { error: updErr } = await ctx.adminClient
        .from('schools')
        .update({ data: updatedData, updated_at: nowIso })
        .eq('id', schoolId);
      if (updErr) throw updErr;

      await ctx.adminClient.from('audit_logs').insert({
        id: genId('aud'),
        school_id: schoolId,
        data: {
          userUid: ctx.user.id,
          userEmail: ctx.user.email || '',
          action: 'BIOMETRIC_TERMINAL_CONFIGURED',
          entity: 'schools',
          recordId: schoolId,
          summary: `Updated Clock Timer rules (Start ${validTime}, Grace ${graceMins}m)${generatedDeviceKey ? ' and rotated terminal key' : ''}`,
        },
      });

      const { data: freshRow } = await ctx.adminClient
        .from('schools')
        .select('*')
        .eq('id', schoolId)
        .maybeSingle();

      return res.json({
        ok: true,
        school: freshRow ? mapSchoolRowToModel(freshRow as Record<string, unknown>) : undefined,
        biometricTerminalConfig: {
          ...nextBioConfig,
          hasKey: true,
        },
        ...(generatedDeviceKey ? { generatedDeviceKey } : {}),
      });
    } catch (err) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to save biometric terminal configuration.',
      });
    }
  });

  // Live Staff Clock Timer Punch (Browser Clock-In / Clock-Out directly into HR Attendance)
  app.post('/api/hr/clock-punch', async (req, res) => {
    const ctx = await authenticateBearer(req, res);
    if (!ctx) return;

    const body = (req.body || {}) as {
      schoolId?: string;
      employeeId?: string;
      action?: 'clock_in' | 'clock_out';
      clockSource?: 'clock_timer' | 'biometric_terminal';
      reason?: string;
    };

    const schoolId = String(body.schoolId || '').trim();
    if (!schoolId) return res.status(400).json({ error: 'schoolId is required.' });

    const [isAdminUser, memberAccess] = await Promise.all([
      verifySchoolAdminAccess(ctx.adminClient, schoolId, ctx.user.id, ctx.isPlatformAdmin),
      verifySchoolMemberAccess(ctx.adminClient, schoolId, ctx.user.id, ctx.isPlatformAdmin),
    ]);
    if (!memberAccess.allowed && !ctx.isPlatformAdmin) {
      return res.status(403).json({ error: 'Active school membership required.' });
    }
    if (!isAdminUser && ['Parent', 'Student'].includes(String(memberAccess.role || ''))) {
      return res.status(403).json({ error: 'Only school staff members may clock in.' });
    }

    const isHrOrAdmin =
      isAdminUser || String(memberAccess.role || '') === 'Human Resource Manager';

    try {
      const [{ data: schRow }, { data: empRows }] = await Promise.all([
        ctx.adminClient.from('schools').select('*').eq('id', schoolId).maybeSingle(),
        ctx.adminClient.from('employees').select('id, email, data').eq('school_id', schoolId),
      ]);
      if (!schRow) return res.status(404).json({ error: 'School not found.' });

      const schData = (schRow.data && typeof schRow.data === 'object' ? schRow.data : {}) as Record<string, unknown>;
      const workStartTime = String(schData.workStartTime || '07:30');
      const lateGraceMinutes = Number(schData.lateGraceMinutes ?? 15);

      const mappedEmps = (empRows || []).map((e) => {
        const d = (e.data && typeof e.data === 'object' ? e.data : {}) as Record<string, unknown>;
        return { ...d, id: String(e.id), email: String(e.email || d.email || '') } as Record<string, unknown>;
      });

      const callerEmail = String(ctx.user.email || '').trim().toLowerCase();
      let targetEmp: Record<string, unknown> | undefined;
      if (isHrOrAdmin && body.employeeId) {
        targetEmp = mappedEmps.find((e) => String(e.id) === String(body.employeeId));
      } else {
        targetEmp =
          (memberAccess.employeeId ? mappedEmps.find((e) => String(e.id) === memberAccess.employeeId) : undefined) ||
          (callerEmail ? mappedEmps.find((e) => String(e.email || '').trim().toLowerCase() === callerEmail) : undefined);
      }

      if (!targetEmp) {
        return res.status(404).json({
          error: 'No matching active staff payroll profile found for this user.',
        });
      }

      const targetId = String(targetEmp.id);
      const targetName = String(targetEmp.fullName || 'Staff Member');
      const now = new Date();
      const todayStr = now.toISOString().slice(0, 10);
      const nowHHmm = now.toTimeString().slice(0, 5);
      const punchAction = body.action === 'clock_out' ? 'clock_out' : 'clock_in';
      const source = body.clockSource === 'biometric_terminal' ? 'biometric_terminal' : 'clock_timer';

      const { data: existingRows } = await ctx.adminClient
        .from('attendance')
        .select('id, data')
        .eq('school_id', schoolId)
        .eq('attendance_type', 'staff')
        .eq('target_id', targetId);

      const todayRow = (existingRows || []).find(
        (r) => String(((r.data || {}) as Record<string, unknown>).date || '') === todayStr
      );

      if (todayRow) {
        const prev = (todayRow.data && typeof todayRow.data === 'object' ? todayRow.data : {}) as Record<string, unknown>;
        const nextRecord = {
          ...prev,
          id: String(todayRow.id),
          schoolId,
          type: 'staff',
          targetId,
          targetName,
          date: todayStr,
          session: 'Full Day',
          clockInTime: punchAction === 'clock_in' ? (prev.clockInTime ? String(prev.clockInTime) : nowHHmm) : String(prev.clockInTime || nowHHmm),
          ...(punchAction === 'clock_out' ? { clockOutTime: nowHHmm } : {}),
          status:
            punchAction === 'clock_in' && !prev.clockInTime
              ? evaluateClockStatus(nowHHmm, workStartTime, lateGraceMinutes)
              : String(prev.status || evaluateClockStatus(String(prev.clockInTime || nowHHmm), workStartTime, lateGraceMinutes)),
          clockSource: source,
          ...(body.reason ? { reason: String(body.reason).slice(0, 200) } : {}),
        };
        await ctx.adminClient
          .from('attendance')
          .update({ data: nextRecord, updated_at: now.toISOString() })
          .eq('id', String(todayRow.id))
          .eq('school_id', schoolId);
        return res.json({ ok: true, record: nextRecord });
      }

      const attId = genId('att');
      const status = evaluateClockStatus(nowHHmm, workStartTime, lateGraceMinutes);
      const newRecord = {
        id: attId,
        schoolId,
        type: 'staff' as const,
        targetId,
        targetName,
        date: todayStr,
        session: 'Full Day' as const,
        status,
        clockInTime: nowHHmm,
        ...(punchAction === 'clock_out' ? { clockOutTime: nowHHmm } : {}),
        clockSource: source,
        ...(body.reason ? { reason: String(body.reason).slice(0, 200) } : {}),
      };
      await ctx.adminClient.from('attendance').insert({
        id: attId,
        school_id: schoolId,
        target_id: targetId,
        attendance_type: 'staff',
        data: newRecord,
      });

      return res.json({ ok: true, record: newRecord });
    } catch (err) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to record clock punch.',
      });
    }
  });

  // External Office Time Clock / Biometric Terminal Webhook (ZKTeco, Hikvision, Anviz, REST Push)
  const bioWebhookBuckets = new Map<string, { count: number; resetAt: number }>();
  app.post('/api/biometric/webhook/:schoolId', async (req, res) => {
    const schoolId = String(req.params.schoolId || '').trim();
    if (!schoolId) return res.status(400).json({ error: 'schoolId is required.' });

    const ip = req.ip || 'unknown';
    const rateKey = `bio:${schoolId}:${ip}`;
    const nowMs = Date.now();
    const bkt = bioWebhookBuckets.get(rateKey);
    if (!bkt || bkt.resetAt <= nowMs) {
      bioWebhookBuckets.set(rateKey, { count: 1, resetAt: nowMs + 60_000 });
    } else if (bkt.count >= 120) {
      return res.status(429).json({ error: 'Too many terminal punch requests.' });
    } else {
      bkt.count += 1;
    }

    const adminRes = getSupabaseAdminClient();
    if (!adminRes.ok || !adminRes.client) {
      return res.status(412).json({ error: adminRes.error || 'Supabase server not configured.' });
    }

    const headerKey =
      (typeof req.headers['x-device-key'] === 'string' ? req.headers['x-device-key'].trim() : '') ||
      (typeof req.headers.authorization === 'string' && req.headers.authorization.startsWith('Bearer ')
        ? req.headers.authorization.slice(7).trim()
        : '');

    if (!headerKey) {
      return res.status(401).json({ error: 'X-Device-Key or Bearer terminal secret key is required.' });
    }

    try {
      const { data: schRow, error: schErr } = await adminRes.client
        .from('schools')
        .select('*')
        .eq('id', schoolId)
        .maybeSingle();
      if (schErr) throw schErr;
      if (!schRow) return res.status(404).json({ error: 'School not found.' });

      const schData = (schRow.data && typeof schRow.data === 'object' ? schRow.data : {}) as Record<string, unknown>;
      const storedHash = schData.biometricSecretHash ? String(schData.biometricSecretHash) : '';
      const bioCfg = (schData.biometricTerminalConfig && typeof schData.biometricTerminalConfig === 'object'
        ? schData.biometricTerminalConfig
        : {}) as Record<string, unknown>;

      if (!storedHash) {
        return res.status(403).json({ error: 'Biometric terminal key has not been generated for this school yet.' });
      }
      if (bioCfg.enabled === false) {
        return res.status(403).json({ error: 'Biometric terminal link is currently disabled by school HR.' });
      }

      const incomingHash = crypto.createHash('sha256').update(headerKey).digest('hex');
      const a = Buffer.from(storedHash, 'utf8');
      const b = Buffer.from(incomingHash, 'utf8');
      if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
        return res.status(401).json({ error: 'Invalid biometric terminal device key.' });
      }

      const body = (req.body || {}) as {
        employeeCode?: string;
        biometricUserId?: string;
        email?: string;
        phone?: string;
        timestamp?: string;
        eventType?: 'clock_in' | 'clock_out' | 'auto';
        deviceId?: string;
      };

      const { data: empRows, error: empErr } = await adminRes.client
        .from('employees')
        .select('id, email, data')
        .eq('school_id', schoolId);
      if (empErr) throw empErr;

      const lookupCode = String(body.employeeCode || body.biometricUserId || '').trim().toLowerCase();
      const lookupEmail = String(body.email || '').trim().toLowerCase();
      const lookupPhone = String(body.phone || '').replace(/[^0-9]/g, '');

      const matchedEmpRow = (empRows || []).find((e) => {
        const d = (e.data && typeof e.data === 'object' ? e.data : {}) as Record<string, unknown>;
        const code = String(d.employeeCode || '').trim().toLowerCase();
        const empEmail = String(e.email || d.email || '').trim().toLowerCase();
        const empPhone = String(d.phone || '').replace(/[^0-9]/g, '');
        if (lookupCode && (code === lookupCode || String(e.id).toLowerCase() === lookupCode)) return true;
        if (lookupEmail && empEmail === lookupEmail) return true;
        if (lookupPhone && empPhone && empPhone.endsWith(lookupPhone.slice(-9))) return true;
        return false;
      });

      if (!matchedEmpRow) {
        return res.status(404).json({
          error: 'Employee not matched. Pass employeeCode, biometricUserId, email, or phone.',
        });
      }

      const empData = (matchedEmpRow.data && typeof matchedEmpRow.data === 'object'
        ? matchedEmpRow.data
        : {}) as Record<string, unknown>;
      const targetId = String(matchedEmpRow.id);
      const targetName = String(empData.fullName || 'Staff Member');
      const parsedDate = body.timestamp ? new Date(body.timestamp) : new Date();
      const validDate = Number.isNaN(parsedDate.getTime()) ? new Date() : parsedDate;
      const dateStr = validDate.toISOString().slice(0, 10);
      const timeHHmm = validDate.toTimeString().slice(0, 5);
      const workStartTime = String(schData.workStartTime || '07:30');
      const lateGraceMinutes = Number(schData.lateGraceMinutes ?? 15);
      const deviceLabel = String(body.deviceId || bioCfg.terminalName || 'Biometric Terminal').slice(0, 64);

      const { data: existingRows } = await adminRes.client
        .from('attendance')
        .select('id, data')
        .eq('school_id', schoolId)
        .eq('attendance_type', 'staff')
        .eq('target_id', targetId);

      const dayRow = (existingRows || []).find(
        (r) => String(((r.data || {}) as Record<string, unknown>).date || '') === dateStr
      );

      let savedRecord: Record<string, unknown>;
      const nowIso = new Date().toISOString();

      if (dayRow) {
        const prev = (dayRow.data && typeof dayRow.data === 'object' ? dayRow.data : {}) as Record<string, unknown>;
        const ev = body.eventType === 'clock_in' ? 'clock_in' : 'clock_out';
        savedRecord = {
          ...prev,
          id: String(dayRow.id),
          schoolId,
          type: 'staff',
          targetId,
          targetName,
          date: dateStr,
          session: 'Full Day',
          clockInTime: prev.clockInTime ? String(prev.clockInTime) : timeHHmm,
          ...(ev === 'clock_out' || prev.clockInTime ? { clockOutTime: timeHHmm } : {}),
          status: String(prev.status || evaluateClockStatus(timeHHmm, workStartTime, lateGraceMinutes)),
          clockSource: 'biometric_terminal',
          deviceId: deviceLabel,
        };
        await adminRes.client
          .from('attendance')
          .update({ data: savedRecord, updated_at: nowIso })
          .eq('id', String(dayRow.id))
          .eq('school_id', schoolId);
      } else {
        const attId = genId('att');
        const status = evaluateClockStatus(timeHHmm, workStartTime, lateGraceMinutes);
        savedRecord = {
          id: attId,
          schoolId,
          type: 'staff',
          targetId,
          targetName,
          date: dateStr,
          session: 'Full Day',
          status,
          clockInTime: timeHHmm,
          clockSource: 'biometric_terminal',
          deviceId: deviceLabel,
        };
        await adminRes.client.from('attendance').insert({
          id: attId,
          school_id: schoolId,
          target_id: targetId,
          attendance_type: 'staff',
          data: savedRecord,
        });
      }

      // Record latest terminal heartbeat
      await adminRes.client
        .from('schools')
        .update({
          data: {
            ...schData,
            biometricTerminalConfig: {
              ...bioCfg,
              lastSyncAt: nowIso,
              lastSyncSummary: `${targetName} (${String(savedRecord.status)}) at ${timeHHmm} via ${deviceLabel}`,
            },
          },
          updated_at: nowIso,
        })
        .eq('id', schoolId);

      return res.json({ ok: true, record: savedRecord });
    } catch (err) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to process biometric terminal punch.',
      });
    }
  });

  // ============================================================
  // BASIC SCHOOL DEPARTMENTS & DEPARTMENTAL TIMETABLE ROUTES
  // ============================================================

  function inferServerClassDept(className: string, schoolType?: string): string {
    const norm = String(className || '').trim().toLowerCase();
    if (/creche|nursery|kg\s*\d*|kindergarten|pre[- ]?school|playgroup|daycare|reception/.test(norm)) {
      return 'Pre School';
    }
    if (/\b(?:basic|primary|pry|grade|class|year|bs|b|p)\s*[123]\b/.test(norm) || /^(?:b|p)[123]$/.test(norm)) {
      return 'Lower Primary';
    }
    if (/\b(?:basic|primary|pry|grade|class|year|bs|b|p)\s*[456]\b/.test(norm) || /^(?:b|p)[456]$/.test(norm)) {
      return 'Upper Primary';
    }
    if (/jhs|junior\s*high|jss|\b(?:basic|bs|b)\s*[789]\b/.test(norm) || /^(?:jhs|b)[123789]$/.test(norm)) {
      return 'Junior High';
    }
    if (schoolType === 'Basic School' || schoolType === 'Primary School') return 'Lower Primary';
    if (schoolType === 'Nursery and Kindergarten') return 'Pre School';
    return 'General Studies';
  }

  function normServerDept(raw?: string): string {
    const original = String(raw || '').trim();
    const c = original.toLowerCase().replace(/\s+/g, ' ');
    if (!c) return '';
    if (/^(pre[- ]?school|preschool|kindergarten|nursery|creche|early childhood)$/.test(c)) return 'Pre School';
    if (/^(lower\s*primary|lp)$/.test(c)) return 'Lower Primary';
    if (/^(upper\s*primary|up)$/.test(c)) return 'Upper Primary';
    if (/^(junior\s*high|junior\s*high\s*school|jhs|junior\s*secondary|jss)$/.test(c)) return 'Junior High';
    return original;
  }

  async function canManageDepartmentTimetable(params: {
    adminClient: SupabaseClient;
    schoolId: string;
    uid: string;
    userEmail: string;
    isPlatformAdmin: boolean;
    targetDepartment: string;
  }): Promise<{ allowed: boolean; isAdmin: boolean; role?: string }> {
    const { adminClient, schoolId, uid, userEmail, isPlatformAdmin, targetDepartment } = params;
    const isAdmin = await verifySchoolAdminAccess(adminClient, schoolId, uid, isPlatformAdmin);
    if (isAdmin) return { allowed: true, isAdmin: true, role: 'Administrator' };

    const access = await verifySchoolMemberAccess(adminClient, schoolId, uid, isPlatformAdmin);
    if (!access.allowed) return { allowed: false, isAdmin: false };
    if (access.role === 'Examination Officer') {
      return { allowed: true, isAdmin: false, role: access.role };
    }

    const { data: schRow } = await adminClient
      .from('schools')
      .select('data')
      .eq('id', schoolId)
      .maybeSingle();
    const schData = (schRow?.data && typeof schRow.data === 'object' ? schRow.data : {}) as Record<string, unknown>;
    const depts = Array.isArray(schData.academicDepartments)
      ? (schData.academicDepartments as Record<string, unknown>[])
      : [];

    const emailLower = userEmail.trim().toLowerCase();
    const targetNorm = normServerDept(targetDepartment).toLowerCase();

    const matchedDept = depts.find((d) => {
      const dName = normServerDept(String(d.name || '')).toLowerCase();
      if (!targetNorm || dName !== targetNorm) return false;
      if (access.employeeId && String(d.headEmployeeId || '') === access.employeeId) return true;
      if (emailLower && String(d.headEmail || '').trim().toLowerCase() === emailLower) return true;
      return false;
    });

    if (matchedDept) {
      return { allowed: true, isAdmin: false, role: 'Departmental Head' };
    }

    // Fallback: explicit Departmental Head role matching employee record's department
    if (access.role === 'Departmental Head' && access.employeeId) {
      const { data: empRow } = await adminClient
        .from('employees')
        .select('data')
        .eq('school_id', schoolId)
        .eq('id', access.employeeId)
        .maybeSingle();
      const empData = (empRow?.data && typeof empRow.data === 'object' ? empRow.data : {}) as Record<string, unknown>;
      const empDept = normServerDept(String(empData.department || '')).toLowerCase();
      if (targetNorm && empDept === targetNorm) {
        return { allowed: true, isAdmin: false, role: 'Departmental Head' };
      }
    }

    return { allowed: false, isAdmin: false, role: access.role };
  }

  app.put('/api/schools/:schoolId/departments', async (req, res) => {
    const schoolId = String(req.params.schoolId || '').trim();
    if (!schoolId) return res.status(400).json({ error: 'schoolId is required.' });

    const ctx = await authenticateBearer(req, res);
    if (!ctx) return;
    const isAdmin = await verifySchoolAdminAccess(ctx.adminClient, schoolId, ctx.user.id, ctx.isPlatformAdmin);
    if (!isAdmin) {
      return res.status(403).json({ error: 'Only School Administrators can configure departments and Departmental Heads.' });
    }

    const body = (req.body || {}) as {
      academicDepartments?: {
        id?: string;
        name: string;
        shortCode?: string;
        description?: string;
        headEmployeeId?: string;
        order?: number;
        teachingMode?: string;
        timetablePeriods?: Array<{
          id?: string;
          label?: string;
          startTime?: string;
          endTime?: string;
          isBreak?: boolean;
        }>;
      }[];
      classDepartments?: Record<string, string>;
    };

    const VALID_TEACHING_MODES = new Set(['class_teacher', 'subject_based', 'hybrid']);
    const sanitizeTimetablePeriods = (rawPeriods: unknown) => {
      if (!Array.isArray(rawPeriods)) return undefined;
      const cleaned = rawPeriods
        .filter((p) => p && typeof p === 'object')
        .slice(0, 20)
        .map((p, idx) => {
          const item = p as Record<string, unknown>;
          const startTime = String(item.startTime || '').trim();
          const endTime = String(item.endTime || '').trim();
          const label = String(item.label || '').trim().slice(0, 60) || `Period ${idx + 1}`;
          return {
            id: String(item.id || `p_${idx + 1}`).trim().slice(0, 40),
            label,
            startTime,
            endTime,
            ...(item.isBreak ? { isBreak: true } : {}),
          };
        })
        .filter(
          (p) =>
            /^\d{2}:\d{2}$/.test(p.startTime) &&
            /^\d{2}:\d{2}$/.test(p.endTime) &&
            p.startTime < p.endTime
        );
      return cleaned.length > 0 ? cleaned : undefined;
    };

    if (!Array.isArray(body.academicDepartments) || body.academicDepartments.length === 0) {
      return res.status(400).json({ error: 'academicDepartments array is required.' });
    }

    try {
      const { data: schRow, error: schErr } = await ctx.adminClient
        .from('schools')
        .select('*')
        .eq('id', schoolId)
        .maybeSingle();
      if (schErr) throw schErr;
      if (!schRow) return res.status(404).json({ error: 'School not found.' });

      const { data: empRows } = await ctx.adminClient
        .from('employees')
        .select('id, data')
        .eq('school_id', schoolId);

      const empMap = new Map<string, Record<string, unknown>>();
      (empRows || []).forEach((e: { id: unknown; data: unknown }) => {
        empMap.set(String(e.id), (e.data && typeof e.data === 'object' ? e.data : {}) as Record<string, unknown>);
      });

      const prevDataForDepts = (schRow.data && typeof schRow.data === 'object' ? schRow.data : {}) as Record<string, unknown>;
      const existingDeptsArr = Array.isArray(prevDataForDepts.academicDepartments)
        ? (prevDataForDepts.academicDepartments as Record<string, unknown>[])
        : [];

      const normalizedDepts = body.academicDepartments
        .filter((d) => String(d.name || '').trim().length > 0)
        .map((d, idx) => {
          const cleanName = normServerDept(d.name);
          const empId = d.headEmployeeId ? String(d.headEmployeeId).trim() : '';
          const emp = empId ? empMap.get(empId) : undefined;
          const existingMatch = existingDeptsArr.find(
            (ex) =>
              (d.id && String(ex.id || '') === String(d.id)) ||
              normServerDept(String(ex.name || '')).toLowerCase() === cleanName.toLowerCase()
          );
          const rawMode = String(d.teachingMode || existingMatch?.teachingMode || '').trim();
          const validMode = VALID_TEACHING_MODES.has(rawMode) ? rawMode : undefined;
          const sanitizedPeriods =
            sanitizeTimetablePeriods(d.timetablePeriods) ||
            sanitizeTimetablePeriods(existingMatch?.timetablePeriods);
          return {
            id: String(d.id || `dept_${idx + 1}`).trim(),
            name: cleanName,
            shortCode: String(d.shortCode || cleanName.slice(0, 3)).trim().toUpperCase(),
            description: d.description ? String(d.description).trim() : undefined,
            ...(empId && emp
              ? {
                  headEmployeeId: empId,
                  headName: String(emp.fullName || ''),
                  headEmail: String(emp.email || ''),
                  headPhone: String(emp.phone || ''),
                }
              : {}),
            ...(validMode ? { teachingMode: validMode } : {}),
            ...(sanitizedPeriods ? { timetablePeriods: sanitizedPeriods } : {}),
            order: typeof d.order === 'number' ? d.order : idx + 1,
          };
        });

      const prevData = (schRow.data && typeof schRow.data === 'object' ? schRow.data : {}) as Record<string, unknown>;
      const nowIso = new Date().toISOString();
      const updatedData = {
        ...prevData,
        academicDepartments: normalizedDepts,
      };

      const { data: updatedSch, error: updErr } = await ctx.adminClient
        .from('schools')
        .update({ data: updatedData, updated_at: nowIso })
        .eq('id', schoolId)
        .select('*')
        .single();
      if (updErr) throw updErr;

      if (body.classDepartments && typeof body.classDepartments === 'object') {
        const { data: clsRows } = await ctx.adminClient
          .from('classes')
          .select('id, data')
          .eq('school_id', schoolId);
        for (const row of clsRows || []) {
          const newDept = body.classDepartments[String(row.id)];
          if (newDept !== undefined) {
            const cData = (row.data && typeof row.data === 'object' ? row.data : {}) as Record<string, unknown>;
            await ctx.adminClient
              .from('classes')
              .update({ data: { ...cData, department: normServerDept(newDept) } })
              .eq('id', String(row.id))
              .eq('school_id', schoolId);
          }
        }
      }

      await ctx.adminClient.from('audit_logs').insert({
        id: genId('aud'),
        school_id: schoolId,
        data: {
          userUid: ctx.user.id,
          userEmail: ctx.user.email || '',
          action: 'DEPARTMENTS_UPDATED',
          entity: 'schools',
          recordId: schoolId,
          summary: `Updated ${normalizedDepts.length} academic departments and Departmental Head assignments`,
        },
      });

      return res.json({
        ok: true,
        academicDepartments: normalizedDepts,
        school: mapSchoolRowToModel(updatedSch as Record<string, unknown>),
      });
    } catch (err) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to save academic departments.',
      });
    }
  });

  // Scoped HOD / Admin endpoint to update ONLY a single department's teachingMode and timetablePeriods
  app.patch('/api/schools/:schoolId/departments/:departmentName/timetable-config', async (req, res) => {
    const schoolId = String(req.params.schoolId || '').trim();
    const rawDeptName = decodeURIComponent(String(req.params.departmentName || '')).trim();
    const targetDeptName = normServerDept(rawDeptName);
    if (!schoolId || !targetDeptName) {
      return res.status(400).json({ error: 'schoolId and departmentName are required.' });
    }

    const ctx = await authenticateBearer(req, res);
    if (!ctx) return;

    const authCheck = await canManageDepartmentTimetable({
      adminClient: ctx.adminClient,
      schoolId,
      uid: ctx.user.id,
      userEmail: ctx.user.email || '',
      isPlatformAdmin: ctx.isPlatformAdmin,
      targetDepartment: targetDeptName,
    });
    if (!authCheck.allowed) {
      return res.status(403).json({
        error: `You do not have permission to update timetable settings for the ${targetDeptName} department.`,
      });
    }

    const body = (req.body || {}) as {
      teachingMode?: string;
      timetablePeriods?: unknown;
    };

    const VALID_MODES = new Set(['class_teacher', 'subject_based', 'hybrid']);
    let nextMode: string | undefined;
    if (body.teachingMode !== undefined) {
      const m = String(body.teachingMode || '').trim();
      if (!VALID_MODES.has(m)) {
        return res.status(400).json({ error: 'teachingMode must be class_teacher, subject_based, or hybrid.' });
      }
      nextMode = m;
    }

    let nextPeriods: Array<{ id: string; label: string; startTime: string; endTime: string; isBreak?: boolean }> | undefined;
    if (body.timetablePeriods !== undefined) {
      if (!Array.isArray(body.timetablePeriods)) {
        return res.status(400).json({ error: 'timetablePeriods must be an array.' });
      }
      const cleaned = body.timetablePeriods
        .filter((p) => p && typeof p === 'object')
        .slice(0, 20)
        .map((p, idx) => {
          const item = p as Record<string, unknown>;
          return {
            id: String(item.id || `p_${idx + 1}`).trim().slice(0, 40),
            label: String(item.label || '').trim().slice(0, 60) || `Period ${idx + 1}`,
            startTime: String(item.startTime || '').trim(),
            endTime: String(item.endTime || '').trim(),
            ...(item.isBreak ? { isBreak: true } : {}),
          };
        })
        .filter(
          (p) =>
            /^\d{2}:\d{2}$/.test(p.startTime) &&
            /^\d{2}:\d{2}$/.test(p.endTime) &&
            p.startTime < p.endTime
        );
      if (cleaned.length === 0) {
        return res.status(400).json({ error: 'Provide at least one valid period with HH:MM start and end times.' });
      }
      nextPeriods = cleaned;
    }

    if (nextMode === undefined && nextPeriods === undefined) {
      return res.status(400).json({ error: 'Provide teachingMode or timetablePeriods to update.' });
    }

    try {
      const { data: schRow, error: schErr } = await ctx.adminClient
        .from('schools')
        .select('*')
        .eq('id', schoolId)
        .maybeSingle();
      if (schErr) throw schErr;
      if (!schRow) return res.status(404).json({ error: 'School not found.' });

      const prevData = (schRow.data && typeof schRow.data === 'object' ? schRow.data : {}) as Record<string, unknown>;
      const existingDepts: Record<string, unknown>[] = Array.isArray(prevData.academicDepartments)
        ? (prevData.academicDepartments as Record<string, unknown>[])
        : [
            { id: 'dept_preschool', name: 'Pre School', shortCode: 'PRE', order: 1 },
            { id: 'dept_lower_primary', name: 'Lower Primary', shortCode: 'LP', order: 2 },
            { id: 'dept_upper_primary', name: 'Upper Primary', shortCode: 'UP', order: 3 },
            { id: 'dept_junior_high', name: 'Junior High', shortCode: 'JHS', order: 4 },
          ];

      const targetNorm = targetDeptName.toLowerCase();
      let found = false;
      let updatedDeptObj: Record<string, unknown> | null = null;
      const nextDepts = existingDepts.map((dept) => {
        const dName = normServerDept(String(dept.name || '')).toLowerCase();
        if (dName !== targetNorm) return dept;
        found = true;
        updatedDeptObj = {
          ...dept,
          ...(nextMode !== undefined ? { teachingMode: nextMode } : {}),
          ...(nextPeriods !== undefined ? { timetablePeriods: nextPeriods } : {}),
        };
        return updatedDeptObj;
      });

      if (!found) {
        updatedDeptObj = {
          id: `dept_${targetNorm.replace(/[^a-z0-9]+/g, '_')}`,
          name: targetDeptName,
          shortCode: targetDeptName.slice(0, 3).toUpperCase(),
          order: nextDepts.length + 1,
          ...(nextMode !== undefined ? { teachingMode: nextMode } : {}),
          ...(nextPeriods !== undefined ? { timetablePeriods: nextPeriods } : {}),
        };
        nextDepts.push(updatedDeptObj);
      }

      const nowIso = new Date().toISOString();
      const { data: updatedSch, error: updErr } = await ctx.adminClient
        .from('schools')
        .update({
          data: {
            ...prevData,
            academicDepartments: nextDepts,
          },
          updated_at: nowIso,
        })
        .eq('id', schoolId)
        .select('*')
        .single();
      if (updErr) throw updErr;

      return res.json({
        ok: true,
        department: updatedDeptObj,
        school: mapSchoolRowToModel(updatedSch as Record<string, unknown>),
      });
    } catch (err) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to update department timetable configuration.',
      });
    }
  });

  // Strict Departmental Head (or School Admin) check — excludes Examination Officer
  async function verifyDepartmentHeadOrAdmin(params: {
    adminClient: SupabaseClient;
    schoolId: string;
    uid: string;
    userEmail: string;
    isPlatformAdmin: boolean;
    targetDepartment: string;
  }): Promise<{ allowed: boolean; isAdmin: boolean; employeeId?: string; displayName?: string }> {
    const { adminClient, schoolId, uid, userEmail, isPlatformAdmin, targetDepartment } = params;
    const isAdmin = await verifySchoolAdminAccess(adminClient, schoolId, uid, isPlatformAdmin);
    if (isAdmin) {
      return { allowed: true, isAdmin: true };
    }

    const access = await verifySchoolMemberAccess(adminClient, schoolId, uid, isPlatformAdmin);
    if (!access.allowed) return { allowed: false, isAdmin: false };

    const { data: schRow } = await adminClient
      .from('schools')
      .select('data')
      .eq('id', schoolId)
      .maybeSingle();
    const schData = (schRow?.data && typeof schRow.data === 'object' ? schRow.data : {}) as Record<string, unknown>;
    const depts = Array.isArray(schData.academicDepartments)
      ? (schData.academicDepartments as Record<string, unknown>[])
      : [];

    const emailLower = userEmail.trim().toLowerCase();
    const targetNorm = normServerDept(targetDepartment).toLowerCase();

    const matchedDept = depts.find((d) => {
      const dName = normServerDept(String(d.name || '')).toLowerCase();
      if (!targetNorm || dName !== targetNorm) return false;
      if (access.employeeId && String(d.headEmployeeId || '') === access.employeeId) return true;
      if (emailLower && String(d.headEmail || '').trim().toLowerCase() === emailLower) return true;
      return false;
    });

    if (matchedDept) {
      return {
        allowed: true,
        isAdmin: false,
        employeeId: access.employeeId || String(matchedDept.headEmployeeId || ''),
        displayName: String(matchedDept.headName || ''),
      };
    }

    if (access.role === 'Departmental Head' && access.employeeId) {
      const { data: empRow } = await adminClient
        .from('employees')
        .select('data')
        .eq('school_id', schoolId)
        .eq('id', access.employeeId)
        .maybeSingle();
      const empData = (empRow?.data && typeof empRow.data === 'object' ? empRow.data : {}) as Record<string, unknown>;
      const empDept = normServerDept(String(empData.department || '')).toLowerCase();
      if (targetNorm && empDept === targetNorm) {
        return {
          allowed: true,
          isAdmin: false,
          employeeId: access.employeeId,
          displayName: String(empData.fullName || ''),
        };
      }
    }

    return { allowed: false, isAdmin: false };
  }

  // Departmental Head submits a Class Teacher or Subject Teacher nomination for School Admin approval
  app.post('/api/schools/:schoolId/teacher-assignments', async (req, res) => {
    const schoolId = String(req.params.schoolId || '').trim();
    if (!schoolId) return res.status(400).json({ error: 'schoolId is required.' });

    const ctx = await authenticateBearer(req, res);
    if (!ctx) return;

    const body = (req.body || {}) as {
      department?: string;
      assignmentType?: string;
      action?: string;
      teacherId?: string;
      classId?: string;
      subjectId?: string;
      note?: string;
    };

    const assignmentType =
      body.assignmentType === 'class_teacher' || body.assignmentType === 'subject_teacher'
        ? body.assignmentType
        : null;
    if (!assignmentType) {
      return res.status(400).json({ error: 'assignmentType must be class_teacher or subject_teacher.' });
    }
    const action: 'assign' | 'unassign' = body.action === 'unassign' ? 'unassign' : 'assign';
    const rawDepartment = normServerDept(String(body.department || ''));
    const classId = String(body.classId || '').trim();
    const subjectId = String(body.subjectId || '').trim();
    const teacherId = String(body.teacherId || '').trim();
    const note = body.note ? String(body.note).trim().slice(0, 400) : undefined;

    if (assignmentType === 'class_teacher' && !classId) {
      return res.status(400).json({ error: 'classId is required for class teacher assignment.' });
    }
    if (assignmentType === 'subject_teacher' && !subjectId) {
      return res.status(400).json({ error: 'subjectId is required for subject teacher assignment.' });
    }
    if (action === 'assign' && !teacherId) {
      return res.status(400).json({ error: 'Please select a teacher to assign.' });
    }

    try {
      const [{ data: schRow, error: schErr }, { data: clsRow }, { data: subRow }, { data: empRow }] =
        await Promise.all([
          ctx.adminClient.from('schools').select('*').eq('id', schoolId).maybeSingle(),
          classId
            ? ctx.adminClient.from('classes').select('id, data').eq('school_id', schoolId).eq('id', classId).maybeSingle()
            : Promise.resolve({ data: null }),
          subjectId
            ? ctx.adminClient.from('subjects').select('id, data').eq('school_id', schoolId).eq('id', subjectId).maybeSingle()
            : Promise.resolve({ data: null }),
          teacherId
            ? ctx.adminClient.from('employees').select('id, data').eq('school_id', schoolId).eq('id', teacherId).maybeSingle()
            : Promise.resolve({ data: null }),
        ]);

      if (schErr) throw schErr;
      if (!schRow) return res.status(404).json({ error: 'School not found.' });
      if (classId && !clsRow) return res.status(404).json({ error: 'Class not found for this school.' });
      if (subjectId && !subRow) return res.status(404).json({ error: 'Subject not found for this school.' });
      if (action === 'assign' && !empRow) return res.status(404).json({ error: 'Selected teacher not found in this school.' });

      const clsData = (clsRow?.data && typeof clsRow.data === 'object' ? clsRow.data : {}) as Record<string, unknown>;
      const subData = (subRow?.data && typeof subRow.data === 'object' ? subRow.data : {}) as Record<string, unknown>;
      const empData = (empRow?.data && typeof empRow.data === 'object' ? empRow.data : {}) as Record<string, unknown>;

      // Always resolve the authoritative department from the database record (never trust body.department to override it)
      const authoritativeClassDept = classId
        ? normServerDept(String(clsData.department || '')) ||
          inferServerClassDept(String(clsData.name || ''), String(schRow.school_type || ''))
        : '';
      const authoritativeSubjectDept = subjectId
        ? normServerDept(String(subData.department || ''))
        : '';

      const resolvedDept =
        assignmentType === 'class_teacher'
          ? authoritativeClassDept
          : authoritativeClassDept || authoritativeSubjectDept || rawDepartment;

      if (!resolvedDept) {
        return res.status(400).json({ error: 'Unable to determine department for this assignment.' });
      }

      if (
        assignmentType === 'subject_teacher' &&
        classId &&
        Array.isArray(subData.classIds) &&
        subData.classIds.length > 0 &&
        !subData.classIds.map(String).includes(classId)
      ) {
        return res.status(400).json({ error: 'Selected subject is not linked to that class.' });
      }

      const perm = await verifyDepartmentHeadOrAdmin({
        adminClient: ctx.adminClient,
        schoolId,
        uid: ctx.user.id,
        userEmail: ctx.user.email || '',
        isPlatformAdmin: ctx.isPlatformAdmin,
        targetDepartment: resolvedDept,
      });

      if (!perm.allowed) {
        return res.status(403).json({
          error: `Only the assigned Departmental Head for ${resolvedDept} (or School Administrator) can assign teachers in this department.`,
        });
      }

      if (
        !perm.isAdmin &&
        rawDepartment &&
        normServerDept(rawDepartment).toLowerCase() !== normServerDept(resolvedDept).toLowerCase()
      ) {
        return res.status(403).json({
          error: 'Departmental Heads cannot submit teacher assignments for another department.',
        });
      }

      // If subject has an explicit department different from resolvedDept, require admin or matching headship
      if (
        !perm.isAdmin &&
        assignmentType === 'subject_teacher' &&
        authoritativeSubjectDept &&
        authoritativeSubjectDept.toLowerCase() !== resolvedDept.toLowerCase()
      ) {
        const subPerm = await verifyDepartmentHeadOrAdmin({
          adminClient: ctx.adminClient,
          schoolId,
          uid: ctx.user.id,
          userEmail: ctx.user.email || '',
          isPlatformAdmin: ctx.isPlatformAdmin,
          targetDepartment: authoritativeSubjectDept,
        });
        if (!subPerm.allowed) {
          return res.status(403).json({
            error: `Only the assigned Departmental Head for ${authoritativeSubjectDept} (or School Administrator) can assign teachers to this subject.`,
          });
        }
      }

      const prevData = (schRow.data && typeof schRow.data === 'object' ? schRow.data : {}) as Record<string, unknown>;
      const existingRequests = Array.isArray(prevData.teacherAssignmentRequests)
        ? (prevData.teacherAssignmentRequests as Record<string, unknown>[])
        : [];

      const nowIso = new Date().toISOString();
      const newReq = {
        id: genId('tar'),
        schoolId,
        department: resolvedDept,
        assignmentType,
        action,
        teacherId: action === 'assign' ? teacherId : '',
        teacherName: action === 'assign' ? String(empData.fullName || 'Teacher') : 'Unassign current teacher',
        teacherEmail: action === 'assign' && empData.email ? String(empData.email) : undefined,
        classId: classId || undefined,
        className: classId ? String(clsData.name || '') : undefined,
        subjectId: subjectId || undefined,
        subjectName: subjectId ? String(subData.name || '') : undefined,
        subjectCode: subjectId ? String(subData.code || '') : undefined,
        note,
        status: 'pending' as const,
        requestedByUid: ctx.user.id,
        requestedByEmail: ctx.user.email || '',
        requestedByName: perm.displayName || (ctx.user.user_metadata?.displayName as string) || ctx.user.email || 'Departmental Head',
        requestedByEmployeeId: perm.employeeId || undefined,
        requestedAt: nowIso,
      };

      // Supersede any existing pending request for the exact same class/subject slot
      const filtered = existingRequests.filter((r) => {
        if (r.status !== 'pending') return true;
        if (r.assignmentType !== assignmentType) return true;
        if (assignmentType === 'class_teacher') {
          return String(r.classId || '') !== classId;
        }
        return String(r.subjectId || '') !== subjectId || String(r.classId || '') !== classId;
      });

      const nextRequests = [newReq, ...filtered].slice(0, 250);
      const { data: updatedSch, error: updErr } = await ctx.adminClient
        .from('schools')
        .update({
          data: { ...prevData, teacherAssignmentRequests: nextRequests },
          updated_at: nowIso,
        })
        .eq('id', schoolId)
        .select('*')
        .single();
      if (updErr) throw updErr;

      await ctx.adminClient.from('audit_logs').insert({
        id: genId('aud'),
        school_id: schoolId,
        data: {
          userUid: ctx.user.id,
          userEmail: ctx.user.email || '',
          action: 'TEACHER_ASSIGNMENT_REQUESTED',
          entity: 'schools',
          recordId: newReq.id,
          summary:
            assignmentType === 'class_teacher'
              ? `Submitted Class Teacher nomination for ${newReq.className || classId}: ${newReq.teacherName} (${resolvedDept})`
              : `Submitted Subject Teacher nomination for ${newReq.subjectName || subjectId}: ${newReq.teacherName} (${resolvedDept})`,
        },
      });

      return res.json({
        ok: true,
        request: newReq,
        school: mapSchoolRowToModel(updatedSch as Record<string, unknown>),
      });
    } catch (err) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to submit teacher assignment request.',
      });
    }
  });

  // School System Administrator ONLY: Approve or Reject a Departmental Head's teacher assignment
  app.post('/api/schools/:schoolId/teacher-assignments/:requestId/review', async (req, res) => {
    const schoolId = String(req.params.schoolId || '').trim();
    const requestId = String(req.params.requestId || '').trim();
    if (!schoolId || !requestId) {
      return res.status(400).json({ error: 'schoolId and requestId are required.' });
    }

    const ctx = await authenticateBearer(req, res);
    if (!ctx) return;

    const isAdmin = await verifySchoolAdminAccess(ctx.adminClient, schoolId, ctx.user.id, ctx.isPlatformAdmin);
    if (!isAdmin) {
      return res.status(403).json({
        error: 'Only the School System Administrator can approve or reject teacher assignments.',
      });
    }

    const body = (req.body || {}) as { decision?: string; reviewNote?: string };
    const decision = body.decision === 'approve' ? 'approve' : body.decision === 'reject' ? 'reject' : null;
    if (!decision) {
      return res.status(400).json({ error: 'decision must be approve or reject.' });
    }
    const reviewNote = body.reviewNote ? String(body.reviewNote).trim().slice(0, 400) : undefined;

    try {
      const { data: schRow, error: schErr } = await ctx.adminClient
        .from('schools')
        .select('*')
        .eq('id', schoolId)
        .maybeSingle();
      if (schErr) throw schErr;
      if (!schRow) return res.status(404).json({ error: 'School not found.' });

      const prevData = (schRow.data && typeof schRow.data === 'object' ? schRow.data : {}) as Record<string, unknown>;
      const existingRequests = Array.isArray(prevData.teacherAssignmentRequests)
        ? (prevData.teacherAssignmentRequests as Record<string, unknown>[])
        : [];

      const idx = existingRequests.findIndex((r) => String(r.id || '') === requestId);
      if (idx === -1) {
        return res.status(404).json({ error: 'Teacher assignment request not found.' });
      }
      const target = existingRequests[idx];
      if (target.status !== 'pending') {
        return res.status(409).json({ error: `This request has already been ${String(target.status)}.` });
      }

      const nowIso = new Date().toISOString();
      const action = target.action === 'unassign' ? 'unassign' : 'assign';
      const assignmentType = String(target.assignmentType || '');
      const teacherId = String(target.teacherId || '').trim();
      const classId = String(target.classId || '').trim();
      const subjectId = String(target.subjectId || '').trim();

      if (decision === 'approve') {
        if (assignmentType === 'class_teacher' && classId) {
          const { data: clsRow } = await ctx.adminClient
            .from('classes')
            .select('id, data')
            .eq('school_id', schoolId)
            .eq('id', classId)
            .maybeSingle();
          if (!clsRow) return res.status(404).json({ error: 'Target class no longer exists.' });
          const cData = (clsRow.data && typeof clsRow.data === 'object' ? clsRow.data : {}) as Record<string, unknown>;
          const prevTeacherId = String(cData.classTeacherId || '').trim();

          await ctx.adminClient
            .from('classes')
            .update({
              data: {
                ...cData,
                classTeacherId: action === 'assign' ? teacherId : '',
                classTeacherIds: action === 'assign' && teacherId ? [teacherId] : [],
              },
              updated_at: nowIso,
            })
            .eq('school_id', schoolId)
            .eq('id', classId);

          if (action === 'assign' && teacherId) {
            const { data: empRow } = await ctx.adminClient
              .from('employees')
              .select('id, data')
              .eq('school_id', schoolId)
              .eq('id', teacherId)
              .maybeSingle();
            if (empRow) {
              const eData = (empRow.data && typeof empRow.data === 'object' ? empRow.data : {}) as Record<string, unknown>;
              const prevClasses = Array.isArray(eData.assignedClassIds) ? (eData.assignedClassIds as string[]) : [];
              await ctx.adminClient
                .from('employees')
                .update({
                  data: {
                    ...eData,
                    assignedClassIds: Array.from(new Set([...prevClasses, classId])),
                  },
                  updated_at: nowIso,
                })
                .eq('school_id', schoolId)
                .eq('id', teacherId);
            }
          } else if (action === 'unassign' && prevTeacherId) {
            const { data: prevEmpRow } = await ctx.adminClient
              .from('employees')
              .select('id, data')
              .eq('school_id', schoolId)
              .eq('id', prevTeacherId)
              .maybeSingle();
            if (prevEmpRow) {
              const peData = (prevEmpRow.data && typeof prevEmpRow.data === 'object' ? prevEmpRow.data : {}) as Record<string, unknown>;
              const prevClasses = Array.isArray(peData.assignedClassIds) ? (peData.assignedClassIds as string[]) : [];
              await ctx.adminClient
                .from('employees')
                .update({
                  data: {
                    ...peData,
                    assignedClassIds: prevClasses.filter((id) => id !== classId),
                  },
                  updated_at: nowIso,
                })
                .eq('school_id', schoolId)
                .eq('id', prevTeacherId);
            }
          }
        } else if (assignmentType === 'subject_teacher' && subjectId) {
          const { data: subRow } = await ctx.adminClient
            .from('subjects')
            .select('id, data')
            .eq('school_id', schoolId)
            .eq('id', subjectId)
            .maybeSingle();
          if (!subRow) return res.status(404).json({ error: 'Target subject no longer exists.' });
          const sData = (subRow.data && typeof subRow.data === 'object' ? subRow.data : {}) as Record<string, unknown>;
          const prevTeacherId = String(sData.teacherId || '').trim();
          const prevTeacherIds = Array.isArray(sData.teacherIds)
            ? (sData.teacherIds as unknown[]).map((v) => String(v || '')).filter(Boolean)
            : [];
          const prevClassIds = Array.isArray(sData.classIds) ? (sData.classIds as string[]) : [];
          const prevClassTeacherMap: Record<string, string> =
            sData.classTeacherMap && typeof sData.classTeacherMap === 'object' && !Array.isArray(sData.classTeacherMap)
              ? Object.fromEntries(
                  Object.entries(sData.classTeacherMap as Record<string, unknown>)
                    .filter(([, v]) => Boolean(v))
                    .map(([k, v]) => [k, String(v)])
                )
              : {};

          const nextClassTeacherMap: Record<string, string> = { ...prevClassTeacherMap };
          let nextTeacherId = prevTeacherId;
          let nextTeacherIds: string[];

          if (classId) {
            if (action === 'assign' && teacherId) {
              nextClassTeacherMap[classId] = teacherId;
            } else if (action === 'unassign') {
              delete nextClassTeacherMap[classId];
            }
            const remainingMappedTeachers = Object.values(nextClassTeacherMap).filter(Boolean);
            const mergedSet = new Set<string>(remainingMappedTeachers);
            if (action === 'assign' && teacherId) mergedSet.add(teacherId);
            // Keep prior primary teacher if still mapped or if unassigning only one class while no other map exists
            if (prevTeacherId && remainingMappedTeachers.includes(prevTeacherId)) {
              mergedSet.add(prevTeacherId);
            }
            if (action === 'unassign' && Object.keys(nextClassTeacherMap).length === 0) {
              nextTeacherId = '';
              nextTeacherIds = [];
            } else {
              nextTeacherIds = Array.from(
                new Set([
                  ...prevTeacherIds.filter((tid) => tid !== (action === 'unassign' ? prevClassTeacherMap[classId] || prevTeacherId : '') || remainingMappedTeachers.includes(tid)),
                  ...Array.from(mergedSet),
                ])
              );
              nextTeacherId = action === 'assign' && teacherId && !prevTeacherId ? teacherId : (nextTeacherIds[0] || '');
            }
          } else {
            nextTeacherId = action === 'assign' ? teacherId : '';
            nextTeacherIds = action === 'assign' && teacherId ? [teacherId] : [];
          }

          await ctx.adminClient
            .from('subjects')
            .update({
              data: {
                ...sData,
                teacherId: nextTeacherId,
                teacherIds: nextTeacherIds,
                classTeacherMap: nextClassTeacherMap,
                ...(classId ? { classIds: Array.from(new Set([...prevClassIds, classId])) } : {}),
              },
              updated_at: nowIso,
            })
            .eq('school_id', schoolId)
            .eq('id', subjectId);

          if (action === 'assign' && teacherId) {
            const { data: empRow } = await ctx.adminClient
              .from('employees')
              .select('id, data')
              .eq('school_id', schoolId)
              .eq('id', teacherId)
              .maybeSingle();
            if (empRow) {
              const eData = (empRow.data && typeof empRow.data === 'object' ? empRow.data : {}) as Record<string, unknown>;
              const prevSubs = Array.isArray(eData.subjectIds) ? (eData.subjectIds as string[]) : [];
              const prevClasses = Array.isArray(eData.assignedClassIds) ? (eData.assignedClassIds as string[]) : [];
              const nextClasses = classId ? Array.from(new Set([...prevClasses, classId])) : prevClasses;
              await ctx.adminClient
                .from('employees')
                .update({
                  data: {
                    ...eData,
                    subjectIds: Array.from(new Set([...prevSubs, subjectId])),
                    assignedClassIds: nextClasses,
                  },
                  updated_at: nowIso,
                })
                .eq('school_id', schoolId)
                .eq('id', teacherId);
            }
          } else if (action === 'unassign') {
            const removedTeacherId = (classId && prevClassTeacherMap[classId]) || prevTeacherId;
            if (removedTeacherId && !nextTeacherIds.includes(removedTeacherId)) {
              const { data: prevEmpRow } = await ctx.adminClient
                .from('employees')
                .select('id, data')
                .eq('school_id', schoolId)
                .eq('id', removedTeacherId)
                .maybeSingle();
              if (prevEmpRow) {
                const peData = (prevEmpRow.data && typeof prevEmpRow.data === 'object' ? prevEmpRow.data : {}) as Record<string, unknown>;
                const prevSubs = Array.isArray(peData.subjectIds) ? (peData.subjectIds as string[]) : [];
                await ctx.adminClient
                  .from('employees')
                  .update({
                    data: {
                      ...peData,
                      subjectIds: prevSubs.filter((id) => id !== subjectId),
                    },
                    updated_at: nowIso,
                  })
                  .eq('school_id', schoolId)
                  .eq('id', removedTeacherId);
              }
            }
          }
        }
      }

      const updatedReq = {
        ...target,
        status: decision === 'approve' ? 'approved' : 'rejected',
        reviewedByUid: ctx.user.id,
        reviewedByEmail: ctx.user.email || '',
        reviewedAt: nowIso,
        ...(reviewNote ? { reviewNote } : {}),
      };
      const nextRequests = existingRequests.map((r, i) => (i === idx ? updatedReq : r));

      const { data: updatedSch, error: updErr } = await ctx.adminClient
        .from('schools')
        .update({
          data: { ...prevData, teacherAssignmentRequests: nextRequests },
          updated_at: nowIso,
        })
        .eq('id', schoolId)
        .select('*')
        .single();
      if (updErr) throw updErr;

      await ctx.adminClient.from('audit_logs').insert({
        id: genId('aud'),
        school_id: schoolId,
        data: {
          userUid: ctx.user.id,
          userEmail: ctx.user.email || '',
          action: decision === 'approve' ? 'TEACHER_ASSIGNMENT_APPROVED' : 'TEACHER_ASSIGNMENT_REJECTED',
          entity: 'schools',
          recordId: requestId,
          summary: `${decision === 'approve' ? 'Approved' : 'Rejected'} ${assignmentType === 'class_teacher' ? 'Class Teacher' : 'Subject Teacher'} nomination: ${String(target.teacherName || '')} (${String(target.className || target.subjectName || '')})`,
        },
      });

      return res.json({
        ok: true,
        request: updatedReq,
        school: mapSchoolRowToModel(updatedSch as Record<string, unknown>),
      });
    } catch (err) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to review teacher assignment request.',
      });
    }
  });

  // Departmental Head (for own department) or School Admin can withdraw a pending request
  app.delete('/api/schools/:schoolId/teacher-assignments/:requestId', async (req, res) => {
    const schoolId = String(req.params.schoolId || '').trim();
    const requestId = String(req.params.requestId || '').trim();
    if (!schoolId || !requestId) {
      return res.status(400).json({ error: 'schoolId and requestId are required.' });
    }

    const ctx = await authenticateBearer(req, res);
    if (!ctx) return;

    try {
      const { data: schRow, error: schErr } = await ctx.adminClient
        .from('schools')
        .select('*')
        .eq('id', schoolId)
        .maybeSingle();
      if (schErr) throw schErr;
      if (!schRow) return res.status(404).json({ error: 'School not found.' });

      const prevData = (schRow.data && typeof schRow.data === 'object' ? schRow.data : {}) as Record<string, unknown>;
      const existingRequests = Array.isArray(prevData.teacherAssignmentRequests)
        ? (prevData.teacherAssignmentRequests as Record<string, unknown>[])
        : [];
      const target = existingRequests.find((r) => String(r.id || '') === requestId);
      if (!target) {
        return res.status(404).json({ error: 'Teacher assignment request not found.' });
      }
      if (target.status !== 'pending') {
        return res.status(409).json({ error: 'Only pending requests can be withdrawn.' });
      }

      const targetClassId = String(target.classId || '').trim();
      let authoritativeTargetDept = normServerDept(String(target.department || ''));
      if (targetClassId) {
        const { data: clsRow } = await ctx.adminClient
          .from('classes')
          .select('data')
          .eq('school_id', schoolId)
          .eq('id', targetClassId)
          .maybeSingle();
        if (clsRow?.data && typeof clsRow.data === 'object') {
          const cData = clsRow.data as Record<string, unknown>;
          authoritativeTargetDept =
            normServerDept(String(cData.department || '')) ||
            inferServerClassDept(String(cData.name || ''), String(schRow.school_type || '')) ||
            authoritativeTargetDept;
        }
      }

      const perm = await verifyDepartmentHeadOrAdmin({
        adminClient: ctx.adminClient,
        schoolId,
        uid: ctx.user.id,
        userEmail: ctx.user.email || '',
        isPlatformAdmin: ctx.isPlatformAdmin,
        targetDepartment: authoritativeTargetDept,
      });
      if (!perm.allowed) {
        return res.status(403).json({ error: 'You are not authorized to withdraw this request.' });
      }

      const nextRequests = existingRequests.filter((r) => String(r.id || '') !== requestId);
      const { data: updatedSch, error: updErr } = await ctx.adminClient
        .from('schools')
        .update({
          data: { ...prevData, teacherAssignmentRequests: nextRequests },
          updated_at: new Date().toISOString(),
        })
        .eq('id', schoolId)
        .select('*')
        .single();
      if (updErr) throw updErr;

      return res.json({
        ok: true,
        school: mapSchoolRowToModel(updatedSch as Record<string, unknown>),
      });
    } catch (err) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to withdraw teacher assignment request.',
      });
    }
  });

  app.post('/api/schools/:schoolId/department-timetable', async (req, res) => {
    const schoolId = String(req.params.schoolId || '').trim();
    if (!schoolId) return res.status(400).json({ error: 'schoolId is required.' });

    const ctx = await authenticateBearer(req, res);
    if (!ctx) return;

    const body = (req.body || {}) as {
      id?: string;
      department?: string;
      classId?: string;
      arm?: string;
      day?: string;
      startTime?: string;
      endTime?: string;
      subjectId?: string;
      teacherId?: string;
      room?: string;
    };

    const classId = String(body.classId || '').trim();
    const subjectId = String(body.subjectId || '').trim();
    const day = String(body.day || '').trim();
    const startTime = String(body.startTime || '').trim();
    const endTime = String(body.endTime || '').trim();
    const arm = String(body.arm || 'A').trim() || 'A';
    const teacherId = String(body.teacherId || '').trim();
    const room = body.room ? String(body.room).trim() : '';

    if (!classId || !subjectId || !day || !startTime || !endTime) {
      return res.status(400).json({ error: 'Class, subject, day, startTime, and endTime are required.' });
    }
    if (startTime >= endTime) {
      return res.status(400).json({ error: 'End time must be later than start time.' });
    }

    try {
      const [{ data: schRow }, { data: clsRow }, { data: existingSlotsRes }] = await Promise.all([
        ctx.adminClient.from('schools').select('school_type').eq('id', schoolId).maybeSingle(),
        ctx.adminClient.from('classes').select('id, data').eq('id', classId).eq('school_id', schoolId).maybeSingle(),
        ctx.adminClient.from('timetables').select('id, data').eq('school_id', schoolId),
      ]);

      if (!clsRow) return res.status(404).json({ error: 'Class not found for this school.' });
      const clsData = (clsRow.data && typeof clsRow.data === 'object' ? clsRow.data : {}) as Record<string, unknown>;
      // Always derive authoritative department from the database class record (never trust body.department override)
      const resolvedDepartment =
        normServerDept(String(clsData.department || '')) ||
        inferServerClassDept(String(clsData.name || ''), String(schRow?.school_type || ''));

      const requestedDepartment = normServerDept(body.department);
      const authCheck = await canManageDepartmentTimetable({
        adminClient: ctx.adminClient,
        schoolId,
        uid: ctx.user.id,
        userEmail: ctx.user.email || '',
        isPlatformAdmin: ctx.isPlatformAdmin,
        targetDepartment: resolvedDepartment,
      });

      if (!authCheck.allowed) {
        return res.status(403).json({
          error: `Only Administrators or the Departmental Head for ${resolvedDepartment} can prepare timetables in this department.`,
        });
      }

      if (
        !authCheck.isAdmin &&
        authCheck.role !== 'Examination Officer' &&
        requestedDepartment &&
        requestedDepartment.toLowerCase() !== resolvedDepartment.toLowerCase()
      ) {
        return res.status(403).json({
          error: 'Departmental Heads cannot schedule classes outside their assigned department.',
        });
      }

      const slotId = body.id ? String(body.id).trim() : '';
      // When updating an existing slot, verify the caller is also authorized for the existing slot's department
      if (slotId) {
        const existingSlotRow = (existingSlotsRes || []).find((row) => String(row.id) === slotId);
        if (existingSlotRow) {
          const exData = (existingSlotRow.data && typeof existingSlotRow.data === 'object'
            ? existingSlotRow.data
            : {}) as Record<string, unknown>;
          const exClassId = String(exData.classId || '').trim();
          let exDept = normServerDept(String(exData.department || ''));
          if (exClassId && exClassId !== classId) {
            const { data: exClsRow } = await ctx.adminClient
              .from('classes')
              .select('data')
              .eq('id', exClassId)
              .eq('school_id', schoolId)
              .maybeSingle();
            if (exClsRow?.data && typeof exClsRow.data === 'object') {
              const exClsData = exClsRow.data as Record<string, unknown>;
              exDept =
                normServerDept(String(exClsData.department || '')) ||
                inferServerClassDept(String(exClsData.name || ''), String(schRow?.school_type || '')) ||
                exDept;
            }
          }
          if (exDept && exDept.toLowerCase() !== resolvedDepartment.toLowerCase()) {
            const exAuth = await canManageDepartmentTimetable({
              adminClient: ctx.adminClient,
              schoolId,
              uid: ctx.user.id,
              userEmail: ctx.user.email || '',
              isPlatformAdmin: ctx.isPlatformAdmin,
              targetDepartment: exDept,
            });
            if (!exAuth.allowed) {
              return res.status(403).json({
                error: 'Departmental Heads cannot modify timetable periods belonging to another department.',
              });
            }
          }
        }
      }
      const overlap = (aStart: string, aEnd: string, bStart: string, bEnd: string) => aStart < bEnd && bStart < aEnd;
      for (const row of existingSlotsRes || []) {
        if (slotId && String(row.id) === slotId) continue;
        const d = (row.data && typeof row.data === 'object' ? row.data : {}) as Record<string, unknown>;
        if (String(d.day || '').trim().toLowerCase() !== day.toLowerCase()) continue;
        if (!overlap(startTime, endTime, String(d.startTime || ''), String(d.endTime || ''))) continue;

        if (
          String(d.classId || '') === classId &&
          String(d.arm || 'A').trim().toLowerCase() === arm.toLowerCase()
        ) {
          return res.status(409).json({
            error: `Time conflict: ${String(clsData.name || 'Class')} (${arm}) already has a lesson from ${String(d.startTime)} to ${String(d.endTime)} on ${day}.`,
          });
        }
        if (teacherId && String(d.teacherId || '') === teacherId) {
          return res.status(409).json({
            error: `Teacher conflict: Selected teacher is already scheduled from ${String(d.startTime)} to ${String(d.endTime)} on ${day}.`,
          });
        }
      }

      const finalId = slotId || genId('tt');
      const slotPayload = {
        id: finalId,
        schoolId,
        department: resolvedDepartment,
        classId,
        arm,
        day,
        startTime,
        endTime,
        subjectId,
        teacherId,
        ...(room ? { room } : {}),
      };

      if (slotId) {
        const { error: updErr } = await ctx.adminClient
          .from('timetables')
          .update({ data: slotPayload })
          .eq('id', slotId)
          .eq('school_id', schoolId);
        if (updErr) throw updErr;
      } else {
        const { error: insErr } = await ctx.adminClient.from('timetables').insert({
          id: finalId,
          school_id: schoolId,
          data: slotPayload,
        });
        if (insErr) throw insErr;
      }

      await ctx.adminClient.from('audit_logs').insert({
        id: genId('aud'),
        school_id: schoolId,
        data: {
          userUid: ctx.user.id,
          userEmail: ctx.user.email || '',
          action: slotId ? 'TIMETABLE_SLOT_UPDATED' : 'TIMETABLE_SLOT_CREATED',
          entity: 'timetables',
          recordId: finalId,
          summary: `${authCheck.role || 'Staff'} scheduled ${day} ${startTime}-${endTime} for ${String(clsData.name || classId)} (${resolvedDepartment})`,
        },
      });

      return res.json({ ok: true, slot: slotPayload });
    } catch (err) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to save department timetable slot.',
      });
    }
  });

  // Bulk timetable import endpoint (Excel / Word uploads) strictly scoped per department
  app.post('/api/schools/:schoolId/department-timetable/bulk', async (req, res) => {
    const schoolId = String(req.params.schoolId || '').trim();
    if (!schoolId) return res.status(400).json({ error: 'schoolId is required.' });

    const ctx = await authenticateBearer(req, res);
    if (!ctx) return;

    const body = (req.body || {}) as {
      department?: string;
      conflictMode?: 'skip' | 'replace';
      slots?: Array<{
        classId?: string;
        arm?: string;
        day?: string;
        startTime?: string;
        endTime?: string;
        subjectId?: string;
        teacherId?: string;
        room?: string;
      }>;
    };

    const rawSlots = Array.isArray(body.slots) ? body.slots : [];
    if (rawSlots.length === 0) {
      return res.status(400).json({ error: 'At least one timetable period is required.' });
    }
    if (rawSlots.length > 250) {
      return res.status(400).json({ error: 'Maximum of 250 periods can be imported per upload.' });
    }

    const conflictMode: 'skip' | 'replace' = body.conflictMode === 'replace' ? 'replace' : 'skip';
    const requestedDepartment = normServerDept(String(body.department || ''));
    const VALID_DAYS = new Set(['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday']);
    const TIME_RE = /^\d{2}:\d{2}$/;
    const overlap = (aStart: string, aEnd: string, bStart: string, bEnd: string) => aStart < bEnd && bStart < aEnd;

    try {
      const [{ data: schRow }, { data: clsRows }, { data: subRows }, { data: existingSlotsRes }] = await Promise.all([
        ctx.adminClient.from('schools').select('school_type').eq('id', schoolId).maybeSingle(),
        ctx.adminClient.from('classes').select('id, data').eq('school_id', schoolId),
        ctx.adminClient.from('subjects').select('id, data').eq('school_id', schoolId),
        ctx.adminClient.from('timetables').select('id, data').eq('school_id', schoolId),
      ]);

      const schoolType = String(schRow?.school_type || '');
      const classMap = new Map<string, { name: string; dept: string }>();
      (clsRows || []).forEach((r) => {
        const d = (r.data && typeof r.data === 'object' ? r.data : {}) as Record<string, unknown>;
        const name = String(d.name || '');
        const dept = normServerDept(String(d.department || '')) || inferServerClassDept(name, schoolType);
        classMap.set(String(r.id), { name, dept });
      });

      const validSubjectIds = new Set((subRows || []).map((r) => String(r.id)));
      const deptAuthCache = new Map<string, { allowed: boolean; isAdmin: boolean; role?: string }>();
      const checkDeptAuth = async (dept: string) => {
        const key = dept.toLowerCase();
        const cached = deptAuthCache.get(key);
        if (cached) return cached;
        const result = await canManageDepartmentTimetable({
          adminClient: ctx.adminClient,
          schoolId,
          uid: ctx.user.id,
          userEmail: ctx.user.email || '',
          isPlatformAdmin: ctx.isPlatformAdmin,
          targetDepartment: dept,
        });
        deptAuthCache.set(key, result);
        return result;
      };

      // Working list of active timetable entries used for clash checks
      const workingSlots: Array<{ id: string; dept: string; data: Record<string, unknown> }> = (
        existingSlotsRes || []
      ).map((r) => {
        const d = (r.data && typeof r.data === 'object' ? r.data : {}) as Record<string, unknown>;
        const clsInfo = classMap.get(String(d.classId || ''));
        return {
          id: String(r.id),
          dept: clsInfo?.dept || normServerDept(String(d.department || '')),
          data: d,
        };
      });

      const toInsert: Array<{ id: string; school_id: string; data: Record<string, unknown> }> = [];
      const savedSlots: Array<Record<string, unknown>> = [];
      const toDeleteIds = new Set<string>();
      const skipped: Array<{ index: number; reason: string }> = [];

      for (let i = 0; i < rawSlots.length; i += 1) {
        const item = rawSlots[i] || {};
        const classId = String(item.classId || '').trim();
        const subjectId = String(item.subjectId || '').trim();
        const day = String(item.day || '').trim();
        const startTime = String(item.startTime || '').trim();
        const endTime = String(item.endTime || '').trim();
        const arm = String(item.arm || 'A').trim().slice(0, 20) || 'A';
        const teacherId = String(item.teacherId || '').trim();
        const room = item.room ? String(item.room).trim().slice(0, 40) : '';

        const clsInfo = classMap.get(classId);
        if (!clsInfo) {
          skipped.push({ index: i, reason: 'Class not found for this school.' });
          continue;
        }
        if (!validSubjectIds.has(subjectId)) {
          skipped.push({ index: i, reason: 'Subject not found for this school.' });
          continue;
        }
        if (!VALID_DAYS.has(day.toLowerCase())) {
          skipped.push({ index: i, reason: `Invalid day "${day}".` });
          continue;
        }
        if (!TIME_RE.test(startTime) || !TIME_RE.test(endTime) || startTime >= endTime) {
          skipped.push({ index: i, reason: `Invalid time range "${startTime}–${endTime}".` });
          continue;
        }

        const authCheck = await checkDeptAuth(clsInfo.dept);
        if (!authCheck.allowed) {
          skipped.push({
            index: i,
            reason: `Not authorized to schedule classes in ${clsInfo.dept}.`,
          });
          continue;
        }
        if (
          !authCheck.isAdmin &&
          authCheck.role !== 'Examination Officer' &&
          requestedDepartment &&
          requestedDepartment.toLowerCase() !== clsInfo.dept.toLowerCase()
        ) {
          skipped.push({
            index: i,
            reason: 'Class belongs to another department.',
          });
          continue;
        }

        // Check class conflicts
        const classConflicts = workingSlots.filter((ws) => {
          if (toDeleteIds.has(ws.id)) return false;
          const d = ws.data;
          return (
            String(d.day || '').trim().toLowerCase() === day.toLowerCase() &&
            String(d.classId || '') === classId &&
            String(d.arm || 'A').trim().toLowerCase() === arm.toLowerCase() &&
            overlap(startTime, endTime, String(d.startTime || ''), String(d.endTime || ''))
          );
        });

        const newlyInsertedClash = classConflicts.some((ws) => ws.id.startsWith('tt_bulk_'));
        if (classConflicts.length > 0) {
          if (conflictMode === 'replace' && !newlyInsertedClash) {
            // Only remove existing DB slots within caller's authorized department
            for (const c of classConflicts) {
              const cAuth = await checkDeptAuth(c.dept);
              if (cAuth.allowed) {
                toDeleteIds.add(c.id);
              }
            }
          } else {
            skipped.push({
              index: i,
              reason: `${clsInfo.name} (${arm}) already has a lesson on ${day} ${startTime}–${endTime}.`,
            });
            continue;
          }
        }

        // Check teacher conflicts (after removing replaced slots)
        if (teacherId) {
          const teacherConflict = workingSlots.find((ws) => {
            if (toDeleteIds.has(ws.id)) return false;
            const d = ws.data;
            return (
              String(d.day || '').trim().toLowerCase() === day.toLowerCase() &&
              String(d.teacherId || '') === teacherId &&
              overlap(startTime, endTime, String(d.startTime || ''), String(d.endTime || ''))
            );
          });
          if (teacherConflict) {
            skipped.push({
              index: i,
              reason: `Teacher already scheduled on ${day} ${String(teacherConflict.data.startTime || '')}–${String(teacherConflict.data.endTime || '')}.`,
            });
            continue;
          }
        }

        const finalId = `tt_bulk_${genId('').replace(/^_/, '')}`;
        const slotPayload: Record<string, unknown> = {
          id: finalId,
          schoolId,
          department: clsInfo.dept,
          classId,
          arm,
          day,
          startTime,
          endTime,
          subjectId,
          teacherId,
          ...(room ? { room } : {}),
        };

        toInsert.push({
          id: finalId,
          school_id: schoolId,
          data: slotPayload,
        });
        savedSlots.push(slotPayload);
        workingSlots.push({
          id: finalId,
          dept: clsInfo.dept,
          data: slotPayload,
        });
      }

      if (toInsert.length === 0) {
        return res.status(409).json({
          ok: false,
          error: skipped[0]?.reason || 'No timetable periods were imported because all rows conflicted or were invalid.',
          skipped,
        });
      }

      const replacedSlotIds = Array.from(toDeleteIds);
      if (replacedSlotIds.length > 0) {
        const { error: delErr } = await ctx.adminClient
          .from('timetables')
          .delete()
          .eq('school_id', schoolId)
          .in('id', replacedSlotIds);
        if (delErr) throw delErr;
      }

      const { error: insErr } = await ctx.adminClient.from('timetables').insert(toInsert);
      if (insErr) throw insErr;

      await ctx.adminClient.from('audit_logs').insert({
        id: genId('aud'),
        school_id: schoolId,
        data: {
          userUid: ctx.user.id,
          userEmail: ctx.user.email || '',
          action: 'TIMETABLE_BULK_IMPORTED',
          entity: 'timetables',
          recordId: schoolId,
          summary: `Imported ${savedSlots.length} timetable period(s)${requestedDepartment ? ` for ${requestedDepartment}` : ''}${
            replacedSlotIds.length ? ` (replaced ${replacedSlotIds.length})` : ''
          }${skipped.length ? ` · skipped ${skipped.length}` : ''}`,
        },
      });

      return res.json({
        ok: true,
        savedSlots,
        replacedSlotIds,
        skipped,
      });
    } catch (err) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to bulk import timetable periods.',
      });
    }
  });

  app.delete('/api/schools/:schoolId/department-timetable/:slotId', async (req, res) => {
    const schoolId = String(req.params.schoolId || '').trim();
    const slotId = String(req.params.slotId || '').trim();
    if (!schoolId || !slotId) return res.status(400).json({ error: 'schoolId and slotId are required.' });

    const ctx = await authenticateBearer(req, res);
    if (!ctx) return;

    try {
      const { data: slotRow } = await ctx.adminClient
        .from('timetables')
        .select('id, data')
        .eq('id', slotId)
        .eq('school_id', schoolId)
        .maybeSingle();
      if (!slotRow) return res.status(404).json({ error: 'Timetable slot not found.' });

      const slotData = (slotRow.data && typeof slotRow.data === 'object' ? slotRow.data : {}) as Record<string, unknown>;
      const [{ data: schRow }, { data: clsRow }] = await Promise.all([
        ctx.adminClient.from('schools').select('school_type').eq('id', schoolId).maybeSingle(),
        slotData.classId
          ? ctx.adminClient.from('classes').select('id, data').eq('id', String(slotData.classId)).eq('school_id', schoolId).maybeSingle()
          : Promise.resolve({ data: null }),
      ]);
      const clsData = (clsRow?.data && typeof clsRow.data === 'object' ? clsRow.data : {}) as Record<string, unknown>;
      const classDept = clsRow
        ? normServerDept(String(clsData.department || '')) ||
          inferServerClassDept(String(clsData.name || ''), String(schRow?.school_type || ''))
        : '';
      const slotDept = normServerDept(String(slotData.department || ''));
      const resolvedDepartment = classDept || slotDept;

      const authCheck = await canManageDepartmentTimetable({
        adminClient: ctx.adminClient,
        schoolId,
        uid: ctx.user.id,
        userEmail: ctx.user.email || '',
        isPlatformAdmin: ctx.isPlatformAdmin,
        targetDepartment: resolvedDepartment,
      });

      if (!authCheck.allowed) {
        return res.status(403).json({
          error: `Only Administrators or the Departmental Head for ${resolvedDepartment || 'this department'} can remove periods in this department.`,
        });
      }

      if (slotDept && classDept && slotDept.toLowerCase() !== classDept.toLowerCase()) {
        const slotDeptAuth = await canManageDepartmentTimetable({
          adminClient: ctx.adminClient,
          schoolId,
          uid: ctx.user.id,
          userEmail: ctx.user.email || '',
          isPlatformAdmin: ctx.isPlatformAdmin,
          targetDepartment: slotDept,
        });
        if (!slotDeptAuth.allowed) {
          return res.status(403).json({
            error: 'Departmental Heads cannot remove periods belonging to another department.',
          });
        }
      }

      const { error: delErr } = await ctx.adminClient
        .from('timetables')
        .delete()
        .eq('id', slotId)
        .eq('school_id', schoolId);
      if (delErr) throw delErr;

      return res.json({ ok: true });
    } catch (err) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to delete timetable slot.',
      });
    }
  });

  // =========================================================================
  // PLATFORM TEAM & ACCESS CONTROL (Owner-Only Management + Scoped Console APIs)
  // =========================================================================

  // List all hired platform team members (Owner ONLY)
  app.get('/api/admin/team', async (req, res) => {
    const ctx = await authenticateBearer(req, res);
    if (!ctx) return;
    if (!ctx.isPlatformAdmin) {
      return res.status(403).json({ error: 'Only the CEO of EduGap can view and manage the platform team.' });
    }
    try {
      const members = await readPlatformTeamMembers(ctx.adminClient);
      return res.json({ ok: true, members });
    } catch (err) {
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to load platform team.' });
    }
  });

  // Hire / add a new platform team member (Owner ONLY)
  app.post('/api/admin/team', async (req, res) => {
    const ctx = await authenticateBearer(req, res);
    if (!ctx) return;
    if (!ctx.isPlatformAdmin) {
      return res.status(403).json({ error: 'Only the CEO of EduGap can employ platform team members.' });
    }

    const body = (req.body || {}) as {
      fullName?: string;
      email?: string;
      phone?: string;
      password?: string;
      role?: ServerPlatformStaffRole;
      permissions?: string[];
      notes?: string;
      sendSms?: boolean;
      appOrigin?: string;
    };

    const fullName = String(body.fullName || '').trim();
    const email = String(body.email || '').trim().toLowerCase();
    const phone = String(body.phone || '').trim();
    const password = String(body.password || '');
    const role = body.role as ServerPlatformStaffRole;
    const notes = String(body.notes || '').trim();

    if (fullName.length < 2) return res.status(400).json({ error: 'Full name is required.' });
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ error: 'A valid email address is required.' });
    }
    if (email === getPlatformOwnerEmail()) {
      return res.status(400).json({ error: 'This email belongs to the CEO of EduGap.' });
    }
    if (!VALID_PLATFORM_STAFF_ROLES.has(role)) {
      return res.status(400).json({ error: 'Role must be System Administrator, Sales Manager, Technical Support, or Hiring Officer.' });
    }

    const permissions = sanitizeServerPlatformPermissions(body.permissions);
    if (permissions.length === 0) {
      return res.status(400).json({ error: 'Select at least one access permission for this team member.' });
    }

    try {
      const existingMembers = await readPlatformTeamMembers(ctx.adminClient);
      if (existingMembers.some((m) => m.email === email)) {
        return res.status(409).json({ error: 'A platform team member with this email already exists.' });
      }

      // Check if Supabase auth user already exists; if not, create with confirmed email
      let targetUserId = '';
      let createdNewAccount = false;
      const { data: userList } = await ctx.adminClient.auth.admin.listUsers({ perPage: 1000 });
      const existingAuth = (userList?.users || []).find(
        (u) => String(u.email || '').trim().toLowerCase() === email
      );

      if (existingAuth) {
        const { data: existingOwnerRow } = await ctx.adminClient
          .from('platform_admins')
          .select('uid')
          .eq('uid', existingAuth.id)
          .maybeSingle();
        if (existingOwnerRow) {
          return res.status(400).json({ error: 'This account belongs to the CEO of EduGap and cannot be added as a team member.' });
        }
        targetUserId = existingAuth.id;
        if (password && password.length < 8) {
          return res.status(400).json({ error: 'If setting a new password, it must be at least 8 characters long.' });
        }
        if (password) {
          await ctx.adminClient.auth.admin.updateUserById(targetUserId, {
            password,
            email_confirm: true,
          });
        } else if (!existingAuth.email_confirmed_at) {
          await ctx.adminClient.auth.admin.updateUserById(targetUserId, {
            email_confirm: true,
          });
        }
      } else {
        if (!password || password.length < 8) {
          return res.status(400).json({
            error: 'Please provide an initial password of at least 8 characters for the new staff account.',
          });
        }
        const { data: created, error: createErr } = await ctx.adminClient.auth.admin.createUser({
          email,
          password,
          email_confirm: true,
          user_metadata: { full_name: fullName, displayName: fullName, platformRole: role },
        });
        if (createErr || !created.user) {
          return res.status(400).json({ error: createErr?.message || 'Could not create team member account.' });
        }
        targetUserId = created.user.id;
        createdNewAccount = true;
      }

      // Upsert users_profile with role label (never school_id='platform' owner bypass in RLS!)
      await ctx.adminClient.from('users_profile').upsert({
        uid: targetUserId,
        email,
        display_name: fullName,
        role: `Platform: ${role}`,
        school_id: 'platform_staff',
        linked_student_ids: [],
        employee_id: '',
        status: 'active',
      });

      const nowIso = new Date().toISOString();
      const member: StoredPlatformTeamMember = {
        userId: targetUserId,
        email,
        fullName,
        phone: phone || undefined,
        role,
        permissions,
        status: 'active',
        notes: notes || undefined,
        createdByUid: ctx.user.id,
        createdByEmail: ctx.user.email || '',
        createdAt: nowIso,
        updatedAt: nowIso,
      };

      const nextMembers = [...existingMembers, member];
      await writePlatformTeamMembers(ctx.adminClient, nextMembers, ctx.user.email || 'owner');

      // Optionally notify via SMS using Arkesel
      let smsStatus: 'sent' | 'failed' | 'skipped' = 'skipped';
      let smsDetail = '';
      if (body.sendSms && phone) {
        const safeOrigin = (() => {
          const candidate = String(body.appOrigin || '').trim();
          try {
            const parsed = new URL(candidate);
            if (parsed.protocol === 'https:' || parsed.protocol === 'http:') return parsed.origin;
          } catch {
            // fallback below
          }
          return (process.env.APP_URL || '').trim().replace(/\/+$/, '') || 'https://schoolmgnsyt.edugap.uk';
        })();
        const loginUrl = `${safeOrigin}/owner-login`;
        const pwdLine = password ? ` Password: ${password}.` : '';
        const smsRes = await sendServerSms({
          adminClient: ctx.adminClient,
          recipient: phone,
          message: `Welcome to EDUGAP Team (${role})! Sign in at ${loginUrl} using Email: ${email}.${pwdLine} Please keep your credentials secure.`,
        });
        smsStatus = smsRes.status === 'delivered' ? 'sent' : 'failed';
        smsDetail = smsRes.detail || '';
      }

      await ctx.adminClient.from('platform_activities').insert({
        id: genId('act'),
        actor_uid: ctx.user.id,
        actor_email: ctx.user.email || '',
        action: 'PLATFORM_TEAM_MEMBER_ADDED',
        target_type: 'platform_team',
        target_id: targetUserId,
        summary: `Added ${fullName} (${email}) as ${role} with ${permissions.length} permission(s).`,
      });

      return res.json({
        ok: true,
        member,
        createdNewAccount,
        smsStatus,
        smsDetail,
      });
    } catch (err) {
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to add platform team member.' });
    }
  });

  // Update a platform team member's role, permissions, status, or details (Owner ONLY)
  app.put('/api/admin/team/:userId', async (req, res) => {
    const ctx = await authenticateBearer(req, res);
    if (!ctx) return;
    if (!ctx.isPlatformAdmin) {
      return res.status(403).json({ error: 'Only the CEO of EduGap can update platform team members.' });
    }

    const userId = String(req.params.userId || '').trim();
    if (!userId) return res.status(400).json({ error: 'userId is required.' });

    const body = (req.body || {}) as {
      fullName?: string;
      phone?: string;
      role?: ServerPlatformStaffRole;
      permissions?: string[];
      status?: 'active' | 'suspended';
      notes?: string;
      newPassword?: string;
    };

    try {
      const { data: ownerRow } = await ctx.adminClient
        .from('platform_admins')
        .select('uid')
        .eq('uid', userId)
        .maybeSingle();
      if (ownerRow) {
        return res.status(403).json({ error: 'CEO of EduGap accounts cannot be modified here.' });
      }
      if (typeof body.newPassword === 'string' && body.newPassword.trim().length > 0 && body.newPassword.trim().length < 8) {
        return res.status(400).json({ error: 'New password must be at least 8 characters long.' });
      }

      const members = await readPlatformTeamMembers(ctx.adminClient);
      const idx = members.findIndex((m) => m.userId === userId);
      if (idx === -1) return res.status(404).json({ error: 'Team member not found.' });

      const current = members[idx];
      const nextRole =
        body.role && VALID_PLATFORM_STAFF_ROLES.has(body.role) ? body.role : current.role;
      const nextPermissions =
        Array.isArray(body.permissions) ? sanitizeServerPlatformPermissions(body.permissions) : current.permissions;
      if (nextPermissions.length === 0) {
        return res.status(400).json({ error: 'At least one access permission must remain enabled.' });
      }
      const nextStatus: 'active' | 'suspended' =
        body.status === 'suspended' ? 'suspended' : body.status === 'active' ? 'active' : current.status;
      const nextName = typeof body.fullName === 'string' && body.fullName.trim().length >= 2
        ? body.fullName.trim()
        : current.fullName;

      const updated: StoredPlatformTeamMember = {
        ...current,
        fullName: nextName,
        phone: typeof body.phone === 'string' ? (body.phone.trim() || undefined) : current.phone,
        role: nextRole,
        permissions: nextPermissions,
        status: nextStatus,
        notes: typeof body.notes === 'string' ? (body.notes.trim() || undefined) : current.notes,
        updatedAt: new Date().toISOString(),
      };

      const nextMembers = [...members];
      nextMembers[idx] = updated;
      await writePlatformTeamMembers(ctx.adminClient, nextMembers, ctx.user.email || 'owner');

      // Keep users_profile synchronized
      await ctx.adminClient
        .from('users_profile')
        .update({
          display_name: nextName,
          role: `Platform: ${nextRole}`,
          status: nextStatus,
        })
        .eq('uid', userId);

      // Optional password reset
      if (typeof body.newPassword === 'string' && body.newPassword.trim().length >= 8) {
        await ctx.adminClient.auth.admin.updateUserById(userId, {
          password: body.newPassword.trim(),
        });
      }

      await ctx.adminClient.from('platform_activities').insert({
        id: genId('act'),
        actor_uid: ctx.user.id,
        actor_email: ctx.user.email || '',
        action: 'PLATFORM_TEAM_MEMBER_UPDATED',
        target_type: 'platform_team',
        target_id: userId,
        summary: `Updated ${updated.fullName} (${updated.email}): role=${updated.role}, status=${updated.status}, perms=${updated.permissions.length}.`,
      });

      return res.json({ ok: true, member: updated });
    } catch (err) {
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to update team member.' });
    }
  });

  // Remove a platform team member and optionally permanently delete their account from Supabase + Auth (Owner ONLY)
  app.delete('/api/admin/team/:userId', async (req, res) => {
    const ctx = await authenticateBearer(req, res);
    if (!ctx) return;
    if (!ctx.isPlatformAdmin) {
      return res.status(403).json({ error: 'Only the CEO of EduGap can remove platform team members.' });
    }

    const userId = String(req.params.userId || '').trim();
    if (!userId) return res.status(400).json({ error: 'userId is required.' });
    if (userId === ctx.user.id) {
      return res.status(400).json({ error: 'You cannot remove your own Owner account.' });
    }

    const deleteAccount =
      req.query.deleteAccount === 'true' ||
      Boolean((req.body as { deleteAccount?: boolean } | undefined)?.deleteAccount);

    try {
      const members = await readPlatformTeamMembers(ctx.adminClient);
      const removed = members.find((m) => m.userId === userId);
      if (!removed) return res.status(404).json({ error: 'Team member not found.' });

      const nextMembers = members.filter((m) => m.userId !== userId);
      await writePlatformTeamMembers(ctx.adminClient, nextMembers, ctx.user.email || 'owner');

      const { data: ownerRow } = await ctx.adminClient
        .from('platform_admins')
        .select('user_id')
        .eq('user_id', userId)
        .maybeSingle();

      if (deleteAccount && !ownerRow) {
        await deleteUserCompletelyFromSupabase({
          adminClient: ctx.adminClient,
          targetUid: userId,
          targetEmail: removed.email,
          targetPhone: removed.phone,
        });
      } else {
        await ctx.adminClient
          .from('users_profile')
          .update({ role: 'Unassigned', school_id: '', status: 'suspended' })
          .eq('uid', userId);
      }

      return res.json({ ok: true, deletedAccount: deleteAccount && !ownerRow });
    } catch (err) {
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to remove team member.' });
    }
  });

  // =========================================================================
  // RECRUITMENT & MANDATORY INTERVIEW SCHEDULING (CEO OF EDUGAP / HIRING OFFICER)
  // =========================================================================
  const PLATFORM_RECRUITMENT_SCOPE = 'platform_recruitment_registry';
  const VALID_RECRUITMENT_STAGES = new Set(['listed', 'interview', 'offered', 'hired', 'rejected']);

  type StoredRecruitmentApplicant = {
    id: string;
    fullName: string;
    email?: string;
    phone: string;
    position: string;
    department?: string;
    qualification?: string;
    notes?: string;
    stage: 'listed' | 'interview' | 'offered' | 'hired' | 'rejected';
    interviewDate?: string;
    interviewTime?: string;
    interviewVenue?: string;
    interviewNotes?: string;
    interviewSmsStatus?: string;
    interviewSmsDetail?: string;
    interviewScheduledAt?: string;
    interviewScheduledByEmail?: string;
    createdByEmail?: string;
    createdAt: string;
    updatedAt: string;
  };

  async function readRecruitmentApplicants(adminClient: SupabaseClient): Promise<StoredRecruitmentApplicant[]> {
    try {
      const stored = await readScopeSecrets<{ applicantsJson?: string }>(adminClient, PLATFORM_RECRUITMENT_SCOPE);
      if (!stored?.applicantsJson) return [];
      const parsed = JSON.parse(stored.applicantsJson);
      if (!Array.isArray(parsed)) return [];
      return parsed.filter(
        (a) => a && typeof a === 'object' && a.id && a.fullName && a.phone
      ) as StoredRecruitmentApplicant[];
    } catch {
      return [];
    }
  }

  async function writeRecruitmentApplicants(
    adminClient: SupabaseClient,
    applicants: StoredRecruitmentApplicant[],
    actorEmail: string
  ): Promise<void> {
    await writeScopeSecrets<{ applicantsJson: string }>(
      adminClient,
      PLATFORM_RECRUITMENT_SCOPE,
      { applicantsJson: JSON.stringify(applicants) },
      [],
      actorEmail || 'platform-owner'
    );
  }

  function formatInterviewDateHuman(isoDate: string): string {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate.trim());
    if (!m) return isoDate;
    const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
    if (Number.isNaN(d.getTime())) return isoDate;
    return d.toLocaleDateString('en-GB', {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      timeZone: 'UTC',
    });
  }

  function formatInterviewTimeHuman(hhmm: string): string {
    const m = /^(\d{2}):(\d{2})$/.exec(hhmm.trim());
    if (!m) return hhmm;
    const h24 = Number(m[1]);
    const mins = m[2];
    const suffix = h24 >= 12 ? 'PM' : 'AM';
    const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
    return `${h12}:${mins} ${suffix}`;
  }

  app.get('/api/admin/recruitment', async (req, res) => {
    const ctx = await authenticateBearer(req, res);
    if (!ctx) return;
    if (!hasPlatformPermission(ctx, 'manage_recruitment')) {
      return res.status(403).json({ error: 'Permission required: Recruitment & Interviews (CEO of EduGap or Hiring Officer).' });
    }
    try {
      const applicants = await readRecruitmentApplicants(ctx.adminClient);
      return res.json({ ok: true, applicants });
    } catch (err) {
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to load recruitment applicants.' });
    }
  });

  app.post('/api/admin/recruitment', async (req, res) => {
    const ctx = await authenticateBearer(req, res);
    if (!ctx) return;
    if (!hasPlatformPermission(ctx, 'manage_recruitment')) {
      return res.status(403).json({ error: 'Only the CEO of EduGap or an authorized Hiring Officer can add applicants.' });
    }

    const body = (req.body || {}) as {
      fullName?: string;
      phone?: string;
      email?: string;
      position?: string;
      department?: string;
      qualification?: string;
      notes?: string;
    };

    const fullName = String(body.fullName || '').trim().slice(0, 120);
    const phone = String(body.phone || '').trim().slice(0, 32);
    const email = String(body.email || '').trim().toLowerCase().slice(0, 160);
    const position = String(body.position || '').trim().slice(0, 120);
    const department = String(body.department || '').trim().slice(0, 80);
    const qualification = String(body.qualification || '').trim().slice(0, 140);
    const notes = String(body.notes || '').trim().slice(0, 500);

    if (fullName.length < 2) return res.status(400).json({ error: 'Applicant full name is required.' });
    if (phone.length < 7) return res.status(400).json({ error: 'A valid phone number is required so SMS alerts can be delivered.' });
    if (position.length < 2) return res.status(400).json({ error: 'Applied position is required.' });

    try {
      const existing = await readRecruitmentApplicants(ctx.adminClient);
      const nowIso = new Date().toISOString();
      const newApplicant: StoredRecruitmentApplicant = {
        id: genId('rec'),
        fullName,
        phone,
        ...(email ? { email } : {}),
        position,
        ...(department ? { department } : {}),
        ...(qualification ? { qualification } : {}),
        ...(notes ? { notes } : {}),
        stage: 'listed',
        createdByEmail: ctx.user.email || '',
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      const nextList = [newApplicant, ...existing];
      await writeRecruitmentApplicants(ctx.adminClient, nextList, ctx.user.email || '');

      await ctx.adminClient.from('platform_activities').insert({
        id: genId('act'),
        actor_uid: ctx.user.id,
        actor_email: ctx.user.email || '',
        action: 'RECRUITMENT_APPLICANT_ADDED',
        target_type: 'recruitmentApplicant',
        target_id: newApplicant.id,
        summary: `Added applicant ${fullName} for ${position} (Listed).`,
      });

      return res.json({ ok: true, applicant: newApplicant });
    } catch (err) {
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to create recruitment applicant.' });
    }
  });

  app.patch('/api/admin/recruitment/:applicantId', async (req, res) => {
    const applicantId = String(req.params.applicantId || '').trim();
    if (!applicantId) return res.status(400).json({ error: 'applicantId is required.' });

    const ctx = await authenticateBearer(req, res);
    if (!ctx) return;
    if (!hasPlatformPermission(ctx, 'manage_recruitment')) {
      return res.status(403).json({ error: 'Only the CEO of EduGap or an authorized Hiring Officer can update applicants.' });
    }

    const body = (req.body || {}) as {
      fullName?: string;
      phone?: string;
      email?: string;
      position?: string;
      department?: string;
      qualification?: string;
      notes?: string;
      stage?: string;
      interviewDate?: string;
      interviewTime?: string;
      interviewVenue?: string;
      interviewNotes?: string;
      sendSms?: boolean;
    };

    try {
      const existing = await readRecruitmentApplicants(ctx.adminClient);
      const idx = existing.findIndex((a) => a.id === applicantId);
      if (idx === -1) return res.status(404).json({ error: 'Applicant not found.' });

      const current = existing[idx];
      const targetStageRaw = body.stage !== undefined ? String(body.stage).trim().toLowerCase() : current.stage;
      if (!VALID_RECRUITMENT_STAGES.has(targetStageRaw)) {
        return res.status(400).json({ error: 'Stage must be listed, interview, offered, hired, or rejected.' });
      }
      const nextStage = targetStageRaw as StoredRecruitmentApplicant['stage'];

      const nextFullName = body.fullName !== undefined ? String(body.fullName).trim().slice(0, 120) : current.fullName;
      const nextPhone = body.phone !== undefined ? String(body.phone).trim().slice(0, 32) : current.phone;
      const nextEmail = body.email !== undefined ? String(body.email).trim().toLowerCase().slice(0, 160) : (current.email || '');
      const nextPosition = body.position !== undefined ? String(body.position).trim().slice(0, 120) : current.position;
      const nextDepartment = body.department !== undefined ? String(body.department).trim().slice(0, 80) : (current.department || '');
      const nextQualification = body.qualification !== undefined ? String(body.qualification).trim().slice(0, 140) : (current.qualification || '');
      const nextNotes = body.notes !== undefined ? String(body.notes).trim().slice(0, 500) : (current.notes || '');

      if (nextFullName.length < 2) return res.status(400).json({ error: 'Applicant full name is required.' });
      if (nextPhone.length < 7) return res.status(400).json({ error: 'A valid phone number is required.' });
      if (nextPosition.length < 2) return res.status(400).json({ error: 'Applied position is required.' });

      const interviewDate = body.interviewDate !== undefined ? String(body.interviewDate).trim() : (current.interviewDate || '');
      const interviewTime = body.interviewTime !== undefined ? String(body.interviewTime).trim() : (current.interviewTime || '');
      const interviewVenue = body.interviewVenue !== undefined ? String(body.interviewVenue).trim().slice(0, 240) : (current.interviewVenue || '');
      const interviewNotes = body.interviewNotes !== undefined ? String(body.interviewNotes).trim().slice(0, 320) : (current.interviewNotes || '');

      const movingToInterview = nextStage === 'interview';
      const scheduleProvided =
        body.interviewDate !== undefined ||
        body.interviewTime !== undefined ||
        body.interviewVenue !== undefined;
      const scheduleChanged =
        interviewDate !== (current.interviewDate || '') ||
        interviewTime !== (current.interviewTime || '') ||
        interviewVenue !== (current.interviewVenue || '');

      if (movingToInterview) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(interviewDate)) {
          return res.status(400).json({
            error: 'Interview date is required (YYYY-MM-DD) when moving an applicant to Interview.',
          });
        }
        if (!/^\d{2}:\d{2}$/.test(interviewTime)) {
          return res.status(400).json({
            error: 'Interview time is required (HH:MM) when moving an applicant to Interview.',
          });
        }
        if (interviewVenue.length < 2) {
          return res.status(400).json({
            error: 'Interview venue is required when moving an applicant to Interview.',
          });
        }
      }

      const nowIso = new Date().toISOString();
      let smsStatus = current.interviewSmsStatus;
      let smsDetail = current.interviewSmsDetail;
      let smsResult: { status: string; detail?: string } | undefined;

      const shouldSendInterviewSms =
        movingToInterview &&
        body.sendSms !== false &&
        (current.stage !== 'interview' || scheduleChanged || scheduleProvided || body.sendSms === true);

      if (shouldSendInterviewSms) {
        const prettyDate = formatInterviewDateHuman(interviewDate);
        const prettyTime = formatInterviewTimeHuman(interviewTime);
        const smsText = `EDUGAP RECRUITMENT: Dear ${nextFullName}, you have been invited for an interview for ${nextPosition}. Date: ${prettyDate}. Time: ${prettyTime}. Venue: ${interviewVenue}.${
          interviewNotes ? ` Note: ${interviewNotes}` : ''
        } Please arrive 15 minutes early.`;

        smsResult = await sendServerSms({
          adminClient: ctx.adminClient,
          senderId: 'EDUGAP',
          recipient: nextPhone,
          message: smsText,
        });
        smsStatus = smsResult.status;
        smsDetail = smsResult.detail || '';
      }

      const updated: StoredRecruitmentApplicant = {
        ...current,
        fullName: nextFullName,
        phone: nextPhone,
        email: nextEmail || undefined,
        position: nextPosition,
        department: nextDepartment || undefined,
        qualification: nextQualification || undefined,
        notes: nextNotes || undefined,
        stage: nextStage,
        ...(nextStage === 'interview' || current.interviewDate
          ? {
              interviewDate: interviewDate || undefined,
              interviewTime: interviewTime || undefined,
              interviewVenue: interviewVenue || undefined,
              interviewNotes: interviewNotes || undefined,
              interviewSmsStatus: smsStatus,
              interviewSmsDetail: smsDetail,
              interviewScheduledAt:
                shouldSendInterviewSms || scheduleChanged ? nowIso : current.interviewScheduledAt || nowIso,
              interviewScheduledByEmail:
                shouldSendInterviewSms || scheduleChanged
                  ? ctx.user.email || ''
                  : current.interviewScheduledByEmail,
            }
          : {}),
        updatedAt: nowIso,
      };

      const nextList = existing.map((a, i) => (i === idx ? updated : a));
      await writeRecruitmentApplicants(ctx.adminClient, nextList, ctx.user.email || '');

      await ctx.adminClient.from('platform_activities').insert({
        id: genId('act'),
        actor_uid: ctx.user.id,
        actor_email: ctx.user.email || '',
        action:
          nextStage === 'interview'
            ? 'RECRUITMENT_INTERVIEW_SCHEDULED'
            : `RECRUITMENT_STAGE_${nextStage.toUpperCase()}`,
        target_type: 'recruitmentApplicant',
        target_id: applicantId,
        summary:
          nextStage === 'interview'
            ? `Scheduled interview for ${nextFullName} (${nextPosition}) on ${interviewDate} at ${interviewTime}, Venue: ${interviewVenue}${
                smsResult ? ` · SMS: ${smsResult.status}` : ''
              }.`
            : `Moved ${nextFullName} (${nextPosition}) from ${current.stage} to ${nextStage}.`,
      });

      return res.json({ ok: true, applicant: updated, sms: smsResult });
    } catch (err) {
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to update applicant.' });
    }
  });

  app.delete('/api/admin/recruitment/:applicantId', async (req, res) => {
    const applicantId = String(req.params.applicantId || '').trim();
    if (!applicantId) return res.status(400).json({ error: 'applicantId is required.' });

    const ctx = await authenticateBearer(req, res);
    if (!ctx) return;
    if (!hasPlatformPermission(ctx, 'manage_recruitment')) {
      return res.status(403).json({ error: 'Only the CEO of EduGap or an authorized Hiring Officer can delete applicants.' });
    }

    try {
      const existing = await readRecruitmentApplicants(ctx.adminClient);
      const target = existing.find((a) => a.id === applicantId);
      if (!target) return res.status(404).json({ error: 'Applicant not found.' });

      const nextList = existing.filter((a) => a.id !== applicantId);
      await writeRecruitmentApplicants(ctx.adminClient, nextList, ctx.user.email || '');

      await ctx.adminClient.from('platform_activities').insert({
        id: genId('act'),
        actor_uid: ctx.user.id,
        actor_email: ctx.user.email || '',
        action: 'RECRUITMENT_APPLICANT_DELETED',
        target_type: 'recruitmentApplicant',
        target_id: applicantId,
        summary: `Removed applicant ${target.fullName} (${target.position}) from recruitment.`,
      });

      return res.json({ ok: true });
    } catch (err) {
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to delete applicant.' });
    }
  });

  // Permission-scoped workspace data loader for System Owner AND hired Platform Team members
  app.get('/api/admin/workspace-data', async (req, res) => {
    const ctx = await authenticateBearer(req, res);
    if (!ctx) return;
    if (!ctx.isPlatformStaff) {
      return res.status(403).json({ error: 'Platform staff access required.' });
    }

    const { adminClient } = ctx;
    const canOverview = hasPlatformPermission(ctx, 'view_overview');
    const canSchools =
      canOverview ||
      hasPlatformPermission(ctx, 'view_schools') ||
      hasPlatformPermission(ctx, 'manage_schools') ||
      hasPlatformPermission(ctx, 'delete_schools') ||
      hasPlatformPermission(ctx, 'manage_packages');
    const canApps = canOverview || hasPlatformPermission(ctx, 'manage_applications');
    const canUsers = canOverview || hasPlatformPermission(ctx, 'manage_users');
    const canLeads = canOverview || hasPlatformPermission(ctx, 'manage_leads');
    const canTickets = canOverview || hasPlatformPermission(ctx, 'manage_tickets');
    const canActivities = hasPlatformPermission(ctx, 'view_activities');

    try {
      const [schoolsRes, appsRes, usersRes, leadsRes, ticketsRes, actsRes, adminsCnt, staffCnt, stuCnt, parCnt] =
        await Promise.all([
          canSchools
            ? adminClient.from('schools').select('*').order('created_at', { ascending: false })
            : Promise.resolve({ data: [] }),
          canApps
            ? adminClient.from('school_applications').select('*').order('created_at', { ascending: false })
            : Promise.resolve({ data: [] }),
          canUsers
            ? adminClient.from('users_profile').select('*').order('created_at', { ascending: false })
            : Promise.resolve({ data: [] }),
          canLeads
            ? adminClient.from('patronage_leads').select('*').order('created_at', { ascending: false })
            : Promise.resolve({ data: [] }),
          canTickets
            ? adminClient.from('support_tickets').select('*').order('created_at', { ascending: false })
            : Promise.resolve({ data: [] }),
          canActivities
            ? adminClient.from('platform_activities').select('*').order('created_at', { ascending: false }).limit(60)
            : Promise.resolve({ data: [] }),
          canOverview
            ? adminClient
                .from('school_members')
                .select('*', { count: 'exact', head: true })
                .in('role', ['School Proprietor', 'Headteacher/Principal', 'School Administrator', 'Assistant Administrator'])
                .eq('status', 'active')
            : Promise.resolve({ count: 0 }),
          canOverview ? adminClient.from('employees').select('*', { count: 'exact', head: true }) : Promise.resolve({ count: 0 }),
          canOverview ? adminClient.from('students').select('*', { count: 'exact', head: true }) : Promise.resolve({ count: 0 }),
          canOverview ? adminClient.from('guardians').select('*', { count: 'exact', head: true }) : Promise.resolve({ count: 0 }),
        ]);

      return res.json({
        ok: true,
        isPlatformAdmin: ctx.isPlatformAdmin,
        platformRole: ctx.platformRole,
        platformPermissions: ctx.platformPermissions,
        schools: (schoolsRes.data || []).map((r) => mapSchoolRowToModel(r as Record<string, unknown>)),
        applications: (appsRes.data || []).map((r: Record<string, unknown>) => ({
          ...((r.data && typeof r.data === 'object' ? r.data : {}) as Record<string, unknown>),
          id: String(r.id),
          referenceNumber: String(r.reference_number || ''),
          status: String(r.status || 'pending'),
          approvedSchoolId: r.approved_school_id ? String(r.approved_school_id) : undefined,
          activationInviteId: r.activation_invite_id ? String(r.activation_invite_id) : undefined,
          createdAt: r.created_at ? new Date(String(r.created_at)).toISOString() : '',
          updatedAt: r.updated_at ? new Date(String(r.updated_at)).toISOString() : '',
        })),
        users: (usersRes.data || []).map((r) => mapProfileRowToModel(r as Record<string, unknown>)),
        leads: (leadsRes.data || []).map((r: Record<string, unknown>) => ({
          ...((r.data && typeof r.data === 'object' ? r.data : {}) as Record<string, unknown>),
          id: String(r.id),
          status: String(r.status || 'new'),
          createdAt: r.created_at ? new Date(String(r.created_at)).toISOString() : '',
          updatedAt: r.updated_at ? new Date(String(r.updated_at)).toISOString() : '',
        })),
        tickets: (ticketsRes.data || []).map((r: Record<string, unknown>) => ({
          ...((r.data && typeof r.data === 'object' ? r.data : {}) as Record<string, unknown>),
          id: String(r.id),
          schoolId: String(r.school_id || ''),
          createdByUid: String(r.created_by_uid || ''),
          status: String(r.status || 'open'),
          createdAt: r.created_at ? new Date(String(r.created_at)).toISOString() : '',
        })),
        activities: (actsRes.data || []).map((r: Record<string, unknown>) => ({
          id: String(r.id),
          actorUid: String(r.actor_uid || ''),
          actorEmail: String(r.actor_email || ''),
          action: String(r.action || ''),
          targetType: String(r.target_type || ''),
          targetId: String(r.target_id || ''),
          summary: String(r.summary || ''),
          createdAt: r.created_at ? new Date(String(r.created_at)).toISOString() : '',
        })),
        aggregates: {
          totalAdmins: adminsCnt.count || 0,
          totalStaff: staffCnt.count || 0,
          totalStudents: stuCnt.count || 0,
          totalParents: parCnt.count || 0,
        },
      });
    } catch (err) {
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to load platform workspace data.' });
    }
  });

  // Permission-checked Patronage Lead status update
  app.post('/api/admin/leads/:leadId/status', async (req, res) => {
    const ctx = await authenticateBearer(req, res);
    if (!ctx) return;
    if (!hasPlatformPermission(ctx, 'manage_leads')) {
      return res.status(403).json({ error: 'Permission required: Patronage & Sales Leads.' });
    }
    const leadId = String(req.params.leadId || '').trim();
    const status = String(req.body?.status || '').trim();
    if (!leadId || !status) return res.status(400).json({ error: 'leadId and status are required.' });
    try {
      const { data: existing } = await ctx.adminClient
        .from('patronage_leads')
        .select('data')
        .eq('id', leadId)
        .maybeSingle();
      if (!existing) return res.status(404).json({ error: 'Lead not found.' });
      const { error } = await ctx.adminClient
        .from('patronage_leads')
        .update({
          status,
          data: { ...((existing.data as Record<string, unknown>) || {}), status },
          updated_at: new Date().toISOString(),
        })
        .eq('id', leadId);
      if (error) throw error;
      return res.json({ ok: true });
    } catch (err) {
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to update lead status.' });
    }
  });

  // Permission-checked Support Ticket status update
  app.post('/api/admin/tickets/:ticketId/status', async (req, res) => {
    const ctx = await authenticateBearer(req, res);
    if (!ctx) return;
    if (!hasPlatformPermission(ctx, 'manage_tickets')) {
      return res.status(403).json({ error: 'Permission required: Support Tickets.' });
    }
    const ticketId = String(req.params.ticketId || '').trim();
    const status = String(req.body?.status || '').trim();
    if (!ticketId || !status) return res.status(400).json({ error: 'ticketId and status are required.' });
    try {
      const { data: existing } = await ctx.adminClient
        .from('support_tickets')
        .select('data')
        .eq('id', ticketId)
        .maybeSingle();
      if (!existing) return res.status(404).json({ error: 'Ticket not found.' });
      const { error } = await ctx.adminClient
        .from('support_tickets')
        .update({
          status,
          data: { ...((existing.data as Record<string, unknown>) || {}), status },
        })
        .eq('id', ticketId);
      if (error) throw error;
      return res.json({ ok: true });
    } catch (err) {
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to update support ticket.' });
    }
  });

  // Permission-checked permanent Patronage Lead delete
  app.delete('/api/admin/leads/:leadId', async (req, res) => {
    const ctx = await authenticateBearer(req, res);
    if (!ctx) return;
    if (!hasPlatformPermission(ctx, 'manage_leads')) {
      return res.status(403).json({ error: 'Permission required: Patronage Leads.' });
    }
    const leadId = String(req.params.leadId || '').trim();
    if (!leadId) return res.status(400).json({ error: 'leadId is required.' });
    try {
      await safeSupabaseDelete(ctx.adminClient.from('platform_activities').delete().eq('target_id', leadId));
      const { error } = await ctx.adminClient.from('patronage_leads').delete().eq('id', leadId);
      if (error) throw error;
      return res.json({ ok: true, deletedLeadId: leadId });
    } catch (err) {
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to delete patronage inquiry.' });
    }
  });

  // Permission-checked permanent Support Ticket delete
  app.delete('/api/admin/tickets/:ticketId', async (req, res) => {
    const ctx = await authenticateBearer(req, res);
    if (!ctx) return;
    if (!hasPlatformPermission(ctx, 'manage_tickets')) {
      return res.status(403).json({ error: 'Permission required: Support Tickets.' });
    }
    const ticketId = String(req.params.ticketId || '').trim();
    if (!ticketId) return res.status(400).json({ error: 'ticketId is required.' });
    try {
      await safeSupabaseDelete(ctx.adminClient.from('platform_activities').delete().eq('target_id', ticketId));
      const { error } = await ctx.adminClient.from('support_tickets').delete().eq('id', ticketId);
      if (error) throw error;
      return res.json({ ok: true, deletedTicketId: ticketId });
    } catch (err) {
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to delete support ticket.' });
    }
  });

  // Owner-only permanent Platform Activity delete (single entry or clear all)
  app.delete('/api/admin/activities/:activityId', async (req, res) => {
    const ctx = await authenticateBearer(req, res);
    if (!ctx) return;
    if (!ctx.isPlatformAdmin && !hasPlatformPermission(ctx, 'view_activities')) {
      return res.status(403).json({ error: 'Permission required to delete activity logs.' });
    }
    const activityId = String(req.params.activityId || '').trim();
    if (!activityId) return res.status(400).json({ error: 'activityId is required.' });
    try {
      const { error } = await ctx.adminClient.from('platform_activities').delete().eq('id', activityId);
      if (error) throw error;
      return res.json({ ok: true, deletedActivityId: activityId });
    } catch (err) {
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to delete activity log.' });
    }
  });

  app.delete('/api/admin/activities', async (req, res) => {
    const ctx = await authenticateBearer(req, res);
    if (!ctx) return;
    if (!ctx.isPlatformAdmin) {
      return res.status(403).json({ error: 'Only the CEO of EduGap can clear all activity logs.' });
    }
    try {
      const { error } = await ctx.adminClient.from('platform_activities').delete().neq('id', '');
      if (error) throw error;
      return res.json({ ok: true });
    } catch (err) {
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to clear activity logs.' });
    }
  });

  // Permission-checked Platform Config update (checks specific permission per section)
  app.post('/api/admin/config', async (req, res) => {
    const ctx = await authenticateBearer(req, res);
    if (!ctx) return;
    if (!ctx.isPlatformStaff) {
      return res.status(403).json({ error: 'Platform staff access required.' });
    }
    const body = (req.body || {}) as {
      plans?: unknown;
      pricingRules?: Record<string, unknown>;
      announcements?: unknown;
      defaultTrialDays?: number;
      section?: 'packages' | 'announcements' | 'privacy' | 'contact' | 'landing';
    };
    const requiredPerm: ServerPlatformPermissionKey =
      body.section === 'announcements'
        ? 'manage_announcements'
        : body.section === 'privacy'
          ? 'manage_privacy'
          : 'manage_packages';

    if (body.section === 'contact' || body.section === 'landing') {
      if (
        !ctx.isPlatformAdmin &&
        !hasPlatformPermission(ctx, 'manage_packages') &&
        !(body.section === 'landing' && hasPlatformPermission(ctx, 'manage_announcements'))
      ) {
        return res.status(403).json({
          error:
            body.section === 'landing'
              ? 'Only the CEO of EduGap or authorized team members can edit the home page.'
              : 'Only the CEO of EduGap can update contact settings.',
        });
      }
    } else if (!hasPlatformPermission(ctx, requiredPerm)) {
      return res.status(403).json({ error: `Permission required: ${requiredPerm}.` });
    }

    const sanitizeLandingImageUrl = (raw: unknown): string => {
      if (typeof raw !== 'string') return '';
      const val = raw.trim();
      if (!val) return '';
      if (val.length > 700_000) return '';
      if (val.startsWith('/') && !val.startsWith('//')) return val.slice(0, 500);
      if (/^data:image\/(png|jpeg|jpg|webp|gif);base64,[a-z0-9+/=]+$/i.test(val)) return val;
      try {
        const parsed = new URL(val);
        if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
          return parsed.toString().slice(0, 1000);
        }
      } catch {
        return '';
      }
      return '';
    };

    const sanitizeLandingText = (raw: unknown, maxLen = 600): string =>
      typeof raw === 'string' ? raw.trim().slice(0, maxLen) : '';

    const sanitizeLandingContent = (raw: unknown): Record<string, unknown> | null => {
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
      const src = raw as Record<string, unknown>;
      const cleanStats = Array.isArray(src.ecosystemStats)
        ? src.ecosystemStats.slice(0, 4).map((it) => {
            const o = (it && typeof it === 'object' ? it : {}) as Record<string, unknown>;
            return { value: sanitizeLandingText(o.value, 60), label: sanitizeLandingText(o.label, 140) };
          })
        : undefined;
      const cleanCapabilities = Array.isArray(src.capabilities)
        ? src.capabilities.slice(0, 4).map((it) => {
            const o = (it && typeof it === 'object' ? it : {}) as Record<string, unknown>;
            return { title: sanitizeLandingText(o.title, 140), description: sanitizeLandingText(o.description, 600) };
          })
        : undefined;
      const cleanPortals = Array.isArray(src.portals)
        ? src.portals.slice(0, 6).map((it) => {
            const o = (it && typeof it === 'object' ? it : {}) as Record<string, unknown>;
            return { title: sanitizeLandingText(o.title, 120), description: sanitizeLandingText(o.description, 500) };
          })
        : undefined;
      const cleanFaqs = Array.isArray(src.faqs)
        ? src.faqs
            .slice(0, 20)
            .map((it) => {
              const o = (it && typeof it === 'object' ? it : {}) as Record<string, unknown>;
              const q = sanitizeLandingText(o.q, 240);
              const a = sanitizeLandingText(o.a, 900);
              return q && a ? { q, a } : null;
            })
            .filter(Boolean)
        : undefined;

      return {
        heroTitle: sanitizeLandingText(src.heroTitle, 160),
        heroSubtitle: sanitizeLandingText(src.heroSubtitle, 260),
        heroTagline: sanitizeLandingText(src.heroTagline, 200),
        heroImageUrl: sanitizeLandingImageUrl(src.heroImageUrl),
        heroLoginButtonLabel: sanitizeLandingText(src.heroLoginButtonLabel, 60),
        heroRegisterButtonLabel: sanitizeLandingText(src.heroRegisterButtonLabel, 60),
        heroAboutButtonLabel: sanitizeLandingText(src.heroAboutButtonLabel, 60),
        heroWhatsAppButtonLabel: sanitizeLandingText(src.heroWhatsAppButtonLabel, 60),

        tickerBadgeLabel: sanitizeLandingText(src.tickerBadgeLabel, 60),
        tickerTrackAppLabel: sanitizeLandingText(src.tickerTrackAppLabel, 60),

        ecosystemHeading: sanitizeLandingText(src.ecosystemHeading, 160),
        ecosystemSubtitle: sanitizeLandingText(src.ecosystemSubtitle, 320),
        ecosystemImageUrl: sanitizeLandingImageUrl(src.ecosystemImageUrl),
        ecosystemEyebrow: sanitizeLandingText(src.ecosystemEyebrow, 80),
        ecosystemCardTitle: sanitizeLandingText(src.ecosystemCardTitle, 200),
        ecosystemCardBody: sanitizeLandingText(src.ecosystemCardBody, 700),
        ...(cleanStats ? { ecosystemStats: cleanStats } : {}),

        capabilitiesEyebrow: sanitizeLandingText(src.capabilitiesEyebrow, 80),
        capabilitiesHeading: sanitizeLandingText(src.capabilitiesHeading, 200),
        capabilitiesButtonLabel: sanitizeLandingText(src.capabilitiesButtonLabel, 60),
        ...(cleanCapabilities ? { capabilities: cleanCapabilities } : {}),

        portalsEyebrow: sanitizeLandingText(src.portalsEyebrow, 80),
        portalsHeading: sanitizeLandingText(src.portalsHeading, 200),
        ...(cleanPortals ? { portals: cleanPortals } : {}),

        pricingEyebrow: sanitizeLandingText(src.pricingEyebrow, 80),
        pricingHeading: sanitizeLandingText(src.pricingHeading, 200),

        trackAppEyebrow: sanitizeLandingText(src.trackAppEyebrow, 80),
        trackAppHeading: sanitizeLandingText(src.trackAppHeading, 160),
        trackAppSubtitle: sanitizeLandingText(src.trackAppSubtitle, 320),

        aboutEyebrow: sanitizeLandingText(src.aboutEyebrow, 80),
        aboutHeading: sanitizeLandingText(src.aboutHeading, 160),
        aboutBody: sanitizeLandingText(src.aboutBody, 900),
        aboutHoursLabel: sanitizeLandingText(src.aboutHoursLabel, 140),
        aboutApplyButtonLabel: sanitizeLandingText(src.aboutApplyButtonLabel, 60),
        aboutQuoteButtonLabel: sanitizeLandingText(src.aboutQuoteButtonLabel, 60),
        aboutWhatsAppButtonLabel: sanitizeLandingText(src.aboutWhatsAppButtonLabel, 60),

        faqEyebrow: sanitizeLandingText(src.faqEyebrow, 80),
        faqHeading: sanitizeLandingText(src.faqHeading, 200),
        ...(cleanFaqs ? { faqs: cleanFaqs } : {}),

        calloutHeading: sanitizeLandingText(src.calloutHeading, 160),
        calloutBody: sanitizeLandingText(src.calloutBody, 400),
        calloutRegisterButtonLabel: sanitizeLandingText(src.calloutRegisterButtonLabel, 60),
        calloutLoginButtonLabel: sanitizeLandingText(src.calloutLoginButtonLabel, 60),

        footerCopyrightLabel: sanitizeLandingText(src.footerCopyrightLabel, 140),
        footerPrivacyLabel: sanitizeLandingText(src.footerPrivacyLabel, 60),
        footerOwnerPortalLabel: sanitizeLandingText(src.footerOwnerPortalLabel, 60),
      };
    };

    try {
      const { data: existing } = await ctx.adminClient
        .from('platform_config')
        .select('*')
        .eq('id', 'global')
        .maybeSingle();
      const prev = (existing || {}) as Record<string, unknown>;
      const prevRules = (prev.pricing_rules && typeof prev.pricing_rules === 'object' ? prev.pricing_rules : {}) as Record<string, unknown>;

      const rawOwnerWaPhone =
        body.pricingRules && typeof body.pricingRules.ownerWhatsAppPhone === 'string'
          ? body.pricingRules.ownerWhatsAppPhone.trim().slice(0, 40)
          : '';
      const rawOwnerWaUrl =
        body.pricingRules && typeof body.pricingRules.ownerWhatsAppUrl === 'string'
          ? body.pricingRules.ownerWhatsAppUrl.trim().slice(0, 300)
          : '';
      const rawOwnerPhone =
        body.pricingRules && typeof body.pricingRules.ownerPhone === 'string'
          ? body.pricingRules.ownerPhone.trim().slice(0, 40)
          : '';
      const rawOwnerEmail =
        body.pricingRules && typeof body.pricingRules.ownerEmail === 'string'
          ? body.pricingRules.ownerEmail.trim().slice(0, 120)
          : '';
      const rawOwnerLocation =
        body.pricingRules && typeof body.pricingRules.ownerLocation === 'string'
          ? body.pricingRules.ownerLocation.trim().slice(0, 200)
          : '';
      const rawOwnerMapUrl =
        body.pricingRules && typeof body.pricingRules.ownerMapUrl === 'string'
          ? body.pricingRules.ownerMapUrl.trim().slice(0, 500)
          : '';

      if (body.section === 'contact') {
        if (rawOwnerWaUrl && !/^https?:\/\/([a-z0-9-]+\.)?whatsapp\.com\/|^https?:\/\/wa\.me\//i.test(rawOwnerWaUrl)) {
          return res.status(400).json({ error: 'Owner WhatsApp link must be a valid https://wa.me/ or https://chat.whatsapp.com/ URL.' });
        }
        if (rawOwnerEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawOwnerEmail)) {
          return res.status(400).json({ error: 'Please enter a valid owner email address.' });
        }
        if (rawOwnerMapUrl) {
          let validMapsUrl = false;
          try {
            const parsedMap = new URL(rawOwnerMapUrl);
            const h = parsedMap.hostname.toLowerCase();
            const p = parsedMap.pathname.toLowerCase();
            validMapsUrl =
              (parsedMap.protocol === 'https:' || parsedMap.protocol === 'http:') &&
              (h === 'maps.app.goo.gl' ||
                h === 'maps.google.com' ||
                (h === 'goo.gl' && p.startsWith('/maps')) ||
                ((h === 'google.com' || h === 'www.google.com' || h.endsWith('.google.com')) && p.startsWith('/maps')));
          } catch {
            validMapsUrl = false;
          }
          if (!validMapsUrl) {
            return res.status(400).json({ error: 'Google Maps link must be a valid https://maps.app.goo.gl/ or https://www.google.com/maps/ URL.' });
          }
        }
      }

      const sanitizedLanding =
        body.section === 'landing' && body.pricingRules
          ? sanitizeLandingContent(body.pricingRules.landingContent)
          : null;

      if (body.section === 'landing' && !sanitizedLanding) {
        return res.status(400).json({ error: 'Invalid website content payload.' });
      }

      const nextPayload: Record<string, unknown> = {
        id: 'global',
        plans: body.section === 'packages' && body.plans !== undefined ? body.plans : (prev.plans ?? []),
        pricing_rules:
          body.section === 'privacy' && body.pricingRules
            ? {
                ...prevRules,
                privacyPolicyTitle: body.pricingRules.privacyPolicyTitle,
                privacyPolicyText: body.pricingRules.privacyPolicyText,
                privacyPolicyUpdatedAt: body.pricingRules.privacyPolicyUpdatedAt,
              }
            : body.section === 'contact' && body.pricingRules
              ? {
                  ...prevRules,
                  ownerWhatsAppPhone: rawOwnerWaPhone,
                  ownerWhatsAppUrl: rawOwnerWaUrl,
                  ownerPhone: rawOwnerPhone,
                  ownerEmail: rawOwnerEmail,
                  ownerLocation: rawOwnerLocation,
                  ownerMapUrl: rawOwnerMapUrl,
                }
              : body.section === 'landing' && sanitizedLanding
                ? {
                    ...prevRules,
                    landingContent: sanitizedLanding,
                  }
                : body.section === 'packages' && body.pricingRules
                  ? { ...prevRules, ...body.pricingRules }
                  : prevRules,
        announcements:
          body.section === 'announcements' && body.announcements !== undefined
            ? body.announcements
            : (prev.announcements ?? []),
        default_trial_days:
          body.section === 'packages' && typeof body.defaultTrialDays === 'number'
            ? body.defaultTrialDays
            : (prev.default_trial_days ?? 14),
        updated_at: new Date().toISOString(),
      };

      const { error } = await ctx.adminClient.from('platform_config').upsert(nextPayload);
      if (error) throw error;
      return res.json({ ok: true });
    } catch (err) {
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to save platform configuration.' });
    }
  });

  // Permission-checked school portal invites listing (for Owner & Technical Support / System Admin)
  app.get('/api/admin/schools/:schoolId/invites', async (req, res) => {
    const ctx = await authenticateBearer(req, res);
    if (!ctx) return;
    if (!hasPlatformPermission(ctx, 'manage_schools')) {
      return res.status(403).json({ error: 'Permission required: Manage Schools.' });
    }
    const schoolId = String(req.params.schoolId || '').trim();
    try {
      const { data, error } = await ctx.adminClient
        .from('portal_invites')
        .select('*')
        .eq('school_id', schoolId)
        .order('created_at', { ascending: false });
      if (error) throw error;
      return res.json({
        ok: true,
        invites: (data || []).map((r) => mapInviteRowToModel(r as Record<string, unknown>)),
      });
    } catch (err) {
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to load school invites.' });
    }
  });

  // Permission-checked school metadata update (custom price, sender ID approval)
  app.post('/api/admin/schools/:schoolId/update-meta', async (req, res) => {
    const ctx = await authenticateBearer(req, res);
    if (!ctx) return;
    const schoolId = String(req.params.schoolId || '').trim();
    const updates = (req.body?.updates || {}) as Record<string, unknown>;
    const wantsPrice =
      'customSubscriptionPriceGhs' in updates ||
      'pricingModelApplied' in updates ||
      'subscriptionPlan' in updates;
    const wantsSchoolOps = Object.keys(updates).some(
      (k) =>
        k !== 'customSubscriptionPriceGhs' &&
        k !== 'pricingModelApplied' &&
        k !== 'subscriptionPlan'
    );

    if (wantsPrice && !hasPlatformPermission(ctx, 'manage_packages') && !hasPlatformPermission(ctx, 'manage_schools')) {
      return res.status(403).json({ error: 'Permission required: Pricing & Packages.' });
    }
    if (wantsSchoolOps && !hasPlatformPermission(ctx, 'manage_schools')) {
      return res.status(403).json({ error: 'Permission required: Manage Schools.' });
    }

    const allowedKeys = new Set([
      'subscriptionPlan',
      'customSubscriptionPriceGhs',
      'pricingModelApplied',
      'smsSenderId',
      'smsSenderStatus',
      'smsSenderMessage',
      'smsSenderApprovedAt',
      'smsSenderApprovalAck',
      'smsSenderApprovedName',
      'smsSenderRejectedReason',
      'smsSenderDecidedBy',
      'smsSenderDecidedAt',
    ]);
    const sanitized: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(updates)) {
      if (allowedKeys.has(k)) sanitized[k] = v;
    }
    if (Object.keys(sanitized).length === 0) {
      return res.status(400).json({ error: 'No permitted fields provided.' });
    }

    try {
      const { data: schRow, error: selErr } = await ctx.adminClient
        .from('schools')
        .select('*')
        .eq('id', schoolId)
        .maybeSingle();
      if (selErr) throw selErr;
      if (!schRow) return res.status(404).json({ error: 'School not found.' });
      const prevData = (schRow.data && typeof schRow.data === 'object' ? schRow.data : {}) as Record<string, unknown>;
      const patchRow: Record<string, unknown> = {
        data: { ...prevData, ...sanitized },
        updated_at: new Date().toISOString(),
      };
      if (typeof sanitized.subscriptionPlan === 'string' && sanitized.subscriptionPlan.trim()) {
        patchRow.subscription_plan = sanitized.subscriptionPlan.trim();
      }
      if ('customSubscriptionPriceGhs' in sanitized) {
        patchRow.custom_subscription_price_ghs =
          sanitized.customSubscriptionPriceGhs === null || sanitized.customSubscriptionPriceGhs === undefined
            ? null
            : Number(sanitized.customSubscriptionPriceGhs);
      }
      const { error: updErr } = await ctx.adminClient
        .from('schools')
        .update(patchRow)
        .eq('id', schoolId);
      if (updErr) throw updErr;
      return res.json({ ok: true });
    } catch (err) {
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to update school.' });
    }
  });
}

export async function settleSchoolFeePaymentOnServer(params: {
  adminClient: NonNullable<ReturnType<typeof getSupabaseAdminClient>['client']>;
  schoolId: string;
  reference: string;
  providerReference?: string;
  nextStatus: 'verified' | 'failed';
  gatewayMessage?: string;
  actorUid?: string;
  actorEmail?: string;
}): Promise<{
  settledNow: boolean;
  payment?: Record<string, unknown>;
  invoice?: Record<string, unknown>;
}> {
  const { adminClient, schoolId, reference, providerReference, nextStatus, gatewayMessage, actorUid, actorEmail } = params;
  const round2 = (n: number) => Math.round((Number.isFinite(n) ? n : 0) * 100) / 100;

  let { data: payRow } = await adminClient
    .from('payments')
    .select('id, student_id, reference, data')
    .eq('school_id', schoolId)
    .eq('reference', reference)
    .maybeSingle();

  if (!payRow && providerReference) {
    const { data: allPays } = await adminClient
      .from('payments')
      .select('id, student_id, reference, data')
      .eq('school_id', schoolId);
    payRow =
      (allPays || []).find((r) => {
        const d = (r.data && typeof r.data === 'object' ? r.data : {}) as Record<string, unknown>;
        return String(d.providerReference || '') === providerReference || String(r.reference || '') === reference;
      }) || null;
  }

  if (!payRow) return { settledNow: false };

  const curPay = (payRow.data && typeof payRow.data === 'object' ? payRow.data : {}) as Record<string, unknown>;
  const curStatus = String(curPay.status || 'pending');
  if (curStatus === 'verified' || curStatus === 'reversed') {
    const { data: invRowExisting } = curPay.invoiceId
      ? await adminClient
          .from('invoices')
          .select('id, data')
          .eq('id', String(curPay.invoiceId))
          .eq('school_id', schoolId)
          .maybeSingle()
      : { data: null };
    return {
      settledNow: false,
      payment: { ...curPay, id: String(payRow.id) },
      invoice: invRowExisting
        ? { ...((invRowExisting.data || {}) as Record<string, unknown>), id: String(invRowExisting.id) }
        : undefined,
    };
  }

  const nowIso = new Date().toISOString();
  const updatedPay = {
    ...curPay,
    id: String(payRow.id),
    status: nextStatus,
    ...(gatewayMessage ? { gatewayReason: gatewayMessage } : {}),
    ...(nextStatus === 'verified' ? { verifiedAt: nowIso } : {}),
  };

  await adminClient
    .from('payments')
    .update({ data: updatedPay, updated_at: nowIso })
    .eq('id', String(payRow.id))
    .eq('school_id', schoolId);

  let updatedInv: Record<string, unknown> | undefined;
  let settledNow = false;

  if (nextStatus === 'verified' && curPay.invoiceId) {
    const invId = String(curPay.invoiceId);
    const { data: invRow } = await adminClient
      .from('invoices')
      .select('id, data')
      .eq('id', invId)
      .eq('school_id', schoolId)
      .maybeSingle();

    if (invRow) {
      const invData = (invRow.data && typeof invRow.data === 'object' ? invRow.data : {}) as Record<string, unknown>;
      const payAmt = round2(Number(curPay.amount || 0));
      const nextPaid = round2(Number(invData.paidAmount || 0) + payAmt);
      const nextBalance = round2(Number(invData.totalAmount || 0) - nextPaid);
      const nextInvStatus = nextBalance < 0 ? 'overpaid' : nextBalance === 0 ? 'paid' : 'partial';

      updatedInv = {
        ...invData,
        id: String(invRow.id),
        paidAmount: nextPaid,
        balance: nextBalance,
        status: nextInvStatus,
      };

      await adminClient
        .from('invoices')
        .update({ data: updatedInv, updated_at: nowIso })
        .eq('id', invId)
        .eq('school_id', schoolId);

      const methodStr = String(curPay.method || 'Mobile Money');
      const resolvedPool: ServerFeePool =
        curPay.feePool === 'bus' || curPay.feePool === 'feeding' || curPay.feePool === 'academic'
          ? curPay.feePool
          : resolveServerInvoiceFeePool(invData);
      const glMeta = getSegregatedLedgerAccounts(resolvedPool, methodStr);
      await ensureSegregatedCoaAccounts(adminClient, schoolId);

      const jrnId = `jrn_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
      await adminClient.from('journal_entries').insert({
        id: jrnId,
        school_id: schoolId,
        data: {
          id: jrnId,
          schoolId,
          feePool: resolvedPool,
          entryNumber: `JRN-${Date.now().toString().slice(-6)}`,
          date: nowIso.slice(0, 10),
          description: `Verified ${glMeta.poolLabel} payment ${reference} (${methodStr})`,
          reference,
          lines: [
            { accountCode: glMeta.cashCode, accountName: glMeta.cashName, debit: payAmt, credit: 0 },
            { accountCode: glMeta.receivableCode, accountName: glMeta.receivableName, debit: 0, credit: payAmt },
          ],
          createdBy: actorEmail || 'gateway_verification',
          createdAt: nowIso,
        },
      });

      await adminClient.from('audit_logs').insert({
        id: `aud_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
        school_id: schoolId,
        data: {
          userUid: actorUid || 'gateway',
          userEmail: actorEmail || 'gateway_verification',
          action: 'PAYMENT_VERIFIED',
          entity: 'payments',
          recordId: String(payRow.id),
          summary: `Verified ${methodStr} [${resolvedPool}] payment ${reference} (${payAmt}) and deducted from invoice ${String(invData.invoiceNumber || invId)}`,
        },
      });

      settledNow = true;
    }
  }

  return { settledNow, payment: updatedPay, invoice: updatedInv };
}

