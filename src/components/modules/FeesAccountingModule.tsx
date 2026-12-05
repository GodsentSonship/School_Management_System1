import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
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
import {
  downloadFinancialStatementPdf,
  downloadInvoicePdf,
  downloadReceiptPdf,
} from '../../lib/pdfService';
import { exportToExcel, formatDate, formatMoney, getInitials } from '../../lib/utils';
import { Button, Card, Input, Modal, Select } from '../ui/Primitives';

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
  const [feeForm, setFeeForm] = useState({ name: '', category: 'Tuition' as FeeStructure['category'], amount: 500 });

  // Student Invoice Modal
  const [showInvoiceModal, setShowInvoiceModal] = useState(false);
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
    setShowInvoiceModal(false);
    setSelectedFeeIds([]);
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
        const res = await fetch('/api/payments/initiate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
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
          smsInfo = smsRes.status === 'delivered' ? ' Guardian SMS receipt sent.' : '';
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
      const res = await fetch('/api/payments/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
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
          await sendSchoolSmsDispatch({
            school,
            recipients: [stu.guardianPhone],
            message: `Dear ${stu.guardianName}, your ${pay.method} payment of ${formatMoney(pay.amount, school.currency)} for ${stu.firstName} ${stu.lastName} (Ref: ${pay.reference}) is confirmed. Thank you - ${school.name}.`,
            category: 'payment_receipt',
            logPreviewMessage: `Verified ${pay.method} payment ${pay.reference}`,
            logRecipientCount: 1,
            logRecipientsPreview: stu.guardianPhone,
          });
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
      } else {
        setNotice(res.error || 'Fee reminder queued/logged (configure ARKESEL_API_KEY on server for live SMS).');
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
    setNotice(`Recorded expense ${voucherNumber} and posted double-entry journal.`);
  };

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
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-xs font-medium text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">
          {errorMsg}
        </div>
      )}

      {tab === 'invoices' && (
        <Card className="overflow-hidden">
          <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4 dark:border-slate-800">
            <h3 className="text-sm font-semibold">Student Fee Accounts &amp; Invoices</h3>
            <Button size="sm" onClick={() => setShowInvoiceModal(true)}>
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
                              setNotice(
                                smsRes.status === 'delivered'
                                  ? `Payment receipt SMS sent to ${stu.guardianPhone}.`
                                  : smsRes.error || 'SMS receipt logged (requires ARKESEL_API_KEY).'
                              );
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
          <h3 className="text-base font-semibold">Configurable Fee Items ({school.currency})</h3>
          <form onSubmit={handleAddFeeStructure} className="grid grid-cols-1 sm:grid-cols-4 gap-2">
            <Input placeholder="Fee Name" value={feeForm.name} onChange={(e) => setFeeForm({ ...feeForm, name: e.target.value })} />
            <Select value={feeForm.category} onChange={(e) => setFeeForm({ ...feeForm, category: e.target.value as FeeStructure['category'] })}>
              {['Tuition', 'Admission', 'Registration', 'Examination', 'ICT', 'PTA', 'Development', 'Library', 'Sports', 'Feeding', 'Transport', 'Boarding', 'Uniform', 'Other'].map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </Select>
            <Input type="number" placeholder="Amount" value={feeForm.amount} onChange={(e) => setFeeForm({ ...feeForm, amount: Number(e.target.value) })} />
            <Button type="submit">Add Fee Item</Button>
          </form>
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
          <h3 className="text-base font-semibold">Expenditure &amp; Supplier Vouchers</h3>
          <form onSubmit={handleRecordExpense} className="grid grid-cols-1 sm:grid-cols-5 gap-2">
            <Select value={expForm.category} onChange={(e) => setExpForm({ ...expForm, category: e.target.value })}>
              {['Utilities', 'Stationery', 'Maintenance', 'Feeding', 'Fuel & Transport', 'ICT & Internet', 'Other'].map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </Select>
            <Input placeholder="Supplier" value={expForm.supplierName} onChange={(e) => setExpForm({ ...expForm, supplierName: e.target.value })} />
            <Input placeholder="Description" value={expForm.description} onChange={(e) => setExpForm({ ...expForm, description: e.target.value })} />
            <Input type="number" placeholder="Amount" value={expForm.amount} onChange={(e) => setExpForm({ ...expForm, amount: Number(e.target.value) })} />
            <Button type="submit">Post Expense</Button>
          </form>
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

      {/* Generate Invoice Modal */}
      <Modal open={showInvoiceModal} onClose={() => setShowInvoiceModal(false)} title="Issue Student Fee Invoice">
        <form onSubmit={handleIssueInvoice} className="space-y-4">
          <div>
            <label className="block text-xs font-medium mb-1">Select Student</label>
            <Select value={invTargetStudentId} onChange={(e) => setInvTargetStudentId(e.target.value)}>
              {students.map((s) => (
                <option key={s.id} value={s.id}>{s.firstName} {s.lastName} ({s.studentIdCode})</option>
              ))}
            </Select>
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Select Fee Items</label>
            <div className="space-y-1.5 max-h-48 overflow-y-auto border border-slate-200 rounded-lg p-3 dark:border-slate-800">
              {feeStructures.map((f) => (
                <label key={f.id} className="flex items-center justify-between text-xs cursor-pointer">
                  <span className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={selectedFeeIds.includes(f.id)}
                      onChange={(e) =>
                        setSelectedFeeIds(
                          e.target.checked
                            ? [...selectedFeeIds, f.id]
                            : selectedFeeIds.filter((id) => id !== f.id)
                        )
                      }
                    />
                    {f.name}
                  </span>
                  <span className="font-mono tabular-nums">{formatMoney(f.amount, school.currency)}</span>
                </label>
              ))}
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">Discount</label>
              <Input type="number" value={invDiscount} onChange={(e) => setInvDiscount(Number(e.target.value))} />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Scholarship Credit</label>
              <Input type="number" value={invScholarship} onChange={(e) => setInvScholarship(Number(e.target.value))} />
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setShowInvoiceModal(false)}>Cancel</Button>
            <Button type="submit">Issue Invoice &amp; Post Ledger</Button>
          </div>
        </form>
      </Modal>

      {/* Record Payment Modal */}
      <Modal
        open={Boolean(payInvoice)}
        onClose={() => setPayInvoice(null)}
        title={`Record Payment · ${payInvoice?.invoiceNumber || ''}`}
        subtitle="Supports Cash, Bank Transfer, MTN MoMo, Telecel Cash, AT Money, Paystack & Hubtel"
      >
        <form onSubmit={handleRecordPayment} className="space-y-4">
          <div>
            <label className="block text-xs font-medium mb-1">Payment Method</label>
            <Select value={payMethod} onChange={(e) => setPayMethod(e.target.value as PaymentRecord['method'])}>
              {['Cash', 'Bank Transfer', 'MTN Mobile Money', 'Telecel Cash', 'AT Money', 'Paystack', 'Hubtel'].map((m) => (
                <option key={m} value={m}>{m}</option>
              ))}
            </Select>
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Amount ({school.currency})</label>
            <Input type="number" step="0.01" required value={payAmount} onChange={(e) => setPayAmount(Number(e.target.value))} />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Unique Transaction Reference</label>
            <Input required value={payReference} onChange={(e) => setPayReference(e.target.value)} />
          </div>
          <label className="flex items-center gap-2 text-xs cursor-pointer">
            <input
              type="checkbox"
              checked={sendSmsReceipt}
              onChange={(e) => setSendSmsReceipt(e.target.checked)}
            />
            <span>Send guardian SMS payment confirmation via Arkesel once verified</span>
          </label>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setPayInvoice(null)}>Cancel</Button>
            <Button type="submit" disabled={submittingPayment}>
              <CheckCircle2 className="h-3.5 w-3.5" />
              {submittingPayment ? 'Initiating...' : 'Submit Payment'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Reverse Payment Modal */}
      <Modal
        open={Boolean(reverseTarget)}
        onClose={() => setReverseTarget(null)}
        title={`Reverse Payment ${reverseTarget?.reference || ''}`}
        subtitle="Creates a balanced reversing journal entry and permanent audit log"
      >
        <form onSubmit={handleReversePayment} className="space-y-4">
          <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
            <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5" />
            <span>Reversing this transaction restores the student&apos;s invoice balance and marks the payment as reversed.</span>
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Mandatory Reversal Reason *</label>
            <Input required placeholder="e.g. Duplicate bank entry or bounced cheque" value={reverseReason} onChange={(e) => setReverseReason(e.target.value)} />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setReverseTarget(null)}>Cancel</Button>
            <Button type="submit" variant="danger">Confirm Reversal</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
