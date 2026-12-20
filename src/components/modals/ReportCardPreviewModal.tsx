import React, { useState } from 'react';
import { FileDown, GraduationCap, Printer } from 'lucide-react';
import type {
  ClassRoom,
  Exam,
  FeeStructure,
  Invoice,
  PaymentRecord,
  School,
  Student,
  StudentMark,
  Subject,
} from '../../types/edugap';
import { downloadReportCardPdf } from '../../lib/pdfService';
import { getReportCardConfig, getReportCardTemplateId } from '../../lib/documentTemplates';
import {
  computeStudentFeeBillSummary,
  type StudentFeeBillSummary,
} from '../../lib/feeScheduleUtils';
import {
  getContrastTextColor,
  getReportCardPalette,
  type ReportCardAttendanceSummary,
} from '../../lib/reportCardTheme';
import { formatMoney } from '../../lib/utils';
import { Button, Modal } from '../ui/Primitives';

export interface ReportCardSheetProps {
  school: School;
  student: Student;
  className: string;
  exam: Exam;
  academicYearName: string;
  termName: string;
  marks: StudentMark[];
  subjects: Subject[];
  attendanceSummary: { present: number; total: number; excused?: number; unexcused?: number } | ReportCardAttendanceSummary;
  teacherName?: string;
  positionText?: string;
  headteacherComment?: string;
  classTeacherComment?: string;
  compact?: boolean;
  feeBill?: StudentFeeBillSummary;
  feeStructures?: FeeStructure[];
  invoices?: Invoice[];
  payments?: PaymentRecord[];
  classes?: ClassRoom[];
  currentTermId?: string;
  currentAcademicYearId?: string;
}

export const ReportCardSheet: React.FC<ReportCardSheetProps> = ({
  school,
  student,
  className,
  exam,
  academicYearName,
  termName,
  marks,
  subjects,
  attendanceSummary,
  teacherName,
  positionText,
  headteacherComment,
  classTeacherComment,
  compact = false,
  feeBill,
  feeStructures,
  invoices,
  payments,
  classes,
  currentTermId,
  currentAcademicYearId,
}) => {
  const tplId = getReportCardTemplateId(school);
  const rcCfg = getReportCardConfig(school);
  const palette = getReportCardPalette(school);
  const primaryText = getContrastTextColor(palette.primary);
  const secondaryText = getContrastTextColor(palette.secondary);

  const resolvedFeeBill =
    feeBill ||
    (feeStructures?.length || invoices?.length
      ? computeStudentFeeBillSummary({
          school,
          student,
          feeStructures,
          invoices,
          payments,
          classes,
          currentTermId: currentTermId || exam.termId || school.activeTermId,
          currentAcademicYearId:
            currentAcademicYearId || exam.academicYearId || school.activeAcademicYearId,
        })
      : null);

  const showFeeSection =
    rcCfg.showFeeSchedule !== false &&
    Boolean(resolvedFeeBill) &&
    ((resolvedFeeBill?.items.length || 0) > 0 ||
      (resolvedFeeBill?.previousTermArrears || 0) > 0 ||
      (resolvedFeeBill?.currentTermBilledTotal || 0) > 0);

  const feeScheduleBlock =
    showFeeSection && resolvedFeeBill ? (
      <div
        className={`rounded-lg border overflow-hidden ${compact ? 'text-[10px]' : 'text-[11px]'}`}
        style={{ borderColor: palette.primary }}
      >
        <div
          className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 font-bold"
          style={{ backgroundColor: palette.primary, color: primaryText }}
        >
          <span>Termly School Fee Bill &amp; Arrears Schedule</span>
          <span className="font-mono text-[10px] opacity-90">
            {resolvedFeeBill.collectionMode === 'daily'
              ? `Daily Collection (${resolvedFeeBill.termSchoolDays} term days)`
              : resolvedFeeBill.collectionMode === 'weekly'
                ? 'Weekly Collection Plan'
                : 'Termly Bill'}
          </span>
        </div>
        <div className="bg-white/85 overflow-x-auto">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr
                className="border-b text-[10px] font-semibold"
                style={{
                  borderColor: palette.primary,
                  backgroundColor: palette.secondary,
                  color: secondaryText,
                }}
              >
                <th className="px-3 py-1.5">Fee Item</th>
                <th className="px-2 py-1.5 text-center">Mode</th>
                {resolvedFeeBill.collectionMode === 'daily' && (
                  <th className="px-2 py-1.5 text-right">Daily (÷ {resolvedFeeBill.termSchoolDays}d)</th>
                )}
                <th className="px-3 py-1.5 text-right">Termly Amount</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {resolvedFeeBill.items.length === 0 ? (
                <tr>
                  <td
                    colSpan={resolvedFeeBill.collectionMode === 'daily' ? 4 : 3}
                    className="px-3 py-2 text-slate-600"
                  >
                    Termly Tuition &amp; Academic Bill
                  </td>
                </tr>
              ) : (
                resolvedFeeBill.items.map((item) => (
                  <tr key={item.id}>
                    <td className="px-3 py-1.5 font-medium">
                      {item.name}{' '}
                      <span className="opacity-65 text-[9.5px]">({item.category})</span>
                    </td>
                    <td className="px-2 py-1.5 text-center capitalize opacity-75">
                      {item.billingFrequency.replace('_', ' ')}
                    </td>
                    {resolvedFeeBill.collectionMode === 'daily' && (
                      <td className="px-2 py-1.5 text-right font-mono tabular-nums">
                        {formatMoney(item.dailyAmount, school.currency)}
                      </td>
                    )}
                    <td className="px-3 py-1.5 text-right font-mono font-semibold tabular-nums">
                      {formatMoney(item.termlyAmount, school.currency)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
            <tfoot
              className="border-t font-semibold"
              style={{ borderColor: palette.primary, backgroundColor: palette.secondary, color: secondaryText }}
            >
              <tr>
                <td colSpan={resolvedFeeBill.collectionMode === 'daily' ? 2 : 2} className="px-3 py-1">
                  Current Term Fee Subtotal
                </td>
                {resolvedFeeBill.collectionMode === 'daily' && (
                  <td className="px-2 py-1 text-right font-mono tabular-nums">
                    {formatMoney(resolvedFeeBill.dailyPayableRate, school.currency)}/day
                  </td>
                )}
                <td className="px-3 py-1 text-right font-mono tabular-nums">
                  {formatMoney(resolvedFeeBill.currentTermBilledTotal, school.currency)}
                </td>
              </tr>
              <tr>
                <td colSpan={resolvedFeeBill.collectionMode === 'daily' ? 3 : 2} className="px-3 py-1">
                  Arrears from Previous Term
                </td>
                <td className="px-3 py-1 text-right font-mono tabular-nums">
                  {formatMoney(resolvedFeeBill.previousTermArrears, school.currency)}
                </td>
              </tr>
              {resolvedFeeBill.paidAmount > 0 && (
                <tr>
                  <td colSpan={resolvedFeeBill.collectionMode === 'daily' ? 3 : 2} className="px-3 py-1">
                    Less Payments Verified / Paid
                  </td>
                  <td className="px-3 py-1 text-right font-mono tabular-nums text-emerald-700">
                    -{formatMoney(resolvedFeeBill.paidAmount, school.currency)}
                  </td>
                </tr>
              )}
              <tr
                className="border-t font-bold"
                style={{ borderColor: palette.primary, backgroundColor: palette.primary, color: primaryText }}
              >
                <td colSpan={resolvedFeeBill.collectionMode === 'daily' ? 3 : 2} className="px-3 py-1.5">
                  Net Fee Balance Due
                </td>
                <td className="px-3 py-1.5 text-right font-mono tabular-nums">
                  {formatMoney(resolvedFeeBill.netBalanceDue, school.currency)}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>
    ) : null;

  const components = school.assessmentComponents?.length
    ? school.assessmentComponents
    : [
        { id: 'c1', name: 'Class', weight: 30 },
        { id: 'c2', name: 'Exam', weight: 70 },
      ];

  const presentDays = attendanceSummary.present ?? 0;
  const totalDays = attendanceSummary.total ?? 0;
  const excusedDays = attendanceSummary.excused ?? 0;
  const unexcusedDays =
    attendanceSummary.unexcused ?? Math.max(0, totalDays - presentDays - excusedDays);
  const totalAbsences = excusedDays + unexcusedDays;

  const avgScore = marks.length
    ? (marks.reduce((sum, m) => sum + Number(m.totalScore || 0), 0) / marks.length).toFixed(1)
    : '0.0';

  const resolvedTeacher = teacherName?.trim() || school.headteacherName || 'Class Teacher';
  const schoolInitials =
    school.name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 3)
      .map((w) => w[0]?.toUpperCase() || '')
      .join('') || 'SCH';

  const minRows = compact ? Math.max(marks.length, 4) : Math.max(marks.length, 8);
  const emptyFillerCount = Math.max(0, minRows - marks.length);

  const WatermarkLayer =
    rcCfg.showLogoWatermark === false ? null : (
      <div
        aria-hidden="true"
        className="pointer-events-none select-none absolute inset-0 z-20 flex items-center justify-center p-10"
      >
      {school.logoUrl ? (
        <img
          src={school.logoUrl}
          alt=""
          referrerPolicy="no-referrer"
          className="w-[340px] max-w-[68%] max-h-[68%] object-contain"
          style={{ opacity: rcCfg.watermarkOpacity }}
        />
      ) : (
        <div
          className="flex flex-col items-center justify-center rounded-full border-[6px]"
          style={{
            width: compact ? 150 : 280,
            height: compact ? 150 : 280,
            borderColor: palette.primary,
            color: palette.primary,
            opacity: rcCfg.watermarkOpacity,
          }}
        >
          <GraduationCap className={compact ? 'h-12 w-12' : 'h-24 w-24'} />
          <span className={`font-display font-extrabold tracking-widest ${compact ? 'text-xl' : 'text-4xl'}`}>
            {schoolInitials}
          </span>
        </div>
      )}
    </div>
  );

  // TEMPLATE 2: CLASSIC RULED TRANSCRIPT
  if (tplId === 'classic_ruled') {
    return (
      <div
        className={`report-card-printable relative overflow-hidden rounded-xl border-2 shadow-sm ${
          compact ? 'p-4 text-[11px]' : 'p-3.5 sm:p-8 text-xs'
        }`}
        style={{ backgroundColor: palette.surface, color: palette.text, borderColor: palette.primary }}
      >
        {WatermarkLayer}
        <div className="relative z-10 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b-2 pb-3" style={{ borderColor: palette.primary }}>
            <div className="flex items-center gap-3 min-w-0">
              {school.logoUrl ? (
                <img src={school.logoUrl} alt={school.name} referrerPolicy="no-referrer" className={`${compact ? 'h-10 w-10' : 'h-14 w-14'} object-contain shrink-0`} />
              ) : (
                <GraduationCap className="h-10 w-10 shrink-0" style={{ color: palette.primary }} />
              )}
              <div className="min-w-0">
                <div className={`font-display font-extrabold uppercase ${compact ? 'text-sm' : 'text-lg'}`} style={{ color: palette.primary }}>
                  {school.name}
                </div>
                <div className="text-[10.5px] opacity-75">{school.address || school.town}, {school.country} · {school.phone}</div>
              </div>
            </div>
            <div className="text-left sm:text-right">
              <div className={`font-display font-extrabold uppercase tracking-wider ${compact ? 'text-sm' : 'text-lg'}`} style={{ color: palette.primary }}>
                {rcCfg.titleText}
              </div>
              <div className="text-[10.5px] opacity-80">{academicYearName} · {termName}</div>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 border p-2.5 bg-white/70" style={{ borderColor: palette.primary }}>
            <div><span className="opacity-65">Student:</span> <strong>{student.firstName} {student.lastName}</strong></div>
            <div><span className="opacity-65">Student ID:</span> <strong className="font-mono">{student.studentIdCode}</strong></div>
            <div><span className="opacity-65">Class:</span> <strong>{className} ({student.classArm})</strong></div>
            <div><span className="opacity-65">Class Teacher:</span> <strong>{resolvedTeacher}</strong></div>
            <div><span className="opacity-65">Status:</span> <strong>{student.boardingStatus}</strong></div>
            <div><span className="opacity-65">Overall Avg:</span> <strong>{avgScore}%</strong></div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left" style={{ borderColor: palette.primary }}>
              <thead>
                <tr style={{ backgroundColor: palette.primary, color: primaryText }}>
                  <th className="border px-2.5 py-2" style={{ borderColor: palette.primary }}>Subject</th>
                  {components.map((c) => (
                    <th key={c.id} className="border px-2 py-2 text-center" style={{ borderColor: palette.primary }}>
                      {c.name} ({c.weight}%)
                    </th>
                  ))}
                  <th className="border px-2 py-2 text-center" style={{ borderColor: palette.primary }}>Total %</th>
                  <th className="border px-2 py-2 text-center" style={{ borderColor: palette.primary }}>Grade</th>
                  <th className="border px-2.5 py-2" style={{ borderColor: palette.primary }}>Remark</th>
                </tr>
              </thead>
              <tbody>
                {marks.map((m, idx) => (
                  <tr
                    key={m.id}
                    style={idx % 2 === 1 ? { backgroundColor: palette.secondary, color: secondaryText } : undefined}
                  >
                    <td className="border px-2.5 py-1.5 font-semibold" style={{ borderColor: palette.primary }}>
                      {subjects.find((s) => s.id === m.subjectId)?.name || m.subjectId}
                    </td>
                    {components.map((c) => (
                      <td key={c.id} className="border px-2 py-1.5 text-center font-mono tabular-nums" style={{ borderColor: palette.primary }}>
                        {m.componentScores[c.id] ?? 0}
                      </td>
                    ))}
                    <td className="border px-2 py-1.5 text-center font-mono font-bold tabular-nums" style={{ borderColor: palette.primary }}>
                      {m.totalScore.toFixed(1)}%
                    </td>
                    <td className="border px-2 py-1.5 text-center font-bold" style={{ borderColor: palette.primary }}>{m.grade}</td>
                    <td className="border px-2.5 py-1.5" style={{ borderColor: palette.primary }}>
                      {m.remark}{rcCfg.showSubjectRemarks && m.teacherComment ? ` — ${m.teacherComment}` : ''}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {rcCfg.showAttendanceBreakdown && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 border p-2.5 text-center bg-white/70" style={{ borderColor: palette.primary }}>
              <div><div className="opacity-65 text-[10px]">Days Present</div><strong>{presentDays} / {totalDays}</strong></div>
              <div><div className="opacity-65 text-[10px]">Excused</div><strong>{excusedDays}</strong></div>
              <div><div className="opacity-65 text-[10px]">Unexcused</div><strong>{unexcusedDays}</strong></div>
              <div>
                <div className="opacity-65 text-[10px]">Position</div>
                <strong>{rcCfg.showClassPosition && positionText && exam.showPosition ? positionText : '—'}</strong>
              </div>
            </div>
          )}

          {feeScheduleBlock}

          <div className="rounded-md p-3 space-y-1.5" style={{ backgroundColor: palette.secondary, color: secondaryText }}>
            <p><strong>Class Teacher:</strong> {classTeacherComment || 'Consistent effort demonstrated this term.'}</p>
            <p><strong>Headteacher:</strong> {headteacherComment || `Approved by ${school.headteacherName}`}</p>
            {rcCfg.showNextTermDate && school.reopeningDate && (
              <p className="font-semibold">Next Term Reopens: {school.reopeningDate}</p>
            )}
            {rcCfg.footerMotto && (
              <p className="pt-1 text-center italic opacity-80">{rcCfg.footerMotto}</p>
            )}
          </div>
        </div>
      </div>
    );
  }

  // TEMPLATE 3: MODERN EXECUTIVE PERFORMANCE CARD
  if (tplId === 'modern_executive') {
    return (
      <div
        className={`report-card-printable relative overflow-hidden rounded-xl border border-slate-200 shadow-sm ${
          compact ? 'text-[11px]' : 'text-xs'
        }`}
        style={{ backgroundColor: palette.surface, color: palette.text }}
      >
        {WatermarkLayer}
        <div className="relative z-10">
          <div className="p-5 flex flex-wrap items-center justify-between gap-4" style={{ backgroundColor: palette.primary, color: primaryText }}>
            <div className="flex items-center gap-3">
              {school.logoUrl && (
                <div className="h-12 w-12 rounded-xl bg-white p-1.5 shrink-0">
                  <img src={school.logoUrl} alt={school.name} referrerPolicy="no-referrer" className="h-full w-full object-contain" />
                </div>
              )}
              <div>
                <div className="font-display text-base font-extrabold uppercase">{school.name}</div>
                <div className="text-[11px] opacity-85">{academicYearName} · {termName} · {exam.title}</div>
              </div>
            </div>
            <div className="text-left sm:text-right">
              <div className="font-display text-xl font-extrabold uppercase tracking-wide">{rcCfg.titleText}</div>
              <div className="text-[11px] opacity-85">{student.firstName} {student.lastName} · {student.studentIdCode}</div>
            </div>
          </div>

          <div className={`${compact ? 'p-4' : 'p-4 sm:p-6'} space-y-4`}>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="rounded-lg p-3 bg-white/80 border border-slate-200">
                <div className="text-[10px] opacity-65">Class &amp; Arm</div>
                <div className="font-bold">{className} ({student.classArm})</div>
              </div>
              <div className="rounded-lg p-3" style={{ backgroundColor: palette.secondary, color: secondaryText }}>
                <div className="text-[10px] opacity-75">Overall Average</div>
                <div className="font-display text-lg font-extrabold tabular-nums">{avgScore}%</div>
              </div>
              <div className="rounded-lg p-3 bg-white/80 border border-slate-200">
                <div className="text-[10px] opacity-65">Attendance</div>
                <div className="font-bold tabular-nums">{presentDays} / {totalDays} days</div>
              </div>
              <div className="rounded-lg p-3 bg-white/80 border border-slate-200">
                <div className="text-[10px] opacity-65">Position</div>
                <div className="font-bold">{rcCfg.showClassPosition && positionText && exam.showPosition ? positionText : `${marks.length} subjects`}</div>
              </div>
            </div>

            <div className="space-y-2">
              {marks.map((m) => {
                const pct = Math.min(100, Math.max(0, Number(m.totalScore || 0)));
                return (
                  <div key={m.id} className="rounded-lg bg-white/85 border border-slate-200 px-3.5 py-2.5 space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-bold">{subjects.find((s) => s.id === m.subjectId)?.name || m.subjectId}</span>
                      <span className="font-mono font-bold tabular-nums">
                        {pct.toFixed(1)}% · {m.grade} ({m.remark})
                      </span>
                    </div>
                    <div className="h-2 w-full rounded-full bg-slate-200 overflow-hidden">
                      <div className="h-full rounded-full" style={{ width: `${pct}%`, backgroundColor: palette.primary }} />
                    </div>
                  </div>
                );
              })}
            </div>

            {feeScheduleBlock}

            <div className="rounded-lg p-3.5 space-y-1" style={{ backgroundColor: palette.secondary, color: secondaryText }}>
              <p><strong>Class Teacher ({resolvedTeacher}):</strong> {classTeacherComment || 'Consistent effort demonstrated this term.'}</p>
              <p><strong>Headteacher:</strong> {headteacherComment || `Approved by ${school.headteacherName}`}</p>
              {rcCfg.showNextTermDate && school.reopeningDate && (
                <p className="font-semibold pt-1">Next Term Reopens: {school.reopeningDate}</p>
              )}
              {rcCfg.footerMotto && (
                <p className="pt-1 text-center italic opacity-80">{rcCfg.footerMotto}</p>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }

  // TEMPLATE 4: COMPACT SHS / JHS LEDGER
  if (tplId === 'compact_transcript') {
    return (
      <div
        className={`report-card-printable relative overflow-hidden rounded-xl border border-slate-300 shadow-sm ${
          compact ? 'p-4 text-[10.5px]' : 'p-3.5 sm:p-6 text-xs'
        }`}
        style={{ backgroundColor: palette.surface, color: palette.text }}
      >
        {WatermarkLayer}
        <div className="relative z-10 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-2.5" style={{ borderColor: palette.primary }}>
            <div className="min-w-0">
              <div className="font-display text-sm font-extrabold uppercase" style={{ color: palette.primary }}>
                {school.name} — {rcCfg.titleText}
              </div>
              <div className="text-[10.5px]">
                {student.firstName} {student.lastName} ({student.studentIdCode}) · {className} ({student.classArm}) · {academicYearName} ({termName})
              </div>
            </div>
            {school.logoUrl && (
              <img src={school.logoUrl} alt={school.name} referrerPolicy="no-referrer" className="h-10 w-10 object-contain shrink-0" />
            )}
          </div>

          <div className="overflow-x-auto max-w-full">
            <table className="w-full min-w-[460px] text-left border-collapse">
              <thead>
                <tr style={{ backgroundColor: palette.primary, color: primaryText }}>
                  <th className="px-2 py-1.5">Subject</th>
                  {components.map((c) => (
                    <th key={c.id} className="px-2 py-1.5 text-center">{c.name} ({c.weight}%)</th>
                  ))}
                  <th className="px-2 py-1.5 text-center">Total</th>
                  <th className="px-2 py-1.5 text-center">Grade</th>
                  <th className="px-2 py-1.5">Standing</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {marks.map((m, idx) => (
                  <tr key={m.id} style={idx % 2 === 1 ? { backgroundColor: palette.secondary, color: secondaryText } : undefined}>
                    <td className="px-2 py-1.5 font-semibold">{subjects.find((s) => s.id === m.subjectId)?.name || m.subjectId}</td>
                    {components.map((c) => (
                      <td key={c.id} className="px-2 py-1.5 text-center font-mono">{m.componentScores[c.id] ?? 0}</td>
                    ))}
                    <td className="px-2 py-1.5 text-center font-mono font-bold">{m.totalScore.toFixed(1)}%</td>
                    <td className="px-2 py-1.5 text-center font-bold">{m.grade}</td>
                    <td className="px-2 py-1.5">{m.remark}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="flex flex-wrap justify-between gap-2 border-t pt-2 text-[10.5px]" style={{ borderColor: palette.primary }}>
            <span>Average: <strong>{avgScore}%</strong> · Attendance: <strong>{presentDays}/{totalDays}</strong></span>
            <span>Teacher: {resolvedTeacher} · Next Term: {school.reopeningDate || 'TBA'}</span>
          </div>

          {feeScheduleBlock}
        </div>
      </div>
    );
  }

  // TEMPLATE 1 (DEFAULT): 'pill_grid' (Basic-High-School-Report-Card-2.webp)
  return (
    <div
      className={`report-card-printable relative overflow-hidden rounded-xl border border-slate-200 shadow-sm ${
        compact ? 'p-4 text-[11px]' : 'p-3.5 sm:p-9 text-xs'
      }`}
      style={{
        backgroundColor: palette.surface,
        color: palette.text,
      }}
    >
      {WatermarkLayer}

      {/* Foreground Content */}
      <div className="relative z-10 space-y-4">
        <div className="flex flex-col items-center text-center space-y-1">
          <div className="flex items-center justify-center gap-2.5">
            {school.logoUrl ? (
              <img
                src={school.logoUrl}
                alt={`${school.name} crest`}
                referrerPolicy="no-referrer"
                className={`${compact ? 'h-5 w-5' : 'h-8 w-8'} object-contain shrink-0`}
              />
            ) : (
              <GraduationCap
                className={compact ? 'h-5 w-5 shrink-0' : 'h-7 w-7 shrink-0'}
                style={{ color: palette.text }}
              />
            )}
            <span className={`font-medium tracking-tight ${compact ? 'text-sm' : 'text-lg sm:text-xl'}`}>
              {school.name}
            </span>
          </div>
          <h2
            className={`font-display font-extrabold uppercase tracking-wider leading-none ${
              compact ? 'text-xl' : 'text-3xl sm:text-4xl'
            }`}
            style={{ color: palette.primary }}
          >
            {rcCfg.titleText}
          </h2>
        </div>

        <div className={`grid grid-cols-1 sm:grid-cols-2 gap-x-8 ${compact ? 'gap-y-1.5 text-[10px]' : 'gap-y-2.5 text-xs'}`}>
          <div className="flex items-end gap-2">
            <span className="font-semibold whitespace-nowrap w-32 shrink-0">Student Name</span>
            <span className="font-semibold shrink-0">:</span>
            <span className="flex-1 border-b pb-0.5 font-medium truncate" style={{ borderColor: palette.text }}>
              {student.firstName} {student.lastName} ({student.studentIdCode})
            </span>
          </div>
          <div className="flex items-end gap-2">
            <span className="font-semibold whitespace-nowrap w-28 shrink-0">School Year</span>
            <span className="font-semibold shrink-0">:</span>
            <span className="flex-1 border-b pb-0.5 font-medium truncate" style={{ borderColor: palette.text }}>
              {academicYearName} · {termName}
            </span>
          </div>
          <div className="flex items-end gap-2">
            <span className="font-semibold whitespace-nowrap w-32 shrink-0">Level and Section.</span>
            <span className="font-semibold shrink-0">:</span>
            <span className="flex-1 border-b pb-0.5 font-medium truncate" style={{ borderColor: palette.text }}>
              {className}
              {student.classArm ? ` (${student.classArm})` : ''}
            </span>
          </div>
          <div className="flex items-end gap-2">
            <span className="font-semibold whitespace-nowrap w-28 shrink-0">Teacher&apos;s Name</span>
            <span className="font-semibold shrink-0">:</span>
            <span className="flex-1 border-b pb-0.5 font-medium truncate" style={{ borderColor: palette.text }}>
              {resolvedTeacher}
            </span>
          </div>
        </div>

        {rcCfg.showGradingScale && (
          <div
            className={`rounded-md border bg-white/75 ${compact ? 'px-2.5 py-1.5' : 'px-4 py-2.5'}`}
            style={{ borderColor: palette.text }}
          >
            <div className={`grid grid-cols-1 sm:grid-cols-3 gap-x-4 gap-y-1 ${compact ? 'text-[9.5px]' : 'text-[11px]'}`}>
              {(school.gradingScale || []).map((band) => (
                <div key={band.grade} className="leading-snug">
                  <strong className="font-bold">{band.grade}</strong> ({band.remark}) = {band.minScore} to {band.maxScore}
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="space-y-2 overflow-x-auto">
          <div
            className="grid gap-2 min-w-[540px]"
            style={{
              gridTemplateColumns: `minmax(145px, 2.2fr) repeat(${components.length}, minmax(52px, 0.9fr)) minmax(120px, 1.8fr)`,
            }}
          >
            <div className="rounded-md px-3 py-2 text-center font-semibold" style={{ backgroundColor: palette.primary, color: primaryText }}>
              Subject
            </div>
            {components.map((comp) => (
              <div
                key={comp.id}
                className="rounded-md px-1.5 py-2 text-center font-semibold leading-tight flex items-center justify-center"
                style={{ backgroundColor: palette.primary, color: primaryText }}
              >
                <span className="truncate" title={`${comp.name} (${comp.weight}%)`}>
                  {comp.name} ({comp.weight}%)
                </span>
              </div>
            ))}
            <div className="rounded-md px-3 py-2 text-center font-semibold" style={{ backgroundColor: palette.primary, color: primaryText }}>
              Final Grade
            </div>

            {marks.map((mark) => {
              const subjName = subjects.find((s) => s.id === mark.subjectId)?.name || mark.subjectId;
              return (
                <React.Fragment key={mark.id}>
                  <div
                    className="rounded-md px-3 py-2.5 text-center font-medium flex items-center justify-center"
                    style={{ backgroundColor: palette.secondary, color: secondaryText }}
                  >
                    {subjName}
                  </div>
                  {components.map((comp) => (
                    <div
                      key={`${mark.id}_${comp.id}`}
                      className="rounded-md px-2 py-2.5 text-center font-mono font-semibold tabular-nums flex items-center justify-center"
                      style={{ backgroundColor: palette.secondary, color: secondaryText }}
                    >
                      {mark.componentScores[comp.id] ?? 0}
                    </div>
                  ))}
                  <div
                    className="rounded-md px-3 py-2.5 text-center font-semibold tabular-nums flex items-center justify-center"
                    style={{ backgroundColor: palette.secondary, color: secondaryText }}
                  >
                    {mark.totalScore.toFixed(0)}% · {mark.grade} ({mark.remark})
                  </div>
                </React.Fragment>
              );
            })}

            {Array.from({ length: emptyFillerCount }).map((_, idx) => (
              <React.Fragment key={`empty_${idx}`}>
                <div className="rounded-md px-3 py-2.5 h-9" style={{ backgroundColor: palette.secondary, color: secondaryText }} />
                {components.map((comp) => (
                  <div key={`empty_${idx}_${comp.id}`} className="rounded-md px-2 py-2.5 h-9" style={{ backgroundColor: palette.secondary, color: secondaryText }} />
                ))}
                <div className="rounded-md px-3 py-2.5 h-9" style={{ backgroundColor: palette.secondary, color: secondaryText }} />
              </React.Fragment>
            ))}
          </div>
        </div>

        <div className={`grid grid-cols-1 ${rcCfg.showAttendanceBreakdown ? 'md:grid-cols-2' : ''} gap-5 pt-2 items-stretch`}>
          {rcCfg.showAttendanceBreakdown && (
            <div className="space-y-2 flex flex-col">
              <div className="rounded-md px-4 py-2 text-center font-semibold" style={{ backgroundColor: palette.primary, color: primaryText }}>
                Attendance
              </div>
              <div className="space-y-2 flex-1 flex flex-col justify-between">
                {[
                  { label: 'Days Present', val: presentDays },
                  { label: 'Excused Absences', val: excusedDays },
                  { label: 'Unexcused Absences', val: unexcusedDays },
                  { label: 'Total Absences', val: totalAbsences },
                ].map((row) => (
                  <div key={row.label} className="grid grid-cols-[1fr_92px] gap-2">
                    <div className="rounded-md px-3 py-2 text-center font-semibold" style={{ backgroundColor: palette.secondary, color: secondaryText }}>
                      {row.label}
                    </div>
                    <div className="rounded-md px-3 py-2 text-center font-mono font-bold tabular-nums" style={{ backgroundColor: palette.secondary, color: secondaryText }}>
                      {row.val}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="space-y-2 flex flex-col">
            <div className="rounded-md px-4 py-2 text-center font-semibold" style={{ backgroundColor: palette.primary, color: primaryText }}>
              Additional Remarks
            </div>
            <div className="rounded-md p-4 flex-1 flex flex-col justify-between gap-3" style={{ backgroundColor: palette.secondary, color: secondaryText }}>
              <div className="space-y-1.5 text-[11px] leading-relaxed">
                <div className="font-bold flex flex-wrap items-center justify-between gap-2 border-b border-black/10 pb-1">
                  <span>Overall Average: {avgScore}%</span>
                  {rcCfg.showClassPosition && positionText && exam.showPosition && <span>Class Position: {positionText}</span>}
                </div>
                <p>
                  <strong>Class Teacher:</strong> {classTeacherComment || 'Consistent effort demonstrated this term.'}
                </p>
                <p>
                  <strong>Headteacher:</strong> {headteacherComment || `Approved by ${school.headteacherName}`}
                </p>
                {rcCfg.showNextTermDate && school.reopeningDate && (
                  <p className="font-semibold pt-0.5">Next Term Reopens: {school.reopeningDate}</p>
                )}
              </div>

              <div className="grid grid-cols-2 gap-4 pt-2 text-[10px]">
                <div className="border-t border-black/30 pt-1 truncate">{rcCfg.classTeacherSignatureLabel || 'Class Teacher Signature'}</div>
                <div className="border-t border-black/30 pt-1 truncate">{rcCfg.headteacherSignatureLabel || 'Headteacher Signature'}</div>
              </div>
              {rcCfg.footerMotto && (
                <div className="text-center text-[10px] italic opacity-75 pt-0.5">{rcCfg.footerMotto}</div>
              )}
            </div>
          </div>
        </div>

        {feeScheduleBlock}
      </div>
    </div>
  );
};

interface ReportCardPreviewModalProps extends ReportCardSheetProps {
  open: boolean;
  onClose: () => void;
}

export const ReportCardPreviewModal: React.FC<ReportCardPreviewModalProps> = ({
  open,
  onClose,
  ...sheetProps
}) => {
  const [downloading, setDownloading] = useState(false);

  const handlePrint = () => {
    document.body.classList.add('printing-report-card');
    const cleanup = () => {
      document.body.classList.remove('printing-report-card');
      window.removeEventListener('afterprint', cleanup);
    };
    window.addEventListener('afterprint', cleanup);
    window.print();
    setTimeout(cleanup, 1500);
  };

  const handleDownloadPdf = async () => {
    setDownloading(true);
    try {
      await downloadReportCardPdf(sheetProps);
    } finally {
      setDownloading(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Terminal Report Card — ${sheetProps.student.firstName} ${sheetProps.student.lastName}`}
      subtitle={`${sheetProps.school.name} · ${sheetProps.academicYearName} · ${sheetProps.termName}`}
      maxWidth="max-w-4xl"
    >
      <div className="space-y-4">
        <div className="no-print flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3 dark:border-slate-800">
          <p className="text-xs text-slate-500">
            Formatted with {sheetProps.school.name}&apos;s configured report card template, colors, and school logo watermark.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" variant="outline" onClick={handlePrint}>
              <Printer className="h-3.5 w-3.5" /> Print
            </Button>
            <Button size="sm" onClick={handleDownloadPdf} disabled={downloading}>
              <FileDown className="h-3.5 w-3.5" /> {downloading ? 'Generating PDF...' : 'Download PDF'}
            </Button>
          </div>
        </div>

        <ReportCardSheet {...sheetProps} />
      </div>
    </Modal>
  );
};
