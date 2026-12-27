import React, { useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  ExternalLink,
  Eye,
  FileText,
  Send,
  Trash2,
  Upload,
} from 'lucide-react';
import type { School } from '../../types/edugap';
import { registerSchoolSenderId } from '../../services/edugapService';
import { Button, Input, Modal, Select } from '../ui/Primitives';

interface RequestSenderIdModalProps {
  open: boolean;
  onClose: () => void;
  school: School;
  onSubmitted?: (result: {
    senderId: string;
    status?: School['smsSenderStatus'];
    message: string;
    represents: string;
    hasAuthDoc: boolean;
    authDocName?: string;
  }) => void;
}

const REPRESENTS_OPTIONS = [
  'School / Educational Institution',
  'Business / Organization',
  'Personal',
  'Church / Religious Organization',
  'NGO / Non-Profit',
  'Other',
] as const;

const ALLOWED_EXTENSIONS = ['.pdf', '.doc', '.docx', '.png', '.jpg', '.jpeg'];
const ALLOWED_MIME_TYPES = new Set([
  'application/pdf',
  'image/png',
  'image/jpeg',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
]);
const MAX_FILE_BYTES = 2 * 1024 * 1024; // 2 MB

function validateSenderInput(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return 'Enter a Sender ID (3 to 11 characters).';
  if (/[^a-zA-Z0-9 _.-]/.test(trimmed)) {
    return 'Only letters, digits, spaces, underscores (_), dots (.), and hyphens (-) are allowed.';
  }
  if (trimmed.length < 3 || trimmed.length > 11) {
    return 'Sender ID must be between 3 and 11 characters.';
  }
  const core = trimmed.replace(/[\s_.-]+/g, '');
  if (!core) return 'Sender ID must include letters or digits.';
  if (/^\d+$/.test(core)) return 'Sender ID cannot be digits only.';
  return null;
}

function downloadTemplate(kind: 'business' | 'personal', school: School, senderId: string) {
  const today = new Date().toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'long',
    year: 'numeric',
  });
  const displaySender = (senderId || school.smsSenderId || 'SCHOOLID').toUpperCase();
  const content =
    kind === 'business'
      ? `LETTER OF AUTHORIZATION (SCHOOL / BUSINESS SENDER ID)

Date: ${today}

To: The Sender ID Whitelisting Team
Arkesel / Mobile Network Operators (Ghana)

Subject: Authorization to Register SMS Sender ID "${displaySender}"

Dear Sir/Madam,

We, ${school.name} (School Code: ${school.schoolCode || 'N/A'}), located at ${school.town || 'Ghana'}, hereby authorize EDUGAP to register and use the Sender ID "${displaySender}" on our behalf for sending official transactional SMS notifications to parents, guardians, teachers, and staff (including fee reminders, attendance notices, academic results, and school announcements).

We confirm that "${displaySender}" accurately represents our institution and we accept full responsibility for all messages dispatched using this Sender ID.

Yours faithfully,

_______________________________
Name:
Title (Headteacher / Proprietor / Administrator):
Phone: ${school.phone || ''}
Email: ${school.email || ''}
Official School Stamp:
`
      : `LETTER OF AUTHORIZATION (PERSONAL / GROUP SENDER ID)

Date: ${today}

To: The Sender ID Whitelisting Team
Arkesel / Mobile Network Operators (Ghana)

Subject: Authorization to Register SMS Sender ID "${displaySender}"

Dear Sir/Madam,

I/We hereby authorize EDUGAP to register and use the Sender ID "${displaySender}" on behalf of ${school.name} for sending official group announcements, notices, and informational SMS updates to authorized members, parents, and staff.

I/We confirm that "${displaySender}" does not infringe upon any third-party brand or trademark and accept full responsibility for messages sent using this Sender ID.

Sincerely,

_______________________________
Full Name:
Role / Group Position:
Phone: ${school.phone || ''}
Email: ${school.email || ''}
Signature:
`;

  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download =
    kind === 'business'
      ? `${displaySender.replace(/[^a-zA-Z0-9_-]/g, '_')}_business_auth_letter.txt`
      : `${displaySender.replace(/[^a-zA-Z0-9_-]/g, '_')}_personal_auth_letter.txt`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export const RequestSenderIdModal: React.FC<RequestSenderIdModalProps> = ({
  open,
  onClose,
  school,
  onSubmitted,
}) => {
  const initialId =
    school.smsSenderId && school.smsSenderId.toUpperCase() !== 'EDUGAP'
      ? school.smsSenderId
      : '';
  const [senderId, setSenderId] = useState(initialId);
  const [represents, setRepresents] = useState<string>(
    school.smsSenderRepresents || 'School / Educational Institution'
  );
  const [authDoc, setAuthDoc] = useState<{
    name: string;
    mimeType: string;
    dataUrl: string;
    size: number;
  } | null>(null);
  const [showReference, setShowReference] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setErrorMsg('');
    const file = e.target.files?.[0];
    if (!file) return;
    const lowerName = file.name.toLowerCase();
    const extOk = ALLOWED_EXTENSIONS.some((ext) => lowerName.endsWith(ext));
    if (!ALLOWED_MIME_TYPES.has(file.type) && !extOk) {
      setErrorMsg('Please upload a PDF, DOC, DOCX, PNG, or JPG file.');
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }
    if (file.size > MAX_FILE_BYTES) {
      setErrorMsg('Letter of Authorization file must be 2 MB or smaller.');
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      if (!result) {
        setErrorMsg('Could not read the selected file.');
        return;
      }
      setAuthDoc({
        name: file.name,
        mimeType: file.type || 'application/octet-stream',
        dataUrl: result,
        size: file.size,
      });
    };
    reader.onerror = () => setErrorMsg('Could not read the selected file.');
    reader.readAsDataURL(file);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');
    const validationError = validateSenderInput(senderId);
    if (validationError) {
      setErrorMsg(validationError);
      return;
    }
    const cleanSender = senderId.trim().slice(0, 11).toUpperCase();
    setSubmitting(true);
    try {
      const res = await registerSchoolSenderId(school.id, cleanSender, {
        represents,
        authDocument: authDoc || undefined,
      });
      setSuccessMsg(
        res.message ||
          `Sender ID request "${cleanSender}" submitted to the CEO of EduGap and Arkesel.`
      );
      if (onSubmitted) {
        onSubmitted({
          senderId: res.senderId || cleanSender,
          status: res.status || (res.approved ? 'approved' : 'manual_required'),
          message: res.message,
          represents,
          hasAuthDoc: Boolean(authDoc || school.smsSenderHasAuthDoc),
          authDocName: authDoc?.name || school.smsSenderAuthDocName,
        });
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Unable to submit Sender ID request.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const liveError = senderId.length > 0 ? validateSenderInput(senderId) : null;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Request New Sender ID"
      subtitle={`Set a custom Arkesel Sender ID for ${school.name} on EDUGAP's shared Arkesel account`}
      maxWidth="max-w-2xl"
    >
      <div className="space-y-4 text-xs">
        {/* Arkesel Rules & Info Card */}
        <div className="rounded-xl border border-slate-200 bg-slate-50/90 p-4 space-y-3 dark:border-slate-700 dark:bg-slate-800/60">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <h4 className="font-semibold text-slate-900 dark:text-white text-[13px]">
                Sender ID rules
              </h4>
              <ul className="list-disc pl-4 space-y-1 text-slate-600 dark:text-slate-300 leading-relaxed">
                <li>3 to 11 characters: letters, digits, spaces, underscores, dots and hyphens.</li>
                <li>Not digits only, and not a brand or company name you do not own.</li>
              </ul>
            </div>
            <div className="space-y-1.5">
              <h4 className="font-semibold text-slate-900 dark:text-white text-[13px]">
                When you submit
              </h4>
              <ul className="list-disc pl-4 space-y-1 text-slate-600 dark:text-slate-300 leading-relaxed">
                <li>A sender ID for Ghana is free.</li>
                <li>
                  Your request goes straight to the <strong>CEO of EduGap</strong> dashboard and
                  Arkesel. Attach a Letter of Authorization below (or submit now and upload later)
                  so we can whitelist this Sender ID with the mobile operators.
                </li>
              </ul>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200/80 dark:border-slate-700">
            <div className="flex flex-wrap items-center gap-1.5 text-slate-700 dark:text-slate-300">
              <Download className="h-3.5 w-3.5 text-slate-500" />
              <span className="font-medium">Templates:</span>
              <button
                type="button"
                onClick={() => downloadTemplate('business', school, senderId)}
                className="text-indigo-700 hover:underline font-medium cursor-pointer dark:text-indigo-400"
              >
                Letter for a business
              </button>
              <span className="text-slate-400">·</span>
              <button
                type="button"
                onClick={() => downloadTemplate('personal', school, senderId)}
                className="text-indigo-700 hover:underline font-medium cursor-pointer dark:text-indigo-400"
              >
                Letter for personal or group use
              </button>
            </div>
            <button
              type="button"
              onClick={() => setShowReference((prev) => !prev)}
              className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700 hover:underline cursor-pointer dark:text-emerald-400"
            >
              <Eye className="h-3.5 w-3.5" />
              {showReference ? 'Hide Arkesel Reference' : 'View Arkesel Reference Form'}
            </button>
          </div>
        </div>

        {showReference && (
          <div className="rounded-xl border border-indigo-200 bg-indigo-50/40 p-3 space-y-2 dark:border-indigo-900 dark:bg-indigo-950/20">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold text-indigo-950 dark:text-indigo-200">
                Arkesel Portal Reference (sms.arkesel.com/user/sms/senderid/list)
              </span>
              <a
                href="https://sms.arkesel.com/user/sms/senderid/list"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-indigo-700 hover:underline dark:text-indigo-400"
              >
                Open Arkesel List <ExternalLink className="h-3 w-3" />
              </a>
            </div>
            <img
              src="/assets/aistudio/image_0abce631.png"
              alt="Arkesel Request New Sender ID reference form"
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700"
            />
          </div>
        )}

        {errorMsg && (
          <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
        )}

        {successMsg && (
          <div className="flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200">
            <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5 text-emerald-700 dark:text-emerald-400" />
            <span>{successMsg}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="font-semibold text-slate-800 dark:text-slate-200">
                  Sender ID<span className="text-red-600 ml-0.5">*</span>
                </label>
                <span className="font-mono text-[11px] text-slate-500">
                  {senderId.length}/11
                </span>
              </div>
              <Input
                maxLength={11}
                required
                placeholder="e.g. EDUGAP SCH"
                value={senderId}
                onChange={(e) => {
                  setErrorMsg('');
                  setSuccessMsg('');
                  setSenderId(
                    e.target.value.replace(/[^a-zA-Z0-9 _.-]/g, '').toUpperCase()
                  );
                }}
                className="font-mono uppercase tracking-wide"
              />
              {liveError && (
                <p className="mt-1 text-[11px] text-red-600 dark:text-red-400">{liveError}</p>
              )}
            </div>

            <div>
              <label className="block font-semibold text-slate-800 dark:text-slate-200 mb-1">
                What does this sender ID represent?<span className="text-red-600 ml-0.5">*</span>
              </label>
              <Select
                value={represents}
                onChange={(e) => setRepresents(e.target.value)}
              >
                {REPRESENTS_OPTIONS.map((opt) => (
                  <option key={opt} value={opt}>
                    {opt}
                  </option>
                ))}
              </Select>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 p-4 space-y-3 dark:border-slate-700">
            <div>
              <h4 className="font-semibold text-slate-900 dark:text-white text-[13px]">
                Documents for the mobile operators (needed later, not now)
              </h4>
              <p className="text-[11px] text-slate-500 mt-0.5 leading-relaxed">
                You can send your request without them, but mobile operators can only whitelist this
                Sender ID once we have the Letter of Authorization. Attach it now or send it later.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
              <div className="space-y-1.5">
                <label className="block font-medium text-slate-700 dark:text-slate-300">
                  Letter of Authorization
                </label>
                <div className="flex items-center gap-2">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".pdf,.doc,.docx,.png,.jpg,.jpeg"
                    onChange={handleFileChange}
                    className="hidden"
                    id="sender-auth-doc-input"
                  />
                  <label
                    htmlFor="sender-auth-doc-input"
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-800 hover:bg-slate-50 cursor-pointer dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100"
                  >
                    <Upload className="h-3.5 w-3.5" /> Choose File
                  </label>
                  <span className="text-[11px] text-slate-500 truncate">
                    {authDoc ? `${authDoc.name}` : 'PDF, DOC, PNG, JPG (max 2 MB)'}
                  </span>
                </div>
                {authDoc && (
                  <div className="flex items-center justify-between gap-2 rounded-lg bg-emerald-50 px-2.5 py-1.5 text-[11px] text-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200">
                    <span className="inline-flex items-center gap-1.5 truncate">
                      <FileText className="h-3.5 w-3.5 shrink-0" />
                      <span className="truncate">{authDoc.name}</span>
                      <span className="font-mono text-emerald-700 dark:text-emerald-400">
                        ({formatFileSize(authDoc.size)})
                      </span>
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setAuthDoc(null);
                        if (fileInputRef.current) fileInputRef.current.value = '';
                      }}
                      className="text-red-600 hover:text-red-800 cursor-pointer shrink-0"
                      aria-label="Remove attached file"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                )}
              </div>

              <div className="space-y-1">
                <label className="block font-medium text-slate-700 dark:text-slate-300">
                  Government issued ID (ECOWAS card)
                </label>
                <p className="text-[11px] text-slate-500 leading-relaxed">
                  Your identity is already verified on EDUGAP&apos;s central Arkesel account, so you
                  do not need to upload an ID.
                </p>
              </div>
            </div>
          </div>

          <div className="rounded-lg border border-blue-200 bg-blue-50/70 px-3 py-2 text-[11px] text-blue-950 dark:border-blue-900 dark:bg-blue-950/30 dark:text-blue-200">
            Once submitted, this request immediately appears on the{' '}
            <strong>CEO of EduGap Dashboard</strong> for tracking and Arkesel whitelisting. As soon
            as it is approved, your administrator platform automatically updates to{' '}
            <strong>Approved</strong>.
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
            <Button type="button" variant="outline" onClick={onClose}>
              {successMsg ? 'Done' : 'Cancel'}
            </Button>
            <Button type="submit" disabled={submitting || Boolean(liveError) || !senderId.trim()}>
              <Send className="h-3.5 w-3.5" />
              {submitting ? 'Submitting Request...' : 'Submit Sender ID Request'}
            </Button>
          </div>
        </form>
      </div>
    </Modal>
  );
};
