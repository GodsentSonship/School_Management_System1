import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Coins,
  CreditCard,
  ExternalLink,
  FileDown,
  FileSpreadsheet,
  MessageSquare,
  Plus,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
} from 'lucide-react';
import type {
  AcademicYear,
  ChartAccount,
  ClassRoom,
  ExpenseRecord,
  FeeStructure,
  Invoice,
  JournalEntry,
  PaymentRecord,
  School,
  Student,
  Term,
} from '../../types/edugap';
import {
  confirmOrUpdateGatewayPayment,
  createStudentInvoiceWithLedger,
  createTenantRecord,
  recordVerifiedFeePayment,
  reverseFeePayment,
  sendSchoolSmsDispatch,
} from '../../services/edugapService';
import { authenticatedFetch } from '../../lib/supabase';
import {
  downloadFinancialStatementPdf,
  downloadInvoicePdf,
  downloadReceiptPdf,
} from '../../lib/pdfService';
import { exportToExcel, formatDate, formatMoney, getInitials } from '../../lib/utils';
import { Button, Card, Input, Select, Textarea } from '../ui/Primitives';
import { SmsTopUpModal } from '../modals/SmsTopUpModal';

interface FeesAccountingModuleProps {
  mode: 'fees' | 'accounting';
  school: School;
  students: Student[];
  classes: ClassRoom[];
  academicYears: AcademicYear[];
  terms: Term[];
  feeStructures: FeeStructure[];
  invoices: Invoice[];
  payments: PaymentRecord[];
  chartOfAccounts: ChartAccount[];
  journalEntries: JournalEntry[];
  expenses: ExpenseRecord[];
  actorUid: string;
  actorEmail: string;
}

export const FeesAccountingModule: React.FC<FeesAccountingModuleProps> = ({
  mode,
  school,
  students,
  classes,
  academicYears,
  terms,
  feeStructures,
  invoices,
  payments,
  chartOfAccounts,
  journalEntries,
  expenses,
  actorUid,
  actorEmail,
}) => {
  const [tab, setTab] = useState<'invoices' | 'payments' | 'structures' | 'ledger' | 'expenses' | 'statements'>(
    mode === 'fees' ? 'invoices' : 'ledger'
  );
  const [notice, setNotice] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  // Fee Structure form
  const [showAddFeePage, setShowAddFeePage] = useState(false);
  const [showAddExpensePage, setShowAddExpensePage] = useState(false);
  const [feeForm, setFeeForm] = useState({ name: '', category: 'Tuition' as FeeStructure['category'], amount: 500 });

  // Student Invoice Full-Page Form
  const [showInvoicePage, setShowInvoicePage] = useState(false);
  const [invTargetStudentId, setInvTargetStudentId] = useState(students[0]?.id || '');
  const [selectedFeeIds, setSelectedFeeIds] = useState<string[]>([]);
  const [invDiscount, setInvDiscount] = useState(0);
  const [invScholarship, setInvScholarship] = useState(0);

  // Payment Recording & Gateway Verification State
  const [payInvoice, setPayInvoice] = useState<Invoice | null>(null);
  const [payAmount, setPayAmount] = useState(0);
  const [payMethod, setPayMethod] = useState<PaymentRecord['method']>('MTN Mobile Money');
  const [payReference, setPayReference] = useState('');
  const [sendSmsReceipt, setSendSmsReceipt] = useState(true);
  const [submittingPayment, setSubmittingPayment] = useState(false);
  const [verifyingPaymentId, setVerifyingPaymentId] = useState<string | null>(null);
  const [sendingReminderId, setSendingReminderId] = useState<string | null>(null);
  const [activeCheckout, setActiveCheckout] = useState<{
    url: string;
    reference: string;
    method: string;
    providerReference?: string;
    sandboxMode?: boolean;
  } | null>(null);

  // Reversal Modal
  const [reverseTarget, setReverseTarget] = useState<PaymentRecord | null>(null);
  const [reverseReason, setReverseReason] = useState('');

  // Expense Form
  const [expForm, setExpForm] = useState({ category: 'Utilities', supplierName: '', description: '', amount: 0 });
  const [topUpOpen, setTopUpOpen] = useState(false);
  const [topUpReason, setTopUpReason] = useState('');

  const studentMap = useMemo(() => {
    const m = new Map<string, Student>();
    students.forEach((s) => m.set(s.id, s));
    return m;
  }, [students]);

  const totalBilled = invoices.reduce((s, i) => s + Number(i.totalAmount || 0), 0);
  const totalCollected = invoices.reduce((s, i) => s + Number(i.paidAmount || 0), 0);
  const totalOutstanding = invoices.reduce((s, i) => s + Math.max(0, Number(i.balance || 0)), 0);
  const totalExpenses = expenses.reduce((s, e) => s + Number(e.amount || 0), 0);

  // Compute Trial Balance from Double-Entry Journal Lines
  const trialBalance = useMemo(() => {
    const map = new Map<string, { code: string; name: string; type: string; debit: number; credit: number }>();
    chartOfAccounts.forEach((a) => {
      map.set(a.code, { code: a.code, name: a.name, type: a.type, debit: 0, credit: 0 });
    });
    journalEntries.forEach((entry) => {
      entry.lines.forEach((line) => {
        const cur = map.get(line.accountCode) || {
          code: line.accountCode,
          name: line.accountName,
          type: 'Asset',
          debit: 0,
          credit: 0,
        };
        cur.debit += Number(line.debit || 0);
        cur.credit += Number(line.credit || 0);
        map.set(line.accountCode, cur);
      });
    });
    return Array.from(map.values()).sort((a, b) => a.code.localeCompare(b.code));
  }, [chartOfAccounts, journalEntries]);

  const handleAddFeeStructure = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!feeForm.name.trim() || feeForm.amount <= 0) return;
    await createTenantRecord(school.id, 'feeStructures', {
      name: feeForm.name.trim(),
      category: feeForm.category,
      amount: Number(feeForm.amount),
      boardingStatus: 'All',
      academicYearId: academicYears[0]?.id || '',
      termId: terms[0]?.id || '',
    });
    setFeeForm({ ...feeForm, name: '' });
    setShowAddFeePage(false);
    setNotice('Fee item added to structure.');
  };

  const handleIssueInvoice = async (e: React.FormEvent) => {
    e.preventDefault();
    const stu = studentMap.get(invTargetStudentId);
    if (!stu) return;
    const chosenFees = feeStructures.filter((f) => selectedFeeIds.includes(f.id));
    if (chosenFees.length === 0) {
      setErrorMsg('Select at least one fee item.');
      return;
    }
    await createStudentInvoiceWithLedger({
      schoolId: school.id,
      student: stu,
      academicYearId: academicYears[0]?.id || '',
      termId: terms[0]?.id || '',
      items: chosenFees.map((f) => ({ label: f.name, amount: f.amount })),
      discount: Number(invDiscount) || 0,
      scholarship: Number(invScholarship) || 0,
      dueDate: new Date(Date.now() + 21 * 86400000).toISOString().slice(0, 10),
      actorUid,
      actorEmail,
    });
    setShowInvoicePage(false);
    setSelectedFeeIds([]);
    setInvDiscount(0);
    setInvScholarship(0);
    setNotice(`Issued fee invoice for ${stu.firstName} ${stu.lastName}.`);
  };

  const handleRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payInvoice || payAmount <= 0 || submittingPayment) return;
    setErrorMsg('');
    setNotice('');
    setSubmittingPayment(true);
    try {
      const ref = payReference.trim() || `PAY-${Date.now().toString().slice(-7)}`;
      const isRemoteGateway =
        payMethod === 'Paystack' ||
        payMethod === 'Hubtel' ||
        payMethod === 'MTN Mobile Money' ||
        payMethod === 'Telecel Cash' ||
        payMethod === 'AT Money';

      let verifiedStatus: 'verified' | 'pending' = 'verified';
      let providerReference: string | undefined;
      let checkoutUrl: string | undefined;
      let gatewayReason: string | undefined;

      const stu = studentMap.get(payInvoice.studentId);

      if (isRemoteGateway) {
        const res = await authenticatedFetch('/api/payments/initiate', {
          method: 'POST',
          body: JSON.stringify({
            schoolId: school.id,
            studentId: payInvoice.studentId,
            context: 'school_fees',
            method: payMethod,
            amount: payAmount,
            currency: school.currency,
            email: stu?.guardianEmail || school.email,
            phone: stu?.guardianPhone,
            reference: ref,
            schoolCode: school.schoolCode,
            description: `${school.name} Fee Payment (${payInvoice.invoiceNumber})`,
            hubtelPosId: school.hubtelPosId,
          }),
        });
        const data = (await res.json()) as {
          error?: string;
          configured?: boolean;
          providerReference?: string;
          checkoutUrl?: string;
          authorizationUrl?: string;
          sandboxMode?: boolean;
        };

        if (res.status === 412) {
          verifiedStatus = 'pending';
          gatewayReason = data.error || 'Server gateway credentials not configured';
          setNotice(`${data.error} Recorded as Pending Verification—configure server secrets or confirm once settled.`);
        } else if (!res.ok) {
          setErrorMsg(data.error || `Failed to initiate ${payMethod} payment.`);
          return;
        } else {
          verifiedStatus = 'pending';
          providerReference = data.providerReference || ref;
          checkoutUrl = data.checkoutUrl || data.authorizationUrl || undefined;
          if (checkoutUrl) {
            setActiveCheckout({
              url: checkoutUrl,
              reference: ref,
              method: payMethod,
              providerReference,
              sandboxMode: data.sandboxMode,
            });
          }
          setNotice(
            checkoutUrl
              ? `${payMethod} checkout initiated (${ref}). Open the checkout link below to pay, then click Verify Status in Payment Ledger.`
              : `${payMethod} prompt initiated (${ref}${providerReference ? ` · Ref: ${providerReference}` : ''}). Click Verify Status once approved.`
          );
        }
      }

      await recordVerifiedFeePayment({
        schoolId: school.id,
        invoice: payInvoice,
        amount: Number(payAmount),
        method: payMethod,
        reference: ref,
        providerReference,
        checkoutUrl,
        gatewayReason,
        idempotencyKey: `idem_${payInvoice.id}_${ref}`,
        receivedBy: actorEmail,
        actorUid,
        actorEmail,
        verifiedStatus,
      });

      if (verifiedStatus === 'verified') {
        let smsInfo = '';
        if (sendSmsReceipt && stu?.guardianPhone) {
          const updatedBalance = Math.max(0, Number(payInvoice.balance || 0) - Number(payAmount));
          const smsRes = await sendSchoolSmsDispatch({
            school,
            recipients: [stu.guardianPhone],
            message: `Dear ${stu.guardianName}, payment of ${formatMoney(Number(payAmount), school.currency)} for ${stu.firstName} ${stu.lastName} (Ref: ${ref}) has been received. Balance: ${formatMoney(updatedBalance, school.currency)}. - ${school.name}`,
            category: 'payment_receipt',
            logPreviewMessage: `Payment receipt ${ref} (${formatMoney(Number(payAmount), school.currency)}) for ${stu.firstName} ${stu.lastName}`,
            logRecipientCount: 1,
            logRecipientsPreview: stu.guardianPhone,
          });
          smsInfo =
            smsRes.status === 'delivered'
              ? ' Guardian SMS receipt sent.'
              : smsRes.limitReached
                ? ' SMS quota reached (top up package to send SMS receipt).'
                : '';
          if (smsRes.limitReached) {
            setTopUpReason(smsRes.error || 'SMS limit reached while sending guardian payment receipt.');
            setTopUpOpen(true);
          }
        }
        setNotice(`Payment ${ref} verified and posted to student ledger & general ledger.${smsInfo}`);
      }
      setPayInvoice(null);
      setPayReference('');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to record payment.');
    } finally {
      setSubmittingPayment(false);
    }
  };

  const handleVerifyGatewayPayment = async (pay: PaymentRecord) => {
    setErrorMsg('');
    setNotice('');
    setVerifyingPaymentId(pay.id);
    try {
      const res = await authenticatedFetch('/api/payments/verify', {
        method: 'POST',
        body: JSON.stringify({
          schoolId: school.id,
          studentId: pay.studentId,
          context: 'school_fees',
          method: pay.method,
          reference: pay.reference,
          providerReference: pay.providerReference,
          hubtelPosId: school.hubtelPosId,
        }),
      });
      const data = (await res.json()) as {
        verified?: boolean;
        transactionStatus?: 'verified' | 'pending' | 'failed';
        gatewayMessage?: string;
        error?: string;
      };

      if (!res.ok) {
        setErrorMsg(data.error || data.gatewayMessage || 'Gateway verification request failed.');
        return;
      }

      if (data.verified || data.transactionStatus === 'verified') {
        const settled = await confirmOrUpdateGatewayPayment({
          schoolId: school.id,
          payment: pay,
          nextStatus: 'verified',
          gatewayReason: data.gatewayMessage || 'Gateway verified',
          actorUid,
          actorEmail,
        });
        const stu = studentMap.get(pay.studentId);
        if (settled && stu?.guardianPhone) {
          const smsRes = await sendSchoolSmsDispatch({
            school,
            recipients: [stu.guardianPhone],
            message: `Dear ${stu.guardianName}, your ${pay.method} payment of ${formatMoney(pay.amount, school.currency)} for ${stu.firstName} ${stu.lastName} (Ref: ${pay.reference}) is confirmed. Thank you - ${school.name}.`,
            category: 'payment_receipt',
            logPreviewMessage: `Verified ${pay.method} payment ${pay.reference}`,
            logRecipientCount: 1,
            logRecipientsPreview: stu.guardianPhone,
          });
          if (smsRes.limitReached) {
            setTopUpReason(smsRes.error || 'SMS limit reached while sending confirmation receipt.');
            setTopUpOpen(true);
          }
        }
        setNotice(`Payment ${pay.reference} confirmed by ${pay.method}! Student invoice balance and ledger updated.`);
      } else if (data.transactionStatus === 'failed') {
        await confirmOrUpdateGatewayPayment({
          schoolId: school.id,
          payment: pay,
          nextStatus: 'failed',
          gatewayReason: data.gatewayMessage || 'Transaction failed or declined at gateway',
          actorUid,
          actorEmail,
        });
        setErrorMsg(`Payment ${pay.reference} reported as failed by ${pay.method}: ${data.gatewayMessage || 'Declined'}.`);
      } else {
        setNotice(`Payment ${pay.reference} is still pending at ${pay.method} (${data.gatewayMessage || 'awaiting completion'}).`);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to verify payment status.');
    } finally {
      setVerifyingPaymentId(null);
    }
  };

  const handleSendFeeReminderSms = async (inv: Invoice) => {
    const stu = studentMap.get(inv.studentId);
    if (!stu?.guardianPhone) {
      setErrorMsg(`No guardian phone number on file for ${stu ? `${stu.firstName} ${stu.lastName}` : inv.studentId}.`);
      return;
    }
    setErrorMsg('');
    setNotice('');
    setSendingReminderId(inv.id);
    try {
      const msg = `Dear ${stu.guardianName}, kindly settle ${stu.firstName} ${stu.lastName} (${stu.studentIdCode}) outstanding fee balance of ${formatMoney(inv.balance, school.currency)} on Invoice ${inv.invoiceNumber}. Thank you - ${school.name}.`;
      const res = await sendSchoolSmsDispatch({
        school,
        recipients: [stu.guardianPhone],
        message: msg,
        category: 'fee_reminder',
        logPreviewMessage: msg,
        logRecipientCount: 1,
        logRecipientsPreview: stu.guardianPhone,
      });
      if (res.status === 'delivered') {
        setNotice(`Fee reminder SMS delivered to ${stu.guardianName} (${stu.guardianPhone}).`);
      } else if (res.limitReached) {
        const msg = res.error || 'SMS quota limit reached. Purchase an SMS package to send reminders.';
        setErrorMsg(msg);
        setTopUpReason(msg);
        setTopUpOpen(true);
      } else {
        setNotice(res.error || 'Fee reminder queued/logged (configure platform Arkesel SMS API key in Super Admin).');
      }
    } finally {
      setSendingReminderId(null);
    }
  };

  const handleReversePayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reverseTarget || !reverseReason.trim()) return;
    await reverseFeePayment({
      schoolId: school.id,
      payment: reverseTarget,
      reason: reverseReason.trim(),
      actorUid,
      actorEmail,
    });
    setReverseTarget(null);
    setReverseReason('');
    setNotice('Payment reversed with balancing journal entry and audit log.');
  };

  const handleRecordExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!expForm.description.trim() || expForm.amount <= 0) return;
    const voucherNumber = `EXP-${Date.now().toString().slice(-6)}`;
    await createTenantRecord(school.id, 'expenses', {
      voucherNumber,
      date: new Date().toISOString().slice(0, 10),
      category: expForm.category,
      supplierName: expForm.supplierName.trim() || 'General Vendor',
      description: expForm.description.trim(),
      amount: Number(expForm.amount),
      paymentAccount: '1020 School Bank Account',
      status: 'paid',
      approvedBy: actorEmail,
    });
    // Balanced Double-Entry Journal: Debit Expense 5020, Credit Bank 1020
    await createTenantRecord(school.id, 'journalEntries', {
      entryNumber: `JRN-${Date.now().toString().slice(-6)}`,
      date: new Date().toISOString().slice(0, 10),
      description: `${voucherNumber}: ${expForm.description.trim()}`,
      reference: voucherNumber,
      lines: [
        { accountCode: '5020', accountName: 'Utilities, Supplies & Operations', debit: Number(expForm.amount), credit: 0 },
        { accountCode: '1020', accountName: 'School Bank Account', debit: 0, credit: Number(expForm.amount) },
      ],
      createdBy: actorEmail,
    });
    setExpForm({ category: 'Utilities', supplierName: '', description: '', amount: 0 });
    setShowAddExpensePage(false);
    setNotice(`Recorded expense ${voucherNumber} and posted double-entry journal.`);
  };

  // Full-Page Financial Forms
  if (showInvoicePage) {
    const selectedStu = studentMap.get(invTargetStudentId);
    const chosenFees = feeStructures.filter((f) => selectedFeeIds.includes(f.id));
    const subtotal = chosenFees.reduce((sum, f) => sum + Number(f.amount || 0), 0);
    const netInvoiceTotal = Math.max(0, subtotal - (Number(invDiscount) || 0) - (Number(invScholarship) || 0));

    return (
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-200 pb-4 dark:border-slate-800">
          <div className="space-y-1">
            <button
              type="button"
              onClick={() => setShowInvoicePage(false)}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-800 hover:text-emerald-950 dark:text-emerald-400 dark:hover:text-emerald-300 cursor-pointer"
            >
              <ArrowLeft className="h-3.5 w-3.5" /> Back to Student Invoices
            </button>
            <h2 className="font-display text-2xl font-bold text-slate-950 dark:text-white">
              Issue Student Fee Invoice
            </h2>
            <p className="text-xs text-slate-500">
              Select billable fee items, apply approved discounts or scholarships, and post directly to the student receivable ledger.
            </p>
          </div>
          <div className="text-left sm:text-right">
            <div className="text-[11px] text-slate-500">Net Payable Total</div>
            <div className="font-mono text-lg font-bold text-emerald-800 dark:text-emerald-400 tabular-nums">
              {formatMoney(netInvoiceTotal, school.currency)}
            </div>
          </div>
        </div>

        {errorMsg && (
          <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-xs font-medium text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">
            {errorMsg}
          </div>
        )}

        <form onSubmit={handleIssueInvoice} className="space-y-6 max-w-5xl text-xs">
          <Card className="p-6 space-y-4">
            <div className="border-b border-slate-200 pb-3 dark:border-slate-800">
              <h3 className="text-base font-bold text-slate-950 dark:text-white">01. Student Account Selection</h3>
              <p className="text-xs text-slate-500">Choose the student whose ledger account will be debited.</p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block font-medium mb-1.5">Student *</label>
                <Select value={invTargetStudentId} onChange={(e) => setInvTargetStudentId(e.target.value)}>
                  {students.map((s) => (
                    <option key={s.id} value={s.id}>{s.firstName} {s.lastName} ({s.studentIdCode})</option>
                  ))}
                </Select>
              </div>
              {selectedStu && (
                <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-3.5 dark:border-slate-800 dark:bg-slate-950/60 space-y-1">
                  <div className="font-semibold text-slate-900 dark:text-white">
                    {selectedStu.firstName} {selectedStu.lastName} · <span className="font-mono">{selectedStu.studentIdCode}</span>
                  </div>
                  <div className="text-slate-500">
                    Class: {classes.find((c) => c.id === selectedStu.classId)?.name || 'Assigned Class'} ({selectedStu.classArm}) · {selectedStu.boardingStatus}
                  </div>
                  <div className="text-slate-500">
                    Guardian: {selectedStu.guardianName} ({selectedStu.guardianPhone})
                  </div>
                </div>
              )}
            </div>
          </Card>

          <Card className="p-6 space-y-4">
            <div className="border-b border-slate-200 pb-3 dark:border-slate-800">
              <h3 className="text-base font-bold text-slate-950 dark:text-white">02. Select Billable Fee Items</h3>
              <p className="text-xs text-slate-500">Check all tuition and auxiliary fees to include on this invoice.</p>
            </div>
            {feeStructures.length === 0 ? (
              <p className="text-slate-500">No fee items configured yet. Add items under Fee Structures first.</p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {feeStructures.map((f) => {
                  const checked = selectedFeeIds.includes(f.id);
                  return (
                    <label
                      key={f.id}
                      className={`flex items-center justify-between rounded-xl border p-3.5 cursor-pointer transition-colors ${
                        checked
                          ? 'border-emerald-600 bg-emerald-50/70 dark:border-emerald-600 dark:bg-emerald-950/30'
                          : 'border-slate-200 hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-900/60'
                      }`}
                    >
                      <span className="flex items-center gap-2.5">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) =>
                            setSelectedFeeIds(
                              e.target.checked
                                ? [...selectedFeeIds, f.id]
                                : selectedFeeIds.filter((id) => id !== f.id)
                            )
                          }
                        />
                        <span>
                          <span className="block font-semibold text-slate-900 dark:text-white">{f.name}</span>
                          <span className="text-[11px] text-slate-500">{f.category}</span>
                        </span>
                      </span>
                      <span className="font-mono font-bold tabular-nums text-slate-900 dark:text-white">
                        {formatMoney(f.amount, school.currency)}
                      </span>
                    </label>
                  );
                })}
              </div>
            )}
          </Card>

          <Card className="p-6 space-y-4">
            <div className="border-b border-slate-200 pb-3 dark:border-slate-800">
              <h3 className="text-base font-bold text-slate-950 dark:text-white">03. Discounts, Scholarships &amp; Summary</h3>
              <p className="text-xs text-slate-500">Apply any approved fee concessions before posting to the general ledger.</p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block font-medium mb-1.5">Discount ({school.currency})</label>
                <Input type="number" min={0} step="0.01" value={invDiscount} onChange={(e) => setInvDiscount(Number(e.target.value))} />
              </div>
              <div>
                <label className="block font-medium mb-1.5">Scholarship / Bursary Credit ({school.currency})</label>
                <Input type="number" min={0} step="0.01" value={invScholarship} onChange={(e) => setInvScholarship(Number(e.target.value))} />
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-950/60 grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <div className="text-slate-500">Gross Fee Subtotal ({chosenFees.length} items)</div>
                <div className="mt-1 font-mono text-base font-semibold tabular-nums">{formatMoney(subtotal, school.currency)}</div>
              </div>
              <div>
                <div className="text-slate-500">Total Waivers / Credits</div>
                <div className="mt-1 font-mono text-base font-semibold tabular-nums text-amber-700 dark:text-amber-400">
                  - {formatMoney((Number(invDiscount) || 0) + (Number(invScholarship) || 0), school.currency)}
                </div>
              </div>
              <div>
                <div className="text-slate-500">Net Invoice Total (Due in 21 days)</div>
                <div className="mt-1 font-mono text-lg font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
                  {formatMoney(netInvoiceTotal, school.currency)}
                </div>
              </div>
            </div>
          </Card>

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
            <p className="text-xs text-slate-500">Posting creates an official student invoice and balanced general ledger receivable entry.</p>
            <div className="flex items-center gap-2">
              <Button type="button" variant="outline" onClick={() => setShowInvoicePage(false)}>
                Cancel &amp; Return
              </Button>
              <Button type="submit">
                <Plus className="h-4 w-4" /> Issue Invoice &amp; Post Ledger
              </Button>
            </div>
          </div>
        </form>
      </div>
    );
  }

  if (payInvoice) {
    const payStu = studentMap.get(payInvoice.studentId);
    return (
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-200 pb-4 dark:border-slate-800">
          <div className="space-y-1">
            <button
              type="button"
              onClick={() => setPayInvoice(null)}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-800 hover:text-emerald-950 dark:text-emerald-400 dark:hover:text-emerald-300 cursor-pointer"
            >
              <ArrowLeft className="h-3.5 w-3.5" /> Back to Student Invoices
            </button>
            <h2 className="font-display text-2xl font-bold text-slate-950 dark:text-white">
              Record Fee Payment · {payInvoice.invoiceNumber}
            </h2>
            <p className="text-xs text-slate-500">
              Supports Cash, Bank Transfer, MTN Mobile Money, Telecel Cash, AT Money, Paystack &amp; Hubtel with automatic receipting.
            </p>
          </div>
          <div className="text-left sm:text-right">
            <div className="text-[11px] text-slate-500">Invoice Outstanding Balance</div>
            <div className="font-mono text-lg font-bold text-amber-600 tabular-nums">
              {formatMoney(payInvoice.balance, school.currency)}
            </div>
          </div>
        </div>

        {errorMsg && (
          <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-xs font-medium text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">
            {errorMsg}
          </div>
        )}

        <form onSubmit={handleRecordPayment} className="space-y-6 max-w-4xl text-xs">
          <Card className="p-6 space-y-4">
            <div className="border-b border-slate-200 pb-3 dark:border-slate-800">
              <h3 className="text-base font-bold text-slate-950 dark:text-white">01. Student &amp; Invoice Summary</h3>
              <p className="text-xs text-slate-500">Verify the target invoice balance before collecting funds.</p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-4 rounded-xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-950/60">
              <div>
                <div className="text-slate-500">Student</div>
                <div className="mt-1 font-semibold text-slate-900 dark:text-white">
                  {payStu ? `${payStu.firstName} ${payStu.lastName}` : payInvoice.studentId}
                </div>
                <div className="font-mono text-[11px] text-slate-500">{payStu?.studentIdCode}</div>
              </div>
              <div>
                <div className="text-slate-500">Total Billed</div>
                <div className="mt-1 font-mono font-semibold tabular-nums">{formatMoney(payInvoice.totalAmount, school.currency)}</div>
              </div>
              <div>
                <div className="text-slate-500">Paid to Date</div>
                <div className="mt-1 font-mono font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">
                  {formatMoney(payInvoice.paidAmount, school.currency)}
                </div>
              </div>
              <div>
                <div className="text-slate-500">Current Balance Due</div>
                <div className="mt-1 font-mono font-bold tabular-nums text-amber-600">
                  {formatMoney(payInvoice.balance, school.currency)}
                </div>
              </div>
            </div>
          </Card>

          <Card className="p-6 space-y-4">
            <div className="border-b border-slate-200 pb-3 dark:border-slate-800">
              <h3 className="text-base font-bold text-slate-950 dark:text-white">02. Payment Method &amp; Transaction Reference</h3>
              <p className="text-xs text-slate-500">Choose cash, bank deposit, or remote mobile money / gateway collection.</p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block font-medium mb-1.5">Payment Method *</label>
                <Select value={payMethod} onChange={(e) => setPayMethod(e.target.value as PaymentRecord['method'])}>
                  {['Cash', 'Bank Transfer', 'MTN Mobile Money', 'Telecel Cash', 'AT Money', 'Paystack', 'Hubtel'].map((m) => (
                    <option key={m} value={m}>{m}</option>
                  ))}
                </Select>
              </div>
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="font-medium">Payment Amount ({school.currency}) *</label>
                  <button
                    type="button"
                    onClick={() => setPayAmount(Math.max(0, payInvoice.balance))}
                    className="text-[11px] font-semibold text-emerald-700 hover:underline dark:text-emerald-400 cursor-pointer"
                  >
                    Fill Full Balance
                  </button>
                </div>
                <Input type="number" step="0.01" min={0.01} required value={payAmount} onChange={(e) => setPayAmount(Number(e.target.value))} />
              </div>
              <div>
                <label className="block font-medium mb-1.5">Unique Receipt / Transaction Ref *</label>
                <Input required value={payReference} onChange={(e) => setPayReference(e.target.value)} />
              </div>
            </div>
          </Card>

          <Card className="p-6 space-y-3">
            <div className="border-b border-slate-200 pb-3 dark:border-slate-800">
              <h3 className="text-base font-bold text-slate-950 dark:text-white">03. Guardian Notification &amp; Receipt Dispatch</h3>
              <p className="text-xs text-slate-500">Send instant SMS confirmation to parent/guardian once payment is verified.</p>
            </div>
            <label className="flex items-center gap-2.5 rounded-xl border border-slate-200 p-3.5 dark:border-slate-800 cursor-pointer">
              <input
                type="checkbox"
                checked={sendSmsReceipt}
                onChange={(e) => setSendSmsReceipt(e.target.checked)}
              />
              <span>
                Send guardian SMS payment confirmation via Arkesel once verified
                {payStu?.guardianPhone ? ` (${payStu.guardianPhone})` : ''}
              </span>
            </label>
          </Card>

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
            <p className="text-xs text-slate-500">
              Projected remaining balance after payment:{' '}
              <strong className="font-mono tabular-nums text-slate-900 dark:text-white">
                {formatMoney(Math.max(0, Number(payInvoice.balance || 0) - Number(payAmount || 0)), school.currency)}
              </strong>
            </p>
            <div className="flex items-center gap-2">
              <Button type="button" variant="outline" onClick={() => setPayInvoice(null)}>
                Cancel &amp; Return
              </Button>
              <Button type="submit" disabled={submittingPayment}>
                <CheckCircle2 className="h-4 w-4" />
                {submittingPayment ? 'Initiating Payment...' : 'Submit & Post Payment'}
              </Button>
            </div>
          </div>
        </form>
      </div>
    );
  }

  if (reverseTarget) {
    const revStu = studentMap.get(reverseTarget.studentId);
    return (
      <div className="space-y-6">
        <div className="space-y-1 border-b border-slate-200 pb-4 dark:border-slate-800">
          <button
            type="button"
            onClick={() => setReverseTarget(null)}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-800 hover:text-emerald-950 dark:text-emerald-400 dark:hover:text-emerald-300 cursor-pointer"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Back to Payment Ledger
          </button>
          <h2 className="font-display text-2xl font-bold text-slate-950 dark:text-white">
            Audited Payment Reversal · {reverseTarget.reference}
          </h2>
          <p className="text-xs text-slate-500">
            Creates a balanced reversing journal entry, restores the student invoice balance, and logs a permanent audit trail.
          </p>
        </div>

        <form onSubmit={handleReversePayment} className="space-y-6 max-w-3xl text-xs">
          <Card className="p-6 space-y-4">
            <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 p-4 text-amber-950 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
              <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5" />
              <span>
                Silent deletion is disabled in EDUGAP. Confirming this reversal will restore{' '}
                <strong className="font-mono tabular-nums">{formatMoney(reverseTarget.amount, school.currency)}</strong>{' '}
                back onto {revStu ? `${revStu.firstName} ${revStu.lastName}` : reverseTarget.studentId}&apos;s invoice balance.
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 rounded-xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-950/60">
              <div>
                <div className="text-slate-500">Transaction Reference</div>
                <div className="mt-1 font-mono font-bold">{reverseTarget.reference}</div>
              </div>
              <div>
                <div className="text-slate-500">Payment Method</div>
                <div className="mt-1 font-semibold">{reverseTarget.method}</div>
              </div>
              <div>
                <div className="text-slate-500">Amount to Reverse</div>
                <div className="mt-1 font-mono font-bold tabular-nums text-red-600">
                  {formatMoney(reverseTarget.amount, school.currency)}
                </div>
              </div>
            </div>

            <div>
              <label className="block font-medium mb-1.5">Mandatory Audit Reversal Reason *</label>
              <Textarea
                required
                className="min-h-[96px]"
                placeholder="Document exact reason (e.g. Duplicate bank transfer entry, bounced cheque, wrong student allocation)..."
                value={reverseReason}
                onChange={(e) => setReverseReason(e.target.value)}
              />
            </div>
          </Card>

          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setReverseTarget(null)}>Cancel &amp; Return</Button>
            <Button type="submit" variant="danger">Confirm Audited Reversal</Button>
          </div>
        </form>
      </div>
    );
  }

  if (showAddFeePage) {
    return (
      <div className="space-y-6">
        <div className="space-y-1 border-b border-slate-200 pb-4 dark:border-slate-800">
          <button
            type="button"
            onClick={() => setShowAddFeePage(false)}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-800 hover:text-emerald-950 dark:text-emerald-400 dark:hover:text-emerald-300 cursor-pointer"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Back to Fee Structures
          </button>
          <h2 className="font-display text-2xl font-bold text-slate-950 dark:text-white">
            Add Configurable Fee Structure Item
          </h2>
          <p className="text-xs text-slate-500">
            Create reusable fee schedule items in {school.currency} for instant billing on student invoices.
          </p>
        </div>

        <form onSubmit={handleAddFeeStructure} className="space-y-6 max-w-3xl text-xs">
          <Card className="p-6 space-y-4">
            <div className="border-b border-slate-200 pb-3 dark:border-slate-800">
              <h3 className="text-base font-bold text-slate-950 dark:text-white">01. Fee Line Item Details</h3>
              <p className="text-xs text-slate-500">Specify the official fee title, accounting category, and standard charge.</p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="sm:col-span-2">
                <label className="block font-medium mb-1.5">Official Fee Item Name *</label>
                <Input required placeholder="e.g. Term 1 Tuition Fee, ICT Lab Levy, PTA Dues" value={feeForm.name} onChange={(e) => setFeeForm({ ...feeForm, name: e.target.value })} />
              </div>
              <div>
                <label className="block font-medium mb-1.5">Fee Category *</label>
                <Select value={feeForm.category} onChange={(e) => setFeeForm({ ...feeForm, category: e.target.value as FeeStructure['category'] })}>
                  {['Tuition', 'Admission', 'Registration', 'Examination', 'ICT', 'PTA', 'Development', 'Library', 'Sports', 'Feeding', 'Transport', 'Boarding', 'Uniform', 'Other'].map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </Select>
              </div>
              <div>
                <label className="block font-medium mb-1.5">Standard Amount ({school.currency}) *</label>
                <Input type="number" min={1} step="0.01" required value={feeForm.amount} onChange={(e) => setFeeForm({ ...feeForm, amount: Number(e.target.value) })} />
              </div>
            </div>
          </Card>

          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setShowAddFeePage(false)}>Cancel &amp; Return</Button>
            <Button type="submit">
              <Plus className="h-4 w-4" /> Save Fee Structure Item
            </Button>
          </div>
        </form>
      </div>
    );
  }

  if (showAddExpensePage) {
    return (
      <div className="space-y-6">
        <div className="space-y-1 border-b border-slate-200 pb-4 dark:border-slate-800">
          <button
            type="button"
            onClick={() => setShowAddExpensePage(false)}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-800 hover:text-emerald-950 dark:text-emerald-400 dark:hover:text-emerald-300 cursor-pointer"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Back to Expenditure Vouchers
          </button>
          <h2 className="font-display text-2xl font-bold text-slate-950 dark:text-white">
            Record School Expenditure Voucher
          </h2>
          <p className="text-xs text-slate-500">
            Generates a numbered payment voucher and automatically posts a balanced Double-Entry Journal (Dr 5020 / Cr 1020).
          </p>
        </div>

        <form onSubmit={handleRecordExpense} className="space-y-6 max-w-4xl text-xs">
          <Card className="p-6 space-y-4">
            <div className="border-b border-slate-200 pb-3 dark:border-slate-800">
              <h3 className="text-base font-bold text-slate-950 dark:text-white">01. Voucher, Vendor &amp; Payment Details</h3>
              <p className="text-xs text-slate-500">Enter supplier/payee information, expenditure category, and exact amount disbursed.</p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block font-medium mb-1.5">Expense Category *</label>
                <Select value={expForm.category} onChange={(e) => setExpForm({ ...expForm, category: e.target.value })}>
                  {['Utilities', 'Stationery', 'Maintenance', 'Feeding', 'Fuel & Transport', 'ICT & Internet', 'Other'].map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </Select>
              </div>
              <div>
                <label className="block font-medium mb-1.5">Supplier / Payee Name *</label>
                <Input required placeholder="e.g. Electricity Company of Ghana, Stationery Depot" value={expForm.supplierName} onChange={(e) => setExpForm({ ...expForm, supplierName: e.target.value })} />
              </div>
              <div>
                <label className="block font-medium mb-1.5">Amount Disbursed ({school.currency}) *</label>
                <Input type="number" step="0.01" min={0.01} required value={expForm.amount} onChange={(e) => setExpForm({ ...expForm, amount: Number(e.target.value) })} />
              </div>
              <div>
                <label className="block font-medium mb-1.5">Payment Source Account</label>
                <Input readOnly value="1020 School Bank Account" className="bg-slate-50 dark:bg-slate-950" />
              </div>
              <div className="sm:col-span-2">
                <label className="block font-medium mb-1.5">Detailed Voucher Description *</label>
                <Textarea
                  required
                  className="min-h-[84px]"
                  placeholder="Describe goods purchased, invoice reference, or services rendered..."
                  value={expForm.description}
                  onChange={(e) => setExpForm({ ...expForm, description: e.target.value })}
                />
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-950/60 space-y-1.5">
              <div className="font-semibold text-slate-900 dark:text-white">Automatic Double-Entry Ledger Posting Preview</div>
              <div className="flex justify-between">
                <span>Dr 5020 · Utilities, Supplies &amp; Operations</span>
                <span className="font-mono tabular-nums">{formatMoney(Number(expForm.amount) || 0, school.currency)}</span>
              </div>
              <div className="flex justify-between">
                <span>Cr 1020 · School Bank Account</span>
                <span className="font-mono tabular-nums">{formatMoney(Number(expForm.amount) || 0, school.currency)}</span>
              </div>
            </div>
          </Card>

          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setShowAddExpensePage(false)}>Cancel &amp; Return</Button>
            <Button type="submit">
              <CheckCircle2 className="h-4 w-4" /> Post Expense Voucher
            </Button>
          </div>
        </form>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-xl font-bold">
            {mode === 'fees' ? 'Student Fees & Payment Gateways' : 'Double-Entry Accounting & Statements'}
          </h2>
          <p className="text-xs text-slate-500">
            Idempotent receipts, reversal audit controls, and balanced general ledger entries
          </p>
        </div>

        <div className="flex flex-wrap gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-900">
          {[
            { key: 'invoices', label: 'Student Invoices' },
            { key: 'payments', label: 'Payment Ledger' },
            { key: 'structures', label: 'Fee Structures' },
            { key: 'ledger', label: 'General Ledger' },
            { key: 'expenses', label: 'Expenses' },
            { key: 'statements', label: 'Financial Statements' },
          ].map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => setTab(t.key as typeof tab)}
              className={`rounded-md px-3 py-1.5 text-xs font-medium cursor-pointer whitespace-nowrap shrink-0 ${
                tab === t.key
                  ? 'bg-white text-emerald-950 shadow-sm dark:bg-slate-800 dark:text-white'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card className="p-4">
          <p className="text-xs text-slate-500">Total Fees Billed</p>
          <p className="mt-1 font-display text-xl font-bold tabular-nums">{formatMoney(totalBilled, school.currency)}</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-slate-500">Total Fees Collected</p>
          <p className="mt-1 font-display text-xl font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">{formatMoney(totalCollected, school.currency)}</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-slate-500">Outstanding Receivables</p>
          <p className="mt-1 font-display text-xl font-bold text-amber-600 tabular-nums">{formatMoney(totalOutstanding, school.currency)}</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-slate-500">Total Expenditure</p>
          <p className="mt-1 font-display text-xl font-bold tabular-nums">{formatMoney(totalExpenses, school.currency)}</p>
        </Card>
      </div>

      {notice && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-medium text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300">
          {notice}
        </div>
      )}
      {activeCheckout && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-950 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200">
          <div>
            <strong>{activeCheckout.method} Checkout Ready</strong> ({activeCheckout.reference}
            {activeCheckout.sandboxMode ? ' · Sandbox Mode' : ''}) — Complete payment on the hosted gateway page, then verify in Payment Ledger.
          </div>
          <div className="flex items-center gap-2">
            <a
              href={activeCheckout.url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-900 px-3 py-1.5 font-semibold text-white hover:bg-emerald-800"
            >
              <ExternalLink className="h-3.5 w-3.5" /> Open {activeCheckout.method} Checkout
            </a>
            <button
              type="button"
              onClick={() => setActiveCheckout(null)}
              className="text-xs underline cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}
      {errorMsg && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-xs font-medium text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300 flex flex-wrap items-center justify-between gap-2">
          <span>{errorMsg}</span>
          {topUpReason && (
            <Button size="sm" variant="gold" onClick={() => setTopUpOpen(true)}>
              <Coins className="h-3.5 w-3.5" /> Top Up SMS Package
            </Button>
          )}
        </div>
      )}

      {tab === 'invoices' && (
        <Card className="overflow-hidden">
          <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4 dark:border-slate-800">
            <h3 className="text-sm font-semibold">Student Fee Accounts &amp; Invoices</h3>
            <Button size="sm" onClick={() => { setErrorMsg(''); setShowInvoicePage(true); }}>
              <Plus className="h-3.5 w-3.5" /> Generate Student Invoice
            </Button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-slate-500 dark:border-slate-800 dark:bg-slate-950">
                <tr>
                  <th className="px-4 py-3">Invoice</th>
                  <th className="px-4 py-3">Student</th>
                  <th className="px-4 py-3 text-right">Total Billed</th>
                  <th className="px-4 py-3 text-right">Paid</th>
                  <th className="px-4 py-3 text-right">Balance</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {invoices.map((inv) => {
                  const stu = studentMap.get(inv.studentId);
                  return (
                    <tr key={inv.id}>
                      <td className="px-4 py-3 font-mono font-semibold">{inv.invoiceNumber}</td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2.5">
                          {stu?.photoUrl ? (
                            <img
                              src={stu.photoUrl}
                              alt={`${stu.firstName} ${stu.lastName}`}
                              referrerPolicy="no-referrer"
                              className="h-8 w-8 rounded-lg object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                            />
                          ) : (
                            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-slate-100 text-[11px] font-bold text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
                              {getInitials(stu ? `${stu.firstName} ${stu.lastName}` : inv.studentId)}
                            </div>
                          )}
                          <div>
                            <div className="font-medium">{stu ? `${stu.firstName} ${stu.lastName}` : inv.studentId}</div>
                            <div className="font-mono text-[11px] text-slate-500">{stu?.studentIdCode}</div>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums">{formatMoney(inv.totalAmount, school.currency)}</td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-emerald-700 dark:text-emerald-400">{formatMoney(inv.paidAmount, school.currency)}</td>
                      <td className="px-4 py-3 text-right font-mono font-bold tabular-nums">{formatMoney(inv.balance, school.currency)}</td>
                      <td className="px-4 py-3 capitalize font-medium">{inv.status}</td>
                      <td className="px-4 py-3 text-right space-x-1.5 whitespace-nowrap">
                        {inv.balance > 0 && stu?.guardianPhone && (
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={sendingReminderId === inv.id}
                            onClick={() => handleSendFeeReminderSms(inv)}
                          >
                            <MessageSquare className="h-3.5 w-3.5" />
                            {sendingReminderId === inv.id ? 'Sending...' : 'SMS Reminder'}
                          </Button>
                        )}
                        <Button size="sm" variant="outline" onClick={() => downloadInvoicePdf(school, inv, stu)}>
                          <FileDown className="h-3.5 w-3.5" /> Invoice PDF
                        </Button>
                        <Button
                          size="sm"
                          onClick={() => {
                            setPayInvoice(inv);
                            setPayAmount(Math.max(0, inv.balance));
                            setPayReference(`RCPT-${Date.now().toString().slice(-6)}`);
                          }}
                        >
                          <CreditCard className="h-3.5 w-3.5" /> Record Payment
                        </Button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {tab === 'payments' && (
        <Card className="overflow-hidden">
          <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4 dark:border-slate-800">
            <div>
              <h3 className="text-sm font-semibold">Immutable Payment Transactions</h3>
              <p className="text-[11px] text-slate-500">Silent deletion is disabled. Errors must use audited reversal workflow.</p>
            </div>
            <Button
              size="sm"
              variant="outline"
              onClick={() =>
                exportToExcel(
                  payments.map((p) => ({
                    Reference: p.reference,
                    Student: studentMap.get(p.studentId)?.studentIdCode || p.studentId,
                    Method: p.method,
                    Amount: p.amount,
                    Status: p.status,
                    PaidAt: formatDate(p.paidAt),
                  })),
                  `${school.schoolCode}_Payments.xlsx`
                )
              }
            >
              <FileSpreadsheet className="h-3.5 w-3.5" /> Export Excel
            </Button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-slate-500 dark:border-slate-800 dark:bg-slate-950">
                <tr>
                  <th className="px-4 py-3">Reference</th>
                  <th className="px-4 py-3">Student</th>
                  <th className="px-4 py-3">Method</th>
                  <th className="px-4 py-3 text-right">Amount</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Receipt &amp; Controls</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {payments.map((pay) => {
                  const stu = studentMap.get(pay.studentId);
                  const inv = invoices.find((i) => i.id === pay.invoiceId);
                  return (
                    <tr key={pay.id}>
                      <td className="px-4 py-3 font-mono font-semibold">{pay.reference}</td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2">
                          {stu?.photoUrl ? (
                            <img
                              src={stu.photoUrl}
                              alt={`${stu.firstName} ${stu.lastName}`}
                              referrerPolicy="no-referrer"
                              className="h-7 w-7 rounded-md object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                            />
                          ) : (
                            <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-slate-200 bg-slate-100 text-[10px] font-bold text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
                              {getInitials(stu ? `${stu.firstName} ${stu.lastName}` : pay.studentId)}
                            </div>
                          )}
                          <span>{stu ? `${stu.firstName} ${stu.lastName}` : pay.studentId}</span>
                        </div>
                      </td>
                      <td className="px-4 py-3">{pay.method}</td>
                      <td className="px-4 py-3 text-right font-mono font-bold tabular-nums">{formatMoney(pay.amount, school.currency)}</td>
                      <td className="px-4 py-3 capitalize font-medium">
                        <span className={pay.status === 'reversed' || pay.status === 'failed' ? 'text-red-600' : pay.status === 'verified' ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-600'}>
                          {pay.status}
                        </span>
                        {pay.gatewayReason && (
                          <div className="text-[10px] text-slate-500 max-w-[160px] truncate" title={pay.gatewayReason}>
                            {pay.gatewayReason}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right space-x-1.5 whitespace-nowrap">
                        {pay.status === 'pending' && pay.checkoutUrl && (
                          <a
                            href={pay.checkoutUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 px-2.5 text-xs font-medium hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
                          >
                            <ExternalLink className="h-3 w-3" /> Pay Link
                          </a>
                        )}
                        {pay.status === 'pending' && (
                          <Button
                            size="sm"
                            variant="gold"
                            disabled={verifyingPaymentId === pay.id}
                            onClick={() => handleVerifyGatewayPayment(pay)}
                          >
                            <RefreshCw className="h-3.5 w-3.5" />
                            {verifyingPaymentId === pay.id ? 'Checking...' : 'Verify Status'}
                          </Button>
                        )}
                        {pay.status === 'verified' && stu?.guardianPhone && (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={async () => {
                              const smsRes = await sendSchoolSmsDispatch({
                                school,
                                recipients: [stu.guardianPhone],
                                message: `Dear ${stu.guardianName}, official receipt for ${stu.firstName} ${stu.lastName}: ${formatMoney(pay.amount, school.currency)} paid via ${pay.method} (Ref: ${pay.reference}). - ${school.name}`,
                                category: 'payment_receipt',
                                logPreviewMessage: `SMS Receipt ${pay.reference}`,
                                logRecipientCount: 1,
                                logRecipientsPreview: stu.guardianPhone,
                              });
                              if (smsRes.status === 'delivered') {
                                setNotice(`Payment receipt SMS sent to ${stu.guardianPhone}.`);
                              } else if (smsRes.limitReached) {
                                const msg = smsRes.error || 'SMS quota limit reached. Top up an SMS package to send receipts.';
                                setErrorMsg(msg);
                                setTopUpReason(msg);
                                setTopUpOpen(true);
                              } else {
                                setNotice(smsRes.error || 'SMS receipt logged (requires central Arkesel API key).');
                              }
                            }}
                          >
                            <MessageSquare className="h-3.5 w-3.5" /> SMS Receipt
                          </Button>
                        )}
                        <Button size="sm" variant="outline" onClick={() => downloadReceiptPdf(school, pay, inv, stu)}>
                          <FileDown className="h-3.5 w-3.5" /> Receipt PDF
                        </Button>
                        {pay.status !== 'reversed' && (
                          <Button size="sm" variant="ghost" onClick={() => setReverseTarget(pay)}>
                            <RotateCcw className="h-3.5 w-3.5 text-red-600" /> Reverse
                          </Button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {tab === 'structures' && (
        <Card className="p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-semibold">Configurable Fee Items ({school.currency})</h3>
              <p className="text-xs text-slate-500">Standard fee items available when issuing student invoices</p>
            </div>
            <Button size="sm" onClick={() => setShowAddFeePage(true)}>
              <Plus className="h-3.5 w-3.5" /> New Fee Item
            </Button>
          </div>
          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            {feeStructures.map((f) => (
              <div key={f.id} className="flex items-center justify-between py-2.5 text-sm">
                <span>{f.name} <span className="text-xs text-slate-500">· {f.category}</span></span>
                <span className="font-mono font-semibold tabular-nums">{formatMoney(f.amount, school.currency)}</span>
              </div>
            ))}
          </div>
        </Card>
      )}

      {tab === 'ledger' && (
        <Card className="overflow-hidden">
          <div className="border-b border-slate-200 px-5 py-4 dark:border-slate-800">
            <h3 className="text-sm font-semibold">Double-Entry General Ledger Journal</h3>
          </div>
          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            {journalEntries.map((entry) => (
              <div key={entry.id} className="p-4 space-y-2 text-xs">
                <div className="flex items-center justify-between font-semibold">
                  <span>{entry.entryNumber} · {entry.description}</span>
                  <span className="font-mono text-slate-500">{entry.date}</span>
                </div>
                <div className="grid grid-cols-12 gap-2 text-slate-600 dark:text-slate-300">
                  {entry.lines.map((l, idx) => (
                    <React.Fragment key={idx}>
                      <div className="col-span-6">{l.accountCode} {l.accountName}</div>
                      <div className="col-span-3 text-right font-mono tabular-nums">
                        {l.debit > 0 ? `Dr ${formatMoney(l.debit, school.currency)}` : '—'}
                      </div>
                      <div className="col-span-3 text-right font-mono tabular-nums">
                        {l.credit > 0 ? `Cr ${formatMoney(l.credit, school.currency)}` : '—'}
                      </div>
                    </React.Fragment>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}

      {tab === 'expenses' && (
        <Card className="p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-semibold">Expenditure &amp; Supplier Vouchers</h3>
              <p className="text-xs text-slate-500">Approved disbursements posted automatically to general ledger</p>
            </div>
            <Button size="sm" onClick={() => setShowAddExpensePage(true)}>
              <Plus className="h-3.5 w-3.5" /> Record Expense Voucher
            </Button>
          </div>
          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            {expenses.map((ex) => (
              <div key={ex.id} className="flex items-center justify-between py-2.5 text-xs">
                <div>
                  <span className="font-mono font-semibold mr-2">{ex.voucherNumber}</span>
                  <span>{ex.description} ({ex.supplierName})</span>
                </div>
                <span className="font-mono font-bold tabular-nums">{formatMoney(ex.amount, school.currency)}</span>
              </div>
            ))}
          </div>
        </Card>
      )}

      {tab === 'statements' && (
        <Card className="p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h3 className="text-base font-semibold">Trial Balance &amp; Financial Statements</h3>
              <p className="text-xs text-slate-500">Generated directly from balanced double-entry journal postings</p>
            </div>
            <div className="flex gap-2">
              <Button
                size="sm"
                variant="outline"
                onClick={() =>
                  exportToExcel(
                    trialBalance.map((r) => ({
                      AccountCode: r.code,
                      AccountName: r.name,
                      Type: r.type,
                      TotalDebit: r.debit,
                      TotalCredit: r.credit,
                    })),
                    `${school.schoolCode}_TrialBalance.xlsx`
                  )
                }
              >
                <FileSpreadsheet className="h-3.5 w-3.5" /> Export Excel
              </Button>
              <Button
                size="sm"
                onClick={() =>
                  downloadFinancialStatementPdf(
                    school,
                    'TRIAL BALANCE STATEMENT',
                    ['Code', 'Account', 'Type', 'Debit', 'Credit'],
                    trialBalance.map((r) => [
                      r.code,
                      r.name,
                      r.type,
                      formatMoney(r.debit, school.currency),
                      formatMoney(r.credit, school.currency),
                    ])
                  )
                }
              >
                <FileDown className="h-3.5 w-3.5" /> Statement PDF
              </Button>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-slate-500 dark:border-slate-800 dark:bg-slate-950">
                <tr>
                  <th className="px-4 py-2.5">Code</th>
                  <th className="px-4 py-2.5">Account Name</th>
                  <th className="px-4 py-2.5">Type</th>
                  <th className="px-4 py-2.5 text-right">Debit</th>
                  <th className="px-4 py-2.5 text-right">Credit</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {trialBalance.map((r) => (
                  <tr key={r.code}>
                    <td className="px-4 py-2.5 font-mono">{r.code}</td>
                    <td className="px-4 py-2.5 font-medium">{r.name}</td>
                    <td className="px-4 py-2.5 text-slate-500">{r.type}</td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums">{formatMoney(r.debit, school.currency)}</td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums">{formatMoney(r.credit, school.currency)}</td>
                  </tr>
                ))}
                <tr className="bg-slate-50 font-bold dark:bg-slate-950">
                  <td colSpan={3} className="px-4 py-2.5">Balanced Totals</td>
                  <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                    {formatMoney(trialBalance.reduce((s, r) => s + r.debit, 0), school.currency)}
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                    {formatMoney(trialBalance.reduce((s, r) => s + r.credit, 0), school.currency)}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </Card>
      )}

      <SmsTopUpModal
        open={topUpOpen}
        onClose={() => setTopUpOpen(false)}
        school={school}
        triggerReason={topUpReason}
        onSuccess={(newCredits, newLimit) => {
          setErrorMsg('');
          setTopUpReason('');
          setNotice(`SMS package credited! Available SMS credits: ${newCredits} / ${newLimit}.`);
        }}
      />
    </div>
  );
};
