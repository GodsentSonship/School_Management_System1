import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  CreditCard,
  ExternalLink,
  MessageSquarePlus,
  RefreshCw,
} from 'lucide-react';
import type { School, SmsTopUpPackage, SmsTopUpRecord } from '../../types/edugap';
import {
  DEFAULT_SMS_TOPUP_PACKAGES,
  getSmsTopUpHistory,
  getSmsTopUpPackages,
  initiateSmsTopUp,
  verifySmsTopUp,
} from '../../services/edugapService';
import { formatDate, formatMoney } from '../../lib/utils';
import { Button, Input, Modal, Select } from '../ui/Primitives';

interface SmsTopUpModalProps {
  open: boolean;
  onClose: () => void;
  school: School;
  triggerReason?: string;
  onSuccess?: (newCredits: number, newLimit: number) => void;
}

export const SmsTopUpModal: React.FC<SmsTopUpModalProps> = ({
  open,
  onClose,
  school,
  triggerReason,
  onSuccess,
}) => {
  const [packages, setPackages] = useState<SmsTopUpPackage[]>(DEFAULT_SMS_TOPUP_PACKAGES);
  const [creditRatePercent, setCreditRatePercent] = useState<number>(80);
  const [gateways, setGateways] = useState<{ paystack: boolean; hubtel: boolean; mtnMomo: boolean }>({
    paystack: false,
    hubtel: false,
    mtnMomo: false,
  });
  const [history, setHistory] = useState<SmsTopUpRecord[]>([]);
  const [selectedPkgId, setSelectedPkgId] = useState<string>('');
  const [method, setMethod] = useState<'Paystack' | 'MTN Mobile Money' | 'Hubtel'>('Paystack');
  const [phone, setPhone] = useState(school.phone || '');
  const [email, setEmail] = useState(school.email || '');
  const [loading, setLoading] = useState(false);
  const [initiating, setInitiating] = useState(false);
  const [verifyingRef, setVerifyingRef] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [statusMsg, setStatusMsg] = useState('');
  const [activeOrder, setActiveOrder] = useState<{
    reference: string;
    checkoutUrl?: string;
    method: string;
    credits: number;
    creditsToCredit: number;
    amountGhs: number;
    sandboxMode?: boolean;
  } | null>(null);

  const loadTopUpData = async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      const [pkgRes, hist] = await Promise.all([
        getSmsTopUpPackages(),
        getSmsTopUpHistory(school.id),
      ]);
      setPackages(pkgRes.packages);
      setCreditRatePercent(pkgRes.creditRatePercent || 80);
      setGateways(pkgRes.gateways);
      setHistory(hist);
      if (pkgRes.packages.length > 0 && !pkgRes.packages.some((p) => p.id === selectedPkgId)) {
        setSelectedPkgId(pkgRes.packages[0].id);
      }
      if (pkgRes.gateways.paystack) setMethod('Paystack');
      else if (pkgRes.gateways.mtnMomo) setMethod('MTN Mobile Money');
      else if (pkgRes.gateways.hubtel) setMethod('Hubtel');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load SMS packages.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (open) {
      setStatusMsg('');
      setErrorMsg('');
      setActiveOrder(null);
      loadTopUpData();
    }
  }, [open, school.id]);

  const selectedPkg = packages.find((p) => p.id === selectedPkgId) || packages[0];
  const anyGatewayConfigured = gateways.paystack || gateways.hubtel || gateways.mtnMomo;

  const handleInitiate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPkg || initiating) return;
    setErrorMsg('');
    setStatusMsg('');
    if ((method === 'MTN Mobile Money' || method === 'Hubtel') && !phone.trim()) {
      setErrorMsg('Enter the MoMo / contact phone number to authorize payment.');
      return;
    }
    setInitiating(true);
    try {
      const res = await initiateSmsTopUp({
        schoolId: school.id,
        packageId: selectedPkg.id,
        method,
        phone: phone.trim() || undefined,
        email: email.trim() || undefined,
      });
      setActiveOrder({
        reference: res.reference,
        checkoutUrl: res.checkoutUrl,
        method: res.method,
        credits: res.creditsPurchased || res.package.credits,
        creditsToCredit: res.creditsToCredit ?? Math.floor((res.package.credits * creditRatePercent) / 100),
        amountGhs: res.package.priceGhs,
        sandboxMode: res.sandboxMode,
      });
      setStatusMsg(
        res.checkoutUrl
          ? `Checkout link generated (${res.reference}). Complete payment via ${res.method}, then click "Verify Payment & Credit SMS".`
          : `${res.method} prompt dispatched (${res.reference}). Approve on handset, then click "Verify Payment & Credit SMS".`
      );
      const hist = await getSmsTopUpHistory(school.id);
      setHistory(hist);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to initiate SMS package checkout.');
    } finally {
      setInitiating(false);
    }
  };

  const handleVerify = async (reference: string) => {
    setErrorMsg('');
    setStatusMsg('');
    setVerifyingRef(reference);
    try {
      const res = await verifySmsTopUp({ schoolId: school.id, reference });
      if (res.verified) {
        setStatusMsg(
          `Payment verified! Credited ${(res.creditsAdded ?? 0).toLocaleString()} SMS units${
            res.creditsPurchased
              ? ` (${res.creditRatePercent ?? creditRatePercent}% of ${res.creditsPurchased.toLocaleString()} purchased units)`
              : ''
          }. Available balance: ${(res.smsCredits ?? school.smsCredits).toLocaleString()} credits.`
        );
        setActiveOrder(null);
        const hist = await getSmsTopUpHistory(school.id);
        setHistory(hist);
        if (onSuccess && typeof res.smsCredits === 'number') {
          onSuccess(res.smsCredits, res.smsLimit ?? Math.max(school.smsLimit ?? 100, res.smsCredits));
        }
      } else if (res.transactionStatus === 'failed') {
        setErrorMsg(res.gatewayMessage || 'Payment failed or was declined by the gateway.');
        const hist = await getSmsTopUpHistory(school.id);
        setHistory(hist);
      } else {
        setStatusMsg(res.gatewayMessage || 'Payment is still pending confirmation at the gateway.');
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to verify top-up payment.');
    } finally {
      setVerifyingRef('');
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Top Up School SMS Package"
      subtitle={`Pay the Platform Owner SMS bundle fee to raise your SMS quota for ${school.name}`}
      maxWidth="max-w-2xl"
    >
      <div className="space-y-4 text-xs">
        {triggerReason && (
          <div className="flex items-start gap-2.5 rounded-lg border border-amber-300 bg-amber-50 p-3 text-amber-950 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200">
            <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-amber-600" />
            <div>
              <div className="font-semibold">SMS Limit Triggered</div>
              <p>{triggerReason}</p>
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-100 px-4 py-2.5 dark:bg-slate-800">
          <span>
            Available Credits:{' '}
            <strong className="font-mono text-sm tabular-nums">{school.smsCredits}</strong>
          </span>
          <span>
            Assigned Limit:{' '}
            <strong className="font-mono text-sm tabular-nums">{school.smsLimit ?? 100}</strong>
          </span>
          <span>
            Sender ID: <strong className="font-mono">{school.smsSenderId || 'EDUGAP'}</strong>
          </span>
        </div>

        <div className="rounded-lg border border-blue-200 bg-blue-50/70 px-3 py-2 text-[11px] text-blue-950 dark:border-blue-900 dark:bg-blue-950/30 dark:text-blue-200">
          <strong>Credit Allocation Policy:</strong> Each verified SMS top-up credits{' '}
          <strong>{creditRatePercent}%</strong> of the purchased units to your school account (e.g., a 1,000-unit top-up credits{' '}
          <strong>{Math.floor((1000 * creditRatePercent) / 100).toLocaleString()} SMS credits</strong>;{' '}
          {100 - creditRatePercent}% is retained as platform allocation).
        </div>

        {errorMsg && (
          <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">
            {errorMsg}
          </div>
        )}

        {statusMsg && (
          <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300">
            {statusMsg}
          </div>
        )}

        {!loading && !anyGatewayConfigured && (
          <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-amber-900 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200">
            Platform Owner has not configured an SMS Top-Up billing gateway (Paystack, Hubtel, or MTN MoMo) yet. Contact EDUGAP Support or ask the Platform Owner to enable billing gateways or raise your quota.
          </div>
        )}

        {activeOrder && (
          <div className="rounded-xl border border-emerald-300 bg-emerald-50/70 p-4 space-y-2.5 dark:border-emerald-800 dark:bg-emerald-950/20">
            <div className="flex items-center justify-between font-semibold text-emerald-950 dark:text-emerald-200">
              <span>
                Order {activeOrder.reference} · {activeOrder.creditsToCredit.toLocaleString()} credited ({creditRatePercent}% of {activeOrder.credits.toLocaleString()}) · {formatMoney(activeOrder.amountGhs, 'GHS')}
              </span>
              <span className="font-mono text-[11px]">{activeOrder.method}</span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {activeOrder.checkoutUrl && (
                <a
                  href={activeOrder.checkoutUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-emerald-900 px-3 font-semibold text-white hover:bg-emerald-800"
                >
                  <ExternalLink className="h-3.5 w-3.5" /> Pay on {activeOrder.method}
                </a>
              )}
              <Button
                type="button"
                size="sm"
                variant="gold"
                disabled={verifyingRef === activeOrder.reference}
                onClick={() => handleVerify(activeOrder.reference)}
              >
                <RefreshCw className={`h-3.5 w-3.5 ${verifyingRef === activeOrder.reference ? 'animate-spin' : ''}`} />
                {verifyingRef === activeOrder.reference ? 'Verifying...' : 'Verify Payment & Credit SMS'}
              </Button>
            </div>
          </div>
        )}

        <form onSubmit={handleInitiate} className="space-y-4">
          <div>
            <label className="block font-semibold mb-2">1. Choose an SMS Package (Priced by Platform Owner)</label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {packages.map((pkg) => {
                const selected = selectedPkg?.id === pkg.id;
                const credited = Math.floor((pkg.credits * creditRatePercent) / 100);
                const effectiveUnitCost = credited > 0 ? pkg.priceGhs / credited : 0;
                return (
                  <button
                    key={pkg.id}
                    type="button"
                    onClick={() => setSelectedPkgId(pkg.id)}
                    className={`rounded-xl border p-3 text-left transition-colors cursor-pointer ${
                      selected
                        ? 'border-emerald-700 bg-emerald-50/70 dark:border-emerald-500 dark:bg-emerald-950/30'
                        : 'border-slate-200 hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-900'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-950 dark:text-white">{pkg.name}</span>
                      {selected && <CheckCircle2 className="h-4 w-4 text-emerald-700 dark:text-emerald-400 shrink-0" />}
                    </div>
                    <div className="mt-1 flex items-baseline justify-between gap-2">
                      <span className="font-mono font-bold text-emerald-800 dark:text-emerald-400">
                        {formatMoney(pkg.priceGhs, 'GHS')}
                      </span>
                      <span className="text-[11px] text-slate-600 dark:text-slate-300 font-mono">
                        +{credited.toLocaleString()} SMS ({creditRatePercent}%)
                      </span>
                    </div>
                    <div className="mt-0.5 text-[10px] text-slate-500 font-mono">
                      {pkg.credits.toLocaleString()} unit pack · ~GHS {effectiveUnitCost.toFixed(3)}/credited SMS
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block font-medium mb-1">2. Payment Gateway</label>
              <Select value={method} onChange={(e) => setMethod(e.target.value as typeof method)}>
                <option value="Paystack">Paystack {gateways.paystack ? '' : '(Unconfigured)'}</option>
                <option value="MTN Mobile Money">MTN Mobile Money {gateways.mtnMomo ? '' : '(Unconfigured)'}</option>
                <option value="Hubtel">Hubtel {gateways.hubtel ? '' : '(Unconfigured)'}</option>
              </Select>
            </div>
            <div>
              <label className="block font-medium mb-1">Payer Phone (Required for MoMo)</label>
              <Input
                placeholder="e.g. 0244123456"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
              />
            </div>
            <div>
              <label className="block font-medium mb-1">Receipt Email</label>
              <Input
                type="email"
                placeholder="accounts@school.edu.gh"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <Button type="button" variant="outline" onClick={onClose}>
              Close
            </Button>
            <Button type="submit" disabled={initiating || !selectedPkg || !anyGatewayConfigured}>
              <CreditCard className="h-3.5 w-3.5" />
              {initiating
                ? 'Initiating Payment...'
                : selectedPkg
                  ? `Pay ${formatMoney(selectedPkg.priceGhs, 'GHS')} (+${Math.floor((selectedPkg.credits * creditRatePercent) / 100).toLocaleString()} SMS credited)`
                  : 'Pay & Top Up'}
            </Button>
          </div>
        </form>

        {history.length > 0 && (
          <div className="border-t border-slate-200 pt-3 dark:border-slate-800 space-y-2">
            <div className="font-semibold flex items-center gap-1.5">
              <MessageSquarePlus className="h-3.5 w-3.5 text-emerald-700 dark:text-emerald-400" />
              Recent SMS Package Orders
            </div>
            <div className="divide-y divide-slate-200 dark:divide-slate-800 max-h-40 overflow-y-auto">
              {history.map((item) => (
                <div key={item.id} className="py-2 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-medium truncate">
                      {item.packageName} · +{(item.creditsCredited ?? Math.floor((item.creditsPurchased * creditRatePercent) / 100)).toLocaleString()} credited ({item.creditRatePercent ?? creditRatePercent}% of {item.creditsPurchased.toLocaleString()}) · {formatMoney(item.amountGhs, 'GHS')}
                    </div>
                    <div className="font-mono text-[11px] text-slate-500">
                      {item.reference} · {item.method} · {formatDate(item.createdAt)}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span
                      className={`capitalize font-semibold ${
                        item.status === 'verified'
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : item.status === 'failed'
                            ? 'text-red-600'
                            : 'text-amber-600'
                      }`}
                    >
                      {item.status}
                    </span>
                    {item.status === 'pending' && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={verifyingRef === item.reference}
                        onClick={() => handleVerify(item.reference)}
                      >
                        {verifyingRef === item.reference ? '...' : 'Verify'}
                      </Button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
};
