import React, { useEffect, useState } from 'react';
import {
  Check,
  FileDown,
  FileSpreadsheet,
  FileText,
  GraduationCap,
  IdCard,
  Palette,
  Receipt,
  RotateCcw,
  Save,
} from 'lucide-react';
import type {
  Exam,
  FinancialTemplateConfig,
  FinancialTemplateId,
  IdCardTemplateConfig,
  IdCardTemplateId,
  ReportCardTemplateConfig,
  ReportCardTemplateId,
  School,
  Student,
  StudentMark,
  Subject,
} from '../types/edugap';
import { logAuditEvent, updateSchoolProfile } from '../services/edugapService';
import {
  DEFAULT_REPORT_CARD_PALETTE,
  getContrastTextColor,
  getReportCardPalette,
  REPORT_CARD_COLOR_PRESETS,
} from '../lib/reportCardTheme';
import {
  FINANCIAL_COLOR_PRESETS,
  FINANCIAL_TEMPLATES,
  getFinancialConfig,
  getFinancialTemplateId,
  getIdCardConfig,
  getIdCardTemplateId,
  getReportCardConfig,
  getReportCardTemplateId,
  ID_CARD_COLOR_PRESETS,
  ID_CARD_TEMPLATES,
  REPORT_CARD_TEMPLATES,
} from '../lib/documentTemplates';
import {
  downloadReportCardPdf,
  downloadSampleFinancialPdf,
  downloadSampleReceiptPdf,
  downloadSampleStatementPdf,
  downloadStudentIdCardPdf,
} from '../lib/pdfService';
import { formatMoney } from '../lib/utils';
import { computeStudentFeeBillSummary } from '../lib/feeScheduleUtils';
import { Button, Card, Input, Select, Textarea } from './ui/Primitives';
import { ReportCardSheet } from './modals/ReportCardPreviewModal';
import { StudentIdCardVisual } from './modals/StudentIdCardModal';

interface DocumentTemplateStudioProps {
  school: School;
  actorUid: string;
  actorEmail: string;
  initialTab?: 'report_card' | 'id_card' | 'financial';
  onSaved?: (msg: string) => void;
  onSchoolUpdated?: (updated: School) => void;
}

const PREVIEW_STUDENT: Student = {
  id: 'preview_stu',
  schoolId: 'preview',
  studentIdCode: 'STU-2026-001',
  firstName: 'Ama',
  lastName: 'Mensah',
  gender: 'Female',
  dateOfBirth: '2012-05-14',
  admissionDate: '2024-09-02',
  classId: 'preview_cls',
  classArm: 'A',
  boardingStatus: 'Day',
  studentCategory: 'Regular',
  guardianName: 'Kwame Mensah',
  guardianPhone: '0240000000',
  guardianRelationship: 'Father',
  emergencyContactName: 'Kwame Mensah',
  emergencyContactPhone: '0240000000',
  address: 'School Campus',
  nationality: 'Ghanaian',
  status: 'active',
  academicHistory: [],
  createdAt: '',
};

const PREVIEW_EXAM: Exam = {
  id: 'preview_exam',
  schoolId: 'preview',
  title: 'End of Term Examination',
  academicYearId: 'ay1',
  termId: 't1',
  startDate: '2026-07-10',
  endDate: '2026-07-20',
  status: 'published',
  showPosition: true,
};

const PREVIEW_SUBJECTS: Subject[] = [
  { id: 'sub1', schoolId: 'preview', code: 'ENG', name: 'English Language', department: 'Languages', isCore: true },
  { id: 'sub2', schoolId: 'preview', code: 'MTH', name: 'Mathematics', department: 'Sciences', isCore: true },
  { id: 'sub3', schoolId: 'preview', code: 'SCI', name: 'Integrated Science', department: 'Sciences', isCore: true },
  { id: 'sub4', schoolId: 'preview', code: 'ICT', name: 'Computing & ICT', department: 'Technology', isCore: false },
];

export const DocumentTemplateStudio: React.FC<DocumentTemplateStudioProps> = ({
  school,
  actorUid,
  actorEmail,
  initialTab = 'report_card',
  onSaved,
  onSchoolUpdated,
}) => {
  const [studioTab, setStudioTab] = useState<'financial' | 'report_card' | 'id_card'>(initialTab);
  const [finPreviewKind, setFinPreviewKind] = useState<'receipt' | 'invoice' | 'statement'>('receipt');
  const [saving, setSaving] = useState(false);
  const [downloadingSample, setDownloadingSample] = useState(false);
  const [savedNotice, setSavedNotice] = useState('');

  // Report Card state
  const initPalette = getReportCardPalette(school);
  const [rcTemplate, setRcTemplate] = useState<ReportCardTemplateId>(getReportCardTemplateId(school));
  const [rcConfig, setRcConfig] = useState<ReportCardTemplateConfig>(getReportCardConfig(school));
  const [primary, setPrimary] = useState(initPalette.primary);
  const [secondary, setSecondary] = useState(initPalette.secondary);
  const [surface, setSurface] = useState(initPalette.surface);
  const [textColor, setTextColor] = useState(initPalette.text);

  // ID Card state
  const [idTemplate, setIdTemplate] = useState<IdCardTemplateId>(getIdCardTemplateId(school));
  const [idConfig, setIdConfig] = useState<IdCardTemplateConfig>(getIdCardConfig(school));

  // Financial Records / Receipts & Reports Sheet state
  const [finTemplate, setFinTemplate] = useState<FinancialTemplateId>(getFinancialTemplateId(school));
  const [finConfig, setFinConfig] = useState<FinancialTemplateConfig>(getFinancialConfig(school));

  useEffect(() => {
    const p = getReportCardPalette(school);
    setPrimary(p.primary);
    setSecondary(p.secondary);
    setSurface(p.surface);
    setTextColor(p.text);
    setRcTemplate(getReportCardTemplateId(school));
    setRcConfig(getReportCardConfig(school));
    setIdTemplate(getIdCardTemplateId(school));
    setIdConfig(getIdCardConfig(school));
    setFinTemplate(getFinancialTemplateId(school));
    setFinConfig(getFinancialConfig(school));
  }, [
    school.id,
    school.reportCardPrimaryColor,
    school.reportCardSecondaryColor,
    school.reportCardSurfaceColor,
    school.reportCardTextColor,
    school.reportCardTemplate,
    school.idCardTemplate,
    school.financialTemplate,
  ]);

  const previewSchool: School = {
    ...school,
    reportCardPrimaryColor: primary,
    reportCardSecondaryColor: secondary,
    reportCardSurfaceColor: surface,
    reportCardTextColor: textColor,
    reportCardTemplate: rcTemplate,
    reportCardConfig: rcConfig,
    idCardTemplate: idTemplate,
    idCardConfig: idConfig,
    financialTemplate: finTemplate,
    financialConfig: finConfig,
  };

  const comps = school.assessmentComponents?.length
    ? school.assessmentComponents
    : [
        { id: 'c1', name: 'Class', weight: 30 },
        { id: 'c2', name: 'Exam', weight: 70 },
      ];

  const sampleMarks: StudentMark[] = PREVIEW_SUBJECTS.map((sub, i) => {
    const compScores: Record<string, number> = {};
    let total = 0;
    comps.forEach((c) => {
      const val = Math.round(c.weight * (0.88 - i * 0.04));
      compScores[c.id] = val;
      total += val;
    });
    const band =
      school.gradingScale?.find((g) => total >= g.minScore && total <= g.maxScore) ||
      school.gradingScale?.[0] || { grade: 'A1', remark: 'Excellent' };
    return {
      id: `pm_${i}`,
      schoolId: school.id,
      examId: 'preview_exam',
      studentId: 'preview_stu',
      classId: 'preview_cls',
      subjectId: sub.id,
      componentScores: compScores,
      totalScore: total,
      grade: band.grade,
      remark: band.remark,
    };
  });

  const sampleFeeBill = computeStudentFeeBillSummary({
    school: previewSchool,
    student: PREVIEW_STUDENT,
    feeStructures: [
      {
        id: 'pf1',
        schoolId: school.id,
        name: 'Tuition & Academic User Fee',
        category: 'Tuition',
        termId: 't1',
        boardingStatus: 'All',
        billingFrequency: 'term',
        amount: 900,
      },
      {
        id: 'pf2',
        schoolId: school.id,
        name: 'Feeding & Lunch Plan',
        category: 'Feeding',
        termId: 't1',
        boardingStatus: 'All',
        billingFrequency: 'term',
        amount: 300,
      },
    ],
    invoices: [
      {
        id: 'prev_inv',
        schoolId: school.id,
        invoiceNumber: 'INV-PREV-001',
        studentId: PREVIEW_STUDENT.id,
        academicYearId: 'ay_prev',
        termId: 't_prev',
        items: [{ label: 'Prior Term Balance', amount: 150 }],
        subtotal: 150,
        discount: 0,
        scholarship: 0,
        totalAmount: 150,
        paidAmount: 0,
        balance: 150,
        status: 'partial',
        dueDate: '2026-04-01',
        createdAt: '',
      },
    ],
    currentTermId: 't1',
    currentAcademicYearId: 'ay1',
  });

  const handleSaveAll = async () => {
    setSaving(true);
    setSavedNotice('');
    try {
      await updateSchoolProfile(school.id, {
        reportCardPrimaryColor: primary,
        reportCardSecondaryColor: secondary,
        reportCardSurfaceColor: surface,
        reportCardTextColor: textColor,
        reportCardTemplate: rcTemplate,
        reportCardConfig: rcConfig,
        idCardTemplate: idTemplate,
        idCardConfig: idConfig,
        financialTemplate: finTemplate,
        financialConfig: finConfig,
      });
      await logAuditEvent(
        school.id,
        actorUid,
        actorEmail,
        'DOCUMENT_TEMPLATES_UPDATED',
        'schools',
        school.id,
        `Updated document templates (Report: ${rcTemplate}, ID: ${idTemplate}, Financial: ${finTemplate})`
      );
      onSchoolUpdated?.(previewSchool);
      const msg =
        'Design saved! Your custom colors and layout apply to all downloaded Receipts, Financial Reports, Report Cards, and Student ID Cards.';
      setSavedNotice(msg);
      onSaved?.(msg);
    } finally {
      setSaving(false);
    }
  };

  const handleResetActiveTab = () => {
    setSavedNotice('');
    if (studioTab === 'report_card') {
      setPrimary(DEFAULT_REPORT_CARD_PALETTE.primary);
      setSecondary(DEFAULT_REPORT_CARD_PALETTE.secondary);
      setSurface(DEFAULT_REPORT_CARD_PALETTE.surface);
      setTextColor(DEFAULT_REPORT_CARD_PALETTE.text);
      setRcTemplate('pill_grid');
      setRcConfig(getReportCardConfig(null));
    } else if (studioTab === 'id_card') {
      setIdTemplate('classic_crest');
      setIdConfig(getIdCardConfig({ primaryColor: school.primaryColor, accentColor: school.accentColor }));
    } else {
      setFinTemplate('emerald_official');
      setFinConfig(
        getFinancialConfig({
          name: school.name,
          primaryColor: school.primaryColor,
          accentColor: school.accentColor,
          momoMerchantCode: school.momoMerchantCode,
        })
      );
    }
  };

  // Resolved financial preview palette (respecting monochrome override)
  const finPrimary = finTemplate === 'minimal_monochrome' ? '#1E293B' : finConfig.primaryColor;
  const finAccent = finTemplate === 'minimal_monochrome' ? '#64748B' : finConfig.accentColor;
  const finSurface = finTemplate === 'minimal_monochrome' ? '#FFFFFF' : finConfig.surfaceColor;
  const finInk = finTemplate === 'minimal_monochrome' ? '#0F172A' : finConfig.textColor || '#0F172A';
  const finHeaderFg = getContrastTextColor(finPrimary);
  const finCentered = finConfig.headerLayout === 'centered';
  const finTableGrid = finTemplate === 'minimal_monochrome' || finConfig.tableStyle === 'grid';
  const finTableBordered = finConfig.tableStyle === 'bordered';
  const finWmOpacity = finConfig.watermarkOpacity ?? 0.07;

  const activeFinDocTitle =
    finPreviewKind === 'receipt'
      ? (finConfig.receiptTitleText || 'OFFICIAL PAYMENT RECEIPT').toUpperCase()
      : finPreviewKind === 'statement'
        ? (finConfig.statementTitleText || 'FINANCIAL REPORT SHEET').toUpperCase()
        : 'STUDENT FEE INVOICE';

  const activeFinDocRef =
    finPreviewKind === 'receipt'
      ? `RCP-${school.schoolCode}-2026-084`
      : finPreviewKind === 'statement'
        ? `Issued ${new Date().toISOString().slice(0, 10)}`
        : `INV-${school.schoolCode}-2026-001`;

  return (
    <Card className="p-4 sm:p-6 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4 dark:border-slate-800">
        <div>
          <h2 className="font-display text-lg font-bold flex items-center gap-2">
            <Palette className="h-4 w-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
            <span>Receipts, Report Sheets &amp; Document Designer</span>
          </h2>
          <p className="text-xs text-slate-500">
            Customize colors, headers, table layouts, watermarks, stamps, and signatory labels for all Receipts, Financial Reports, Academic Report Cards, and ID Cards.
          </p>
        </div>

        <div className="flex flex-wrap gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-900">
          {[
            { id: 'financial', label: 'Receipts & Reports Sheet', icon: Receipt },
            { id: 'report_card', label: 'Academic Report Cards', icon: FileText },
            { id: 'id_card', label: 'Student ID Cards', icon: IdCard },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setStudioTab(t.id as typeof studioTab)}
              className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium cursor-pointer whitespace-nowrap shrink-0 ${
                studioTab === t.id
                  ? 'bg-white text-emerald-950 shadow-xs dark:bg-slate-800 dark:text-white'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              <t.icon className="h-3.5 w-3.5" />
              <span>{t.label}</span>
            </button>
          ))}
        </div>
      </div>

      {/* TAB 1: RECEIPTS & FINANCIAL REPORT SHEETS */}
      {studioTab === 'financial' && (
        <div className="space-y-6">
          {/* Step 1: Template Selection */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                1. Choose Receipt &amp; Financial Report Sheet Layout
              </span>
              <Button type="button" size="sm" variant="outline" onClick={handleResetActiveTab}>
                <RotateCcw className="h-3.5 w-3.5" /> Reset Tab Defaults
              </Button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {FINANCIAL_TEMPLATES.map((tpl) => {
                const active = finTemplate === tpl.id;
                return (
                  <button
                    key={tpl.id}
                    type="button"
                    onClick={() => {
                      setFinTemplate(tpl.id);
                      setSavedNotice('');
                    }}
                    className={`text-left rounded-xl border p-3.5 transition-colors cursor-pointer space-y-1 ${
                      active
                        ? 'border-emerald-700 bg-emerald-50/70 dark:border-emerald-500 dark:bg-emerald-950/40'
                        : 'border-slate-200 bg-white hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:hover:bg-slate-800/40'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold">{tpl.name}</span>
                      {active && <Check className="h-3.5 w-3.5 text-emerald-700 dark:text-emerald-400 shrink-0" />}
                    </div>
                    <p className="text-[11px] text-slate-500 leading-snug">{tpl.description}</p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Step 2: Color Studio */}
          <div className="space-y-3">
            <span className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
              2. Pick Color Palette &amp; Ink Colors
            </span>
            <div className="flex flex-wrap gap-2">
              {FINANCIAL_COLOR_PRESETS.map((preset) => {
                const selected =
                  preset.primaryColor.toUpperCase() === finConfig.primaryColor.toUpperCase() &&
                  preset.accentColor.toUpperCase() === finConfig.accentColor.toUpperCase();
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => {
                      setFinConfig({
                        ...finConfig,
                        primaryColor: preset.primaryColor,
                        accentColor: preset.accentColor,
                        surfaceColor: preset.surfaceColor,
                        textColor: preset.textColor,
                      });
                      setSavedNotice('');
                    }}
                    className={`inline-flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-xs font-medium cursor-pointer ${
                      selected
                        ? 'border-emerald-700 bg-emerald-50 text-emerald-950 dark:border-emerald-500 dark:bg-emerald-950/40 dark:text-emerald-100'
                        : 'border-slate-200 bg-white hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900'
                    }`}
                  >
                    <span className="flex items-center -space-x-1">
                      <span className="h-3.5 w-3.5 rounded-full border border-white" style={{ backgroundColor: preset.primaryColor }} />
                      <span className="h-3.5 w-3.5 rounded-full border border-white" style={{ backgroundColor: preset.accentColor }} />
                    </span>
                    <span>{preset.name}</span>
                  </button>
                );
              })}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {[
                { label: 'Header & Table Fill', key: 'primaryColor' as const, fallback: '#064E3B' },
                { label: 'Accent Stripe & Seal', key: 'accentColor' as const, fallback: '#D97706' },
                { label: 'Paper / Sheet Background', key: 'surfaceColor' as const, fallback: '#FFFFFF' },
                { label: 'Body Text Ink', key: 'textColor' as const, fallback: '#0F172A' },
              ].map((ctrl) => {
                const val = finConfig[ctrl.key] || ctrl.fallback;
                return (
                  <div key={ctrl.key} className="space-y-1">
                    <label className="block text-[11px] font-medium text-slate-500">{ctrl.label}</label>
                    <div className="flex items-center gap-2">
                      <input
                        type="color"
                        aria-label={ctrl.label}
                        value={val}
                        onChange={(e) => {
                          setFinConfig({ ...finConfig, [ctrl.key]: e.target.value.toUpperCase() });
                          setSavedNotice('');
                        }}
                        className="h-9 w-11 shrink-0 cursor-pointer rounded-md border border-slate-200 bg-white p-0.5 dark:border-slate-700 dark:bg-slate-900"
                      />
                      <Input
                        value={val}
                        maxLength={7}
                        onChange={(e) => {
                          setFinConfig({ ...finConfig, [ctrl.key]: e.target.value.toUpperCase() });
                          setSavedNotice('');
                        }}
                        className="h-9 font-mono text-xs uppercase"
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Step 3: Layout, Headings, Stamps & Table Structure */}
          <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/60 p-4 dark:border-slate-800 dark:bg-slate-950/40 text-xs">
            <span className="block font-semibold text-slate-700 dark:text-slate-200">
              3. Configure Titles, Table Style, Watermark &amp; Signatories
            </span>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div>
                <label className="block font-medium mb-1">Receipt Sheet Heading</label>
                <Input
                  value={finConfig.receiptTitleText || 'OFFICIAL PAYMENT RECEIPT'}
                  onChange={(e) => setFinConfig({ ...finConfig, receiptTitleText: e.target.value })}
                  placeholder="OFFICIAL PAYMENT RECEIPT"
                />
              </div>
              <div>
                <label className="block font-medium mb-1">Financial Report Heading</label>
                <Input
                  value={finConfig.statementTitleText || 'FINANCIAL REPORT SHEET'}
                  onChange={(e) => setFinConfig({ ...finConfig, statementTitleText: e.target.value })}
                  placeholder="FINANCIAL REPORT SHEET"
                />
              </div>
              <div>
                <label className="block font-medium mb-1">Header Alignment</label>
                <Select
                  value={finConfig.headerLayout || 'split'}
                  onChange={(e) => setFinConfig({ ...finConfig, headerLayout: e.target.value as 'split' | 'centered' })}
                >
                  <option value="split">Split (Logo Left · Doc Title Right)</option>
                  <option value="centered">Centered School Crest Header</option>
                </Select>
              </div>
              <div>
                <label className="block font-medium mb-1">Table Row Styling</label>
                <Select
                  value={finConfig.tableStyle || 'striped'}
                  onChange={(e) => setFinConfig({ ...finConfig, tableStyle: e.target.value as 'striped' | 'grid' | 'bordered' })}
                >
                  <option value="striped">Alternating Striped Rows</option>
                  <option value="grid">Full Ledger Grid Borders</option>
                  <option value="bordered">Minimal Clean Lines</option>
                </Select>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-1">
              <div className="space-y-2">
                <label className="block font-medium">
                  Watermark Opacity ({Math.round(finWmOpacity * 100)}%)
                </label>
                <input
                  type="range"
                  min={0.03}
                  max={0.22}
                  step={0.01}
                  value={finWmOpacity}
                  onChange={(e) => setFinConfig({ ...finConfig, watermarkOpacity: Number(e.target.value) })}
                  className="w-full accent-emerald-700"
                />
                <div className="grid grid-cols-2 gap-2 pt-1">
                  {[
                    { key: 'showLogoWatermark', label: 'Logo Watermark' },
                    { key: 'showOfficialStamp', label: 'Verified Stamp' },
                    { key: 'showSignatureBlocks', label: 'Signature Lines' },
                    { key: 'showPaymentInstructions', label: 'Payment Info Box' },
                  ].map((t) => (
                    <label key={t.key} className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(finConfig[t.key as keyof FinancialTemplateConfig])}
                        onChange={(e) => setFinConfig({ ...finConfig, [t.key]: e.target.checked })}
                      />
                      <span>{t.label}</span>
                    </label>
                  ))}
                </div>
              </div>

              <div className="space-y-2.5">
                <div>
                  <label className="block font-medium mb-1">Left Signatory (Bursar Title)</label>
                  <Input
                    value={finConfig.bursarTitle}
                    onChange={(e) => setFinConfig({ ...finConfig, bursarTitle: e.target.value })}
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1">Right Signatory / Stamp Label</label>
                  <Input
                    value={finConfig.receiverStampLabel || 'Authorized Stamp & Receiver'}
                    onChange={(e) => setFinConfig({ ...finConfig, receiverStampLabel: e.target.value })}
                  />
                </div>
              </div>

              <div className="space-y-2.5">
                <div>
                  <label className="block font-medium mb-1">Document Footer Note</label>
                  <Input
                    value={finConfig.footerNote}
                    onChange={(e) => setFinConfig({ ...finConfig, footerNote: e.target.value })}
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1">Payment Instructions (Invoices &amp; Bills)</label>
                  <Textarea
                    className="min-h-[60px]"
                    value={finConfig.paymentInstructionsText}
                    onChange={(e) => setFinConfig({ ...finConfig, paymentInstructionsText: e.target.value })}
                  />
                </div>
              </div>
            </div>
          </div>

          {/* Step 4: Live Interactive Preview Switcher & Canvas */}
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                4. Live Sheet Preview (Exactly How Your Printed/Downloaded PDF Will Look)
              </span>
              <div className="flex flex-wrap gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-900">
                {[
                  { id: 'receipt', label: 'Payment Receipt', icon: Receipt },
                  { id: 'invoice', label: 'Fee Invoice', icon: FileText },
                  { id: 'statement', label: 'Financial Report Sheet', icon: FileSpreadsheet },
                ].map((kind) => (
                  <button
                    key={kind.id}
                    type="button"
                    onClick={() => setFinPreviewKind(kind.id as typeof finPreviewKind)}
                    className={`flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium cursor-pointer whitespace-nowrap ${
                      finPreviewKind === kind.id
                        ? 'bg-white text-emerald-950 shadow-xs dark:bg-slate-800 dark:text-white'
                        : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    <kind.icon className="h-3.5 w-3.5" />
                    <span>{kind.label}</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="overflow-x-auto max-w-full">
              <div
                className={`relative min-w-[560px] overflow-hidden rounded-xl border p-5 sm:p-6 text-xs shadow-xs ${
                  finTemplate === 'bordered_voucher' ? 'border-2' : ''
                }`}
                style={{
                  backgroundColor: finSurface,
                  borderColor: finPrimary,
                  color: finInk,
                  boxShadow:
                    finTemplate === 'bordered_voucher'
                      ? `inset 0 0 0 3px ${finSurface}, inset 0 0 0 4.5px ${finAccent}`
                      : undefined,
                }}
              >
                {finTemplate === 'corporate_blue' && (
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-y-0 left-0 w-1.5"
                    style={{ backgroundColor: finPrimary }}
                  />
                )}

                {finConfig.showLogoWatermark && (
                  <div
                    aria-hidden="true"
                    className="pointer-events-none select-none absolute inset-0 z-0 flex items-center justify-center p-10"
                  >
                    {school.logoUrl ? (
                      <img
                        src={school.logoUrl}
                        alt=""
                        referrerPolicy="no-referrer"
                        className="w-40 h-40 object-contain"
                        style={{ opacity: finWmOpacity }}
                      />
                    ) : (
                      <div
                        className="flex h-36 w-36 items-center justify-center rounded-full border-4 font-display text-2xl font-extrabold"
                        style={{ borderColor: finPrimary, color: finPrimary, opacity: finWmOpacity }}
                      >
                        {school.schoolCode}
                      </div>
                    )}
                  </div>
                )}

                <div className="relative z-10 space-y-4">
                  {/* Masthead */}
                  <div
                    className={`rounded-lg px-4 py-3 ${
                      finCentered
                        ? 'flex flex-col items-center text-center gap-1.5'
                        : 'flex flex-wrap items-center justify-between gap-3'
                    }`}
                    style={
                      finTemplate === 'emerald_official'
                        ? {
                            backgroundColor: finPrimary,
                            color: finHeaderFg,
                            borderBottom: `3px solid ${finAccent}`,
                          }
                        : finTemplate === 'minimal_monochrome'
                          ? { borderBottom: '3px double #0F172A' }
                          : { borderBottom: `2px solid ${finAccent}` }
                    }
                  >
                    <div className={`flex items-center gap-2.5 ${finCentered ? 'flex-col' : ''}`}>
                      {school.logoUrl ? (
                        <img
                          src={school.logoUrl}
                          alt={school.name}
                          referrerPolicy="no-referrer"
                          className="h-10 w-10 rounded bg-white p-0.5 object-contain shrink-0"
                        />
                      ) : (
                        <GraduationCap className="h-8 w-8 shrink-0" />
                      )}
                      <div>
                        <div className="font-display font-extrabold text-sm uppercase">{school.name}</div>
                        <div className="text-[11px] opacity-80">
                          {school.address || school.town}, {school.country} · Tel: {school.phone} · {school.schoolCode}
                        </div>
                      </div>
                    </div>

                    <div
                      className={finCentered ? 'text-center pt-1' : 'text-right'}
                      style={
                        finTemplate === 'bordered_voucher'
                          ? {
                              backgroundColor: finPrimary,
                              color: finHeaderFg,
                              padding: '6px 12px',
                              borderRadius: '6px',
                            }
                          : undefined
                      }
                    >
                      <div
                        className="font-display font-bold text-sm"
                        style={finTemplate === 'corporate_blue' ? { color: finAccent } : undefined}
                      >
                        {activeFinDocTitle}
                      </div>
                      <div className="font-mono text-[11px] opacity-80">{activeFinDocRef}</div>
                    </div>
                  </div>

                  {/* Metadata Block depending on Receipt vs Invoice vs Report Sheet */}
                  {finPreviewKind === 'receipt' && (
                    <div className="grid grid-cols-2 gap-x-6 gap-y-1 text-[11px] px-1">
                      <div><strong>Receipt Ref:</strong> <span className="font-mono">RCP-{school.schoolCode}-2026-084</span></div>
                      <div className="text-right"><strong>Status:</strong> <span className="font-bold uppercase">Completed</span></div>
                      <div><strong>Date Paid:</strong> {new Date().toLocaleDateString()}</div>
                      <div className="text-right"><strong>Method:</strong> Mobile Money (MTN)</div>
                      <div><strong>Student:</strong> Ama Mensah ({school.schoolCode}-2026-001)</div>
                      <div className="text-right"><strong>Received By:</strong> {school.headteacherName || 'School Bursar'}</div>
                    </div>
                  )}

                  {finPreviewKind === 'invoice' && (
                    <div className="grid grid-cols-2 gap-x-6 gap-y-1 text-[11px] px-1">
                      <div><strong>Invoice No:</strong> <span className="font-mono">INV-{school.schoolCode}-2026-001</span></div>
                      <div className="text-right"><strong>Due Date:</strong> {new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10)}</div>
                      <div><strong>Student:</strong> Ama Mensah ({school.schoolCode}-2026-001)</div>
                      <div className="text-right"><strong>Guardian:</strong> Kwame Mensah (0240000000)</div>
                    </div>
                  )}

                  {finPreviewKind === 'statement' && (
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] px-1">
                      <span><strong>Academic Session:</strong> 2026/2027 · Term 1</span>
                      <span><strong>Currency:</strong> {school.currency}</span>
                    </div>
                  )}

                  {/* Data Table */}
                  <table
                    className={`w-full text-left border-collapse ${
                      finTableGrid ? 'border border-slate-300' : ''
                    }`}
                  >
                    <thead>
                      <tr style={{ backgroundColor: finPrimary, color: finHeaderFg }}>
                        {finPreviewKind === 'receipt' ? (
                          <>
                            <th className={`px-3 py-2 ${finTableGrid ? 'border border-slate-300' : ''}`}>Description</th>
                            <th className={`px-3 py-2 ${finTableGrid ? 'border border-slate-300' : ''}`}>Invoice Ref</th>
                            <th className={`px-3 py-2 text-right ${finTableGrid ? 'border border-slate-300' : ''}`}>Amount Paid</th>
                            <th className={`px-3 py-2 text-right ${finTableGrid ? 'border border-slate-300' : ''}`}>Remaining Balance</th>
                          </>
                        ) : finPreviewKind === 'statement' ? (
                          <>
                            <th className={`px-3 py-2 ${finTableGrid ? 'border border-slate-300' : ''}`}>Student ID</th>
                            <th className={`px-3 py-2 ${finTableGrid ? 'border border-slate-300' : ''}`}>Student Name</th>
                            <th className={`px-3 py-2 ${finTableGrid ? 'border border-slate-300' : ''}`}>Class</th>
                            <th className={`px-3 py-2 text-right ${finTableGrid ? 'border border-slate-300' : ''}`}>Billed</th>
                            <th className={`px-3 py-2 text-right ${finTableGrid ? 'border border-slate-300' : ''}`}>Paid</th>
                            <th className={`px-3 py-2 text-right ${finTableGrid ? 'border border-slate-300' : ''}`}>Balance</th>
                          </>
                        ) : (
                          <>
                            <th className={`px-3 py-2 ${finTableGrid ? 'border border-slate-300' : ''}`}>Fee Description / Line Item</th>
                            <th className={`px-3 py-2 text-right ${finTableGrid ? 'border border-slate-300' : ''}`}>Amount ({school.currency})</th>
                          </>
                        )}
                      </tr>
                    </thead>
                    <tbody className={finTableGrid ? '' : finTableBordered ? 'divide-y divide-slate-300' : 'divide-y divide-slate-200'}>
                      {finPreviewKind === 'receipt' ? (
                        <tr className={!finTableBordered && !finTableGrid ? 'bg-slate-50/70' : ''}>
                          <td className={`px-3 py-2.5 ${finTableGrid ? 'border border-slate-300' : ''}`}>School Fee Settlement</td>
                          <td className={`px-3 py-2.5 font-mono ${finTableGrid ? 'border border-slate-300' : ''}`}>INV-2026-001</td>
                          <td className={`px-3 py-2.5 text-right font-mono font-bold tabular-nums ${finTableGrid ? 'border border-slate-300' : ''}`}>
                            {formatMoney(1500, school.currency)}
                          </td>
                          <td className={`px-3 py-2.5 text-right font-mono tabular-nums ${finTableGrid ? 'border border-slate-300' : ''}`}>
                            {formatMoney(650, school.currency)}
                          </td>
                        </tr>
                      ) : finPreviewKind === 'statement' ? (
                        <>
                          <tr>
                            <td className={`px-3 py-2 font-mono ${finTableGrid ? 'border border-slate-300' : ''}`}>{school.schoolCode}-2026-001</td>
                            <td className={`px-3 py-2 ${finTableGrid ? 'border border-slate-300' : ''}`}>Ama Mensah</td>
                            <td className={`px-3 py-2 ${finTableGrid ? 'border border-slate-300' : ''}`}>Basic 6 (A)</td>
                            <td className={`px-3 py-2 text-right font-mono tabular-nums ${finTableGrid ? 'border border-slate-300' : ''}`}>{formatMoney(2150, school.currency)}</td>
                            <td className={`px-3 py-2 text-right font-mono tabular-nums ${finTableGrid ? 'border border-slate-300' : ''}`}>{formatMoney(1500, school.currency)}</td>
                            <td className={`px-3 py-2 text-right font-mono font-bold tabular-nums ${finTableGrid ? 'border border-slate-300' : ''}`}>{formatMoney(650, school.currency)}</td>
                          </tr>
                          <tr className={!finTableBordered && !finTableGrid ? 'bg-slate-50/80' : ''}>
                            <td className={`px-3 py-2 font-mono ${finTableGrid ? 'border border-slate-300' : ''}`}>{school.schoolCode}-2026-002</td>
                            <td className={`px-3 py-2 ${finTableGrid ? 'border border-slate-300' : ''}`}>Kofi Boateng</td>
                            <td className={`px-3 py-2 ${finTableGrid ? 'border border-slate-300' : ''}`}>Basic 6 (A)</td>
                            <td className={`px-3 py-2 text-right font-mono tabular-nums ${finTableGrid ? 'border border-slate-300' : ''}`}>{formatMoney(2150, school.currency)}</td>
                            <td className={`px-3 py-2 text-right font-mono tabular-nums ${finTableGrid ? 'border border-slate-300' : ''}`}>{formatMoney(2150, school.currency)}</td>
                            <td className={`px-3 py-2 text-right font-mono font-bold tabular-nums ${finTableGrid ? 'border border-slate-300' : ''}`}>{formatMoney(0, school.currency)}</td>
                          </tr>
                          <tr>
                            <td className={`px-3 py-2 font-mono ${finTableGrid ? 'border border-slate-300' : ''}`}>{school.schoolCode}-2026-003</td>
                            <td className={`px-3 py-2 ${finTableGrid ? 'border border-slate-300' : ''}`}>Abena Osei</td>
                            <td className={`px-3 py-2 ${finTableGrid ? 'border border-slate-300' : ''}`}>Basic 5 (B)</td>
                            <td className={`px-3 py-2 text-right font-mono tabular-nums ${finTableGrid ? 'border border-slate-300' : ''}`}>{formatMoney(1950, school.currency)}</td>
                            <td className={`px-3 py-2 text-right font-mono tabular-nums ${finTableGrid ? 'border border-slate-300' : ''}`}>{formatMoney(1200, school.currency)}</td>
                            <td className={`px-3 py-2 text-right font-mono font-bold tabular-nums ${finTableGrid ? 'border border-slate-300' : ''}`}>{formatMoney(750, school.currency)}</td>
                          </tr>
                        </>
                      ) : (
                        <>
                          <tr>
                            <td className={`px-3 py-2 ${finTableGrid ? 'border border-slate-300' : ''}`}>Term Tuition Fee</td>
                            <td className={`px-3 py-2 text-right font-mono tabular-nums ${finTableGrid ? 'border border-slate-300' : ''}`}>{formatMoney(1850, school.currency)}</td>
                          </tr>
                          <tr className={!finTableBordered && !finTableGrid ? 'bg-slate-50/80' : ''}>
                            <td className={`px-3 py-2 ${finTableGrid ? 'border border-slate-300' : ''}`}>ICT &amp; Science Lab Levy</td>
                            <td className={`px-3 py-2 text-right font-mono tabular-nums ${finTableGrid ? 'border border-slate-300' : ''}`}>{formatMoney(300, school.currency)}</td>
                          </tr>
                          <tr className="font-bold bg-slate-50/90">
                            <td className={`px-3 py-2 ${finTableGrid ? 'border border-slate-300' : ''}`}>Outstanding Balance Due</td>
                            <td className={`px-3 py-2 text-right font-mono tabular-nums ${finTableGrid ? 'border border-slate-300' : ''}`}>{formatMoney(650, school.currency)}</td>
                          </tr>
                        </>
                      )}
                    </tbody>
                  </table>

                  {finPreviewKind === 'invoice' && finConfig.showPaymentInstructions && (
                    <div className="rounded-lg border px-3 py-2 text-[11px] bg-white/80" style={{ borderColor: finAccent }}>
                      <div className="font-bold uppercase text-[10px]" style={{ color: finPrimary }}>
                        Official Payment Channels &amp; Instructions
                      </div>
                      <div className="opacity-85">{finConfig.paymentInstructionsText}</div>
                    </div>
                  )}

                  {finConfig.showSignatureBlocks && (
                    <div className="flex items-end justify-between gap-6 pt-3 text-[10.5px] opacity-85">
                      <div className="border-t border-current/40 pt-1 w-48">{finConfig.bursarTitle}</div>
                      {finConfig.showOfficialStamp && (
                        <div
                          className="flex h-12 w-12 shrink-0 flex-col items-center justify-center rounded-full border-2 text-[7px] font-bold uppercase tracking-tight"
                          style={{ borderColor: finAccent, color: finPrimary }}
                        >
                          <span>VERIFIED</span>
                          <span className="font-mono text-[6.5px]">{school.schoolCode.slice(0, 8)}</span>
                        </div>
                      )}
                      <div className="border-t border-current/40 pt-1 w-48 text-right">
                        {finConfig.receiverStampLabel || 'Authorized Stamp & Receiver'}
                      </div>
                    </div>
                  )}

                  {finConfig.footerNote && (
                    <div className="text-[10.5px] opacity-70 pt-1">{finConfig.footerNote}</div>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: ACADEMIC REPORT CARDS */}
      {studioTab === 'report_card' && (
        <div className="space-y-5">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                1. Choose Report Card Layout Template
              </span>
              <Button type="button" size="sm" variant="outline" onClick={handleResetActiveTab}>
                <RotateCcw className="h-3.5 w-3.5" /> Reset Tab Defaults
              </Button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {REPORT_CARD_TEMPLATES.map((tpl) => {
                const active = rcTemplate === tpl.id;
                return (
                  <button
                    key={tpl.id}
                    type="button"
                    onClick={() => {
                      setRcTemplate(tpl.id);
                      setSavedNotice('');
                    }}
                    className={`text-left rounded-xl border p-3.5 transition-colors cursor-pointer space-y-1 ${
                      active
                        ? 'border-emerald-700 bg-emerald-50/70 dark:border-emerald-500 dark:bg-emerald-950/40'
                        : 'border-slate-200 bg-white hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:hover:bg-slate-800/40'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold">{tpl.name}</span>
                      {active && <Check className="h-3.5 w-3.5 text-emerald-700 dark:text-emerald-400 shrink-0" />}
                    </div>
                    <p className="text-[11px] text-slate-500 leading-snug">{tpl.description}</p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Presets & Custom Colors */}
          <div className="space-y-3">
            <span className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
              2. Customize Report Card Colors
            </span>
            <div className="flex flex-wrap gap-2">
              {REPORT_CARD_COLOR_PRESETS.map((preset) => {
                const isSelected =
                  preset.palette.primary.toUpperCase() === primary.toUpperCase() &&
                  preset.palette.secondary.toUpperCase() === secondary.toUpperCase();
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => {
                      setPrimary(preset.palette.primary);
                      setSecondary(preset.palette.secondary);
                      setSurface(preset.palette.surface);
                      setTextColor(preset.palette.text);
                      setSavedNotice('');
                    }}
                    className={`inline-flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-xs font-medium cursor-pointer ${
                      isSelected
                        ? 'border-emerald-700 bg-emerald-50 text-emerald-950 dark:border-emerald-500 dark:bg-emerald-950/40 dark:text-emerald-100'
                        : 'border-slate-200 bg-white hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900'
                    }`}
                  >
                    <span className="flex items-center -space-x-1">
                      <span className="h-3.5 w-3.5 rounded-full border border-white" style={{ backgroundColor: preset.palette.primary }} />
                      <span className="h-3.5 w-3.5 rounded-full border border-white" style={{ backgroundColor: preset.palette.secondary }} />
                    </span>
                    <span>{preset.name}</span>
                  </button>
                );
              })}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {[
                { label: 'Header & Banner Color', value: primary, set: setPrimary },
                { label: 'Table & Box Fill Color', value: secondary, set: setSecondary },
                { label: 'Paper Surface Color', value: surface, set: setSurface },
                { label: 'Body Text Ink', value: textColor, set: setTextColor },
              ].map((ctrl) => (
                <div key={ctrl.label} className="space-y-1">
                  <label className="block text-[11px] font-medium text-slate-500">{ctrl.label}</label>
                  <div className="flex items-center gap-2">
                    <input
                      type="color"
                      aria-label={ctrl.label}
                      value={ctrl.value}
                      onChange={(e) => {
                        ctrl.set(e.target.value.toUpperCase());
                        setSavedNotice('');
                      }}
                      className="h-9 w-11 shrink-0 cursor-pointer rounded-md border border-slate-200 bg-white p-0.5 dark:border-slate-700 dark:bg-slate-900"
                    />
                    <Input
                      value={ctrl.value}
                      maxLength={7}
                      onChange={(e) => {
                        ctrl.set(e.target.value.toUpperCase());
                        setSavedNotice('');
                      }}
                      className="h-9 font-mono text-xs uppercase"
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Field Toggles, Labels & Title */}
          <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/60 p-4 dark:border-slate-800 dark:bg-slate-950/40 text-xs">
            <span className="block font-semibold text-slate-700 dark:text-slate-200">
              3. Configure Report Sheet Sections, Watermark &amp; Signatories
            </span>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div>
                <label className="block font-medium mb-1">Report Card Heading Title</label>
                <Input
                  value={rcConfig.titleText}
                  onChange={(e) => setRcConfig({ ...rcConfig, titleText: e.target.value })}
                  placeholder="REPORT CARD"
                />
              </div>
              <div>
                <label className="block font-medium mb-1">Class Teacher Signature Label</label>
                <Input
                  value={rcConfig.classTeacherSignatureLabel || 'Class Teacher Signature'}
                  onChange={(e) => setRcConfig({ ...rcConfig, classTeacherSignatureLabel: e.target.value })}
                />
              </div>
              <div>
                <label className="block font-medium mb-1">Headteacher Signature Label</label>
                <Input
                  value={rcConfig.headteacherSignatureLabel || 'Headteacher Signature'}
                  onChange={(e) => setRcConfig({ ...rcConfig, headteacherSignatureLabel: e.target.value })}
                />
              </div>
              <div>
                <label className="block font-medium mb-1">Footer School Motto (Optional)</label>
                <Input
                  value={rcConfig.footerMotto || ''}
                  onChange={(e) => setRcConfig({ ...rcConfig, footerMotto: e.target.value })}
                  placeholder="e.g. Knowledge, Character & Service"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-1 items-center">
              <div>
                <label className="block font-medium mb-1">
                  Logo Watermark Intensity ({Math.round(rcConfig.watermarkOpacity * 100)}%)
                </label>
                <input
                  type="range"
                  min={0.04}
                  max={0.22}
                  step={0.01}
                  value={rcConfig.watermarkOpacity}
                  onChange={(e) => setRcConfig({ ...rcConfig, watermarkOpacity: Number(e.target.value) })}
                  className="w-full accent-emerald-700"
                />
              </div>
              <div className="md:col-span-2 grid grid-cols-2 sm:grid-cols-3 gap-2">
                {[
                  { key: 'showLogoWatermark', label: 'Logo Watermark' },
                  { key: 'showGradingScale', label: 'Grading Scale' },
                  { key: 'showAttendanceBreakdown', label: 'Attendance Box' },
                  { key: 'showClassPosition', label: 'Class Position' },
                  { key: 'showSubjectRemarks', label: 'Subject Remarks' },
                  { key: 'showNextTermDate', label: 'Next Term Date' },
                  { key: 'showFeeSchedule', label: 'Fee Schedule & Arrears' },
                ].map((t) => (
                  <label key={t.key} className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(rcConfig[t.key as keyof ReportCardTemplateConfig] ?? true)}
                      onChange={(e) => setRcConfig({ ...rcConfig, [t.key]: e.target.checked })}
                    />
                    <span>{t.label}</span>
                  </label>
                ))}
              </div>
            </div>
          </div>

          <div className="space-y-1.5">
            <span className="block text-xs font-semibold text-slate-600 dark:text-slate-300">
              4. Live Report Card Preview (with School Logo Watermark &amp; Signature Labels)
            </span>
            <ReportCardSheet
              compact
              school={previewSchool}
              student={PREVIEW_STUDENT}
              className="Basic 6"
              exam={PREVIEW_EXAM}
              academicYearName="2026/2027"
              termName="Term 1"
              marks={sampleMarks}
              subjects={PREVIEW_SUBJECTS}
              attendanceSummary={{ present: 58, excused: 2, unexcused: 0, total: 60 }}
              teacherName={school.headteacherName || 'Class Teacher'}
              positionText="1st of 32"
              feeBill={sampleFeeBill}
            />
          </div>
        </div>
      )}

      {/* TAB 3: STUDENT ID CARDS (FRONT & BACK) */}
      {studioTab === 'id_card' && (
        <div className="space-y-5">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                1. Choose Student ID Card Template (Front &amp; Back Printable)
              </span>
              <Button type="button" size="sm" variant="outline" onClick={handleResetActiveTab}>
                <RotateCcw className="h-3.5 w-3.5" /> Reset Tab Defaults
              </Button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {ID_CARD_TEMPLATES.map((tpl) => {
                const active = idTemplate === tpl.id;
                return (
                  <button
                    key={tpl.id}
                    type="button"
                    onClick={() => {
                      setIdTemplate(tpl.id);
                      setSavedNotice('');
                    }}
                    className={`text-left rounded-xl border p-3.5 transition-colors cursor-pointer space-y-1 ${
                      active
                        ? 'border-emerald-700 bg-emerald-50/70 dark:border-emerald-500 dark:bg-emerald-950/40'
                        : 'border-slate-200 bg-white hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:hover:bg-slate-800/40'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold">{tpl.name}</span>
                      {active && <Check className="h-3.5 w-3.5 text-emerald-700 dark:text-emerald-400 shrink-0" />}
                    </div>
                    <div className="text-[10px] font-mono uppercase text-slate-500">{tpl.orientation} CR80</div>
                    <p className="text-[11px] text-slate-500 leading-snug">{tpl.description}</p>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-3">
            <div className="flex flex-wrap gap-2">
              {ID_CARD_COLOR_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() =>
                    setIdConfig({
                      ...idConfig,
                      primaryColor: preset.primaryColor,
                      accentColor: preset.accentColor,
                      surfaceColor: preset.surfaceColor,
                      textColor: preset.textColor,
                    })
                  }
                  className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 cursor-pointer"
                >
                  <span className="flex items-center -space-x-1">
                    <span className="h-3.5 w-3.5 rounded-full border border-white" style={{ backgroundColor: preset.primaryColor }} />
                    <span className="h-3.5 w-3.5 rounded-full border border-white" style={{ backgroundColor: preset.accentColor }} />
                  </span>
                  <span>{preset.name}</span>
                </button>
              ))}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {[
                { label: 'Card Primary Header', key: 'primaryColor' as const },
                { label: 'Accent Strip / Frame', key: 'accentColor' as const },
                { label: 'Card Background', key: 'surfaceColor' as const },
                { label: 'Text Ink Color', key: 'textColor' as const },
              ].map((ctrl) => (
                <div key={ctrl.key} className="space-y-1">
                  <label className="block text-[11px] font-medium text-slate-500">{ctrl.label}</label>
                  <div className="flex items-center gap-2">
                    <input
                      type="color"
                      value={idConfig[ctrl.key]}
                      onChange={(e) => setIdConfig({ ...idConfig, [ctrl.key]: e.target.value.toUpperCase() })}
                      className="h-9 w-11 shrink-0 cursor-pointer rounded-md border border-slate-200 bg-white p-0.5 dark:border-slate-700 dark:bg-slate-900"
                    />
                    <Input
                      value={idConfig[ctrl.key]}
                      maxLength={7}
                      onChange={(e) => setIdConfig({ ...idConfig, [ctrl.key]: e.target.value.toUpperCase() })}
                      className="h-9 font-mono text-xs uppercase"
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 rounded-xl border border-slate-200 bg-slate-50/60 p-4 dark:border-slate-800 dark:bg-slate-950/40 text-xs">
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-2">
                {[
                  { key: 'showLogoWatermark', label: 'Logo Watermark' },
                  { key: 'showQrBarcode', label: 'QR & Barcode (Back)' },
                  { key: 'showEmergencyPhone', label: 'Emergency Phone' },
                  { key: 'showGuardianName', label: 'Guardian Name' },
                  { key: 'showBoardingStatus', label: 'Boarding Status' },
                  { key: 'showValidUntil', label: 'Validity Badge' },
                ].map((t) => (
                  <label key={t.key} className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(idConfig[t.key as keyof IdCardTemplateConfig])}
                      onChange={(e) => setIdConfig({ ...idConfig, [t.key]: e.target.checked })}
                    />
                    <span>{t.label}</span>
                  </label>
                ))}
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block font-medium mb-1">Validity Label</label>
                  <Input
                    value={idConfig.validUntilText}
                    onChange={(e) => setIdConfig({ ...idConfig, validUntilText: e.target.value })}
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1">Signatory Title</label>
                  <Input
                    value={idConfig.signatureTitle}
                    onChange={(e) => setIdConfig({ ...idConfig, signatureTitle: e.target.value })}
                  />
                </div>
              </div>
            </div>

            <div className="space-y-2">
              <div>
                <label className="block font-medium mb-1">Card Back Return Notice &amp; Terms</label>
                <Textarea
                  className="min-h-[76px]"
                  value={idConfig.backNoticeText}
                  onChange={(e) => setIdConfig({ ...idConfig, backNoticeText: e.target.value })}
                />
              </div>
              <div>
                <label className="block font-medium mb-1">School Motto (Optional)</label>
                <Input
                  value={idConfig.mottoText || ''}
                  onChange={(e) => setIdConfig({ ...idConfig, mottoText: e.target.value })}
                />
              </div>
            </div>
          </div>

          <div className="overflow-x-auto max-w-full rounded-xl border border-slate-200 bg-slate-50/70 p-4 sm:p-5 dark:border-slate-800 dark:bg-slate-950/60">
            <div className="text-xs font-semibold text-slate-600 dark:text-slate-300 mb-3">
              Live Front &amp; Back Student ID Card Preview
            </div>
            <div className="flex flex-wrap items-center justify-center gap-6">
              <div className="flex flex-col items-center gap-1.5">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Front Side</span>
                <StudentIdCardVisual school={previewSchool} student={PREVIEW_STUDENT} className="Basic 6" side="front" compact />
              </div>
              <div className="flex flex-col items-center gap-1.5">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Back Side</span>
                <StudentIdCardVisual school={previewSchool} student={PREVIEW_STUDENT} className="Basic 6" side="back" compact />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Studio Action Footer */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-4 dark:border-slate-800">
        <span className="text-xs font-medium text-emerald-700 dark:text-emerald-400">{savedNotice}</span>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={downloadingSample}
            onClick={async () => {
              setDownloadingSample(true);
              try {
                if (studioTab === 'report_card') {
                  await downloadReportCardPdf({
                    school: previewSchool,
                    student: PREVIEW_STUDENT,
                    className: 'Basic 6',
                    exam: PREVIEW_EXAM,
                    academicYearName: '2026/2027',
                    termName: 'Term 1',
                    marks: sampleMarks,
                    subjects: PREVIEW_SUBJECTS,
                    attendanceSummary: { present: 58, excused: 2, unexcused: 0, total: 60 },
                    teacherName: school.headteacherName || 'Class Teacher',
                    positionText: '1st of 32',
                    feeBill: sampleFeeBill,
                  });
                } else if (studioTab === 'id_card') {
                  await downloadStudentIdCardPdf(previewSchool, PREVIEW_STUDENT, 'Basic 6', {
                    layout: 'a4_fold_sheet',
                  });
                } else if (finPreviewKind === 'receipt') {
                  await downloadSampleReceiptPdf(previewSchool);
                } else if (finPreviewKind === 'statement') {
                  await downloadSampleStatementPdf(previewSchool);
                } else {
                  await downloadSampleFinancialPdf(previewSchool);
                }
              } finally {
                setDownloadingSample(false);
              }
            }}
          >
            <FileDown className="h-3.5 w-3.5" />
            {downloadingSample
              ? 'Generating Sample PDF...'
              : studioTab === 'financial'
                ? finPreviewKind === 'receipt'
                  ? 'Download Sample Receipt PDF'
                  : finPreviewKind === 'statement'
                    ? 'Download Sample Report Sheet PDF'
                    : 'Download Sample Invoice PDF'
                : 'Download Sample PDF'}
          </Button>
          <Button type="button" size="sm" onClick={handleSaveAll} disabled={saving}>
            <Save className="h-3.5 w-3.5" />
            {saving ? 'Saving Design...' : 'Save Design & Templates'}
          </Button>
        </div>
      </div>
    </Card>
  );
};
