import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import type { AcademicYear, ClassRoom, School, Student } from '../types/edugap';

export interface StudentRegisterPdfOptions {
  school: School;
  classes: ClassRoom[];
  students: Student[];
  selectedClassId: string; // 'all' or specific classId
  statusFilter: string; // 'active' | 'all' | 'graduated' | 'transferred' | 'withdrawn' | 'alumni'
  academicYearLabel: string;
  includeOverviewPage?: boolean;
  onProgress?: (label: string) => void;
}

const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const NAVY: [number, number, number] = [9, 50, 122]; // #09327A
const PLUM: [number, number, number] = [109, 18, 96]; // #6D1260
const GOLD: [number, number, number] = [245, 183, 0]; // #F5B700
const PINK_BG: [number, number, number] = [252, 231, 234]; // #FCE7EA
const GRID_BORDER: [number, number, number] = [203, 213, 225]; // #CBD5E1
const ZEBRA_BG: [number, number, number] = [248, 250, 252]; // #F8FAFC
const DARK_TEXT: [number, number, number] = [15, 23, 42];
const MUTED_TEXT: [number, number, number] = [71, 85, 105];

const PAGE_W = 297;
const PAGE_H = 210;
const MARGIN_X = 6;
const CONTENT_W = PAGE_W - MARGIN_X * 2; // 285mm
const HEADER_H = 29;
const TABLE_START_Y = 30.5;
const FOOTER_H = 12;

function formatRegisterDate(iso?: string): string {
  if (!iso) return '—';
  const raw = String(iso).trim();
  if (!raw) return '—';
  // Parse YYYY-MM-DD directly to avoid timezone shifting
  const ymd = raw.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (ymd) {
    const year = ymd[1];
    const monthIdx = Math.max(0, Math.min(11, parseInt(ymd[2], 10) - 1));
    const day = ymd[3];
    return `${day}-${MONTHS_SHORT[monthIdx]}-${year}`;
  }
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) return raw;
  const day = String(parsed.getDate()).padStart(2, '0');
  const mon = MONTHS_SHORT[parsed.getMonth()];
  return `${day}-${mon}-${parsed.getFullYear()}`;
}

function computeAgeLabel(dob?: string): string {
  if (!dob) return '—';
  const parsed = new Date(dob);
  if (Number.isNaN(parsed.getTime())) return '—';
  const now = new Date();
  let years = now.getFullYear() - parsed.getFullYear();
  let months = now.getMonth() - parsed.getMonth();
  if (now.getDate() < parsed.getDate()) months -= 1;
  if (months < 0) {
    years -= 1;
    months += 12;
  }
  if (years < 0) return '—';
  if (years === 0) return `${Math.max(0, months)} mo${months === 1 ? '' : 's'}`;
  return `${years} yr${years === 1 ? '' : 's'}`;
}

function formatPhoneReadable(phone?: string): string {
  const raw = String(phone || '').trim();
  if (!raw) return '—';
  const digits = raw.replace(/\D/g, '');
  if (digits.length === 10 && digits.startsWith('0')) {
    return `${digits.slice(0, 4)} ${digits.slice(4, 7)} ${digits.slice(7)}`;
  }
  if (digits.length === 12 && digits.startsWith('233')) {
    return `0${digits.slice(3, 6)} ${digits.slice(6, 9)} ${digits.slice(9)}`;
  }
  return raw;
}

function formatFullNameRegister(s: Student): string {
  const last = String(s.lastName || '').trim();
  const first = String(s.firstName || '').trim();
  const other = String(s.otherNames || '').trim();
  const given = [first, other].filter(Boolean).join(' ');
  if (last && given) return `${last}, ${given}`;
  return last || given || 'Unnamed Student';
}

function hasMedicalAlert(notes?: string): boolean {
  const clean = String(notes || '').trim().toLowerCase();
  return Boolean(clean && clean !== 'none' && clean !== 'nil' && clean !== 'n/a' && clean !== '-');
}

function getStatusBadgeStyle(status: Student['status']): {
  label: string;
  bg: [number, number, number];
  fg: [number, number, number];
} {
  switch (status) {
    case 'active':
      return { label: 'Active', bg: [21, 128, 61], fg: [255, 255, 255] };
    case 'graduated':
      return { label: 'Graduated', bg: [29, 78, 216], fg: [255, 255, 255] };
    case 'alumni':
      return { label: 'Alumni', bg: [79, 70, 229], fg: [255, 255, 255] };
    case 'transferred':
      return { label: 'Transferred', bg: [180, 83, 9], fg: [255, 255, 255] };
    case 'withdrawn':
      return { label: 'Withdrawn', bg: [185, 28, 28], fg: [255, 255, 255] };
    default:
      return { label: String(status || 'Active'), bg: [71, 85, 105], fg: [255, 255, 255] };
  }
}

export function deriveAcademicYearLabel(academicYears: AcademicYear[] = []): string {
  const current = academicYears.find((y) => y.isCurrent) || academicYears[0];
  if (current?.name) {
    return current.name.replace(/-/g, ' / ').replace(/\s*\/\s*/, ' / ');
  }
  const now = new Date();
  const startYr = now.getMonth() >= 7 ? now.getFullYear() : now.getFullYear() - 1;
  return `${startYr} / ${startYr + 1}`;
}

/**
 * Generates the smooth sweeping gold + royal-blue header wave artwork as a high-res PNG.
 * All text and badges are drawn separately as crisp selectable vector elements in jsPDF.
 */
function createWaveHeaderBannerPng(): string | undefined {
  if (typeof document === 'undefined') return undefined;
  try {
    const w = 2376; // 8px per mm
    const h = Math.round(HEADER_H * 8); // 232px
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return undefined;

    // White base background
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, w, h);

    // Subtle light right-corner shadow glow under top-right gold curve
    // Left sweeping gold ribbon
    ctx.beginPath();
    ctx.moveTo(0, h * 0.62);
    ctx.bezierCurveTo(w * 0.08, h * 0.90, w * 0.30, h * 0.95, w * 0.62, h * 0.89);
    ctx.bezierCurveTo(w * 0.72, h * 0.87, w * 0.78, h * 0.60, w * 0.86, h * 0.25);
    ctx.bezierCurveTo(w * 0.90, h * 0.08, w * 0.95, h * 0.02, w, 0);
    ctx.lineTo(w, h);
    ctx.lineTo(0, h);
    ctx.closePath();
    const goldGrad = ctx.createLinearGradient(0, h * 0.5, w, 0);
    goldGrad.addColorStop(0, '#F59E0B');
    goldGrad.addColorStop(0.55, '#FACC15');
    goldGrad.addColorStop(1, '#EAB308');
    ctx.fillStyle = goldGrad;
    ctx.fill();

    // Inner bright royal-blue wave overlapping the gold ribbon
    ctx.beginPath();
    ctx.moveTo(0, h * 0.82);
    ctx.bezierCurveTo(w * 0.09, h * 0.97, w * 0.28, h * 0.99, w * 0.60, h * 0.94);
    ctx.bezierCurveTo(w * 0.71, h * 0.92, w * 0.79, h * 0.66, w * 0.865, h * 0.34);
    ctx.bezierCurveTo(w * 0.905, h * 0.16, w * 0.955, h * 0.09, w, h * 0.08);
    ctx.lineTo(w, h);
    ctx.lineTo(0, h);
    ctx.closePath();
    const blueGrad = ctx.createLinearGradient(0, h, w, h * 0.1);
    blueGrad.addColorStop(0, '#0B3E91');
    blueGrad.addColorStop(0.65, '#09327A');
    blueGrad.addColorStop(1, '#0D52B8');
    ctx.fillStyle = blueGrad;
    ctx.fill();

    // Deep glossy navy wave highlight on far right (behind Academic Year badge)
    ctx.beginPath();
    ctx.moveTo(w * 0.72, h);
    ctx.bezierCurveTo(w * 0.79, h * 0.78, w * 0.86, h * 0.44, w * 0.93, h * 0.30);
    ctx.bezierCurveTo(w * 0.96, h * 0.24, w * 0.985, h * 0.22, w, h * 0.22);
    ctx.lineTo(w, h);
    ctx.closePath();
    const rightGrad = ctx.createLinearGradient(w * 0.72, h * 0.25, w, h);
    rightGrad.addColorStop(0, '#072C6E');
    rightGrad.addColorStop(1, '#0C46A6');
    ctx.fillStyle = rightGrad;
    ctx.fill();

    // Bottom crisp hairline stripe
    ctx.fillStyle = '#09327A';
    ctx.fillRect(0, h - 4, w, 4);

    return canvas.toDataURL('image/png');
  } catch {
    return undefined;
  }
}

async function rasterizeImageContain(src: string | undefined, targetSize = 240): Promise<string | undefined> {
  if (!src || typeof document === 'undefined') return undefined;
  return new Promise((resolve) => {
    const timer = window.setTimeout(() => resolve(undefined), 4000);
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      window.clearTimeout(timer);
      try {
        const canvas = document.createElement('canvas');
        canvas.width = targetSize;
        canvas.height = targetSize;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(undefined);
          return;
        }
        ctx.clearRect(0, 0, targetSize, targetSize);
        const ratio = Math.min(targetSize / (img.width || targetSize), targetSize / (img.height || targetSize));
        const dw = (img.width || targetSize) * ratio;
        const dh = (img.height || targetSize) * ratio;
        ctx.drawImage(img, (targetSize - dw) / 2, (targetSize - dh) / 2, dw, dh);
        resolve(canvas.toDataURL('image/png'));
      } catch {
        resolve(undefined);
      }
    };
    img.onerror = () => {
      window.clearTimeout(timer);
      resolve(undefined);
    };
    img.src = src;
  });
}

async function rasterizePassportPhotoCover(src: string | undefined, size = 160): Promise<string | undefined> {
  if (!src || typeof document === 'undefined') return undefined;
  return new Promise((resolve) => {
    const timer = window.setTimeout(() => resolve(undefined), 4000);
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      window.clearTimeout(timer);
      try {
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(undefined);
          return;
        }
        ctx.fillStyle = '#F8FAFC';
        ctx.fillRect(0, 0, size, size);

        // Center-crop cover biased slightly toward top (so faces/heads stay framed nicely)
        const iw = img.width || size;
        const ih = img.height || size;
        const scale = Math.max(size / iw, size / ih);
        const sw = size / scale;
        const sh = size / scale;
        const sx = Math.max(0, (iw - sw) / 2);
        const sy = Math.max(0, (ih - sh) * 0.22);

        ctx.drawImage(img, sx, sy, sw, sh, 0, 0, size, size);
        resolve(canvas.toDataURL('image/jpeg', 0.85));
      } catch {
        resolve(undefined);
      }
    };
    img.onerror = () => {
      window.clearTimeout(timer);
      resolve(undefined);
    };
    img.src = src;
  });
}

function drawDefaultBookCrest(doc: jsPDF, cx: number, cy: number) {
  // Clean vector graduation cap + open book emblem (mirrors the reference style when no school logo is uploaded)
  doc.setFillColor(NAVY[0], NAVY[1], NAVY[2]);
  // Left & right open book wings (navy base)
  doc.triangle(cx - 11, cy + 5.5, cx - 1, cy + 2.5, cx - 1, cy + 8, 'F');
  doc.triangle(cx + 11, cy + 5.5, cx + 1, cy + 2.5, cx + 1, cy + 8, 'F');
  // Gold middle book leaves
  doc.setFillColor(GOLD[0], GOLD[1], GOLD[2]);
  doc.triangle(cx - 9.5, cy + 2.2, cx - 0.8, cy + 4.8, cx - 0.8, cy + 1.5, 'F');
  doc.triangle(cx + 9.5, cy + 2.2, cx + 0.8, cy + 4.8, cx + 0.8, cy + 1.5, 'F');
  // Mortarboard graduation cap on top
  doc.setFillColor(NAVY[0], NAVY[1], NAVY[2]);
  doc.triangle(cx, cy - 8.5, cx - 9, cy - 4, cx + 9, cy - 4, 'F');
  doc.triangle(cx, cy + 0.5, cx - 9, cy - 4, cx + 9, cy - 4, 'F');
  // Gold tassel
  doc.setDrawColor(GOLD[0], GOLD[1], GOLD[2]);
  doc.setLineWidth(0.7);
  doc.line(cx + 7.2, cy - 3.6, cx + 7.2, cy + 1.2);
  doc.setFillColor(GOLD[0], GOLD[1], GOLD[2]);
  doc.circle(cx + 7.2, cy + 1.6, 0.9, 'F');
}

function drawRegisterHeader(params: {
  doc: jsPDF;
  school: School;
  classLabel: string;
  academicYearLabel: string;
  waveBannerPng?: string;
  logoPng?: string;
  subtitleText?: string;
}) {
  const { doc, school, classLabel, academicYearLabel, waveBannerPng, logoPng, subtitleText } = params;

  if (waveBannerPng) {
    try {
      doc.addImage(waveBannerPng, 'PNG', 0, 0, PAGE_W, HEADER_H);
    } catch {
      doc.setFillColor(255, 255, 255);
      doc.rect(0, 0, PAGE_W, HEADER_H, 'F');
      doc.setFillColor(NAVY[0], NAVY[1], NAVY[2]);
      doc.rect(0, HEADER_H - 2, PAGE_W, 2, 'F');
    }
  } else {
    doc.setFillColor(255, 255, 255);
    doc.rect(0, 0, PAGE_W, HEADER_H, 'F');
    doc.setFillColor(GOLD[0], GOLD[1], GOLD[2]);
    doc.rect(0, HEADER_H - 3.2, PAGE_W, 1.8, 'F');
    doc.setFillColor(NAVY[0], NAVY[1], NAVY[2]);
    doc.rect(0, HEADER_H - 1.4, PAGE_W, 1.4, 'F');
  }

  // Left: School Logo or crisp book/cap emblem
  if (logoPng) {
    try {
      doc.addImage(logoPng, 'PNG', 11, 2.2, 20.5, 20.5);
    } catch {
      drawDefaultBookCrest(doc, 22, 13);
    }
  } else {
    drawDefaultBookCrest(doc, 22, 13);
  }

  // Center: School Name (bold deep navy, scaled to fit neatly)
  const schoolNameUpper = String(school.name || 'SCHOOL').toUpperCase();
  const maxNameWidth = 178;
  let nameFontSize = 22;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(nameFontSize);
  while (doc.getTextWidth(schoolNameUpper) > maxNameWidth && nameFontSize > 12) {
    nameFontSize -= 1;
    doc.setFontSize(nameFontSize);
  }
  doc.setTextColor(NAVY[0], NAVY[1], NAVY[2]);
  doc.text(schoolNameUpper, PAGE_W / 2 - 2, 11.2, { align: 'center' });

  // Sub-row: "STUDENT REGISTER" + Plum rounded pill "CLASS: <NAME>"
  const regTitle = subtitleText || 'STUDENT REGISTER';
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12.5);
  const titleW = doc.getTextWidth(regTitle);

  const badgeText = classLabel.toUpperCase();
  doc.setFontSize(11);
  const badgeTextW = doc.getTextWidth(badgeText);
  const badgeW = Math.max(46, badgeTextW + 14);
  const badgeH = 7.4;
  const gap = 6;
  const combinedW = titleW + gap + badgeW;
  const startX = PAGE_W / 2 - 2 - combinedW / 2;

  doc.setFontSize(12.5);
  doc.setTextColor(DARK_TEXT[0], DARK_TEXT[1], DARK_TEXT[2]);
  doc.text(regTitle, startX, 19.8);

  const pillX = startX + titleW + gap;
  const pillY = 14.4;
  doc.setFillColor(PLUM[0], PLUM[1], PLUM[2]);
  doc.roundedRect(pillX, pillY, badgeW, badgeH, 3.7, 3.7, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(255, 255, 255);
  doc.text(badgeText, pillX + badgeW / 2, pillY + 5.15, { align: 'center' });

  // Right: Academic Year pill sitting cleanly over the royal-blue wave
  const yrLabel = `Academic Year: ${academicYearLabel}`;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  const yrW = Math.max(48, doc.getTextWidth(yrLabel) + 9);
  const yrX = PAGE_W - MARGIN_X - yrW;
  const yrY = 12.2;
  doc.setFillColor(9, 50, 122);
  doc.setDrawColor(255, 255, 255);
  doc.setLineWidth(0.45);
  doc.roundedRect(yrX, yrY, yrW, 7.6, 3.8, 3.8, 'FD');
  doc.setTextColor(255, 255, 255);
  doc.text(yrLabel, yrX + yrW / 2, yrY + 5.05, { align: 'center' });
}

function drawRegisterFooter(params: {
  doc: jsPDF;
  school: School;
  leftSummary: string;
  pageNumber: number;
  totalPages: number;
  generatedDate: string;
}) {
  const { doc, school, leftSummary, pageNumber, totalPages, generatedDate } = params;
  const yTop = PAGE_H - 9.5;

  // Thin crisp bottom divider
  doc.setDrawColor(226, 232, 240);
  doc.setLineWidth(0.25);
  doc.line(MARGIN_X, yTop, PAGE_W - MARGIN_X, yTop);

  // Summary text on left
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(NAVY[0], NAVY[1], NAVY[2]);
  doc.text(leftSummary, MARGIN_X, yTop + 4.4);

  // Right metadata
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.2);
  doc.setTextColor(MUTED_TEXT[0], MUTED_TEXT[1], MUTED_TEXT[2]);
  const metaRight = `${school.schoolCode || ''}  ·  Generated ${generatedDate}  ·  Page ${pageNumber} of ${totalPages}`;
  doc.text(metaRight, PAGE_W - MARGIN_X, yTop + 4.4, { align: 'right' });

  // Bottom gold + navy accent stripe
  doc.setFillColor(GOLD[0], GOLD[1], GOLD[2]);
  doc.rect(0, PAGE_H - 2.4, PAGE_W * 0.35, 2.4, 'F');
  doc.setFillColor(NAVY[0], NAVY[1], NAVY[2]);
  doc.rect(PAGE_W * 0.35, PAGE_H - 2.4, PAGE_W * 0.65, 2.4, 'F');
}

function drawInitialsAvatar(doc: jsPDF, fullName: string, gender: string, cx: number, cy: number, radius: number) {
  const bg: [number, number, number] = gender === 'Female' ? [252, 231, 243] : [219, 234, 254];
  const fg: [number, number, number] = gender === 'Female' ? [157, 23, 77] : [30, 64, 175];
  doc.setFillColor(bg[0], bg[1], bg[2]);
  doc.setDrawColor(fg[0], fg[1], fg[2]);
  doc.setLineWidth(0.2);
  doc.circle(cx, cy, radius, 'FD');

  const parts = fullName
    .replace(/,/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
  const initials = parts
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() || '')
    .join('') || 'ST';
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(fg[0], fg[1], fg[2]);
  doc.text(initials, cx, cy + 1.0, { align: 'center' });
}

interface ClassRegisterGroup {
  classId: string;
  className: string;
  students: Student[];
}

export async function downloadStudentRegisterPdf(options: StudentRegisterPdfOptions): Promise<void> {
  const {
    school,
    classes,
    students,
    selectedClassId,
    statusFilter,
    academicYearLabel,
    includeOverviewPage = true,
    onProgress,
  } = options;

  onProgress?.('Preparing register design...');

  const classMap = new Map(classes.map((c) => [c.id, c]));

  const filteredStudents = students
    .filter((s) => {
      const matchesClass = selectedClassId === 'all' || s.classId === selectedClassId;
      const matchesStatus = statusFilter === 'all' || s.status === statusFilter;
      return matchesClass && matchesStatus;
    })
    .sort((a, b) => {
      const byLast = String(a.lastName || '').localeCompare(String(b.lastName || ''));
      if (byLast !== 0) return byLast;
      return String(a.firstName || '').localeCompare(String(b.firstName || ''));
    });

  // Build ordered class sections
  const groups: ClassRegisterGroup[] = [];
  if (selectedClassId !== 'all') {
    const cls = classMap.get(selectedClassId);
    groups.push({
      classId: selectedClassId,
      className: cls?.name || 'Selected Class',
      students: filteredStudents,
    });
  } else {
    const orderedClasses = [...classes].sort((a, b) => (a.levelOrder ?? 999) - (b.levelOrder ?? 999));
    const bucket = new Map<string, Student[]>();
    filteredStudents.forEach((s) => {
      const arr = bucket.get(s.classId) || [];
      arr.push(s);
      bucket.set(s.classId, arr);
    });
    orderedClasses.forEach((cls) => {
      const stuList = bucket.get(cls.id);
      if (stuList && stuList.length > 0) {
        groups.push({ classId: cls.id, className: cls.name, students: stuList });
        bucket.delete(cls.id);
      }
    });
    // Include any students whose classId wasn't found in classes array
    bucket.forEach((stuList, cid) => {
      if (stuList.length > 0) {
        groups.push({ classId: cid, className: classMap.get(cid)?.name || 'Unassigned', students: stuList });
      }
    });
  }

  // Generate artwork assets in parallel
  const waveBannerPng = createWaveHeaderBannerPng();
  const logoPng = await rasterizeImageContain(school.logoUrl, 240);

  // Rasterize student photos (in small parallel batches so UI stays snappy)
  const photoMap = new Map<string, string>();
  const studentsWithPhotos = filteredStudents.filter((s) => Boolean(s.photoUrl));
  if (studentsWithPhotos.length > 0) {
    onProgress?.(`Loading student photos (${studentsWithPhotos.length})...`);
    const batchSize = 8;
    for (let i = 0; i < studentsWithPhotos.length; i += batchSize) {
      const batch = studentsWithPhotos.slice(i, i + batchSize);
      const results = await Promise.all(
        batch.map(async (s) => ({
          id: s.id,
          dataUrl: await rasterizePassportPhotoCover(s.photoUrl, 160),
        }))
      );
      results.forEach(({ id, dataUrl }) => {
        if (dataUrl) photoMap.set(id, dataUrl);
      });
    }
  }

  onProgress?.('Generating PDF register...');

  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const generatedDate = formatRegisterDate(new Date().toISOString().slice(0, 10));

  // Track footer summary per page so we can stamp accurate "Page X of Y" at the end
  const pageSummaries: string[] = [];

  if (groups.length === 0) {
    drawRegisterHeader({
      doc,
      school,
      classLabel: 'CLASS: NO RECORDS',
      academicYearLabel,
      waveBannerPng,
      logoPng,
    });
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(12);
    doc.setTextColor(MUTED_TEXT[0], MUTED_TEXT[1], MUTED_TEXT[2]);
    doc.text('No students matched the selected class and status filter.', PAGE_W / 2, PAGE_H / 2, {
      align: 'center',
    });
    pageSummaries.push('Total Students: 0');
  }

  groups.forEach((group, groupIdx) => {
    if (groupIdx > 0) {
      doc.addPage('a4', 'landscape');
    }

    const boys = group.students.filter((s) => s.gender === 'Male').length;
    const girls = group.students.filter((s) => s.gender === 'Female').length;
    const activeCount = group.students.filter((s) => s.status === 'active').length;
    const medAlertCount = group.students.filter((s) => hasMedicalAlert(s.medicalNotes)).length;
    const summaryText = `${group.className}  ·  Total: ${group.students.length}   |   Boys: ${boys}   |   Girls: ${girls}   |   Active: ${activeCount}   |   Medical Alerts: ${medAlertCount}`;

    const classBadgeLabel = `CLASS: ${group.className}`;
    const startPageNum = doc.getNumberOfPages();

    const bodyRows = group.students.map((s, idx) => [
      String(idx + 1),
      '', // Photo drawn in didDrawCell
      s.studentIdCode || '—',
      formatFullNameRegister(s),
      s.gender || '—',
      formatRegisterDate(s.dateOfBirth),
      computeAgeLabel(s.dateOfBirth),
      formatRegisterDate(s.admissionDate),
      s.guardianName || '—',
      formatPhoneReadable(s.guardianPhone),
      s.address || '—',
      s.previousSchool?.trim() || '—',
      '', // Status pill drawn in didDrawCell
      hasMedicalAlert(s.medicalNotes) ? String(s.medicalNotes).trim() : 'None',
    ]);

    autoTable(doc, {
      startY: TABLE_START_Y,
      margin: {
        top: TABLE_START_Y,
        bottom: FOOTER_H,
        left: MARGIN_X,
        right: MARGIN_X,
      },
      tableWidth: CONTENT_W,
      theme: 'grid',
      head: [
        [
          'No.',
          'Photo',
          'Student ID',
          'Full Name',
          'Gender',
          'Date of Birth',
          'Age',
          'Admission\nDate',
          'Guardian Name',
          'Phone Number',
          'Residential Address',
          'Previous\nSchool',
          'Status',
          'Medical Notes',
        ],
      ],
      body: bodyRows,
      headStyles: {
        fillColor: NAVY,
        textColor: [255, 255, 255],
        fontStyle: 'bold',
        fontSize: 7.4,
        halign: 'center',
        valign: 'middle',
        cellPadding: { top: 2.2, bottom: 2.2, left: 1.0, right: 1.0 },
        lineColor: [255, 255, 255],
        lineWidth: 0.2,
        minCellHeight: 9.5,
      },
      styles: {
        font: 'helvetica',
        fontSize: 7.4,
        textColor: DARK_TEXT,
        valign: 'middle',
        lineColor: GRID_BORDER,
        lineWidth: 0.2,
        cellPadding: { top: 1.4, bottom: 1.4, left: 1.6, right: 1.6 },
        minCellHeight: 14,
        overflow: 'linebreak',
      },
      alternateRowStyles: {
        fillColor: ZEBRA_BG,
      },
      columnStyles: {
        0: { cellWidth: 9, halign: 'center', fontStyle: 'bold' }, // No.
        1: { cellWidth: 15, halign: 'center', cellPadding: 0.8 }, // Photo
        2: { cellWidth: 22, halign: 'center', fontSize: 6.9 }, // Student ID
        3: { cellWidth: 36, halign: 'left', fontStyle: 'bold', fontSize: 7.5 }, // Full Name
        4: { cellWidth: 14, halign: 'center' }, // Gender
        5: { cellWidth: 20, halign: 'center', fontSize: 7.1 }, // Date of Birth
        6: { cellWidth: 12, halign: 'center', fontSize: 7.1 }, // Age
        7: { cellWidth: 20, halign: 'center', fontSize: 7.1 }, // Admission Date
        8: { cellWidth: 29, halign: 'left' }, // Guardian Name
        9: { cellWidth: 23, halign: 'center', fontSize: 7.1 }, // Phone Number
        10: { cellWidth: 33, halign: 'left', fontSize: 7.1 }, // Residential Address
        11: { cellWidth: 17, halign: 'center', fontSize: 6.9 }, // Previous School
        12: { cellWidth: 15, halign: 'center' }, // Status
        13: { cellWidth: 20, halign: 'left', fontSize: 6.9 }, // Medical Notes
      },
      didParseCell: (data) => {
        if (data.section === 'body' && data.column.index === 13) {
          const stu = group.students[data.row.index];
          if (stu && hasMedicalAlert(stu.medicalNotes)) {
            data.cell.styles.fillColor = PINK_BG;
            data.cell.styles.textColor = [136, 19, 55];
            data.cell.styles.fontStyle = 'bold';
          }
        }
      },
      didDrawCell: (data) => {
        if (data.section !== 'body') return;
        const stu = group.students[data.row.index];
        if (!stu) return;

        // Draw Student Photo or Initials Avatar
        if (data.column.index === 1) {
          const pad = 1.0;
          const maxBox = Math.min(data.cell.width - pad * 2, data.cell.height - pad * 2);
          const x = data.cell.x + (data.cell.width - maxBox) / 2;
          const y = data.cell.y + (data.cell.height - maxBox) / 2;
          const photoData = photoMap.get(stu.id);
          if (photoData) {
            try {
              doc.addImage(photoData, 'JPEG', x, y, maxBox, maxBox);
              doc.setDrawColor(203, 213, 225);
              doc.setLineWidth(0.18);
              doc.rect(x, y, maxBox, maxBox, 'S');
            } catch {
              drawInitialsAvatar(doc, formatFullNameRegister(stu), stu.gender, data.cell.x + data.cell.width / 2, data.cell.y + data.cell.height / 2, maxBox / 2 - 0.5);
            }
          } else {
            drawInitialsAvatar(doc, formatFullNameRegister(stu), stu.gender, data.cell.x + data.cell.width / 2, data.cell.y + data.cell.height / 2, maxBox / 2 - 0.5);
          }
        }

        // Draw rounded Status badge pill
        if (data.column.index === 12) {
          const badge = getStatusBadgeStyle(stu.status);
          doc.setFont('helvetica', 'bold');
          doc.setFontSize(6.4);
          const pillW = Math.min(data.cell.width - 2.2, Math.max(11.4, doc.getTextWidth(badge.label) + 4.2));
          const pillH = 4.6;
          const px = data.cell.x + (data.cell.width - pillW) / 2;
          const py = data.cell.y + (data.cell.height - pillH) / 2;
          doc.setFillColor(badge.bg[0], badge.bg[1], badge.bg[2]);
          doc.roundedRect(px, py, pillW, pillH, 1.8, 1.8, 'F');
          doc.setTextColor(badge.fg[0], badge.fg[1], badge.fg[2]);
          doc.text(badge.label, px + pillW / 2, py + 3.15, { align: 'center' });
        }
      },
      didDrawPage: () => {
        drawRegisterHeader({
          doc,
          school,
          classLabel: classBadgeLabel,
          academicYearLabel,
          waveBannerPng,
          logoPng,
        });
      },
    });

    const endPageNum = doc.getNumberOfPages();
    for (let p = startPageNum; p <= endPageNum; p += 1) {
      pageSummaries[p - 1] = summaryText;
    }
  });

  // Optional Overview summary page when exporting multiple classes
  if (selectedClassId === 'all' && includeOverviewPage && groups.length > 1) {
    doc.addPage('a4', 'landscape');
    const overviewStartPage = doc.getNumberOfPages();

    const totalAll = filteredStudents.length;
    const totalBoys = filteredStudents.filter((s) => s.gender === 'Male').length;
    const totalGirls = filteredStudents.filter((s) => s.gender === 'Female').length;
    const totalActive = filteredStudents.filter((s) => s.status === 'active').length;
    const totalMedical = filteredStudents.filter((s) => hasMedicalAlert(s.medicalNotes)).length;

    const overviewRows = groups.map((g, idx) => {
      const boys = g.students.filter((s) => s.gender === 'Male').length;
      const girls = g.students.filter((s) => s.gender === 'Female').length;
      const active = g.students.filter((s) => s.status === 'active').length;
      const dayCount = g.students.filter((s) => s.boardingStatus !== 'Boarding').length;
      const boardingCount = g.students.filter((s) => s.boardingStatus === 'Boarding').length;
      const medAlerts = g.students.filter((s) => hasMedicalAlert(s.medicalNotes)).length;
      return [
        String(idx + 1),
        g.className,
        String(boys),
        String(girls),
        String(g.students.length),
        String(active),
        String(dayCount),
        String(boardingCount),
        String(medAlerts),
      ];
    });

    overviewRows.push([
      '',
      'GRAND TOTAL',
      String(totalBoys),
      String(totalGirls),
      String(totalAll),
      String(totalActive),
      String(filteredStudents.filter((s) => s.boardingStatus !== 'Boarding').length),
      String(filteredStudents.filter((s) => s.boardingStatus === 'Boarding').length),
      String(totalMedical),
    ]);

    autoTable(doc, {
      startY: TABLE_START_Y + 4,
      margin: { top: TABLE_START_Y + 4, bottom: FOOTER_H, left: MARGIN_X + 18, right: MARGIN_X + 18 },
      tableWidth: CONTENT_W - 36,
      theme: 'grid',
      head: [['No.', 'Class', 'Boys', 'Girls', 'Total Students', 'Active', 'Day', 'Boarding', 'Medical Alerts']],
      body: overviewRows,
      headStyles: {
        fillColor: NAVY,
        textColor: [255, 255, 255],
        fontStyle: 'bold',
        fontSize: 8.5,
        halign: 'center',
        minCellHeight: 9.5,
        lineColor: [255, 255, 255],
        lineWidth: 0.2,
      },
      styles: {
        fontSize: 8.5,
        halign: 'center',
        valign: 'middle',
        textColor: DARK_TEXT,
        lineColor: GRID_BORDER,
        lineWidth: 0.2,
        minCellHeight: 8.5,
      },
      columnStyles: {
        1: { halign: 'left', fontStyle: 'bold', cellWidth: 68 },
      },
      alternateRowStyles: { fillColor: ZEBRA_BG },
      didParseCell: (data) => {
        if (data.section === 'body' && data.row.index === overviewRows.length - 1) {
          data.cell.styles.fillColor = [224, 231, 255];
          data.cell.styles.textColor = NAVY;
          data.cell.styles.fontStyle = 'bold';
        }
        if (data.section === 'body' && data.column.index === 8 && Number(data.cell.raw) > 0 && data.row.index < overviewRows.length - 1) {
          data.cell.styles.fillColor = PINK_BG;
          data.cell.styles.textColor = [136, 19, 55];
          data.cell.styles.fontStyle = 'bold';
        }
      },
      didDrawPage: () => {
        drawRegisterHeader({
          doc,
          school,
          classLabel: 'OVERVIEW',
          academicYearLabel,
          waveBannerPng,
          logoPng,
          subtitleText: 'STUDENT REGISTER',
        });
      },
    });

    const overviewEndPage = doc.getNumberOfPages();
    const overviewSummary = `School Overview  ·  Classes: ${groups.length}   |   Total: ${totalAll}   |   Boys: ${totalBoys}   |   Girls: ${totalGirls}   |   Medical Alerts: ${totalMedical}`;
    for (let p = overviewStartPage; p <= overviewEndPage; p += 1) {
      pageSummaries[p - 1] = overviewSummary;
    }
  }

  // Stamp footers on every page with accurate Page X of Y
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p += 1) {
    doc.setPage(p);
    drawRegisterFooter({
      doc,
      school,
      leftSummary: pageSummaries[p - 1] || `${school.name} · Student Register`,
      pageNumber: p,
      totalPages,
      generatedDate,
    });
  }

  const safeSchoolCode = (school.schoolCode || school.name || 'School').replace(/[^a-zA-Z0-9_-]+/g, '_');
  const scopeSlug =
    selectedClassId === 'all'
      ? 'All_Classes'
      : (classMap.get(selectedClassId)?.name || 'Class').replace(/[^a-zA-Z0-9_-]+/g, '_');
  doc.save(`${safeSchoolCode}_${scopeSlug}_Student_Register.pdf`);
}
