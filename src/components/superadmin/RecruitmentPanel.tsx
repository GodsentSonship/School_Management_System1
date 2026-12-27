import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Briefcase,
  CalendarDays,
  CheckCircle2,
  Clock,
  Mail,
  MapPin,
  MessageSquare,
  Pencil,
  Phone,
  Plus,
  RefreshCw,
  Search,
  Send,
  Trash2,
  UserCheck,
  Users,
  XCircle,
  AlertTriangle,
} from 'lucide-react';
import type { RecruitmentApplicant, RecruitmentStage } from '../../types/edugap';
import {
  createRecruitmentApplicant,
  deleteRecruitmentApplicant,
  listRecruitmentApplicants,
  updateRecruitmentApplicant,
} from '../../services/edugapService';
import { Button, Card, Input, Modal, Select, Textarea } from '../ui/Primitives';

interface RecruitmentPanelProps {
  actorEmail: string;
  platformRole?: string;
  isPlatformOwner?: boolean;
  onNotice?: (msg: string) => void;
}

const STAGE_META: Record<
  RecruitmentStage,
  {
    label: string;
    badgeClass: string;
    filterActiveClass: string;
  }
> = {
  listed: {
    label: 'Listed',
    badgeClass:
      'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800/80 dark:text-slate-200 dark:border-slate-700',
    filterActiveClass: 'bg-slate-800 text-white border-slate-800 dark:bg-slate-200 dark:text-slate-900',
  },
  interview: {
    label: 'Interview',
    badgeClass:
      'bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-950/60 dark:text-indigo-200 dark:border-indigo-800/70',
    filterActiveClass: 'bg-indigo-700 text-white border-indigo-700',
  },
  offered: {
    label: 'Offered',
    badgeClass:
      'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/60 dark:text-amber-200 dark:border-amber-800/70',
    filterActiveClass: 'bg-amber-600 text-white border-amber-600',
  },
  hired: {
    label: 'Hired',
    badgeClass:
      'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-200 dark:border-emerald-800/70',
    filterActiveClass: 'bg-emerald-700 text-white border-emerald-700',
  },
  rejected: {
    label: 'Rejected',
    badgeClass:
      'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/60 dark:text-rose-200 dark:border-rose-800/70',
    filterActiveClass: 'bg-rose-700 text-white border-rose-700',
  },
};

const STAGE_ORDER: RecruitmentStage[] = ['listed', 'interview', 'offered', 'hired', 'rejected'];

function formatInterviewDateHuman(isoDate: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate.trim());
  if (!m) return isoDate || 'TBD';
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
  if (!m) return hhmm || 'TBD';
  const h24 = Number(m[1]);
  const mins = m[2];
  const suffix = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h12}:${mins} ${suffix}`;
}

function buildInterviewSmsPreview(params: {
  fullName: string;
  position: string;
  interviewDate: string;
  interviewTime: string;
  interviewVenue: string;
  interviewNotes: string;
}): string {
  const prettyDate = params.interviewDate
    ? formatInterviewDateHuman(params.interviewDate)
    : '[Date required]';
  const prettyTime = params.interviewTime
    ? formatInterviewTimeHuman(params.interviewTime)
    : '[Time required]';
  const venueText = params.interviewVenue.trim() || '[Venue required]';
  const noteTrimmed = params.interviewNotes.trim();
  return `EDUGAP RECRUITMENT: Dear ${params.fullName}, you have been invited for an interview for ${params.position}. Date: ${prettyDate}. Time: ${prettyTime}. Venue: ${venueText}.${
    noteTrimmed ? ` Note: ${noteTrimmed}` : ''
  } Please arrive 15 minutes early.`;
}

interface ApplicantFormState {
  fullName: string;
  phone: string;
  email: string;
  position: string;
  department: string;
  qualification: string;
  notes: string;
}

const EMPTY_APPLICANT_FORM: ApplicantFormState = {
  fullName: '',
  phone: '',
  email: '',
  position: '',
  department: '',
  qualification: '',
  notes: '',
};

export const RecruitmentPanel: React.FC<RecruitmentPanelProps> = ({
  actorEmail,
  platformRole,
  isPlatformOwner,
  onNotice,
}) => {
  const [applicants, setApplicants] = useState<RecruitmentApplicant[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [stageFilter, setStageFilter] = useState<'all' | RecruitmentStage>('all');
  const [busyApplicantId, setBusyApplicantId] = useState<string | null>(null);

  // Add / Edit Applicant Modal
  const [formOpen, setFormOpen] = useState(false);
  const [editingApplicant, setEditingApplicant] = useState<RecruitmentApplicant | null>(null);
  const [formState, setFormState] = useState<ApplicantFormState>(EMPTY_APPLICANT_FORM);
  const [formError, setFormError] = useState('');
  const [formSaving, setFormSaving] = useState(false);

  // Mandatory Interview Scheduling Modal
  const [interviewTarget, setInterviewTarget] = useState<RecruitmentApplicant | null>(null);
  const [interviewDate, setInterviewDate] = useState('');
  const [interviewTime, setInterviewTime] = useState('');
  const [interviewVenue, setInterviewVenue] = useState('');
  const [interviewNotes, setInterviewNotes] = useState('');
  const [sendSms, setSendSms] = useState(true);
  const [interviewError, setInterviewError] = useState('');
  const [interviewSaving, setInterviewSaving] = useState(false);

  // Delete Confirmation Modal
  const [deleteTarget, setDeleteTarget] = useState<RecruitmentApplicant | null>(null);
  const [deleting, setDeleting] = useState(false);

  const notify = useCallback(
    (text: string, type: 'success' | 'error' = 'success') => {
      setFeedback({ type, text });
      if (type === 'success' && onNotice) onNotice(text);
    },
    [onNotice]
  );

  const loadApplicants = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const rows = await listRecruitmentApplicants();
      setApplicants(rows);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load recruitment applicants.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadApplicants();
  }, [loadApplicants]);

  const stageCounts = useMemo(() => {
    const counts: Record<'all' | RecruitmentStage, number> = {
      all: applicants.length,
      listed: 0,
      interview: 0,
      offered: 0,
      hired: 0,
      rejected: 0,
    };
    for (const a of applicants) {
      counts[a.stage] = (counts[a.stage] || 0) + 1;
    }
    return counts;
  }, [applicants]);

  const filteredApplicants = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return applicants.filter((a) => {
      if (stageFilter !== 'all' && a.stage !== stageFilter) return false;
      if (!q) return true;
      return [a.fullName, a.phone, a.email, a.position, a.department, a.qualification, a.interviewVenue]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q));
    });
  }, [applicants, searchQuery, stageFilter]);

  const openAddModal = () => {
    setEditingApplicant(null);
    setFormState(EMPTY_APPLICANT_FORM);
    setFormError('');
    setFormOpen(true);
  };

  const openEditModal = (applicant: RecruitmentApplicant) => {
    setEditingApplicant(applicant);
    setFormState({
      fullName: applicant.fullName,
      phone: applicant.phone,
      email: applicant.email || '',
      position: applicant.position,
      department: applicant.department || '',
      qualification: applicant.qualification || '',
      notes: applicant.notes || '',
    });
    setFormError('');
    setFormOpen(true);
  };

  const handleSaveApplicant = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    const fullName = formState.fullName.trim();
    const phone = formState.phone.trim();
    const position = formState.position.trim();

    if (fullName.length < 2) {
      setFormError('Enter the applicant’s full name.');
      return;
    }
    if (phone.replace(/\D/g, '').length < 7) {
      setFormError('Enter a valid phone number so SMS interview invitations can be delivered.');
      return;
    }
    if (position.length < 2) {
      setFormError('Enter the position the applicant is applying for.');
      return;
    }

    setFormSaving(true);
    try {
      if (editingApplicant) {
        const res = await updateRecruitmentApplicant(editingApplicant.id, {
          fullName,
          phone,
          email: formState.email.trim(),
          position,
          department: formState.department.trim(),
          qualification: formState.qualification.trim(),
          notes: formState.notes.trim(),
        });
        setApplicants((prev) =>
          prev.map((row) => (row.id === res.applicant.id ? res.applicant : row))
        );
        notify(`Updated applicant details for ${res.applicant.fullName}.`);
      } else {
        const created = await createRecruitmentApplicant({
          fullName,
          phone,
          email: formState.email.trim(),
          position,
          department: formState.department.trim(),
          qualification: formState.qualification.trim(),
          notes: formState.notes.trim(),
        });
        setApplicants((prev) => [created, ...prev]);
        notify(`Added ${created.fullName} to Listed applicants.`);
      }
      setFormOpen(false);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to save applicant.');
    } finally {
      setFormSaving(false);
    }
  };

  const openInterviewModal = (applicant: RecruitmentApplicant) => {
    setInterviewTarget(applicant);
    setInterviewDate(applicant.interviewDate || '');
    setInterviewTime(applicant.interviewTime || '');
    setInterviewVenue(applicant.interviewVenue || '');
    setInterviewNotes(applicant.interviewNotes || '');
    setSendSms(true);
    setInterviewError('');
  };

  const handleStageSelect = async (applicant: RecruitmentApplicant, nextStage: RecruitmentStage) => {
    if (nextStage === applicant.stage) return;
    // Always require Date, Time, and Venue when moving to Interview
    if (nextStage === 'interview') {
      openInterviewModal(applicant);
      return;
    }

    setBusyApplicantId(applicant.id);
    try {
      const res = await updateRecruitmentApplicant(applicant.id, { stage: nextStage });
      setApplicants((prev) =>
        prev.map((row) => (row.id === res.applicant.id ? res.applicant : row))
      );
      notify(`Moved ${res.applicant.fullName} to ${STAGE_META[nextStage].label}.`);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not update stage.', 'error');
    } finally {
      setBusyApplicantId(null);
    }
  };

  const handleConfirmInterview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!interviewTarget) return;
    setInterviewError('');

    const dateVal = interviewDate.trim();
    const timeVal = interviewTime.trim();
    const venueVal = interviewVenue.trim();

    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateVal)) {
      setInterviewError('Interview date is required before moving an applicant to Interview.');
      return;
    }
    if (!/^\d{2}:\d{2}$/.test(timeVal)) {
      setInterviewError('Interview time is required before moving an applicant to Interview.');
      return;
    }
    if (venueVal.length < 2) {
      setInterviewError(
        'Interview venue or location is required before moving an applicant to Interview.'
      );
      return;
    }

    setInterviewSaving(true);
    try {
      const res = await updateRecruitmentApplicant(interviewTarget.id, {
        stage: 'interview',
        interviewDate: dateVal,
        interviewTime: timeVal,
        interviewVenue: venueVal,
        interviewNotes: interviewNotes.trim(),
        sendSms,
      });
      setApplicants((prev) =>
        prev.map((row) => (row.id === res.applicant.id ? res.applicant : row))
      );
      const smsStatus = res.sms?.status || res.applicant.interviewSmsStatus;
      const smsDetail = res.sms?.detail || res.applicant.interviewSmsDetail;
      if (!sendSms) {
        notify(
          `Scheduled interview for ${res.applicant.fullName} on ${formatInterviewDateHuman(
            dateVal
          )} at ${formatInterviewTimeHuman(timeVal)} (${venueVal}). SMS dispatch was skipped.`
        );
      } else if (smsStatus === 'sent') {
        notify(
          `Moved ${res.applicant.fullName} to Interview and sent SMS with date, time, and venue to ${res.applicant.phone}.`
        );
      } else {
        notify(
          `Moved ${res.applicant.fullName} to Interview (${formatInterviewDateHuman(
            dateVal
          )}, ${formatInterviewTimeHuman(timeVal)}, ${venueVal}), but SMS status is "${
            smsStatus || 'unconfirmed'
          }"${smsDetail ? `: ${smsDetail}` : ''}.`,
          'error'
        );
      }
      setInterviewTarget(null);
    } catch (err) {
      setInterviewError(
        err instanceof Error ? err.message : 'Failed to schedule interview and send SMS.'
      );
    } finally {
      setInterviewSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await deleteRecruitmentApplicant(deleteTarget.id);
      setApplicants((prev) => prev.filter((row) => row.id !== deleteTarget.id));
      notify(`Deleted applicant ${deleteTarget.fullName}.`);
      setDeleteTarget(null);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to delete applicant.', 'error');
    } finally {
      setDeleting(false);
    }
  };

  const smsPreview = interviewTarget
    ? buildInterviewSmsPreview({
        fullName: interviewTarget.fullName,
        position: interviewTarget.position,
        interviewDate,
        interviewTime,
        interviewVenue,
        interviewNotes,
      })
    : '';
  const smsSegments = Math.max(1, Math.ceil(smsPreview.length / 160));
  const actorLabel = isPlatformOwner ? 'CEO of EduGap' : platformRole || 'Hiring Officer';

  return (
    <div className="space-y-5">
      {/* Header & Controls */}
      <Card className="p-5 sm:p-6">
        <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
          <div className="space-y-1 min-w-0">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-50 text-indigo-700 border border-indigo-100 dark:bg-indigo-950/60 dark:text-indigo-300 dark:border-indigo-800/60 shrink-0">
                <Briefcase className="h-4.5 w-4.5" />
              </div>
              <div>
                <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
                  Recruitment &amp; Interviews
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Signed in as <span className="font-medium text-slate-700 dark:text-slate-200">{actorLabel}</span>
                  {actorEmail ? ` (${actorEmail})` : ''}. Moving an applicant to{' '}
                  <span className="font-semibold text-indigo-700 dark:text-indigo-300">Interview</span>{' '}
                  requires a date, time, and venue, which are included in the applicant SMS.
                </p>
              </div>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <Button variant="outline" size="sm" onClick={() => void loadApplicants()} disabled={loading}>
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </Button>
            <Button size="sm" onClick={openAddModal}>
              <Plus className="h-3.5 w-3.5" />
              Add Applicant
            </Button>
          </div>
        </div>

        {/* Summary Filter Strip */}
        <div className="mt-5 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
          <button
            type="button"
            onClick={() => setStageFilter('all')}
            className={`flex items-center justify-between rounded-xl border px-3 py-2 text-left text-xs font-medium transition-colors cursor-pointer ${
              stageFilter === 'all'
                ? 'bg-slate-900 text-white border-slate-900 dark:bg-white dark:text-slate-900'
                : 'border-slate-200 bg-slate-50/70 text-slate-700 hover:bg-slate-100 dark:border-white/10 dark:bg-white/5 dark:text-slate-200 dark:hover:bg-white/10'
            }`}
          >
            <span>All</span>
            <span className="tabular-nums font-semibold">{stageCounts.all}</span>
          </button>
          {STAGE_ORDER.map((stageKey) => {
            const meta = STAGE_META[stageKey];
            const active = stageFilter === stageKey;
            return (
              <button
                key={stageKey}
                type="button"
                onClick={() => setStageFilter(stageKey)}
                className={`flex items-center justify-between rounded-xl border px-3 py-2 text-left text-xs font-medium transition-colors cursor-pointer ${
                  active
                    ? meta.filterActiveClass
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-white/10 dark:bg-white/5 dark:text-slate-200 dark:hover:bg-white/10'
                }`}
              >
                <span>{meta.label}</span>
                <span className="tabular-nums font-semibold">{stageCounts[stageKey]}</span>
              </button>
            );
          })}
        </div>

        {/* Search */}
        <div className="mt-4 relative">
          <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <Input
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search applicants by name, phone, email, position, or venue..."
            className="pl-9"
          />
        </div>
      </Card>

      {/* Inline Feedback Banner */}
      {feedback && (
        <div
          className={`flex items-start justify-between gap-3 rounded-xl border px-4 py-3 text-xs ${
            feedback.type === 'success'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-800/70 dark:bg-emerald-950/40 dark:text-emerald-100'
              : 'border-rose-200 bg-rose-50 text-rose-900 dark:border-rose-800/70 dark:bg-rose-950/40 dark:text-rose-100'
          }`}
        >
          <div className="flex items-start gap-2">
            {feedback.type === 'success' ? (
              <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5 text-emerald-600 dark:text-emerald-400" />
            ) : (
              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-rose-600 dark:text-rose-400" />
            )}
            <span>{feedback.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-xs font-medium opacity-70 hover:opacity-100 cursor-pointer shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Error State */}
      {error && (
        <Card className="p-5 border-rose-200 bg-rose-50/70 dark:border-rose-800/60 dark:bg-rose-950/30">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-sm text-rose-800 dark:text-rose-200">
              <XCircle className="h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
            <Button size="sm" variant="outline" onClick={() => void loadApplicants()}>
              Retry
            </Button>
          </div>
        </Card>
      )}

      {/* Loading / Empty / List */}
      {loading ? (
        <Card className="p-10 text-center text-sm text-slate-500 dark:text-slate-400">
          Loading recruitment pipeline...
        </Card>
      ) : filteredApplicants.length === 0 ? (
        <Card className="p-10 text-center space-y-3">
          <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-2xl bg-slate-100 text-slate-500 dark:bg-white/10 dark:text-slate-300">
            <Users className="h-5 w-5" />
          </div>
          <div className="space-y-1">
            <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              {applicants.length === 0
                ? 'No applicants listed yet'
                : 'No applicants match the current filter'}
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {applicants.length === 0
                ? 'Add candidates to start tracking them from Listed to Interview, Offered, and Hired.'
                : 'Try clearing your search term or selecting a different pipeline stage.'}
            </p>
          </div>
          {applicants.length === 0 && (
            <Button size="sm" onClick={openAddModal}>
              <Plus className="h-3.5 w-3.5" />
              Add First Applicant
            </Button>
          )}
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-4">
          {filteredApplicants.map((applicant) => {
            const meta = STAGE_META[applicant.stage];
            const isBusy = busyApplicantId === applicant.id;
            const hasSchedule = Boolean(
              applicant.interviewDate || applicant.interviewTime || applicant.interviewVenue
            );

            return (
              <Card key={applicant.id} className="p-4 sm:p-5 space-y-4">
                <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
                  <div className="space-y-2 min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                        {applicant.fullName}
                      </h3>
                      <span
                        className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-semibold ${meta.badgeClass}`}
                      >
                        {meta.label}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-slate-600 dark:text-slate-300">
                      <span className="inline-flex items-center gap-1.5 font-medium text-slate-800 dark:text-slate-100">
                        <Briefcase className="h-3.5 w-3.5 text-slate-400" />
                        {applicant.position}
                        {applicant.department ? ` · ${applicant.department}` : ''}
                      </span>
                      <span className="inline-flex items-center gap-1.5 tabular-nums">
                        <Phone className="h-3.5 w-3.5 text-slate-400" />
                        {applicant.phone}
                      </span>
                      {applicant.email && (
                        <span className="inline-flex items-center gap-1.5">
                          <Mail className="h-3.5 w-3.5 text-slate-400" />
                          {applicant.email}
                        </span>
                      )}
                      {applicant.qualification && (
                        <span className="inline-flex items-center gap-1.5">
                          <UserCheck className="h-3.5 w-3.5 text-slate-400" />
                          {applicant.qualification}
                        </span>
                      )}
                    </div>

                    {applicant.notes && (
                      <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                        {applicant.notes}
                      </p>
                    )}
                  </div>

                  {/* Stage & Action Controls */}
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {applicant.stage !== 'interview' ? (
                      <Button
                        size="sm"
                        className="bg-indigo-700 text-white hover:bg-indigo-600 dark:bg-indigo-600 dark:hover:bg-indigo-500"
                        onClick={() => openInterviewModal(applicant)}
                        disabled={isBusy}
                      >
                        <CalendarDays className="h-3.5 w-3.5" />
                        Move to Interview
                      </Button>
                    ) : (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => openInterviewModal(applicant)}
                        disabled={isBusy}
                      >
                        <Send className="h-3.5 w-3.5" />
                        Reschedule / Resend SMS
                      </Button>
                    )}

                    <Select
                      aria-label={`Change stage for ${applicant.fullName}`}
                      value={applicant.stage}
                      disabled={isBusy}
                      onChange={(e) =>
                        void handleStageSelect(applicant, e.target.value as RecruitmentStage)
                      }
                      className="h-9 w-36 text-xs"
                    >
                      {STAGE_ORDER.map((stageKey) => (
                        <option key={stageKey} value={stageKey}>
                          {STAGE_META[stageKey].label}
                        </option>
                      ))}
                    </Select>

                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => openEditModal(applicant)}
                      title="Edit applicant"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      className="text-rose-600 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/40"
                      onClick={() => setDeleteTarget(applicant)}
                      title="Delete applicant"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>

                {/* Scheduled Interview Details */}
                {(applicant.stage === 'interview' || hasSchedule) && (
                  <div className="rounded-xl border border-indigo-200/80 bg-indigo-50/50 p-3.5 dark:border-indigo-800/50 dark:bg-indigo-950/25 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold uppercase tracking-wide text-indigo-800 dark:text-indigo-200">
                        Interview Schedule
                      </span>
                      {applicant.interviewSmsStatus && (
                        <span
                          className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium ${
                            applicant.interviewSmsStatus === 'sent'
                              ? 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800/60 dark:bg-emerald-950/50 dark:text-emerald-300'
                              : 'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-800/60 dark:bg-amber-950/50 dark:text-amber-300'
                          }`}
                        >
                          <MessageSquare className="h-3 w-3" />
                          SMS: {applicant.interviewSmsStatus}
                          {applicant.interviewSmsDetail ? ` (${applicant.interviewSmsDetail})` : ''}
                        </span>
                      )}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
                      <div className="flex items-center gap-2 text-slate-800 dark:text-slate-100">
                        <CalendarDays className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400 shrink-0" />
                        <span className="tabular-nums font-medium">
                          {applicant.interviewDate
                            ? formatInterviewDateHuman(applicant.interviewDate)
                            : 'Not set'}
                        </span>
                      </div>
                      <div className="flex items-center gap-2 text-slate-800 dark:text-slate-100">
                        <Clock className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400 shrink-0" />
                        <span className="tabular-nums font-medium">
                          {applicant.interviewTime
                            ? formatInterviewTimeHuman(applicant.interviewTime)
                            : 'Not set'}
                        </span>
                      </div>
                      <div className="flex items-center gap-2 text-slate-800 dark:text-slate-100 min-w-0">
                        <MapPin className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400 shrink-0" />
                        <span className="font-medium truncate">
                          {applicant.interviewVenue || 'Not set'}
                        </span>
                      </div>
                    </div>

                    {applicant.interviewNotes && (
                      <p className="text-[11px] text-slate-600 dark:text-slate-300">
                        <span className="font-semibold">Notes:</span> {applicant.interviewNotes}
                      </p>
                    )}
                    {applicant.interviewScheduledByEmail && (
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        Scheduled by {applicant.interviewScheduledByEmail}
                        {applicant.interviewScheduledAt
                          ? ` on ${new Date(applicant.interviewScheduledAt).toLocaleString('en-GB')}`
                          : ''}
                      </p>
                    )}
                  </div>
                )}
              </Card>
            );
          })}
        </div>
      )}

      {/* Add / Edit Applicant Modal */}
      <Modal
        open={formOpen}
        onClose={() => !formSaving && setFormOpen(false)}
        title={editingApplicant ? 'Edit Applicant' : 'Add Applicant'}
        subtitle="New applicants start in Listed. When ready to invite them for an interview, you will set the date, time, and venue for the SMS."
        maxWidth="max-w-lg"
      >
        <form onSubmit={(e) => void handleSaveApplicant(e)} className="space-y-4">
          {formError && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800 dark:border-rose-800/70 dark:bg-rose-950/40 dark:text-rose-200">
              {formError}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <label className="space-y-1 text-xs font-medium text-slate-700 dark:text-slate-200 sm:col-span-2">
              Full Name <span className="text-rose-600">*</span>
              <Input
                value={formState.fullName}
                onChange={(e) => setFormState((s) => ({ ...s, fullName: e.target.value }))}
                placeholder="e.g., Kwame Mensah"
                required
              />
            </label>

            <label className="space-y-1 text-xs font-medium text-slate-700 dark:text-slate-200">
              Phone Number (for SMS) <span className="text-rose-600">*</span>
              <Input
                value={formState.phone}
                onChange={(e) => setFormState((s) => ({ ...s, phone: e.target.value }))}
                placeholder="e.g., 0244123456"
                required
              />
            </label>

            <label className="space-y-1 text-xs font-medium text-slate-700 dark:text-slate-200">
              Email Address
              <Input
                type="email"
                value={formState.email}
                onChange={(e) => setFormState((s) => ({ ...s, email: e.target.value }))}
                placeholder="applicant@example.com"
              />
            </label>

            <label className="space-y-1 text-xs font-medium text-slate-700 dark:text-slate-200">
              Position <span className="text-rose-600">*</span>
              <Input
                value={formState.position}
                onChange={(e) => setFormState((s) => ({ ...s, position: e.target.value }))}
                placeholder="e.g., Sales Executive"
                required
              />
            </label>

            <label className="space-y-1 text-xs font-medium text-slate-700 dark:text-slate-200">
              Department
              <Input
                value={formState.department}
                onChange={(e) => setFormState((s) => ({ ...s, department: e.target.value }))}
                placeholder="e.g., Growth & Operations"
              />
            </label>

            <label className="space-y-1 text-xs font-medium text-slate-700 dark:text-slate-200 sm:col-span-2">
              Qualification / Experience
              <Input
                value={formState.qualification}
                onChange={(e) => setFormState((s) => ({ ...s, qualification: e.target.value }))}
                placeholder="e.g., BSc Computer Science, 3 years experience"
              />
            </label>

            <label className="space-y-1 text-xs font-medium text-slate-700 dark:text-slate-200 sm:col-span-2">
              Internal Notes
              <Textarea
                value={formState.notes}
                onChange={(e) => setFormState((s) => ({ ...s, notes: e.target.value }))}
                placeholder="Optional screening notes..."
                rows={3}
              />
            </label>
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-slate-200 dark:border-white/10">
            <Button
              type="button"
              variant="outline"
              onClick={() => setFormOpen(false)}
              disabled={formSaving}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={formSaving}>
              {formSaving
                ? 'Saving...'
                : editingApplicant
                  ? 'Save Changes'
                  : 'Add Applicant'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Mandatory Interview Schedule & SMS Modal */}
      <Modal
        open={Boolean(interviewTarget)}
        onClose={() => !interviewSaving && setInterviewTarget(null)}
        title={
          interviewTarget?.stage === 'interview'
            ? 'Reschedule Interview & Send SMS'
            : 'Schedule Interview (Required)'
        }
        subtitle={
          interviewTarget
            ? `${interviewTarget.fullName} · ${interviewTarget.position} · SMS to ${interviewTarget.phone}`
            : undefined
        }
        maxWidth="max-w-lg"
      >
        {interviewTarget && (
          <form onSubmit={(e) => void handleConfirmInterview(e)} className="space-y-4">
            <div className="rounded-xl border border-indigo-200 bg-indigo-50/70 px-3.5 py-2.5 text-xs text-indigo-900 dark:border-indigo-800/70 dark:bg-indigo-950/40 dark:text-indigo-100">
              All three details — <strong>Date</strong>, <strong>Time</strong>, and{' '}
              <strong>Venue</strong> — are mandatory before moving an applicant to Interview and are
              automatically included in the SMS sent to the applicant.
            </div>

            {interviewError && (
              <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800 dark:border-rose-800/70 dark:bg-rose-950/40 dark:text-rose-200">
                {interviewError}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <label className="space-y-1 text-xs font-medium text-slate-700 dark:text-slate-200">
                Interview Date <span className="text-rose-600">*</span>
                <Input
                  type="date"
                  value={interviewDate}
                  onChange={(e) => setInterviewDate(e.target.value)}
                  required
                />
              </label>

              <label className="space-y-1 text-xs font-medium text-slate-700 dark:text-slate-200">
                Interview Time <span className="text-rose-600">*</span>
                <Input
                  type="time"
                  value={interviewTime}
                  onChange={(e) => setInterviewTime(e.target.value)}
                  required
                />
              </label>

              <label className="space-y-1 text-xs font-medium text-slate-700 dark:text-slate-200 sm:col-span-2">
                Interview Venue / Location <span className="text-rose-600">*</span>
                <Input
                  value={interviewVenue}
                  onChange={(e) => setInterviewVenue(e.target.value)}
                  placeholder="e.g., EduGap HQ, Ring Road Central, Accra (or Google Meet link)"
                  required
                />
              </label>

              <label className="space-y-1 text-xs font-medium text-slate-700 dark:text-slate-200 sm:col-span-2">
                Additional Instructions (Optional)
                <Textarea
                  value={interviewNotes}
                  onChange={(e) => setInterviewNotes(e.target.value)}
                  placeholder="e.g., Please bring your CV and a valid national ID."
                  rows={2}
                />
              </label>
            </div>

            <label className="flex items-center gap-2.5 text-xs text-slate-700 dark:text-slate-200 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={sendSms}
                onChange={(e) => setSendSms(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-indigo-700 focus:ring-indigo-600"
              />
              <span>Send SMS invitation with date, time, and venue to {interviewTarget.phone}</span>
            </label>

            {/* Live SMS Preview */}
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-1.5 dark:border-white/10 dark:bg-white/5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-300">
                  Applicant SMS Preview
                </span>
                <span className="text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                  {smsPreview.length} chars · {smsSegments} SMS segment{smsSegments > 1 ? 's' : ''}
                </span>
              </div>
              <p className="text-xs leading-relaxed text-slate-800 dark:text-slate-100 break-words">
                {smsPreview}
              </p>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-200 dark:border-white/10">
              <Button
                type="button"
                variant="outline"
                onClick={() => setInterviewTarget(null)}
                disabled={interviewSaving}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                className="bg-indigo-700 text-white hover:bg-indigo-600 dark:bg-indigo-600 dark:hover:bg-indigo-500"
                disabled={interviewSaving}
              >
                <Send className="h-3.5 w-3.5" />
                {interviewSaving
                  ? 'Scheduling...'
                  : sendSms
                    ? 'Confirm Interview & Send SMS'
                    : 'Save Interview Schedule'}
              </Button>
            </div>
          </form>
        )}
      </Modal>

      {/* Delete Confirmation Modal */}
      <Modal
        open={Boolean(deleteTarget)}
        onClose={() => !deleting && setDeleteTarget(null)}
        title="Delete Applicant"
        subtitle="This permanently removes the applicant from the recruitment pipeline."
        maxWidth="max-w-md"
      >
        {deleteTarget && (
          <div className="space-y-4">
            <p className="text-sm text-slate-700 dark:text-slate-200">
              Are you sure you want to delete <strong>{deleteTarget.fullName}</strong> (
              {deleteTarget.position})?
            </p>
            <div className="flex justify-end gap-2 pt-2 border-t border-slate-200 dark:border-white/10">
              <Button
                type="button"
                variant="outline"
                onClick={() => setDeleteTarget(null)}
                disabled={deleting}
              >
                Cancel
              </Button>
              <Button
                type="button"
                variant="danger"
                onClick={() => void handleConfirmDelete()}
                disabled={deleting}
              >
                {deleting ? 'Deleting...' : 'Delete Applicant'}
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};
