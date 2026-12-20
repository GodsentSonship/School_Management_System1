import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Bus,
  CalendarDays,
  CheckCircle2,
  Coins,
  CreditCard,
  ExternalLink,
  FileDown,
  FileSpreadsheet,
  GraduationCap,
  Layers,
  Lock,
  MessageSquare,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  Utensils,
} from 'lucide-react';
import type {
  AcademicYear,
  ChartAccount,
  ClassRoom,
  ExpenseRecord,
  FeePool,
  FeeScopeType,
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
  deleteFeeStructureServer,
  issueSegregatedInvoicesServer,
  recordSegregatedExpenseServer,
  recordSegregatedPaymentServer,
  reverseFeePaymentServer,
  saveFeeStructuresServer,
  saveSchoolFeeConfig,
  sendSchoolSmsDispatch,
  updateFeeStructureServer,
  verifyManualPaymentServer,
} from '../../services/edugapService';
import { authenticatedFetch, parseJsonResponse } from '../../lib/supabase';
import {
  downloadFinancialStatementPdf,
  downloadInvoicePdf,
  downloadReceiptPdf,
} from '../../lib/pdfService';
import {
  computeApplicableFeeItems,
  computeStudentFeeBillSummary,
  doesFeeApplyToStudent,
  formatFeeScopeLabel,
  resolveExpenseFeePool,
  resolveFeePoolFromCategory,
  resolveInvoiceFeePool,
  resolvePaymentFeePool,
} from '../../lib/feeScheduleUtils';
import { getClassDepartment, getEffectiveSchoolDepartments } from '../../lib/departmentUtils';
import { exportToExcel, formatDate, formatMoney, getInitials } from '../../lib/utils';
import { Button, Card, Input, Select, Textarea } from '../ui/Primitives';
import { SmsTopUpModal } from '../modals/SmsTopUpModal';

const AUTHORIZED_FEE_ROLES = new Set([
  'Platform Super Admin',
  'School Proprietor',
  'Headteacher/Principal',
  'School Administrator',
  'Assistant Administrator',
  'Administrator',
  'Accountant',
  'Bursar',
  'Financial Officer',
  'Account Officer',
]);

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
  userRole?: string;
  canManageFeeStructures?: boolean;
  onSchoolUpdated?: (school: School) => void;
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
  userRole,
  canManageFeeStructures,
  onSchoolUpdated,
}) => {
  const hasStrictFeeAuthority =
    canManageFeeStructures !== undefined
      ? canManageFeeStructures
      : Boolean(
          (userRole && AUTHORIZED_FEE_ROLES.has(userRole)) ||
            (school.ownerUid && actorUid && school.ownerUid === actorUid)
        );

  const [tab, setTab] = useState<
    'invoices' | 'payments' | 'segregated_funds' | 'structures' | 'ledger' | 'expenses' | 'statements'
  >(mode === 'fees' ? 'invoices' : 'ledger');
  const [notice, setNotice] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [poolFilter, setPoolFilter] = useState<'all' | FeePool>('all');

  // Fee Structure form & Class-by-Class / Departmental / Daily / Admission Fee config
  const [showAddFeePage, setShowAddFeePage] = useState(false);
  const [editingFeeId, setEditingFeeId] = useState<string | null>(null);
  const [savingFeeItem, setSavingFeeItem] = useState(false);
  const [deletingFeeId, setDeletingFeeId] = useState<string | null>(null);
  const [showAddExpensePage, setShowAddExpensePage] = useState(false);
  const [feeForm, setFeeForm] = useState<{
    name: string;
    category: FeeStructure['category'];
    amount: number;
    billingFrequency: NonNullable<FeeStructure['billingFrequency']>;
    schoolDaysPerWeek: number;
    allowWeeklyPayment: boolean;
    scopeType: FeeScopeType;
    departmentName: string;
    classIds: string[];
    boardingStatus: NonNullable<FeeStructure['boardingStatus']>;
  }>({
    name: '',
    category: 'Tuition',
    amount: 500,
    billingFrequency: 'term',
    schoolDaysPerWeek: 5,
    allowWeeklyPayment: true,
    scopeType: 'all',
    departmentName: '',
    classIds: [],
    boardingStatus: 'All',
  });

  // Class-by-Class & Departmental Fee Rate Matrix
  const [matrixFeeName, setMatrixFeeName] = useState('Termly Tuition Fee');
  const [matrixCategory, setMatrixCategory] = useState<FeeStructure['category']>('Tuition');
  const [matrixFrequency, setMatrixFrequency] = useState<NonNullable<FeeStructure['billingFrequency']>>('term');
  const [matrixClassAmounts, setMatrixClassAmounts] = useState<Record<string, string>>({});
  const [matrixDeptQuickRate, setMatrixDeptQuickRate] = useState<Record<string, string>>({});
  const [savingMatrix, setSavingMatrix] = useState(false);

  // Segregated Bus & Feeding Quick Collection Desk State
  const [segDeskPool, setSegDeskPool] = useState<'bus' | 'feeding'>('bus');
  const [segDeskStudentId, setSegDeskStudentId] = useState(students[0]?.id || '');
  const [segDeskCadence, setSegDeskCadence] = useState<'daily' | 'weekly' | 'term' | 'custom'>('daily');
  const [segDeskAmount, setSegDeskAmount] = useState<number>(0);
  const [segDeskMethod, setSegDeskMethod] = useState<PaymentRecord['method']>('Cash');
  const [segDeskReference, setSegDeskReference] = useState('');
  const [segDeskNotes, setSegDeskNotes] = useState('');
  const [segDeskSendSms, setSegDeskSendSms] = useState(true);
  const [segDeskBusy, setSegDeskBusy] = useState(false);
  const [ledgerPoolView, setLedgerPoolView] = useState<'both' | 'bus' | 'feeding'>('both');

  const existingDailyTuition = feeStructures.find((f) => f.category === 'Tuition' && f.billingFrequency === 'daily');
  const existingDailyBus = feeStructures.find((f) => f.category === 'Transport' && f.billingFrequency === 'daily');
  const existingDailyClasses = feeStructures.find((f) => f.category === 'Classes' && f.billingFrequency === 'daily');
  const existingDailyFeeding = feeStructures.find((f) => f.category === 'Feeding' && f.billingFrequency === 'daily');
  const existingAdmission = feeStructures.find((f) => f.category === 'Admission');

  const [admissionFeeAmount, setAdmissionFeeAmount] = useState<number>(
    Number(school.admissionFeeAmount ?? existingAdmission?.amount ?? 0)
  );
  const [admissionFeeEnabled, setAdmissionFeeEnabled] = useState<boolean>(
    Boolean(school.admissionFeeEnabled ?? ((school.admissionFeeAmount ?? existingAdmission?.amount ?? 0) > 0))
  );
  const [feeCollectionMode, setFeeCollectionMode] = useState<'termly' | 'daily' | 'weekly'>(
    school.feeCollectionMode || (school.defaultBillingCadence === 'daily' ? 'daily' : school.defaultBillingCadence === 'weekly' ? 'weekly' : 'termly')
  );
  const [termSchoolDays, setTermSchoolDays] = useState<number>(Number(school.termSchoolDays || 60));
  const [dailyRatesForm, setDailyRatesForm] = useState({
    tuition: Number(existingDailyTuition?.amount || 0),
    bus: Number(existingDailyBus?.amount || 0),
    classes: Number(existingDailyClasses?.amount || 0),
    feeding: Number(existingDailyFeeding?.amount || 0),
    schoolDaysPerWeek: Number(existingDailyTuition?.schoolDaysPerWeek || existingDailyFeeding?.schoolDaysPerWeek || 5),
  });
  const [savingFeeConfig, setSavingFeeConfig] = useState(false);

  useEffect(() => {
    setAdmissionFeeAmount(Number(school.admissionFeeAmount ?? existingAdmission?.amount ?? 0));
    setAdmissionFeeEnabled(
      Boolean(school.admissionFeeEnabled ?? ((school.admissionFeeAmount ?? existingAdmission?.amount ?? 0) > 0))
    );
    setFeeCollectionMode(
      school.feeCollectionMode || (school.defaultBillingCadence === 'daily' ? 'daily' : school.defaultBillingCadence === 'weekly' ? 'weekly' : 'termly')
    );
    setTermSchoolDays(Number(school.termSchoolDays || 60));
  }, [
    school.id,
    school.admissionFeeAmount,
    school.admissionFeeEnabled,
    school.feeCollectionMode,
    school.defaultBillingCadence,
    school.termSchoolDays,
    existingAdmission?.amount,
  ]);

  useEffect(() => {
    setDailyRatesForm({
      tuition: Number(existingDailyTuition?.amount || 0),
      bus: Number(existingDailyBus?.amount || 0),
      classes: Number(existingDailyClasses?.amount || 0),
      feeding: Number(existingDailyFeeding?.amount || 0),
      schoolDaysPerWeek: Number(
        existingDailyTuition?.schoolDaysPerWeek || existingDailyFeeding?.schoolDaysPerWeek || 5
      ),
    });
  }, [
    existingDailyTuition?.amount,
    existingDailyTuition?.schoolDaysPerWeek,
    existingDailyBus?.amount,
    existingDailyClasses?.amount,
    existingDailyFeeding?.amount,
    existingDailyFeeding?.schoolDaysPerWeek,
  ]);

  // Student Invoice Full-Page Form
  const [showInvoicePage, setShowInvoicePage] = useState(false);
  const [invTargetStudentId, setInvTargetStudentId] = useState(students[0]?.id || '');
  const [selectedFeeIds, setSelectedFeeIds] = useState<string[]>([]);
  const [invBillingMode, setInvBillingMode] = useState<'standard' | 'daily' | 'weekly' | 'custom_days'>('standard');
  const [invWeeksCount, setInvWeeksCount] = useState(1);
  const [invCustomDays, setInvCustomDays] = useState(5);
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

  // Expense Form (with Segregated Fund Selection)
  const [expForm, setExpForm] = useState<{
    category: string;
    feePool: FeePool;
    supplierName: string;
    description: string;
    amount: number;
  }>({ category: 'Utilities', feePool: 'academic', supplierName: '', description: '', amount: 0 });
  const [topUpOpen, setTopUpOpen] = useState(false);
  const [topUpReason, setTopUpReason] = useState('');

  const schoolDepartments = useMemo(
    () => getEffectiveSchoolDepartments(school, classes),
    [school, classes]
  );

  useEffect(() => {
    if (!segDeskStudentId && students[0]?.id) {
      setSegDeskStudentId(students[0].id);
    }
  }, [students, segDeskStudentId]);

  const studentMap = useMemo(() => {
    const m = new Map<string, Student>();
    students.forEach((s) => m.set(s.id, s));
    return m;
  }, [students]);

  const classMap = useMemo(() => {
    const m = new Map<string, ClassRoom>();
    classes.forEach((c) => m.set(c.id, c));
    return m;
  }, [classes]);

  const totalBilled = invoices.reduce((s, i) => s + Number(i.totalAmount || 0), 0);
  const totalCollected = invoices.reduce((s, i) => s + Number(i.paidAmount || 0), 0);
  const totalOutstanding = invoices.reduce((s, i) => s + Math.max(0, Number(i.balance || 0)), 0);
  const totalExpenses = expenses.reduce((s, e) => s + Number(e.amount || 0), 0);

  // Segregated Fund Pool Accounting (Academic vs Bus vs Feeding)
  const poolMetrics = useMemo(() => {
    const makeEmpty = () => ({ billed: 0, collected: 0, outstanding: 0, expenses: 0, netBalance: 0, txCount: 0 });
    const summary: Record<FeePool, ReturnType<typeof makeEmpty>> = {
      academic: makeEmpty(),
      bus: makeEmpty(),
      feeding: makeEmpty(),
    };
    invoices.forEach((inv) => {
      const p = resolveInvoiceFeePool(inv);
      summary[p].billed += Number(inv.totalAmount || 0);
      summary[p].outstanding += Math.max(0, Number(inv.balance || 0));
    });
    payments
      .filter((pay) => pay.status === 'verified')
      .forEach((pay) => {
        const p = resolvePaymentFeePool(pay, invoices);
        summary[p].collected += Number(pay.amount || 0);
        summary[p].txCount += 1;
      });
    // Include invoice paidAmount where verified payment records might not cover legacy rows
    (['academic', 'bus', 'feeding'] as FeePool[]).forEach((p) => {
      const invPaid = invoices
        .filter((inv) => resolveInvoiceFeePool(inv) === p)
        .reduce((s, i) => s + Number(i.paidAmount || 0), 0);
      summary[p].collected = Math.max(summary[p].collected, invPaid);
    });
    expenses.forEach((exp) => {
      const p = resolveExpenseFeePool(exp);
      summary[p].expenses += Number(exp.amount || 0);
    });
    (['academic', 'bus', 'feeding'] as FeePool[]).forEach((p) => {
      summary[p].netBalance = summary[p].collected - summary[p].expenses;
    });
    return summary;
  }, [invoices, payments, expenses]);

  // Auto-suggest Segregated Bus / Feeding Collection amount based on selected student's Class/Dept fee rate
  const segDeskStudent = studentMap.get(segDeskStudentId);
  const segDeskStudentBill = useMemo(() => {
    if (!segDeskStudent) return null;
    return computeStudentFeeBillSummary({
      school,
      student: segDeskStudent,
      feeStructures,
      invoices,
      payments,
      classes,
      currentTermId: terms[0]?.id || school.activeTermId,
      currentAcademicYearId: academicYears[0]?.id || school.activeAcademicYearId,
    });
  }, [segDeskStudent, school, feeStructures, invoices, payments, classes, terms, academicYears]);

  useEffect(() => {
    if (!segDeskStudentBill || segDeskCadence === 'custom') return;
    const fund = segDeskStudentBill.segregatedFunds[segDeskPool];
    const suggested =
      segDeskCadence === 'daily'
        ? fund.dailyRate
        : segDeskCadence === 'weekly'
          ? fund.weeklyRate
          : fund.termlyTotal;
    if (suggested > 0) {
      setSegDeskAmount(suggested);
    }
  }, [segDeskStudentBill, segDeskPool, segDeskCadence]);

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

  const handleSaveAdmissionAndDailyConfig = async (modeType: 'admission' | 'daily' | 'collection_mode') => {
    setErrorMsg('');
    setNotice('');
    setSavingFeeConfig(true);
    try {
      const res = await saveSchoolFeeConfig(school.id, {
        ...(modeType === 'admission'
          ? {
              admissionFeeAmount: Math.max(0, Number(admissionFeeAmount) || 0),
              admissionFeeEnabled,
            }
          : modeType === 'collection_mode'
            ? {
                feeCollectionMode,
                termSchoolDays: Math.min(250, Math.max(1, Math.round(Number(termSchoolDays) || 60))),
              }
            : {
                defaultBillingCadence: 'mixed',
                feeCollectionMode,
                termSchoolDays: Math.min(250, Math.max(1, Math.round(Number(termSchoolDays) || 60))),
                dailyRates: {
                  tuition: Math.max(0, Number(dailyRatesForm.tuition) || 0),
                  bus: Math.max(0, Number(dailyRatesForm.bus) || 0),
                  classes: Math.max(0, Number(dailyRatesForm.classes) || 0),
                  feeding: Math.max(0, Number(dailyRatesForm.feeding) || 0),
                  schoolDaysPerWeek: Math.min(7, Math.max(1, Number(dailyRatesForm.schoolDaysPerWeek) || 5)),
                },
              }),
        academicYearId: academicYears[0]?.id || '',
        termId: terms[0]?.id || '',
      });
      if (res.school && onSchoolUpdated) {
        onSchoolUpdated(res.school);
      }
      setNotice(
        modeType === 'admission'
          ? `Admission fee saved (${admissionFeeEnabled ? formatMoney(admissionFeeAmount, school.currency) : 'Disabled'}) and synced to Fee Structures.`
          : modeType === 'collection_mode'
            ? feeCollectionMode === 'daily'
              ? `Daily Fee Collection active — Termly Fee Structure divided across ${termSchoolDays} school days.`
              : `Saved ${feeCollectionMode} collection mode (${termSchoolDays} school days/term).`
            : `Daily & Weekly fee schedule rates updated (${dailyRatesForm.schoolDaysPerWeek} school days = 1 week).`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to save fee configuration.');
    } finally {
      setSavingFeeConfig(false);
    }
  };

  const resetFeeForm = () => {
    setEditingFeeId(null);
    setFeeForm({
      name: '',
      category: 'Tuition',
      amount: 500,
      billingFrequency: 'term',
      schoolDaysPerWeek: 5,
      allowWeeklyPayment: true,
      scopeType: 'all',
      departmentName: schoolDepartments[0]?.name || '',
      classIds: [],
      boardingStatus: 'All',
    });
  };

  const openEditFeeModal = (f: FeeStructure) => {
    const existingClassIds = Array.from(
      new Set([...(Array.isArray(f.classIds) ? f.classIds : []), ...(f.classId ? [f.classId] : [])].filter(Boolean))
    );
    const derivedScope: FeeScopeType =
      f.scopeType ||
      (existingClassIds.length > 0 ? 'class' : f.departmentName ? 'department' : 'all');
    setEditingFeeId(f.id);
    setFeeForm({
      name: f.name,
      category: f.category,
      amount: Number(f.amount || 0),
      billingFrequency: (f.billingFrequency || 'term') as NonNullable<FeeStructure['billingFrequency']>,
      schoolDaysPerWeek: Number(f.schoolDaysPerWeek || 5),
      allowWeeklyPayment: f.allowWeeklyPayment !== false,
      scopeType: derivedScope,
      departmentName: f.departmentName || schoolDepartments[0]?.name || '',
      classIds: existingClassIds,
      boardingStatus: f.boardingStatus || 'All',
    });
    setShowAddFeePage(true);
  };

  const handleAddOrUpdateFeeStructure = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setNotice('');
    if (!hasStrictFeeAuthority) {
      setErrorMsg('Only the Administrator, School Owner, or Financial Officer may modify fees.');
      return;
    }
    if (!feeForm.name.trim() || feeForm.amount <= 0) {
      setErrorMsg('Enter a valid fee title and positive amount.');
      return;
    }
    if (feeForm.scopeType === 'department' && !feeForm.departmentName) {
      setErrorMsg('Select a department for this departmental fee item.');
      return;
    }
    if (feeForm.scopeType === 'class' && feeForm.classIds.length === 0) {
      setErrorMsg('Select at least one class for this class-specific fee item.');
      return;
    }

    setSavingFeeItem(true);
    try {
      const payload = {
        name: feeForm.name.trim(),
        category: feeForm.category,
        amount: Number(feeForm.amount),
        billingFrequency: feeForm.billingFrequency,
        ...(feeForm.billingFrequency === 'daily' || feeForm.billingFrequency === 'weekly'
          ? {
              schoolDaysPerWeek: Math.min(7, Math.max(1, Number(feeForm.schoolDaysPerWeek) || 5)),
              allowWeeklyPayment: feeForm.allowWeeklyPayment,
            }
          : {}),
        scopeType: feeForm.scopeType,
        ...(feeForm.scopeType === 'department' ? { departmentName: feeForm.departmentName } : {}),
        ...(feeForm.scopeType === 'class' ? { classIds: feeForm.classIds, classId: feeForm.classIds[0] } : {}),
        boardingStatus: feeForm.boardingStatus,
        academicYearId: academicYears[0]?.id || '',
        termId: terms[0]?.id || '',
      };

      if (editingFeeId) {
        await updateFeeStructureServer(school.id, editingFeeId, payload);
        setNotice(`Updated fee item "${feeForm.name.trim()}" with server audit verification.`);
      } else {
        await saveFeeStructuresServer(school.id, payload);
        setNotice(`Saved fee item "${feeForm.name.trim()}" to ${feeForm.scopeType === 'all' ? 'All Classes' : feeForm.scopeType === 'department' ? `${feeForm.departmentName} Department` : `${feeForm.classIds.length} Class(es)`}.`);
      }
      resetFeeForm();
      setShowAddFeePage(false);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to save fee structure item.');
    } finally {
      setSavingFeeItem(false);
    }
  };

  const handleDeleteFeeStructure = async (f: FeeStructure) => {
    setErrorMsg('');
    setNotice('');
    setDeletingFeeId(f.id);
    try {
      await deleteFeeStructureServer(school.id, f.id);
      setNotice(`Removed fee item "${f.name}" from school fee structure.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to remove fee structure item.');
    } finally {
      setDeletingFeeId(null);
    }
  };

  const handleSaveClassByClassMatrix = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setNotice('');
    if (!matrixFeeName.trim()) {
      setErrorMsg('Enter the Fee Schedule Name before saving class rates.');
      return;
    }
    const items = classes
      .map((cls) => {
        const amt = Number(matrixClassAmounts[cls.id] || 0);
        if (!Number.isFinite(amt) || amt <= 0) return null;
        return {
          name: `${matrixFeeName.trim()} (${cls.name})`,
          category: matrixCategory,
          amount: amt,
          billingFrequency: matrixFrequency,
          ...(matrixFrequency === 'daily' || matrixFrequency === 'weekly'
            ? { schoolDaysPerWeek: Number(dailyRatesForm.schoolDaysPerWeek || 5), allowWeeklyPayment: true }
            : {}),
          scopeType: 'class' as const,
          classId: cls.id,
          classIds: [cls.id],
          boardingStatus: 'All' as const,
          academicYearId: academicYears[0]?.id || '',
          termId: terms[0]?.id || '',
        };
      })
      .filter((v): v is NonNullable<typeof v> => Boolean(v));

    if (items.length === 0) {
      setErrorMsg('Enter a positive amount for at least one class in the matrix.');
      return;
    }

    setSavingMatrix(true);
    try {
      await saveFeeStructuresServer(school.id, items);
      setNotice(`Saved ${items.length} class-specific "${matrixFeeName.trim()}" fee rate(s) under strict finance security.`);
      setMatrixClassAmounts({});
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to save class-by-class fee matrix.');
    } finally {
      setSavingMatrix(false);
    }
  };

  const handleCollectSegregatedFund = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!segDeskStudent || segDeskAmount <= 0 || segDeskBusy) return;
    setErrorMsg('');
    setNotice('');
    setSegDeskBusy(true);
    try {
      const prefix = segDeskPool === 'bus' ? 'BUS' : 'FEED';
      const ref = segDeskReference.trim() || `${prefix}-${Date.now().toString().slice(-6)}`;
      const desc =
        segDeskNotes.trim() ||
        `${segDeskPool === 'bus' ? 'Bus Fee' : 'Feeding Fee'} (${segDeskCadence === 'daily' ? 'Daily' : segDeskCadence === 'weekly' ? 'Weekly' : segDeskCadence === 'term' ? 'Termly' : 'Direct'})`;

      const res = await recordSegregatedPaymentServer(school.id, {
        studentId: segDeskStudent.id,
        feePool: segDeskPool,
        amount: Number(segDeskAmount),
        method: segDeskMethod,
        reference: ref,
        idempotencyKey: `idem_seg_${segDeskPool}_${segDeskStudent.id}_${ref}`,
        verifiedStatus: 'verified',
        description: desc,
        billingMode: segDeskCadence === 'weekly' ? 'weekly' : segDeskCadence === 'term' ? 'term' : 'daily',
        academicYearId: academicYears[0]?.id || '',
        termId: terms[0]?.id || '',
      });

      let smsSuffix = '';
      if (segDeskSendSms && segDeskStudent.guardianPhone) {
        const fundTitle = segDeskPool === 'bus' ? 'Bus Fee' : 'Feeding Fee';
        const smsRes = await sendSchoolSmsDispatch({
          school,
          recipients: [segDeskStudent.guardianPhone],
          message: `Dear ${segDeskStudent.guardianName}, ${fundTitle} receipt (${ref}): ${formatMoney(Number(segDeskAmount), school.currency)} received for ${segDeskStudent.firstName} ${segDeskStudent.lastName} via ${segDeskMethod}. - ${school.name}`,
          category: 'payment_receipt',
          logPreviewMessage: `${fundTitle} receipt ${ref}`,
          logRecipientCount: 1,
          logRecipientsPreview: segDeskStudent.guardianPhone,
        });
        if (smsRes.status === 'delivered') smsSuffix = ' Guardian SMS sent.';
      }

      setSegDeskReference('');
      setSegDeskNotes('');
      setNotice(
        `Collected ${formatMoney(res.payment.amount, school.currency)} into segregated ${segDeskPool === 'bus' ? 'Bus Fee Fund (1040)' : 'Feeding Fee Fund (1050)'} — Receipt ${res.payment.reference}.${smsSuffix}`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to record segregated fund payment.');
    } finally {
      setSegDeskBusy(false);
    }
  };

  const computeFeeLineForInvoice = (f: FeeStructure): { label: string; amount: number } => {
    const base = Number(f.amount || 0);
    const freq = f.billingFrequency || 'term';
    const dpw = Math.min(7, Math.max(1, Number(f.schoolDaysPerWeek || 5)));
    if (freq === 'daily') {
      if (invBillingMode === 'weekly') {
        const days = Math.max(1, invWeeksCount) * dpw;
        return {
          label: `${f.name} — ${invWeeksCount} wk${invWeeksCount > 1 ? 's' : ''} (${days} school days @ ${formatMoney(base, school.currency)}/day)`,
          amount: Math.round(base * days * 100) / 100,
        };
      }
      if (invBillingMode === 'custom_days') {
        const days = Math.max(1, invCustomDays);
        return {
          label: `${f.name} — ${days} day${days > 1 ? 's' : ''} (@ ${formatMoney(base, school.currency)}/day)`,
          amount: Math.round(base * days * 100) / 100,
        };
      }
      if (invBillingMode === 'daily') {
        return {
          label: `${f.name} — 1 day`,
          amount: Math.round(base * 100) / 100,
        };
      }
    } else if (freq === 'weekly' && invBillingMode === 'weekly') {
      const wks = Math.max(1, invWeeksCount);
      return {
        label: `${f.name} — ${wks} week${wks > 1 ? 's' : ''}`,
        amount: Math.round(base * wks * 100) / 100,
      };
    }
    return { label: f.name, amount: Math.round(base * 100) / 100 };
  };

  const handleIssueInvoice = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setNotice('');
    const stu = studentMap.get(invTargetStudentId);
    if (!stu) return;
    if (selectedFeeIds.length === 0) {
      setErrorMsg('Select at least one fee item.');
      return;
    }
    try {
      const res = await issueSegregatedInvoicesServer(school.id, {
        studentId: stu.id,
        selectedFeeIds,
        billingMode: invBillingMode,
        weeksCount: invWeeksCount,
        daysCount: invCustomDays,
        discount: Number(invDiscount) || 0,
        scholarship: Number(invScholarship) || 0,
        dueDate:
          invBillingMode === 'daily' || invBillingMode === 'weekly'
            ? new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10)
            : new Date(Date.now() + 21 * 86400000).toISOString().slice(0, 10),
        academicYearId: academicYears[0]?.id || '',
        termId: terms[0]?.id || '',
      });
      setShowInvoicePage(false);
      setSelectedFeeIds([]);
      setInvDiscount(0);
      setInvScholarship(0);
      setNotice(
        res.invoices.length > 1
          ? `Issued ${res.invoices.length} pool-segregated invoices (${res.invoices.map((i) => i.invoiceNumber).join(', ')}) for ${stu.firstName} ${stu.lastName}.`
          : `Issued invoice ${res.invoice.invoiceNumber} for ${stu.firstName} ${stu.lastName}.`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to issue invoice.');
    }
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
        const data = await parseJsonResponse<{
          error?: string;
          configured?: boolean;
          providerReference?: string;
          checkoutUrl?: string;
          authorizationUrl?: string;
          sandboxMode?: boolean;
        }>(res, '/api/payments/initiate');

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

      await recordSegregatedPaymentServer(school.id, {
        invoiceId: payInvoice.id,
        studentId: payInvoice.studentId,
        feePool: resolveInvoiceFeePool(payInvoice),
        amount: Number(payAmount),
        method: payMethod,
        reference: ref,
        providerReference,
        checkoutUrl,
        gatewayReason,
        idempotencyKey: `idem_${payInvoice.id}_${ref}`,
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
      const data = await parseJsonResponse<{
        verified?: boolean;
        transactionStatus?: 'verified' | 'pending' | 'failed';
        gatewayMessage?: string;
        settledOnServer?: boolean;
        error?: string;
      }>(res, '/api/payments/verify');

      if (!res.ok) {
        setErrorMsg(data.error || data.gatewayMessage || 'Gateway verification request failed.');
        return;
      }

      if (data.verified || data.transactionStatus === 'verified') {
        const settled = data.settledOnServer
          ? true
          : await confirmOrUpdateGatewayPayment({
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
        if (!data.settledOnServer) {
          await confirmOrUpdateGatewayPayment({
            schoolId: school.id,
            payment: pay,
            nextStatus: 'failed',
            gatewayReason: data.gatewayMessage || 'Transaction failed or declined at gateway',
            actorUid,
            actorEmail,
          });
        }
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
    setErrorMsg('');
    setNotice('');
    try {
      await reverseFeePaymentServer(school.id, reverseTarget.id, reverseReason.trim());
      setReverseTarget(null);
      setReverseReason('');
      setNotice('Payment reversed with segregated balancing journal entry and immutable audit log.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to reverse payment.');
    }
  };

  const handleRecordExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!expForm.description.trim() || expForm.amount <= 0) return;
    setErrorMsg('');
    setNotice('');
    try {
      const created = await recordSegregatedExpenseServer(school.id, {
        category: expForm.category,
        feePool: expForm.feePool,
        supplierName: expForm.supplierName.trim() || 'General Vendor',
        description: expForm.description.trim(),
        amount: Number(expForm.amount),
      });
      setExpForm({ category: 'Utilities', feePool: 'academic', supplierName: '', description: '', amount: 0 });
      setShowAddExpensePage(false);
      setNotice(
        `Recorded ${created.voucherNumber} (${expForm.feePool === 'bus' ? 'Bus Fund 1040' : expForm.feePool === 'feeding' ? 'Feeding Fund 1050' : 'Bank 1020'}) and posted balanced double-entry journal.`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to record expense voucher.');
    }
  };

  // Full-Page Financial Forms
  if (showInvoicePage) {
    const selectedStu = studentMap.get(invTargetStudentId);
    const chosenFees = feeStructures.filter((f) => selectedFeeIds.includes(f.id));
    const computedInvoiceItems = chosenFees.map(computeFeeLineForInvoice);
    const subtotal = computedInvoiceItems.reduce((sum, f) => sum + Number(f.amount || 0), 0);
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
              Supports Per-Term, Daily, and Weekly (5-day) school fee billing with automatic receivable ledger posting.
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
              <h3 className="text-base font-bold text-slate-950 dark:text-white">01. Student Account &amp; Billing Cadence</h3>
              <p className="text-xs text-slate-500">Choose the student and whether daily fees should be billed for 1 day, weekly bundles, or custom days.</p>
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

            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-950/40 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
                  <CalendarDays className="h-4 w-4 text-emerald-700 dark:text-emerald-400" />
                  Daily / Weekly Billing Multiplier
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {[
                    { key: 'standard', label: 'Standard / Per Item' },
                    { key: 'daily', label: 'Daily (1 Day)' },
                    { key: 'weekly', label: 'Weekly Bundle (×5 Days)' },
                    { key: 'custom_days', label: 'Custom Days' },
                  ].map((m) => (
                    <button
                      key={m.key}
                      type="button"
                      onClick={() => setInvBillingMode(m.key as typeof invBillingMode)}
                      className={`rounded-lg px-2.5 py-1.5 text-[11px] font-semibold cursor-pointer transition-colors ${
                        invBillingMode === m.key
                          ? 'bg-emerald-900 text-white dark:bg-emerald-600'
                          : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100 dark:bg-slate-900 dark:border-slate-700 dark:text-slate-300'
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
              </div>
              {invBillingMode === 'weekly' && (
                <div className="flex flex-wrap items-center gap-3">
                  <span className="text-slate-600 dark:text-slate-300">Number of Weeks:</span>
                  {[1, 2, 3, 4].map((w) => (
                    <button
                      key={w}
                      type="button"
                      onClick={() => setInvWeeksCount(w)}
                      className={`rounded-md px-2.5 py-1 text-[11px] font-semibold cursor-pointer ${
                        invWeeksCount === w
                          ? 'bg-emerald-700 text-white'
                          : 'bg-white border border-slate-200 text-slate-700 dark:bg-slate-900 dark:border-slate-700 dark:text-slate-300'
                      }`}
                    >
                      {w} wk{w > 1 ? 's' : ''}
                    </button>
                  ))}
                  <Input
                    type="number"
                    min={1}
                    max={12}
                    value={invWeeksCount}
                    onChange={(e) => setInvWeeksCount(Math.max(1, Number(e.target.value) || 1))}
                    className="h-8 w-20 text-xs"
                  />
                </div>
              )}
              {invBillingMode === 'custom_days' && (
                <div className="flex flex-wrap items-center gap-3">
                  <span className="text-slate-600 dark:text-slate-300">Number of School Days:</span>
                  <Input
                    type="number"
                    min={1}
                    max={60}
                    value={invCustomDays}
                    onChange={(e) => setInvCustomDays(Math.max(1, Number(e.target.value) || 1))}
                    className="h-8 w-24 text-xs"
                  />
                </div>
              )}
            </div>
          </Card>

          <Card className="p-6 space-y-4">
            <div className="border-b border-slate-200 pb-3 dark:border-slate-800">
              <h3 className="text-base font-bold text-slate-950 dark:text-white">02. Select Billable Fee Items</h3>
              <p className="text-xs text-slate-500">
                Class &amp; departmental applicability is highlighted automatically. Bus and Feeding items automatically issue separate segregated invoices.
              </p>
            </div>
            {feeStructures.length === 0 ? (
              <p className="text-slate-500">No fee items configured yet. Add items under Fee Structures first.</p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {feeStructures.map((f) => {
                  const checked = selectedFeeIds.includes(f.id);
                  const computed = computeFeeLineForInvoice(f);
                  const appliesToStu = selectedStu
                    ? doesFeeApplyToStudent({ fee: f, student: selectedStu, school, classes })
                    : true;
                  const pool = resolveFeePoolFromCategory(f.category, f.feePool);
                  const scopeLabel = formatFeeScopeLabel(f, classes);
                  const freqLabel =
                    f.billingFrequency === 'daily'
                      ? `Daily (${f.schoolDaysPerWeek || 5}d/wk)`
                      : f.billingFrequency === 'weekly'
                        ? 'Weekly'
                        : f.billingFrequency === 'one_time'
                          ? 'One-Time'
                          : 'Per Term';
                  return (
                    <label
                      key={f.id}
                      className={`flex items-center justify-between rounded-xl border p-3.5 cursor-pointer transition-colors ${
                        checked
                          ? 'border-emerald-600 bg-emerald-50/70 dark:border-emerald-600 dark:bg-emerald-950/30'
                          : !appliesToStu
                            ? 'border-slate-200/70 opacity-60 hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-900/60'
                            : 'border-slate-200 hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-900/60'
                      }`}
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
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
                        <span className="min-w-0">
                          <span className="block font-semibold text-slate-900 dark:text-white truncate">{f.name}</span>
                          <span className="text-[11px] text-slate-500">
                            {f.category} ({pool === 'bus' ? 'Bus Pool' : pool === 'feeding' ? 'Feeding Pool' : 'Academic'}) · {scopeLabel} · {freqLabel}
                            {!appliesToStu ? ' · Other Class/Dept' : ''}
                          </span>
                        </span>
                      </span>
                      <span className="font-mono font-bold tabular-nums text-slate-900 dark:text-white shrink-0">
                        {formatMoney(computed.amount, school.currency)}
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

  if (!hasStrictFeeAuthority) {
    return (
      <Card className="p-8 max-w-2xl mx-auto text-center space-y-4 border-t-2 border-t-rose-600">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300">
          <Lock className="h-6 w-6" />
        </div>
        <h2 className="font-display text-xl font-bold text-slate-950 dark:text-white">
          Restricted Financial &amp; Fee Structure Control
        </h2>
        <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
          School fee structures, student invoices, segregated Bus &amp; Feeding cashbooks, and general ledger postings may only be accessed or modified by the{' '}
          <strong>School Administrator</strong>, <strong>School Owner / Proprietor</strong>, or <strong>Financial Officer</strong>.
        </p>
        <div className="inline-flex items-center gap-1.5 rounded-lg bg-slate-100 px-3 py-1.5 text-[11px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
          <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" /> Active Role: {userRole || 'Staff'} · Protected by Server &amp; Database Security
        </div>
      </Card>
    );
  }

  if (showAddFeePage) {
    const selectedPoolPreview = resolveFeePoolFromCategory(feeForm.category);
    return (
      <div className="space-y-6">
        <div className="space-y-1 border-b border-slate-200 pb-4 dark:border-slate-800">
          <button
            type="button"
            onClick={() => {
              setShowAddFeePage(false);
              resetFeeForm();
            }}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-800 hover:text-emerald-950 dark:text-emerald-400 dark:hover:text-emerald-300 cursor-pointer"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Back to Fee Structures
          </button>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-display text-2xl font-bold text-slate-950 dark:text-white">
              {editingFeeId ? 'Edit Fee Structure Item' : 'Add Configurable Fee Structure Item'}
            </h2>
            <span className="inline-flex items-center gap-1.5 rounded-md bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
              <ShieldCheck className="h-3.5 w-3.5" /> Authorized: {userRole || 'Admin / Owner / Finance'}
            </span>
          </div>
          <p className="text-xs text-slate-500">
            Configure class-by-class, departmental, or school-wide fee schedules in {school.currency}. Transport &amp; Feeding items route to segregated ledger accounts automatically.
          </p>
        </div>

        {errorMsg && (
          <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-xs font-medium text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">
            {errorMsg}
          </div>
        )}

        <form onSubmit={handleAddOrUpdateFeeStructure} className="space-y-6 max-w-4xl text-xs">
          <Card className="p-6 space-y-4">
            <div className="border-b border-slate-200 pb-3 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-base font-bold text-slate-950 dark:text-white">01. Fee Item &amp; Segregated Fund Pool</h3>
                <p className="text-xs text-slate-500">Bus (Transport) and Feeding fees are kept strictly separate from School Academic Fees.</p>
              </div>
              <span
                className={`rounded-md px-2.5 py-1 text-[11px] font-semibold ${
                  selectedPoolPreview === 'bus'
                    ? 'bg-sky-100 text-sky-900 dark:bg-sky-950/60 dark:text-sky-300'
                    : selectedPoolPreview === 'feeding'
                      ? 'bg-amber-100 text-amber-900 dark:bg-amber-950/60 dark:text-amber-300'
                      : 'bg-emerald-100 text-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-300'
                }`}
              >
                {selectedPoolPreview === 'bus'
                  ? 'Segregated Bus Fee Pool (1040 / 4040)'
                  : selectedPoolPreview === 'feeding'
                    ? 'Segregated Feeding Fee Pool (1050 / 4050)'
                    : 'Academic School Fees Pool (1010–1030 / 4010)'}
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="sm:col-span-2">
                <label className="block font-medium mb-1.5">Official Fee Item Name *</label>
                <Input required placeholder="e.g. JHS 3 Term Tuition Fee, Daily Bus Fee, Daily Feeding Fee" value={feeForm.name} onChange={(e) => setFeeForm({ ...feeForm, name: e.target.value })} />
              </div>
              <div>
                <label className="block font-medium mb-1.5">Fee Category *</label>
                <Select value={feeForm.category} onChange={(e) => setFeeForm({ ...feeForm, category: e.target.value as FeeStructure['category'] })}>
                  {['Tuition', 'Admission', 'Registration', 'Examination', 'ICT', 'PTA', 'Development', 'Library', 'Sports', 'Feeding', 'Transport', 'Classes', 'Boarding', 'Uniform', 'Other'].map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </Select>
              </div>
              <div>
                <label className="block font-medium mb-1.5">Billing Cadence *</label>
                <Select
                  value={feeForm.billingFrequency}
                  onChange={(e) =>
                    setFeeForm({
                      ...feeForm,
                      billingFrequency: e.target.value as NonNullable<FeeStructure['billingFrequency']>,
                    })
                  }
                >
                  <option value="term">Per Term (Termly)</option>
                  <option value="daily">Daily Rate (Pay Daily or Weekly)</option>
                  <option value="weekly">Weekly Rate</option>
                  <option value="one_time">One-Time (e.g. Admission Fee)</option>
                </Select>
              </div>
              <div>
                <label className="block font-medium mb-1.5">
                  {feeForm.billingFrequency === 'daily'
                    ? `Daily Amount (${school.currency}) *`
                    : feeForm.billingFrequency === 'weekly'
                      ? `Weekly Amount (${school.currency}) *`
                      : `Standard Amount (${school.currency}) *`}
                </label>
                <Input type="number" min={0.5} step="0.01" required value={feeForm.amount} onChange={(e) => setFeeForm({ ...feeForm, amount: Number(e.target.value) })} />
              </div>
              <div>
                <label className="block font-medium mb-1.5">Student Boarding Applicability</label>
                <Select
                  value={feeForm.boardingStatus}
                  onChange={(e) =>
                    setFeeForm({ ...feeForm, boardingStatus: e.target.value as NonNullable<FeeStructure['boardingStatus']> })
                  }
                >
                  <option value="All">All Students (Day &amp; Boarding)</option>
                  <option value="Day">Day Students Only</option>
                  <option value="Boarding">Boarding Students Only</option>
                </Select>
              </div>
              {(feeForm.billingFrequency === 'daily' || feeForm.billingFrequency === 'weekly') && (
                <div>
                  <label className="block font-medium mb-1.5">School Days Per Week (Weekly Bundle)</label>
                  <Input
                    type="number"
                    min={1}
                    max={7}
                    value={feeForm.schoolDaysPerWeek}
                    onChange={(e) => setFeeForm({ ...feeForm, schoolDaysPerWeek: Math.max(1, Number(e.target.value) || 5) })}
                  />
                  <p className="mt-1 text-[11px] text-slate-500">
                    Weekly equivalent: <strong className="font-mono">{formatMoney(feeForm.billingFrequency === 'daily' ? feeForm.amount * feeForm.schoolDaysPerWeek : feeForm.amount, school.currency)} / week</strong>
                  </p>
                </div>
              )}
            </div>
          </Card>

          <Card className="p-6 space-y-4">
            <div className="border-b border-slate-200 pb-3 dark:border-slate-800">
              <h3 className="text-base font-bold text-slate-950 dark:text-white">02. Class-by-Class or Departmental Target Scope</h3>
              <p className="text-xs text-slate-500">Apply this fee across the entire school, to a specific department, or to selected individual classes.</p>
            </div>
            <div className="flex flex-wrap gap-2">
              {[
                { key: 'all', label: 'Whole School (All Classes)' },
                { key: 'department', label: 'By Department (e.g. Pre School, JHS)' },
                { key: 'class', label: 'Specific Class(es) Only' },
              ].map((s) => (
                <button
                  key={s.key}
                  type="button"
                  onClick={() => setFeeForm({ ...feeForm, scopeType: s.key as FeeScopeType })}
                  className={`rounded-lg border px-3 py-2 text-xs font-semibold cursor-pointer transition-colors ${
                    feeForm.scopeType === s.key
                      ? 'border-emerald-800 bg-emerald-900 text-white dark:border-emerald-500 dark:bg-emerald-600'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200'
                  }`}
                >
                  {s.label}
                </button>
              ))}
            </div>

            {feeForm.scopeType === 'department' && (
              <div>
                <label className="block font-medium mb-1.5">Target Department *</label>
                <Select
                  value={feeForm.departmentName}
                  onChange={(e) => setFeeForm({ ...feeForm, departmentName: e.target.value })}
                >
                  <option value="">Select department...</option>
                  {schoolDepartments.map((d) => (
                    <option key={d.id} value={d.name}>
                      {d.name} {d.description ? `(${d.description})` : ''}
                    </option>
                  ))}
                </Select>
              </div>
            )}

            {feeForm.scopeType === 'class' && (
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className="font-medium">Select Applicable Classes ({feeForm.classIds.length} selected) *</label>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setFeeForm({ ...feeForm, classIds: classes.map((c) => c.id) })}
                      className="text-[11px] font-semibold text-emerald-700 hover:underline cursor-pointer"
                    >
                      Select All
                    </button>
                    <button
                      type="button"
                      onClick={() => setFeeForm({ ...feeForm, classIds: [] })}
                      className="text-[11px] font-semibold text-slate-500 hover:underline cursor-pointer"
                    >
                      Clear
                    </button>
                  </div>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2">
                  {classes.map((cls) => {
                    const checked = feeForm.classIds.includes(cls.id);
                    const dept = getClassDepartment(cls, school);
                    return (
                      <label
                        key={cls.id}
                        className={`flex items-center gap-2 rounded-lg border p-2.5 cursor-pointer transition-colors ${
                          checked
                            ? 'border-emerald-600 bg-emerald-50/70 dark:border-emerald-500 dark:bg-emerald-950/30'
                            : 'border-slate-200 dark:border-slate-800'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) =>
                            setFeeForm({
                              ...feeForm,
                              classIds: e.target.checked
                                ? [...feeForm.classIds, cls.id]
                                : feeForm.classIds.filter((id) => id !== cls.id),
                            })
                          }
                        />
                        <span className="min-w-0">
                          <span className="block font-semibold text-slate-900 dark:text-white truncate">{cls.name}</span>
                          <span className="block text-[10px] text-slate-500 truncate">{dept}</span>
                        </span>
                      </label>
                    );
                  })}
                </div>
              </div>
            )}
          </Card>

          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setShowAddFeePage(false);
                resetFeeForm();
              }}
            >
              Cancel &amp; Return
            </Button>
            <Button type="submit" disabled={savingFeeItem}>
              <Plus className="h-4 w-4" />
              {savingFeeItem
                ? 'Saving...'
                : editingFeeId
                  ? 'Update Fee Structure Item'
                  : 'Save Fee Structure Item'}
            </Button>
          </div>
        </form>
      </div>
    );
  }

  if (showAddExpensePage) {
    const expDebitAcct =
      expForm.feePool === 'bus'
        ? '5040 · Bus & Fleet Operations Expense'
        : expForm.feePool === 'feeding'
          ? '5050 · School Feeding & Canteen Expense'
          : '5020 · Utilities, Supplies & Operations';
    const expCreditAcct =
      expForm.feePool === 'bus'
        ? '1040 · Bus Fee Dedicated Fund'
        : expForm.feePool === 'feeding'
          ? '1050 · Feeding Fee Dedicated Fund'
          : '1020 · School Bank Account';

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
            Generates a numbered payment voucher and automatically posts a balanced Double-Entry Journal to the selected segregated fund.
          </p>
        </div>

        <form onSubmit={handleRecordExpense} className="space-y-6 max-w-4xl text-xs">
          <Card className="p-6 space-y-4">
            <div className="border-b border-slate-200 pb-3 dark:border-slate-800">
              <h3 className="text-base font-bold text-slate-950 dark:text-white">01. Segregated Fund Source &amp; Voucher Details</h3>
              <p className="text-xs text-slate-500">Bus and Feeding expenditures draw strictly from their dedicated cash pools so tuition funds stay untouched.</p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block font-medium mb-1.5">Disbursement Fund Pool *</label>
                <Select
                  value={expForm.feePool}
                  onChange={(e) => {
                    const nextPool = e.target.value as FeePool;
                    setExpForm({
                      ...expForm,
                      feePool: nextPool,
                      category:
                        nextPool === 'bus'
                          ? 'Fuel & Transport'
                          : nextPool === 'feeding'
                            ? 'Feeding'
                            : expForm.category,
                    });
                  }}
                >
                  <option value="academic">General School Bank Account (1020 / Academic Pool)</option>
                  <option value="bus">Bus Fee Dedicated Fund (1040 / Segregated Transport)</option>
                  <option value="feeding">Feeding Fee Dedicated Fund (1050 / Segregated Canteen)</option>
                </Select>
              </div>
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
                <Input required placeholder="e.g. Fuel Depot, Kitchen Supplier, Electricity Company" value={expForm.supplierName} onChange={(e) => setExpForm({ ...expForm, supplierName: e.target.value })} />
              </div>
              <div>
                <label className="block font-medium mb-1.5">Amount Disbursed ({school.currency}) *</label>
                <Input type="number" step="0.01" min={0.01} required value={expForm.amount} onChange={(e) => setExpForm({ ...expForm, amount: Number(e.target.value) })} />
              </div>
              <div className="sm:col-span-2">
                <label className="block font-medium mb-1.5">Detailed Voucher Description *</label>
                <Textarea
                  required
                  className="min-h-[84px]"
                  placeholder="Describe goods purchased, bus route fuel, canteen groceries, or invoice reference..."
                  value={expForm.description}
                  onChange={(e) => setExpForm({ ...expForm, description: e.target.value })}
                />
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-950/60 space-y-1.5">
              <div className="font-semibold text-slate-900 dark:text-white">Automatic Double-Entry Ledger Posting Preview</div>
              <div className="flex justify-between">
                <span>Dr {expDebitAcct}</span>
                <span className="font-mono tabular-nums">{formatMoney(Number(expForm.amount) || 0, school.currency)}</span>
              </div>
              <div className="flex justify-between">
                <span>Cr {expCreditAcct}</span>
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
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="font-display text-xl font-bold">
              {mode === 'fees' ? 'Student Fees & Segregated Treasury' : 'Double-Entry Accounting & Statements'}
            </h2>
            <span className="inline-flex items-center gap-1 rounded-md bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
              <ShieldCheck className="h-3 w-3" /> Restricted: Admin · Owner · Financial Officer
            </span>
          </div>
          <p className="text-xs text-slate-500">
            Class-by-class fee structures, segregated Bus &amp; Feeding accounts, idempotent receipts, and server-enforced ledger controls
          </p>
        </div>

        <div className="flex flex-wrap gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-900">
          {[
            { key: 'invoices', label: 'Student Invoices' },
            { key: 'payments', label: 'Payment Ledger' },
            { key: 'segregated_funds', label: 'Bus & Feeding Funds' },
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
          <p className="mt-1 text-[11px] text-slate-500">
            Academic: {formatMoney(poolMetrics.academic.billed, school.currency)}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-slate-500">Total Fees Collected</p>
          <p className="mt-1 font-display text-xl font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">{formatMoney(totalCollected, school.currency)}</p>
          <p className="mt-1 text-[11px] text-slate-500">
            Receivables Due: {formatMoney(totalOutstanding, school.currency)}
          </p>
        </Card>
        <Card className="p-4 border-l-4 border-l-sky-600">
          <div className="flex items-center justify-between text-xs text-sky-700 dark:text-sky-400 font-semibold">
            <span>Bus Fee Fund (Segregated)</span>
            <Bus className="h-3.5 w-3.5" />
          </div>
          <p className="mt-1 font-display text-xl font-bold text-sky-700 dark:text-sky-400 tabular-nums">
            {formatMoney(poolMetrics.bus.netBalance, school.currency)}
          </p>
          <p className="mt-1 text-[11px] text-slate-500">
            In: {formatMoney(poolMetrics.bus.collected, school.currency)} · Out: {formatMoney(poolMetrics.bus.expenses, school.currency)}
          </p>
        </Card>
        <Card className="p-4 border-l-4 border-l-amber-500">
          <div className="flex items-center justify-between text-xs text-amber-700 dark:text-amber-400 font-semibold">
            <span>Feeding Fee Fund (Segregated)</span>
            <Utensils className="h-3.5 w-3.5" />
          </div>
          <p className="mt-1 font-display text-xl font-bold text-amber-700 dark:text-amber-400 tabular-nums">
            {formatMoney(poolMetrics.feeding.netBalance, school.currency)}
          </p>
          <p className="mt-1 text-[11px] text-slate-500">
            In: {formatMoney(poolMetrics.feeding.collected, school.currency)} · Out: {formatMoney(poolMetrics.feeding.expenses, school.currency)}
          </p>
        </Card>
      </div>

      {feeStructures.length === 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-950 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
          <div>
            <strong>Required: School Fee Structure Not Set</strong> — Draw your Termly Fee Structure so itemized fees appear on Student Report Cards, Termly Bills, and the Parent Portal.
          </div>
          <Button
            size="sm"
            variant="gold"
            onClick={() => {
              setTab('structures');
              setShowAddFeePage(true);
            }}
          >
            <Plus className="h-3.5 w-3.5" /> Configure Fee Structure
          </Button>
        </div>
      )}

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
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-4 dark:border-slate-800">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm font-semibold">Student Fee Accounts &amp; Invoices</h3>
              <div className="flex gap-1 rounded-lg bg-slate-100 p-0.5 dark:bg-slate-800 text-[11px]">
                {[
                  { id: 'all', label: 'All Pools' },
                  { id: 'academic', label: 'School Fees' },
                  { id: 'bus', label: 'Bus Fund' },
                  { id: 'feeding', label: 'Feeding Fund' },
                ].map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setPoolFilter(opt.id as typeof poolFilter)}
                    className={`rounded-md px-2 py-1 font-semibold cursor-pointer ${
                      poolFilter === opt.id
                        ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-white'
                        : 'text-slate-500'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
            <Button size="sm" onClick={() => { setErrorMsg(''); setShowInvoicePage(true); }}>
              <Plus className="h-3.5 w-3.5" /> Generate Student Invoice
            </Button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-slate-500 dark:border-slate-800 dark:bg-slate-950">
                <tr>
                  <th className="px-4 py-3">Invoice &amp; Pool</th>
                  <th className="px-4 py-3">Student</th>
                  <th className="px-4 py-3 text-right">Total Billed</th>
                  <th className="px-4 py-3 text-right">Paid</th>
                  <th className="px-4 py-3 text-right">Balance</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {invoices
                  .filter((inv) => poolFilter === 'all' || resolveInvoiceFeePool(inv) === poolFilter)
                  .map((inv) => {
                  const stu = studentMap.get(inv.studentId);
                  const invPool = resolveInvoiceFeePool(inv);
                  return (
                    <tr key={inv.id}>
                      <td className="px-4 py-3">
                        <div className="font-mono font-semibold">{inv.invoiceNumber}</div>
                        <span
                          className={`inline-block mt-0.5 rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                            invPool === 'bus'
                              ? 'bg-sky-100 text-sky-900 dark:bg-sky-950/60 dark:text-sky-300'
                              : invPool === 'feeding'
                                ? 'bg-amber-100 text-amber-900 dark:bg-amber-950/60 dark:text-amber-300'
                                : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                          }`}
                        >
                          {invPool === 'bus' ? 'Bus Pool' : invPool === 'feeding' ? 'Feeding Pool' : 'School Fees'}
                        </span>
                      </td>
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
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-4 dark:border-slate-800">
            <div>
              <h3 className="text-sm font-semibold">Immutable Payment Transactions</h3>
              <p className="text-[11px] text-slate-500">Silent deletion is disabled. Errors must use audited reversal workflow.</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex gap-1 rounded-lg bg-slate-100 p-0.5 dark:bg-slate-800 text-[11px]">
                {[
                  { id: 'all', label: 'All Pools' },
                  { id: 'academic', label: 'School Fees' },
                  { id: 'bus', label: 'Bus Fund' },
                  { id: 'feeding', label: 'Feeding Fund' },
                ].map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setPoolFilter(opt.id as typeof poolFilter)}
                    className={`rounded-md px-2 py-1 font-semibold cursor-pointer ${
                      poolFilter === opt.id
                        ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-white'
                        : 'text-slate-500'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
              <Button
                size="sm"
                variant="outline"
                onClick={() =>
                  exportToExcel(
                    payments.map((p) => ({
                      Reference: p.reference,
                      Pool: resolvePaymentFeePool(p, invoices),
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
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-slate-500 dark:border-slate-800 dark:bg-slate-950">
                <tr>
                  <th className="px-4 py-3">Reference &amp; Pool</th>
                  <th className="px-4 py-3">Student</th>
                  <th className="px-4 py-3">Method</th>
                  <th className="px-4 py-3 text-right">Amount</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Receipt &amp; Controls</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {payments
                  .filter((pay) => poolFilter === 'all' || resolvePaymentFeePool(pay, invoices) === poolFilter)
                  .map((pay) => {
                  const stu = studentMap.get(pay.studentId);
                  const inv = invoices.find((i) => i.id === pay.invoiceId);
                  const payPool = resolvePaymentFeePool(pay, invoices);
                  return (
                    <tr key={pay.id}>
                      <td className="px-4 py-3">
                        <div className="font-mono font-semibold">{pay.reference}</div>
                        <span
                          className={`inline-block mt-0.5 rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                            payPool === 'bus'
                              ? 'bg-sky-100 text-sky-900 dark:bg-sky-950/60 dark:text-sky-300'
                              : payPool === 'feeding'
                                ? 'bg-amber-100 text-amber-900 dark:bg-amber-950/60 dark:text-amber-300'
                                : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                          }`}
                        >
                          {payPool === 'bus' ? 'Bus Pool' : payPool === 'feeding' ? 'Feeding Pool' : 'School Fees'}
                        </span>
                      </td>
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
                          <>
                            <Button
                              size="sm"
                              variant="gold"
                              disabled={verifyingPaymentId === pay.id}
                              onClick={() => handleVerifyGatewayPayment(pay)}
                            >
                              <RefreshCw className="h-3.5 w-3.5" />
                              {verifyingPaymentId === pay.id ? 'Checking...' : 'Verify Status'}
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={verifyingPaymentId === pay.id}
                              onClick={async () => {
                                setVerifyingPaymentId(pay.id);
                                setErrorMsg('');
                                try {
                                  await verifyManualPaymentServer(school.id, pay.id);
                                  setNotice(`Confirmed receipt ${pay.reference} and deducted ${formatMoney(pay.amount, school.currency)} from student bill.`);
                                } catch (err) {
                                  setErrorMsg(err instanceof Error ? err.message : 'Unable to confirm receipt.');
                                } finally {
                                  setVerifyingPaymentId(null);
                                }
                              }}
                            >
                              <CheckCircle2 className="h-3.5 w-3.5" /> Confirm Receipt
                            </Button>
                          </>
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

      {tab === 'segregated_funds' && (() => {
        const busPayments = payments.filter((p) => resolvePaymentFeePool(p, invoices) === 'bus');
        const feedingPayments = payments.filter((p) => resolvePaymentFeePool(p, invoices) === 'feeding');
        const selectedStuFund = segDeskStudentBill?.segregatedFunds[segDeskPool];

        return (
          <div className="space-y-6">
            {/* 3 Segregated Cashbook Summary Cards */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
              <Card className="p-5 space-y-3 border-t-2 border-t-emerald-700">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold uppercase tracking-wide text-emerald-700 dark:text-emerald-400">
                    01. Academic School Fees Pool
                  </span>
                  <GraduationCap className="h-4 w-4 text-emerald-700 dark:text-emerald-400" />
                </div>
                <div className="font-mono text-2xl font-bold tabular-nums text-slate-950 dark:text-white">
                  {formatMoney(poolMetrics.academic.netBalance, school.currency)}
                </div>
                <div className="grid grid-cols-2 gap-2 text-xs text-slate-500 border-t border-slate-100 pt-2.5 dark:border-slate-800">
                  <div>Collected: <strong className="font-mono text-slate-900 dark:text-white">{formatMoney(poolMetrics.academic.collected, school.currency)}</strong></div>
                  <div className="text-right">Expenses: <strong className="font-mono text-rose-600">{formatMoney(poolMetrics.academic.expenses, school.currency)}</strong></div>
                </div>
              </Card>

              <Card className="p-5 space-y-3 border-t-2 border-t-sky-600">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold uppercase tracking-wide text-sky-700 dark:text-sky-400">
                    02. Bus Fee Dedicated Fund (1040)
                  </span>
                  <Bus className="h-4 w-4 text-sky-600 dark:text-sky-400" />
                </div>
                <div className="font-mono text-2xl font-bold tabular-nums text-sky-700 dark:text-sky-400">
                  {formatMoney(poolMetrics.bus.netBalance, school.currency)}
                </div>
                <div className="grid grid-cols-2 gap-2 text-xs text-slate-500 border-t border-slate-100 pt-2.5 dark:border-slate-800">
                  <div>Collected: <strong className="font-mono text-slate-900 dark:text-white">{formatMoney(poolMetrics.bus.collected, school.currency)}</strong></div>
                  <div className="text-right">Fleet Exp: <strong className="font-mono text-rose-600">{formatMoney(poolMetrics.bus.expenses, school.currency)}</strong></div>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  className="w-full"
                  onClick={() => {
                    setExpForm({ category: 'Fuel & Transport', feePool: 'bus', supplierName: '', description: '', amount: 0 });
                    setShowAddExpensePage(true);
                  }}
                >
                  Record Bus / Fleet Expense
                </Button>
              </Card>

              <Card className="p-5 space-y-3 border-t-2 border-t-amber-500">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold uppercase tracking-wide text-amber-700 dark:text-amber-400">
                    03. Feeding Fee Dedicated Fund (1050)
                  </span>
                  <Utensils className="h-4 w-4 text-amber-600 dark:text-amber-400" />
                </div>
                <div className="font-mono text-2xl font-bold tabular-nums text-amber-700 dark:text-amber-400">
                  {formatMoney(poolMetrics.feeding.netBalance, school.currency)}
                </div>
                <div className="grid grid-cols-2 gap-2 text-xs text-slate-500 border-t border-slate-100 pt-2.5 dark:border-slate-800">
                  <div>Collected: <strong className="font-mono text-slate-900 dark:text-white">{formatMoney(poolMetrics.feeding.collected, school.currency)}</strong></div>
                  <div className="text-right">Kitchen Exp: <strong className="font-mono text-rose-600">{formatMoney(poolMetrics.feeding.expenses, school.currency)}</strong></div>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  className="w-full"
                  onClick={() => {
                    setExpForm({ category: 'Feeding', feePool: 'feeding', supplierName: '', description: '', amount: 0 });
                    setShowAddExpensePage(true);
                  }}
                >
                  Record Canteen / Feeding Expense
                </Button>
              </Card>
            </div>

            {/* Segregated Bus & Feeding Quick Collection Desk */}
            <Card className="p-6 space-y-5 border-t-2 border-t-[#0b3a75]">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-base font-bold text-slate-950 dark:text-white">
                    Segregated Bus &amp; Feeding Fee Collection Desk
                  </h3>
                  <p className="text-xs text-slate-500">
                    Collect daily, weekly, or termly Bus and Feeding fees directly into isolated ledger accounts (1040 Bus Fund / 1050 Feeding Fund) with official receipts.
                  </p>
                </div>
                <div className="flex gap-1.5 rounded-lg bg-slate-100 p-1 dark:bg-slate-800">
                  <button
                    type="button"
                    onClick={() => setSegDeskPool('bus')}
                    className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                      segDeskPool === 'bus'
                        ? 'bg-sky-700 text-white shadow-xs'
                        : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    <Bus className="h-3.5 w-3.5" /> Collect Bus Fee
                  </button>
                  <button
                    type="button"
                    onClick={() => setSegDeskPool('feeding')}
                    className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                      segDeskPool === 'feeding'
                        ? 'bg-amber-600 text-white shadow-xs'
                        : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    <Utensils className="h-3.5 w-3.5" /> Collect Feeding Fee
                  </button>
                </div>
              </div>

              <form onSubmit={handleCollectSegregatedFund} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
                <div>
                  <label className="block font-medium mb-1">Student *</label>
                  <Select value={segDeskStudentId} onChange={(e) => setSegDeskStudentId(e.target.value)}>
                    {students.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.firstName} {s.lastName} ({classMap.get(s.classId)?.name || 'Class'})
                      </option>
                    ))}
                  </Select>
                  {selectedStuFund && (
                    <div className="mt-1 text-[11px] text-slate-500">
                      Rate: {formatMoney(selectedStuFund.dailyRate, school.currency)}/day · {formatMoney(selectedStuFund.weeklyRate, school.currency)}/wk · Paid: {formatMoney(selectedStuFund.totalPaid, school.currency)}
                    </div>
                  )}
                </div>

                <div>
                  <label className="block font-medium mb-1">Collection Cadence</label>
                  <Select
                    value={segDeskCadence}
                    onChange={(e) => setSegDeskCadence(e.target.value as typeof segDeskCadence)}
                  >
                    <option value="daily">Daily Rate (1 Day)</option>
                    <option value="weekly">Weekly Bundle (1 Week)</option>
                    <option value="term">Full Term Rate</option>
                    <option value="custom">Custom Amount</option>
                  </Select>
                </div>

                <div>
                  <label className="block font-medium mb-1">Amount ({school.currency}) *</label>
                  <Input
                    type="number"
                    min={0.5}
                    step="0.01"
                    required
                    value={segDeskAmount}
                    onChange={(e) => {
                      setSegDeskCadence('custom');
                      setSegDeskAmount(Number(e.target.value));
                    }}
                  />
                </div>

                <div>
                  <label className="block font-medium mb-1">Payment Channel *</label>
                  <Select
                    value={segDeskMethod}
                    onChange={(e) => setSegDeskMethod(e.target.value as PaymentRecord['method'])}
                  >
                    {['Cash', 'MTN Mobile Money', 'Telecel Cash', 'AT Money', 'Bank Transfer', 'Paystack', 'Hubtel'].map((m) => (
                      <option key={m} value={m}>{m}</option>
                    ))}
                  </Select>
                </div>

                <div>
                  <label className="block font-medium mb-1">Receipt Ref (Optional Auto)</label>
                  <Input
                    placeholder={segDeskPool === 'bus' ? 'BUS-XXXXXX' : 'FEED-XXXXXX'}
                    value={segDeskReference}
                    onChange={(e) => setSegDeskReference(e.target.value)}
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block font-medium mb-1">Collection Note / Route / Meal Plan</label>
                  <Input
                    placeholder={segDeskPool === 'bus' ? 'e.g. Route A Shuttle - Week 4' : 'e.g. Hot Lunch Feeding - Week 4'}
                    value={segDeskNotes}
                    onChange={(e) => setSegDeskNotes(e.target.value)}
                  />
                </div>

                <div className="flex flex-col justify-end gap-2">
                  <label className="inline-flex items-center gap-1.5 cursor-pointer text-[11px]">
                    <input
                      type="checkbox"
                      checked={segDeskSendSms}
                      onChange={(e) => setSegDeskSendSms(e.target.checked)}
                    />
                    <span>Send SMS Receipt</span>
                  </label>
                  <Button type="submit" disabled={segDeskBusy || !segDeskStudent || segDeskAmount <= 0}>
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    {segDeskBusy
                      ? 'Posting...'
                      : `Collect into ${segDeskPool === 'bus' ? 'Bus Fund' : 'Feeding Fund'}`}
                  </Button>
                </div>
              </form>
            </Card>

            {/* Separate Bus Ledger & Feeding Ledger Tables */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex gap-1.5">
                {[
                  { id: 'both', label: 'Side-by-Side Bus & Feeding Ledgers' },
                  { id: 'bus', label: `Bus Ledger (${busPayments.length})` },
                  { id: 'feeding', label: `Feeding Ledger (${feedingPayments.length})` },
                ].map((v) => (
                  <button
                    key={v.id}
                    type="button"
                    onClick={() => setLedgerPoolView(v.id as typeof ledgerPoolView)}
                    className={`rounded-lg border px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                      ledgerPoolView === v.id
                        ? 'border-slate-900 bg-slate-900 text-white dark:border-amber-500 dark:bg-amber-600'
                        : 'border-slate-200 bg-white text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300'
                    }`}
                  >
                    {v.label}
                  </button>
                ))}
              </div>
              <Button
                size="sm"
                variant="outline"
                onClick={() =>
                  exportToExcel(
                    [...busPayments, ...feedingPayments].map((p) => ({
                      FundPool: resolvePaymentFeePool(p, invoices) === 'bus' ? 'Bus Fee Fund (1040)' : 'Feeding Fee Fund (1050)',
                      Reference: p.reference,
                      Student: studentMap.get(p.studentId)?.studentIdCode || p.studentId,
                      Method: p.method,
                      Amount: p.amount,
                      Status: p.status,
                      PaidAt: formatDate(p.paidAt),
                    })),
                    `${school.schoolCode}_Bus_Feeding_Ledgers.xlsx`
                  )
                }
              >
                <FileSpreadsheet className="h-3.5 w-3.5" /> Export Segregated Excel
              </Button>
            </div>

            <div className={`grid grid-cols-1 ${ledgerPoolView === 'both' ? 'lg:grid-cols-2' : ''} gap-5`}>
              {(ledgerPoolView === 'both' || ledgerPoolView === 'bus') && (
                <Card className="overflow-hidden border-t-2 border-t-sky-600">
                  <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
                    <span className="inline-flex items-center gap-2 text-sm font-bold text-sky-800 dark:text-sky-300">
                      <Bus className="h-4 w-4" /> Bus Fee Segregated Ledger ({busPayments.length})
                    </span>
                    <span className="font-mono text-xs font-bold text-sky-700 dark:text-sky-400 tabular-nums">
                      Total: {formatMoney(poolMetrics.bus.collected, school.currency)}
                    </span>
                  </div>
                  <div className="divide-y divide-slate-200 dark:divide-slate-800 text-xs max-h-[380px] overflow-y-auto">
                    {busPayments.length === 0 ? (
                      <p className="p-6 text-center text-slate-500">No Bus Fee collections recorded yet.</p>
                    ) : (
                      busPayments.map((pay) => {
                        const stu = studentMap.get(pay.studentId);
                        const inv = invoices.find((i) => i.id === pay.invoiceId);
                        return (
                          <div key={pay.id} className="flex items-center justify-between gap-3 px-4 py-3">
                            <div className="min-w-0">
                              <div className="font-mono font-semibold">{pay.reference}</div>
                              <div className="text-slate-600 dark:text-slate-300 truncate">
                                {stu ? `${stu.firstName} ${stu.lastName}` : pay.studentId} · {pay.method}
                              </div>
                              <div className="text-[11px] text-slate-400">{formatDate(pay.paidAt)} · {pay.status}</div>
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                              <span className="font-mono font-bold tabular-nums text-sky-700 dark:text-sky-400">
                                {formatMoney(pay.amount, school.currency)}
                              </span>
                              <Button size="sm" variant="outline" onClick={() => downloadReceiptPdf(school, pay, inv, stu)}>
                                <FileDown className="h-3.5 w-3.5" />
                              </Button>
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                </Card>
              )}

              {(ledgerPoolView === 'both' || ledgerPoolView === 'feeding') && (
                <Card className="overflow-hidden border-t-2 border-t-amber-500">
                  <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
                    <span className="inline-flex items-center gap-2 text-sm font-bold text-amber-800 dark:text-amber-300">
                      <Utensils className="h-4 w-4" /> Feeding Fee Segregated Ledger ({feedingPayments.length})
                    </span>
                    <span className="font-mono text-xs font-bold text-amber-700 dark:text-amber-400 tabular-nums">
                      Total: {formatMoney(poolMetrics.feeding.collected, school.currency)}
                    </span>
                  </div>
                  <div className="divide-y divide-slate-200 dark:divide-slate-800 text-xs max-h-[380px] overflow-y-auto">
                    {feedingPayments.length === 0 ? (
                      <p className="p-6 text-center text-slate-500">No Feeding Fee collections recorded yet.</p>
                    ) : (
                      feedingPayments.map((pay) => {
                        const stu = studentMap.get(pay.studentId);
                        const inv = invoices.find((i) => i.id === pay.invoiceId);
                        return (
                          <div key={pay.id} className="flex items-center justify-between gap-3 px-4 py-3">
                            <div className="min-w-0">
                              <div className="font-mono font-semibold">{pay.reference}</div>
                              <div className="text-slate-600 dark:text-slate-300 truncate">
                                {stu ? `${stu.firstName} ${stu.lastName}` : pay.studentId} · {pay.method}
                              </div>
                              <div className="text-[11px] text-slate-400">{formatDate(pay.paidAt)} · {pay.status}</div>
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                              <span className="font-mono font-bold tabular-nums text-amber-700 dark:text-amber-400">
                                {formatMoney(pay.amount, school.currency)}
                              </span>
                              <Button size="sm" variant="outline" onClick={() => downloadReceiptPdf(school, pay, inv, stu)}>
                                <FileDown className="h-3.5 w-3.5" />
                              </Button>
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                </Card>
              )}
            </div>
          </div>
        );
      })()}

      {tab === 'structures' && (
        <div className="space-y-6">
          {(() => {
            const feeSchedulePreview = computeApplicableFeeItems({
              school: { ...school, feeCollectionMode, termSchoolDays },
              feeStructures,
              classes,
              currentTermId: terms[0]?.id || school.activeTermId,
            });
            return (
              <Card className="p-6 space-y-4 border-t-2 border-t-[#0b3a75]">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="inline-flex items-center gap-1 rounded-md bg-sky-50 px-2 py-0.5 text-[11px] font-semibold text-[#0b3a75] dark:bg-sky-950/60 dark:text-sky-300">
                        <CalendarDays className="h-3 w-3" /> Linked to Report Cards &amp; Parent Portal Termly Bills
                      </span>
                      <span className="inline-flex items-center gap-1 rounded-md bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
                        <ShieldCheck className="h-3 w-3" /> Tight Finance Authority Enforced
                      </span>
                    </div>
                    <h3 className="mt-1.5 text-base font-bold text-slate-950 dark:text-white">
                      Termly Bill Collection Mode &amp; Automatic Daily Division
                    </h3>
                    <p className="text-xs text-slate-500">
                      Your Academic Fee Structure forms the official Termly Bill (Bus &amp; Feeding remain segregated). When Daily Collection is selected, every item divides by school days in the term.
                    </p>
                  </div>
                  <div className="text-right">
                    <div className="text-[11px] text-slate-500">Whole-School Termly Fee Baseline</div>
                    <div className="font-mono text-lg font-bold text-slate-950 dark:text-white tabular-nums">
                      {formatMoney(feeSchedulePreview.termlySubtotal, school.currency)}
                    </div>
                    <div className="font-mono text-xs font-semibold text-emerald-700 dark:text-emerald-400 tabular-nums">
                      = {formatMoney(feeSchedulePreview.dailyPayableRate, school.currency)} / day ({feeSchedulePreview.termSchoolDays} days)
                    </div>
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end text-xs">
                  <div>
                    <label className="block font-medium mb-1">Fee Collection Schedule</label>
                    <Select
                      value={feeCollectionMode}
                      onChange={(e) => setFeeCollectionMode(e.target.value as 'termly' | 'daily' | 'weekly')}
                    >
                      <option value="termly">Termly Bill (Full Term Collection)</option>
                      <option value="daily">Daily Collection (Termly ÷ Term Days)</option>
                      <option value="weekly">Weekly Collection</option>
                    </Select>
                  </div>
                  <div>
                    <label className="block font-medium mb-1">School Days in This Term</label>
                    <Input
                      type="number"
                      min={1}
                      max={250}
                      value={termSchoolDays}
                      onChange={(e) => setTermSchoolDays(Math.min(250, Math.max(1, Number(e.target.value) || 1)))}
                    />
                  </div>
                  <Button
                    size="sm"
                    disabled={savingFeeConfig}
                    onClick={() => handleSaveAdmissionAndDailyConfig('collection_mode')}
                  >
                    {savingFeeConfig ? 'Saving Mode...' : 'Save Collection Mode & Term Days'}
                  </Button>
                </div>
              </Card>
            );
          })()}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Admission Fee Configurator (Admin or Account Officer) */}
            <Card className="lg:col-span-5 p-6 space-y-4 border-t-2 border-t-amber-500">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <span className="inline-flex items-center gap-1 rounded-md bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-800 dark:bg-amber-950/50 dark:text-amber-300">
                    <Sparkles className="h-3 w-3" /> New Student Onboarding
                  </span>
                  <h3 className="mt-1.5 text-base font-bold text-slate-950 dark:text-white">
                    Admission Fee Setup
                  </h3>
                  <p className="text-xs text-slate-500">
                    Set by School Administrator, Owner, or Financial Officer for newly admitted learners.
                  </p>
                </div>
                <label className="inline-flex items-center gap-1.5 text-xs font-semibold cursor-pointer shrink-0">
                  <input
                    type="checkbox"
                    checked={admissionFeeEnabled}
                    onChange={(e) => setAdmissionFeeEnabled(e.target.checked)}
                  />
                  <span>Active</span>
                </label>
              </div>

              <div className="space-y-3 text-xs">
                <div>
                  <label className="block font-medium mb-1">Admission Fee Amount ({school.currency})</label>
                  <Input
                    type="number"
                    min={0}
                    step="0.01"
                    value={admissionFeeAmount}
                    onChange={(e) => setAdmissionFeeAmount(Number(e.target.value))}
                    placeholder="e.g. 250.00"
                  />
                </div>
                <div className="rounded-lg bg-slate-50 p-3 dark:bg-slate-950/60 flex items-center justify-between">
                  <span className="text-slate-500">Current Official Admission Fee</span>
                  <span className="font-mono font-bold text-slate-900 dark:text-white tabular-nums">
                    {admissionFeeEnabled ? formatMoney(admissionFeeAmount, school.currency) : 'Disabled'}
                  </span>
                </div>
                <Button
                  size="sm"
                  variant="gold"
                  className="w-full"
                  disabled={savingFeeConfig}
                  onClick={() => handleSaveAdmissionAndDailyConfig('admission')}
                >
                  {savingFeeConfig ? 'Saving...' : 'Save Admission Fee'}
                </Button>
              </div>
            </Card>

            {/* Modernized Daily & Weekly Fee Structure Matrix */}
            <Card className="lg:col-span-7 p-6 space-y-4 border-t-2 border-t-emerald-600">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <span className="inline-flex items-center gap-1 rounded-md bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300">
                    <CalendarDays className="h-3 w-3" /> Flexible Daily &amp; Weekly Collection
                  </span>
                  <h3 className="mt-1.5 text-base font-bold text-slate-950 dark:text-white">
                    Daily School, Bus, Classes &amp; Feeding Rates ({school.currency})
                  </h3>
                  <p className="text-xs text-slate-500">
                    Bus &amp; Feeding daily rates route automatically into segregated ledgers. Weekly bundles use {dailyRatesForm.schoolDaysPerWeek} days/week.
                  </p>
                </div>
                <div className="flex items-center gap-2 text-xs">
                  <span className="text-slate-500">Days / Week:</span>
                  <Select
                    className="h-8 w-20 text-xs"
                    value={dailyRatesForm.schoolDaysPerWeek}
                    onChange={(e) =>
                      setDailyRatesForm({ ...dailyRatesForm, schoolDaysPerWeek: Number(e.target.value) || 5 })
                    }
                  >
                    {[4, 5, 6].map((d) => (
                      <option key={d} value={d}>{d} days</option>
                    ))}
                  </Select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                {[
                  {
                    key: 'tuition' as const,
                    label: 'Daily School Fees',
                    icon: GraduationCap,
                    hint: 'Academic Pool (1010–1030)',
                  },
                  {
                    key: 'bus' as const,
                    label: 'Daily Bus Fee',
                    icon: Bus,
                    hint: 'Segregated Bus Fund (1040)',
                  },
                  {
                    key: 'classes' as const,
                    label: 'Daily Classes Fee',
                    icon: Layers,
                    hint: 'Academic Extra Classes Pool',
                  },
                  {
                    key: 'feeding' as const,
                    label: 'Daily Feeding Fee',
                    icon: Utensils,
                    hint: 'Segregated Feeding Fund (1050)',
                  },
                ].map((item) => {
                  const val = Number(dailyRatesForm[item.key] || 0);
                  const weeklyEq = val * dailyRatesForm.schoolDaysPerWeek;
                  return (
                    <div
                      key={item.key}
                      className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-2 dark:border-slate-800 dark:bg-slate-950/50"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="flex items-center gap-1.5 font-semibold text-slate-900 dark:text-white">
                          <item.icon className="h-3.5 w-3.5 text-emerald-700 dark:text-emerald-400" />
                          {item.label}
                        </span>
                        <span className="font-mono text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 tabular-nums">
                          {formatMoney(weeklyEq, school.currency)} / wk
                        </span>
                      </div>
                      <Input
                        type="number"
                        min={0}
                        step="0.5"
                        value={val}
                        onChange={(e) =>
                          setDailyRatesForm({ ...dailyRatesForm, [item.key]: Number(e.target.value) })
                        }
                        placeholder="0.00 / day"
                      />
                      <div className="text-[11px] text-slate-500">{item.hint}</div>
                    </div>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <span className="text-xs text-slate-500">
                  Combined Daily Total:{' '}
                  <strong className="font-mono text-slate-900 dark:text-white tabular-nums">
                    {formatMoney(
                      dailyRatesForm.tuition +
                        dailyRatesForm.bus +
                        dailyRatesForm.classes +
                        dailyRatesForm.feeding,
                      school.currency
                    )}
                    /day
                  </strong>{' '}
                  · Weekly:{' '}
                  <strong className="font-mono text-emerald-700 dark:text-emerald-400 tabular-nums">
                    {formatMoney(
                      (dailyRatesForm.tuition +
                        dailyRatesForm.bus +
                        dailyRatesForm.classes +
                        dailyRatesForm.feeding) *
                        dailyRatesForm.schoolDaysPerWeek,
                      school.currency
                    )}
                    /wk
                  </strong>
                </span>
                <Button
                  size="sm"
                  disabled={savingFeeConfig}
                  onClick={() => handleSaveAdmissionAndDailyConfig('daily')}
                >
                  {savingFeeConfig ? 'Syncing...' : 'Save Daily & Weekly Rates'}
                </Button>
              </div>
            </Card>
          </div>

          {/* Class-by-Class & Departmental Fee Matrix */}
          <Card className="p-6 space-y-4 border-t-2 border-t-indigo-600">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-slate-950 dark:text-white">
                  Class-by-Class &amp; Departmental Fee Setter ({school.currency})
                </h3>
                <p className="text-xs text-slate-500">
                  Assign distinct fees per class or fill an entire department at once (since different levels pay different tuition, bus, or feeding amounts).
                </p>
              </div>
            </div>

            <form onSubmit={handleSaveClassByClassMatrix} className="space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-medium mb-1">Fee Schedule Title *</label>
                  <Input
                    required
                    value={matrixFeeName}
                    onChange={(e) => setMatrixFeeName(e.target.value)}
                    placeholder="e.g. Term Tuition Fee, Bus Fee, Feeding Fee"
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1">Category &amp; Pool *</label>
                  <Select
                    value={matrixCategory}
                    onChange={(e) => setMatrixCategory(e.target.value as FeeStructure['category'])}
                  >
                    {['Tuition', 'Examination', 'ICT', 'PTA', 'Development', 'Transport', 'Feeding', 'Classes', 'Boarding', 'Uniform', 'Other'].map((c) => (
                      <option key={c} value={c}>
                        {c} {c === 'Transport' ? '(Bus Pool)' : c === 'Feeding' ? '(Feeding Pool)' : ''}
                      </option>
                    ))}
                  </Select>
                </div>
                <div>
                  <label className="block font-medium mb-1">Billing Cadence *</label>
                  <Select
                    value={matrixFrequency}
                    onChange={(e) =>
                      setMatrixFrequency(e.target.value as NonNullable<FeeStructure['billingFrequency']>)
                    }
                  >
                    <option value="term">Per Term (Termly)</option>
                    <option value="daily">Daily Rate</option>
                    <option value="weekly">Weekly Rate</option>
                    <option value="one_time">One-Time</option>
                  </Select>
                </div>
              </div>

              {schoolDepartments.length > 0 && classes.length > 0 && (
                <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-2.5 dark:border-slate-800 dark:bg-slate-950/50">
                  <div className="font-semibold text-slate-900 dark:text-white">Quick Department Fill (applies rate to all classes in that department)</div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                    {schoolDepartments.map((dept) => {
                      const deptClasses = classes.filter(
                        (c) => getClassDepartment(c, school).toLowerCase() === dept.name.toLowerCase()
                      );
                      return (
                        <div key={dept.id} className="rounded-lg border border-slate-200 bg-white p-2.5 space-y-1.5 dark:border-slate-800 dark:bg-slate-900">
                          <div className="flex items-center justify-between gap-1">
                            <span className="font-semibold truncate">{dept.name}</span>
                            <span className="text-[10px] text-slate-500 shrink-0">{deptClasses.length} cls</span>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <Input
                              type="number"
                              min={0}
                              step="0.5"
                              placeholder="Rate"
                              className="h-7 text-xs font-mono"
                              value={matrixDeptQuickRate[dept.name] || ''}
                              onChange={(e) =>
                                setMatrixDeptQuickRate({ ...matrixDeptQuickRate, [dept.name]: e.target.value })
                              }
                            />
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              className="h-7 px-2 text-[11px] shrink-0"
                              onClick={() => {
                                const rate = matrixDeptQuickRate[dept.name];
                                if (!rate || Number(rate) <= 0) return;
                                const next = { ...matrixClassAmounts };
                                deptClasses.forEach((c) => {
                                  next[c.id] = rate;
                                });
                                setMatrixClassAmounts(next);
                              }}
                            >
                              Fill Dept
                            </Button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {classes.length === 0 ? (
                <p className="text-slate-500">Create classes under Academics &amp; Classes first to set class-by-class fees.</p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                  {classes.map((cls) => {
                    const dept = getClassDepartment(cls, school);
                    return (
                      <div
                        key={cls.id}
                        className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 p-3 dark:border-slate-800"
                      >
                        <div className="min-w-0">
                          <div className="font-semibold text-slate-900 dark:text-white truncate">{cls.name}</div>
                          <div className="text-[11px] text-slate-500 truncate">{dept}</div>
                        </div>
                        <Input
                          type="number"
                          min={0}
                          step="0.5"
                          placeholder="0.00"
                          className="h-8 w-28 text-right font-mono text-xs"
                          value={matrixClassAmounts[cls.id] || ''}
                          onChange={(e) =>
                            setMatrixClassAmounts({ ...matrixClassAmounts, [cls.id]: e.target.value })
                          }
                        />
                      </div>
                    );
                  })}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-slate-500">
                  Classes with entered rates:{' '}
                  <strong className="font-mono text-slate-900 dark:text-white">
                    {Object.values(matrixClassAmounts).filter((v) => Number(v) > 0).length}
                  </strong>
                </span>
                <Button type="submit" size="sm" disabled={savingMatrix}>
                  <Plus className="h-3.5 w-3.5" />
                  {savingMatrix ? 'Saving Class Rates...' : 'Save Class-by-Class Fee Rates'}
                </Button>
              </div>
            </form>
          </Card>

          <Card className="p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-semibold">All Configurable Fee Items ({school.currency})</h3>
                <p className="text-xs text-slate-500">Class-specific, departmental, and school-wide fee schedules separated by fund pool</p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="flex gap-1 rounded-lg bg-slate-100 p-0.5 dark:bg-slate-800 text-[11px]">
                  {[
                    { id: 'all', label: 'All' },
                    { id: 'academic', label: 'School Fees' },
                    { id: 'bus', label: 'Bus Pool' },
                    { id: 'feeding', label: 'Feeding Pool' },
                  ].map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setPoolFilter(opt.id as typeof poolFilter)}
                      className={`rounded-md px-2 py-1 font-semibold cursor-pointer ${
                        poolFilter === opt.id
                          ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-white'
                          : 'text-slate-500'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
                <Button
                  size="sm"
                  onClick={() => {
                    resetFeeForm();
                    setShowAddFeePage(true);
                  }}
                >
                  <Plus className="h-3.5 w-3.5" /> New Custom Fee Item
                </Button>
              </div>
            </div>
            {feeStructures.length === 0 ? (
              <p className="py-4 text-center text-xs text-slate-500">
                No fee items added yet. Save Class-by-Class Rates, Daily Rates, or Admission Fee above.
              </p>
            ) : (
              <div className="divide-y divide-slate-200 dark:divide-slate-800">
                {feeStructures
                  .filter((f) => poolFilter === 'all' || resolveFeePoolFromCategory(f.category, f.feePool) === poolFilter)
                  .map((f) => {
                  const freq = f.billingFrequency || 'term';
                  const dpw = Math.min(7, Math.max(1, Number(f.schoolDaysPerWeek || 5)));
                  const termDays = Math.min(250, Math.max(1, Number(termSchoolDays || school.termSchoolDays || 60)));
                  const termlyEq =
                    freq === 'daily'
                      ? Number(f.amount || 0) * termDays
                      : freq === 'weekly'
                        ? (Number(f.amount || 0) / dpw) * termDays
                        : Number(f.amount || 0);
                  const dailyEq = termlyEq / termDays;
                  const pool = resolveFeePoolFromCategory(f.category, f.feePool);
                  const scopeLabel = formatFeeScopeLabel(f, classes);
                  return (
                    <div key={f.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
                      <div className="space-y-1">
                        <div className="font-medium text-slate-950 dark:text-white flex flex-wrap items-center gap-1.5">
                          <span>{f.name}</span>
                          <span
                            className={`rounded px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${
                              pool === 'bus'
                                ? 'bg-sky-100 text-sky-900 dark:bg-sky-950 dark:text-sky-300'
                                : pool === 'feeding'
                                  ? 'bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-300'
                                  : 'bg-indigo-100 text-indigo-900 dark:bg-indigo-950 dark:text-indigo-300'
                            }`}
                          >
                            {pool === 'bus' ? 'Bus Pool' : pool === 'feeding' ? 'Feeding Pool' : 'Academic'}
                          </span>
                          <span className="rounded bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                            {scopeLabel}
                          </span>
                          <span
                            className={`rounded px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${
                              freq === 'daily'
                                ? 'bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-300'
                                : freq === 'one_time'
                                  ? 'bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-300'
                                  : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                            }`}
                          >
                            {freq === 'daily'
                              ? `Daily · Weekly Allowed (${dpw}d/wk)`
                              : freq === 'weekly'
                                ? 'Weekly'
                                : freq === 'one_time'
                                  ? 'One-Time'
                                  : 'Termly Bill Item'}
                          </span>
                        </div>
                        <div className="text-xs text-slate-500">
                          {f.category}
                          {f.boardingStatus && f.boardingStatus !== 'All' ? ` · ${f.boardingStatus} Students` : ''}
                          {f.createdByRole ? ` · Set by ${f.createdByRole}` : ''}
                        </div>
                      </div>
                      <div className="flex items-center gap-3">
                        <div className="text-right">
                          <div className="font-mono font-semibold tabular-nums text-slate-950 dark:text-white">
                            {formatMoney(f.amount, school.currency)}
                            {freq === 'daily' ? ' / day' : freq === 'weekly' ? ' / wk' : ' / term'}
                          </div>
                          {freq === 'daily' ? (
                            <div className="font-mono text-[11px] text-emerald-700 dark:text-emerald-400 tabular-nums">
                              {formatMoney(Number(f.amount || 0) * dpw, school.currency)} / wk · {formatMoney(termlyEq, school.currency)} / {termDays}d term
                            </div>
                          ) : (
                            <div className="font-mono text-[11px] text-emerald-700 dark:text-emerald-400 tabular-nums">
                              {formatMoney(dailyEq, school.currency)} / day ({termDays} school days)
                            </div>
                          )}
                        </div>
                        <div className="flex items-center gap-1">
                          <Button
                            size="sm"
                            variant="outline"
                            title="Edit Fee Item"
                            onClick={() => openEditFeeModal(f)}
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            title="Delete Fee Item"
                            disabled={deletingFeeId === f.id}
                            onClick={() => handleDeleteFeeStructure(f)}
                          >
                            <Trash2 className="h-3.5 w-3.5 text-red-600" />
                          </Button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </Card>
        </div>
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
              <p className="text-xs text-slate-500">Approved disbursements posted automatically to segregated fund &amp; general ledger</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex gap-1 rounded-lg bg-slate-100 p-0.5 dark:bg-slate-800 text-[11px]">
                {[
                  { id: 'all', label: 'All Funds' },
                  { id: 'academic', label: 'Academic (1020)' },
                  { id: 'bus', label: 'Bus Fund (1040)' },
                  { id: 'feeding', label: 'Feeding Fund (1050)' },
                ].map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setPoolFilter(opt.id as typeof poolFilter)}
                    className={`rounded-md px-2 py-1 font-semibold cursor-pointer ${
                      poolFilter === opt.id
                        ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-white'
                        : 'text-slate-500'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
              <Button size="sm" onClick={() => setShowAddExpensePage(true)}>
                <Plus className="h-3.5 w-3.5" /> Record Expense Voucher
              </Button>
            </div>
          </div>
          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            {expenses
              .filter((ex) => poolFilter === 'all' || resolveExpenseFeePool(ex) === poolFilter)
              .map((ex) => {
              const expPool = resolveExpenseFeePool(ex);
              return (
                <div key={ex.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-xs">
                  <div>
                    <span className="font-mono font-semibold mr-2">{ex.voucherNumber}</span>
                    <span
                      className={`mr-2 rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                        expPool === 'bus'
                          ? 'bg-sky-100 text-sky-900 dark:bg-sky-950/60 dark:text-sky-300'
                          : expPool === 'feeding'
                            ? 'bg-amber-100 text-amber-900 dark:bg-amber-950/60 dark:text-amber-300'
                            : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                      }`}
                    >
                      {expPool === 'bus' ? 'Bus Fund' : expPool === 'feeding' ? 'Feeding Fund' : 'Academic'}
                    </span>
                    <span>{ex.description} ({ex.supplierName})</span>
                  </div>
                  <span className="font-mono font-bold tabular-nums">{formatMoney(ex.amount, school.currency)}</span>
                </div>
              );
            })}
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
