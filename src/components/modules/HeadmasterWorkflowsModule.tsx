import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  CheckCircle2,
  ClipboardCheck,
  Download,
  FileWarning,
  RefreshCw,
  Send,
  Trash2,
  Upload,
  UserCheck,
  XCircle,
} from 'lucide-react';
import type {
  ClassRoom,
  Employee,
  School,
  StaffQuery,
  StaffQueryCategory,
  StaffQuerySeverity,
  Student,
  StudentEditableFieldKey,
  StudentEditRequest,
  Subject,
  WeeklyLessonPlan,
} from '../../types/edugap';
import {
  closeStaffQuery,
  deleteWeeklyLessonPlan,
  fetchStaffQueries,
  fetchStudentEditRequests,
  fetchWeeklyLessonPlans,
  issueStaffQuery,
  respondToStaffQuery,
  reviewStudentEditRequest,
  reviewWeeklyLessonPlan,
  submitWeeklyLessonPlan,
  uploadTeacherMaterialFile,
} from '../../services/edugapService';
import { formatDate } from '../../lib/utils';
import { Button, Card, Input, Select, Textarea } from '../ui/Primitives';
import { STUDENT_FIELD_LABELS } from '../modals/StudentEditRequestModal';

function getSafeExternalUrl(raw?: string): string | null {
  if (!raw) return null;
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
  } catch {
    return null;
  }
  return null;
}

function currentMondayIso(): string {
  const now = new Date();
  const day = now.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  const monday = new Date(now);
  monday.setDate(now.getDate() + diff);
  return monday.toISOString().slice(0, 10);
}

function fridayFromMonday(mondayIso: string): string {
  const d = new Date(`${mondayIso}T00:00:00`);
  if (Number.isNaN(d.getTime())) return mondayIso;
  d.setDate(d.getDate() + 4);
  return d.toISOString().slice(0, 10);
}

const QUERY_CATEGORIES: StaffQueryCategory[] = [
  'Punctuality & Attendance',
  'Lesson Plan',
  'Conduct',
  'Academic Performance',
  'Administrative',
  'General',
];

// ============================================================================
// 1. STUDENT RECORD EDIT APPROVALS PANEL (HOD & SCHOOL ADMIN)
// ============================================================================
interface StudentEditApprovalsPanelProps {
  school: School;
  canReview?: boolean;
  onStudentUpdated?: (student: Student) => void;
  title?: string;
  subtitle?: string;
}

export const StudentEditApprovalsPanel: React.FC<StudentEditApprovalsPanelProps> = ({
  school,
  canReview = false,
  onStudentUpdated,
  title = 'Student Record Edit Requests',
  subtitle = 'Teacher-submitted student record updates awaiting HOD or School Administrator approval.',
}) => {
  const [requests, setRequests] = useState<StudentEditRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [filter, setFilter] = useState<'all' | 'pending' | 'approved' | 'rejected'>('pending');
  const [noteDrafts, setNoteDrafts] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const list = await fetchStudentEditRequests(school.id);
      setRequests(list);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load student edit requests.');
    } finally {
      setLoading(false);
    }
  }, [school.id]);

  useEffect(() => {
    void load();
  }, [load]);

  const filtered = useMemo(
    () => (filter === 'all' ? requests : requests.filter((r) => r.status === filter)),
    [requests, filter]
  );

  const handleReview = async (req: StudentEditRequest, decision: 'approve' | 'reject') => {
    setBusyId(req.id);
    setError('');
    setNotice('');
    try {
      const res = await reviewStudentEditRequest(
        school.id,
        req.id,
        decision,
        (noteDrafts[req.id] || '').trim() || undefined
      );
      setRequests((prev) => prev.map((r) => (r.id === req.id ? res.request : r)));
      if (res.updatedStudent) onStudentUpdated?.(res.updatedStudent);
      setNotice(
        decision === 'approve'
          ? `Approved and updated ${req.studentName}'s record.`
          : `Rejected edit request for ${req.studentName}.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to process approval.');
    } finally {
      setBusyId(null);
    }
  };

  const pendingCount = requests.filter((r) => r.status === 'pending').length;

  return (
    <Card className="p-5 sm:p-6 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-base font-bold text-slate-950 dark:text-white flex items-center gap-2">
            <ClipboardCheck className="h-4 w-4 text-[#081B5E] dark:text-amber-400" />
            <span>{title}</span>
            {pendingCount > 0 && (
              <span className="rounded bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-900 dark:bg-amber-950/60 dark:text-amber-300">
                {pendingCount} pending
              </span>
            )}
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">{subtitle}</p>
        </div>
        <div className="flex items-center gap-2">
          <Select
            className="w-36 h-8 text-xs"
            value={filter}
            onChange={(e) => setFilter(e.target.value as typeof filter)}
          >
            <option value="pending">Pending ({pendingCount})</option>
            <option value="all">All ({requests.length})</option>
            <option value="approved">Approved</option>
            <option value="rejected">Rejected</option>
          </Select>
          <Button size="sm" variant="outline" onClick={() => void load()} disabled={loading}>
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          </Button>
        </div>
      </div>

      {error && (
        <div className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200">
          <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}
      {notice && (
        <div className="flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200">
          <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
          <span>{notice}</span>
        </div>
      )}

      {loading ? (
        <p className="text-xs text-slate-500 py-4">Loading edit requests...</p>
      ) : filtered.length === 0 ? (
        <p className="text-xs text-slate-500 py-6 text-center rounded-xl border border-dashed border-slate-300 dark:border-slate-700">
          No {filter === 'all' ? '' : filter} student record edit requests found.
        </p>
      ) : (
        <div className="space-y-3">
          {filtered.map((req) => {
            const changedKeys = Object.keys(req.proposedChanges) as StudentEditableFieldKey[];
            return (
              <div
                key={req.id}
                className="rounded-xl border border-slate-200 bg-slate-50/60 p-4 space-y-3 text-xs dark:border-slate-800 dark:bg-slate-950/40"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="font-bold text-sm text-slate-950 dark:text-white">
                      {req.studentName}{' '}
                      <span className="font-mono text-xs font-normal text-slate-500">
                        ({req.studentCode} · {req.className})
                      </span>
                    </div>
                    <div className="text-slate-500 mt-0.5">
                      Requested by <strong className="text-slate-700 dark:text-slate-200">{req.requestedByName}</strong> ·{' '}
                      {req.department} · {formatDate(req.requestedAt)}
                    </div>
                  </div>
                  <span
                    className={`rounded px-2 py-0.5 text-[11px] font-bold capitalize ${
                      req.status === 'approved'
                        ? 'bg-emerald-100 text-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-300'
                        : req.status === 'rejected'
                          ? 'bg-rose-100 text-rose-900 dark:bg-rose-950/60 dark:text-rose-300'
                          : 'bg-amber-100 text-amber-900 dark:bg-amber-950/60 dark:text-amber-300'
                    }`}
                  >
                    {req.status}
                  </span>
                </div>

                <div className="rounded-lg border border-slate-200 bg-white overflow-hidden dark:border-slate-800 dark:bg-slate-900">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-100/80 text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                      <tr>
                        <th className="px-3 py-1.5 font-semibold">Field</th>
                        <th className="px-3 py-1.5 font-semibold">Current Value</th>
                        <th className="px-3 py-1.5 font-semibold">Requested Change</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                      {changedKeys.map((key) => (
                        <tr key={key}>
                          <td className="px-3 py-1.5 font-medium">{STUDENT_FIELD_LABELS[key] || key}</td>
                          <td className="px-3 py-1.5 text-slate-500">{req.previousValues?.[key] || '—'}</td>
                          <td className="px-3 py-1.5 font-semibold text-emerald-800 dark:text-emerald-300">
                            {String(req.proposedChanges[key] || '—')}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <p className="text-slate-700 dark:text-slate-300">
                  <strong>Reason:</strong> {req.reason}
                </p>

                {req.status !== 'pending' ? (
                  <p className="text-[11px] text-slate-500">
                    Reviewed by <strong>{req.reviewedByName}</strong> ({req.reviewedByRole}) on{' '}
                    {formatDate(req.reviewedAt)}
                    {req.reviewNote ? ` — "${req.reviewNote}"` : ''}
                  </p>
                ) : canReview ? (
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <Input
                      className="flex-1 min-w-[200px] h-8 text-xs"
                      placeholder="Optional approval / rejection note..."
                      value={noteDrafts[req.id] || ''}
                      onChange={(e) => setNoteDrafts((p) => ({ ...p, [req.id]: e.target.value }))}
                    />
                    <Button
                      size="sm"
                      disabled={busyId === req.id}
                      onClick={() => void handleReview(req, 'approve')}
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" /> Approve &amp; Apply
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={busyId === req.id}
                      onClick={() => void handleReview(req, 'reject')}
                    >
                      <XCircle className="h-3.5 w-3.5" /> Reject
                    </Button>
                  </div>
                ) : (
                  <p className="text-[11px] text-amber-700 dark:text-amber-400 font-medium">
                    Waiting for approval from your Head of Department or School Administrator.
                  </p>
                )}
              </div>
            );
          })}
        </div>
      )}
    </Card>
  );
};

// ============================================================================
// 2. WEEKLY LESSON PLANS PANEL (TEACHER SUBMIT / HEADMASTER REVIEW)
// ============================================================================
interface WeeklyLessonPlansPanelProps {
  school: School;
  classes: ClassRoom[];
  subjects: Subject[];
  mode: 'teacher' | 'headmaster';
}

export const WeeklyLessonPlansPanel: React.FC<WeeklyLessonPlansPanelProps> = ({
  school,
  classes,
  subjects,
  mode,
}) => {
  const [plans, setPlans] = useState<WeeklyLessonPlan[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'submitted' | 'approved' | 'needs_revision'>('all');
  const [searchText, setSearchText] = useState('');

  // Teacher submission state
  const defaultMon = currentMondayIso();
  const [editingPlanId, setEditingPlanId] = useState('');
  const [form, setForm] = useState({
    classId: classes[0]?.id || '',
    subjectId: subjects[0]?.id || '',
    weekLabel: 'Week 1',
    weekStartDate: defaultMon,
    weekEndDate: fridayFromMonday(defaultMon),
    topic: '',
    objectives: '',
    activities: '',
    resources: '',
  });
  const [attachment, setAttachment] = useState<{ url: string; name: string } | null>(null);
  const [uploading, setUploading] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // Headmaster review state
  const [commentDrafts, setCommentDrafts] = useState<Record<string, string>>({});
  const [reviewingId, setReviewingId] = useState<string | null>(null);

  useEffect(() => {
    if (!form.classId && classes[0]) {
      setForm((p) => ({ ...p, classId: classes[0].id }));
    }
  }, [classes, form.classId]);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const list = await fetchWeeklyLessonPlans(school.id);
      setPlans(list);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load weekly lesson plans.');
    } finally {
      setLoading(false);
    }
  }, [school.id]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    setError('');
    try {
      const uploaded = await uploadTeacherMaterialFile({
        schoolId: school.id,
        classId: form.classId,
        file,
      });
      setAttachment({ url: uploaded.attachmentUrl, name: uploaded.attachmentName });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to attach file.');
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  };

  const handleSubmitPlan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.classId || !form.topic.trim() || !form.objectives.trim()) {
      setError('Please select a class and enter the topic and learning objectives.');
      return;
    }
    setSubmitting(true);
    setError('');
    setNotice('');
    try {
      const selectedSubject = subjects.find((s) => s.id === form.subjectId);
      const saved = await submitWeeklyLessonPlan(school.id, {
        planId: editingPlanId || undefined,
        classId: form.classId,
        subjectId: form.subjectId || undefined,
        subjectName: selectedSubject?.name || 'General',
        weekLabel: form.weekLabel.trim() || 'Week 1',
        weekStartDate: form.weekStartDate,
        weekEndDate: form.weekEndDate || form.weekStartDate,
        topic: form.topic.trim(),
        objectives: form.objectives.trim(),
        activities: form.activities.trim(),
        resources: form.resources.trim() || undefined,
        attachmentUrl: attachment?.url,
        attachmentName: attachment?.name,
      });
      setPlans((prev) => [saved, ...prev.filter((p) => p.id !== saved.id)]);
      setEditingPlanId('');
      setForm((prev) => ({
        ...prev,
        topic: '',
        objectives: '',
        activities: '',
        resources: '',
      }));
      setAttachment(null);
      setNotice(`Submitted ${saved.weekLabel} lesson plan for ${saved.className} to the Headmaster.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to submit lesson plan.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleReviewPlan = async (plan: WeeklyLessonPlan, status: 'approved' | 'needs_revision') => {
    setReviewingId(plan.id);
    setError('');
    setNotice('');
    try {
      const updated = await reviewWeeklyLessonPlan(
        school.id,
        plan.id,
        status,
        (commentDrafts[plan.id] || '').trim() || undefined
      );
      setPlans((prev) => prev.map((p) => (p.id === plan.id ? updated : p)));
      setNotice(
        status === 'approved'
          ? `Approved ${plan.teacherName}'s ${plan.weekLabel} lesson plan.`
          : `Requested revision on ${plan.teacherName}'s ${plan.weekLabel} lesson plan.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to review lesson plan.');
    } finally {
      setReviewingId(null);
    }
  };

  const handleDeletePlan = async (planId: string) => {
    setError('');
    try {
      await deleteWeeklyLessonPlan(school.id, planId);
      setPlans((prev) => prev.filter((p) => p.id !== planId));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete lesson plan.');
    }
  };

  const visiblePlans = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return plans.filter((p) => {
      if (statusFilter !== 'all' && p.status !== statusFilter) return false;
      if (!q) return true;
      return (
        p.teacherName.toLowerCase().includes(q) ||
        p.className.toLowerCase().includes(q) ||
        p.subjectName.toLowerCase().includes(q) ||
        p.topic.toLowerCase().includes(q) ||
        p.weekLabel.toLowerCase().includes(q)
      );
    });
  }, [plans, statusFilter, searchText]);

  return (
    <div className="space-y-5">
      {mode === 'teacher' && (
        <Card className="p-5 sm:p-6 space-y-4">
          <div>
            <h3 className="text-base font-bold text-slate-950 dark:text-white flex items-center gap-2">
              <BookOpen className="h-4 w-4 text-[#081B5E] dark:text-amber-400" />
              <span>{editingPlanId ? 'Revise & Resubmit Weekly Lesson Plan' : 'Submit Weekly Lesson Plan'}</span>
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Submit your lesson plan for the week directly to the Headmaster for review and approval.
            </p>
          </div>

          {error && (
            <div className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200">
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}
          {notice && (
            <div className="flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200">
              <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
              <span>{notice}</span>
            </div>
          )}

          <form onSubmit={handleSubmitPlan} className="space-y-3 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div>
                <label className="block font-medium mb-1">Class *</label>
                <Select
                  value={form.classId}
                  onChange={(e) => setForm({ ...form, classId: e.target.value })}
                >
                  {classes.map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </Select>
              </div>
              <div>
                <label className="block font-medium mb-1">Subject</label>
                <Select
                  value={form.subjectId}
                  onChange={(e) => setForm({ ...form, subjectId: e.target.value })}
                >
                  <option value="">General / All Subjects</option>
                  {subjects.map((s) => (
                    <option key={s.id} value={s.id}>{s.name}</option>
                  ))}
                </Select>
              </div>
              <div>
                <label className="block font-medium mb-1">Week *</label>
                <Input
                  required
                  placeholder="e.g. Week 4"
                  value={form.weekLabel}
                  onChange={(e) => setForm({ ...form, weekLabel: e.target.value })}
                />
              </div>
              <div>
                <label className="block font-medium mb-1">Week Start Date *</label>
                <Input
                  type="date"
                  required
                  value={form.weekStartDate}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      weekStartDate: e.target.value,
                      weekEndDate: fridayFromMonday(e.target.value),
                    })
                  }
                />
              </div>
            </div>

            <div>
              <label className="block font-medium mb-1">Lesson Topic / Sub-Strand *</label>
              <Input
                required
                placeholder="e.g. Fractions, Decimals & Word Problems"
                value={form.topic}
                onChange={(e) => setForm({ ...form, topic: e.target.value })}
              />
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
              <div>
                <label className="block font-medium mb-1">Learning Objectives / Outcomes *</label>
                <Textarea
                  rows={3}
                  required
                  placeholder="By the end of the week, learners should be able to..."
                  value={form.objectives}
                  onChange={(e) => setForm({ ...form, objectives: e.target.value })}
                />
              </div>
              <div>
                <label className="block font-medium mb-1">Teaching Activities &amp; Assessment</label>
                <Textarea
                  rows={3}
                  placeholder="Starter, group activities, board examples, class exercise, homework..."
                  value={form.activities}
                  onChange={(e) => setForm({ ...form, activities: e.target.value })}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
              <div>
                <label className="block font-medium mb-1">Teaching Aids / Resources (Optional)</label>
                <Input
                  placeholder="e.g. Textbook pp. 42–48, flashcards, chart"
                  value={form.resources}
                  onChange={(e) => setForm({ ...form, resources: e.target.value })}
                />
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <label className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 cursor-pointer">
                  <Upload className="h-3.5 w-3.5" />
                  <span>{uploading ? 'Uploading...' : attachment ? 'Replace File' : 'Attach PDF / Doc'}</span>
                  <input
                    type="file"
                    accept=".pdf,.doc,.docx,.ppt,.pptx,.txt,.png,.jpg,.jpeg"
                    className="hidden"
                    disabled={uploading || submitting}
                    onChange={(e) => void handleFileUpload(e)}
                  />
                </label>
                {attachment && (
                  <span className="text-xs text-emerald-700 dark:text-emerald-400 truncate max-w-[200px]">
                    {attachment.name}
                  </span>
                )}
              </div>
            </div>

            <div className="flex flex-wrap justify-end gap-2 pt-1">
              {editingPlanId && (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    setEditingPlanId('');
                    setForm((p) => ({ ...p, topic: '', objectives: '', activities: '', resources: '' }));
                    setAttachment(null);
                  }}
                >
                  Cancel Edit
                </Button>
              )}
              <Button type="submit" disabled={submitting || uploading || classes.length === 0}>
                <Send className="h-3.5 w-3.5" />
                {submitting ? 'Submitting...' : editingPlanId ? 'Resubmit Lesson Plan' : 'Submit to Headmaster'}
              </Button>
            </div>
          </form>
        </Card>
      )}

      <Card className="p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-slate-950 dark:text-white">
              {mode === 'headmaster' ? 'Submitted Weekly Lesson Plans' : 'My Submitted Lesson Plans'}
            </h3>
            <p className="text-xs text-slate-500">
              {mode === 'headmaster'
                ? 'Review teachers’ weekly lesson plans, approve them, or send revision comments.'
                : 'Track approval status and feedback from the Headmaster.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {mode === 'headmaster' && (
              <Input
                placeholder="Search teacher, class, topic..."
                className="w-52 h-8 text-xs"
                value={searchText}
                onChange={(e) => setSearchText(e.target.value)}
              />
            )}
            <Select
              className="w-36 h-8 text-xs"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
            >
              <option value="all">All ({plans.length})</option>
              <option value="submitted">Submitted</option>
              <option value="approved">Approved</option>
              <option value="needs_revision">Needs Revision</option>
            </Select>
            <Button size="sm" variant="outline" onClick={() => void load()} disabled={loading}>
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            </Button>
          </div>
        </div>

        {mode === 'headmaster' && error && (
          <div className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200">
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}
        {mode === 'headmaster' && notice && (
          <div className="flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200">
            <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
            <span>{notice}</span>
          </div>
        )}

        {loading ? (
          <p className="text-xs text-slate-500 py-4">Loading lesson plans...</p>
        ) : visiblePlans.length === 0 ? (
          <p className="text-xs text-slate-500 py-6 text-center rounded-xl border border-dashed border-slate-300 dark:border-slate-700">
            No weekly lesson plans found yet.
          </p>
        ) : (
          <div className="space-y-3">
            {visiblePlans.map((plan) => {
              const safeFile = getSafeExternalUrl(plan.attachmentUrl);
              return (
                <div
                  key={plan.id}
                  className="rounded-xl border border-slate-200 bg-slate-50/50 p-4 space-y-2.5 text-xs dark:border-slate-800 dark:bg-slate-950/40"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <div className="font-bold text-sm text-slate-950 dark:text-white">
                        {plan.weekLabel} · {plan.topic}
                      </div>
                      <div className="text-slate-500 mt-0.5">
                        <strong className="text-slate-700 dark:text-slate-200">{plan.teacherName}</strong> ·{' '}
                        {plan.className} · {plan.subjectName} · {plan.weekStartDate} to {plan.weekEndDate}
                      </div>
                    </div>
                    <span
                      className={`rounded px-2 py-0.5 text-[11px] font-bold ${
                        plan.status === 'approved'
                          ? 'bg-emerald-100 text-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-300'
                          : plan.status === 'needs_revision'
                            ? 'bg-amber-100 text-amber-900 dark:bg-amber-950/60 dark:text-amber-300'
                            : 'bg-sky-100 text-sky-900 dark:bg-sky-950/60 dark:text-sky-300'
                      }`}
                    >
                      {plan.status === 'needs_revision' ? 'Needs Revision' : plan.status === 'approved' ? 'Approved' : 'Submitted'}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3 rounded-lg bg-white p-3 border border-slate-200 dark:border-slate-800 dark:bg-slate-900">
                    <div>
                      <div className="font-semibold text-slate-700 dark:text-slate-300 mb-0.5">Learning Objectives</div>
                      <p className="text-slate-600 dark:text-slate-300 whitespace-pre-wrap">{plan.objectives}</p>
                    </div>
                    <div>
                      <div className="font-semibold text-slate-700 dark:text-slate-300 mb-0.5">Activities &amp; Assessment</div>
                      <p className="text-slate-600 dark:text-slate-300 whitespace-pre-wrap">
                        {plan.activities || '—'}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-3 text-slate-500">
                      {plan.resources && <span>Resources: {plan.resources}</span>}
                      {safeFile && (
                        <a
                          href={safeFile}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 font-semibold text-[#081B5E] hover:underline dark:text-blue-400"
                        >
                          <Download className="h-3.5 w-3.5" /> {plan.attachmentName || 'Download Attachment'}
                        </a>
                      )}
                    </div>
                    {mode === 'teacher' && plan.status !== 'approved' && (
                      <div className="flex items-center gap-2">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            setEditingPlanId(plan.id);
                            setForm({
                              classId: plan.classId,
                              subjectId: plan.subjectId || '',
                              weekLabel: plan.weekLabel,
                              weekStartDate: plan.weekStartDate,
                              weekEndDate: plan.weekEndDate,
                              topic: plan.topic,
                              objectives: plan.objectives,
                              activities: plan.activities,
                              resources: plan.resources || '',
                            });
                            window.scrollTo({ top: 0, behavior: 'smooth' });
                          }}
                        >
                          Edit &amp; Resubmit
                        </Button>
                        <button
                          type="button"
                          onClick={() => void handleDeletePlan(plan.id)}
                          className="p-1.5 text-slate-400 hover:text-rose-600 cursor-pointer"
                          title="Delete lesson plan"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    )}
                  </div>

                  {plan.headmasterComment && (
                    <div className="rounded-lg border border-indigo-200 bg-indigo-50/70 px-3 py-2 text-indigo-950 dark:border-indigo-900 dark:bg-indigo-950/30 dark:text-indigo-200">
                      <strong>Feedback ({plan.reviewedByName || 'Headmaster'}):</strong> {plan.headmasterComment}
                    </div>
                  )}

                  {mode === 'headmaster' && (
                    <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-slate-200 dark:border-slate-800">
                      <Input
                        className="flex-1 min-w-[200px] h-8 text-xs"
                        placeholder="Add Headmaster feedback / comment..."
                        value={commentDrafts[plan.id] ?? ''}
                        onChange={(e) => setCommentDrafts((p) => ({ ...p, [plan.id]: e.target.value }))}
                      />
                      <Button
                        size="sm"
                        disabled={reviewingId === plan.id}
                        onClick={() => void handleReviewPlan(plan, 'approved')}
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" /> Approve
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={reviewingId === plan.id}
                        onClick={() => void handleReviewPlan(plan, 'needs_revision')}
                      >
                        Request Revision
                      </Button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </Card>
    </div>
  );
};

// ============================================================================
// 3. HEADMASTER STAFF QUERIES & STAFF RESPONSE PANEL
// ============================================================================
interface StaffQueriesPanelProps {
  school: School;
  employees?: Employee[];
  mode: 'headmaster' | 'staff_self';
}

export const StaffQueriesPanel: React.FC<StaffQueriesPanelProps> = ({
  school,
  employees = [],
  mode,
}) => {
  const [queries, setQueries] = useState<StaffQuery[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // Headmaster issue form
  const portalStaff = useMemo(
    () => employees.filter((e) => e.roleTitle !== 'Non-Teaching Staff'),
    [employees]
  );
  const [targetEmployeeId, setTargetEmployeeId] = useState('');
  const [subject, setSubject] = useState('');
  const [category, setCategory] = useState<StaffQueryCategory>('General');
  const [severity, setSeverity] = useState<StaffQuerySeverity>('normal');
  const [message, setMessage] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [issuing, setIssuing] = useState(false);

  // Staff response & Headmaster close drafts
  const [responseDrafts, setResponseDrafts] = useState<Record<string, string>>({});
  const [resolutionDrafts, setResolutionDrafts] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);

  useEffect(() => {
    if (!targetEmployeeId && portalStaff[0]) {
      setTargetEmployeeId(portalStaff[0].id);
    }
  }, [portalStaff, targetEmployeeId]);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const list = await fetchStaffQueries(school.id);
      setQueries(list);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load staff queries.');
    } finally {
      setLoading(false);
    }
  }, [school.id]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleIssue = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!targetEmployeeId || !subject.trim() || !message.trim()) {
      setError('Select a staff member and enter both subject and query message.');
      return;
    }
    setIssuing(true);
    setError('');
    setNotice('');
    try {
      const created = await issueStaffQuery(school.id, {
        targetEmployeeId,
        subject: subject.trim(),
        category,
        severity,
        message: message.trim(),
        dueDate: dueDate || undefined,
      });
      setQueries((prev) => [created, ...prev]);
      setSubject('');
      setMessage('');
      setDueDate('');
      setNotice(`Query sent to ${created.targetEmployeeName}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to send query.');
    } finally {
      setIssuing(false);
    }
  };

  const handleRespond = async (q: StaffQuery) => {
    const text = (responseDrafts[q.id] || '').trim();
    if (!text) return;
    setBusyId(q.id);
    setError('');
    setNotice('');
    try {
      const updated = await respondToStaffQuery(school.id, q.id, text);
      setQueries((prev) => prev.map((x) => (x.id === q.id ? updated : x)));
      setResponseDrafts((p) => ({ ...p, [q.id]: '' }));
      setNotice(`Your response to "${q.subject}" has been sent to the Headmaster.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to submit response.');
    } finally {
      setBusyId(null);
    }
  };

  const handleClose = async (q: StaffQuery) => {
    setBusyId(q.id);
    setError('');
    setNotice('');
    try {
      const updated = await closeStaffQuery(
        school.id,
        q.id,
        (resolutionDrafts[q.id] || '').trim() || undefined
      );
      setQueries((prev) => prev.map((x) => (x.id === q.id ? updated : x)));
      setNotice(`Closed query "${q.subject}".`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to close query.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-5">
      {mode === 'headmaster' && (
        <Card className="p-5 sm:p-6 space-y-4">
          <div>
            <h3 className="text-base font-bold text-slate-950 dark:text-white flex items-center gap-2">
              <FileWarning className="h-4 w-4 text-[#081B5E] dark:text-amber-400" />
              <span>Send a Query to Staff</span>
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Issue a formal private query to any staff member. Only that staff member and school leadership can view and respond to it.
            </p>
          </div>

          {error && (
            <div className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200">
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}
          {notice && (
            <div className="flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200">
              <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
              <span>{notice}</span>
            </div>
          )}

          <form onSubmit={handleIssue} className="space-y-3 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div>
                <label className="block font-medium mb-1">Staff Member *</label>
                <Select
                  value={targetEmployeeId}
                  onChange={(e) => setTargetEmployeeId(e.target.value)}
                >
                  {portalStaff.length === 0 ? (
                    <option value="">No staff available</option>
                  ) : (
                    portalStaff.map((emp) => (
                      <option key={emp.id} value={emp.id}>
                        {emp.fullName} ({emp.roleTitle})
                      </option>
                    ))
                  )}
                </Select>
              </div>
              <div>
                <label className="block font-medium mb-1">Category</label>
                <Select
                  value={category}
                  onChange={(e) => setCategory(e.target.value as StaffQueryCategory)}
                >
                  {QUERY_CATEGORIES.map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </Select>
              </div>
              <div>
                <label className="block font-medium mb-1">Priority</label>
                <Select
                  value={severity}
                  onChange={(e) => setSeverity(e.target.value as StaffQuerySeverity)}
                >
                  <option value="normal">Normal</option>
                  <option value="warning">Formal Warning</option>
                  <option value="urgent">Urgent</option>
                </Select>
              </div>
              <div>
                <label className="block font-medium mb-1">Response Due Date</label>
                <Input
                  type="date"
                  value={dueDate}
                  onChange={(e) => setDueDate(e.target.value)}
                />
              </div>
            </div>

            <div>
              <label className="block font-medium mb-1">Subject *</label>
              <Input
                required
                placeholder="e.g. Late submission of Week 3 lesson plan"
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
              />
            </div>

            <div>
              <label className="block font-medium mb-1">Query Message *</label>
              <Textarea
                rows={3}
                required
                placeholder="State the issue clearly and what explanation or action is required..."
                value={message}
                onChange={(e) => setMessage(e.target.value)}
              />
            </div>

            <div className="flex justify-end">
              <Button type="submit" disabled={issuing || !targetEmployeeId}>
                <Send className="h-3.5 w-3.5" />
                {issuing ? 'Sending Query...' : 'Send Query'}
              </Button>
            </div>
          </form>
        </Card>
      )}

      <Card className="p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-slate-950 dark:text-white">
              {mode === 'headmaster' ? 'Issued Staff Queries & Responses' : 'My Official Queries from Headmaster'}
            </h3>
            <p className="text-xs text-slate-500">
              {mode === 'headmaster'
                ? 'Track staff responses and close resolved queries.'
                : 'Read official queries sent to you and submit your formal written response.'}
            </p>
          </div>
          <Button size="sm" variant="outline" onClick={() => void load()} disabled={loading}>
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          </Button>
        </div>

        {mode === 'staff_self' && error && (
          <div className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200">
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}
        {mode === 'staff_self' && notice && (
          <div className="flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200">
            <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
            <span>{notice}</span>
          </div>
        )}

        {loading ? (
          <p className="text-xs text-slate-500 py-4">Loading queries...</p>
        ) : queries.length === 0 ? (
          <p className="text-xs text-slate-500 py-6 text-center rounded-xl border border-dashed border-slate-300 dark:border-slate-700">
            {mode === 'headmaster'
              ? 'No queries issued yet.'
              : 'No official queries have been sent to you.'}
          </p>
        ) : (
          <div className="space-y-3">
            {queries.map((q) => (
              <div
                key={q.id}
                className="rounded-xl border border-slate-200 bg-slate-50/50 p-4 space-y-3 text-xs dark:border-slate-800 dark:bg-slate-950/40"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="font-bold text-sm text-slate-950 dark:text-white flex flex-wrap items-center gap-2">
                      <span>{q.subject}</span>
                      {q.severity !== 'normal' && (
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${
                            q.severity === 'urgent'
                              ? 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300'
                              : 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                          }`}
                        >
                          {q.severity}
                        </span>
                      )}
                    </div>
                    <div className="text-slate-500 mt-0.5">
                      {mode === 'headmaster' ? (
                        <>To: <strong className="text-slate-700 dark:text-slate-200">{q.targetEmployeeName}</strong> ({q.targetEmployeeRole}) · </>
                      ) : (
                        <>From: <strong className="text-slate-700 dark:text-slate-200">{q.issuedByName}</strong> · </>
                      )}
                      {q.category} · Issued {formatDate(q.issuedAt)}
                      {q.dueDate ? ` · Due ${q.dueDate}` : ''}
                    </div>
                  </div>
                  <span
                    className={`rounded px-2 py-0.5 text-[11px] font-bold ${
                      q.status === 'closed'
                        ? 'bg-slate-200 text-slate-800 dark:bg-slate-800 dark:text-slate-300'
                        : q.status === 'responded'
                          ? 'bg-emerald-100 text-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-300'
                          : 'bg-rose-100 text-rose-900 dark:bg-rose-950/60 dark:text-rose-300'
                    }`}
                  >
                    {q.status === 'open' ? 'Awaiting Response' : q.status === 'responded' ? 'Responded' : 'Closed'}
                  </span>
                </div>

                <div className="rounded-lg bg-white border border-slate-200 p-3 text-slate-800 whitespace-pre-wrap dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200">
                  {q.message}
                </div>

                {q.staffResponse && (
                  <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 p-3 text-emerald-950 dark:border-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-200 space-y-1">
                    <div className="font-semibold">
                      Staff Response ({q.respondedByName || q.targetEmployeeName} · {formatDate(q.respondedAt)}):
                    </div>
                    <p className="whitespace-pre-wrap">{q.staffResponse}</p>
                  </div>
                )}

                {q.resolutionNote && (
                  <div className="rounded-lg border border-slate-200 bg-slate-100 p-2.5 text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300">
                    <strong>Closing Remark ({q.closedByName || 'Headmaster'}):</strong> {q.resolutionNote}
                  </div>
                )}

                {mode === 'staff_self' && q.status !== 'closed' && (
                  <div className="space-y-2 pt-1 border-t border-slate-200 dark:border-slate-800">
                    <label className="block font-semibold text-slate-700 dark:text-slate-300">
                      {q.staffResponse ? 'Update Your Response' : 'Write Your Response'}
                    </label>
                    <Textarea
                      rows={2}
                      placeholder="Write your clear response or explanation..."
                      value={responseDrafts[q.id] ?? ''}
                      onChange={(e) => setResponseDrafts((p) => ({ ...p, [q.id]: e.target.value }))}
                    />
                    <div className="flex justify-end">
                      <Button
                        size="sm"
                        disabled={busyId === q.id || !(responseDrafts[q.id] || '').trim()}
                        onClick={() => void handleRespond(q)}
                      >
                        <Send className="h-3.5 w-3.5" />
                        {busyId === q.id ? 'Submitting...' : 'Submit Response'}
                      </Button>
                    </div>
                  </div>
                )}

                {mode === 'headmaster' && q.status !== 'closed' && (
                  <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-slate-200 dark:border-slate-800">
                    <Input
                      className="flex-1 min-w-[200px] h-8 text-xs"
                      placeholder="Optional closing / resolution remark..."
                      value={resolutionDrafts[q.id] ?? ''}
                      onChange={(e) => setResolutionDrafts((p) => ({ ...p, [q.id]: e.target.value }))}
                    />
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={busyId === q.id}
                      onClick={() => void handleClose(q)}
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" /> Close Query
                    </Button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
};

// ============================================================================
// 4. HEADMASTER DESK MODULE (COMBINED ADMIN VIEW)
// ============================================================================
interface HeadmasterDeskModuleProps {
  school: School;
  classes: ClassRoom[];
  subjects: Subject[];
  employees: Employee[];
  onStudentUpdated?: (student: Student) => void;
}

export const HeadmasterDeskModule: React.FC<HeadmasterDeskModuleProps> = ({
  school,
  classes,
  subjects,
  employees,
  onStudentUpdated,
}) => {
  const [tab, setTab] = useState<'lesson_plans' | 'queries' | 'student_edits'>('lesson_plans');

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-xl font-bold text-slate-950 dark:text-white">
            Headmaster Desk
          </h2>
          <p className="text-xs text-slate-500">
            Review weekly lesson plans, send queries to staff, and approve teacher student-record edits.
          </p>
        </div>
        <div className="flex flex-wrap gap-1 rounded-xl border border-slate-200 bg-slate-100/80 p-1 dark:border-slate-800 dark:bg-slate-900">
          {[
            { key: 'lesson_plans', label: 'Weekly Lesson Plans', icon: BookOpen },
            { key: 'queries', label: 'Staff Queries', icon: FileWarning },
            { key: 'student_edits', label: 'Student Edit Approvals', icon: UserCheck },
          ].map((item) => (
            <button
              key={item.key}
              type="button"
              onClick={() => setTab(item.key as typeof tab)}
              className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium cursor-pointer whitespace-nowrap ${
                tab === item.key
                  ? 'bg-[#081B5E] text-white shadow-sm dark:bg-blue-600'
                  : 'text-slate-700 hover:bg-white/80 dark:text-slate-300 dark:hover:bg-slate-800'
              }`}
            >
              <item.icon className="h-3.5 w-3.5" />
              <span>{item.label}</span>
            </button>
          ))}
        </div>
      </div>

      {tab === 'lesson_plans' && (
        <WeeklyLessonPlansPanel
          school={school}
          classes={classes}
          subjects={subjects}
          mode="headmaster"
        />
      )}
      {tab === 'queries' && (
        <StaffQueriesPanel school={school} employees={employees} mode="headmaster" />
      )}
      {tab === 'student_edits' && (
        <StudentEditApprovalsPanel
          school={school}
          canReview
          onStudentUpdated={onStudentUpdated}
        />
      )}
    </div>
  );
};
