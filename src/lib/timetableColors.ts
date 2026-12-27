import type { Subject, TeachingMode, TimetablePeriodTemplate } from '../types/edugap';

export interface TimetableColorToken {
  key: string;
  swatch: string;
  bg: string;
  border: string;
  text: string;
  solidBg: string;
}

/**
 * Curated, high-contrast color palette designed for both light & dark modes.
 * Distinct hues make subjects and teachers immediately distinguishable on a timetable grid.
 */
export const TIMETABLE_PALETTE: TimetableColorToken[] = [
  {
    key: 'emerald',
    swatch: '#059669',
    bg: 'bg-emerald-50 dark:bg-emerald-950/40',
    border: 'border-emerald-200 dark:border-emerald-800/70',
    text: 'text-emerald-900 dark:text-emerald-100',
    solidBg: 'bg-emerald-600 text-white',
  },
  {
    key: 'blue',
    swatch: '#2563EB',
    bg: 'bg-blue-50 dark:bg-blue-950/40',
    border: 'border-blue-200 dark:border-blue-800/70',
    text: 'text-blue-900 dark:text-blue-100',
    solidBg: 'bg-blue-600 text-white',
  },
  {
    key: 'amber',
    swatch: '#D97706',
    bg: 'bg-amber-50 dark:bg-amber-950/40',
    border: 'border-amber-200 dark:border-amber-800/70',
    text: 'text-amber-900 dark:text-amber-100',
    solidBg: 'bg-amber-600 text-white',
  },
  {
    key: 'rose',
    swatch: '#E11D48',
    bg: 'bg-rose-50 dark:bg-rose-950/40',
    border: 'border-rose-200 dark:border-rose-800/70',
    text: 'text-rose-900 dark:text-rose-100',
    solidBg: 'bg-rose-600 text-white',
  },
  {
    key: 'teal',
    swatch: '#0D9488',
    bg: 'bg-teal-50 dark:bg-teal-950/40',
    border: 'border-teal-200 dark:border-teal-800/70',
    text: 'text-teal-900 dark:text-teal-100',
    solidBg: 'bg-teal-600 text-white',
  },
  {
    key: 'indigo',
    swatch: '#4F46E5',
    bg: 'bg-indigo-50 dark:bg-indigo-950/40',
    border: 'border-indigo-200 dark:border-indigo-800/70',
    text: 'text-indigo-900 dark:text-indigo-100',
    solidBg: 'bg-indigo-600 text-white',
  },
  {
    key: 'orange',
    swatch: '#EA580C',
    bg: 'bg-orange-50 dark:bg-orange-950/40',
    border: 'border-orange-200 dark:border-orange-800/70',
    text: 'text-orange-900 dark:text-orange-100',
    solidBg: 'bg-orange-600 text-white',
  },
  {
    key: 'cyan',
    swatch: '#0891B2',
    bg: 'bg-cyan-50 dark:bg-cyan-950/40',
    border: 'border-cyan-200 dark:border-cyan-800/70',
    text: 'text-cyan-900 dark:text-cyan-100',
    solidBg: 'bg-cyan-600 text-white',
  },
  {
    key: 'fuchsia',
    swatch: '#C026D3',
    bg: 'bg-fuchsia-50 dark:bg-fuchsia-950/40',
    border: 'border-fuchsia-200 dark:border-fuchsia-800/70',
    text: 'text-fuchsia-900 dark:text-fuchsia-100',
    solidBg: 'bg-fuchsia-600 text-white',
  },
  {
    key: 'lime',
    swatch: '#65A30D',
    bg: 'bg-lime-50 dark:bg-lime-950/40',
    border: 'border-lime-200 dark:border-lime-800/70',
    text: 'text-lime-900 dark:text-lime-100',
    solidBg: 'bg-lime-600 text-white',
  },
  {
    key: 'sky',
    swatch: '#0284C7',
    bg: 'bg-sky-50 dark:bg-sky-950/40',
    border: 'border-sky-200 dark:border-sky-800/70',
    text: 'text-sky-900 dark:text-sky-100',
    solidBg: 'bg-sky-600 text-white',
  },
  {
    key: 'red',
    swatch: '#DC2626',
    bg: 'bg-red-50 dark:bg-red-950/40',
    border: 'border-red-200 dark:border-red-800/70',
    text: 'text-red-900 dark:text-red-100',
    solidBg: 'bg-red-600 text-white',
  },
  {
    key: 'slate',
    swatch: '#475569',
    bg: 'bg-slate-100 dark:bg-slate-800/60',
    border: 'border-slate-300 dark:border-slate-700',
    text: 'text-slate-900 dark:text-slate-100',
    solidBg: 'bg-slate-600 text-white',
  },
  {
    key: 'pink',
    swatch: '#DB2777',
    bg: 'bg-pink-50 dark:bg-pink-950/40',
    border: 'border-pink-200 dark:border-pink-800/70',
    text: 'text-pink-900 dark:text-pink-100',
    solidBg: 'bg-pink-600 text-white',
  },
];

function hashString(str: string): number {
  let hash = 5381;
  for (let i = 0; i < str.length; i += 1) {
    hash = ((hash << 5) + hash + str.charCodeAt(i)) >>> 0;
  }
  return hash;
}

export function getTimetableColorByKey(key?: string): TimetableColorToken | undefined {
  if (!key) return undefined;
  return TIMETABLE_PALETTE.find((t) => t.key === key);
}

/** Deterministic subject color so the same subject keeps its color everywhere in the app. */
export function getSubjectColor(subjectKey: string, preferredKey?: string): TimetableColorToken {
  const explicit = getTimetableColorByKey(preferredKey);
  if (explicit) return explicit;
  const normalized = String(subjectKey || 'subject').trim().toLowerCase();
  if (!normalized) return TIMETABLE_PALETTE[0];
  return TIMETABLE_PALETTE[hashString(`sub:${normalized}`) % TIMETABLE_PALETTE.length];
}

/** Deterministic teacher color offset from subjects to reduce visual collision. */
export function getTeacherColor(teacherKey: string): TimetableColorToken {
  const normalized = String(teacherKey || 'teacher').trim().toLowerCase();
  if (!normalized) return TIMETABLE_PALETTE[12];
  return TIMETABLE_PALETTE[(hashString(`tch:${normalized}`) + 5) % TIMETABLE_PALETTE.length];
}

export function getShortInitials(name?: string): string {
  const parts = String(name || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export const DEFAULT_TIMETABLE_PERIODS: TimetablePeriodTemplate[] = [
  { id: 'p1', label: 'Period 1', startTime: '08:00', endTime: '08:45' },
  { id: 'p2', label: 'Period 2', startTime: '08:45', endTime: '09:30' },
  { id: 'b1', label: 'Short Break', startTime: '09:30', endTime: '10:00', isBreak: true },
  { id: 'p3', label: 'Period 3', startTime: '10:00', endTime: '10:45' },
  { id: 'p4', label: 'Period 4', startTime: '10:45', endTime: '11:30' },
  { id: 'p5', label: 'Period 5', startTime: '11:30', endTime: '12:15' },
  { id: 'b2', label: 'Lunch Break', startTime: '12:15', endTime: '13:00', isBreak: true },
  { id: 'p6', label: 'Period 6', startTime: '13:00', endTime: '13:45' },
  { id: 'p7', label: 'Period 7', startTime: '13:45', endTime: '14:30' },
];

export const TEACHING_MODE_OPTIONS: Array<{
  value: TeachingMode;
  label: string;
  shortLabel: string;
  description: string;
}> = [
  {
    value: 'class_teacher',
    label: 'Class Teacher (1 Teacher per Class)',
    shortLabel: 'Class Teacher',
    description:
      'One teacher handles a class across most subjects. The class teacher is auto-filled on every period.',
  },
  {
    value: 'subject_based',
    label: 'Subject-Based (Specialist Teachers)',
    shortLabel: 'Subject-Based',
    description:
      'Teachers move between classes to teach their assigned subject (e.g. Ghanaian Language from Basic 4 to JHS 3).',
  },
  {
    value: 'hybrid',
    label: 'Both (Class + Subject Teachers)',
    shortLabel: 'Both (Hybrid)',
    description:
      'Each class has a homeroom Class Teacher while specialist teachers also take assigned subjects across classes.',
  },
];

export function getTeachingModeMeta(mode?: TeachingMode) {
  return (
    TEACHING_MODE_OPTIONS.find((m) => m.value === mode) || TEACHING_MODE_OPTIONS[2]
  );
}

/**
 * Returns the assigned teacher ID for a given subject in a specific class.
 * Prioritizes per-class specialist mapping (`classTeacherMap`), then the primary `teacherId`.
 */
export function getSubjectTeacherForClass(
  subject?: Partial<Subject> | null,
  classId?: string
): string {
  if (!subject) return '';
  if (classId && subject.classTeacherMap && subject.classTeacherMap[classId]) {
    return subject.classTeacherMap[classId];
  }
  return subject.teacherId || '';
}

/**
 * Checks whether an employee is assigned to teach a subject in a specific class.
 */
export function doesTeacherTeachSubjectInClass(
  subject: Partial<Subject>,
  employeeId: string,
  classId: string
): boolean {
  if (!employeeId) return false;
  const mapped = subject.classTeacherMap?.[classId];
  if (mapped) {
    return mapped === employeeId;
  }
  const hasAnyClassMapping = subject.classTeacherMap && Object.keys(subject.classTeacherMap).length > 0;
  if (hasAnyClassMapping) {
    // If another class has an explicit teacher in classTeacherMap, still allow primary teacherId/teacherIds on unmapped classes
    const isListed =
      subject.teacherId === employeeId ||
      Boolean(subject.teacherIds?.includes(employeeId));
    if (!isListed) return false;
  } else {
    const isListed =
      subject.teacherId === employeeId ||
      Boolean(subject.teacherIds?.includes(employeeId));
    if (!isListed) return false;
  }
  if (Array.isArray(subject.classIds) && subject.classIds.length > 0) {
    return subject.classIds.includes(classId);
  }
  return true;
}
