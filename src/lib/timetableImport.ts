import JSZip from 'jszip';
import * as XLSX from 'xlsx';
import type {
  ClassRoom,
  Employee,
  Subject,
  TeachingMode,
  TimetablePeriodTemplate,
  TimetableSlot,
} from '../types/edugap';
import { getSubjectTeacherForClass } from './timetableColors';
import { findTimetableConflicts } from './departmentUtils';

export interface ParsedTimetableDraftRow {
  rowId: string;
  sourceLabel: string;
  rawClass: string;
  rawArm: string;
  rawDay: string;
  rawStartTime: string;
  rawEndTime: string;
  rawSubject: string;
  rawTeacher: string;
  rawRoom: string;
  // Resolved values
  classId: string;
  arm: string;
  day: string;
  startTime: string;
  endTime: string;
  subjectId: string;
  teacherId: string;
  room: string;
  // Status
  include: boolean;
  error?: string;
  warning?: string;
  conflictKind?: 'class' | 'teacher' | 'batch';
  conflictMessage?: string;
}

export interface ParsedTimetableDocumentResult {
  fileName: string;
  fileType: 'excel' | 'csv' | 'word';
  detectedLayout: 'list' | 'grid' | 'mixed';
  rows: ParsedTimetableDraftRow[];
  notes: string[];
}

const WEEKDAY_MAP: Record<string, string> = {
  mon: 'Monday',
  monday: 'Monday',
  tue: 'Tuesday',
  tues: 'Tuesday',
  tuesday: 'Tuesday',
  wed: 'Wednesday',
  weds: 'Wednesday',
  wednesday: 'Wednesday',
  thu: 'Thursday',
  thur: 'Thursday',
  thurs: 'Thursday',
  thursday: 'Thursday',
  fri: 'Friday',
  friday: 'Friday',
  sat: 'Saturday',
  saturday: 'Saturday',
};

const NON_LESSON_KEYWORDS =
  /^(break|short break|long break|first break|second break|lunch|lunch break|recess|assembly|worship|devotion|closing|dismissal|free|free period|none|nil|n\/a|-+|—+|_+|\.+)$/i;

const MAX_IMPORT_FILE_BYTES = 10 * 1024 * 1024; // 10 MB

function cleanText(val: unknown): string {
  return String(val ?? '')
    .replace(/\u00a0/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function cleanMultiline(val: unknown): string {
  return String(val ?? '')
    .replace(/\u00a0/g, ' ')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .trim();
}

function normalizeLookup(str: string): string {
  return str
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function normalizeClassAlias(str: string): string {
  return normalizeLookup(str)
    .replace(/\bprimary\b/g, 'basic')
    .replace(/\bclass\b/g, 'basic')
    .replace(/\bgrade\b/g, 'basic')
    .replace(/\bb\s*(\d)\b/g, 'basic $1')
    .replace(/\bp\s*(\d)\b/g, 'basic $1')
    .replace(/\bjhs\s*(\d)\b/g, 'jhs $1')
    .replace(/\bshs\s*(\d)\b/g, 'shs $1')
    .replace(/\bkg\s*(\d)\b/g, 'kg $1')
    .replace(/\bkindergarten\b/g, 'kg')
    .replace(/\bnursery\b/g, 'nursery')
    .trim();
}

export function normalizeWeekday(raw: string): string {
  const clean = normalizeLookup(raw);
  if (!clean) return '';
  if (WEEKDAY_MAP[clean]) return WEEKDAY_MAP[clean];
  const firstWord = clean.split(' ')[0];
  if (WEEKDAY_MAP[firstWord]) return WEEKDAY_MAP[firstWord];
  for (const [k, v] of Object.entries(WEEKDAY_MAP)) {
    if (k.length >= 3 && clean.startsWith(k)) return v;
  }
  return '';
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function parseSingleTime(raw: string): string {
  const s = cleanText(raw).toLowerCase().replace(/\./g, ':');
  if (!s) return '';

  // Excel fractional day number (e.g., 0.33333 -> 08:00)
  if (/^0?\.\d+$/.test(s)) {
    const frac = Number(s);
    if (Number.isFinite(frac) && frac >= 0 && frac < 1) {
      const totalMins = Math.round(frac * 24 * 60);
      return `${pad2(Math.floor(totalMins / 60) % 24)}:${pad2(totalMins % 60)}`;
    }
  }

  const m = s.match(/^(\d{1,2})(?::(\d{2}))?\s*(am|pm)?$/i);
  if (!m) return '';
  let hours = Number(m[1]);
  const mins = m[2] ? Number(m[2]) : 0;
  const meridiem = m[3]?.toLowerCase();
  if (mins < 0 || mins > 59 || hours < 0 || hours > 23) return '';
  if (meridiem === 'pm' && hours < 12) hours += 12;
  if (meridiem === 'am' && hours === 12) hours = 0;
  if (!meridiem && hours >= 1 && hours <= 6) {
    // Common school afternoon shorthand like "1:00 - 1:45" without PM
    hours += 12;
  }
  return `${pad2(hours)}:${pad2(mins)}`;
}

export function parseTimeRange(raw: string): { startTime: string; endTime: string } | null {
  const s = cleanText(raw)
    .replace(/[–—~]|(?:\bto\b)/gi, '-')
    .replace(/\s*-\s*/g, '-');
  const m = s.match(/(\d{1,2}(?:[:.]\d{2})?\s*(?:am|pm)?)\s*-\s*(\d{1,2}(?:[:.]\d{2})?\s*(?:am|pm)?)/i);
  if (!m) return null;
  let start = parseSingleTime(m[1]);
  let end = parseSingleTime(m[2]);
  if (!start || !end) return null;
  // Handle "12:15 - 1:00" where end becomes 13:00
  if (start >= end) {
    const endH = Number(end.slice(0, 2));
    if (endH < 12) {
      end = `${pad2(endH + 12)}:${end.slice(3)}`;
    }
  }
  if (start >= end) return null;
  return { startTime: start, endTime: end };
}

function matchPeriodByHeader(
  rawHeader: string,
  periods: TimetablePeriodTemplate[]
): { startTime: string; endTime: string; isBreak?: boolean } | null {
  const range = parseTimeRange(rawHeader);
  if (range) {
    const isBreakText = /\b(break|lunch|recess|assembly)\b/i.test(rawHeader);
    return { ...range, isBreak: isBreakText };
  }
  const clean = cleanText(rawHeader);
  if (/^(short break|long break|break|lunch|lunch break|recess)$/i.test(clean)) {
    return { startTime: '', endTime: '', isBreak: true };
  }
  const lessonPeriods = periods.filter((p) => !p.isBreak);
  const norm = normalizeLookup(clean);
  const byLabel = periods.find((p) => normalizeLookup(p.label) === norm);
  if (byLabel) {
    return { startTime: byLabel.startTime, endTime: byLabel.endTime, isBreak: byLabel.isBreak };
  }
  const pNumMatch = clean.match(/^(?:p|period|lesson|slot)\s*(\d{1,2})$/i) || clean.match(/^(\d{1,2})$/);
  if (pNumMatch) {
    const idx = Number(pNumMatch[1]) - 1;
    if (idx >= 0 && idx < lessonPeriods.length) {
      return {
        startTime: lessonPeriods[idx].startTime,
        endTime: lessonPeriods[idx].endTime,
      };
    }
  }
  return null;
}

export function matchClassAndArm(
  rawClass: string,
  rawArm: string,
  deptClasses: ClassRoom[]
): { classId: string; arm: string } {
  const clsInput = cleanText(rawClass);
  const armInput = cleanText(rawArm);
  if (!clsInput) return { classId: '', arm: armInput || 'A' };

  const tryMatch = (candidate: string): ClassRoom | undefined => {
    const exactId = deptClasses.find((c) => c.id.toLowerCase() === candidate.toLowerCase());
    if (exactId) return exactId;
    const norm = normalizeLookup(candidate);
    const exactName = deptClasses.find((c) => normalizeLookup(c.name) === norm);
    if (exactName) return exactName;
    const alias = normalizeClassAlias(candidate);
    const aliasMatch = deptClasses.find((c) => normalizeClassAlias(c.name) === alias);
    if (aliasMatch) return aliasMatch;
    return undefined;
  };

  let matched = tryMatch(clsInput);
  let resolvedArm = armInput;

  // Handle "Basic 4 A" or "JHS 1B" or "Basic 4 (Blue)"
  if (!matched) {
    const paren = clsInput.match(/^(.+?)\s*\(([^)]+)\)\s*$/);
    if (paren) {
      matched = tryMatch(paren[1]);
      if (matched && !resolvedArm) resolvedArm = paren[2].trim();
    }
  }
  if (!matched) {
    const trailing = clsInput.match(/^(.+?)\s+([A-Z])$/i);
    if (trailing) {
      matched = tryMatch(trailing[1]);
      if (matched && !resolvedArm) resolvedArm = trailing[2].toUpperCase();
    }
  }
  if (!matched) {
    const compact = clsInput.match(/^(.+?\d)([A-Z])$/i);
    if (compact) {
      matched = tryMatch(compact[1]);
      if (matched && !resolvedArm) resolvedArm = compact[2].toUpperCase();
    }
  }

  if (!matched) {
    return { classId: '', arm: resolvedArm || 'A' };
  }

  const availableArms = matched.arms && matched.arms.length > 0 ? matched.arms : ['A'];
  if (!resolvedArm) {
    resolvedArm = availableArms[0];
  } else {
    const foundArm = availableArms.find((a) => a.toLowerCase() === resolvedArm.toLowerCase());
    if (foundArm) resolvedArm = foundArm;
  }

  return { classId: matched.id, arm: resolvedArm };
}

export function matchSubject(
  rawSubject: string,
  subjects: Subject[],
  classId: string
): Subject | undefined {
  const input = cleanText(rawSubject);
  if (!input) return undefined;

  const norm = normalizeLookup(input);
  const compact = norm.replace(/\s+/g, '');

  const pool = [...subjects].sort((a, b) => {
    const aInClass = classId && a.classIds?.includes(classId) ? 0 : 1;
    const bInClass = classId && b.classIds?.includes(classId) ? 0 : 1;
    return aInClass - bInClass;
  });

  // 1. Exact ID / code / name
  let found = pool.find(
    (s) =>
      s.id.toLowerCase() === input.toLowerCase() ||
      normalizeLookup(s.code || '') === norm ||
      normalizeLookup(s.name) === norm
  );
  if (found) return found;

  // 2. Common subject aliases
  const aliasPairs: Array<[RegExp, string[]]> = [
    [/^(maths?|mathematics)$/, ['mathematics', 'maths']],
    [/^(eng|english|english lang|english language)$/, ['english language', 'english']],
    [/^(sci|science|int sci|integrated science)$/, ['integrated science', 'science']],
    [/^(soc|social|social studies)$/, ['social studies']],
    [/^(gh\s*lang|ghanaian|ghanaian lang|ghanaian language|twi|ga|ewe|fante|dagbani)$/, ['ghanaian language']],
    [/^(rme|r m e|religious|religious and moral|religious moral education)$/, ['religious and moral education', 'rme']],
    [/^(ict|computing|computer|it)$/, ['computing', 'ict', 'information']],
    [/^(ca|creative|creative arts|creative arts and design|cad)$/, ['creative arts']],
    [/^(owop|o w o p|our world|our world our people)$/, ['our world our people', 'owop']],
    [/^(pe|p e|physical education|sports)$/, ['physical education']],
    [/^(career|career tech|career technology|bdt)$/, ['career technology', 'bdt']],
    [/^(fr|french)$/, ['french']],
    [/^(lit|literature)$/, ['literature']],
    [/^(hist|history)$/, ['history']],
    [/^(geo|geography)$/, ['geography']],
  ];

  for (const [pattern, targets] of aliasPairs) {
    if (pattern.test(norm)) {
      found = pool.find((s) => {
        const sn = normalizeLookup(s.name);
        const sc = normalizeLookup(s.code || '');
        return targets.some((t) => sn.includes(t) || sc === t);
      });
      if (found) return found;
    }
  }

  // 3. Partial containment (guarded by length >= 3)
  if (compact.length >= 3) {
    found = pool.find((s) => {
      const sn = normalizeLookup(s.name);
      return sn.includes(norm) || (sn.length >= 4 && norm.includes(sn));
    });
  }
  return found;
}

export function matchTeacher(rawTeacher: string, employees: Employee[]): Employee | undefined {
  const input = cleanText(rawTeacher)
    .replace(/^(mr|mrs|ms|miss|dr|prof|rev|tr|sir|madam)\.?\s+/i, '')
    .trim();
  if (!input) return undefined;
  const rawClean = cleanText(rawTeacher).toLowerCase();
  const norm = normalizeLookup(input);

  // Exact ID / email / full name
  let found = employees.find(
    (e) =>
      e.id.toLowerCase() === rawClean ||
      String(e.email || '').toLowerCase() === rawClean ||
      normalizeLookup(e.fullName) === norm
  );
  if (found) return found;

  // Strip title from employee name too
  found = employees.find((e) => {
    const en = normalizeLookup(
      e.fullName.replace(/^(mr|mrs|ms|miss|dr|prof|rev|tr|sir|madam)\.?\s+/i, '')
    );
    return en === norm;
  });
  if (found) return found;

  // First + last or unique surname/substring match
  if (norm.length >= 3) {
    const partials = employees.filter((e) => {
      const en = normalizeLookup(e.fullName);
      return en.includes(norm) || norm.includes(en);
    });
    if (partials.length === 1) return partials[0];
    // Match surname or token
    const tokens = norm.split(' ').filter((t) => t.length >= 3);
    if (tokens.length > 0) {
      const byTokens = employees.filter((e) => {
        const en = normalizeLookup(e.fullName);
        return tokens.every((tk) => en.includes(tk));
      });
      if (byTokens.length === 1) return byTokens[0];
    }
  }
  return undefined;
}

function resolveAutoTeacherId(
  subject: Subject | undefined,
  classRoom: ClassRoom | undefined,
  teachingMode: TeachingMode
): string {
  if (!subject) return classRoom?.classTeacherId || '';
  if (teachingMode === 'class_teacher' && classRoom?.classTeacherId) {
    return classRoom.classTeacherId;
  }
  const spec = getSubjectTeacherForClass(subject, classRoom?.id);
  if (spec) return spec;
  if (teachingMode === 'hybrid' && classRoom?.classTeacherId) {
    return classRoom.classTeacherId;
  }
  return '';
}

function parseCellContent(rawCell: string): {
  subject: string;
  teacher: string;
  room: string;
} {
  const multi = cleanMultiline(rawCell);
  if (!multi) return { subject: '', teacher: '', room: '' };

  let room = '';
  let working = multi;

  // Extract trailing room indicator like "(Rm 4)" or "[Room 2]"
  const roomMatch = working.match(/[([](?:rm|room|lab)\.?\s*([a-z0-9-]+)[)\]]/i);
  if (roomMatch) {
    room = `Room ${roomMatch[1]}`;
    working = working.replace(roomMatch[0], '').trim();
  }

  // Multi-line format: "Mathematics\nMr. Mensah" or "Mathematics\nMr. Mensah\nRoom 2"
  const lines = working
    .split('\n')
    .map((l) => cleanText(l))
    .filter(Boolean);
  if (lines.length >= 2) {
    return {
      subject: lines[0],
      teacher: lines[1],
      room: room || (lines[2] ? lines[2] : ''),
    };
  }

  const single = lines[0] || '';

  // Format: "Mathematics (Mr. Mensah)"
  const parenMatch = single.match(/^(.+?)\s*\(([^)]+)\)\s*$/);
  if (parenMatch) {
    const inside = cleanText(parenMatch[2]);
    if (/^(rm|room|lab)\b/i.test(inside)) {
      return { subject: cleanText(parenMatch[1]), teacher: '', room: inside };
    }
    return { subject: cleanText(parenMatch[1]), teacher: inside, room };
  }

  // Format: "Mathematics - Mr. Mensah" or "Mathematics / Mr. Mensah" or "Mathematics | Mr. Mensah"
  const sepParts = single
    .split(/\s*(?:\s[-–—]\s|\/|\|)\s*/)
    .map((p) => cleanText(p))
    .filter(Boolean);
  if (sepParts.length >= 2) {
    return {
      subject: sepParts[0],
      teacher: sepParts[1],
      room: room || sepParts[2] || '',
    };
  }

  return { subject: single, teacher: '', room };
}

interface RawExtractedEntry {
  sourceLabel: string;
  rawClass: string;
  rawArm: string;
  rawDay: string;
  rawStartTime: string;
  rawEndTime: string;
  rawSubject: string;
  rawTeacher: string;
  rawRoom: string;
}

function findHeaderRowIndex(rows: string[][]): { idx: number; kind: 'list' | 'grid_days_top' | 'grid_days_left' } | null {
  const maxScan = Math.min(12, rows.length);

  // Check List Layout first
  for (let r = 0; r < maxScan; r++) {
    const cells = rows[r].map((c) => normalizeLookup(c));
    const hasDay = cells.some((c) => c === 'day' || c === 'weekday' || c === 'day of week');
    const hasSubject = cells.some((c) => c === 'subject' || c === 'subject name' || c === 'course' || c === 'lesson');
    const hasTime = cells.some((c) =>
      ['time', 'starttime', 'start time', 'start', 'from', 'period', 'time slot'].includes(c)
    );
    if (hasDay && hasSubject && hasTime) {
      return { idx: r, kind: 'list' };
    }
  }

  // Check Matrix Grid: days across top header row
  for (let r = 0; r < maxScan; r++) {
    const dayHits = rows[r].filter((c) => Boolean(normalizeWeekday(c))).length;
    if (dayHits >= 3) {
      return { idx: r, kind: 'grid_days_top' };
    }
  }

  // Check Matrix Grid: days down first column
  let leftDayHits = 0;
  for (let r = 0; r < Math.min(10, rows.length); r++) {
    if (normalizeWeekday(rows[r][0] || '')) leftDayHits += 1;
  }
  if (leftDayHits >= 3) {
    // Header row is the row right above the first day row (or row 0)
    const firstDayIdx = rows.findIndex((row) => Boolean(normalizeWeekday(row[0] || '')));
    return { idx: Math.max(0, firstDayIdx - 1), kind: 'grid_days_left' };
  }

  return null;
}

function extractEntriesFromTable(
  rows: string[][],
  sourceLabel: string,
  hintClass: string,
  hintArm: string,
  periods: TimetablePeriodTemplate[]
): { entries: RawExtractedEntry[]; layout: 'list' | 'grid' | null } {
  const nonEmptyRows = rows.filter((r) => r.some((cell) => cleanText(cell).length > 0));
  if (nonEmptyRows.length < 2) return { entries: [], layout: null };

  const headerInfo = findHeaderRowIndex(nonEmptyRows);
  if (!headerInfo) return { entries: [], layout: null };

  const entries: RawExtractedEntry[] = [];

  if (headerInfo.kind === 'list') {
    const hdr = nonEmptyRows[headerInfo.idx].map((c) => normalizeLookup(c));
    const colOf = (...names: string[]) => hdr.findIndex((h) => names.includes(h));

    const classCol = colOf('class', 'classname', 'class name', 'grade', 'level', 'form');
    const armCol = colOf('arm', 'stream', 'section', 'group');
    const dayCol = colOf('day', 'weekday', 'day of week');
    const timeCol = colOf('time', 'time slot', 'timeslot', 'period time', 'slot');
    const startCol = colOf('starttime', 'start time', 'start', 'from');
    const endCol = colOf('endtime', 'end time', 'end', 'to');
    const periodCol = colOf('period');
    const subjectCol = colOf('subject', 'subject name', 'subjectname', 'course', 'lesson');
    const teacherCol = colOf('teacher', 'teacher name', 'teachername', 'instructor', 'staff', 'facilitator');
    const roomCol = colOf('room', 'venue', 'classroom', 'location');

    for (let r = headerInfo.idx + 1; r < nonEmptyRows.length; r++) {
      const row = nonEmptyRows[r];
      const rawSubject = subjectCol >= 0 ? cleanText(row[subjectCol]) : '';
      const rawDay = dayCol >= 0 ? cleanText(row[dayCol]) : '';
      if (!rawSubject || NON_LESSON_KEYWORDS.test(rawSubject) || !rawDay) continue;

      let startTime = startCol >= 0 ? parseSingleTime(row[startCol] || '') : '';
      let endTime = endCol >= 0 ? parseSingleTime(row[endCol] || '') : '';
      let rawStartDisplay = startCol >= 0 ? cleanText(row[startCol]) : '';
      let rawEndDisplay = endCol >= 0 ? cleanText(row[endCol]) : '';

      if ((!startTime || !endTime) && timeCol >= 0) {
        const parsedRange = parseTimeRange(row[timeCol] || '');
        if (parsedRange) {
          startTime = parsedRange.startTime;
          endTime = parsedRange.endTime;
          rawStartDisplay = parsedRange.startTime;
          rawEndDisplay = parsedRange.endTime;
        }
      }
      if ((!startTime || !endTime) && periodCol >= 0) {
        const matched = matchPeriodByHeader(row[periodCol] || '', periods);
        if (matched && !matched.isBreak) {
          startTime = matched.startTime;
          endTime = matched.endTime;
          rawStartDisplay = matched.startTime;
          rawEndDisplay = matched.endTime;
        }
      }

      entries.push({
        sourceLabel: `${sourceLabel} · Row ${r + 1}`,
        rawClass: classCol >= 0 ? cleanText(row[classCol]) || hintClass : hintClass,
        rawArm: armCol >= 0 ? cleanText(row[armCol]) || hintArm : hintArm,
        rawDay,
        rawStartTime: startTime || rawStartDisplay,
        rawEndTime: endTime || rawEndDisplay,
        rawSubject,
        rawTeacher: teacherCol >= 0 ? cleanText(row[teacherCol]) : '',
        rawRoom: roomCol >= 0 ? cleanText(row[roomCol]) : '',
      });
    }
    return { entries, layout: 'list' };
  }

  if (headerInfo.kind === 'grid_days_top') {
    const hdr = nonEmptyRows[headerInfo.idx];
    const dayCols: Array<{ col: number; day: string }> = [];
    hdr.forEach((cell, col) => {
      const wd = normalizeWeekday(cell);
      if (wd) dayCols.push({ col, day: wd });
    });

    // Try to detect class name in rows above the header
    let gridClass = hintClass;
    if (!gridClass) {
      for (let r = 0; r < headerInfo.idx; r++) {
        const joined = cleanText(nonEmptyRows[r].join(' '));
        if (joined && joined.length <= 60) {
          gridClass = joined.replace(/\btimetable\b|\bschedule\b/gi, '').trim();
          break;
        }
      }
    }

    for (let r = headerInfo.idx + 1; r < nonEmptyRows.length; r++) {
      const row = nonEmptyRows[r];
      const timeLabel = cleanText(row[0] || '') || cleanText(row[1] || '');
      if (!timeLabel || NON_LESSON_KEYWORDS.test(timeLabel)) continue;

      const periodMatch = matchPeriodByHeader(timeLabel, periods);
      if (periodMatch?.isBreak) continue;

      const startTime = periodMatch?.startTime || '';
      const endTime = periodMatch?.endTime || '';
      // If column 0 has period label and column 1 has time range, prefer column 1
      let finalStart = startTime;
      let finalEnd = endTime;
      if (!finalStart && row[1]) {
        const secondMatch = matchPeriodByHeader(row[1], periods);
        if (secondMatch && !secondMatch.isBreak) {
          finalStart = secondMatch.startTime;
          finalEnd = secondMatch.endTime;
        }
      }

      for (const dc of dayCols) {
        const cellText = cleanMultiline(row[dc.col] || '');
        if (!cellText || NON_LESSON_KEYWORDS.test(cleanText(cellText))) continue;
        const parsed = parseCellContent(cellText);
        if (!parsed.subject || NON_LESSON_KEYWORDS.test(parsed.subject)) continue;

        entries.push({
          sourceLabel: `${sourceLabel} · ${dc.day.slice(0, 3)} R${r + 1}`,
          rawClass: gridClass,
          rawArm: hintArm,
          rawDay: dc.day,
          rawStartTime: finalStart || timeLabel,
          rawEndTime: finalEnd,
          rawSubject: parsed.subject,
          rawTeacher: parsed.teacher,
          rawRoom: parsed.room,
        });
      }
    }
    return { entries, layout: 'grid' };
  }

  // grid_days_left: column 0 is Weekday, top header row contains period / time ranges
  const hdr = nonEmptyRows[headerInfo.idx];
  const periodCols: Array<{ col: number; label: string; startTime: string; endTime: string }> = [];
  for (let c = 1; c < hdr.length; c++) {
    const label = cleanText(hdr[c] || '');
    if (!label || NON_LESSON_KEYWORDS.test(label)) continue;
    const pm = matchPeriodByHeader(label, periods);
    if (pm?.isBreak) continue;
    periodCols.push({
      col: c,
      label,
      startTime: pm?.startTime || '',
      endTime: pm?.endTime || '',
    });
  }

  let gridClass = hintClass;
  if (!gridClass) {
    for (let r = 0; r < headerInfo.idx; r++) {
      const joined = cleanText(nonEmptyRows[r].join(' '));
      if (joined && joined.length <= 60) {
        gridClass = joined.replace(/\btimetable\b|\bschedule\b/gi, '').trim();
        break;
      }
    }
  }

  for (let r = headerInfo.idx + 1; r < nonEmptyRows.length; r++) {
    const row = nonEmptyRows[r];
    const wd = normalizeWeekday(row[0] || '');
    if (!wd) continue;

    for (const pc of periodCols) {
      const cellText = cleanMultiline(row[pc.col] || '');
      if (!cellText || NON_LESSON_KEYWORDS.test(cleanText(cellText))) continue;
      const parsed = parseCellContent(cellText);
      if (!parsed.subject || NON_LESSON_KEYWORDS.test(parsed.subject)) continue;

      entries.push({
        sourceLabel: `${sourceLabel} · ${wd.slice(0, 3)} ${pc.label}`,
        rawClass: gridClass,
        rawArm: hintArm,
        rawDay: wd,
        rawStartTime: pc.startTime || pc.label,
        rawEndTime: pc.endTime,
        rawSubject: parsed.subject,
        rawTeacher: parsed.teacher,
        rawRoom: parsed.room,
      });
    }
  }
  return { entries, layout: 'grid' };
}

function getParagraphText(pEl: Element): string {
  const texts: string[] = [];
  const walk = (node: Node) => {
    if (node.nodeType === 1) {
      const el = node as Element;
      if (el.localName === 't') {
        texts.push(el.textContent || '');
        return;
      }
      if (el.localName === 'br' || el.localName === 'cr') {
        texts.push('\n');
        return;
      }
      if (el.localName === 'tab') {
        texts.push(' ');
        return;
      }
      for (let i = 0; i < el.childNodes.length; i += 1) {
        walk(el.childNodes[i]);
      }
    }
  };
  walk(pEl);
  return texts.join('');
}

function extractDocxCellText(tcEl: Element): string {
  const paragraphs: string[] = [];
  for (let i = 0; i < tcEl.children.length; i += 1) {
    const ch = tcEl.children[i];
    if (ch.localName === 'p') {
      const txt = getParagraphText(ch).trim();
      if (txt) paragraphs.push(txt);
    }
  }
  return paragraphs.join('\n').trim();
}

function extractDocxTables(xmlDoc: Document): Array<{ heading: string; rows: string[][] }> {
  const bodyNodes = xmlDoc.getElementsByTagName('*');
  let bodyEl: Element | null = null;
  for (let i = 0; i < bodyNodes.length; i += 1) {
    if (bodyNodes[i].localName === 'body') {
      bodyEl = bodyNodes[i];
      break;
    }
  }
  if (!bodyEl) return [];

  const tables: Array<{ heading: string; rows: string[][] }> = [];
  let lastHeading = '';

  for (let i = 0; i < bodyEl.children.length; i += 1) {
    const child = bodyEl.children[i];
    if (child.localName === 'p') {
      const txt = cleanText(getParagraphText(child));
      if (txt && txt.length <= 80) {
        lastHeading = txt;
      }
    } else if (child.localName === 'tbl') {
      const rows: string[][] = [];
      for (let r = 0; r < child.children.length; r += 1) {
        const tr = child.children[r];
        if (tr.localName !== 'tr') continue;
        const cells: string[] = [];
        for (let c = 0; c < tr.children.length; c += 1) {
          const tc = tr.children[c];
          if (tc.localName !== 'tc') continue;
          cells.push(extractDocxCellText(tc));
        }
        if (cells.length > 0) rows.push(cells);
      }
      if (rows.length > 0) {
        tables.push({ heading: lastHeading, rows });
      }
    }
  }
  return tables;
}

export function revalidateDraftRows(
  rows: ParsedTimetableDraftRow[],
  existingSlots: TimetableSlot[],
  deptClasses: ClassRoom[],
  subjects: Subject[],
  employees: Employee[],
  conflictMode: 'skip' | 'replace',
  canEditAllDepartments: boolean
): ParsedTimetableDraftRow[] {
  const deptClassIdSet = new Set(deptClasses.map((c) => c.id));
  const classById = new Map(deptClasses.map((c) => [c.id, c]));
  const empById = new Map(employees.map((e) => [e.id, e]));
  const batchAccepted: TimetableSlot[] = [];

  return rows.map((row) => {
    let error: string | undefined;
    let warning: string | undefined;
    let conflictKind: 'class' | 'teacher' | 'batch' | undefined;
    let conflictMessage: string | undefined;

    if (!row.classId || !deptClassIdSet.has(row.classId)) {
      error = row.rawClass
        ? `Class "${row.rawClass}" not found in this department.`
        : 'Select a target class.';
    } else if (!row.day) {
      error = `Invalid day "${row.rawDay || 'blank'}".`;
    } else if (!/^\d{2}:\d{2}$/.test(row.startTime) || !/^\d{2}:\d{2}$/.test(row.endTime) || row.startTime >= row.endTime) {
      error = `Invalid time "${row.rawStartTime}${row.rawEndTime ? `–${row.rawEndTime}` : ''}".`;
    } else if (!row.subjectId || !subjects.some((s) => s.id === row.subjectId)) {
      error = row.rawSubject
        ? `Subject "${row.rawSubject}" not matched.`
        : 'Select a subject.';
    }

    if (!error) {
      if (!row.teacherId) {
        warning = 'No teacher matched (will save unassigned).';
      }

      // Check conflict inside uploaded batch itself
      const batchClash = findTimetableConflicts(batchAccepted, {
        classId: row.classId,
        arm: row.arm || 'A',
        day: row.day,
        startTime: row.startTime,
        endTime: row.endTime,
        teacherId: row.teacherId || undefined,
      });
      if (batchClash.classConflict) {
        conflictKind = 'batch';
        conflictMessage = 'Duplicate class/time inside this file.';
      } else if (batchClash.teacherConflict) {
        conflictKind = 'batch';
        conflictMessage = `Teacher double-booked inside this file (${empById.get(row.teacherId)?.fullName || 'Teacher'}).`;
      } else {
        const dbClash = findTimetableConflicts(existingSlots, {
          classId: row.classId,
          arm: row.arm || 'A',
          day: row.day,
          startTime: row.startTime,
          endTime: row.endTime,
          teacherId: row.teacherId || undefined,
        });
        if (dbClash.classConflict) {
          if (conflictMode === 'replace') {
            warning = 'Will replace existing lesson at this time.';
          } else {
            conflictKind = 'class';
            conflictMessage = `${classById.get(row.classId)?.name || 'Class'} (${row.arm}) already scheduled at ${dbClash.classConflict.startTime}–${dbClash.classConflict.endTime}.`;
          }
        } else if (dbClash.teacherConflict) {
          const sameDept = deptClassIdSet.has(dbClash.teacherConflict.classId);
          conflictKind = 'teacher';
          conflictMessage = `${empById.get(row.teacherId)?.fullName || 'Teacher'} busy in ${
            sameDept || canEditAllDepartments
              ? classById.get(dbClash.teacherConflict.classId)?.name || 'another class'
              : 'another class'
          } (${dbClash.teacherConflict.startTime}–${dbClash.teacherConflict.endTime}).`;
        }
      }

      if (row.include && !conflictKind) {
        batchAccepted.push({
          id: row.rowId,
          schoolId: '',
          classId: row.classId,
          arm: row.arm || 'A',
          day: row.day,
          startTime: row.startTime,
          endTime: row.endTime,
          subjectId: row.subjectId,
          teacherId: row.teacherId,
        });
      }
    }

    return {
      ...row,
      error,
      warning,
      conflictKind,
      conflictMessage,
    };
  });
}

export async function parseTimetableDocumentFile(params: {
  file: File;
  deptClasses: ClassRoom[];
  subjects: Subject[];
  employees: Employee[];
  periods: TimetablePeriodTemplate[];
  teachingMode: TeachingMode;
  fallbackClassId: string;
  fallbackArm: string;
  existingSlots: TimetableSlot[];
  canEditAllDepartments: boolean;
}): Promise<ParsedTimetableDocumentResult> {
  const {
    file,
    deptClasses,
    subjects,
    employees,
    periods,
    teachingMode,
    fallbackClassId,
    fallbackArm,
    existingSlots,
    canEditAllDepartments,
  } = params;

  if (file.size > MAX_IMPORT_FILE_BYTES) {
    throw new Error('File is too large. Please upload a document under 10 MB.');
  }

  const ext = (file.name.split('.').pop() || '').toLowerCase();
  if (ext === 'doc') {
    throw new Error(
      'Legacy binary .doc files cannot be read directly. Open it in Microsoft Word or Google Docs and save as .docx (Word Document), then upload again.'
    );
  }
  if (!['xlsx', 'xls', 'csv', 'docx'].includes(ext)) {
    throw new Error('Unsupported file format. Please upload an Excel (.xlsx, .xls, .csv) or Word (.docx) file.');
  }

  const fallbackClass = deptClasses.find((c) => c.id === fallbackClassId);
  const rawEntries: RawExtractedEntry[] = [];
  const notes: string[] = [];
  const seenLayouts = new Set<'list' | 'grid'>();

  if (ext === 'docx') {
    const zip = await JSZip.loadAsync(await file.arrayBuffer());
    const docEntry = zip.file('word/document.xml');
    if (!docEntry) {
      throw new Error('Could not find document content inside this .docx file. Ensure it is a valid Word document.');
    }
    const xmlText = await docEntry.async('string');
    const xmlDoc = new DOMParser().parseFromString(xmlText, 'application/xml');
    const tables = extractDocxTables(xmlDoc);

    if (tables.length === 0) {
      throw new Error(
        'No timetable tables were found in this Word document. Place your timetable inside a standard table (days and periods) and upload again.'
      );
    }

    tables.forEach((tbl, idx) => {
      const cleanedHeading = tbl.heading
        .replace(/\btimetable\b|\bweekly\b|\bacademic\b|\bschedule\b|\btime\s*table\b/gi, '')
        .replace(/[:–—-]/g, ' ')
        .trim();
      const headingClassMatch = matchClassAndArm(cleanedHeading, '', deptClasses);
      const hintClass = headingClassMatch.classId
        ? deptClasses.find((c) => c.id === headingClassMatch.classId)?.name || ''
        : fallbackClass?.name || '';
      const hintArm = headingClassMatch.classId ? headingClassMatch.arm : fallbackArm || 'A';

      const result = extractEntriesFromTable(tbl.rows, `Table ${idx + 1}`, hintClass, hintArm, periods);
      if (result.layout) seenLayouts.add(result.layout);
      rawEntries.push(...result.entries);
    });

    if (tables.length > 0 && rawEntries.length === 0) {
      notes.push(
        'Tables were found, but headers did not match a recognized list (Day, Time, Subject) or weekly grid (Monday–Friday).'
      );
    }
  } else {
    const ab = await file.arrayBuffer();
    const wb = XLSX.read(ab, { type: 'array' });
    wb.SheetNames.forEach((sheetName) => {
      const ws = wb.Sheets[sheetName];
      const rows = XLSX.utils
        .sheet_to_json<unknown[]>(ws, { header: 1, defval: '', raw: false })
        .map((r) => (Array.isArray(r) ? r.map((cell) => cleanMultiline(cell)) : []));

      // Ignore generic tab names when using sheet name as class hint
      const genericSheet = /^(sheet\s*\d+|list|list format|template|timetable|weekly grid|grid|format|summary|instructions)$/i.test(
        sheetName.trim()
      );
      const sheetMatch = !genericSheet ? matchClassAndArm(sheetName, '', deptClasses) : { classId: '', arm: '' };
      const hintClass = sheetMatch.classId
        ? deptClasses.find((c) => c.id === sheetMatch.classId)?.name || ''
        : fallbackClass?.name || '';
      const hintArm = sheetMatch.classId ? sheetMatch.arm : fallbackArm || 'A';

      const result = extractEntriesFromTable(rows, sheetName, hintClass, hintArm, periods);
      if (result.layout) seenLayouts.add(result.layout);
      rawEntries.push(...result.entries);
    });
  }

  if (rawEntries.length === 0) {
    throw new Error(
      notes[0] ||
        'No timetable periods could be extracted. Download the Excel template to see the supported List and Weekly Grid formats.'
    );
  }

  const draftRows: ParsedTimetableDraftRow[] = rawEntries.map((entry, idx) => {
    const clsMatch = matchClassAndArm(entry.rawClass, entry.rawArm, deptClasses);
    const matchedClass = deptClasses.find((c) => c.id === clsMatch.classId);
    const day = normalizeWeekday(entry.rawDay);

    let startTime = parseSingleTime(entry.rawStartTime);
    let endTime = parseSingleTime(entry.rawEndTime);
    if (!startTime || !endTime) {
      const range = parseTimeRange(`${entry.rawStartTime} - ${entry.rawEndTime}`);
      if (range) {
        startTime = range.startTime;
        endTime = range.endTime;
      }
    }
    if ((!startTime || !endTime) && entry.rawStartTime) {
      const pm = matchPeriodByHeader(entry.rawStartTime, periods);
      if (pm && !pm.isBreak) {
        startTime = pm.startTime;
        endTime = pm.endTime;
      }
    }

    const sub = matchSubject(entry.rawSubject, subjects, clsMatch.classId);
    const tch = entry.rawTeacher ? matchTeacher(entry.rawTeacher, employees) : undefined;
    const teacherId = tch?.id || (entry.rawTeacher ? '' : resolveAutoTeacherId(sub, matchedClass, teachingMode));

    return {
      rowId: `imp_${idx}_${Date.now()}`,
      sourceLabel: entry.sourceLabel,
      rawClass: entry.rawClass,
      rawArm: entry.rawArm,
      rawDay: entry.rawDay,
      rawStartTime: entry.rawStartTime,
      rawEndTime: entry.rawEndTime,
      rawSubject: entry.rawSubject,
      rawTeacher: entry.rawTeacher,
      rawRoom: entry.rawRoom,
      classId: clsMatch.classId,
      arm: clsMatch.arm,
      day,
      startTime,
      endTime,
      subjectId: sub?.id || '',
      teacherId,
      room: entry.rawRoom,
      include: true,
    };
  });

  const validated = revalidateDraftRows(
    draftRows,
    existingSlots,
    deptClasses,
    subjects,
    employees,
    'skip',
    canEditAllDepartments
  );

  const detectedLayout: 'list' | 'grid' | 'mixed' =
    seenLayouts.size > 1 ? 'mixed' : seenLayouts.has('grid') ? 'grid' : 'list';

  return {
    fileName: file.name,
    fileType: ext === 'docx' ? 'word' : ext === 'csv' ? 'csv' : 'excel',
    detectedLayout,
    rows: validated,
    notes,
  };
}

export function downloadTimetableTemplate(params: {
  schoolCode: string;
  departmentName: string;
  deptClasses: ClassRoom[];
  subjects: Subject[];
  employees: Employee[];
  periods: TimetablePeriodTemplate[];
}): void {
  const { schoolCode, departmentName, deptClasses, subjects, employees, periods } = params;
  const wb = XLSX.utils.book_new();

  const sampleClass = deptClasses[0];
  const sampleArm = sampleClass?.arms?.[0] || 'A';
  const sampleSub1 = subjects[0];
  const sampleSub2 = subjects[1] || subjects[0];
  const sampleTeacher1 =
    employees.find((e) => e.id === (sampleSub1?.teacherId || sampleClass?.classTeacherId)) ||
    employees[0];
  const sampleTeacher2 =
    employees.find((e) => e.id === (sampleSub2?.teacherId || sampleClass?.classTeacherId)) ||
    sampleTeacher1;
  const lessonPeriods = periods.filter((p) => !p.isBreak);
  const p1 = lessonPeriods[0] || { label: 'Period 1', startTime: '08:00', endTime: '08:45' };
  const p2 = lessonPeriods[1] || { label: 'Period 2', startTime: '08:45', endTime: '09:30' };

  // Sheet 1: List Format (multi-class friendly)
  const listRows = [
    ['Class', 'Arm', 'Day', 'StartTime', 'EndTime', 'Subject', 'Teacher', 'Room'],
    [
      sampleClass?.name || 'Basic 4',
      sampleArm,
      'Monday',
      p1.startTime,
      p1.endTime,
      sampleSub1?.name || 'Mathematics',
      sampleTeacher1?.fullName || '',
      '',
    ],
    [
      sampleClass?.name || 'Basic 4',
      sampleArm,
      'Monday',
      p2.startTime,
      p2.endTime,
      sampleSub2?.name || 'English Language',
      sampleTeacher2?.fullName || '',
      '',
    ],
  ];
  const wsList = XLSX.utils.aoa_to_sheet(listRows);
  wsList['!cols'] = [
    { wch: 16 },
    { wch: 8 },
    { wch: 13 },
    { wch: 11 },
    { wch: 11 },
    { wch: 24 },
    { wch: 22 },
    { wch: 12 },
  ];
  XLSX.utils.book_append_sheet(wb, wsList, 'List Format');

  // Sheet 2: Weekly Grid Format (one tab per class works too!)
  const gridHeader = ['Time', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];
  const gridBody = periods.map((p) => {
    if (p.isBreak) {
      return [`${p.startTime} - ${p.endTime}`, p.label, p.label, p.label, p.label, p.label];
    }
    const sampleCell =
      p.id === p1.id && sampleSub1
        ? `${sampleSub1.name}${sampleTeacher1 ? ` - ${sampleTeacher1.fullName}` : ''}`
        : '';
    return [`${p.startTime} - ${p.endTime}`, sampleCell, '', '', '', ''];
  });
  const wsGrid = XLSX.utils.aoa_to_sheet([
    [`${sampleClass?.name || departmentName} Timetable`],
    gridHeader,
    ...gridBody,
  ]);
  wsGrid['!cols'] = [
    { wch: 16 },
    { wch: 24 },
    { wch: 24 },
    { wch: 24 },
    { wch: 24 },
    { wch: 24 },
  ];
  const gridSheetName = (sampleClass?.name || 'Weekly Grid')
    .replace(/[\\/?*[\]:]/g, '')
    .slice(0, 31);
  XLSX.utils.book_append_sheet(wb, wsGrid, gridSheetName);

  const safeCode = (schoolCode || 'EDUGAP').replace(/[^a-zA-Z0-9_-]/g, '');
  const safeDept = departmentName.replace(/\s+/g, '_');
  XLSX.writeFile(wb, `${safeCode}_${safeDept}_Timetable_Template.xlsx`);
}
