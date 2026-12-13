import React, { useMemo, useState } from 'react';
import { MessageSquareWarning, Send } from 'lucide-react';
import type { ParentComplaint, School } from '../../types/edugap';
import { logAuditEvent, updateTenantRecord } from '../../services/edugapService';
import { formatDate } from '../../lib/utils';
import { Button, Card, Input, Select, Textarea } from '../ui/Primitives';

interface ComplaintsInboxModuleProps {
  school: School;
  complaints: ParentComplaint[];
  actorUid: string;
  actorEmail: string;
}

export const ComplaintsInboxModule: React.FC<ComplaintsInboxModuleProps> = ({
  school,
  complaints,
  actorUid,
  actorEmail,
}) => {
  const [statusFilter, setStatusFilter] = useState<'all' | 'open' | 'in_review' | 'resolved'>('all');
  const [search, setSearch] = useState('');
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [statusDrafts, setStatusDrafts] = useState<Record<string, ParentComplaint['status']>>({});
  const [savingId, setSavingId] = useState<string | null>(null);
  const [notice, setNotice] = useState('');

  const sortedComplaints = useMemo(
    () =>
      [...complaints].sort(
        (a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime()
      ),
    [complaints]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return sortedComplaints.filter((c) => {
      if (statusFilter !== 'all' && c.status !== statusFilter) return false;
      if (!q) return true;
      return (
        c.subject.toLowerCase().includes(q) ||
        c.message.toLowerCase().includes(q) ||
        c.studentName.toLowerCase().includes(q) ||
        c.parentName.toLowerCase().includes(q) ||
        c.category.toLowerCase().includes(q)
      );
    });
  }, [sortedComplaints, statusFilter, search]);

  const openCount = complaints.filter((c) => c.status === 'open').length;
  const inReviewCount = complaints.filter((c) => c.status === 'in_review').length;
  const resolvedCount = complaints.filter((c) => c.status === 'resolved').length;

  const handleSaveResponse = async (item: ParentComplaint) => {
    const nextStatus = statusDrafts[item.id] ?? item.status;
    const nextReply = (replyDrafts[item.id] ?? item.adminReply ?? '').trim();
    setSavingId(item.id);
    try {
      await updateTenantRecord(school.id, 'complaints', item.id, {
        status: nextStatus,
        adminReply: nextReply,
        replyByName: school.headteacherName || actorEmail,
        replyByRole: 'School Administrator',
        resolvedByEmail: actorEmail,
        resolvedAt: new Date().toISOString(),
      });
      await logAuditEvent(
        school.id,
        actorUid,
        actorEmail,
        'COMPLAINT_UPDATED',
        'complaints',
        item.id,
        `Updated complaint "${item.subject}" (${nextStatus})`
      );
      setNotice(`Saved administrator response for "${item.subject}".`);
    } finally {
      setSavingId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-xl font-bold">Parent Complaints Box · School Administrator Inbox</h2>
          <p className="text-xs text-slate-500">
            Complaints submitted directly by parents from the Parent Portal · Open: {openCount} · In Review: {inReviewCount} · Resolved: {resolvedCount}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Input
            placeholder="Search student, parent, subject..."
            className="w-56 h-9 text-xs"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-900">
            {(['all', 'open', 'in_review', 'resolved'] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium capitalize cursor-pointer whitespace-nowrap shrink-0 ${
                  statusFilter === st
                    ? 'bg-white text-emerald-950 shadow-sm dark:bg-slate-800 dark:text-white'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                {st.replace('_', ' ')}
              </button>
            ))}
          </div>
        </div>
      </div>

      {notice && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-medium text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300">
          {notice}
        </div>
      )}

      {filtered.length === 0 ? (
        <Card className="p-8 text-center space-y-2">
          <MessageSquareWarning className="h-8 w-8 mx-auto text-slate-400" />
          <h3 className="text-base font-semibold">No Parent Complaints Found</h3>
          <p className="text-xs text-slate-500">
            Complaints sent by parents in the Parent Portal appear here immediately for School Administrator review.
          </p>
        </Card>
      ) : (
        <div className="space-y-4">
          {filtered.map((item) => {
            const currentStatus = statusDrafts[item.id] ?? item.status;
            const currentReply = replyDrafts[item.id] ?? item.adminReply ?? '';
            return (
              <Card key={item.id} className="p-5 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="font-semibold text-slate-900 dark:text-white text-sm">{item.subject}</span>
                      <span aria-hidden="true">·</span>
                      <span className="text-slate-600 dark:text-slate-300">{item.category}</span>
                      <span aria-hidden="true">·</span>
                      <span className={item.priority === 'urgent' ? 'font-semibold text-red-600 dark:text-red-400' : 'text-slate-500'}>
                        {item.priority === 'urgent' ? 'Urgent' : 'Normal'}
                      </span>
                    </div>
                    <div className="text-xs text-slate-500">
                      <strong className="text-[#081B5E] dark:text-blue-400">
                        {item.recipientType === 'teacher' && item.targetTeacherName
                          ? `To: ${item.targetTeacherName} (${item.targetTeacherRole || 'Teacher'})`
                          : 'To: School Administrator'}
                      </strong>
                      <span className="mx-1.5" aria-hidden="true">·</span>
                      Parent: <strong className="text-slate-700 dark:text-slate-200">{item.parentName}</strong> ({item.parentPhone || item.submittedByEmail})
                      <span className="mx-1.5" aria-hidden="true">·</span>
                      Student: <strong className="text-slate-700 dark:text-slate-200">{item.studentName}</strong> ({item.studentCode} · {item.className})
                      <span className="mx-1.5" aria-hidden="true">·</span>
                      {formatDate(item.createdAt)}
                    </div>
                  </div>

                  <span
                    className={`text-xs font-semibold capitalize ${
                      item.status === 'resolved'
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : item.status === 'in_review'
                          ? 'text-amber-600 dark:text-amber-400'
                          : 'text-red-600 dark:text-red-400'
                    }`}
                  >
                    {item.status.replace('_', ' ')}
                  </span>
                </div>

                <p className="rounded-lg bg-slate-50 px-4 py-3 text-sm text-slate-700 dark:bg-slate-950/60 dark:text-slate-200">
                  {item.message}
                </p>

                <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-start pt-1">
                  <div className="md:col-span-3">
                    <label className="block text-[11px] font-medium text-slate-500 mb-1">Complaint Status</label>
                    <Select
                      value={currentStatus}
                      onChange={(e) =>
                        setStatusDrafts({ ...statusDrafts, [item.id]: e.target.value as ParentComplaint['status'] })
                      }
                    >
                      <option value="open">Open</option>
                      <option value="in_review">In Review</option>
                      <option value="resolved">Resolved</option>
                    </Select>
                  </div>
                  <div className="md:col-span-7">
                    <label className="block text-[11px] font-medium text-slate-500 mb-1">Administrator Response to Parent</label>
                    <Textarea
                      rows={2}
                      placeholder="Write official response or resolution notes visible to the parent..."
                      value={currentReply}
                      onChange={(e) => setReplyDrafts({ ...replyDrafts, [item.id]: e.target.value })}
                    />
                  </div>
                  <div className="md:col-span-2 md:pt-5">
                    <Button
                      size="sm"
                      className="w-full"
                      disabled={savingId === item.id}
                      onClick={() => handleSaveResponse(item)}
                    >
                      <Send className="h-3.5 w-3.5" />
                      {savingId === item.id ? 'Saving...' : 'Update'}
                    </Button>
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
};
