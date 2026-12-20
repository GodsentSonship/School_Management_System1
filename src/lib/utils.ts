import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';
import * as XLSX from 'xlsx';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function generateId(prefix = 'id'): string {
  const rand = Math.random().toString(36).slice(2, 8);
  const ts = Date.now().toString(36);
  return `${prefix}_${ts}_${rand}`.replace(/[^a-zA-Z0-9_-]/g, '');
}

export function formatMoney(amount: number, currency = 'GHS'): string {
  const val = Number.isFinite(amount) ? amount : 0;
  try {
    return new Intl.NumberFormat('en-GH', {
      style: 'currency',
      currency: currency || 'GHS',
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(val);
  } catch {
    return `${currency} ${val.toFixed(2)}`;
  }
}

export function formatDate(value: unknown): string {
  if (!value) return '—';
  if (typeof value === 'object' && value !== null && 'toDate' in value && typeof (value as { toDate: () => Date }).toDate === 'function') {
    return (value as { toDate: () => Date }).toDate().toISOString().slice(0, 10);
  }
  const str = String(value);
  return str.length >= 10 ? str.slice(0, 10) : str;
}

export function toIsoString(value: unknown): string {
  if (!value) return new Date().toISOString();
  if (typeof value === 'object' && value !== null && 'toDate' in value && typeof (value as { toDate: () => Date }).toDate === 'function') {
    return (value as { toDate: () => Date }).toDate().toISOString();
  }
  return String(value);
}

export interface ParsedExcelSheet {
  sheetName: string;
  rows: Record<string, unknown>[];
  grid: unknown[][];
}

export function sanitizeExcelSheetName(name: string, usedNames?: Set<string>): string {
  const cleaned = String(name || 'Sheet')
    .replace(/[:\\/?*[\]]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 31) || 'Sheet';
  if (!usedNames) return cleaned;
  let candidate = cleaned;
  let suffix = 2;
  while (usedNames.has(candidate.toLowerCase())) {
    const tag = ` (${suffix})`;
    candidate = `${cleaned.slice(0, Math.max(1, 31 - tag.length))}${tag}`;
    suffix += 1;
  }
  usedNames.add(candidate.toLowerCase());
  return candidate;
}

export function exportToExcel(rows: Record<string, unknown>[], filename: string, sheetName = 'Sheet1') {
  const worksheet = XLSX.utils.json_to_sheet(rows);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, sanitizeExcelSheetName(sheetName));
  XLSX.writeFile(workbook, filename.endsWith('.xlsx') ? filename : `${filename}.xlsx`);
}

export function exportMultiSheetExcel(
  sheets: { sheetName: string; rows: Record<string, unknown>[] }[],
  filename: string
) {
  const workbook = XLSX.utils.book_new();
  const used = new Set<string>();
  sheets.forEach((entry) => {
    const safeRows = entry.rows.length > 0 ? entry.rows : [{ Info: 'No rows' }];
    const worksheet = XLSX.utils.json_to_sheet(safeRows);
    XLSX.utils.book_append_sheet(workbook, worksheet, sanitizeExcelSheetName(entry.sheetName, used));
  });
  XLSX.writeFile(workbook, filename.endsWith('.xlsx') ? filename : `${filename}.xlsx`);
}

export async function parseExcelFile(file: File): Promise<Record<string, unknown>[]> {
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: 'array' });
  const firstSheet = workbook.SheetNames[0];
  if (!firstSheet) return [];
  return XLSX.utils.sheet_to_json<Record<string, unknown>>(workbook.Sheets[firstSheet]);
}

export async function parseExcelWorkbook(file: File): Promise<ParsedExcelSheet[]> {
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: 'array' });
  return workbook.SheetNames.map((sheetName) => {
    const ws = workbook.Sheets[sheetName];
    return {
      sheetName: String(sheetName || '').trim(),
      rows: XLSX.utils.sheet_to_json<Record<string, unknown>>(ws, { defval: '' }),
      grid: XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, defval: '' }),
    };
  });
}

export function normalizeExcelDateString(value: unknown, fallback = '2012-01-01'): string {
  if (typeof value === 'number' && Number.isFinite(value) && value > 1000 && value < 100000) {
    try {
      const parsed = XLSX.SSF.parse_date_code(value);
      if (parsed && parsed.y && parsed.m && parsed.d) {
        return `${String(parsed.y).padStart(4, '0')}-${String(parsed.m).padStart(2, '0')}-${String(parsed.d).padStart(2, '0')}`;
      }
    } catch {
      // fall through
    }
  }
  const raw = String(value ?? '').trim();
  if (!raw) return fallback;
  if (/^\d{4}-\d{2}-\d{2}/.test(raw)) return raw.slice(0, 10);
  const parsedMs = Date.parse(raw);
  if (!Number.isNaN(parsedMs)) {
    return new Date(parsedMs).toISOString().slice(0, 10);
  }
  return fallback;
}

export function getInitials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() || '')
    .join('') || 'ED';
}

export async function readAndCompressImageFile(
  file: File,
  options: { maxSize?: number; quality?: number; preserveTransparency?: boolean } = {}
): Promise<string> {
  const { maxSize = 320, quality = 0.84, preserveTransparency = false } = options;

  const rawDataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read image file.'));
    reader.readAsDataURL(file);
  });

  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return rawDataUrl;
  }

  return new Promise<string>((resolve) => {
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, maxSize / Math.max(img.width || maxSize, img.height || maxSize));
      const width = Math.max(1, Math.round((img.width || maxSize) * scale));
      const height = Math.max(1, Math.round((img.height || maxSize) * scale));
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve(rawDataUrl);
        return;
      }
      const isPngLike =
        preserveTransparency &&
        (file.type === 'image/png' || file.type === 'image/svg+xml' || file.type === 'image/webp');
      if (!isPngLike) {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, width, height);
      }
      ctx.drawImage(img, 0, 0, width, height);
      const outputMime = isPngLike ? 'image/png' : 'image/jpeg';
      resolve(canvas.toDataURL(outputMime, quality));
    };
    img.onerror = () => resolve(rawDataUrl);
    img.src = rawDataUrl;
  });
}

export function normalizePhoneKey(phone: string): string {
  const digits = String(phone || '').replace(/[^0-9]/g, '');
  if (!digits) return '';
  // Normalize Ghana local (0244xxxxxx -> 244xxxxxx) and international (+233244xxxxxx -> 244xxxxxx)
  if (digits.startsWith('233') && digits.length >= 12) {
    return digits.slice(-9);
  }
  if (digits.startsWith('0') && digits.length === 10) {
    return digits.slice(-9);
  }
  return digits.length > 9 ? digits.slice(-9) : digits;
}

export function formatChildrenSummary(children: { name: string; className: string }[]): string {
  const formatted = children.map((c) => `${c.name} (${c.className})`);
  if (formatted.length <= 1) return formatted[0] || '';
  if (formatted.length === 2) return `${formatted[0]} and ${formatted[1]}`;
  return `${formatted.slice(0, -1).join(', ')}, and ${formatted[formatted.length - 1]}`;
}
