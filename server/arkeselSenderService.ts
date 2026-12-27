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

export const ALLOWED_SENDER_REPRESENTS = [
  'School / Educational Institution',
  'Business / Organization',
  'Personal',
  'Church / Religious Organization',
  'NGO / Non-Profit',
  'Other',
] as const;

export const ALLOWED_SENDER_DOC_MIME_TYPES = new Set([
  'application/pdf',
  'image/png',
  'image/jpeg',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
]);

export const MAX_SENDER_DOC_BYTES = 2 * 1024 * 1024; // 2 MB

export interface SenderAuthDocumentInput {
  name?: string;
  mimeType?: string;
  dataUrl?: string;
  size?: number;
}

export interface ValidatedSenderAuthDocument {
  name: string;
  mimeType: string;
  dataUrl: string;
  size: number;
}

export function sanitizeSenderId(raw?: string | null): string {
  return String(raw || '')
    .replace(/[^a-zA-Z0-9 _.-]/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim()
    .slice(0, 11)
    .toUpperCase();
}

export function validateArkeselSenderId(raw?: string | null): {
  valid: boolean;
  senderId: string;
  error?: string;
} {
  const rawStr = String(raw || '').trim();
  if (!rawStr) {
    return { valid: false, senderId: '', error: 'Sender ID is required.' };
  }
  if (/[^a-zA-Z0-9 _.-]/.test(rawStr)) {
    return {
      valid: false,
      senderId: sanitizeSenderId(rawStr),
      error: 'Sender ID can only contain letters, digits, spaces, underscores (_), dots (.), and hyphens (-).',
    };
  }
  const clean = sanitizeSenderId(rawStr);
  if (clean.length < 3 || clean.length > 11) {
    return {
      valid: false,
      senderId: clean,
      error: 'Sender ID must be between 3 and 11 characters.',
    };
  }
  const coreChars = clean.replace(/[\s_.-]+/g, '');
  if (!coreChars) {
    return {
      valid: false,
      senderId: clean,
      error: 'Sender ID must contain letters or digits.',
    };
  }
  if (/^\d+$/.test(coreChars)) {
    return {
      valid: false,
      senderId: clean,
      error: 'Sender ID cannot be digits only.',
    };
  }
  return { valid: true, senderId: clean };
}

export function validateSenderAuthDocument(
  input?: SenderAuthDocumentInput | null
): { ok: true; doc?: ValidatedSenderAuthDocument } | { ok: false; error: string } {
  if (!input || !input.dataUrl) return { ok: true };
  const rawName = String(input.name || 'authorization-letter').trim();
  const safeName = rawName.replace(/[^a-zA-Z0-9._ -]/g, '_').slice(0, 120) || 'authorization-letter';
  const dataUrl = String(input.dataUrl).trim();
  const match = /^data:([^;,]+);base64,([A-Za-z0-9+/=\s]+)$/.exec(dataUrl);
  if (!match) {
    return { ok: false, error: 'Invalid Letter of Authorization file format.' };
  }
  const mimeType = match[1].trim().toLowerCase();
  if (!ALLOWED_SENDER_DOC_MIME_TYPES.has(mimeType)) {
    return {
      ok: false,
      error: 'Letter of Authorization must be a PDF, DOC, DOCX, PNG, or JPG file.',
    };
  }
  const b64 = match[2].replace(/\s+/g, '');
  const estimatedBytes = Math.floor((b64.length * 3) / 4) - (b64.endsWith('==') ? 2 : b64.endsWith('=') ? 1 : 0);
  if (estimatedBytes <= 0 || estimatedBytes > MAX_SENDER_DOC_BYTES) {
    return {
      ok: false,
      error: 'Letter of Authorization must be 2 MB or smaller.',
    };
  }
  return {
    ok: true,
    doc: {
      name: safeName,
      mimeType,
      dataUrl: `data:${mimeType};base64,${b64}`,
      size: estimatedBytes,
    },
  };
}

export function sanitizeSenderRepresents(raw?: string | null): string {
  const val = String(raw || '').trim();
  const match = ALLOWED_SENDER_REPRESENTS.find((opt) => opt.toLowerCase() === val.toLowerCase());
  return match || 'School / Educational Institution';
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
  represents?: string;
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
  const representsLabel = sanitizeSenderRepresents(params.represents);
  const purposeText =
    String(params.description || '').trim() ||
    `Official ${representsLabel.toLowerCase()} SMS notifications, fee receipts, attendance alerts, and exam notices for ${
      params.companyName || 'partner school'
    }.`;

  const payload: Record<string, unknown> = {
    sender_id: cleanSender,
    company_name: String(params.companyName || 'EDUGAP Partner School').trim().slice(0, 120),
    use_case: 'Transactional',
    represents: representsLabel,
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
  represents?: string;
  authDoc?: ValidatedSenderAuthDocument;
  requestedByEmail?: string;
  isExplicitRequest?: boolean;
}): Promise<ArkeselSenderSyncResult> {
  const { data: sch } = await params.adminClient
    .from('schools')
    .select('id, name, data')
    .eq('id', params.schoolId)
    .maybeSingle();

  const prevData = (sch?.data && typeof sch.data === 'object' ? sch.data : {}) as Record<string, unknown>;
  const schoolName = params.schoolName || String(sch?.name || 'EDUGAP School');
  const validation = validateArkeselSenderId(params.senderId || String(prevData.smsSenderId || ''));
  const cleanSender = validation.senderId;
  const smsCreds = await resolvePlatformSmsCredentials(params.adminClient);
  const defaultSender = sanitizeSenderId(smsCreds.defaultSenderId);
  const representsLabel = params.represents
    ? sanitizeSenderRepresents(params.represents)
    : String(prevData.smsSenderRepresents || 'School / Educational Institution');

  if (!validation.valid) {
    return {
      configured: Boolean(smsCreds.apiKey),
      senderId: cleanSender,
      status: 'not_registered',
      approved: false,
      registered: false,
      autoSubmitted: false,
      newlyApproved: false,
      defaultSenderId: smsCreds.defaultSenderId,
      message: validation.error || 'Sender ID must be 3 to 11 valid characters.',
    };
  }

  // Persist explicit application metadata (represents & optional Letter of Authorization) right away
  // so the CEO of EduGap can review it even if Arkesel requires portal-side whitelisting or is unconfigured.
  const requestMetaPatch: Record<string, unknown> = params.isExplicitRequest
    ? {
        smsSenderId: cleanSender,
        smsSenderRepresents: representsLabel,
        smsSenderSubmittedAt: new Date().toISOString(),
        smsSenderRequestedByEmail: params.requestedByEmail || String(prevData.smsSenderRequestedByEmail || ''),
        smsSenderRejectedReason: '',
        ...(params.authDoc
          ? {
              smsSenderAuthDocName: params.authDoc.name,
              smsSenderAuthDocMime: params.authDoc.mimeType,
              smsSenderAuthDocSize: params.authDoc.size,
              smsSenderAuthDocDataUrl: params.authDoc.dataUrl,
              smsSenderHasAuthDoc: true,
            }
          : {}),
      }
    : {};

  if (params.isExplicitRequest && sch) {
    const reqNowIso = new Date().toISOString();
    await params.adminClient
      .from('schools')
      .update({
        data: {
          ...prevData,
          ...requestMetaPatch,
          updatedAt: reqNowIso,
        },
        updated_at: reqNowIso,
      })
      .eq('id', params.schoolId);
    Object.assign(prevData, requestMetaPatch);

    await params.adminClient
      .from('platform_activities')
      .insert({
        id: `act_${crypto.randomBytes(6).toString('hex')}`,
        actor_uid: 'school_admin',
        actor_email: params.requestedByEmail || '',
        action: 'SENDER_ID_REQUESTED',
        target_type: 'school',
        target_id: params.schoolId,
        summary: `${schoolName} requested SMS Sender ID "${cleanSender}" (${representsLabel})${
          params.authDoc ? ` with Letter of Authorization (${params.authDoc.name})` : ''
        }.`,
      })
      .then(() => null, () => null);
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
    const queuedStatus: SchoolSenderApprovalStatus = params.isExplicitRequest
      ? 'manual_required'
      : ((prevData.smsSenderStatus as SchoolSenderApprovalStatus) || 'not_registered');
    const queuedMsg = params.isExplicitRequest
      ? `Sender ID request "${cleanSender}" has been queued for the CEO of EduGap to add on Arkesel.`
      : 'Platform Arkesel SMS API Key is not configured yet.';
    if (params.isExplicitRequest && sch) {
      await params.adminClient
        .from('schools')
        .update({
          data: {
            ...prevData,
            smsSenderStatus: queuedStatus,
            smsSenderMessage: queuedMsg,
            updatedAt: new Date().toISOString(),
          },
          updated_at: new Date().toISOString(),
        })
        .eq('id', params.schoolId);
    }
    return {
      configured: false,
      senderId: cleanSender,
      status: queuedStatus,
      approved: false,
      registered: false,
      autoSubmitted: false,
      newlyApproved: false,
      defaultSenderId: smsCreds.defaultSenderId,
      message: queuedMsg,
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
      represents: representsLabel,
      callbackUrl,
    });

    const nextStatus: SchoolSenderApprovalStatus = regRes.ok
      ? 'pending'
      : regRes.manualRequired || params.isExplicitRequest
        ? 'manual_required'
        : 'not_registered';

    const fallbackNote = smsCreds.defaultSenderId
      ? ` Meanwhile, all school SMS automatically deliver using approved platform Sender ID "${smsCreds.defaultSenderId}".`
      : '';
    const finalMsg = regRes.ok
      ? `Submitted "${cleanSender}" to Arkesel and queued on the CEO of EduGap dashboard for tracking.${fallbackNote}`
      : `${regRes.message} Your request is now queued on the CEO of EduGap dashboard to add on Arkesel.${fallbackNote}`;

    if (sch) {
      await params.adminClient
        .from('schools')
        .update({
          data: {
            ...prevData,
            smsSenderId: cleanSender,
            smsSenderStatus: nextStatus,
            smsSenderSubmittedAt: prevData.smsSenderSubmittedAt || nowIso,
            smsSenderMessage: finalMsg,
            updatedAt: nowIso,
          },
          updated_at: nowIso,
        })
        .eq('id', params.schoolId);

      if ((regRes.ok || params.isExplicitRequest) && prevStatus !== nextStatus) {
        await createSchoolNotification(
          params.adminClient,
          params.schoolId,
          `SMS Sender ID Submitted: ${cleanSender}`,
          `Your school Sender ID request "${cleanSender}" (${representsLabel}) has been submitted to the CEO of EduGap & Arkesel for approval.${fallbackNote}`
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
