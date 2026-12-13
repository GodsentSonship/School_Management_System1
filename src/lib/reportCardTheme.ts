import type { AttendanceRecord, School } from '../types/edugap';

export interface ReportCardPalette {
  primary: string;   // Banner/header pills & "REPORT CARD" title
  secondary: string; // Tinted subject/attendance/remarks boxes
  surface: string;   // Card page background
  text: string;      // Body ink color
}

export const DEFAULT_REPORT_CARD_PALETTE: ReportCardPalette = {
  primary: '#4A74A5',
  secondary: '#C5D7F2',
  surface: '#F4F7FC',
  text: '#0F172A',
};

export const REPORT_CARD_COLOR_PRESETS: {
  id: string;
  name: string;
  palette: ReportCardPalette;
}[] = [
  {
    id: 'classic_blue',
    name: 'Classic Slate Blue',
    palette: { primary: '#4A74A5', secondary: '#C5D7F2', surface: '#F4F7FC', text: '#0F172A' },
  },
  {
    id: 'emerald_crest',
    name: 'Emerald Crest',
    palette: { primary: '#0F5132', secondary: '#D1E7DD', surface: '#F3FAF6', text: '#0F172A' },
  },
  {
    id: 'royal_crimson',
    name: 'Royal Maroon',
    palette: { primary: '#881337', secondary: '#FCE7F3', surface: '#FFF7FA', text: '#1E1B2E' },
  },
  {
    id: 'oxford_navy',
    name: 'Oxford Navy',
    palette: { primary: '#1E3A8A', secondary: '#DBEAFE', surface: '#F5F9FF', text: '#0F172A' },
  },
  {
    id: 'gold_charcoal',
    name: 'Charcoal & Amber',
    palette: { primary: '#334155', secondary: '#FEF3C7', surface: '#FFFDF7', text: '#0F172A' },
  },
];

export function sanitizeHexColor(raw: string | undefined, fallback: string): string {
  const val = String(raw || '').trim();
  if (/^#[0-9a-fA-F]{6}$/.test(val)) return val.toUpperCase();
  if (/^#[0-9a-fA-F]{3}$/.test(val)) {
    const r = val[1];
    const g = val[2];
    const b = val[3];
    return `#${r}${r}${g}${g}${b}${b}`.toUpperCase();
  }
  return fallback;
}

export function getReportCardPalette(school?: Partial<School> | null): ReportCardPalette {
  return {
    primary: sanitizeHexColor(school?.reportCardPrimaryColor, DEFAULT_REPORT_CARD_PALETTE.primary),
    secondary: sanitizeHexColor(school?.reportCardSecondaryColor, DEFAULT_REPORT_CARD_PALETTE.secondary),
    surface: sanitizeHexColor(school?.reportCardSurfaceColor, DEFAULT_REPORT_CARD_PALETTE.surface),
    text: sanitizeHexColor(school?.reportCardTextColor, DEFAULT_REPORT_CARD_PALETTE.text),
  };
}

export function hexToRgb(hex: string): [number, number, number] {
  const clean = sanitizeHexColor(hex, '#4A74A5').slice(1);
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

export function getContrastTextColor(bgHex: string): string {
  const [r, g, b] = hexToRgb(bgHex);
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance > 0.6 ? '#0F172A' : '#FFFFFF';
}

export interface ReportCardAttendanceSummary {
  present: number;
  excused: number;
  unexcused: number;
  total: number;
}

export function computeStudentAttendanceSummary(
  records: AttendanceRecord[],
  studentId: string
): ReportCardAttendanceSummary {
  const stuAtt = records.filter((a) => a.type === 'student' && a.targetId === studentId);
  const present = stuAtt.filter((a) => a.status === 'present' || a.status === 'late').length;
  const excused = stuAtt.filter((a) => a.status === 'excused').length;
  const unexcused = stuAtt.filter((a) => a.status === 'absent').length;
  return {
    present,
    excused,
    unexcused,
    total: stuAtt.length,
  };
}
