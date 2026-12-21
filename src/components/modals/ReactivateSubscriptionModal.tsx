import React, { useState } from 'react';
import { AlertTriangle, CheckCircle2, RefreshCw } from 'lucide-react';
import { requestSubscriptionReactivation } from '../../services/edugapService';
import type { BillingCycle } from '../../types/edugap';
import { Button, Input, Modal, Select, Textarea } from '../ui/Primitives';

export interface ExpiredSchoolInfo {
  schoolId: string;
  schoolName?: string;
  schoolCode?: string;
  expiredAt?: string;
  inviteCode?: string;
}

interface ReactivateSubscriptionModalProps {
  open: boolean;
  info: ExpiredSchoolInfo | null;
  defaultEmail?: string;
  onClose: () => void;
}

export const ReactivateSubscriptionModal: React.FC<ReactivateSubscriptionModalProps> = ({
  open,
  info,
  defaultEmail = '',
  onClose,
}) => {
  const [contactName, setContactName] = useState('');
  const [contactEmail, setContactEmail] = useState(defaultEmail);
  const [contactPhone, setContactPhone] = useState('');
  const [billingCycle, setBillingCycle] = useState<BillingCycle>('annual');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [submittedRef, setSubmittedRef] = useState('');

  React.useEffect(() => {
    if (open) {
      setContactEmail((prev) => prev || defaultEmail);
      setError('');
      setSubmittedRef('');
    }
  }, [open, defaultEmail, info?.schoolId]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!info?.schoolId) return;
    setError('');
    setBusy(true);
    try {
      const res = await requestSubscriptionReactivation({
        schoolId: info.schoolId,
        inviteCode: info.inviteCode,
        contactName: contactName.trim(),
        contactEmail: contactEmail.trim(),
        contactPhone: contactPhone.trim(),
        billingCycle,
        note: note.trim(),
      });
      setSubmittedRef(res.ticketId || 'SUBMITTED');
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to send reactivation request right now.'
      );
    } finally {
      setBusy(false);
    }
  };

  const formattedExpiry = info?.expiredAt
    ? (() => {
        const d = new Date(info.expiredAt);
        return Number.isFinite(d.getTime()) ? d.toLocaleDateString() : info.expiredAt;
      })()
    : '';

  return (
    <Modal
      open={open && Boolean(info)}
      onClose={onClose}
      title="Reactivate Subscription"
      subtitle={
        info?.schoolName
          ? `${info.schoolName}${info.schoolCode ? ` (${info.schoolCode})` : ''}`
          : 'Restore access to your school workspace'
      }
      maxWidth="max-w-md"
    >
      {submittedRef ? (
        <div className="space-y-4 text-xs">
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-emerald-950 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200 space-y-2">
            <div className="flex items-center gap-2 font-semibold text-sm">
              <CheckCircle2 className="h-4 w-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
              Reactivation Request Sent
            </div>
            <p className="leading-relaxed">
              Your request to reactivate <strong>{info?.schoolName || 'your school'}</strong> has
              been received by the EDUGAP Platform Owner. Once your plan is renewed, you will be
              able to log back in right away.
            </p>
            <div className="font-mono text-[11px] text-emerald-800 dark:text-emerald-300">
              Reference: {submittedRef}
            </div>
          </div>
          <div className="flex justify-end">
            <Button type="button" size="sm" onClick={onClose}>
              Done
            </Button>
          </div>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-3.5 text-xs">
          <div className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-red-900 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200 flex items-start gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-red-600 dark:text-red-400" />
            <div className="leading-relaxed">
              <strong>Your subscription is expired</strong>
              {formattedExpiry ? ` (expired ${formattedExpiry})` : ''}. Submit this request so
              the Platform Owner can renew and reactivate your school account.
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-medium mb-1">Full Name *</label>
              <Input
                required
                placeholder="e.g. Mr. Kwame Mensah"
                value={contactName}
                onChange={(e) => setContactName(e.target.value)}
              />
            </div>
            <div>
              <label className="block font-medium mb-1">Phone Number *</label>
              <Input
                required
                placeholder="e.g. 0244000000"
                value={contactPhone}
                onChange={(e) => setContactPhone(e.target.value)}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-medium mb-1">Email Address</label>
              <Input
                type="email"
                placeholder="admin@school.edu.gh"
                value={contactEmail}
                onChange={(e) => setContactEmail(e.target.value)}
              />
            </div>
            <div>
              <label className="block font-medium mb-1">Preferred Renewal Cycle</label>
              <Select
                value={billingCycle}
                onChange={(e) => setBillingCycle(e.target.value as BillingCycle)}
              >
                <option value="monthly">Monthly</option>
                <option value="quarterly">Quarterly</option>
                <option value="annual">Annual</option>
              </Select>
            </div>
          </div>

          <div>
            <label className="block font-medium mb-1">Payment Reference / Notes (optional)</label>
            <Textarea
              className="min-h-[72px]"
              placeholder="Include a MoMo/bank reference or any renewal details..."
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </div>

          {error && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">
              {error}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-1">
            <Button type="button" variant="outline" size="sm" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" size="sm" disabled={busy}>
              <RefreshCw className={`h-3.5 w-3.5 ${busy ? 'animate-spin' : ''}`} />
              {busy ? 'Sending Request...' : 'Send Reactivation Request'}
            </Button>
          </div>
        </form>
      )}
    </Modal>
  );
};
