import React, { useEffect, useMemo, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { AlertCircle, CalendarCheck, Coins, MessageSquare, QrCode, RefreshCw, Send } from 'lucide-react';
import type {
  AttendanceRecord,
  ClassRoom,
  Employee,
  Invoice,
  School,
  SmsLog,
  Student,
} from '../../types/edugap';
import {
  createTenantRecord,
  saveSchoolSmsSettings,
  sendSchoolSmsDispatch,
  syncSchoolSenderStatus,
} from '../../services/edugapService';
import { buildApiUrl, parseJsonResponse, safeReadJsonOrNull } from '../../lib/supabase';
import { formatChildrenSummary, formatDate, getInitials, normalizePhoneKey } from '../../lib/utils';
import { Button, Card, Input, Modal, Select, Textarea } from '../ui/Primitives';
import { SmsTopUpModal } from '../modals/SmsTopUpModal';
import { RequestSenderIdModal } from '../modals/RequestSenderIdModal';
import { ClockTimerBiometricPanel } from '../hr/ClockTimerBiometricPanel';

interface CommunicationAttendanceModuleProps {
  mode: 'sms' | 'attendance';
  school: School;
  students: Student[];
  employees: Employee[];
  classes: ClassRoom[];
  invoices: Invoice[];
  attendance: AttendanceRecord[];
  smsLogs: SmsLog[];
  allowedTabs?: ('sms' | 'student_att' | 'staff_att' | 'qr')[];
  canConfigureBiometrics?: boolean;
  onSchoolUpdated?: (school: School) => void;
}

const SMS_TEMPLATES = [
  { id: 'fee_reminder', label: 'Outstanding Fee Reminder', text: 'Dear Parent, kindly settle your ward {student_name} outstanding school fees balance before Friday. Thank you - {school_name}.' },
  { id: 'absence', label: 'Absence Notification', text: 'Dear Parent, {student_name} was marked absent from class today. Please contact the school office if needed. - {school_name}.' },
  { id: 'results', label: 'Published Results Notice', text: 'Dear Parent, end-of-term results for {student_name} are now published on the EDUGAP Parent Portal. - {school_name}.' },
  { id: 'reopening', label: 'School Reopening Announcement', text: 'Notice from {school_name}: School reopens on {reopening_date}. Please ensure fees are settled prior to reporting.' },
  { id: 'pta', label: 'Parent & Staff Meeting Notice', text: 'Notice from {school_name}: You are invited to our general stakeholder meeting this Saturday at 9:00 AM.' },
];

export const CommunicationAttendanceModule: React.FC<CommunicationAttendanceModuleProps> = ({
  mode,
  school,
  students,
  employees,
  classes,
  invoices,
  attendance,
  smsLogs,
  allowedTabs,
  canConfigureBiometrics = false,
  onSchoolUpdated,
}) => {
  const effectiveAllowedTabs = useMemo<('sms' | 'student_att' | 'staff_att' | 'qr')[]>(
    () =>
      allowedTabs && allowedTabs.length > 0
        ? allowedTabs
        : ['sms', 'student_att', 'staff_att', 'qr'],
    [allowedTabs]
  );
  const canUseSmsTab = effectiveAllowedTabs.includes('sms');
  const [tab, setTab] = useState<'sms' | 'student_att' | 'staff_att' | 'qr'>(() => {
    const preferred: 'sms' | 'student_att' | 'staff_att' | 'qr' = mode === 'sms' ? 'sms' : 'student_att';
    return effectiveAllowedTabs.includes(preferred) ? preferred : effectiveAllowedTabs[0];
  });
  useEffect(() => {
    if (!effectiveAllowedTabs.includes(tab)) {
      setTab(effectiveAllowedTabs[0]);
    }
  }, [effectiveAllowedTabs, tab]);
  const [notice, setNotice] = useState('');
  const [errorNotice, setErrorNotice] = useState('');
  const [localStaffAtt, setLocalStaffAtt] = useState<AttendanceRecord[]>([]);
  const mergedAttendance = useMemo(() => {
    const byId = new Map<string, AttendanceRecord>();
    attendance.forEach((a) => byId.set(a.id, a));
    localStaffAtt.forEach((a) => byId.set(a.id, a));
    return Array.from(byId.values());
  }, [attendance, localStaffAtt]);

  // SMS State
  const [audience, setAudience] = useState<'all_parents' | 'teachers' | 'staff' | 'debtors' | 'class' | 'others'>('all_parents');
  const [targetClassId, setTargetClassId] = useState(classes[0]?.id || '');
  const [senderId, setSenderId] = useState(school.smsSenderId || 'EDUGAP');
  const [savingSenderId, setSavingSenderId] = useState(false);
  const [customPhonesText, setCustomPhonesText] = useState('');
  const [smsBody, setSmsBody] = useState(SMS_TEMPLATES[0].text);
  const [confirmSmsModal, setConfirmSmsModal] = useState(false);
  const [sendingSms, setSendingSms] = useState(false);
  const [includeAllChildrenDetails, setIncludeAllChildrenDetails] = useState(true);
  const [topUpOpen, setTopUpOpen] = useState(false);
  const [topUpTriggerReason, setTopUpTriggerReason] = useState('');
  const [requestSenderOpen, setRequestSenderOpen] = useState(false);
  const [arkeselStatus, setArkeselStatus] = useState<{
    checked: boolean;
    configured: boolean;
    sandbox: boolean;
    defaultSenderId?: string;
    balanceText?: string;
    testing?: boolean;
  }>({ checked: false, configured: true, sandbox: false });
  const [syncingSender, setSyncingSender] = useState(false);

  const effectiveSmsCredits = Math.max(0, Number(school.smsCredits ?? 0));
  const effectiveSmsLimit = Math.max(0, Number(school.smsLimit ?? 100));
  const effectiveRemainingSms = Math.min(effectiveSmsCredits, effectiveSmsLimit);
  const isArkeselDeactivated =
    effectiveRemainingSms <= 0 ||
    school.smsEnabled === false ||
    school.smsArkeselActive === false;

  useEffect(() => {
    if (school.smsSenderId) {
      setSenderId(school.smsSenderId);
    }
  }, [school.smsSenderId]);

  useEffect(() => {
    let active = true;
    fetch(buildApiUrl('/api/integrations/status'))
      .then((r) =>
        r.ok
          ? safeReadJsonOrNull<{
              arkesel?: boolean;
              modes?: { arkeselSandbox?: boolean; arkeselDefaultSenderId?: string };
            }>(r)
          : null
      )
      .then((data) => {
          if (!active || !data) return;
          setArkeselStatus({
            checked: true,
            configured: Boolean(data.arkesel),
            sandbox: Boolean(data.modes?.arkeselSandbox),
            defaultSenderId: data.modes?.arkeselDefaultSenderId || '',
          });
        }
      )
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const handleTestArkeselGateway = async () => {
    setErrorNotice('');
    setNotice('');
    setArkeselStatus((prev) => ({ ...prev, testing: true }));
    try {
      const res = await fetch(buildApiUrl('/api/sms/balance'));
      const data = await parseJsonResponse<{
        configured?: boolean;
        ok?: boolean;
        sandbox?: boolean;
        error?: string;
        balance?: { sms_balance?: unknown; main_balance?: unknown; message?: string };
      }>(res, '/api/sms/balance');
      if (!res.ok || data.configured === false || data.ok === false) {
        setArkeselStatus({
          checked: true,
          configured: Boolean(data.configured),
          sandbox: Boolean(data.sandbox),
          testing: false,
        });
        setErrorNotice(data.error || 'Arkesel SMS gateway check failed.');
        return;
      }
      const smsBal = data.balance?.sms_balance ?? data.balance?.main_balance ?? 'Connected';
      setArkeselStatus({
        checked: true,
        configured: true,
        sandbox: Boolean(data.sandbox),
        balanceText: String(smsBal),
        testing: false,
      });
      setNotice(
        `Arkesel SMS gateway authenticated (${data.sandbox ? 'Sandbox Mode' : 'Live Mode'}). Account SMS units: ${String(smsBal)}.`
      );
    } catch (err) {
      setArkeselStatus((prev) => ({ ...prev, testing: false }));
      setErrorNotice(err instanceof Error ? err.message : 'Unable to reach Arkesel SMS status endpoint.');
    }
  };

  // Attendance State
  const [attDate, setAttDate] = useState(new Date().toISOString().slice(0, 10));
  const [attClassId, setAttClassId] = useState(classes[0]?.id || '');
  const [attSession, setAttSession] = useState<'Morning' | 'Afternoon'>('Morning');

  const classNameMap = useMemo(() => {
    const m = new Map<string, string>();
    classes.forEach((c) => m.set(c.id, c.name));
    return m;
  }, [classes]);

  const teachersWithPhone = useMemo(
    () =>
      employees.filter(
        (e) =>
          (e.category === 'Teaching' || e.roleTitle.toLowerCase().includes('teacher')) &&
          Boolean(e.phone?.trim())
      ),
    [employees]
  );

  const isParentAudience = audience === 'all_parents' || audience === 'debtors' || audience === 'class';

  const { recipients, rawMatchCount, multiChildParentCount } = useMemo(() => {
    if (audience === 'teachers') {
      const seen = new Set<string>();
      const list: { phone: string; name: string; message: string; childCount: number }[] = [];
      teachersWithPhone.forEach((e) => {
        const key = normalizePhoneKey(e.phone) || e.phone;
        if (seen.has(key)) return;
        seen.add(key);
        const msg = smsBody
          .replaceAll('{school_name}', school.name)
          .replaceAll('{reopening_date}', school.reopeningDate || 'Next Term')
          .replaceAll('{student_name}', e.fullName)
          .replaceAll('{parent_name}', e.fullName);
        list.push({ name: e.fullName, phone: e.phone, message: msg, childCount: 0 });
      });
      return { recipients: list, rawMatchCount: list.length, multiChildParentCount: 0 };
    }
    if (audience === 'staff') {
      const seen = new Set<string>();
      const list: { phone: string; name: string; message: string; childCount: number }[] = [];
      employees.filter((e) => e.phone).forEach((e) => {
        const key = normalizePhoneKey(e.phone) || e.phone;
        if (seen.has(key)) return;
        seen.add(key);
        const msg = smsBody
          .replaceAll('{school_name}', school.name)
          .replaceAll('{reopening_date}', school.reopeningDate || 'Next Term')
          .replaceAll('{student_name}', e.fullName)
          .replaceAll('{parent_name}', e.fullName);
        list.push({ name: e.fullName, phone: e.phone, message: msg, childCount: 0 });
      });
      return { recipients: list, rawMatchCount: list.length, multiChildParentCount: 0 };
    }
    if (audience === 'others') {
      const seen = new Set<string>();
      const list: { phone: string; name: string; message: string; childCount: number }[] = [];
      customPhonesText
        .split(/[\n,;]+/)
        .map((raw) => raw.trim())
        .filter((p) => p.replace(/[^0-9]/g, '').length >= 9)
        .forEach((phone, idx) => {
          const key = normalizePhoneKey(phone) || phone;
          if (seen.has(key)) return;
          seen.add(key);
          const msg = smsBody
            .replaceAll('{school_name}', school.name)
            .replaceAll('{reopening_date}', school.reopeningDate || 'Next Term')
            .replaceAll('{student_name}', 'your ward')
            .replaceAll('{parent_name}', 'Stakeholder');
          list.push({ name: `Contact ${idx + 1}`, phone, message: msg, childCount: 0 });
        });
      return { recipients: list, rawMatchCount: list.length, multiChildParentCount: 0 };
    }

    // Parent-targeted audiences: deduplicate by normalized guardianPhone and combine all children names & classes
    let matchedStudents: Student[] = [];
    if (audience === 'debtors') {
      const debtorStudentIds = new Set(invoices.filter((i) => i.balance > 0).map((i) => i.studentId));
      matchedStudents = students.filter((s) => debtorStudentIds.has(s.id) && s.guardianPhone?.trim());
    } else if (audience === 'class') {
      matchedStudents = students.filter((s) => s.classId === targetClassId && s.guardianPhone?.trim());
    } else {
      matchedStudents = students.filter((s) => s.guardianPhone?.trim());
    }

    const grouped = new Map<
      string,
      { phone: string; guardianName: string; children: { name: string; className: string }[] }
    >();

    matchedStudents.forEach((s) => {
      const key = normalizePhoneKey(s.guardianPhone) || s.guardianPhone.trim();
      const childEntry = {
        name: `${s.firstName} ${s.lastName}`,
        className: classNameMap.get(s.classId) || 'Assigned Class',
      };
      const existing = grouped.get(key);
      if (existing) {
        existing.children.push(childEntry);
      } else {
        grouped.set(key, {
          phone: s.guardianPhone.trim(),
          guardianName: s.guardianName || 'Parent',
          children: [childEntry],
        });
      }
    });

    let multiCount = 0;
    const dedupedList: { phone: string; name: string; message: string; childCount: number }[] = [];
    grouped.forEach((entry) => {
      if (entry.children.length > 1) multiCount += 1;
      const childrenSummary = formatChildrenSummary(entry.children);
      let msg = smsBody
        .replaceAll('{school_name}', school.name)
        .replaceAll('{reopening_date}', school.reopeningDate || 'Next Term')
        .replaceAll('{student_name}', childrenSummary)
        .replaceAll('{children}', childrenSummary)
        .replaceAll('{parent_name}', entry.guardianName);

      if (
        includeAllChildrenDetails &&
        !smsBody.includes('{student_name}') &&
        !smsBody.includes('{children}')
      ) {
        msg = `${msg} (Children: ${childrenSummary})`;
      }

      dedupedList.push({
        phone: entry.phone,
        name: `${entry.guardianName} (${childrenSummary})`,
        message: msg,
        childCount: entry.children.length,
      });
    });

    return {
      recipients: dedupedList,
      rawMatchCount: matchedStudents.length,
      multiChildParentCount: multiCount,
    };
  }, [
    audience,
    targetClassId,
    students,
    employees,
    teachersWithPhone,
    invoices,
    customPhonesText,
    classNameMap,
    smsBody,
    school.name,
    school.reopeningDate,
    includeAllChildrenDetails,
  ]);

  const sampleMultiChildPreview = useMemo(() => {
    const multi = recipients.find((r) => r.childCount > 1);
    return multi || recipients[0] || null;
  }, [recipients]);

  const segmentsPerMsg = Math.max(1, Math.ceil((sampleMultiChildPreview?.message || smsBody).length / 160));
  const estimatedCredits = recipients.reduce(
    (sum, r) => sum + Math.max(1, Math.ceil(r.message.length / 160)),
    0
  );

  const handleSaveSenderId = async () => {
    setErrorNotice('');
    setNotice('');
    const cleaned = senderId.replace(/[^a-zA-Z0-9 _.-]/g, '').trim().slice(0, 11).toUpperCase();
    const core = cleaned.replace(/[\s_.-]+/g, '');
    if (cleaned.length < 3 || !core || /^\d+$/.test(core)) {
      setErrorNotice('Sender ID must be 3 to 11 characters (letters, digits, spaces, _, ., -) and not digits only.');
      return;
    }
    setSavingSenderId(true);
    try {
      const res = await saveSchoolSmsSettings(school.id, { smsSenderId: cleaned });
      setSenderId(cleaned);
      if (res.school && onSchoolUpdated) {
        onSchoolUpdated(res.school);
      }
      setNotice(
        res.senderSync?.message ||
          `Saved "${cleaned}" as default School SMS Sender ID and synced with Arkesel.`
      );
    } catch (err) {
      setErrorNotice(err instanceof Error ? err.message : 'Unable to save Sender ID.');
    } finally {
      setSavingSenderId(false);
    }
  };

  const handleRefreshSenderApproval = async (overrideSenderId?: string) => {
    setErrorNotice('');
    setNotice('');
    setSyncingSender(true);
    try {
      if (overrideSenderId) {
        const res = await saveSchoolSmsSettings(school.id, { smsSenderId: overrideSenderId });
        setSenderId(overrideSenderId);
        if (res.school && onSchoolUpdated) onSchoolUpdated(res.school);
        setNotice(res.senderSync?.message || `Switched active SMS routing to "${overrideSenderId}".`);
      } else {
        const res = await syncSchoolSenderStatus(school.id, true);
        if (onSchoolUpdated && res.status) {
          onSchoolUpdated({
            ...school,
            smsSenderStatus: res.status,
            ...(res.approved ? { smsSenderApprovedName: res.senderId || senderId } : {}),
            smsSenderMessage: res.message,
          });
        }
        setNotice(res.message);
      }
    } catch (err) {
      setErrorNotice(err instanceof Error ? err.message : 'Unable to check Sender ID status.');
    } finally {
      setSyncingSender(false);
    }
  };

  const handleDispatchSms = async () => {
    setSendingSms(true);
    setErrorNotice('');
    setNotice('');
    try {
      const cleanedSenderId = (senderId || school.smsSenderId || 'EDUGAP')
        .replace(/[^a-zA-Z0-9 _.-]/g, '')
        .trim()
        .slice(0, 11)
        .toUpperCase() || 'EDUGAP';

      const previewMessage = sampleMultiChildPreview?.message || smsBody;
      const result = await sendSchoolSmsDispatch({
        school,
        senderId: cleanedSenderId,
        messages: recipients.map((r) => ({ recipient: r.phone, message: r.message })),
        category: audience,
        logPreviewMessage: previewMessage,
        logRecipientCount: recipients.length,
        logRecipientsPreview: recipients.slice(0, 3).map((r) => r.phone).join(', '),
      });

      if (onSchoolUpdated && (result.remainingCredits !== undefined || result.smsLimit !== undefined)) {
        const nextCredits = result.remainingCredits ?? school.smsCredits;
        const nextLimit = result.smsLimit ?? school.smsLimit ?? 100;
        const activeNow = result.arkeselActive ?? (nextCredits > 0 && nextLimit > 0);
        onSchoolUpdated({
          ...school,
          smsCredits: nextCredits,
          smsLimit: nextLimit,
          smsEnabled: result.smsEnabled ?? activeNow,
          smsArkeselActive: activeNow,
        });
      }

      if (result.status === 'delivered') {
        const usedSender = result.senderIdUsed || cleanedSenderId;
        setNotice(
          result.arkeselDeactivated
            ? `Sent ${recipients.length} SMS messages (${result.creditsUsed} credits used). Your SMS limit is now finished and Arkesel has been deactivated — buy SMS credit to send again.`
            : result.fallbackApplied && result.notice
              ? `Sent ${recipients.length} deduplicated SMS messages (${result.creditsUsed} credits used). ${result.notice}`
              : `Sent ${recipients.length} deduplicated SMS messages from ${usedSender} (${result.creditsUsed} credits used).`
        );
      } else if (result.limitReached) {
        const msg =
          result.error ||
          `SMS limit reached (${result.remainingCredits ?? school.smsCredits} credits available, ${result.neededCredits ?? estimatedCredits} needed). Buy SMS credit to reactivate Arkesel.`;
        setErrorNotice(msg);
        setTopUpTriggerReason(msg);
        setTopUpOpen(true);
      } else {
        setErrorNotice(result.error || 'SMS could not be delivered. Contact the CEO of EduGap to verify the central Arkesel SMS API key.');
      }
    } finally {
      setSendingSms(false);
      setConfirmSmsModal(false);
    }
  };

  const classStudents = students.filter((s) => s.classId === attClassId && s.status === 'active');

  const markStudentAttendance = async (student: Student, status: AttendanceRecord['status']) => {
    await createTenantRecord(school.id, 'attendance', {
      type: 'student',
      targetId: student.id,
      targetName: `${student.firstName} ${student.lastName}`,
      classId: student.classId,
      date: attDate,
      session: attSession,
      status,
    });
    setNotice(`Marked ${student.firstName} ${student.lastName} as ${status} (${attSession}).`);
  };

  const markStaffAttendance = async (emp: Employee, status: AttendanceRecord['status']) => {
    await createTenantRecord(school.id, 'attendance', {
      type: 'staff',
      targetId: emp.id,
      targetName: emp.fullName,
      date: attDate,
      session: 'Full Day',
      status,
      clockInTime: new Date().toTimeString().slice(0, 5),
    });
    setNotice(`Clocked in ${emp.fullName} (${status}).`);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-xl font-bold">
            {mode === 'sms' && canUseSmsTab
              ? 'Arkesel Bulk SMS & Communication Centre'
              : !effectiveAllowedTabs.includes('student_att') && effectiveAllowedTabs.includes('staff_att')
                ? 'Staff Attendance & Clock-In Register'
                : 'Student & Staff Attendance System'}
          </h2>
          {canUseSmsTab && (
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
              <span>
                SMS Remaining:{' '}
                <span className="font-mono font-bold tabular-nums text-slate-900 dark:text-white">
                  {effectiveSmsCredits} cr
                </span>{' '}
                · Limit:{' '}
                <span className="font-mono font-bold tabular-nums text-slate-900 dark:text-white">
                  {effectiveSmsLimit} cr
                </span>{' '}
                · Sender ID: <strong className="font-mono">{senderId}</strong>{' '}
                ·{' '}
                <strong
                  className={
                    isArkeselDeactivated
                      ? 'text-red-600 dark:text-red-400'
                      : 'text-emerald-700 dark:text-emerald-400'
                  }
                >
                  {isArkeselDeactivated ? 'Arkesel Deactivated' : 'Arkesel Active'}
                </strong>
              </span>
              <Button
                size="sm"
                variant="outline"
                onClick={() => setRequestSenderOpen(true)}
              >
                Request Sender ID
              </Button>
              <Button
                size="sm"
                variant="gold"
                onClick={() => {
                  setTopUpTriggerReason('');
                  setTopUpOpen(true);
                }}
              >
                <Coins className="h-3.5 w-3.5" /> {isArkeselDeactivated ? 'Buy SMS Credit' : 'Top Up SMS Package'}
              </Button>
            </div>
          )}
        </div>
        <div className="flex flex-wrap gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-900">
          {[
            { key: 'sms', label: 'Bulk SMS', icon: MessageSquare },
            { key: 'student_att', label: 'Student Register', icon: CalendarCheck },
            { key: 'staff_att', label: 'Staff Clock-In', icon: CalendarCheck },
            { key: 'qr', label: 'QR Attendance', icon: QrCode },
          ]
            .filter((t) => effectiveAllowedTabs.includes(t.key as 'sms' | 'student_att' | 'staff_att' | 'qr'))
            .map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => setTab(t.key as typeof tab)}
              className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium cursor-pointer whitespace-nowrap shrink-0 ${
                tab === t.key
                  ? 'bg-white text-emerald-950 shadow-sm dark:bg-slate-800 dark:text-white'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              <t.icon className="h-3.5 w-3.5" />
              <span>{t.label}</span>
            </button>
          ))}
        </div>
      </div>

      {notice && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-medium text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300">
          {notice}
        </div>
      )}

      {errorNotice && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-xs font-medium text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-start gap-2">
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
            <span>{errorNotice}</span>
          </div>
          {school.smsCredits <= 0 && (
            <Button
              size="sm"
              variant="gold"
              onClick={() => {
                setTopUpTriggerReason(errorNotice);
                setTopUpOpen(true);
              }}
            >
              <Coins className="h-3.5 w-3.5" /> Top Up Now
            </Button>
          )}
        </div>
      )}

      {tab === 'sms' && isArkeselDeactivated && (
        <div className="rounded-lg border border-red-300 bg-red-50 px-4 py-3 text-xs text-red-950 dark:border-red-800 dark:bg-red-950/40 dark:text-red-200 flex flex-wrap items-center justify-between gap-3">
          <div>
            <strong>Arkesel SMS Link Deactivated:</strong>{' '}
            Your school&apos;s SMS limit is finished (<strong className="font-mono">{effectiveRemainingSms}</strong> remaining). Sending SMS via Arkesel is paused until you buy SMS credit to reactivate your link.
          </div>
          <Button
            size="sm"
            variant="gold"
            onClick={() => {
              setTopUpTriggerReason('Your SMS package limit is finished and your link to Arkesel has been deactivated. Buy SMS credit to reactivate SMS sending.');
              setTopUpOpen(true);
            }}
          >
            <Coins className="h-3.5 w-3.5" /> Buy SMS Credit to Reactivate
          </Button>
        </div>
      )}

      {tab === 'sms' && !isArkeselDeactivated && effectiveRemainingSms <= 10 && (
        <div className="rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-950 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200 flex flex-wrap items-center justify-between gap-3">
          <div>
            <strong>Low SMS Balance Warning:</strong>{' '}
            Your school has <strong className="font-mono">{effectiveRemainingSms}</strong> SMS credits remaining in your limit. Top up an SMS package before Arkesel is automatically deactivated.
          </div>
          <Button
            size="sm"
            variant="gold"
            onClick={() => {
              setTopUpTriggerReason('Your school SMS credits are running low.');
              setTopUpOpen(true);
            }}
          >
            <Coins className="h-3.5 w-3.5" /> Buy SMS Package
          </Button>
        </div>
      )}

      {tab === 'sms' && arkeselStatus.checked && !arkeselStatus.configured && (
        <div className="rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-950 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200 flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-0.5">
            <div className="font-semibold">Platform Arkesel SMS Gateway Not Configured on This Server</div>
            <p>
              Ask the CEO of EduGap to save the central Arkesel API key in <strong>CEO Console → Gateways</strong> (requires running <code className="font-mono font-semibold">002_gateway_secrets_and_sms_topup.sql</code> in Supabase) or set <code className="font-mono font-semibold">ARKESEL_API_KEY</code> in this deployment&apos;s server environment secrets.
            </p>
          </div>
          <Button size="sm" variant="outline" disabled={arkeselStatus.testing} onClick={handleTestArkeselGateway}>
            <RefreshCw className={`h-3.5 w-3.5 ${arkeselStatus.testing ? 'animate-spin' : ''}`} />
            {arkeselStatus.testing ? 'Checking...' : 'Re-Check Gateway'}
          </Button>
        </div>
      )}

      {tab === 'sms' && arkeselStatus.checked && arkeselStatus.configured && (
        <div className="rounded-lg border border-slate-200 bg-white px-4 py-3 text-xs text-slate-700 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 flex flex-wrap items-center justify-between gap-2">
          <div className="space-y-1">
            <div>
              Arkesel Link:{' '}
              {isArkeselDeactivated ? (
                <strong className="text-red-600 dark:text-red-400">
                  Deactivated (Buy Credit to Reactivate)
                </strong>
              ) : (
                <strong className="text-emerald-700 dark:text-emerald-400">Connected &amp; Active</strong>
              )}
              {arkeselStatus.sandbox && ' · Free Sandbox Mode (test only, no live handset delivery)'}
              {school.smsSenderStatus === 'approved' ? (
                <>
                  {' · '}Sender ID Status:{' '}
                  <strong className="text-emerald-700 dark:text-emerald-400">
                    Approved ({school.smsSenderApprovedName || senderId}) — Routing all SMS
                  </strong>
                </>
              ) : school.smsSenderStatus === 'pending' || school.smsSenderStatus === 'manual_required' ? (
                <>
                  {' · '}Sender ID ({senderId}):{' '}
                  <strong className="text-amber-700 dark:text-amber-400">
                    Pending CEO of EduGap &amp; Arkesel Approval
                  </strong>
                  {arkeselStatus.defaultSenderId && ` · Delivering via fallback "${arkeselStatus.defaultSenderId}"`}
                </>
              ) : school.smsSenderStatus === 'rejected' ? (
                <>
                  {' · '}Sender ID ({senderId}):{' '}
                  <strong className="text-red-600 dark:text-red-400">
                    Rejected{school.smsSenderRejectedReason ? ` (${school.smsSenderRejectedReason})` : ''}
                  </strong>
                </>
              ) : (
                arkeselStatus.defaultSenderId && ` · Approved Fallback Sender: ${arkeselStatus.defaultSenderId}`
              )}
              {arkeselStatus.balanceText && ` · Arkesel Units: ${arkeselStatus.balanceText}`}
            </div>
            {school.smsSenderApprovedName &&
              school.smsSenderApprovedName !== senderId && (
                <div className="text-[11px] text-emerald-800 dark:text-emerald-300">
                  Your approved Sender ID <strong className="font-mono">{school.smsSenderApprovedName}</strong> is ready.{' '}
                  <button
                    type="button"
                    onClick={() => handleRefreshSenderApproval(school.smsSenderApprovedName)}
                    className="font-semibold underline cursor-pointer"
                  >
                    Route all SMS via {school.smsSenderApprovedName}
                  </button>
                </div>
              )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              variant="outline"
              onClick={() => setRequestSenderOpen(true)}
            >
              Request Sender ID
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={syncingSender}
              onClick={() => handleRefreshSenderApproval()}
            >
              <RefreshCw className={`h-3.5 w-3.5 ${syncingSender ? 'animate-spin' : ''}`} />
              {syncingSender ? 'Syncing...' : 'Sync Sender Approval'}
            </Button>
            <Button size="sm" variant="outline" disabled={arkeselStatus.testing} onClick={handleTestArkeselGateway}>
              <RefreshCw className={`h-3.5 w-3.5 ${arkeselStatus.testing ? 'animate-spin' : ''}`} />
              {arkeselStatus.testing ? 'Testing...' : 'Check Arkesel Balance'}
            </Button>
          </div>
        </div>
      )}

      {tab === 'sms' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <Card className="lg:col-span-6 p-6 space-y-4">
            <h3 className="text-base font-semibold">Compose Bulk SMS Campaign</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium mb-1">Recipient Group</label>
                <Select value={audience} onChange={(e) => setAudience(e.target.value as typeof audience)}>
                  <option value="all_parents">All Parents ({students.filter((s) => s.guardianPhone).length})</option>
                  <option value="teachers">Teachers Only ({teachersWithPhone.length})</option>
                  <option value="staff">All School Staff ({employees.filter((e) => e.phone).length})</option>
                  <option value="debtors">Outstanding Fee Debtors</option>
                  <option value="class">Specific Class Parents</option>
                  <option value="others">Others (PTA / Board / Custom Numbers)</option>
                </Select>
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">School Initials / Sender ID (Max 11)</label>
                <div className="flex gap-1.5">
                  <Input
                    maxLength={11}
                    value={senderId}
                    onChange={(e) => setSenderId(e.target.value.replace(/[^a-zA-Z0-9 _.-]/g, '').toUpperCase())}
                  />
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={savingSenderId}
                    onClick={handleSaveSenderId}
                    className="whitespace-nowrap shrink-0"
                  >
                    {savingSenderId ? 'Saving' : 'Save'}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => setRequestSenderOpen(true)}
                    className="whitespace-nowrap shrink-0"
                  >
                    Request
                  </Button>
                </div>
              </div>
            </div>

            {audience === 'class' && (
              <div>
                <label className="block text-xs font-medium mb-1">Target Class</label>
                <Select value={targetClassId} onChange={(e) => setTargetClassId(e.target.value)}>
                  {classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </Select>
              </div>
            )}

            {audience === 'others' && (
              <div>
                <label className="block text-xs font-medium mb-1">
                  Other Recipient Phone Numbers (comma, semicolon, or newline separated)
                </label>
                <Textarea
                  rows={2}
                  placeholder="e.g. +233240000001, 0551234567"
                  value={customPhonesText}
                  onChange={(e) => setCustomPhonesText(e.target.value)}
                />
              </div>
            )}

            <div>
              <label className="block text-xs font-medium mb-1">Load Template</label>
              <Select
                onChange={(e) => {
                  const found = SMS_TEMPLATES.find((t) => t.id === e.target.value);
                  if (found) setSmsBody(found.text);
                }}
              >
                {SMS_TEMPLATES.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
              </Select>
            </div>

            <div>
              <label className="block text-xs font-medium mb-1">Message ({smsBody.length} chars · {segmentsPerMsg} segment)</label>
              <Textarea value={smsBody} onChange={(e) => setSmsBody(e.target.value)} />
              {isParentAudience && (
                <label className="mt-2 flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includeAllChildrenDetails}
                    onChange={(e) => setIncludeAllChildrenDetails(e.target.checked)}
                  />
                  <span>
                    Always mention all children&apos;s names &amp; classes for multi-child parents (1 combined SMS per phone)
                  </span>
                </label>
              )}
            </div>

            {isParentAudience && sampleMultiChildPreview && (
              <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 p-3 text-xs space-y-1 dark:border-emerald-900 dark:bg-emerald-950/30">
                <div className="flex flex-wrap items-center justify-between gap-2 font-semibold text-emerald-950 dark:text-emerald-200">
                  <span>Multi-Child Deduplication Active</span>
                  <span className="font-mono tabular-nums">
                    {rawMatchCount} students → {recipients.length} unique parents
                    {multiChildParentCount > 0 ? ` (${multiChildParentCount} multi-child)` : ''}
                  </span>
                </div>
                <p className="text-slate-700 dark:text-slate-300">
                  Sample to <strong>{sampleMultiChildPreview.name}</strong>: &ldquo;{sampleMultiChildPreview.message}&rdquo;
                </p>
              </div>
            )}

            <div className="flex items-center justify-between rounded-lg bg-slate-100 px-4 py-3 text-xs dark:bg-slate-800">
              <span>Unique Recipients: <strong className="tabular-nums">{recipients.length}</strong></span>
              <span>Estimated Charge: <strong className="font-mono tabular-nums">{estimatedCredits} SMS credits</strong></span>
            </div>

            {isArkeselDeactivated ? (
              <Button
                className="w-full"
                variant="gold"
                onClick={() => {
                  setTopUpTriggerReason('Your SMS package limit is finished and Arkesel has been deactivated. Buy SMS credit to reactivate sending.');
                  setTopUpOpen(true);
                }}
              >
                <Coins className="h-4 w-4" /> Buy SMS Credit to Reactivate Arkesel
              </Button>
            ) : (
              <Button
                className="w-full"
                disabled={recipients.length === 0 || !smsBody.trim()}
                onClick={() => setConfirmSmsModal(true)}
              >
                <Send className="h-4 w-4" /> Review &amp; Send Bulk SMS
              </Button>
            )}
          </Card>

          <Card className="lg:col-span-6 p-6 space-y-4">
            <h3 className="text-base font-semibold">SMS Dispatch History</h3>
            <div className="divide-y divide-slate-200 dark:divide-slate-800 max-h-[420px] overflow-y-auto">
              {smsLogs.length === 0 ? (
                <p className="text-xs text-slate-500">No SMS campaigns dispatched yet.</p>
              ) : (
                smsLogs.map((log) => (
                  <div key={log.id} className="py-3 space-y-1 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold">{log.senderId} → {log.recipientCount} recipients</span>
                      <span
                        className={`font-medium capitalize ${
                          log.status === 'delivered'
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : log.status === 'failed'
                              ? 'text-red-600 dark:text-red-400'
                              : 'text-amber-600'
                        }`}
                      >
                        {log.status.replace('_', ' ')}
                      </span>
                    </div>
                    <p className="text-slate-600 dark:text-slate-300">{log.message}</p>
                    {log.errorReason && (
                      <p className="text-[11px] text-red-700 dark:text-red-400">
                        Reason: {log.errorReason}
                      </p>
                    )}
                    <p className="text-[11px] font-mono text-slate-500">{formatDate(log.createdAt)} · {log.creditsUsed} credits</p>
                  </div>
                ))
              )}
            </div>
          </Card>
        </div>
      )}

      {tab === 'student_att' && (
        <Card className="p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h3 className="text-base font-semibold">Daily Class Attendance Register</h3>
            <div className="flex flex-wrap gap-2">
              <Input type="date" className="w-40" value={attDate} onChange={(e) => setAttDate(e.target.value)} />
              <Select className="w-40" value={attClassId} onChange={(e) => setAttClassId(e.target.value)}>
                {classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </Select>
              <Select className="w-32" value={attSession} onChange={(e) => setAttSession(e.target.value as 'Morning' | 'Afternoon')}>
                <option value="Morning">Morning</option>
                <option value="Afternoon">Afternoon</option>
              </Select>
            </div>
          </div>

          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            {classStudents.map((stu) => {
              const record = attendance.find(
                (a) => a.type === 'student' && a.targetId === stu.id && a.date === attDate && a.session === attSession
              );
              return (
                <div key={stu.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
                  <div className="flex items-center gap-3">
                    {stu.photoUrl ? (
                      <img
                        src={stu.photoUrl}
                        alt={`${stu.firstName} ${stu.lastName}`}
                        referrerPolicy="no-referrer"
                        className="h-9 w-9 rounded-lg object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                      />
                    ) : (
                      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-slate-100 text-xs font-bold text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
                        {getInitials(`${stu.firstName} ${stu.lastName}`)}
                      </div>
                    )}
                    <div>
                      <div className="font-medium">{stu.firstName} {stu.lastName}</div>
                      <div className="text-xs font-mono text-slate-500">{stu.studentIdCode} · Current: {record?.status || 'Not marked'}</div>
                    </div>
                  </div>
                  <div className="flex gap-1.5">
                    {(['present', 'late', 'absent', 'excused'] as const).map((st) => (
                      <Button
                        key={st}
                        size="sm"
                        variant={record?.status === st ? 'primary' : 'outline'}
                        onClick={() => markStudentAttendance(stu, st)}
                      >
                        {st}
                      </Button>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </Card>
      )}

      {tab === 'staff_att' && (
        <div className="space-y-6">
          <ClockTimerBiometricPanel
            school={school}
            employees={employees}
            attendance={mergedAttendance}
            isHrOrAdmin={canConfigureBiometrics}
            onSchoolUpdated={onSchoolUpdated}
            onAttendanceRecorded={(rec) =>
              setLocalStaffAtt((prev) => [rec, ...prev.filter((r) => r.id !== rec.id)])
            }
          />

          <Card className="p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-semibold">Manual Staff Attendance Register ({attDate})</h3>
                <p className="text-xs text-slate-500">
                  Biometric terminal and Clock Timer punches sync automatically into this register.
                </p>
              </div>
              <Input type="date" className="w-40" value={attDate} onChange={(e) => setAttDate(e.target.value)} />
            </div>
            <div className="divide-y divide-slate-200 dark:divide-slate-800">
              {employees.map((emp) => {
                const rec = mergedAttendance.find((a) => a.type === 'staff' && a.targetId === emp.id && a.date === attDate);
                return (
                  <div key={emp.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-medium">{emp.fullName}</span>
                        {rec?.clockSource && (
                          <span className="rounded bg-sky-50 px-1.5 py-0.5 text-[10px] font-semibold text-[#1F4E79] dark:bg-sky-950/60 dark:text-sky-300">
                            {rec.clockSource === 'biometric_terminal'
                              ? rec.deviceId || 'Biometric'
                              : rec.clockSource === 'clock_timer'
                                ? 'Clock Timer'
                                : 'Manual'}
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-slate-500">
                        {emp.roleTitle} ·{' '}
                        {rec
                          ? `${rec.status} · In ${rec.clockInTime || '—'}${rec.clockOutTime ? ` · Out ${rec.clockOutTime}` : ''}`
                          : 'Not clocked in'}
                      </div>
                    </div>
                    <div className="flex gap-2">
                      <Button size="sm" variant={rec?.status === 'present' ? 'primary' : 'outline'} onClick={() => markStaffAttendance(emp, 'present')}>
                        Clock In Present
                      </Button>
                      <Button size="sm" variant={rec?.status === 'late' ? 'gold' : 'outline'} onClick={() => markStaffAttendance(emp, 'late')}>
                        Mark Late
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          </Card>
        </div>
      )}

      {tab === 'qr' && (
        <Card className="p-6">
          <h3 className="text-base font-semibold mb-1">QR-Code Student &amp; Staff Gate Check-In</h3>
          <p className="text-xs text-slate-500 mb-5">Print or display student QR passes for instant gate attendance scanning.</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {students.slice(0, 6).map((s) => (
              <Card key={s.id} className="p-4 flex items-center gap-3">
                {s.photoUrl ? (
                  <img
                    src={s.photoUrl}
                    alt={`${s.firstName} ${s.lastName}`}
                    referrerPolicy="no-referrer"
                    className="h-12 w-12 rounded-lg object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                  />
                ) : (
                  <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-slate-100 text-xs font-bold text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
                    {getInitials(`${s.firstName} ${s.lastName}`)}
                  </div>
                )}
                <QRCodeSVG value={`EDUGAP:${school.schoolCode}:${s.studentIdCode}`} size={60} />
                <div className="text-xs min-w-0">
                  <div className="font-semibold truncate">{s.firstName} {s.lastName}</div>
                  <div className="font-mono text-slate-500">{s.studentIdCode}</div>
                  <Button size="sm" variant="outline" className="mt-1.5 h-7 text-[11px]" onClick={() => markStudentAttendance(s, 'present')}>
                    Verify QR Scan
                  </Button>
                </div>
              </Card>
            ))}
          </div>
        </Card>
      )}

      <Modal
        open={confirmSmsModal}
        onClose={() => setConfirmSmsModal(false)}
        title="Confirm Bulk SMS Credit Deduction"
        maxWidth="max-w-md"
      >
        <div className="space-y-4 text-sm">
          <p>
            You are about to send an SMS from <strong>{senderId}</strong> to <strong>{recipients.length}</strong> recipients.
          </p>
          <div className="rounded-lg bg-slate-100 p-3 text-xs dark:bg-slate-800 space-y-1">
            <div>Estimated Credit Cost: <strong className="font-mono tabular-nums">{estimatedCredits} credits</strong></div>
            <div>Available Balance: <strong className="font-mono tabular-nums">{school.smsCredits} / {school.smsLimit ?? 100} credits</strong></div>
          </div>
          {estimatedCredits > school.smsCredits && (
            <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200">
              You need <strong>{estimatedCredits - school.smsCredits}</strong> more SMS credits to complete this broadcast. Top up an SMS package first.
            </div>
          )}
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="outline" onClick={() => setConfirmSmsModal(false)}>Cancel</Button>
            {estimatedCredits > school.smsCredits ? (
              <Button
                variant="gold"
                onClick={() => {
                  setConfirmSmsModal(false);
                  setTopUpTriggerReason(
                    `Insufficient SMS balance: campaign needs ${estimatedCredits} credits, but ${school.smsCredits} credits remain.`
                  );
                  setTopUpOpen(true);
                }}
              >
                <Coins className="h-3.5 w-3.5" /> Top Up SMS Package
              </Button>
            ) : (
              <Button disabled={sendingSms} onClick={handleDispatchSms}>
                {sendingSms ? 'Dispatching...' : 'Confirm & Send'}
              </Button>
            )}
          </div>
        </div>
      </Modal>

      <SmsTopUpModal
        open={topUpOpen}
        onClose={() => setTopUpOpen(false)}
        school={school}
        triggerReason={topUpTriggerReason}
        onSuccess={(newCredits, newLimit) => {
          setErrorNotice('');
          if (onSchoolUpdated) {
            onSchoolUpdated({
              ...school,
              smsCredits: newCredits,
              smsLimit: newLimit,
              smsEnabled: newCredits > 0 && newLimit > 0,
              smsArkeselActive: newCredits > 0 && newLimit > 0,
              smsDeactivatedReason: '',
              smsDeactivatedAt: '',
            });
          }
          setNotice(`SMS package credited! Arkesel link is active. Remaining balance: ${newCredits} credits (limit: ${newLimit}).`);
        }}
      />

      <RequestSenderIdModal
        open={requestSenderOpen}
        onClose={() => setRequestSenderOpen(false)}
        school={school}
        onSubmitted={(res) => {
          setSenderId(res.senderId);
          setErrorNotice('');
          setNotice(res.message);
          if (onSchoolUpdated) {
            onSchoolUpdated({
              ...school,
              smsSenderId: res.senderId,
              smsSenderStatus: res.status || 'manual_required',
              smsSenderRepresents: res.represents,
              smsSenderMessage: res.message,
              smsSenderHasAuthDoc: res.hasAuthDoc,
              smsSenderAuthDocName: res.authDocName,
              smsSenderSubmittedAt: new Date().toISOString(),
            });
          }
        }}
      />
    </div>
  );
};
