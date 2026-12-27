import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Copy,
  Download,
  ExternalLink,
  Eye,
  FileText,
  RefreshCw,
  ShieldAlert,
  XCircle,
} from 'lucide-react';
import type { AdminSenderIdRequest } from '../../types/edugap';
import {
  decideAdminSenderIdRequest,
  fetchAdminSenderIdAuthDoc,
} from '../../services/edugapService';
import { formatDate } from '../../lib/utils';
import { Button, Card, Modal, Textarea } from '../ui/Primitives';

interface SenderIdRequestsPanelProps {
  requests: AdminSenderIdRequest[];
  loading: boolean;
  onRefresh: () => Promise<void> | void;
  onNotice: (text: string, isError?: boolean) => void;
}

type StatusFilter = 'all' | 'pending' | 'approved' | 'rejected';

function statusBadge(status: AdminSenderIdRequest['status']) {
  switch (status) {
    case 'approved':
      return {
        label: 'Approved',
        cls: 'bg-emerald-100 text-emerald-800 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800',
      };
    case 'pending':
      return {
        label: 'Pending Arkesel',
        cls: 'bg-amber-100 text-amber-800 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800',
      };
    case 'manual_required':
      return {
        label: 'Add on Arkesel',
        cls: 'bg-orange-100 text-orange-900 border-orange-200 dark:bg-orange-950/50 dark:text-orange-300 dark:border-orange-800',
      };
    case 'rejected':
      return {
        label: 'Rejected',
        cls: 'bg-red-100 text-red-800 border-red-200 dark:bg-red-950/50 dark:text-red-300 dark:border-red-800',
      };
    default:
      return {
        label: 'Draft',
        cls: 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
      };
  }
}

export const SenderIdRequestsPanel: React.FC<SenderIdRequestsPanelProps> = ({
  requests,
  loading,
  onRefresh,
  onNotice,
}) => {
  const [filter, setFilter] = useState<StatusFilter>('all');
  const [busyKey, setBusyKey] = useState('');
  const [copiedId, setCopiedId] = useState('');
  const [showRefModal, setShowRefModal] = useState(false);
  const [rejectTarget, setRejectTarget] = useState<AdminSenderIdRequest | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [docPreview, setDocPreview] = useState<{
    schoolName: string;
    name: string;
    mimeType: string;
    dataUrl: string;
  } | null>(null);

  const counts = useMemo(() => {
    const pending = requests.filter(
      (r) => r.status === 'pending' || r.status === 'manual_required' || r.status === 'not_registered'
    ).length;
    const approved = requests.filter((r) => r.status === 'approved').length;
    const rejected = requests.filter((r) => r.status === 'rejected').length;
    return { total: requests.length, pending, approved, rejected };
  }, [requests]);

  const filtered = useMemo(() => {
    if (filter === 'all') return requests;
    if (filter === 'pending') {
      return requests.filter(
        (r) => r.status === 'pending' || r.status === 'manual_required' || r.status === 'not_registered'
      );
    }
    return requests.filter((r) => r.status === filter);
  }, [requests, filter]);

  const handleCopy = (senderId: string) => {
    navigator.clipboard?.writeText(senderId).catch(() => {});
    setCopiedId(senderId);
    setTimeout(() => setCopiedId(''), 1800);
  };

  const handleApprove = async (reqItem: AdminSenderIdRequest) => {
    setBusyKey(`${reqItem.schoolId}:approve`);
    try {
      const res = await decideAdminSenderIdRequest(reqItem.schoolId, {
        action: 'approve',
        senderId: reqItem.senderId,
      });
      onNotice(res.message || `Approved "${reqItem.senderId}" for ${reqItem.schoolName}.`);
      await onRefresh();
    } catch (err) {
      onNotice(err instanceof Error ? err.message : 'Unable to approve Sender ID.', true);
    } finally {
      setBusyKey('');
    }
  };

  const handleSync = async (reqItem: AdminSenderIdRequest) => {
    setBusyKey(`${reqItem.schoolId}:sync`);
    try {
      const res = await decideAdminSenderIdRequest(reqItem.schoolId, {
        action: 'sync_arkesel',
        senderId: reqItem.senderId,
      });
      onNotice(res.senderSync?.message || `Synced "${reqItem.senderId}" with Arkesel.`);
      await onRefresh();
    } catch (err) {
      onNotice(err instanceof Error ? err.message : 'Unable to sync with Arkesel.', true);
    } finally {
      setBusyKey('');
    }
  };

  const handleConfirmReject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rejectTarget) return;
    setBusyKey(`${rejectTarget.schoolId}:reject`);
    try {
      const res = await decideAdminSenderIdRequest(rejectTarget.schoolId, {
        action: 'reject',
        senderId: rejectTarget.senderId,
        reason: rejectReason.trim(),
      });
      onNotice(res.message || `Rejected "${rejectTarget.senderId}" for ${rejectTarget.schoolName}.`);
      setRejectTarget(null);
      setRejectReason('');
      await onRefresh();
    } catch (err) {
      onNotice(err instanceof Error ? err.message : 'Unable to reject Sender ID.', true);
    } finally {
      setBusyKey('');
    }
  };

  const handleViewDoc = async (reqItem: AdminSenderIdRequest) => {
    setBusyKey(`${reqItem.schoolId}:doc`);
    try {
      const doc = await fetchAdminSenderIdAuthDoc(reqItem.schoolId);
      setDocPreview({
        schoolName: reqItem.schoolName,
        name: doc.name,
        mimeType: doc.mimeType,
        dataUrl: doc.dataUrl,
      });
    } catch (err) {
      onNotice(err instanceof Error ? err.message : 'Unable to open authorization letter.', true);
    } finally {
      setBusyKey('');
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-slate-950 dark:text-white">
            SMS Sender ID Requests (Arkesel Queue)
          </h2>
          <p className="text-xs text-slate-500">
            Review school Sender ID applications, add them on EduGap&apos;s Arkesel account, and mark
            them Approved so they go live on the School Administrator&apos;s platform.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant="outline" onClick={() => setShowRefModal(true)}>
            <Eye className="h-3.5 w-3.5" /> Arkesel Form Reference
          </Button>
          <a
            href="https://sms.arkesel.com/user/sms/senderid/list"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-emerald-900 px-3 text-xs font-semibold text-white hover:bg-emerald-800"
          >
            <ExternalLink className="h-3.5 w-3.5" /> Open Arkesel Sender IDs
          </a>
          <Button size="sm" variant="outline" disabled={loading} onClick={onRefresh}>
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
          </Button>
        </div>
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Card className="p-4">
          <div className="text-[11px] font-medium text-slate-500">Total Requests</div>
          <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-slate-950 dark:text-white">
            {counts.total}
          </div>
        </Card>
        <Card className="p-4 border-amber-200 dark:border-amber-900/60">
          <div className="text-[11px] font-medium text-amber-700 dark:text-amber-400">
            Pending / Action Needed
          </div>
          <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-amber-700 dark:text-amber-400">
            {counts.pending}
          </div>
        </Card>
        <Card className="p-4 border-emerald-200 dark:border-emerald-900/60">
          <div className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
            Approved &amp; Active
          </div>
          <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
            {counts.approved}
          </div>
        </Card>
        <Card className="p-4">
          <div className="text-[11px] font-medium text-red-600 dark:text-red-400">Rejected</div>
          <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-red-600 dark:text-red-400">
            {counts.rejected}
          </div>
        </Card>
      </div>

      {/* Filter Pills */}
      <div className="flex flex-wrap gap-1.5">
        {(
          [
            { key: 'all', label: `All (${counts.total})` },
            { key: 'pending', label: `Action Needed (${counts.pending})` },
            { key: 'approved', label: `Approved (${counts.approved})` },
            { key: 'rejected', label: `Rejected (${counts.rejected})` },
          ] as const
        ).map((item) => (
          <button
            key={item.key}
            type="button"
            onClick={() => setFilter(item.key)}
            className={`rounded-lg px-3 py-1.5 text-xs font-medium cursor-pointer border transition-colors ${
              filter === item.key
                ? 'bg-emerald-900 text-white border-emerald-900 dark:bg-emerald-700 dark:border-emerald-700'
                : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50 dark:bg-slate-900 dark:text-slate-300 dark:border-slate-700'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {/* Requests List */}
      {loading && requests.length === 0 ? (
        <Card className="p-8 text-center text-xs text-slate-500">
          Loading school Sender ID requests...
        </Card>
      ) : filtered.length === 0 ? (
        <Card className="p-8 text-center text-xs text-slate-500">
          No Sender ID requests match this filter yet.
        </Card>
      ) : (
        <div className="space-y-3">
          {filtered.map((reqItem) => {
            const badge = statusBadge(reqItem.status);
            const isBusy = busyKey.startsWith(`${reqItem.schoolId}:`);
            return (
              <Card key={reqItem.schoolId} className="p-4 sm:p-5 space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-sm text-slate-950 dark:text-white">
                        {reqItem.schoolName}
                      </span>
                      <span className="font-mono text-[11px] text-slate-500">
                        {reqItem.schoolCode}
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[11px] font-semibold ${badge.cls}`}
                      >
                        {reqItem.status === 'approved' ? (
                          <CheckCircle2 className="h-3 w-3" />
                        ) : reqItem.status === 'rejected' ? (
                          <XCircle className="h-3 w-3" />
                        ) : reqItem.status === 'manual_required' ? (
                          <ShieldAlert className="h-3 w-3" />
                        ) : (
                          <Clock className="h-3 w-3" />
                        )}
                        {badge.label}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600 dark:text-slate-300">
                      <span className="inline-flex items-center gap-1.5">
                        Sender ID:{' '}
                        <strong className="font-mono text-slate-950 dark:text-white text-[13px]">
                          {reqItem.senderId}
                        </strong>
                        <button
                          type="button"
                          onClick={() => handleCopy(reqItem.senderId)}
                          className="inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[10px] font-medium bg-slate-100 text-slate-700 hover:bg-slate-200 cursor-pointer dark:bg-slate-800 dark:text-slate-300"
                        >
                          <Copy className="h-3 w-3" />
                          {copiedId === reqItem.senderId ? 'Copied' : 'Copy'}
                        </button>
                      </span>
                      <span>
                        Represents: <strong>{reqItem.represents}</strong>
                      </span>
                      <span className="font-mono tabular-nums">
                        SMS: {reqItem.smsCredits} / {reqItem.smsLimit} cr{' '}
                        {!reqItem.smsArkeselActive && (
                          <strong className="text-red-600 dark:text-red-400">
                            (Arkesel Deactivated)
                          </strong>
                        )}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-0.5 text-[11px] text-slate-500">
                      {reqItem.submittedAt && (
                        <span>Submitted: {formatDate(reqItem.submittedAt)}</span>
                      )}
                      {reqItem.requestedByEmail && (
                        <span>By: {reqItem.requestedByEmail}</span>
                      )}
                      {reqItem.approvedAt && (
                        <span>Approved: {formatDate(reqItem.approvedAt)}</span>
                      )}
                      {reqItem.decidedBy && (
                        <span>Reviewed by: {reqItem.decidedBy}</span>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {reqItem.hasAuthDoc && (
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={isBusy}
                        onClick={() => handleViewDoc(reqItem)}
                      >
                        <FileText className="h-3.5 w-3.5" />
                        View Auth Letter
                      </Button>
                    )}
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={isBusy}
                      onClick={() => handleSync(reqItem)}
                    >
                      <RefreshCw
                        className={`h-3.5 w-3.5 ${
                          busyKey === `${reqItem.schoolId}:sync` ? 'animate-spin' : ''
                        }`}
                      />
                      Sync Arkesel
                    </Button>
                    {reqItem.status !== 'approved' && (
                      <Button
                        size="sm"
                        disabled={isBusy}
                        onClick={() => handleApprove(reqItem)}
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        {busyKey === `${reqItem.schoolId}:approve`
                          ? 'Approving...'
                          : 'Mark Approved'}
                      </Button>
                    )}
                    {reqItem.status !== 'rejected' && (
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={isBusy}
                        onClick={() => {
                          setRejectTarget(reqItem);
                          setRejectReason(reqItem.rejectedReason || '');
                        }}
                        className="text-red-700 border-red-200 hover:bg-red-50 dark:text-red-400 dark:border-red-900"
                      >
                        <XCircle className="h-3.5 w-3.5" /> Reject
                      </Button>
                    )}
                  </div>
                </div>

                {reqItem.message && (
                  <p className="text-[11px] text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-800/60 rounded-lg px-3 py-2">
                    {reqItem.message}
                  </p>
                )}
                {reqItem.rejectedReason && reqItem.status === 'rejected' && (
                  <p className="text-[11px] text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/30 rounded-lg px-3 py-2">
                    Rejection reason: {reqItem.rejectedReason}
                  </p>
                )}
              </Card>
            );
          })}
        </div>
      )}

      {/* Arkesel Reference Screenshot Modal */}
      <Modal
        open={showRefModal}
        onClose={() => setShowRefModal(false)}
        title="Arkesel Request New Sender ID Reference"
        subtitle="Use this layout when submitting the school's Sender ID on https://sms.arkesel.com/user/sms/senderid/list"
        maxWidth="max-w-3xl"
      >
        <div className="space-y-3 text-xs">
          <img
            src="/assets/aistudio/image_0abce631.png"
            alt="Arkesel Request New Sender ID modal reference"
            className="w-full rounded-lg border border-slate-200 dark:border-slate-700"
          />
          <div className="flex justify-end gap-2">
            <a
              href="https://sms.arkesel.com/user/sms/senderid/list"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-emerald-900 px-3 font-semibold text-white hover:bg-emerald-800"
            >
              <ExternalLink className="h-3.5 w-3.5" /> Open Arkesel Portal
            </a>
            <Button variant="outline" onClick={() => setShowRefModal(false)}>
              Close
            </Button>
          </div>
        </div>
      </Modal>

      {/* Reject Reason Modal (never window.prompt) */}
      <Modal
        open={Boolean(rejectTarget)}
        onClose={() => setRejectTarget(null)}
        title={`Reject Sender ID · ${rejectTarget?.senderId || ''}`}
        subtitle={`Notify ${rejectTarget?.schoolName || 'school'} why this Sender ID could not be approved`}
        maxWidth="max-w-md"
      >
        <form onSubmit={handleConfirmReject} className="space-y-4 text-xs">
          <div>
            <label className="block font-medium mb-1">Reason for rejection</label>
            <Textarea
              rows={3}
              placeholder="e.g. Sender ID resembles another trademarked brand or requires a signed Letter of Authorization."
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setRejectTarget(null)}>
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={Boolean(busyKey)}
              className="bg-red-700 hover:bg-red-800 text-white"
            >
              {busyKey ? 'Rejecting...' : 'Confirm Reject'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Authorization Letter Preview / Download Modal */}
      <Modal
        open={Boolean(docPreview)}
        onClose={() => setDocPreview(null)}
        title={`Letter of Authorization · ${docPreview?.schoolName || ''}`}
        subtitle={docPreview?.name}
        maxWidth="max-w-2xl"
      >
        {docPreview && (
          <div className="space-y-3 text-xs">
            {docPreview.mimeType.startsWith('image/') ? (
              <img
                src={docPreview.dataUrl}
                alt={docPreview.name}
                className="w-full max-h-[60vh] object-contain rounded-lg border border-slate-200 dark:border-slate-700"
              />
            ) : docPreview.mimeType === 'application/pdf' ? (
              <iframe
                src={docPreview.dataUrl}
                title={docPreview.name}
                className="w-full h-[55vh] rounded-lg border border-slate-200 dark:border-slate-700"
              />
            ) : (
              <div className="rounded-lg bg-slate-100 p-4 dark:bg-slate-800">
                Preview is not available for this document type. Use the download button below to
                inspect <strong>{docPreview.name}</strong>.
              </div>
            )}
            <div className="flex justify-end gap-2">
              <a
                href={docPreview.dataUrl}
                download={docPreview.name}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-emerald-900 px-3 font-semibold text-white hover:bg-emerald-800"
              >
                <Download className="h-3.5 w-3.5" /> Download Document
              </a>
              <Button variant="outline" onClick={() => setDocPreview(null)}>
                Close
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};
