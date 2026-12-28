import React, { useMemo, useState } from 'react';
import { jsPDF } from 'jspdf';
import { Download, Eye, EyeOff, FileText, Loader2, Shield } from 'lucide-react';
import type {
  ClassRoom,
  Employee,
  School,
  Subject,
  TimetablePeriodTemplate,
  TimetableSlot,
} from '../../types/edugap';
import { Button, Select } from '../ui/Primitives';

interface DepartmentTimetableSheetProps {
  school: School;
  departmentName: string;
  deptClasses: ClassRoom[];
  subjects: Subject[];
  employees: Employee[];
  slots: TimetableSlot[];
  periods: TimetablePeriodTemplate[];
  selectedArm: string;
  onArmChange?: (arm: string) => void;
  canEdit: boolean;
  onCellClick: (
    cls: ClassRoom,
    arm: string,
    day: string,
    period: TimetablePeriodTemplate,
    existingSlot?: TimetableSlot
  ) => void;
  onDownloadWord: () => void;
  downloadingWord: boolean;
}

const SHEET_DAYS: Array<{ key: string; short: string }> = [
  { key: 'Monday', short: 'MON' },
  { key: 'Tuesday', short: 'TUES' },
  { key: 'Wednesday', short: 'WED' },
  { key: 'Thursday', short: 'THURS' },
  { key: 'Friday', short: 'FRI' },
];

const LEVEL_PALETTE: Array<{
  badgeBg: string;
  text: string;
  badgeRgb: [number, number, number];
  textRgb: [number, number, number];
}> = [
  { badgeBg: '#E60000', text: '#CC0000', badgeRgb: [230, 0, 0], textRgb: [204, 0, 0] },
  { badgeBg: '#0070C0', text: '#0070C0', badgeRgb: [0, 112, 192], textRgb: [0, 112, 192] },
  { badgeBg: '#7030A0', text: '#7030A0', badgeRgb: [112, 48, 160], textRgb: [112, 48, 160] },
  { badgeBg: '#008055', text: '#008055', badgeRgb: [0, 128, 85], textRgb: [0, 128, 85] },
  { badgeBg: '#D97706', text: '#B45309', badgeRgb: [217, 119, 6], textRgb: [180, 83, 9] },
];

function formatTime12h(hhmm: string): string {
  const [hStr, mStr] = String(hhmm || '08:00').split(':');
  const h = Number(hStr);
  const m = Number(mStr);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return hhmm;
  const suffix = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(m).padStart(2, '0')}${suffix}`;
}

function getLevelBadgeText(deptName: string, cls: ClassRoom, idx: number): string {
  const isJhs = /junior|jhs/i.test(deptName);
  const numMatch = cls.name.match(/(\d+)/);
  if (numMatch) {
    const n = Number(numMatch[1]);
    if (isJhs && n >= 7) return String(n - 6);
    return String(n);
  }
  return String(idx + 1);
}

function getAssemblyTimeRange(deptName: string, sortedPeriods: TimetablePeriodTemplate[]): [string, string] {
  const firstStart = sortedPeriods[0]?.startTime || '07:20';
  if (/primary|kg|nursery/i.test(deptName) && firstStart >= '07:30') {
    return ['7:00AM', '7:30AM'];
  }
  return ['7:00AM', formatTime12h(firstStart)];
}

function getClosingTimeRange(sortedPeriods: TimetablePeriodTemplate[]): [string, string] {
  const lastEnd = sortedPeriods[sortedPeriods.length - 1]?.endTime || '14:10';
  if (lastEnd < '15:00') {
    return [formatTime12h(lastEnd), '3:00PM'];
  }
  return [formatTime12h(lastEnd), formatTime12h(lastEnd)];
}

function findSlotForCell(
  slots: TimetableSlot[],
  classId: string,
  arm: string,
  day: string,
  period: TimetablePeriodTemplate
): TimetableSlot | undefined {
  const exact = slots.find(
    (s) =>
      s.classId === classId &&
      (s.arm || 'A') === arm &&
      s.day.toLowerCase() === day.toLowerCase() &&
      s.startTime === period.startTime &&
      s.endTime === period.endTime
  );
  if (exact) return exact;
  // Fallback: match overlapping start time or any arm if arm A is empty
  return slots.find(
    (s) =>
      s.classId === classId &&
      s.day.toLowerCase() === day.toLowerCase() &&
      s.startTime === period.startTime &&
      s.endTime === period.endTime
  );
}

function getShortTeacherName(emp?: Employee): string {
  if (!emp?.fullName) return '';
  const parts = emp.fullName.trim().split(/\s+/);
  if (parts.length === 1) return parts[0];
  return `${parts[0][0]}. ${parts[parts.length - 1]}`;
}

function drawVerticalSpacedText(
  doc: jsPDF,
  text: string,
  x: number,
  y: number,
  w: number,
  h: number,
  opts: { color: [number, number, number]; fontSize: number; letterGap?: number }
) {
  const chars = text.split('');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(opts.fontSize);
  doc.setTextColor(opts.color[0], opts.color[1], opts.color[2]);

  const gap = opts.letterGap ?? 0.9;
  const lineH = opts.fontSize * 0.3528 + gap;
  const totalH = chars.length * lineH - gap;
  const startY = y + (h - totalH) / 2 + opts.fontSize * 0.28;

  chars.forEach((ch, i) => {
    if (ch === ' ') return;
    doc.text(ch, x + w / 2, startY + i * lineH, { align: 'center' });
  });
}

async function fetchImageAsDataUrl(url?: string): Promise<string | null> {
  if (!url) return null;
  if (url.startsWith('data:image/')) return url;
  try {
    const res = await fetch(url, { mode: 'cors' });
    if (!res.ok) return null;
    const blob = await res.blob();
    return await new Promise<string | null>((resolve) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(typeof reader.result === 'string' ? reader.result : null);
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}

interface DayPeriodCellPlan {
  kind: 'slot' | 'wed_classes' | 'fri_worship' | 'empty';
  rowSpan: number;
  skip: boolean;
  slot?: TimetableSlot;
  mergedAcrossAll?: boolean;
}

export const DepartmentTimetableSheet: React.FC<DepartmentTimetableSheetProps> = ({
  school,
  departmentName,
  deptClasses,
  subjects,
  employees,
  slots,
  periods,
  selectedArm,
  onArmChange,
  canEdit,
  onCellClick,
  onDownloadWord,
  downloadingWord,
}) => {
  const [showTeachers, setShowTeachers] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);

  const isJhs = /junior|jhs/i.test(departmentName);
  const levelHeaderLabel = isJhs ? 'FORM' : 'BASIC';

  const subjectById = useMemo(() => new Map(subjects.map((s) => [s.id, s])), [subjects]);
  const empById = useMemo(() => new Map(employees.map((e) => [e.id, e])), [employees]);

  const sortedPeriods = useMemo(
    () => [...periods].sort((a, b) => a.startTime.localeCompare(b.startTime)),
    [periods]
  );

  const firstLessonId = useMemo(
    () => sortedPeriods.find((p) => !p.isBreak)?.id,
    [sortedPeriods]
  );

  const availableArms = useMemo(() => {
    const set = new Set<string>();
    deptClasses.forEach((c) => {
      if (c.arms && c.arms.length > 0) c.arms.forEach((a) => set.add(a));
      else set.add('A');
    });
    return Array.from(set).sort();
  }, [deptClasses]);

  const effectiveArm = availableArms.includes(selectedArm) ? selectedArm : availableArms[0] || 'A';

  const assemblyRange = useMemo(
    () => getAssemblyTimeRange(departmentName, sortedPeriods),
    [departmentName, sortedPeriods]
  );
  const closingRange = useMemo(() => getClosingTimeRange(sortedPeriods), [sortedPeriods]);

  const totalBodyRows = SHEET_DAYS.length * Math.max(1, deptClasses.length);

  // Build rowSpan cell plan per day × period × classIndex so shared Upper/Lower Primary subjects merge vertically
  const cellPlans = useMemo(() => {
    const map = new Map<string, DayPeriodCellPlan>();
    const classCount = deptClasses.length;
    if (classCount === 0) return map;

    SHEET_DAYS.forEach((day) => {
      sortedPeriods.forEach((period) => {
        if (period.isBreak) return;

        const rowSlots = deptClasses.map((cls) =>
          findSlotForCell(slots, cls.id, effectiveArm, day.key, period)
        );
        const allEmpty = rowSlots.every((s) => !s);

        if (allEmpty && day.key === 'Wednesday' && period.id === firstLessonId) {
          deptClasses.forEach((_, cIdx) => {
            map.set(`${day.key}_${period.id}_${cIdx}`, {
              kind: 'wed_classes',
              rowSpan: cIdx === 0 ? classCount : 0,
              skip: cIdx > 0,
              mergedAcrossAll: true,
            });
          });
          return;
        }

        if (allEmpty && day.key === 'Friday' && period.id === firstLessonId) {
          deptClasses.forEach((_, cIdx) => {
            map.set(`${day.key}_${period.id}_${cIdx}`, {
              kind: 'fri_worship',
              rowSpan: cIdx === 0 ? classCount : 0,
              skip: cIdx > 0,
              mergedAcrossAll: true,
            });
          });
          return;
        }

        let i = 0;
        while (i < classCount) {
          const cur = rowSlots[i];
          if (!cur) {
            map.set(`${day.key}_${period.id}_${i}`, {
              kind: 'empty',
              rowSpan: 1,
              skip: false,
            });
            i += 1;
            continue;
          }

          let span = 1;
          while (i + span < classCount) {
            const nxt = rowSlots[i + span];
            if (
              nxt &&
              nxt.subjectId === cur.subjectId &&
              (!showTeachers || (nxt.teacherId || '') === (cur.teacherId || ''))
            ) {
              span += 1;
            } else {
              break;
            }
          }

          map.set(`${day.key}_${period.id}_${i}`, {
            kind: 'slot',
            rowSpan: span,
            skip: false,
            slot: cur,
            mergedAcrossAll: span === classCount && classCount > 1,
          });
          for (let k = 1; k < span; k += 1) {
            map.set(`${day.key}_${period.id}_${i + k}`, {
              kind: 'slot',
              rowSpan: 0,
              skip: true,
              slot: rowSlots[i + k],
            });
          }
          i += span;
        }
      });
    });

    return map;
  }, [deptClasses, sortedPeriods, slots, effectiveArm, firstLessonId, showTeachers]);

  const handleDownloadPdf = async () => {
    if (deptClasses.length === 0 || sortedPeriods.length === 0) return;
    setExportingPdf(true);
    try {
      const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
      const pageW = 297;
      const pageH = 210;
      const marginX = 8;
      const headerTopY = 8;

      // School crest left & right (when available as data URL or CORS-friendly image)
      const logoData = await fetchImageAsDataUrl(school.logoUrl);
      if (logoData) {
        try {
          const fmt = logoData.includes('image/jpeg') || logoData.includes('image/jpg') ? 'JPEG' : 'PNG';
          doc.addImage(logoData, fmt, marginX + 4, headerTopY, 20, 20);
          doc.addImage(logoData, fmt, pageW - marginX - 24, headerTopY, 20, 20);
        } catch {
          // Ignore unsupported image format silently
        }
      }

      // Title banner
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(17, 24, 39);
      doc.setFontSize(17);
      doc.text((school.name || 'SCHOOL NAME').toUpperCase(), pageW / 2, headerTopY + 9, {
        align: 'center',
      });
      doc.setFontSize(13.5);
      doc.text(
        `ACADEMIC YEAR TIME TABLE (${departmentName.toUpperCase()})`,
        pageW / 2,
        headerTopY + 18,
        { align: 'center' }
      );

      // Compute column widths
      const tableX = marginX;
      const tableY = 33;
      const tableW = pageW - marginX * 2;
      const headerH = 11.5;
      const tableH = pageH - tableY - 8;
      const bodyH = tableH - headerH;
      const rowH = bodyH / (SHEET_DAYS.length * deptClasses.length);

      const dayW = 16;
      const assemblyW = 14;
      const levelW = 13;
      const closingW = 14;
      const breakW = 11.5;
      const breakCount = sortedPeriods.filter((p) => p.isBreak).length;
      const lessonCount = Math.max(1, sortedPeriods.length - breakCount);
      const lessonW = (tableW - (dayW + assemblyW + levelW + closingW + breakCount * breakW)) / lessonCount;

      const colXs: number[] = [];
      let cx = tableX;
      const dayX = cx;
      cx += dayW;
      const assemblyX = cx;
      cx += assemblyW;
      const levelX = cx;
      cx += levelW;
      sortedPeriods.forEach((p) => {
        colXs.push(cx);
        cx += p.isBreak ? breakW : lessonW;
      });
      const closingX = cx;

      // Helper for bordered cell
      const drawRect = (
        x: number,
        y: number,
        w: number,
        h: number,
        fill?: [number, number, number]
      ) => {
        doc.setDrawColor(17, 24, 39);
        doc.setLineWidth(0.32);
        if (fill) {
          doc.setFillColor(fill[0], fill[1], fill[2]);
          doc.rect(x, y, w, h, 'FD');
        } else {
          doc.rect(x, y, w, h, 'S');
        }
      };

      // Header Row
      drawRect(dayX, tableY, dayW, headerH, [255, 255, 255]);
      drawRect(assemblyX, tableY, assemblyW, headerH, [255, 255, 255]);
      drawRect(levelX, tableY, levelW, headerH, [255, 255, 255]);
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(17, 24, 39);
      doc.setFontSize(8);
      doc.text('DAYS', dayX + dayW / 2, tableY + headerH / 2 + 1.2, { align: 'center' });
      doc.setFontSize(6.5);
      doc.text(assemblyRange[0], assemblyX + assemblyW / 2, tableY + 4.4, { align: 'center' });
      doc.text(assemblyRange[1], assemblyX + assemblyW / 2, tableY + 8.3, { align: 'center' });
      doc.setFontSize(7.5);
      doc.text(levelHeaderLabel, levelX + levelW / 2, tableY + headerH / 2 + 1.2, { align: 'center' });

      sortedPeriods.forEach((p, idx) => {
        const w = p.isBreak ? breakW : lessonW;
        drawRect(colXs[idx], tableY, w, headerH, [255, 255, 255]);
        doc.setFontSize(p.isBreak ? 5.8 : 6.7);
        doc.text(formatTime12h(p.startTime), colXs[idx] + w / 2, tableY + 4.4, { align: 'center' });
        doc.text(formatTime12h(p.endTime), colXs[idx] + w / 2, tableY + 8.3, { align: 'center' });
      });

      drawRect(closingX, tableY, closingW, headerH, [255, 255, 255]);
      doc.setFontSize(6.5);
      doc.text(closingRange[0], closingX + closingW / 2, tableY + 4.4, { align: 'center' });
      doc.text(closingRange[1], closingX + closingW / 2, tableY + 8.3, { align: 'center' });

      // Full-height green vertical MORNING ASSEMBLY column
      drawRect(assemblyX, tableY + headerH, assemblyW, bodyH, [0, 176, 80]);
      drawVerticalSpacedText(doc, 'MORNING ASSEMBLY', assemblyX, tableY + headerH, assemblyW, bodyH, {
        color: [17, 24, 39],
        fontSize: 9.5,
        letterGap: 2.2,
      });

      // Full-height green vertical BREAK columns
      sortedPeriods.forEach((p, idx) => {
        if (!p.isBreak) return;
        drawRect(colXs[idx], tableY + headerH, breakW, bodyH, [0, 176, 80]);
        drawVerticalSpacedText(doc, 'BREAK', colXs[idx], tableY + headerH, breakW, bodyH, {
          color: [17, 24, 39],
          fontSize: 16,
          letterGap: 14,
        });
      });

      // Day rows
      SHEET_DAYS.forEach((day, dIdx) => {
        const dayTopY = tableY + headerH + dIdx * deptClasses.length * rowH;
        const dayH = deptClasses.length * rowH;

        // DAYS cell
        drawRect(dayX, dayTopY, dayW, dayH, [255, 255, 255]);
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(8.2);
        doc.setTextColor(17, 24, 39);
        doc.text(day.short, dayX + dayW / 2, dayTopY + dayH / 2 + 1.2, { align: 'center' });

        // Closing cell (green CLASSES / yellow PLC on Wed)
        const isWed = day.key === 'Wednesday';
        drawRect(closingX, dayTopY, closingW, dayH, isWed ? [255, 255, 0] : [0, 176, 80]);
        drawVerticalSpacedText(doc, isWed ? 'PLC' : 'CLASSES', closingX, dayTopY, closingW, dayH, {
          color: [17, 24, 39],
          fontSize: isWed ? 8.2 : 6.7,
          letterGap: isWed ? 2.4 : 0.7,
        });

        // FORM / BASIC badges
        deptClasses.forEach((cls, cIdx) => {
          const palette = LEVEL_PALETTE[cIdx % LEVEL_PALETTE.length];
          const cy = dayTopY + cIdx * rowH;
          drawRect(levelX, cy, levelW, rowH, palette.badgeRgb);
          doc.setFont('helvetica', 'bold');
          doc.setFontSize(Math.min(13, rowH * 0.65));
          doc.setTextColor(255, 255, 255);
          doc.text(getLevelBadgeText(departmentName, cls, cIdx), levelX + levelW / 2, cy + rowH / 2 + 1.6, {
            align: 'center',
          });
        });

        // Lesson cells
        sortedPeriods.forEach((period, pIdx) => {
          if (period.isBreak) return;
          const x = colXs[pIdx];
          deptClasses.forEach((_, cIdx) => {
            const plan = cellPlans.get(`${day.key}_${period.id}_${cIdx}`);
            if (!plan || plan.skip) return;
            const y = dayTopY + cIdx * rowH;
            const h = plan.rowSpan * rowH;

            if (plan.kind === 'wed_classes') {
              drawRect(x, y, lessonW, h, [255, 255, 0]);
              doc.setFont('helvetica', 'bold');
              doc.setFontSize(8.2);
              doc.setTextColor(17, 24, 39);
              doc.text('CLASSES', x + lessonW / 2, y + h / 2 + 1.2, { align: 'center' });
              return;
            }
            if (plan.kind === 'fri_worship') {
              drawRect(x, y, lessonW, h, [255, 255, 255]);
              doc.setFont('helvetica', 'bold');
              doc.setFontSize(8.2);
              doc.setTextColor(17, 24, 39);
              doc.text('WORSHIP', x + lessonW / 2, y + h / 2 + 1.2, { align: 'center' });
              return;
            }

            drawRect(x, y, lessonW, h, [255, 255, 255]);
            if (plan.kind === 'slot' && plan.slot) {
              const subName = (subjectById.get(plan.slot.subjectId)?.name || 'SUBJECT').toUpperCase();
              const colorRgb = plan.mergedAcrossAll
                ? LEVEL_PALETTE[0].textRgb
                : LEVEL_PALETTE[cIdx % LEVEL_PALETTE.length].textRgb;
              doc.setFont('helvetica', 'bold');
              doc.setTextColor(colorRgb[0], colorRgb[1], colorRgb[2]);
              const fontSize = plan.rowSpan > 1 ? 8 : 6.8;
              doc.setFontSize(fontSize);
              const wrapped = doc.splitTextToSize(subName, lessonW - 2.2) as string[];
              const teacherShort = showTeachers ? getShortTeacherName(empById.get(plan.slot.teacherId)) : '';
              const lines = teacherShort ? [...wrapped, `(${teacherShort})`] : wrapped;
              const lineStep = fontSize * 0.41;
              const startY = y + h / 2 - ((lines.length - 1) * lineStep) / 2 + fontSize * 0.14;
              lines.forEach((line, li) => {
                if (teacherShort && li === lines.length - 1) {
                  doc.setFont('helvetica', 'normal');
                  doc.setFontSize(5.4);
                  doc.setTextColor(75, 85, 99);
                }
                doc.text(line, x + lessonW / 2, startY + li * lineStep, { align: 'center' });
              });
            }
          });
        });
      });

      const safeCode = (school.schoolCode || 'EDUGAP').replace(/[^a-zA-Z0-9_-]/g, '');
      const safeDept = departmentName.replace(/[^a-zA-Z0-9]+/g, '_');
      doc.save(`${safeCode}_${safeDept}_Timetable.pdf`);
    } finally {
      setExportingPdf(false);
    }
  };

  const CrestBadge = () =>
    school.logoUrl ? (
      <img
        src={school.logoUrl}
        alt={`${school.name} crest`}
        className="h-14 w-14 sm:h-16 sm:w-16 object-contain rounded-full border border-slate-300 bg-white p-0.5 shrink-0"
      />
    ) : (
      <div className="h-14 w-14 sm:h-16 sm:w-16 rounded-full border-2 border-slate-900 bg-slate-50 flex flex-col items-center justify-center text-slate-900 shrink-0">
        <Shield className="h-6 w-6 stroke-[1.75]" />
        <span className="text-[7px] font-bold tracking-wider uppercase mt-0.5">
          {(school.schoolCode || 'SCH').slice(0, 5)}
        </span>
      </div>
    );

  return (
    <div className="space-y-3">
      {/* Compact Sheet Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 px-3 py-2 dark:bg-slate-800/40">
        <div className="flex flex-wrap items-center gap-2.5">
          {availableArms.length > 1 && onArmChange && (
            <div className="flex items-center gap-1.5">
              <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">Arm:</span>
              <Select
                className="h-8 w-24 text-xs"
                value={effectiveArm}
                onChange={(e) => onArmChange(e.target.value)}
              >
                {availableArms.map((arm) => (
                  <option key={arm} value={arm}>
                    Arm {arm}
                  </option>
                ))}
              </Select>
            </div>
          )}
          <button
            type="button"
            onClick={() => setShowTeachers((prev) => !prev)}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 cursor-pointer"
          >
            {showTeachers ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
            <span>{showTeachers ? 'Hide Teachers' : 'Show Teachers'}</span>
          </button>
          {canEdit && (
            <span className="text-[11px] text-slate-500 dark:text-slate-400">
              Click any cell to add or edit a lesson.
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={downloadingWord}
            onClick={onDownloadWord}
          >
            {downloadingWord ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <FileText className="h-3.5 w-3.5" />
            )}
            Word (.docx) Template
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={exportingPdf || deptClasses.length === 0}
            onClick={() => void handleDownloadPdf()}
          >
            {exportingPdf ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Download className="h-3.5 w-3.5" />
            )}
            Download PDF
          </Button>
        </div>
      </div>

      {/* Printable Departmental Sheet matching PDF layout */}
      <div className="overflow-x-auto rounded-xl border border-slate-300 bg-white p-4 sm:p-5 shadow-xs text-slate-900">
        <div className="min-w-[960px] space-y-3">
          {/* Header Banner with Left & Right School Crest */}
          <div className="flex items-center justify-between gap-4 px-2">
            <CrestBadge />
            <div className="text-center space-y-1 flex-1 min-w-0">
              <h4 className="text-xl sm:text-2xl font-extrabold tracking-wide text-slate-950 uppercase">
                {school.name || 'SCHOOL NAME'}
              </h4>
              <p className="text-sm sm:text-base font-extrabold tracking-wide text-slate-900 uppercase">
                ACADEMIC YEAR TIME TABLE ({departmentName.toUpperCase()})
              </p>
            </div>
            <CrestBadge />
          </div>

          {/* Timetable Grid */}
          <table className="w-full border-collapse border-[1.5px] border-slate-950 text-center text-slate-950 table-fixed">
            <thead>
              <tr className="bg-white">
                <th className="w-[64px] border border-slate-950 px-1 py-2 text-[11px] font-extrabold uppercase">
                  DAYS
                </th>
                <th className="w-[54px] border border-slate-950 px-1 py-1.5 text-[10px] font-extrabold leading-tight">
                  <div>{assemblyRange[0]}</div>
                  <div>{assemblyRange[1]}</div>
                </th>
                <th className="w-[52px] border border-slate-950 px-1 py-2 text-[10.5px] font-extrabold uppercase">
                  {levelHeaderLabel}
                </th>
                {sortedPeriods.map((period) => (
                  <th
                    key={period.id}
                    className={`${
                      period.isBreak ? 'w-[48px]' : ''
                    } border border-slate-950 px-1 py-1.5 text-[10px] font-extrabold leading-tight`}
                  >
                    <div>{formatTime12h(period.startTime)}</div>
                    <div>{formatTime12h(period.endTime)}</div>
                  </th>
                ))}
                <th className="w-[54px] border border-slate-950 px-1 py-1.5 text-[10px] font-extrabold leading-tight">
                  <div>{closingRange[0]}</div>
                  <div>{closingRange[1]}</div>
                </th>
              </tr>
            </thead>
            <tbody>
              {SHEET_DAYS.map((day, dIdx) =>
                deptClasses.map((cls, cIdx) => {
                  const isFirstDayRow = cIdx === 0;
                  const isVeryFirstRow = dIdx === 0 && cIdx === 0;
                  const levelColor = LEVEL_PALETTE[cIdx % LEVEL_PALETTE.length];
                  const isWed = day.key === 'Wednesday';

                  return (
                    <tr key={`${day.key}_${cls.id}`} className="h-[34px]">
                      {/* DAYS Column */}
                      {isFirstDayRow && (
                        <td
                          rowSpan={deptClasses.length}
                          className="border border-slate-950 bg-white px-1 text-[11px] font-extrabold tracking-wide text-slate-950 align-middle"
                        >
                          {day.short}
                        </td>
                      )}

                      {/* MORNING ASSEMBLY full-week green vertical merged cell */}
                      {isVeryFirstRow && (
                        <td
                          rowSpan={totalBodyRows}
                          className="border border-slate-950 p-1 align-middle"
                          style={{ backgroundColor: '#00B050' }}
                        >
                          <div
                            className="mx-auto flex flex-col items-center justify-center font-extrabold text-[12px] leading-none text-slate-950 select-none"
                            style={{ letterSpacing: '0.02em', gap: '3px' }}
                          >
                            {'MORNING'.split('').map((ch, idx) => (
                              <span key={`m-${idx}`}>{ch}</span>
                            ))}
                            <span className="h-2.5" />
                            {'ASSEMBLY'.split('').map((ch, idx) => (
                              <span key={`a-${idx}`}>{ch}</span>
                            ))}
                          </div>
                        </td>
                      )}

                      {/* FORM / BASIC colored level badge */}
                      <td
                        className="border border-slate-950 font-extrabold text-sm text-white align-middle"
                        style={{ backgroundColor: levelColor.badgeBg }}
                      >
                        {getLevelBadgeText(departmentName, cls, cIdx)}
                      </td>

                      {/* Period Columns */}
                      {sortedPeriods.map((period) => {
                        if (period.isBreak) {
                          if (!isVeryFirstRow) return null;
                          return (
                            <td
                              key={`${day.key}_${cls.id}_${period.id}`}
                              rowSpan={totalBodyRows}
                              className="border border-slate-950 p-1 align-middle"
                              style={{ backgroundColor: '#00B050' }}
                            >
                              <div className="mx-auto flex flex-col items-center justify-center font-extrabold text-2xl leading-none text-slate-950 select-none gap-6">
                                {'BREAK'.split('').map((ch, idx) => (
                                  <span key={`b-${period.id}-${idx}`}>{ch}</span>
                                ))}
                              </div>
                            </td>
                          );
                        }

                        const plan = cellPlans.get(`${day.key}_${period.id}_${cIdx}`);
                        if (!plan || plan.skip) return null;

                        if (plan.kind === 'wed_classes') {
                          return (
                            <td
                              key={`${day.key}_${cls.id}_${period.id}`}
                              rowSpan={plan.rowSpan}
                              onClick={() => canEdit && onCellClick(cls, effectiveArm, day.key, period)}
                              title={canEdit ? 'Click to schedule a lesson instead' : undefined}
                              className={`border border-slate-950 px-1 py-1 text-[11px] font-extrabold text-slate-950 align-middle ${
                                canEdit ? 'cursor-pointer hover:brightness-95' : ''
                              }`}
                              style={{ backgroundColor: '#FFFF00' }}
                            >
                              CLASSES
                            </td>
                          );
                        }

                        if (plan.kind === 'fri_worship') {
                          return (
                            <td
                              key={`${day.key}_${cls.id}_${period.id}`}
                              rowSpan={plan.rowSpan}
                              onClick={() => canEdit && onCellClick(cls, effectiveArm, day.key, period)}
                              title={canEdit ? 'Click to schedule a lesson instead' : undefined}
                              className={`border border-slate-950 bg-white px-1 py-1 text-[11px] font-extrabold text-slate-950 align-middle ${
                                canEdit ? 'cursor-pointer hover:bg-slate-50' : ''
                              }`}
                            >
                              WORSHIP
                            </td>
                          );
                        }

                        if (plan.kind === 'slot' && plan.slot) {
                          const subName = (subjectById.get(plan.slot.subjectId)?.name || 'SUBJECT').toUpperCase();
                          const teacherName = getShortTeacherName(empById.get(plan.slot.teacherId));
                          const textColor = plan.mergedAcrossAll
                            ? LEVEL_PALETTE[0].text
                            : levelColor.text;
                          return (
                            <td
                              key={`${day.key}_${cls.id}_${period.id}`}
                              rowSpan={plan.rowSpan}
                              onClick={() =>
                                canEdit && onCellClick(cls, effectiveArm, day.key, period, plan.slot)
                              }
                              title={
                                teacherName
                                  ? `${subName} — ${empById.get(plan.slot.teacherId)?.fullName || ''}`
                                  : subName
                              }
                              className={`border border-slate-950 bg-white px-1 py-1 align-middle leading-tight ${
                                canEdit ? 'cursor-pointer hover:bg-slate-50' : ''
                              }`}
                            >
                              <div
                                className={`font-extrabold break-words ${
                                  plan.rowSpan > 1 ? 'text-[11px]' : 'text-[10px]'
                                }`}
                                style={{ color: textColor }}
                              >
                                {subName}
                              </div>
                              {showTeachers && teacherName && (
                                <div className="text-[8.5px] font-medium text-slate-600 mt-0.5 truncate">
                                  {teacherName}
                                </div>
                              )}
                            </td>
                          );
                        }

                        return (
                          <td
                            key={`${day.key}_${cls.id}_${period.id}`}
                            onClick={() => canEdit && onCellClick(cls, effectiveArm, day.key, period)}
                            title={
                              canEdit
                                ? `Add lesson: ${cls.name} · ${day.short} ${formatTime12h(period.startTime)}`
                                : undefined
                            }
                            className={`border border-slate-950 bg-white px-1 py-1 align-middle ${
                              canEdit ? 'cursor-pointer hover:bg-emerald-50/70' : ''
                            }`}
                          />
                        );
                      })}

                      {/* Right-hand closing CLASSES (green) / PLC (yellow Wed) column */}
                      {isFirstDayRow && (
                        <td
                          rowSpan={deptClasses.length}
                          className="border border-slate-950 px-1 py-1 align-middle"
                          style={{ backgroundColor: isWed ? '#FFFF00' : '#00B050' }}
                        >
                          <div
                            className={`mx-auto flex flex-col items-center justify-center font-extrabold leading-none text-slate-950 select-none ${
                              isWed ? 'text-[11px] gap-1.5' : 'text-[10px] gap-0.5'
                            }`}
                          >
                            {(isWed ? 'PLC' : 'CLASSES').split('').map((ch, idx) => (
                              <span key={`cl-${day.key}-${idx}`}>{ch}</span>
                            ))}
                          </div>
                        </td>
                      )}
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>

          {slots.length === 0 && (
            <p className="text-center text-xs text-slate-500 pt-1">
              This sheet is ready. Download the <strong>Word (.docx) Template</strong> to fill it in Microsoft Word and upload it back, or click any cell directly to add a lesson.
            </p>
          )}
        </div>
      </div>
    </div>
  );
};
