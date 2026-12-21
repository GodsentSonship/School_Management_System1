import crypto from 'crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { resolvePlatformSmsCredentials } from './gatewayConfigStore';

export type SchoolSenderApprovalStatus =
  | 'not_registered'
  | 'pending'
  | 'approved'
  | 'rejected'
  | 'manual_required';

export interface ArkeselSenderSyncResult {
  configured: boolean;
  senderId: string;
  status: SchoolSenderApprovalStatus;
  approved: boolean;
  registered: boolean;
  autoSubmitted: boolean;
  newlyApproved: boolean;
  defaultSenderId: string;
  message: string;
}

export function sanitizeSenderId(raw?: string | null): string {
  return String(raw || '')
    .replace(/[^a-zA-Z0-9 ]/g, '')
    .trim()
    .slice(0, 11)
    .toUpperCase();
}

function parseJsonSafe(rawText: string): Record<string, unknown> {
  if (!rawText) return {};
  try {
    return JSON.parse(rawText) as Record<string, unknown>;
  } catch {
    return { message: rawText.slice(0, 300) };
  }
}

export async function checkArkeselSenderStatus(
  apiKey: string,
  senderId: string
): Promise<{
  ok: boolean;
  httpStatus: number;
  registered: boolean;
  approved: boolean;
  rejected: boolean;
  verificationStatus: string;
  message: string;
  raw: Record<string, unknown>;
}> {
  const cleanSender = sanitizeSenderId(senderId);
  const resp = await fetch(
    `https://sms.arkesel.com/api/v3/sender-ids/${encodeURIComponent(cleanSender)}/status`,
    {
      headers: { 'api-key': apiKey },
    }
  );
  const rawText = await resp.text();
  const data = parseJsonSafe(rawText);

  if (resp.status === 404) {
    return {
      ok: true,
      httpStatus: 404,
      registered: false,
      approved: false,
      rejected: false,
      verificationStatus: 'not_registered',
      message: `"${cleanSender}" is not registered on Arkesel yet.`,
      raw: data,
    };
  }

  const inner = (data.data && typeof data.data === 'object' ? data.data : {}) as Record<string, unknown>;
  const vStatus = String(
    inner.verification_status || inner.status || data.status || (resp.ok ? 'pending' : 'unknown')
  )
    .trim()
    .toLowerCase();
  const approved = vStatus === 'approved' || vStatus === 'active';
  const rejected = vStatus === 'rejected' || vStatus === 'declined' || vStatus === 'disapproved';

  return {
    ok: resp.ok,
    httpStatus: resp.status,
    registered: resp.ok,
    approved,
    rejected,
    verificationStatus: vStatus,
    message: approved
      ? `"${cleanSender}" is approved and active on Arkesel.`
      : String(
          inner.verification_message ||
            inner.reason ||
            data.message ||
            `"${cleanSender}" status on Arkesel: ${vStatus}.`
        ),
    raw: data,
  };
}

export async function registerArkeselSenderId(params: {
  apiKey: string;
  senderId: string;
  companyName?: string;
  description?: string;
  callbackUrl?: string;
}): Promise<{
  ok: boolean;
  httpStatus: number;
  manualRequired: boolean;
  alreadyExists: boolean;
  message: string;
  details: Record<string, unknown>;
}> {
  const cleanSender = sanitizeSenderId(params.senderId);
  const purposeText =
    String(params.description || '').trim() ||
    `Official school SMS notifications, fee receipts, attendance alerts, and exam notices for ${
      params.companyName || 'partner school'
    }.`;

  const payload: Record<string, unknown> = {
    sender_id: cleanSender,
    company_name: String(params.companyName || 'EDUGAP Partner School').trim().slice(0, 120),
    use_case: 'Transactional',
    purpose: purposeText,
    description: purposeText,
  };
  if (params.callbackUrl && /^https?:\/\//i.test(params.callbackUrl)) {
    payload.callback_url = params.callbackUrl;
  }

  const resp = await fetch('https://sms.arkesel.com/api/v3/sender-ids/registrations', {
    method: 'POST',
    headers: {
      'api-key': params.apiKey,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  });
  const rawText = await resp.text();
  const data = parseJsonSafe(rawText);
  const msg = String(data.message || data.error || '');
  const code = String(data.code || '').toUpperCase();
  const lowerMsg = msg.toLowerCase();

  const alreadyExists =
    lowerMsg.includes('already') ||
    lowerMsg.includes('exists') ||
    lowerMsg.includes('taken');
  const manualRequired =
    code === 'SENDER_ID_REGISTER_ON_PORTAL' ||
    lowerMsg.includes('portal') ||
    lowerMsg.includes('dashboard');
  const ok = (resp.ok && String(data.status || '').toLowerCase() !== 'error') || alreadyExists;

  return {
    ok,
    httpStatus: resp.status,
    manualRequired: !ok && manualRequired,
    alreadyExists,
    message: ok
      ? msg || `Submitted "${cleanSender}" to Arkesel for approval.`
      : msg || `Arkesel could not auto-register "${cleanSender}" (HTTP ${resp.status}).`,
    details: data,
  };
}

async function createSchoolNotification(
  adminClient: SupabaseClient,
  schoolId: string,
  title: string,
  body: string
) {
  const notifId = `not_${crypto.randomBytes(6).toString('hex')}`;
  await adminClient
    .from('notifications')
    .insert({
      id: notifId,
      school_id: schoolId,
      data: {
        id: notifId,
        schoolId,
        category: 'System',
        title,
        body,
        read: false,
        createdAt: new Date().toISOString(),
      },
    })
    .then(() => null, () => null);
}

async function createSchoolAuditLog(
  adminClient: SupabaseClient,
  schoolId: string,
  action: string,
  summary: string
) {
  const auditId = `aud_${crypto.randomBytes(6).toString('hex')}`;
  await adminClient
    .from('audit_logs')
    .insert({
      id: auditId,
      school_id: schoolId,
      data: {
        id: auditId,
        schoolId,
        userUid: 'system',
        userEmail: 'arkesel-sync@edugap.app',
        action,
        entity: 'schools',
        recordId: schoolId,
        summary,
        createdAt: new Date().toISOString(),
      },
    })
    .then(() => null, () => null);
}

/**
 * Checks a school's Sender ID on Arkesel and automatically submits registration in the background
 * if it does not yet exist on Arkesel. When Arkesel approves the Sender ID, records approval
 * state and creates a School Administrator notification so all SMS can route under it.
 */
export async function syncAndAutoRegisterSchoolSenderId(params: {
  adminClient: SupabaseClient;
  schoolId: string;
  senderId?: string;
  schoolName?: string;
  baseOrigin?: string;
  autoRegister?: boolean;
}): Promise<ArkeselSenderSyncResult> {
  const { data: sch } = await params.adminClient
    .from('schools')
    .select('id, name, data')
    .eq('id', params.schoolId)
    .maybeSingle();

  const prevData = (sch?.data && typeof sch.data === 'object' ? sch.data : {}) as Record<string, unknown>;
  const schoolName = params.schoolName || String(sch?.name || 'EDUGAP School');
  const cleanSender = sanitizeSenderId(params.senderId || String(prevData.smsSenderId || ''));
  const smsCreds = await resolvePlatformSmsCredentials(params.adminClient);
  const defaultSender = sanitizeSenderId(smsCreds.defaultSenderId);

  if (!cleanSender || cleanSender.replace(/\s+/g, '').length < 3) {
    return {
      configured: Boolean(smsCreds.apiKey),
      senderId: cleanSender,
      status: 'not_registered',
      approved: false,
      registered: false,
      autoSubmitted: false,
      newlyApproved: false,
      defaultSenderId: smsCreds.defaultSenderId,
      message: 'Sender ID must be 3 to 11 alphanumeric characters.',
    };
  }

  // If the school explicitly chose the already-approved platform default Sender ID
  if (defaultSender && cleanSender === defaultSender) {
    const wasApproved = prevData.smsSenderStatus === 'approved' && prevData.smsSenderApprovedName === cleanSender;
    const nowIso = new Date().toISOString();
    if (sch) {
      await params.adminClient
        .from('schools')
        .update({
          data: {
            ...prevData,
            smsSenderId: cleanSender,
            smsSenderStatus: 'approved',
            smsSenderApprovedName: cleanSender,
            smsSenderApprovedAt: prevData.smsSenderApprovedAt || nowIso,
            smsSenderMessage: `"${cleanSender}" is an approved Arkesel Sender ID and active for all school SMS.`,
            updatedAt: nowIso,
          },
          updated_at: nowIso,
        })
        .eq('id', params.schoolId);
    }
    return {
      configured: Boolean(smsCreds.apiKey),
      senderId: cleanSender,
      status: 'approved',
      approved: true,
      registered: true,
      autoSubmitted: false,
      newlyApproved: !wasApproved,
      defaultSenderId: smsCreds.defaultSenderId,
      message: `"${cleanSender}" is approved on Arkesel and ready for all school SMS deliveries.`,
    };
  }

  if (!smsCreds.apiKey) {
    return {
      configured: false,
      senderId: cleanSender,
      status: 'not_registered',
      approved: false,
      registered: false,
      autoSubmitted: false,
      newlyApproved: false,
      defaultSenderId: smsCreds.defaultSenderId,
      message: 'Platform Arkesel SMS API Key is not configured yet.',
    };
  }

  const nowIso = new Date().toISOString();
  const prevStatus = String(prevData.smsSenderStatus || '');
  const prevApprovedName = sanitizeSenderId(String(prevData.smsSenderApprovedName || ''));

  try {
    const statusRes = await checkArkeselSenderStatus(smsCreds.apiKey, cleanSender);

    if (statusRes.approved) {
      const newlyApproved = prevStatus !== 'approved' || prevApprovedName !== cleanSender;
      const msg = `"${cleanSender}" is approved by Arkesel! All school SMS (parents, teachers, staff, fee receipts) can now be routed directly under "${cleanSender}".`;
      if (sch) {
        await params.adminClient
          .from('schools')
          .update({
            data: {
              ...prevData,
              smsSenderId: cleanSender,
              smsSenderStatus: 'approved',
              smsSenderApprovedName: cleanSender,
              smsSenderApprovedAt: newlyApproved ? nowIso : prevData.smsSenderApprovedAt || nowIso,
              ...(newlyApproved ? { smsSenderApprovalAck: false } : {}),
              smsSenderMessage: msg,
              updatedAt: nowIso,
            },
            updated_at: nowIso,
          })
          .eq('id', params.schoolId);
      }

      if (newlyApproved && sch) {
        await Promise.all([
          createSchoolNotification(
            params.adminClient,
            params.schoolId,
            `SMS Sender ID Approved: ${cleanSender}`,
            `Arkesel has approved "${cleanSender}" for ${schoolName}. Open Bulk SMS to route and forward all parent, teacher, and staff SMS alerts using "${cleanSender}".`
          ),
          createSchoolAuditLog(
            params.adminClient,
            params.schoolId,
            'SMS_SENDER_APPROVED',
            `Arkesel approved custom Sender ID "${cleanSender}".`
          ),
        ]);
      }

      return {
        configured: true,
        senderId: cleanSender,
        status: 'approved',
        approved: true,
        registered: true,
        autoSubmitted: false,
        newlyApproved,
        defaultSenderId: smsCreds.defaultSenderId,
        message: msg,
      };
    }

    if (statusRes.registered) {
      const nextStatus: SchoolSenderApprovalStatus = statusRes.rejected ? 'rejected' : 'pending';
      const fallbackNote = smsCreds.defaultSenderId
        ? ` Until approved, outgoing SMS automatically delivers via "${smsCreds.defaultSenderId}".`
        : '';
      const msg = statusRes.rejected
        ? `Arkesel rejected Sender ID "${cleanSender}": ${statusRes.message}`
        : `"${cleanSender}" is registered on Arkesel and awaiting approval (${statusRes.verificationStatus}).${fallbackNote}`;

      if (sch) {
        await params.adminClient
          .from('schools')
          .update({
            data: {
              ...prevData,
              smsSenderId: cleanSender,
              smsSenderStatus: nextStatus,
              smsSenderMessage: msg,
              updatedAt: nowIso,
            },
            updated_at: nowIso,
          })
          .eq('id', params.schoolId);

        if (statusRes.rejected && prevStatus !== 'rejected') {
          await Promise.all([
            createSchoolNotification(
              params.adminClient,
              params.schoolId,
              `SMS Sender ID Rejected: ${cleanSender}`,
              msg
            ),
            createSchoolAuditLog(
              params.adminClient,
              params.schoolId,
              'SMS_SENDER_REJECTED',
              msg
            ),
          ]);
        }
      }

      return {
        configured: true,
        senderId: cleanSender,
        status: nextStatus,
        approved: false,
        registered: true,
        autoSubmitted: false,
        newlyApproved: false,
        defaultSenderId: smsCreds.defaultSenderId,
        message: msg,
      };
    }

    // 404 Not Registered on Arkesel yet -> auto-register in the background if allowed
    if (params.autoRegister === false) {
      const msg = smsCreds.defaultSenderId
        ? `"${cleanSender}" is not registered on Arkesel yet. SMS will deliver via "${smsCreds.defaultSenderId}" until "${cleanSender}" is registered and approved.`
        : `"${cleanSender}" is not registered on Arkesel yet.`;
      return {
        configured: true,
        senderId: cleanSender,
        status: 'not_registered',
        approved: false,
        registered: false,
        autoSubmitted: false,
        newlyApproved: false,
        defaultSenderId: smsCreds.defaultSenderId,
        message: msg,
      };
    }

    const callbackUrl = params.baseOrigin ? `${params.baseOrigin.replace(/\/+$/, '')}/api/sms/sender-webhook` : undefined;
    const regRes = await registerArkeselSenderId({
      apiKey: smsCreds.apiKey,
      senderId: cleanSender,
      companyName: schoolName,
      callbackUrl,
    });

    const nextStatus: SchoolSenderApprovalStatus = regRes.ok
      ? 'pending'
      : regRes.manualRequired
        ? 'manual_required'
        : 'not_registered';

    const fallbackNote = smsCreds.defaultSenderId
      ? ` Meanwhile, all school SMS automatically deliver using approved platform Sender ID "${smsCreds.defaultSenderId}".`
      : '';
    const finalMsg = regRes.ok
      ? `Automatically submitted "${cleanSender}" to Arkesel for approval.${fallbackNote}`
      : `${regRes.message}${fallbackNote}`;

    if (sch) {
      await params.adminClient
        .from('schools')
        .update({
          data: {
            ...prevData,
            smsSenderId: cleanSender,
            smsSenderStatus: nextStatus,
            ...(regRes.ok ? { smsSenderSubmittedAt: nowIso } : {}),
            smsSenderMessage: finalMsg,
            updatedAt: nowIso,
          },
          updated_at: nowIso,
        })
        .eq('id', params.schoolId);

      if (regRes.ok && prevStatus !== 'pending') {
        await createSchoolNotification(
          params.adminClient,
          params.schoolId,
          `SMS Sender ID Submitted: ${cleanSender}`,
          `Your school Sender ID "${cleanSender}" was automatically created in Arkesel and is pending review.${fallbackNote}`
        );
      }
    }

    return {
      configured: true,
      senderId: cleanSender,
      status: nextStatus,
      approved: false,
      registered: regRes.ok,
      autoSubmitted: regRes.ok,
      newlyApproved: false,
      defaultSenderId: smsCreds.defaultSenderId,
      message: finalMsg,
    };
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : 'Unable to reach Arkesel Sender ID API.';
    return {
      configured: true,
      senderId: cleanSender,
      status: (prevData.smsSenderStatus as SchoolSenderApprovalStatus) || 'not_registered',
      approved: false,
      registered: false,
      autoSubmitted: false,
      newlyApproved: false,
      defaultSenderId: smsCreds.defaultSenderId,
      message: errMsg,
    };
  }
}

/**
 * Handles Arkesel Sender ID approval/rejection callback webhooks.
 */
export async function handleArkeselSenderWebhook(
  adminClient: SupabaseClient,
  payload: Record<string, unknown>
): Promise<{ updatedSchools: number; senderId: string; status: string }> {
  const cleanSender = sanitizeSenderId(String(payload.sender_id || payload.senderId || ''));
  const rawStatus = String(payload.status || payload.verification_status || '').trim().toLowerCase();
  const reason = String(payload.reason || payload.verification_message || payload.message || '').trim();

  if (!cleanSender) {
    return { updatedSchools: 0, senderId: '', status: rawStatus || 'ignored' };
  }

  const isApproved = rawStatus === 'approved' || rawStatus === 'active';
  const isRejected = rawStatus === 'rejected' || rawStatus === 'declined' || rawStatus === 'disapproved';
  const nextStatus: SchoolSenderApprovalStatus = isApproved ? 'approved' : isRejected ? 'rejected' : 'pending';

  const { data: schools } = await adminClient.from('schools').select('id, name, data');
  const nowIso = new Date().toISOString();
  let updatedSchools = 0;

  for (const row of schools || []) {
    const schData = (row.data && typeof row.data === 'object' ? row.data : {}) as Record<string, unknown>;
    const rowSender = sanitizeSenderId(String(schData.smsSenderId || ''));
    if (rowSender !== cleanSender) continue;

    const newlyApproved = isApproved && schData.smsSenderStatus !== 'approved';
    const message = isApproved
      ? `"${cleanSender}" has been approved by Arkesel! All school SMS are now active under "${cleanSender}".`
      : isRejected
        ? `Arkesel rejected Sender ID "${cleanSender}"${reason ? `: ${reason}` : '.'}`
        : `Arkesel updated "${cleanSender}" status to ${rawStatus || 'pending'}.`;

    await adminClient
      .from('schools')
      .update({
        data: {
          ...schData,
          smsSenderId: cleanSender,
          smsSenderStatus: nextStatus,
          ...(isApproved ? { smsSenderApprovedName: cleanSender, smsSenderApprovedAt: nowIso } : {}),
          ...(newlyApproved ? { smsSenderApprovalAck: false } : {}),
          smsSenderMessage: message,
          updatedAt: nowIso,
        },
        updated_at: nowIso,
      })
      .eq('id', String(row.id));

    if (newlyApproved || isRejected) {
      await Promise.all([
        createSchoolNotification(
          adminClient,
          String(row.id),
          isApproved ? `SMS Sender ID Approved: ${cleanSender}` : `SMS Sender ID Update: ${cleanSender}`,
          isApproved
            ? `Arkesel approved "${cleanSender}" for ${String(row.name)}. Open Bulk SMS to route and forward all parent, teacher, and staff SMS alerts under "${cleanSender}".`
            : message
        ),
        createSchoolAuditLog(
          adminClient,
          String(row.id),
          isApproved ? 'SMS_SENDER_APPROVED' : 'SMS_SENDER_REJECTED',
          message
        ),
      ]);
    }
    updatedSchools += 1;
  }

  return { updatedSchools, senderId: cleanSender, status: nextStatus };
}
