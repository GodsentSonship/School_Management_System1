import React, { useEffect, useState } from 'react';
import {
  Check,
  FileDown,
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
  downloadStudentIdCardPdf,
} from '../lib/pdfService';
import { formatMoney } from '../lib/utils';
import { Button, Card, Input, Textarea } from './ui/Primitives';
import { ReportCardSheet } from './modals/ReportCardPreviewModal';
import { StudentIdCardVisual } from './modals/StudentIdCardModal';

interface DocumentTemplateStudioProps {
  school: School;
  actorUid: string;
  actorEmail: string;
  onSaved?: (msg: string) => void;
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
  onSaved,
}) => {
  const [studioTab, setStudioTab] = useState<'report_card' | 'id_card' | 'financial'>('report_card');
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

  // Financial Records state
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
      const msg =
        'Document templates & colors saved across Report Cards, Front/Back Student ID Cards, and Financial PDFs.';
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
      setFinConfig(getFinancialConfig({ name: school.name, primaryColor: school.primaryColor, accentColor: school.accentColor }));
    }
  };

  return (
    <Card className="p-6 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4 dark:border-slate-800">
        <div>
          <h2 className="font-display text-lg font-bold flex items-center gap-2">
            <Palette className="h-4 w-4 text-emerald-700 dark:text-emerald-400" />
            <span>Document Template &amp; Branding Studio</span>
          </h2>
          <p className="text-xs text-slate-500">
            Select and configure institutional templates for Student Report Cards, Front &amp; Back ID Cards, and Financial Records (with true {school.currency} currency rendering).
          </p>
        </div>

        <div className="flex flex-wrap gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-900">
          {[
            { id: 'report_card', label: 'Report Cards', icon: FileText },
            { id: 'id_card', label: 'Student ID Cards', icon: IdCard },
            { id: 'financial', label: 'Financial Records', icon: Receipt },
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

      {/* TAB 1: REPORT CARDS */}
      {studioTab === 'report_card' && (
        <div className="space-y-5">
          <div className="space-y-2">
            <div className="flex items-center justify-between">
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

          {/* Field Toggles & Title */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 rounded-xl border border-slate-200 bg-slate-50/60 p-4 dark:border-slate-800 dark:bg-slate-950/40 text-xs">
            <div>
              <label className="block font-medium mb-1">Report Card Heading Title</label>
              <Input
                value={rcConfig.titleText}
                onChange={(e) => setRcConfig({ ...rcConfig, titleText: e.target.value })}
                placeholder="REPORT CARD"
              />
            </div>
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
                className="w-full mt-2 accent-emerald-700"
              />
            </div>
            <div className="grid grid-cols-2 gap-2 pt-1">
              {[
                { key: 'showGradingScale', label: 'Grading Scale' },
                { key: 'showAttendanceBreakdown', label: 'Attendance Box' },
                { key: 'showClassPosition', label: 'Class Position' },
                { key: 'showNextTermDate', label: 'Next Term Date' },
              ].map((t) => (
                <label key={t.key} className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(rcConfig[t.key as keyof ReportCardTemplateConfig])}
                    onChange={(e) => setRcConfig({ ...rcConfig, [t.key]: e.target.checked })}
                  />
                  <span>{t.label}</span>
                </label>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <span className="block text-xs font-semibold text-slate-600 dark:text-slate-300">
              Live Report Card Preview (with School Logo Watermark)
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
            />
          </div>
        </div>
      )}

      {/* TAB 2: STUDENT ID CARDS (FRONT & BACK) */}
      {studioTab === 'id_card' && (
        <div className="space-y-5">
          <div className="space-y-2">
            <div className="flex items-center justify-between">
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

          {/* ID Color Presets + Custom Pickers */}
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

          {/* ID Card Field Toggles & Back Text */}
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

          {/* Live Side-by-Side Front + Back Preview */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-5 dark:border-slate-800 dark:bg-slate-950/60">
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

      {/* TAB 3: FINANCIAL RECORDS */}
      {studioTab === 'financial' && (
        <div className="space-y-5">
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                1. Choose Financial Document Template (Invoices, Receipts, Statements &amp; Payslips)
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

          <div className="space-y-3">
            <div className="flex flex-wrap gap-2">
              {FINANCIAL_COLOR_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() =>
                    setFinConfig({
                      ...finConfig,
                      primaryColor: preset.primaryColor,
                      accentColor: preset.accentColor,
                      surfaceColor: preset.surfaceColor,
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

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {[
                { label: 'Header & Table Accent', key: 'primaryColor' as const },
                { label: 'Secondary Highlight', key: 'accentColor' as const },
                { label: 'Document Paper Surface', key: 'surfaceColor' as const },
              ].map((ctrl) => (
                <div key={ctrl.key} className="space-y-1">
                  <label className="block text-[11px] font-medium text-slate-500">{ctrl.label}</label>
                  <div className="flex items-center gap-2">
                    <input
                      type="color"
                      value={finConfig[ctrl.key]}
                      onChange={(e) => setFinConfig({ ...finConfig, [ctrl.key]: e.target.value.toUpperCase() })}
                      className="h-9 w-11 shrink-0 cursor-pointer rounded-md border border-slate-200 bg-white p-0.5 dark:border-slate-700 dark:bg-slate-900"
                    />
                    <Input
                      value={finConfig[ctrl.key]}
                      maxLength={7}
                      onChange={(e) => setFinConfig({ ...finConfig, [ctrl.key]: e.target.value.toUpperCase() })}
                      className="h-9 font-mono text-xs uppercase"
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 rounded-xl border border-slate-200 bg-slate-50/60 p-4 dark:border-slate-800 dark:bg-slate-950/40 text-xs">
            <div className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                {[
                  { key: 'showLogoWatermark', label: 'Logo Watermark' },
                  { key: 'showSignatureBlocks', label: 'Bursar Signatures' },
                  { key: 'showPaymentInstructions', label: 'Payment Box' },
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
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block font-medium mb-1">Bursar / Signatory Title</label>
                  <Input
                    value={finConfig.bursarTitle}
                    onChange={(e) => setFinConfig({ ...finConfig, bursarTitle: e.target.value })}
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1">Document Footer Note</label>
                  <Input
                    value={finConfig.footerNote}
                    onChange={(e) => setFinConfig({ ...finConfig, footerNote: e.target.value })}
                  />
                </div>
              </div>
            </div>
            <div>
              <label className="block font-medium mb-1">Invoice Payment Channels / MoMo / Bank Instructions</label>
              <Textarea
                className="min-h-[82px]"
                value={finConfig.paymentInstructionsText}
                onChange={(e) => setFinConfig({ ...finConfig, paymentInstructionsText: e.target.value })}
              />
            </div>
          </div>

          {/* Live Financial Document Preview */}
          <div
            className={`relative overflow-hidden rounded-xl border p-5 text-xs shadow-xs ${
              finTemplate === 'bordered_voucher' ? 'border-2' : ''
            }`}
            style={{
              backgroundColor: finConfig.surfaceColor,
              borderColor: finTemplate === 'minimal_monochrome' ? '#0F172A' : finConfig.primaryColor,
              color: '#0F172A',
            }}
          >
            {finConfig.showLogoWatermark && school.logoUrl && (
              <img
                src={school.logoUrl}
                alt=""
                referrerPolicy="no-referrer"
                className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-36 h-36 object-contain opacity-[0.06]"
              />
            )}
            <div className="relative z-10 space-y-4">
              <div
                className="flex flex-wrap items-center justify-between gap-3 rounded-lg px-4 py-3"
                style={
                  finTemplate === 'emerald_official'
                    ? { backgroundColor: finConfig.primaryColor, color: '#FFFFFF', borderBottom: `3px solid ${finConfig.accentColor}` }
                    : { borderBottom: `2px solid ${finTemplate === 'minimal_monochrome' ? '#0F172A' : finConfig.primaryColor}` }
                }
              >
                <div className="flex items-center gap-2.5">
                  {school.logoUrl ? (
                    <img src={school.logoUrl} alt={school.name} referrerPolicy="no-referrer" className="h-9 w-9 rounded bg-white p-0.5 object-contain" />
                  ) : (
                    <GraduationCap className="h-7 w-7" />
                  )}
                  <div>
                    <div className="font-display font-bold text-sm uppercase">{school.name}</div>
                    <div className="text-[11px] opacity-80">{school.address || school.town} · {school.phone}</div>
                  </div>
                </div>
                <div className="text-right">
                  <div className="font-display font-bold text-sm">STUDENT FEE INVOICE</div>
                  <div className="font-mono text-[11px] opacity-80">INV-SAMPLE-001</div>
                </div>
              </div>

              <table className="w-full text-left border-collapse">
                <thead>
                  <tr
                    style={{
                      backgroundColor: finTemplate === 'minimal_monochrome' ? '#1E293B' : finConfig.primaryColor,
                      color: '#FFFFFF',
                    }}
                  >
                    <th className="px-3 py-2">Fee Description</th>
                    <th className="px-3 py-2 text-right">Amount ({school.currency})</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  <tr>
                    <td className="px-3 py-2">Term Tuition Fee</td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums">{formatMoney(1850, school.currency)}</td>
                  </tr>
                  <tr>
                    <td className="px-3 py-2">ICT &amp; Science Lab Levy</td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums">{formatMoney(250, school.currency)}</td>
                  </tr>
                  <tr className="font-bold bg-slate-50">
                    <td className="px-3 py-2">Outstanding Balance Due (True {school.currency} Symbol in PDF)</td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums">{formatMoney(650, school.currency)}</td>
                  </tr>
                </tbody>
              </table>

              {finConfig.showPaymentInstructions && (
                <div className="rounded-lg border px-3 py-2 text-[11px] bg-slate-50/90" style={{ borderColor: finConfig.accentColor }}>
                  <div className="font-bold uppercase text-[10px]" style={{ color: finConfig.primaryColor }}>
                    Payment Channels
                  </div>
                  <div className="text-slate-600">{finConfig.paymentInstructionsText}</div>
                </div>
              )}

              {finConfig.showSignatureBlocks && (
                <div className="flex justify-between gap-6 pt-3 text-[10.5px] text-slate-600">
                  <div className="border-t border-slate-400 pt-1 w-48">{finConfig.bursarTitle}</div>
                  <div className="border-t border-slate-400 pt-1 w-48 text-right">Authorized Stamp &amp; Receiver</div>
                </div>
              )}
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
                  });
                } else if (studioTab === 'id_card') {
                  await downloadStudentIdCardPdf(previewSchool, PREVIEW_STUDENT, 'Basic 6', {
                    layout: 'a4_fold_sheet',
                  });
                } else {
                  await downloadSampleFinancialPdf(previewSchool);
                }
              } finally {
                setDownloadingSample(false);
              }
            }}
          >
            <FileDown className="h-3.5 w-3.5" />
            {downloadingSample ? 'Generating Sample PDF...' : 'Download Sample PDF'}
          </Button>
          <Button type="button" size="sm" onClick={handleSaveAll} disabled={saving}>
            <Save className="h-3.5 w-3.5" />
            {saving ? 'Saving Templates...' : 'Save Templates & Configuration'}
          </Button>
        </div>
      </div>
    </Card>
  );
};
