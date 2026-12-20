import type {
  ClassRoom,
  ExpenseRecord,
  FeePool,
  FeeStructure,
  Invoice,
  PaymentRecord,
  School,
  Student,
} from '../types/edugap';
import { getClassDepartment, normalizeDepartmentName } from './departmentUtils';

export interface FeeBillLineItem {
  id: string;
  name: string;
  category: string;
  feePool: FeePool;
  scopeLabel: string;
  billingFrequency: 'term' | 'daily' | 'weekly' | 'one_time';
  termlyAmount: number;
  dailyAmount: number;
  weeklyAmount: number;
  schoolDaysPerWeek: number;
}

export interface SegregatedFundSummary {
  pool: 'bus' | 'feeding';
  label: string;
  applicableItems: FeeBillLineItem[];
  dailyRate: number;
  weeklyRate: number;
  termlyTotal: number;
  totalBilled: number;
  totalPaid: number;
  balanceDue: number;
  invoices: Invoice[];
  payments: PaymentRecord[];
}

export interface StudentFeeBillSummary {
  collectionMode: 'termly' | 'daily' | 'weekly';
  termSchoolDays: number;
  items: FeeBillLineItem[];
  termlySubtotal: number;
  dailySubtotal: number;
  previousTermArrears: number;
  currentTermBilledTotal: number;
  grossPayableTotal: number;
  paidAmount: number;
  netBalanceDue: number;
  dailyPayableRate: number;
  hasConfiguredFeeStructure: boolean;
  currentTermInvoices: Invoice[];
  priorUnpaidInvoices: Invoice[];
  segregatedFunds: {
    bus: SegregatedFundSummary;
    feeding: SegregatedFundSummary;
  };
}

function round2(n: number): number {
  return Math.round((Number.isFinite(n) ? n : 0) * 100) / 100;
}

export function resolveFeePoolFromCategory(category?: string, explicitPool?: string): FeePool {
  if (explicitPool === 'bus' || explicitPool === 'feeding' || explicitPool === 'academic') {
    return explicitPool;
  }
  const cat = String(category || '').trim().toLowerCase();
  if (cat === 'transport' || cat === 'bus' || cat === 'bus fee') return 'bus';
  if (cat === 'feeding' || cat === 'canteen' || cat === 'feeding fee') return 'feeding';
  return 'academic';
}

export function resolveInvoiceFeePool(inv?: Partial<Invoice> | null): FeePool {
  if (!inv) return 'academic';
  if (inv.feePool === 'bus' || inv.feePool === 'feeding' || inv.feePool === 'academic') {
    return inv.feePool;
  }
  const num = String(inv.invoiceNumber || '').toUpperCase();
  if (num.startsWith('BUS-')) return 'bus';
  if (num.startsWith('FEED-')) return 'feeding';
  const items = Array.isArray(inv.items) ? inv.items : [];
  if (items.length > 0) {
    const pools = new Set(
      items.map((it) => {
        if (it.feePool === 'bus' || it.feePool === 'feeding' || it.feePool === 'academic') {
          return it.feePool;
        }
        if (it.category) return resolveFeePoolFromCategory(it.category);
        const lbl = String(it.label || '').toLowerCase();
        if (lbl.includes('bus fee') || lbl.includes('school bus') || lbl.includes('transport fee')) {
          return 'bus';
        }
        if (lbl.includes('feeding fee') || lbl.includes('canteen fee')) {
          return 'feeding';
        }
        return 'academic';
      })
    );
    if (pools.size === 1) {
      return Array.from(pools)[0];
    }
  }
  return 'academic';
}

export function resolvePaymentFeePool(
  pay?: Partial<PaymentRecord> | null,
  invoices?: Invoice[]
): FeePool {
  if (!pay) return 'academic';
  if (pay.feePool === 'bus' || pay.feePool === 'feeding' || pay.feePool === 'academic') {
    return pay.feePool;
  }
  const ref = String(pay.reference || '').toUpperCase();
  if (ref.startsWith('BUS-')) return 'bus';
  if (ref.startsWith('FEED-')) return 'feeding';
  if (pay.invoiceId && invoices?.length) {
    const inv = invoices.find((i) => i.id === pay.invoiceId);
    if (inv) return resolveInvoiceFeePool(inv);
  }
  return 'academic';
}

export function resolveExpenseFeePool(exp?: Partial<ExpenseRecord> | null): FeePool {
  if (!exp) return 'academic';
  if (exp.feePool === 'bus' || exp.feePool === 'feeding' || exp.feePool === 'academic') {
    return exp.feePool;
  }
  const cat = String(exp.category || '').toLowerCase();
  const acct = String(exp.paymentAccount || '').toLowerCase();
  if (acct.includes('1040') || cat.includes('bus') || cat.includes('fuel & transport')) {
    return 'bus';
  }
  if (acct.includes('1050') || cat === 'feeding') {
    return 'feeding';
  }
  return 'academic';
}

export function formatFeeScopeLabel(
  fee: Partial<FeeStructure>,
  classes?: ClassRoom[]
): string {
  const targetIds = Array.from(
    new Set([
      ...(Array.isArray(fee.classIds) ? fee.classIds : []),
      ...(fee.classId ? [fee.classId] : []),
    ].filter(Boolean))
  );
  if (fee.scopeType === 'class' || targetIds.length > 0) {
    if (targetIds.length === 0) return 'Selected Class';
    const names = targetIds.map(
      (cid) => classes?.find((c) => c.id === cid)?.name || cid
    );
    return names.length <= 2
      ? `Class: ${names.join(', ')}`
      : `Classes (${names.length}): ${names.slice(0, 2).join(', ')} +${names.length - 2}`;
  }
  if (fee.scopeType === 'department' || fee.departmentName) {
    return `Dept: ${fee.departmentName || 'Department'}`;
  }
  return 'All Classes';
}

export function doesFeeApplyToStudent(params: {
  fee: FeeStructure;
  student?: Partial<Student> | null;
  school?: Partial<School> | null;
  classes?: ClassRoom[];
}): boolean {
  const { fee, student, school, classes } = params;
  if (!student) return true;

  if (
    fee.boardingStatus &&
    fee.boardingStatus !== 'All' &&
    student.boardingStatus &&
    fee.boardingStatus !== student.boardingStatus
  ) {
    return false;
  }

  const targetClassIds = Array.from(
    new Set([
      ...(Array.isArray(fee.classIds) ? fee.classIds : []),
      ...(fee.classId ? [fee.classId] : []),
    ].filter(Boolean))
  );

  if (fee.scopeType === 'class' || targetClassIds.length > 0) {
    if (!student.classId) return false;
    return targetClassIds.includes(student.classId);
  }

  if (fee.scopeType === 'department' || fee.departmentName) {
    const targetDept = normalizeDepartmentName(fee.departmentName || '');
    if (!targetDept) return true;
    const stuClass = classes?.find((c) => c.id === student.classId);
    if (!stuClass) return false;
    const stuDept = normalizeDepartmentName(getClassDepartment(stuClass, school));
    return stuDept.toLowerCase() === targetDept.toLowerCase();
  }

  return true;
}

export function resolveSchoolFeeSettings(school?: Partial<School> | null): {
  collectionMode: 'termly' | 'daily' | 'weekly';
  termSchoolDays: number;
} {
  const rawMode = school?.feeCollectionMode;
  const fallbackCadence = school?.defaultBillingCadence;
  const collectionMode: 'termly' | 'daily' | 'weekly' =
    rawMode === 'daily' || rawMode === 'weekly' || rawMode === 'termly'
      ? rawMode
      : fallbackCadence === 'daily'
        ? 'daily'
        : fallbackCadence === 'weekly'
          ? 'weekly'
          : 'termly';

  const rawDays = Number(school?.termSchoolDays || 60);
  const termSchoolDays =
    Number.isFinite(rawDays) && rawDays >= 1 && rawDays <= 250 ? Math.round(rawDays) : 60;

  return { collectionMode, termSchoolDays };
}

function mapFeeStructureToLineItem(
  f: FeeStructure,
  termSchoolDays: number,
  classes?: ClassRoom[]
): FeeBillLineItem {
  const rawAmt = round2(Number(f.amount || 0));
  const freq = (f.billingFrequency || 'term') as 'term' | 'daily' | 'weekly' | 'one_time';
  const dpw = Math.min(7, Math.max(1, Number(f.schoolDaysPerWeek || 5)));
  const pool = resolveFeePoolFromCategory(f.category, f.feePool);
  const scopeLabel = formatFeeScopeLabel(f, classes);

  if (freq === 'daily') {
    return {
      id: f.id,
      name: f.name,
      category: f.category,
      feePool: pool,
      scopeLabel,
      billingFrequency: freq,
      dailyAmount: rawAmt,
      weeklyAmount: round2(rawAmt * dpw),
      termlyAmount: round2(rawAmt * termSchoolDays),
      schoolDaysPerWeek: dpw,
    };
  }
  if (freq === 'weekly') {
    const daily = round2(rawAmt / dpw);
    return {
      id: f.id,
      name: f.name,
      category: f.category,
      feePool: pool,
      scopeLabel,
      billingFrequency: freq,
      dailyAmount: daily,
      weeklyAmount: rawAmt,
      termlyAmount: round2(daily * termSchoolDays),
      schoolDaysPerWeek: dpw,
    };
  }
  const daily = round2(rawAmt / termSchoolDays);
  return {
    id: f.id,
    name: f.name,
    category: f.category,
    feePool: pool,
    scopeLabel,
    billingFrequency: freq,
    termlyAmount: rawAmt,
    dailyAmount: daily,
    weeklyAmount: round2(daily * dpw),
    schoolDaysPerWeek: dpw,
  };
}

export function computeApplicableFeeItems(params: {
  school?: Partial<School> | null;
  feeStructures?: FeeStructure[];
  student?: Partial<Student> | null;
  classes?: ClassRoom[];
  currentTermId?: string;
  feePoolFilter?: FeePool | 'all';
}): {
  collectionMode: 'termly' | 'daily' | 'weekly';
  termSchoolDays: number;
  items: FeeBillLineItem[];
  busItems: FeeBillLineItem[];
  feedingItems: FeeBillLineItem[];
  termlySubtotal: number;
  dailySubtotal: number;
  dailyPayableRate: number;
} {
  const { collectionMode, termSchoolDays } = resolveSchoolFeeSettings(params.school);
  const allFees = params.feeStructures || [];
  const stu = params.student;
  const currentTermId = (params.currentTermId || params.school?.activeTermId || '').trim();
  const poolFilter = params.feePoolFilter || 'academic';

  const byScopeAndTerm = allFees.filter((f) => {
    if (Number(f.amount || 0) <= 0) return false;
    if (!doesFeeApplyToStudent({ fee: f, student: stu, school: params.school, classes: params.classes })) {
      return false;
    }
    if (currentTermId && f.termId && f.termId !== currentTermId) {
      return false;
    }
    return true;
  });

  const effectiveFees =
    byScopeAndTerm.length > 0
      ? byScopeAndTerm
      : allFees.filter((f) => {
          if (Number(f.amount || 0) <= 0) return false;
          return doesFeeApplyToStudent({ fee: f, student: stu, school: params.school, classes: params.classes });
        });

  const mappedAll = effectiveFees.map((f) => mapFeeStructureToLineItem(f, termSchoolDays, params.classes));

  const items =
    poolFilter === 'all'
      ? mappedAll
      : mappedAll.filter((it) => it.feePool === poolFilter);
  const busItems = mappedAll.filter((it) => it.feePool === 'bus');
  const feedingItems = mappedAll.filter((it) => it.feePool === 'feeding');

  const termlySubtotal = round2(items.reduce((sum, item) => sum + item.termlyAmount, 0));
  const dailyPayableRate = round2(termlySubtotal / termSchoolDays);
  const dailySubtotal = round2(items.reduce((sum, item) => sum + item.dailyAmount, 0));

  return {
    collectionMode,
    termSchoolDays,
    items,
    busItems,
    feedingItems,
    termlySubtotal,
    dailySubtotal,
    dailyPayableRate,
  };
}

function buildSegregatedFundSummary(params: {
  pool: 'bus' | 'feeding';
  label: string;
  applicableItems: FeeBillLineItem[];
  stuInvoices: Invoice[];
  stuPayments: PaymentRecord[];
  allInvoices: Invoice[];
}): SegregatedFundSummary {
  const poolInvoices = params.stuInvoices.filter((inv) => resolveInvoiceFeePool(inv) === params.pool);
  const poolPayments = params.stuPayments.filter(
    (p) => resolvePaymentFeePool(p, params.allInvoices) === params.pool
  );
  const dailyRate = round2(params.applicableItems.reduce((s, it) => s + it.dailyAmount, 0));
  const weeklyRate = round2(params.applicableItems.reduce((s, it) => s + it.weeklyAmount, 0));
  const termlyTotal = round2(params.applicableItems.reduce((s, it) => s + it.termlyAmount, 0));
  const totalBilled = round2(poolInvoices.reduce((s, inv) => s + Math.max(0, Number(inv.totalAmount || 0)), 0));
  const totalPaid = round2(
    Math.max(
      poolInvoices.reduce((s, inv) => s + Math.max(0, Number(inv.paidAmount || 0)), 0),
      poolPayments
        .filter((p) => p.status === 'verified')
        .reduce((s, p) => s + Math.max(0, Number(p.amount || 0)), 0)
    )
  );
  const balanceDue = round2(
    poolInvoices.reduce((s, inv) => s + Math.max(0, Number(inv.balance || 0)), 0)
  );

  return {
    pool: params.pool,
    label: params.label,
    applicableItems: params.applicableItems,
    dailyRate,
    weeklyRate,
    termlyTotal,
    totalBilled,
    totalPaid,
    balanceDue,
    invoices: poolInvoices,
    payments: poolPayments,
  };
}

export function computeStudentFeeBillSummary(params: {
  school?: Partial<School> | null;
  student: Partial<Student> & { id: string };
  feeStructures?: FeeStructure[];
  invoices?: Invoice[];
  payments?: PaymentRecord[];
  classes?: ClassRoom[];
  currentTermId?: string;
  currentAcademicYearId?: string;
}): StudentFeeBillSummary {
  const currentTermId = (params.currentTermId || params.school?.activeTermId || '').trim();
  const currentAcademicYearId = (
    params.currentAcademicYearId ||
    params.school?.activeAcademicYearId ||
    ''
  ).trim();

  const {
    collectionMode,
    termSchoolDays,
    items,
    busItems,
    feedingItems,
    termlySubtotal,
    dailySubtotal,
    dailyPayableRate,
  } = computeApplicableFeeItems({
    school: params.school,
    feeStructures: params.feeStructures,
    student: params.student,
    classes: params.classes,
    currentTermId,
    feePoolFilter: 'academic',
  });

  const allInvoices = params.invoices || [];
  const stuAllInvoices = allInvoices.filter((inv) => inv.studentId === params.student.id);
  const stuAllPayments = (params.payments || []).filter((p) => p.studentId === params.student.id);

  // Main School Fees bill uses strictly 'academic' pool invoices/payments
  // so Bus Fees and Feeding Fees remain completely separate.
  const stuInvoices = stuAllInvoices.filter((inv) => resolveInvoiceFeePool(inv) === 'academic');

  const isPriorTermInvoice = (inv: Invoice): boolean => {
    if (currentTermId && inv.termId && inv.termId !== currentTermId) return true;
    if (currentAcademicYearId && inv.academicYearId && inv.academicYearId !== currentAcademicYearId) {
      return true;
    }
    return false;
  };

  const priorUnpaidInvoices = stuInvoices.filter(
    (inv) => isPriorTermInvoice(inv) && Number(inv.balance || 0) > 0
  );
  const currentTermInvoices = stuInvoices.filter((inv) => !isPriorTermInvoice(inv));

  const previousTermArrears = round2(
    priorUnpaidInvoices.reduce((sum, inv) => sum + Math.max(0, Number(inv.balance || 0)), 0)
  );

  const currentTermlyInvoice = currentTermInvoices.find(
    (inv) => inv.billingMode !== 'daily' && inv.billingMode !== 'weekly'
  );
  const currentInvoicesTotalBilled = round2(
    currentTermInvoices.reduce((sum, inv) => sum + Math.max(0, Number(inv.totalAmount || 0)), 0)
  );

  const currentTermBilledTotal = currentTermlyInvoice
    ? round2(Number(currentTermlyInvoice.totalAmount || 0))
    : termlySubtotal > 0
      ? termlySubtotal
      : currentInvoicesTotalBilled;

  const grossPayableTotal = round2(currentTermBilledTotal + previousTermArrears);

  const invoicePaidSum = round2(
    currentTermInvoices.reduce((sum, inv) => sum + Math.max(0, Number(inv.paidAmount || 0)), 0)
  );

  const currentInvIds = new Set(currentTermInvoices.map((i) => i.id));
  const priorInvIds = new Set(priorUnpaidInvoices.map((i) => i.id));
  const verifiedCurrentPaySum = round2(
    stuAllPayments
      .filter(
        (p) =>
          p.status === 'verified' &&
          resolvePaymentFeePool(p, allInvoices) === 'academic' &&
          !priorInvIds.has(p.invoiceId) &&
          (currentInvIds.has(p.invoiceId) || currentTermInvoices.length === 0)
      )
      .reduce((sum, p) => sum + Math.max(0, Number(p.amount || 0)), 0)
  );

  const paidAmount = Math.max(invoicePaidSum, verifiedCurrentPaySum);
  const netBalanceDue = round2(Math.max(0, grossPayableTotal - paidAmount));

  return {
    collectionMode,
    termSchoolDays,
    items,
    termlySubtotal,
    dailySubtotal,
    previousTermArrears,
    currentTermBilledTotal,
    grossPayableTotal,
    paidAmount,
    netBalanceDue,
    dailyPayableRate,
    hasConfiguredFeeStructure: items.length > 0,
    currentTermInvoices,
    priorUnpaidInvoices,
    segregatedFunds: {
      bus: buildSegregatedFundSummary({
        pool: 'bus',
        label: 'Bus Fee Fund (Segregated)',
        applicableItems: busItems,
        stuInvoices: stuAllInvoices,
        stuPayments: stuAllPayments,
        allInvoices,
      }),
      feeding: buildSegregatedFundSummary({
        pool: 'feeding',
        label: 'Feeding Fee Fund (Segregated)',
        applicableItems: feedingItems,
        stuInvoices: stuAllInvoices,
        stuPayments: stuAllPayments,
        allInvoices,
      }),
    },
  };
}
