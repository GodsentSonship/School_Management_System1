import jsPDF from 'jspdf';
import autoTable, { type UserOptions } from 'jspdf-autotable';
import type {
  ClassRoom,
  Employee,
  Exam,
  FeeStructure,
  Invoice,
  PaymentRecord,
  PayrollRun,
  School,
  Student,
  StudentMark,
  Subject,
} from '../types/edugap';
import {
  getContrastTextColor,
  getReportCardPalette,
  hexToRgb,
  type ReportCardAttendanceSummary,
} from './reportCardTheme';
import {
  buildCode39Bars,
  getFinancialConfig,
  getFinancialTemplateId,
  getIdCardConfig,
  getIdCardTemplateId,
  getReportCardConfig,
  getReportCardTemplateId,
} from './documentTemplates';
import {
  computeStudentFeeBillSummary,
  resolveInvoiceFeePool,
  resolvePaymentFeePool,
  type StudentFeeBillSummary,
} from './feeScheduleUtils';
import { formatDate, formatMoney } from './utils';
import { computePayslipPresentation } from '../components/PayslipSheet';

// ============================================================================
// ASSET & COLOR UTILITIES
// ============================================================================

function safeAddImage(doc: jsPDF, dataUrl: string | undefined, x: number, y: number, w: number, h: number): boolean {
  if (!dataUrl || !dataUrl.startsWith('data:image/')) return false;
  try {
    const format = dataUrl.startsWith('data:image/png')
      ? 'PNG'
      : dataUrl.startsWith('data:image/webp')
        ? 'WEBP'
        : 'JPEG';
    doc.addImage(dataUrl, format, x, y, w, h);
    return true;
  } catch {
    return false;
  }
}

async function rasterizeLogoToPng(
  src: string | undefined,
  options: { opacity?: number; size?: number } = {}
): Promise<string | undefined> {
  if (!src || typeof document === 'undefined') return undefined;
  const targetSize = options.size ?? 512;
  const opacity = options.opacity ?? 1;

  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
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
        ctx.globalAlpha = opacity;
        const ratio = Math.min(targetSize / (img.width || targetSize), targetSize / (img.height || targetSize));
        const drawW = (img.width || targetSize) * ratio;
        const drawH = (img.height || targetSize) * ratio;
        const dx = (targetSize - drawW) / 2;
        const dy = (targetSize - drawH) / 2;
        ctx.drawImage(img, dx, dy, drawW, drawH);
        resolve(canvas.toDataURL('image/png'));
      } catch {
        resolve(undefined);
      }
    };
    img.onerror = () => resolve(undefined);
    img.src = src;
  });
}

function getSchoolInitials(school: School): string {
  return (
    school.name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 3)
      .map((w) => w[0]?.toUpperCase() || '')
      .join('') || 'SCH'
  );
}

// ============================================================================
// TRUE VECTOR GHANA CEDI (₵, U+20B5) PDF RENDERER
// Standard PDF Type1 Helvetica cannot encode Unicode ₵ (U+20B5).
// We render Helvetica 'C' for exact advance metrics and overlay a crisp vector
// vertical slash matching font weight, size, and ink color.
// ============================================================================

function parsePdfColorToRgb(color: unknown, fallback: [number, number, number] = [15, 23, 42]): [number, number, number] {
  if (Array.isArray(color) && color.length >= 3) {
    return [Number(color[0]) || 0, Number(color[1]) || 0, Number(color[2]) || 0];
  }
  if (typeof color === 'number') {
    const g = Math.max(0, Math.min(255, color));
    return [g, g, g];
  }
  if (typeof color === 'string') {
    if (color.startsWith('#')) return hexToRgb(color);
    const parts = color.match(/\d+(\.\d+)?/g);
    if (parts && parts.length >= 3) {
      const nums = parts.slice(0, 3).map((v) => {
        const n = Number(v);
        return n <= 1 && color.includes('.') ? Math.round(n * 255) : Math.round(n);
      });
      return [nums[0], nums[1], nums[2]];
    }
  }
  return fallback;
}

function drawCediSlashAt(
  doc: jsPDF,
  cStartX: number,
  baselineY: number,
  fontSizeInUnits: number,
  isBold: boolean,
  rgb: [number, number, number]
) {
  const cWidth = doc.getTextWidth('C');
  const slashX = cStartX + cWidth * 0.54;
  const topY = baselineY - fontSizeInUnits * 0.84;
  const bottomY = baselineY + fontSizeInUnits * 0.14;
  const strokeW = Math.max(0.22, fontSizeInUnits * (isBold ? 0.105 : 0.085));

  doc.setDrawColor(rgb[0], rgb[1], rgb[2]);
  doc.setLineWidth(strokeW);
  doc.line(slashX, topY, slashX, bottomY);
}

export function drawPdfCediText(
  doc: jsPDF,
  rawText: string,
  x: number,
  y: number,
  options?: {
    align?: 'left' | 'center' | 'right';
    maxWidth?: number;
    color?: [number, number, number];
  }
) {
  const text = String(rawText ?? '');
  if (!text.includes('₵')) {
    if (options?.align || options?.maxWidth) {
      doc.text(text, x, y, { align: options.align, maxWidth: options.maxWidth });
    } else {
      doc.text(text, x, y);
    }
    return;
  }

  const normalized = text.replace(/₵/g, 'C');
  const totalWidth = doc.getTextWidth(normalized);
  const align = options?.align || 'left';
  const startX =
    align === 'right' ? x - totalWidth : align === 'center' ? x - totalWidth / 2 : x;

  if (options?.color) {
    doc.setTextColor(options.color[0], options.color[1], options.color[2]);
  }
  doc.text(normalized, startX, y, options?.maxWidth ? { maxWidth: options.maxWidth } : undefined);

  const fontInfo = doc.getFont();
  const isBold = (fontInfo?.fontStyle || '').toLowerCase().includes('bold');
  const fontSizeInUnits = doc.getFontSize() / doc.internal.scaleFactor;
  const activeColor = options?.color || parsePdfColorToRgb(doc.getTextColor());

  for (let i = 0; i < text.length; i++) {
    if (text[i] === '₵') {
      const prefix = normalized.slice(0, i);
      const cStartX = startX + doc.getTextWidth(prefix);
      drawCediSlashAt(doc, cStartX, y, fontSizeInUnits, isBold, activeColor);
    }
  }
}

function runCediAutoTable(doc: jsPDF, options: UserOptions) {
  const cediMap = new Map<string, number[]>();

  const sanitizeRow = (row: unknown, section: 'head' | 'body' | 'foot', rIdx: number): unknown => {
    if (!Array.isArray(row)) return row;
    return row.map((cell, cIdx) => {
      const rawContent =
        cell !== null && typeof cell === 'object' && 'content' in (cell as Record<string, unknown>)
          ? String((cell as Record<string, unknown>).content ?? '')
          : String(cell ?? '');
      if (!rawContent.includes('₵')) return cell;

      const indices: number[] = [];
      for (let i = 0; i < rawContent.length; i++) {
        if (rawContent[i] === '₵') indices.push(i);
      }
      cediMap.set(`${section}:${rIdx}:${cIdx}`, indices);
      const replaced = rawContent.replace(/₵/g, 'C');
      if (cell !== null && typeof cell === 'object' && 'content' in (cell as Record<string, unknown>)) {
        return { ...(cell as Record<string, unknown>), content: replaced };
      }
      return replaced;
    });
  };

  const sanitizedOptions: UserOptions = {
    ...options,
    head: options.head?.map((r, idx) => sanitizeRow(r, 'head', idx) as never),
    body: options.body?.map((r, idx) => sanitizeRow(r, 'body', idx) as never),
    foot: options.foot?.map((r, idx) => sanitizeRow(r, 'foot', idx) as never),
    didDrawCell: (data) => {
      options.didDrawCell?.(data);
      const key = `${data.section}:${data.row.index}:${data.column.index}`;
      const cediIndices = cediMap.get(key);
      if (!cediIndices || cediIndices.length === 0) return;

      const k = doc.internal.scaleFactor;
      const fontSizeInUnits = doc.getFontSize() / k;
      const lhf = typeof doc.getLineHeightFactor === 'function' ? doc.getLineHeightFactor() : 1.15;
      const lineHeight = fontSizeInUnits * lhf;
      const lines = Array.isArray(data.cell.text) ? data.cell.text : [String(data.cell.text ?? '')];
      const lineCount = lines.length || 1;

      const textPos = data.cell.getTextPos();
      let baseY = textPos.y + fontSizeInUnits * (2 - 1.15);
      if (data.cell.styles.valign === 'middle') {
        baseY -= (lineCount / 2) * lineHeight;
      } else if (data.cell.styles.valign === 'bottom') {
        baseY -= lineCount * lineHeight;
      }

      const rgb = parsePdfColorToRgb(data.cell.styles.textColor);
      const isBold = String(data.cell.styles.fontStyle || '').toLowerCase().includes('bold');

      // Reconstruct line offsets inside original unwrapped string
      let charCursor = 0;
      const lineRanges = lines.map((lineText, idx) => {
        const start = charCursor;
        const end = start + lineText.length;
        charCursor = end + 1; // account for space or newline separator
        return { lineText, start, end, y: baseY + idx * lineHeight };
      });

      cediIndices.forEach((cediOffset) => {
        // Find matching wrapped line (handle collapsed spaces gracefully)
        let targetLine = lineRanges.find((lr) => cediOffset >= lr.start && cediOffset < lr.end);
        if (!targetLine) {
          targetLine = lineRanges.find((lr) => lr.lineText.includes('C'));
        }
        if (!targetLine) return;

        const posInLine = Math.max(
          0,
          Math.min(targetLine.lineText.length - 1, cediOffset - targetLine.start)
        );
        const charIdx =
          targetLine.lineText[posInLine] === 'C'
            ? posInLine
            : targetLine.lineText.indexOf('C');
        if (charIdx < 0) return;

        const lineW = doc.getTextWidth(targetLine.lineText);
        const lineStartX =
          data.cell.styles.halign === 'right'
            ? textPos.x - lineW
            : data.cell.styles.halign === 'center'
              ? textPos.x - lineW * 0.5
              : textPos.x;

        const prefix = targetLine.lineText.slice(0, charIdx);
        const cStartX = lineStartX + doc.getTextWidth(prefix);
        drawCediSlashAt(doc, cStartX, targetLine.y, fontSizeInUnits, isBold, rgb);
      });
    },
  };

  autoTable(doc, sanitizedOptions);
}

// ============================================================================
// WATERMARK HELPER
// ============================================================================

function drawDocumentWatermark(
  doc: jsPDF,
  school: School,
  watermarkPng: string | undefined,
  pageW: number,
  centerY: number,
  size: number,
  primaryRgb: [number, number, number],
  opacity = 0.08
) {
  if (watermarkPng) {
    safeAddImage(doc, watermarkPng, (pageW - size) / 2, centerY - size / 2, size, size);
    return;
  }
  const docWithGState = doc as unknown as {
    GState?: new (opts: { opacity: number }) => unknown;
    setGState?: (s: unknown) => void;
  };
  const hasGState = Boolean(docWithGState.GState && docWithGState.setGState);
  if (hasGState && docWithGState.GState && docWithGState.setGState) {
    docWithGState.setGState(new docWithGState.GState({ opacity }));
  }
  const r = size * 0.42;
  doc.setDrawColor(...primaryRgb);
  doc.setLineWidth(1.2);
  doc.circle(pageW / 2, centerY, r, 'S');
  doc.setLineWidth(0.4);
  doc.circle(pageW / 2, centerY, r * 0.89, 'S');
  doc.setTextColor(...primaryRgb);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(Math.max(12, Math.round(size * 0.28)));
  doc.text(getSchoolInitials(school), pageW / 2, centerY + size * 0.08, { align: 'center' });
  if (hasGState && docWithGState.GState && docWithGState.setGState) {
    docWithGState.setGState(new docWithGState.GState({ opacity: 1 }));
  }
}

// ============================================================================
// MULTI-TEMPLATE FINANCIAL HEADER & FOOTER ENGINE
// ============================================================================

async function renderFinancialMasthead(
  doc: jsPDF,
  school: School,
  documentTitle: string,
  subtitleCode?: string
): Promise<{
  startY: number;
  primaryRgb: [number, number, number];
  accentRgb: [number, number, number];
  textRgb: [number, number, number];
  primaryFgRgb: [number, number, number];
  watermarkPng?: string;
  tableTheme: 'striped' | 'grid' | 'plain';
  watermarkOpacity: number;
  showLogoWatermark: boolean;
}> {
  const tplId = getFinancialTemplateId(school);
  const cfg = getFinancialConfig(school);
  const primaryRgb =
    tplId === 'minimal_monochrome' ? ([30, 41, 59] as [number, number, number]) : hexToRgb(cfg.primaryColor);
  const accentRgb =
    tplId === 'minimal_monochrome' ? ([100, 116, 139] as [number, number, number]) : hexToRgb(cfg.accentColor);
  const surfaceRgb =
    tplId === 'minimal_monochrome' ? ([255, 255, 255] as [number, number, number]) : hexToRgb(cfg.surfaceColor);
  const textRgb =
    tplId === 'minimal_monochrome' ? ([15, 23, 42] as [number, number, number]) : hexToRgb(cfg.textColor || '#0F172A');
  const primaryFgRgb = hexToRgb(getContrastTextColor(cfg.primaryColor));
  const wmOpacity = cfg.watermarkOpacity ?? 0.07;
  const tableTheme: 'striped' | 'grid' | 'plain' =
    tplId === 'minimal_monochrome'
      ? 'grid'
      : cfg.tableStyle === 'grid'
        ? 'grid'
        : cfg.tableStyle === 'bordered'
          ? 'plain'
          : 'striped';

  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();

  doc.setFillColor(...surfaceRgb);
  doc.rect(0, 0, pageW, pageH, 'F');

  const [headerLogoPng, watermarkPng] = await Promise.all([
    rasterizeLogoToPng(school.logoUrl, { opacity: 1, size: 256 }),
    cfg.showLogoWatermark ? rasterizeLogoToPng(school.logoUrl, { opacity: wmOpacity, size: 512 }) : Promise.resolve(undefined),
  ]);

  if (cfg.headerLayout === 'centered') {
    const centerX = pageW / 2;
    if (tplId === 'bordered_voucher') {
      doc.setDrawColor(...primaryRgb);
      doc.setLineWidth(1.2);
      doc.rect(7, 7, pageW - 14, pageH - 14, 'S');
      doc.setDrawColor(...accentRgb);
      doc.setLineWidth(0.35);
      doc.rect(9, 9, pageW - 18, pageH - 18, 'S');
    } else if (tplId === 'emerald_official') {
      doc.setFillColor(...primaryRgb);
      doc.rect(0, 0, pageW, 34, 'F');
      doc.setFillColor(...accentRgb);
      doc.rect(0, 34, pageW, 1.6, 'F');
    } else if (tplId === 'corporate_blue') {
      doc.setFillColor(...primaryRgb);
      doc.rect(0, 0, 5, pageH, 'F');
    }

    const onDarkHeader = tplId === 'emerald_official';
    let textTop = headerLogoPng ? 24 : 14;
    if (headerLogoPng) {
      if (onDarkHeader) {
        doc.setFillColor(255, 255, 255);
        doc.roundedRect(centerX - 8, 4, 16, 16, 2, 2, 'F');
        safeAddImage(doc, headerLogoPng, centerX - 7, 5, 14, 14);
        textTop = 25;
      } else {
        safeAddImage(doc, headerLogoPng, centerX - 7, 10, 14, 14);
        textTop = 28.5;
      }
    }

    if (onDarkHeader) {
      doc.setTextColor(...primaryFgRgb);
    } else if (tplId === 'minimal_monochrome') {
      doc.setTextColor(15, 23, 42);
    } else {
      doc.setTextColor(...primaryRgb);
    }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(13);
    doc.text(school.name.toUpperCase(), centerX, textTop, { align: 'center' });

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    if (!onDarkHeader) doc.setTextColor(71, 85, 105);
    doc.text(
      `${school.address || school.town}, ${school.country} | Tel: ${school.phone} | Code: ${school.schoolCode}`,
      centerX,
      textTop + 4.8,
      { align: 'center' }
    );

    const badgeY = onDarkHeader ? 39 : textTop + 8.5;
    doc.setFillColor(...accentRgb);
    doc.roundedRect(centerX - 42, badgeY, 84, 7, 1.2, 1.2, 'F');
    const accentFg = hexToRgb(getContrastTextColor(cfg.accentColor));
    doc.setTextColor(...accentFg);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.text(subtitleCode ? `${documentTitle} · ${subtitleCode}` : documentTitle, centerX, badgeY + 4.8, {
      align: 'center',
    });

    if (!onDarkHeader) {
      doc.setDrawColor(...accentRgb);
      doc.setLineWidth(0.5);
      doc.line(14, badgeY + 10, pageW - 14, badgeY + 10);
    }
    doc.setTextColor(...textRgb);
    return {
      startY: badgeY + 14,
      primaryRgb,
      accentRgb,
      textRgb,
      primaryFgRgb,
      watermarkPng,
      tableTheme,
      watermarkOpacity: wmOpacity,
      showLogoWatermark: cfg.showLogoWatermark,
    };
  }

  if (tplId === 'bordered_voucher') {
    doc.setDrawColor(...primaryRgb);
    doc.setLineWidth(1.2);
    doc.rect(7, 7, pageW - 14, pageH - 14, 'S');
    doc.setDrawColor(...accentRgb);
    doc.setLineWidth(0.35);
    doc.rect(9, 9, pageW - 18, pageH - 18, 'S');

    let textX = 15;
    if (headerLogoPng) {
      safeAddImage(doc, headerLogoPng, 14, 13, 16, 16);
      textX = 33;
    }
    doc.setTextColor(...primaryRgb);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(13);
    doc.text(school.name.toUpperCase(), textX, 19);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(71, 85, 105);
    doc.text(`${school.address || school.town}, ${school.country} | Tel: ${school.phone}`, textX, 24);
    doc.text(`${school.email || ''} · Code: ${school.schoolCode}`, textX, 28.5);

    doc.setFillColor(...primaryRgb);
    doc.roundedRect(pageW - 72, 13, 58, 15, 1.5, 1.5, 'F');
    doc.setTextColor(...primaryFgRgb);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.text(documentTitle, pageW - 43, 19.8, { align: 'center', maxWidth: 54 });
    if (subtitleCode) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.5);
      doc.text(subtitleCode, pageW - 43, 25, { align: 'center' });
    }
    doc.setDrawColor(...accentRgb);
    doc.setLineWidth(0.7);
    doc.line(14, 33, pageW - 14, 33);
    doc.setTextColor(...textRgb);
    return { startY: 38, primaryRgb, accentRgb, textRgb, primaryFgRgb, watermarkPng, tableTheme, watermarkOpacity: wmOpacity, showLogoWatermark: cfg.showLogoWatermark };
  }

  if (tplId === 'corporate_blue') {
    doc.setFillColor(...primaryRgb);
    doc.rect(0, 0, 5, pageH, 'F');
    let textX = 14;
    if (headerLogoPng) {
      safeAddImage(doc, headerLogoPng, 14, 10, 17, 17);
      textX = 34;
    }
    doc.setTextColor(...primaryRgb);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(14);
    doc.text(school.name.toUpperCase(), textX, 16);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(71, 85, 105);
    doc.text(`${school.address || school.town}, ${school.country} | ${school.phone}`, textX, 21.5);
    doc.text(school.email || school.schoolCode, textX, 26);

    doc.setTextColor(...accentRgb);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.text(documentTitle, pageW - 14, 16, { align: 'right' });
    if (subtitleCode) {
      doc.setFontSize(8.5);
      doc.setTextColor(71, 85, 105);
      doc.text(subtitleCode, pageW - 14, 21.5, { align: 'right' });
    }
    doc.setDrawColor(...accentRgb);
    doc.setLineWidth(0.6);
    doc.line(14, 31, pageW - 14, 31);
    doc.setTextColor(...textRgb);
    return { startY: 36, primaryRgb, accentRgb, textRgb, primaryFgRgb, watermarkPng, tableTheme, watermarkOpacity: wmOpacity, showLogoWatermark: cfg.showLogoWatermark };
  }

  if (tplId === 'minimal_monochrome') {
    let textX = 14;
    if (headerLogoPng) {
      safeAddImage(doc, headerLogoPng, 14, 10, 15, 15);
      textX = 32;
    }
    doc.setTextColor(15, 23, 42);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(13.5);
    doc.text(school.name.toUpperCase(), textX, 16);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(71, 85, 105);
    doc.text(`${school.address || school.town}, ${school.country} | Tel: ${school.phone} | Code: ${school.schoolCode}`, textX, 21);
    doc.text(school.email || '', textX, 25);

    doc.setTextColor(15, 23, 42);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.text(documentTitle, pageW - 14, 16, { align: 'right' });
    doc.setDrawColor(15, 23, 42);
    doc.setLineWidth(0.8);
    doc.line(14, 29, pageW - 14, 29);
    doc.setLineWidth(0.25);
    doc.line(14, 30.2, pageW - 14, 30.2);
    return { startY: 36, primaryRgb, accentRgb, textRgb, primaryFgRgb: [255, 255, 255], watermarkPng, tableTheme, watermarkOpacity: wmOpacity, showLogoWatermark: cfg.showLogoWatermark };
  }

  // Default: 'emerald_official'
  doc.setFillColor(...primaryRgb);
  doc.rect(0, 0, pageW, 28, 'F');
  doc.setFillColor(...accentRgb);
  doc.rect(0, 28, pageW, 1.6, 'F');

  let textX = 14;
  if (headerLogoPng) {
    doc.setFillColor(255, 255, 255);
    doc.roundedRect(14, 4, 20, 20, 2, 2, 'F');
    if (safeAddImage(doc, headerLogoPng, 15, 5, 18, 18)) {
      textX = 38;
    }
  }

  doc.setTextColor(...primaryFgRgb);
  doc.setFontSize(13.5);
  doc.setFont('helvetica', 'bold');
  doc.text(school.name.toUpperCase(), textX, 12);
  doc.setFontSize(8.2);
  doc.setFont('helvetica', 'normal');
  doc.text(
    `${school.address || school.town}, ${school.country} | Tel: ${school.phone} | Code: ${school.schoolCode}`,
    textX,
    18
  );
  doc.text(school.email || '', textX, 23);

  doc.setFontSize(10.5);
  doc.setFont('helvetica', 'bold');
  doc.text(documentTitle, pageW - 14, 14.5, { align: 'right' });
  if (subtitleCode) {
    doc.setFontSize(8);
    doc.setFont('helvetica', 'normal');
    doc.text(subtitleCode, pageW - 14, 20.5, { align: 'right' });
  }
  doc.setTextColor(...textRgb);
  return { startY: 36, primaryRgb, accentRgb, textRgb, primaryFgRgb, watermarkPng, tableTheme, watermarkOpacity: wmOpacity, showLogoWatermark: cfg.showLogoWatermark };
}

function renderFinancialFooter(
  doc: jsPDF,
  school: School,
  afterTableY: number,
  primaryRgb: [number, number, number],
  accentRgb: [number, number, number],
  showPayInstructions: boolean
) {
  const cfg = getFinancialConfig(school);
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  let y = Math.min(afterTableY + 8, pageH - 58);

  if (showPayInstructions && cfg.showPaymentInstructions && cfg.paymentInstructionsText) {
    doc.setDrawColor(...accentRgb);
    doc.setFillColor(248, 250, 252);
    doc.roundedRect(14, y, pageW - 28, 16, 1.5, 1.5, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(...primaryRgb);
    doc.text('OFFICIAL PAYMENT CHANNELS & INSTRUCTIONS', 18, y + 5.2);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.6);
    doc.setTextColor(51, 65, 85);
    const lines = doc.splitTextToSize(cfg.paymentInstructionsText, pageW - 36).slice(0, 2);
    lines.forEach((ln: string, i: number) => {
      drawPdfCediText(doc, ln, 18, y + 10 + i * 3.8);
    });
    y += 22;
  }

  if (cfg.showSignatureBlocks && y < pageH - 26) {
    doc.setDrawColor(148, 163, 184);
    doc.setLineWidth(0.3);
    doc.line(14, y + 12, 74, y + 12);
    doc.line(pageW - 74, y + 12, pageW - 14, y + 12);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(71, 85, 105);
    doc.text(cfg.bursarTitle, 14, y + 16);
    doc.text(cfg.receiverStampLabel || 'Authorized Stamp & Receiver', pageW - 74, y + 16);
    if (cfg.showOfficialStamp) {
      doc.setDrawColor(...accentRgb);
      doc.setLineWidth(0.5);
      doc.circle(pageW / 2, y + 10, 7.5, 'S');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(5.5);
      doc.setTextColor(...primaryRgb);
      doc.text('VERIFIED', pageW / 2, y + 9.2, { align: 'center' });
      doc.text(school.schoolCode.slice(0, 8), pageW / 2, y + 12.2, { align: 'center' });
    }
    y += 22;
  }

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(100, 116, 139);
  drawPdfCediText(doc, cfg.footerNote, 14, Math.min(y + 4, pageH - 12));
}

// ============================================================================
// REPORT CARD PDF (4 SELECTABLE TEMPLATES + CUSTOM COLORS + LOGO WATERMARK)
// ============================================================================

export async function downloadReportCardPdf(params: {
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
  feeBill?: StudentFeeBillSummary;
  feeStructures?: FeeStructure[];
  invoices?: Invoice[];
  payments?: PaymentRecord[];
  classes?: ClassRoom[];
  currentTermId?: string;
  currentAcademicYearId?: string;
}): Promise<void> {
  const {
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
    feeBill,
    feeStructures,
    invoices,
    payments,
    classes,
    currentTermId,
    currentAcademicYearId,
  } = params;

  const tplId = getReportCardTemplateId(school);
  const rcConfig = getReportCardConfig(school);
  const palette = getReportCardPalette(school);
  const surfaceRgb = hexToRgb(palette.surface);
  const primaryRgb = hexToRgb(palette.primary);
  const secondaryRgb = hexToRgb(palette.secondary);
  const textRgb = hexToRgb(palette.text);
  const primaryFgRgb = hexToRgb(getContrastTextColor(palette.primary));
  const secondaryFgRgb = hexToRgb(getContrastTextColor(palette.secondary));

  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const pageW = 210;
  const pageH = 297;
  const marginX = 14;
  const contentW = pageW - marginX * 2;

  doc.setFillColor(...surfaceRgb);
  doc.rect(0, 0, pageW, pageH, 'F');

  const showRcWm = rcConfig.showLogoWatermark !== false;
  const [watermarkPng, headerLogoPng] = await Promise.all([
    showRcWm ? rasterizeLogoToPng(school.logoUrl, { opacity: rcConfig.watermarkOpacity, size: 512 }) : Promise.resolve(undefined),
    rasterizeLogoToPng(school.logoUrl, { opacity: 1, size: 256 }),
  ]);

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

  const appendPdfFeeScheduleSection = (currentBottomY: number) => {
    if (
      rcConfig.showFeeSchedule === false ||
      !resolvedFeeBill ||
      (resolvedFeeBill.items.length === 0 &&
        resolvedFeeBill.previousTermArrears <= 0 &&
        resolvedFeeBill.currentTermBilledTotal <= 0)
    ) {
      return;
    }

    const estRows = Math.max(1, resolvedFeeBill.items.length) + 4;
    const estHeight = 18 + estRows * 6.5;
    let startY = currentBottomY + 6;

    if (startY + estHeight > pageH - 14) {
      doc.addPage();
      doc.setFillColor(...surfaceRgb);
      doc.rect(0, 0, pageW, pageH, 'F');
      if (showRcWm) {
        drawDocumentWatermark(doc, school, watermarkPng, pageW, 152, 112, primaryRgb, rcConfig.watermarkOpacity);
      }
      doc.setTextColor(...primaryRgb);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(11.5);
      doc.text(`${school.name.toUpperCase()} — TERMLY FEE BILL & ARREARS`, marginX, 16);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.2);
      doc.setTextColor(...textRgb);
      doc.text(
        `Student: ${student.firstName} ${student.lastName} (${student.studentIdCode})   |   Class: ${className}   |   Session: ${academicYearName} · ${termName}`,
        marginX,
        22
      );
      doc.setDrawColor(...primaryRgb);
      doc.setLineWidth(0.4);
      doc.line(marginX, 24.5, pageW - marginX, 24.5);
      startY = 29;
    }

    const modeBadge =
      resolvedFeeBill.collectionMode === 'daily'
        ? `Daily Mode (Term divided by ${resolvedFeeBill.termSchoolDays} days)`
        : resolvedFeeBill.collectionMode === 'weekly'
          ? 'Weekly Collection Plan'
          : 'Termly Bill';

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.2);
    doc.setTextColor(...primaryRgb);
    doc.text('TERMLY SCHOOL FEE SCHEDULE & PREVIOUS TERM ARREARS', marginX, startY);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.6);
    doc.setTextColor(...textRgb);
    doc.text(modeBadge, pageW - marginX, startY, { align: 'right' });

    const isDaily = resolvedFeeBill.collectionMode === 'daily';
    const headRow = isDaily
      ? [['Fee Item', 'Billing', `Daily (÷ ${resolvedFeeBill.termSchoolDays}d)`, 'Termly Amount']]
      : [['Fee Item', 'Billing', 'Termly Amount']];

    const itemRows: (string | { content: string; colSpan?: number; styles?: Record<string, unknown> })[][] =
      resolvedFeeBill.items.length > 0
        ? resolvedFeeBill.items.map((item) =>
            isDaily
              ? [
                  `${item.name} (${item.category})`,
                  item.billingFrequency.replace('_', ' '),
                  formatMoney(item.dailyAmount, school.currency),
                  formatMoney(item.termlyAmount, school.currency),
                ]
              : [
                  `${item.name} (${item.category})`,
                  item.billingFrequency.replace('_', ' '),
                  formatMoney(item.termlyAmount, school.currency),
                ]
          )
        : [
            isDaily
              ? ['Termly Tuition & Academic Bill', 'term', formatMoney(resolvedFeeBill.dailyPayableRate, school.currency), formatMoney(resolvedFeeBill.currentTermBilledTotal, school.currency)]
              : ['Termly Tuition & Academic Bill', 'term', formatMoney(resolvedFeeBill.currentTermBilledTotal, school.currency)],
          ];

    const summaryRows: (string | { content: string; colSpan?: number; styles?: Record<string, unknown> })[][] = [
      isDaily
        ? [
            { content: 'Current Term Fee Subtotal', colSpan: 2, styles: { fontStyle: 'bold', fillColor: secondaryRgb, textColor: secondaryFgRgb } },
            { content: `${formatMoney(resolvedFeeBill.dailyPayableRate, school.currency)}/day`, styles: { fontStyle: 'bold', halign: 'right', fillColor: secondaryRgb, textColor: secondaryFgRgb } },
            { content: formatMoney(resolvedFeeBill.currentTermBilledTotal, school.currency), styles: { fontStyle: 'bold', halign: 'right', fillColor: secondaryRgb, textColor: secondaryFgRgb } },
          ]
        : [
            { content: 'Current Term Fee Subtotal', colSpan: 2, styles: { fontStyle: 'bold', fillColor: secondaryRgb, textColor: secondaryFgRgb } },
            { content: formatMoney(resolvedFeeBill.currentTermBilledTotal, school.currency), styles: { fontStyle: 'bold', halign: 'right', fillColor: secondaryRgb, textColor: secondaryFgRgb } },
          ],
      [
        { content: 'Arrears from Previous Term', colSpan: isDaily ? 3 : 2, styles: { fontStyle: 'bold', fillColor: secondaryRgb, textColor: secondaryFgRgb } },
        { content: formatMoney(resolvedFeeBill.previousTermArrears, school.currency), styles: { fontStyle: 'bold', halign: 'right', fillColor: secondaryRgb, textColor: secondaryFgRgb } },
      ],
      ...(resolvedFeeBill.paidAmount > 0
        ? [
            [
              { content: 'Less Payments Verified / Paid', colSpan: isDaily ? 3 : 2, styles: { fillColor: secondaryRgb, textColor: secondaryFgRgb } },
              { content: `-${formatMoney(resolvedFeeBill.paidAmount, school.currency)}`, styles: { halign: 'right', fillColor: secondaryRgb, textColor: [21, 128, 61] } },
            ],
          ]
        : []),
      [
        { content: 'NET FEE BALANCE PAYABLE', colSpan: isDaily ? 3 : 2, styles: { fontStyle: 'bold', fillColor: primaryRgb, textColor: primaryFgRgb } },
        { content: formatMoney(resolvedFeeBill.netBalanceDue, school.currency), styles: { fontStyle: 'bold', halign: 'right', fillColor: primaryRgb, textColor: primaryFgRgb } },
      ],
    ];

    runCediAutoTable(doc, {
      startY: startY + 2.5,
      margin: { left: marginX, right: marginX },
      theme: 'grid',
      head: headRow,
      body: [...itemRows, ...summaryRows],
      headStyles: { fillColor: primaryRgb, textColor: primaryFgRgb, fontSize: 8, fontStyle: 'bold' },
      styles: { fontSize: 8, cellPadding: 2, lineColor: primaryRgb, lineWidth: 0.2, textColor: textRgb },
      columnStyles: isDaily
        ? { 1: { halign: 'center' }, 2: { halign: 'right' }, 3: { halign: 'right', fontStyle: 'bold' } }
        : { 1: { halign: 'center' }, 2: { halign: 'right', fontStyle: 'bold' } },
    });
  };

  const presentDays = attendanceSummary.present ?? 0;
  const totalDays = attendanceSummary.total ?? 0;
  const excusedDays = attendanceSummary.excused ?? 0;
  const unexcusedDays = attendanceSummary.unexcused ?? Math.max(0, totalDays - presentDays - excusedDays);
  const totalAbsences = excusedDays + unexcusedDays;
  const avg = marks.length
    ? (marks.reduce((acc, m) => acc + Number(m.totalScore || 0), 0) / marks.length).toFixed(1)
    : '0.0';
  const resolvedTeacher = teacherName?.trim() || school.headteacherName || 'Class Teacher';
  const components = school.assessmentComponents?.length
    ? school.assessmentComponents
    : [
        { id: 'c1', name: 'Class', weight: 30 },
        { id: 'c2', name: 'Exam', weight: 70 },
      ];

  // TEMPLATE 2: CLASSIC RULED TRANSCRIPT
  if (tplId === 'classic_ruled') {
    doc.setDrawColor(...primaryRgb);
    doc.setLineWidth(1.0);
    doc.rect(8, 8, pageW - 16, pageH - 16, 'S');
    doc.setLineWidth(0.3);
    doc.rect(10, 10, pageW - 20, pageH - 20, 'S');

    if (headerLogoPng) safeAddImage(doc, headerLogoPng, 16, 14, 18, 18);
    doc.setTextColor(...primaryRgb);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(15);
    doc.text(school.name.toUpperCase(), pageW / 2, 20, { align: 'center' });
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.2);
    doc.setTextColor(...textRgb);
    doc.text(`${school.address || school.town}, ${school.country} · Tel: ${school.phone}`, pageW / 2, 25.5, { align: 'center' });
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(13);
    doc.setTextColor(...primaryRgb);
    doc.text(rcConfig.titleText.toUpperCase(), pageW / 2, 33, { align: 'center' });
    doc.setDrawColor(...primaryRgb);
    doc.setLineWidth(0.5);
    doc.line(marginX, 36, pageW - marginX, 36);

    runCediAutoTable(doc, {
      startY: 39,
      margin: { left: marginX, right: marginX },
      theme: 'grid',
      styles: { fontSize: 8.2, cellPadding: 2.2, lineColor: primaryRgb, lineWidth: 0.2, textColor: textRgb, fillColor: [255, 255, 255] },
      body: [
        ['Student Name', `${student.firstName} ${student.lastName}`, 'Student ID', student.studentIdCode],
        ['Class / Arm', `${className}${student.classArm ? ` (${student.classArm})` : ''}`, 'Academic Session', `${academicYearName} · ${termName}`],
        ['Class Teacher', resolvedTeacher, 'Boarding / Status', student.boardingStatus],
      ],
      columnStyles: {
        0: { fontStyle: 'bold', fillColor: secondaryRgb, textColor: secondaryFgRgb, cellWidth: 30 },
        1: { cellWidth: 62 },
        2: { fontStyle: 'bold', fillColor: secondaryRgb, textColor: secondaryFgRgb, cellWidth: 32 },
        3: { cellWidth: 58 },
      },
    });

    const metaFinalY = ((doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY || 62) + 4;
    const headers = [
      'Subject',
      ...components.map((c) => `${c.name} (${c.weight}%)`),
      'Total %',
      'Grade',
      ...(rcConfig.showSubjectRemarks ? ['Remark & Comment'] : ['Remark']),
    ];
    const rows = marks.map((m) => {
      const subjName = subjects.find((s) => s.id === m.subjectId)?.name || m.subjectId;
      return [
        subjName,
        ...components.map((c) => String(m.componentScores[c.id] ?? 0)),
        `${m.totalScore.toFixed(1)}%`,
        m.grade,
        rcConfig.showSubjectRemarks && m.teacherComment ? `${m.remark} — ${m.teacherComment}` : m.remark,
      ];
    });

    runCediAutoTable(doc, {
      startY: metaFinalY,
      margin: { left: marginX, right: marginX },
      theme: 'grid',
      head: [headers],
      body: rows.length ? rows : [['No scores recorded for this examination', ...Array(headers.length - 1).fill('—')]],
      headStyles: { fillColor: primaryRgb, textColor: primaryFgRgb, fontSize: 8.2, fontStyle: 'bold' },
      styles: { fontSize: 8.2, cellPadding: 2.3, lineColor: primaryRgb, lineWidth: 0.2, textColor: textRgb },
      alternateRowStyles: { fillColor: secondaryRgb, textColor: secondaryFgRgb },
    });

    let cursorY = ((doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY || 160) + 5;

    if (rcConfig.showAttendanceBreakdown) {
      runCediAutoTable(doc, {
        startY: cursorY,
        margin: { left: marginX, right: marginX },
        theme: 'grid',
        styles: { fontSize: 8, cellPadding: 2, lineColor: primaryRgb, lineWidth: 0.2, textColor: textRgb },
        headStyles: { fillColor: primaryRgb, textColor: primaryFgRgb, fontSize: 8 },
        head: [['Days Present', 'Excused Absences', 'Unexcused Absences', 'Overall Average', 'Class Position']],
        body: [[
          `${presentDays} / ${totalDays}`,
          String(excusedDays),
          String(unexcusedDays),
          `${avg}%`,
          rcConfig.showClassPosition && positionText && exam.showPosition ? positionText : '—',
        ]],
      });
      cursorY = ((doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY || cursorY + 20) + 5;
    }

    if (rcConfig.showGradingScale && (school.gradingScale || []).length > 0) {
      doc.setFontSize(7.5);
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(...primaryRgb);
      doc.text('GRADING SCALE:', marginX, cursorY);
      doc.setFont('helvetica', 'normal');
      doc.setTextColor(...textRgb);
      const scaleText = (school.gradingScale || []).map((b) => `${b.grade} (${b.minScore}-${b.maxScore}: ${b.remark})`).join('  |  ');
      doc.text(doc.splitTextToSize(scaleText, contentW), marginX, cursorY + 4);
      cursorY += 13;
    }

    doc.setFillColor(...secondaryRgb);
    doc.roundedRect(marginX, cursorY, contentW, 28, 1.5, 1.5, 'F');
    doc.setTextColor(...secondaryFgRgb);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.2);
    doc.text('Remarks & Authorization', marginX + 4, cursorY + 5.5);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.8);
    doc.text(`Class Teacher: ${classTeacherComment || 'Consistent effort demonstrated this term.'}`, marginX + 4, cursorY + 11.5);
    doc.text(`Headteacher: ${headteacherComment || `Approved by ${school.headteacherName}`}`, marginX + 4, cursorY + 17);
    if (rcConfig.showNextTermDate && school.reopeningDate) {
      doc.setFont('helvetica', 'bold');
      doc.text(`Next Term Reopens: ${school.reopeningDate}`, marginX + 4, cursorY + 23);
    }

    if (showRcWm) {
      drawDocumentWatermark(doc, school, watermarkPng, pageW, 152, 112, primaryRgb, rcConfig.watermarkOpacity);
    }
    appendPdfFeeScheduleSection(cursorY + 29);
    doc.save(`ReportCard_${student.studentIdCode}_${termName.replace(/\s+/g, '_')}.pdf`);
    return;
  }

  // TEMPLATE 3: MODERN EXECUTIVE PERFORMANCE CARD
  if (tplId === 'modern_executive') {
    doc.setFillColor(...primaryRgb);
    doc.rect(0, 0, pageW, 38, 'F');
    if (headerLogoPng) {
      doc.setFillColor(255, 255, 255);
      doc.roundedRect(14, 7, 22, 22, 3, 3, 'F');
      safeAddImage(doc, headerLogoPng, 15.5, 8.5, 19, 19);
    }
    doc.setTextColor(...primaryFgRgb);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(14);
    doc.text(school.name.toUpperCase(), headerLogoPng ? 41 : 14, 15);
    doc.setFontSize(8.5);
    doc.setFont('helvetica', 'normal');
    doc.text(`${academicYearName} · ${termName} · ${exam.title}`, headerLogoPng ? 41 : 14, 21);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(18);
    doc.text(rcConfig.titleText.toUpperCase(), pageW - 14, 20, { align: 'right' });

    // Student & KPI Strip
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(...primaryRgb);
    doc.setLineWidth(0.3);
    doc.roundedRect(marginX, 43, contentW, 24, 2, 2, 'FD');
    doc.setTextColor(...textRgb);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.text(`${student.firstName} ${student.lastName}`, marginX + 4, 50.5);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.2);
    doc.text(`ID: ${student.studentIdCode}   |   Class: ${className} (${student.classArm})   |   ${student.boardingStatus}`, marginX + 4, 56.5);
    doc.text(`Class Teacher: ${resolvedTeacher}`, marginX + 4, 62);

    // Average Pill on right side of banner
    doc.setFillColor(...secondaryRgb);
    doc.roundedRect(pageW - marginX - 46, 46, 42, 18, 2, 2, 'F');
    doc.setTextColor(...secondaryFgRgb);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(15);
    doc.text(`${avg}%`, pageW - marginX - 25, 55.5, { align: 'center' });
    doc.setFontSize(7.2);
    doc.text(
      rcConfig.showClassPosition && positionText && exam.showPosition ? `POS: ${positionText}` : `${marks.length} SUBJECTS`,
      pageW - marginX - 25,
      61.2,
      { align: 'center' }
    );

    const execHeaders = ['Subject', ...components.map((c) => `${c.name} (${c.weight}%)`), 'Score', 'Grade', 'Remark'];
    const execRows = marks.map((m) => [
      subjects.find((s) => s.id === m.subjectId)?.name || m.subjectId,
      ...components.map((c) => String(m.componentScores[c.id] ?? 0)),
      `${m.totalScore.toFixed(1)}%`,
      m.grade,
      rcConfig.showSubjectRemarks && m.teacherComment ? `${m.remark} (${m.teacherComment})` : m.remark,
    ]);

    runCediAutoTable(doc, {
      startY: 72,
      margin: { left: marginX, right: marginX },
      theme: 'striped',
      head: [execHeaders],
      body: execRows.length ? execRows : [['No scores recorded', ...Array(execHeaders.length - 1).fill('—')]],
      headStyles: { fillColor: primaryRgb, textColor: primaryFgRgb, fontSize: 8.4 },
      styles: { fontSize: 8.3, cellPadding: 2.5, textColor: textRgb },
      alternateRowStyles: { fillColor: secondaryRgb, textColor: secondaryFgRgb },
    });

    const afterY = ((doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY || 165) + 6;
    doc.setFillColor(...secondaryRgb);
    doc.roundedRect(marginX, afterY, contentW, 32, 2, 2, 'F');
    doc.setTextColor(...secondaryFgRgb);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.text(
      `Attendance: ${presentDays}/${totalDays} Present · Excused: ${excusedDays} · Unexcused: ${unexcusedDays}`,
      marginX + 4,
      afterY + 6.5
    );
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.text(`Class Teacher Remark: ${classTeacherComment || 'Consistent effort demonstrated this term.'}`, marginX + 4, afterY + 13);
    doc.text(`Headteacher Remark: ${headteacherComment || `Approved by ${school.headteacherName}`}`, marginX + 4, afterY + 19);
    if (rcConfig.showNextTermDate && school.reopeningDate) {
      doc.setFont('helvetica', 'bold');
      doc.text(`Next Term Reopens: ${school.reopeningDate}`, marginX + 4, afterY + 26);
    }

    if (showRcWm) {
      drawDocumentWatermark(doc, school, watermarkPng, pageW, 152, 115, primaryRgb, rcConfig.watermarkOpacity);
    }
    appendPdfFeeScheduleSection(afterY + 33);
    doc.save(`ReportCard_${student.studentIdCode}_${termName.replace(/\s+/g, '_')}.pdf`);
    return;
  }

  // TEMPLATE 4: COMPACT SHS / JHS LEDGER
  if (tplId === 'compact_transcript') {
    doc.setTextColor(...primaryRgb);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(13);
    doc.text(`${school.name.toUpperCase()} — OFFICIAL TRANSCRIPT & ${rcConfig.titleText.toUpperCase()}`, marginX, 16);
    if (headerLogoPng) safeAddImage(doc, headerLogoPng, pageW - 30, 10, 16, 16);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(...textRgb);
    doc.text(
      `Student: ${student.firstName} ${student.lastName} (${student.studentIdCode})   |   Class: ${className} ${student.classArm || ''}   |   Session: ${academicYearName} (${termName})`,
      marginX,
      22.5
    );
    doc.text(`Class Teacher: ${resolvedTeacher}   |   Exam: ${exam.title}   |   Average: ${avg}%`, marginX, 27.5);
    doc.setDrawColor(...primaryRgb);
    doc.setLineWidth(0.6);
    doc.line(marginX, 30.5, pageW - marginX, 30.5);

    const cmpHeaders = ['Subject', ...components.map((c) => `${c.name.slice(0, 8)} (${c.weight}%)`), 'Total', 'Grade', 'Standing'];
    const cmpRows = marks.map((m) => [
      subjects.find((s) => s.id === m.subjectId)?.name || m.subjectId,
      ...components.map((c) => String(m.componentScores[c.id] ?? 0)),
      m.totalScore.toFixed(1),
      m.grade,
      m.remark,
    ]);

    runCediAutoTable(doc, {
      startY: 34,
      margin: { left: marginX, right: marginX },
      theme: 'grid',
      head: [cmpHeaders],
      body: cmpRows.length ? cmpRows : [['No marks recorded', ...Array(cmpHeaders.length - 1).fill('—')]],
      headStyles: { fillColor: primaryRgb, textColor: primaryFgRgb, fontSize: 7.5, cellPadding: 1.6 },
      styles: { fontSize: 7.5, cellPadding: 1.5, textColor: textRgb, lineColor: [203, 213, 225], lineWidth: 0.15 },
      alternateRowStyles: { fillColor: secondaryRgb, textColor: secondaryFgRgb },
    });

    const endY = ((doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY || 180) + 5;
    doc.setFontSize(7.6);
    doc.setTextColor(...textRgb);
    doc.text(
      `Attendance: ${presentDays}/${totalDays} Days (${totalAbsences} absent)   |   Position: ${rcConfig.showClassPosition && positionText && exam.showPosition ? positionText : 'N/A'}   |   Next Term: ${school.reopeningDate || 'TBA'}`,
      marginX,
      endY
    );
    doc.text(`Teacher: ${classTeacherComment || 'Good progress.'}   |   Principal: ${headteacherComment || school.headteacherName}`, marginX, endY + 5);

    if (showRcWm) {
      drawDocumentWatermark(doc, school, watermarkPng, pageW, 152, 112, primaryRgb, rcConfig.watermarkOpacity);
    }
    appendPdfFeeScheduleSection(endY + 9);
    doc.save(`ReportCard_${student.studentIdCode}_${termName.replace(/\s+/g, '_')}.pdf`);
    return;
  }

  // TEMPLATE 1 (DEFAULT): 'pill_grid' (User's Basic High School Pill-Box Form)
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(12);
  doc.setTextColor(...textRgb);
  const schoolNameTrimmed = school.name.trim();
  const nameWidth = doc.getTextWidth(schoolNameTrimmed);
  const logoSize = 8;
  const gap = 2.5;
  const totalHeaderW = (headerLogoPng ? logoSize + gap : 0) + nameWidth;
  const headerStartX = (pageW - totalHeaderW) / 2;

  if (headerLogoPng) {
    safeAddImage(doc, headerLogoPng, headerStartX, 11.5, logoSize, logoSize);
    doc.text(schoolNameTrimmed, headerStartX + logoSize + gap, 17.5);
  } else {
    doc.text(schoolNameTrimmed, pageW / 2, 17.5, { align: 'center' });
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(26);
  doc.setTextColor(...primaryRgb);
  doc.text(rcConfig.titleText.toUpperCase(), pageW / 2, 29, { align: 'center' });

  doc.setFontSize(8.8);
  doc.setTextColor(...textRgb);
  const col1LabelX = marginX;
  const col1ColonX = marginX + 29;
  const col1LineStart = marginX + 32;
  const col1LineEnd = marginX + 86;

  const col2LabelX = marginX + 93;
  const col2ColonX = marginX + 120;
  const col2LineStart = marginX + 123;
  const col2LineEnd = marginX + contentW;

  const drawMetaField = (label: string, value: string, y: number, lx: number, cx: number, sx: number, ex: number) => {
    doc.setFont('helvetica', 'bold');
    doc.text(label, lx, y);
    doc.text(':', cx, y);
    doc.setFont('helvetica', 'normal');
    doc.text(value.slice(0, 34), sx + 1.5, y - 0.5);
    doc.setDrawColor(...textRgb);
    doc.setLineWidth(0.28);
    doc.line(sx, y + 1.1, ex, y + 1.1);
  };

  drawMetaField('Student Name', `${student.firstName} ${student.lastName} (${student.studentIdCode})`, 39, col1LabelX, col1ColonX, col1LineStart, col1LineEnd);
  drawMetaField('Level and Section.', `${className}${student.classArm ? ` (${student.classArm})` : ''}`, 46.5, col1LabelX, col1ColonX, col1LineStart, col1LineEnd);
  drawMetaField('School Year', `${academicYearName} · ${termName}`, 39, col2LabelX, col2ColonX, col2LineStart, col2LineEnd);
  drawMetaField("Teacher's Name", resolvedTeacher, 46.5, col2LabelX, col2ColonX, col2LineStart, col2LineEnd);

  let cursorY = 53;
  if (rcConfig.showGradingScale) {
    const bands = school.gradingScale || [];
    const scaleCols = 3;
    const scaleRows = Math.max(1, Math.ceil(bands.length / scaleCols));
    const boxY = 53;
    const boxH = 5.5 + scaleRows * 4.8;
    doc.setDrawColor(...textRgb);
    doc.setFillColor(255, 255, 255);
    doc.setLineWidth(0.32);
    doc.roundedRect(marginX, boxY, contentW, boxH, 1.5, 1.5, 'FD');

    doc.setFontSize(7.2);
    doc.setTextColor(...textRgb);
    const colW = (contentW - 8) / scaleCols;
    bands.forEach((b, idx) => {
      const col = idx % scaleCols;
      const row = Math.floor(idx / scaleCols);
      const tx = marginX + 4 + col * colW;
      const ty = boxY + 5.2 + row * 4.8;
      const labelPart = `${b.grade}`;
      const descPart = ` (${b.remark}) = ${b.minScore} to ${b.maxScore}`;
      doc.setFont('helvetica', 'bold');
      doc.text(labelPart, tx, ty);
      const lw = doc.getTextWidth(labelPart);
      doc.setFont('helvetica', 'normal');
      doc.text(descPart.slice(0, 32), tx + lw, ty);
    });
    cursorY = boxY + boxH + 5;
  }

  const cellGap = 2.2;
  const subjectColW = 54;
  const finalColW = 44;
  const compAreaW = contentW - subjectColW - finalColW - cellGap * (components.length + 1);
  const compColW = compAreaW / Math.max(1, components.length);
  const headerH = 9;

  const drawRoundedCell = (
    x: number,
    y: number,
    w: number,
    h: number,
    fillRgb: [number, number, number],
    fgRgb: [number, number, number],
    label: string,
    bold = false,
    fontSize = 8.4
  ) => {
    doc.setFillColor(...fillRgb);
    doc.roundedRect(x, y, w, h, 1.6, 1.6, 'F');
    if (label) {
      doc.setTextColor(...fgRgb);
      doc.setFont('helvetica', bold ? 'bold' : 'normal');
      doc.setFontSize(fontSize);
      doc.text(label, x + w / 2, y + h / 2 + 1.1, { align: 'center', maxWidth: w - 3 });
    }
  };

  let colX = marginX;
  drawRoundedCell(colX, cursorY, subjectColW, headerH, primaryRgb, primaryFgRgb, 'Subject', true, 9);
  colX += subjectColW + cellGap;
  components.forEach((c) => {
    const shortName = c.name.length > 10 ? c.name.slice(0, 9) : c.name;
    drawRoundedCell(colX, cursorY, compColW, headerH, primaryRgb, primaryFgRgb, `${shortName} (${c.weight}%)`, true, 7.6);
    colX += compColW + cellGap;
  });
  drawRoundedCell(colX, cursorY, finalColW, headerH, primaryRgb, primaryFgRgb, 'Final Grade', true, 9);

  cursorY += headerH + 2.4;
  const visualRowsCount = Math.max(marks.length, 8);
  const rowH = visualRowsCount > 11 ? 7.6 : 9;
  const rowGap = visualRowsCount > 11 ? 1.8 : 2.2;

  for (let r = 0; r < visualRowsCount; r++) {
    const m = marks[r];
    if (cursorY + rowH > pageH - 64) break;
    colX = marginX;
    const subjName = m ? subjects.find((s) => s.id === m.subjectId)?.name || m.subjectId : '';
    drawRoundedCell(colX, cursorY, subjectColW, rowH, secondaryRgb, secondaryFgRgb, subjName.slice(0, 28), Boolean(m), 8.2);
    colX += subjectColW + cellGap;
    components.forEach((c) => {
      const scoreVal = m ? String(m.componentScores[c.id] ?? 0) : '';
      drawRoundedCell(colX, cursorY, compColW, rowH, secondaryRgb, secondaryFgRgb, scoreVal, false, 8.2);
      colX += compColW + cellGap;
    });
    const finalText = m ? `${m.totalScore.toFixed(0)}% · ${m.grade} (${m.remark})` : '';
    drawRoundedCell(colX, cursorY, finalColW, rowH, secondaryRgb, secondaryFgRgb, finalText, Boolean(m), 7.8);
    cursorY += rowH + rowGap;
  }

  const bottomY = Math.max(cursorY + 3.5, pageH - 62);
  const leftW = rcConfig.showAttendanceBreakdown ? 86 : 0;
  const rightX = rcConfig.showAttendanceBreakdown ? marginX + leftW + 6 : marginX;
  const rightW = rcConfig.showAttendanceBreakdown ? contentW - leftW - 6 : contentW;

  if (rcConfig.showAttendanceBreakdown) {
    drawRoundedCell(marginX, bottomY, leftW, 8.5, primaryRgb, primaryFgRgb, 'Attendance', true, 9);
  }
  drawRoundedCell(rightX, bottomY, rightW, 8.5, primaryRgb, primaryFgRgb, 'Additional Remarks', true, 9);

  const attItems: [string, string][] = [
    ['Days Present', String(presentDays)],
    ['Excused Absences', String(excusedDays)],
    ['Unexcused Absences', String(unexcusedDays)],
    ['Total Absences', String(totalAbsences)],
  ];
  const attRowH = 8.5;
  const attRowGap = 2.0;
  const attLabelW = 58;
  const attValW = leftW - attLabelW - cellGap;
  let attY = bottomY + 10.8;

  if (rcConfig.showAttendanceBreakdown) {
    attItems.forEach(([label, val]) => {
      drawRoundedCell(marginX, attY, attLabelW, attRowH, secondaryRgb, secondaryFgRgb, label, true, 8.2);
      drawRoundedCell(marginX + attLabelW + cellGap, attY, attValW, attRowH, secondaryRgb, secondaryFgRgb, val, true, 8.5);
      attY += attRowH + attRowGap;
    });
  }

  const remarksH = attItems.length * attRowH + (attItems.length - 1) * attRowGap;
  const remarksY = bottomY + 10.8;
  doc.setFillColor(...secondaryRgb);
  doc.roundedRect(rightX, remarksY, rightW, remarksH, 1.6, 1.6, 'F');

  doc.setTextColor(...secondaryFgRgb);
  doc.setFontSize(8);
  doc.setFont('helvetica', 'bold');
  const standingLine =
    rcConfig.showClassPosition && positionText && exam.showPosition
      ? `Average: ${avg}%   |   Class Position: ${positionText}`
      : `Overall Average Score: ${avg}%   (${exam.title})`;
  doc.text(standingLine, rightX + 4, remarksY + 5.5, { maxWidth: rightW - 8 });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.6);
  const ctLines = doc.splitTextToSize(`Class Teacher: ${classTeacherComment || 'Consistent effort demonstrated this term.'}`, rightW - 8).slice(0, 2);
  const htLines = doc.splitTextToSize(`Headteacher: ${headteacherComment || `Approved by ${school.headteacherName}`}`, rightW - 8).slice(0, 2);
  doc.text(ctLines, rightX + 4, remarksY + 11.5);
  doc.text(htLines, rightX + 4, remarksY + 20.5);

  if (rcConfig.showNextTermDate && school.reopeningDate) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.4);
    doc.text(`Next Term Reopens: ${school.reopeningDate}`, rightX + 4, remarksY + remarksH - 11.5);
  }

  doc.setDrawColor(...secondaryFgRgb);
  doc.setLineWidth(0.25);
  doc.line(rightX + 4, remarksY + remarksH - 5.5, rightX + 39, remarksY + remarksH - 5.5);
  doc.line(rightX + 48, remarksY + remarksH - 5.5, rightX + rightW - 4, remarksY + remarksH - 5.5);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.5);
  doc.text((rcConfig.classTeacherSignatureLabel || 'Class Teacher Sign').slice(0, 22), rightX + 4, remarksY + remarksH - 2.2);
  doc.text((rcConfig.headteacherSignatureLabel || 'Headteacher Sign').slice(0, 22), rightX + 48, remarksY + remarksH - 2.2);

  if (rcConfig.footerMotto) {
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(7.5);
    doc.setTextColor(...textRgb);
    doc.text(rcConfig.footerMotto, pageW / 2, pageH - 8, { align: 'center' });
  }

  if (showRcWm) {
    drawDocumentWatermark(doc, school, watermarkPng, pageW, 152, 118, primaryRgb, rcConfig.watermarkOpacity);
  }

  appendPdfFeeScheduleSection(remarksY + remarksH + 4);

  doc.save(`ReportCard_${student.studentIdCode}_${termName.replace(/\s+/g, '_')}.pdf`);
}

// ============================================================================
// FINANCIAL PDFs (WITH TRUE VECTOR CEDI SYMBOL ₵ & 4 CONFIGURABLE TEMPLATES)
// ============================================================================

export async function downloadReceiptPdf(
  school: School,
  payment: PaymentRecord,
  invoice: Invoice | undefined,
  student: Student | undefined
) {
  const cfg = getFinancialConfig(school);
  const doc = new jsPDF();
  const { startY, primaryRgb, accentRgb, textRgb, primaryFgRgb, watermarkPng, tableTheme, watermarkOpacity, showLogoWatermark } =
    await renderFinancialMasthead(
      doc,
      school,
      (cfg.receiptTitleText || 'OFFICIAL PAYMENT RECEIPT').toUpperCase(),
      payment.reference
    );

  const feePool = resolvePaymentFeePool(payment, invoice ? [invoice] : undefined);
  const poolLabel =
    feePool === 'bus'
      ? 'Bus Fee Dedicated Fund'
      : feePool === 'feeding'
        ? 'Feeding Fee Dedicated Fund'
        : 'Academic School Fees Pool';
  const settlementDesc =
    feePool === 'bus'
      ? 'Bus Fee Settlement (Segregated Fund)'
      : feePool === 'feeding'
        ? 'Feeding Fee Settlement (Segregated Fund)'
        : 'School Fee Settlement';

  doc.setFontSize(9.8);
  doc.setTextColor(...textRgb);
  doc.setFont('helvetica', 'bold');
  doc.text(`Receipt Reference: ${payment.reference}`, 14, startY + 2);
  doc.text(`Status: ${payment.status.toUpperCase()}`, 145, startY + 2);

  doc.setFont('helvetica', 'normal');
  doc.text(`Date Paid: ${formatDate(payment.paidAt)}`, 14, startY + 9);
  doc.text(`Payment Method: ${payment.method}`, 145, startY + 9);
  doc.text(
    `Student: ${student ? `${student.firstName} ${student.lastName} (${student.studentIdCode})` : payment.studentId}`,
    14,
    startY + 16
  );
  doc.text(`Received By: ${payment.receivedBy}`, 14, startY + 23);
  doc.text(`Fund Account: ${poolLabel}`, 145, startY + 23);

  runCediAutoTable(doc, {
    startY: startY + 31,
    theme: tableTheme,
    head: [['Description', 'Invoice Ref', 'Amount Paid', 'Remaining Balance']],
    body: [
      [
        settlementDesc,
        invoice ? invoice.invoiceNumber : payment.invoiceId,
        formatMoney(payment.amount, school.currency),
        invoice ? formatMoney(invoice.balance, school.currency) : '—',
      ],
    ],
    headStyles: { fillColor: primaryRgb, textColor: primaryFgRgb, fontStyle: 'bold' },
    styles: { textColor: textRgb },
    columnStyles: {
      2: { halign: 'right', fontStyle: 'bold' },
      3: { halign: 'right' },
    },
  });

  const finalY = (doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY || startY + 72;
  if (showLogoWatermark) {
    drawDocumentWatermark(doc, school, watermarkPng, 210, 155, 95, primaryRgb, watermarkOpacity);
  }
  renderFinancialFooter(doc, school, finalY, primaryRgb, accentRgb, false);

  doc.save(`Receipt_${payment.reference}.pdf`);
}

export async function downloadInvoicePdf(school: School, invoice: Invoice, student: Student | undefined) {
  const doc = new jsPDF();
  const { startY, primaryRgb, accentRgb, textRgb, primaryFgRgb, watermarkPng, tableTheme, watermarkOpacity, showLogoWatermark } =
    await renderFinancialMasthead(
      doc,
      school,
      'STUDENT FEE INVOICE',
      invoice.invoiceNumber
    );

  const invPool = resolveInvoiceFeePool(invoice);
  const invPoolLabel =
    invPool === 'bus'
      ? 'Bus Fee Dedicated Fund'
      : invPool === 'feeding'
        ? 'Feeding Fee Dedicated Fund'
        : 'Academic School Fees Pool';

  doc.setFontSize(9.8);
  doc.setTextColor(...textRgb);
  doc.setFont('helvetica', 'bold');
  doc.text(`Invoice Number: ${invoice.invoiceNumber}`, 14, startY + 2);
  doc.text(`Due Date: ${invoice.dueDate}`, 145, startY + 2);
  doc.setFont('helvetica', 'normal');
  doc.text(
    `Student: ${student ? `${student.firstName} ${student.lastName} (${student.studentIdCode})` : invoice.studentId}`,
    14,
    startY + 9
  );
  doc.text(`Invoice Status: ${invoice.status.toUpperCase()}`, 145, startY + 9);
  if (student?.guardianName) {
    doc.text(`Guardian: ${student.guardianName} (${student.guardianPhone || ''})`, 14, startY + 16);
  }
  doc.text(`Fund Pool: ${invPoolLabel}`, 145, startY + 16);

  const rows: (string | { content: string; styles?: Record<string, unknown> })[][] = [
    ...invoice.items.map((item) => [item.label, formatMoney(item.amount, school.currency)]),
    ['Discount / Waiver', `-${formatMoney(invoice.discount, school.currency)}`],
    ['Scholarship Credit', `-${formatMoney(invoice.scholarship, school.currency)}`],
    [
      { content: 'Total Billed', styles: { fontStyle: 'bold' } },
      { content: formatMoney(invoice.totalAmount, school.currency), styles: { fontStyle: 'bold' } },
    ],
    ['Amount Paid to Date', formatMoney(invoice.paidAmount, school.currency)],
    [
      { content: 'Outstanding Balance Due', styles: { fontStyle: 'bold', fillColor: [248, 250, 252] } },
      { content: formatMoney(invoice.balance, school.currency), styles: { fontStyle: 'bold', fillColor: [248, 250, 252] } },
    ],
  ];

  runCediAutoTable(doc, {
    startY: startY + 24,
    theme: tableTheme,
    head: [['Fee Description / Line Item', `Amount (${school.currency})`]],
    body: rows as never,
    headStyles: { fillColor: primaryRgb, textColor: primaryFgRgb, fontStyle: 'bold' },
    styles: { textColor: textRgb },
    columnStyles: {
      1: { halign: 'right' },
    },
  });

  const finalY = (doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY || startY + 95;
  if (showLogoWatermark) {
    drawDocumentWatermark(doc, school, watermarkPng, 210, 155, 95, primaryRgb, watermarkOpacity);
  }
  renderFinancialFooter(doc, school, finalY, primaryRgb, accentRgb, true);

  doc.save(`Invoice_${invoice.invoiceNumber}.pdf`);
}

export async function downloadFinancialStatementPdf(
  school: School,
  reportTitle: string,
  headers: string[],
  rows: string[][]
) {
  const cfg = getFinancialConfig(school);
  const doc = new jsPDF();
  const resolvedTitle = reportTitle || (cfg.statementTitleText || 'FINANCIAL REPORT SHEET');
  const { startY, primaryRgb, accentRgb, textRgb, primaryFgRgb, watermarkPng, tableTheme, watermarkOpacity, showLogoWatermark } =
    await renderFinancialMasthead(
      doc,
      school,
      resolvedTitle,
      `Issued ${new Date().toISOString().slice(0, 10)}`
    );

  const colStyles: Record<number, { halign: 'left' | 'right' | 'center' }> = {};
  headers.forEach((h, idx) => {
    const low = h.toLowerCase();
    if (low.includes('debit') || low.includes('credit') || low.includes('amount') || low.includes('balance') || low.includes('paid')) {
      colStyles[idx] = { halign: 'right' };
    }
  });

  runCediAutoTable(doc, {
    startY: startY + 2,
    theme: tableTheme,
    head: [headers],
    body: rows,
    headStyles: { fillColor: primaryRgb, textColor: primaryFgRgb, fontSize: 9, fontStyle: 'bold' },
    styles: { fontSize: 8.5, textColor: textRgb },
    columnStyles: colStyles,
  });

  const finalY = (doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY || startY + 95;
  if (showLogoWatermark) {
    drawDocumentWatermark(doc, school, watermarkPng, 210, 155, 95, primaryRgb, watermarkOpacity);
  }
  renderFinancialFooter(doc, school, finalY, primaryRgb, accentRgb, false);

  doc.save(`${resolvedTitle.replace(/\s+/g, '_')}.pdf`);
}

export async function downloadPayslipPdf(
  school: School,
  payroll: PayrollRun,
  item: PayrollRun['items'][number],
  employee?: Partial<Employee> | null
) {
  const doc = new jsPDF();
  const pageW = doc.internal.pageSize.getWidth(); // 210mm
  const marginX = 14;
  const contentW = pageW - marginX * 2; // 182mm
  const rightEdge = pageW - marginX; // 196mm
  const currency = school.currency || 'GHS';

  const data = computePayslipPresentation(payroll.month, item, employee);

  const [headerLogoPng, watermarkPng] = await Promise.all([
    rasterizeLogoToPng(school.logoUrl, { opacity: 1, size: 256 }),
    rasterizeLogoToPng(school.logoUrl, { opacity: 0.05, size: 512 }),
  ]);

  // White page backdrop
  doc.setFillColor(255, 255, 255);
  doc.rect(0, 0, pageW, doc.internal.pageSize.getHeight(), 'F');

  // Subtle school crest watermark in center
  if (watermarkPng) {
    drawDocumentWatermark(doc, school, watermarkPng, pageW, 160, 88, [39, 70, 123], 0.05);
  }

  // Discreet Official School Letterhead Strip
  let y = 11;
  let schoolTextX = marginX;
  if (headerLogoPng) {
    safeAddImage(doc, headerLogoPng, marginX, y, 11, 11);
    schoolTextX = marginX + 14;
  }
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.text(school.name.toUpperCase(), schoolTextX, y + 4.2);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.8);
  doc.setTextColor(100, 116, 139);
  doc.text(
    `${school.address || school.town}, ${school.country}  |  Tel: ${school.phone}  |  Code: ${school.schoolCode}`,
    schoolTextX,
    y + 9
  );
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(51, 65, 85);
  doc.text(data.paymentMethod, rightEdge, y + 4.2, { align: 'right' });
  doc.setFont('helvetica', 'normal');
  doc.text(`Status: ${(payroll.status || 'approved').toUpperCase()}`, rightEdge, y + 9, { align: 'right' });

  doc.setDrawColor(226, 232, 240);
  doc.setLineWidth(0.35);
  doc.line(marginX, y + 13.5, rightEdge, y + 13.5);

  y += 18;

  // Top Banner: Left Ice-Blue "Payslip" Box + Right Date Started / Date Ended
  const leftW = 86;
  const rightX = marginX + leftW + 8; // 108
  const rightW = rightEdge - rightX; // 88

  doc.setFillColor(207, 224, 245); // #CFE0F5
  doc.rect(marginX, y, leftW, 17, 'F');
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(19);
  doc.text('Payslip', marginX + leftW / 2, y + 10.8, { align: 'center' });

  const dateHalfW = rightW / 2;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(51, 65, 85);
  doc.text('Date Started', rightX + dateHalfW / 2, y + 5.5, { align: 'center' });
  doc.text('Date Ended', rightX + dateHalfW + dateHalfW / 2, y + 5.5, { align: 'center' });

  doc.setFillColor(243, 244, 246); // #F3F4F6
  doc.rect(rightX, y + 8.5, rightW, 8.5, 'F');
  doc.setDrawColor(148, 163, 184);
  doc.setLineWidth(0.35);
  doc.line(rightX + dateHalfW, y + 1, rightX + dateHalfW, y + 17);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(30, 41, 59);
  doc.text(data.dateStarted, rightX + dateHalfW / 2, y + 14.2, { align: 'center' });
  doc.text(data.dateEnded, rightX + dateHalfW + dateHalfW / 2, y + 14.2, { align: 'center' });

  y += 24;

  // Payment Period (Left) + Employee Info Grid (Right)
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(71, 85, 105);
  doc.text('PAYMENT PERIOD', marginX + leftW / 2, y + 6, { align: 'center' });
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(15, 23, 42);
  doc.text(data.paymentPeriodLabel, marginX + leftW / 2, y + 14.5, { align: 'center' });
  doc.setDrawColor(30, 41, 59);
  doc.setLineWidth(0.5);
  doc.line(marginX, y + 18, marginX + leftW, y + 18);

  const taxLabel =
    employee?.taxNumber || item.taxNumber
      ? 'Tax Number:'
      : employee?.ssnitNumber
        ? 'SSNIT No.:'
        : 'Department:';
  const metaRows: [string, string, boolean][] = [
    ['Employee Name:', data.employeeName, true],
    ['ID:', data.employeeCode, false],
    [taxLabel, data.taxNumber, false],
  ];
  const labelColW = 34;
  const valColX = rightX + labelColW;
  const valColW = rightW - labelColW;
  metaRows.forEach(([lbl, val, isBold], idx) => {
    const ry = y + idx * 7;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(51, 65, 85);
    doc.text(lbl, rightX, ry + 4.8);

    doc.setFillColor(243, 244, 246);
    doc.rect(valColX, ry + 0.5, valColW, 5.8, 'F');
    doc.setFont('helvetica', isBold ? 'bold' : 'normal');
    doc.setTextColor(15, 23, 42);
    doc.text(String(val || '—'), valColX + valColW / 2, ry + 4.6, {
      align: 'center',
      maxWidth: valColW - 4,
    });

    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.25);
    doc.line(rightX, ry + 6.7, rightEdge, ry + 6.7);
  });

  y += 25;

  // HR Attendance Summary Strip (Days Worked & Days Late)
  const attBoxGap = 6;
  const attBoxW = (contentW - attBoxGap) / 2;
  const attLabelW = 36;
  const attValW = attBoxW - attLabelW;

  const drawAttBox = (
    bx: number,
    label: string,
    valueText: string,
    highlightAmber: boolean
  ) => {
    doc.setFillColor(207, 224, 245); // #CFE0F5
    doc.rect(bx, y, attLabelW, 7, 'F');
    doc.setFillColor(243, 244, 246); // #F3F4F6
    doc.rect(bx + attLabelW, y, attValW, 7, 'F');
    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.25);
    doc.rect(bx, y, attBoxW, 7);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(15, 23, 42);
    doc.text(label, bx + 2.5, y + 4.8);

    doc.setTextColor(highlightAmber ? 180 : 15, highlightAmber ? 83 : 23, highlightAmber ? 9 : 42);
    doc.text(valueText, bx + attLabelW + attValW / 2, y + 4.8, { align: 'center' });
  };

  const daysWorkedLabel =
    data.daysWorked !== undefined
      ? `${data.daysWorked}${data.expectedWorkDays ? ` / ${data.expectedWorkDays}` : ''} days`
      : '—';
  const daysLateLabel = data.daysLate !== undefined ? `${data.daysLate} days` : '—';

  drawAttBox(marginX, 'DAYS WORKED:', daysWorkedLabel, false);
  drawAttBox(marginX + attBoxW + attBoxGap, 'DAYS LATE:', daysLateLabel, (data.daysLate ?? 0) > 0);

  y += 12;

  // EARNINGS Section
  doc.setDrawColor(30, 41, 59);
  doc.setLineWidth(0.75);
  doc.line(marginX, y, rightEdge, y);
  doc.setFillColor(185, 206, 233); // #B9CEE9
  doc.rect(marginX, y + 0.4, contentW, 7.6, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(15, 23, 42);
  doc.text('EARNINGS', marginX + 3, y + 5.6);
  y += 8.5;

  const colDailyX = 128;
  const colHourlyX = 158;
  const colMonthlyX = rightEdge - 2;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(30, 41, 59);
  doc.text('Daily', colDailyX, y + 5, { align: 'right' });
  doc.text('Hourly', colHourlyX, y + 5, { align: 'right' });
  doc.text('Monthly', colMonthlyX, y + 5, { align: 'right' });
  y += 7;

  const earningsRows: {
    label: string;
    note?: string;
    daily?: string;
    hourly?: string;
    hours?: string;
    monthly: string;
  }[] = [
    {
      label: 'Basic Salary',
      daily: formatMoney(data.dailyRate, currency),
      hourly: formatMoney(data.hourlyRate, currency),
      monthly: formatMoney(data.basic, currency),
    },
    ...(data.bonus > 0
      ? [{ label: 'Bonus', monthly: formatMoney(data.bonus, currency) }]
      : []),
    {
      label: 'Allowance',
      monthly: formatMoney(data.allowances, currency),
    },
    ...(data.overtimeAmount > 0
      ? [
          {
            label: 'Over Time',
            note: data.overtimeRatePct ? `${data.overtimeRatePct}%` : undefined,
            hours: data.overtimeHours ? `${data.overtimeHours}` : undefined,
            monthly: formatMoney(data.overtimeAmount, currency),
          },
        ]
      : []),
  ];

  earningsRows.forEach((row, idx) => {
    if (idx % 2 === 1) {
      doc.setFillColor(250, 251, 253);
      doc.rect(marginX, y, contentW, 7.5, 'F');
    }
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.8);
    doc.setTextColor(30, 41, 59);
    doc.text(row.label, marginX + 2, y + 5.2);

    if (row.note) {
      doc.setFont('helvetica', 'bolditalic');
      doc.setTextColor(21, 128, 61);
      doc.text(row.note, marginX + 50, y + 5.2, { align: 'center' });
    }
    if (row.daily) {
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(30, 41, 59);
      drawPdfCediText(doc, row.daily, colDailyX, y + 5.2, { align: 'right', color: [30, 41, 59] });
    }
    if (row.hourly) {
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(30, 41, 59);
      drawPdfCediText(doc, row.hourly, colHourlyX, y + 5.2, { align: 'right', color: [30, 41, 59] });
    } else if (row.hours) {
      doc.setFont('helvetica', 'bolditalic');
      doc.setTextColor(30, 41, 59);
      doc.text(row.hours, colHourlyX, y + 5.2, { align: 'right' });
    }
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(15, 23, 42);
    drawPdfCediText(doc, row.monthly, colMonthlyX, y + 5.2, { align: 'right', color: [15, 23, 42] });

    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.25);
    doc.line(marginX, y + 7.5, rightEdge, y + 7.5);
    y += 7.5;
  });

  // GROSS PAY Summary Bar (Right-aligned)
  y += 1.5;
  const sumLabelX = 82;
  const sumValX = 160;
  doc.setFillColor(207, 224, 245); // #CFE0F5
  doc.rect(sumLabelX, y, sumValX - sumLabelX, 8, 'F');
  doc.setFillColor(243, 244, 246);
  doc.rect(sumValX, y, rightEdge - sumValX, 8, 'F');
  doc.setDrawColor(30, 41, 59);
  doc.setLineWidth(0.5);
  doc.line(sumLabelX, y, rightEdge, y);
  doc.line(sumLabelX, y + 8, rightEdge, y + 8);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.8);
  doc.setTextColor(15, 23, 42);
  doc.text('GROSS PAY:', sumLabelX + (sumValX - sumLabelX) / 2, y + 5.5, { align: 'center' });
  drawPdfCediText(doc, formatMoney(data.grossPay, currency), rightEdge - 2, y + 5.5, {
    align: 'right',
    color: [15, 23, 42],
  });

  y += 16;

  // DEDUCTIONS Section
  doc.setDrawColor(30, 41, 59);
  doc.setLineWidth(0.75);
  doc.line(marginX, y, rightEdge, y);
  doc.setFillColor(185, 206, 233);
  doc.rect(marginX, y + 0.4, contentW, 7.6, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(15, 23, 42);
  doc.text('DEDUCTIONS', marginX + 3, y + 5.6);
  y += 9;

  data.deductionRows.forEach((row, idx) => {
    if (idx % 2 === 1) {
      doc.setFillColor(250, 251, 253);
      doc.rect(marginX, y, contentW, 7.5, 'F');
    }
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.8);
    doc.setTextColor(30, 41, 59);
    doc.text(row.label, marginX + 2, y + 5.2);

    if (row.badgeText) {
      doc.setFont('helvetica', 'bolditalic');
      doc.setTextColor(190, 18, 60);
      doc.text(row.badgeText, 120, y + 5.2, { align: 'center' });
    }

    doc.setFont('helvetica', 'bold');
    doc.setTextColor(15, 23, 42);
    drawPdfCediText(doc, formatMoney(row.amount, currency), colMonthlyX, y + 5.2, {
      align: 'right',
      color: [15, 23, 42],
    });

    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.25);
    doc.line(marginX, y + 7.5, rightEdge, y + 7.5);
    y += 7.5;
  });

  // TOTAL DEDUCTIONS Summary Bar
  y += 1.5;
  doc.setFillColor(207, 224, 245);
  doc.rect(sumLabelX, y, sumValX - sumLabelX, 8, 'F');
  doc.setFillColor(243, 244, 246);
  doc.rect(sumValX, y, rightEdge - sumValX, 8, 'F');
  doc.setDrawColor(30, 41, 59);
  doc.setLineWidth(0.5);
  doc.line(sumLabelX, y, rightEdge, y);
  doc.line(sumLabelX, y + 8, rightEdge, y + 8);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.8);
  doc.setTextColor(15, 23, 42);
  doc.text('TOTAL DEDUCTIONS:', sumLabelX + (sumValX - sumLabelX) / 2, y + 5.5, { align: 'center' });
  drawPdfCediText(doc, formatMoney(data.totalDeductions, currency), rightEdge - 2, y + 5.5, {
    align: 'right',
    color: [15, 23, 42],
  });

  y += 15;

  // NET PAY Full-Width Bar
  doc.setFillColor(196, 215, 242); // #C4D7F2
  doc.rect(marginX, y, sumValX - marginX, 9.5, 'F');
  doc.setFillColor(243, 244, 246);
  doc.rect(sumValX, y, rightEdge - sumValX, 9.5, 'F');
  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(0.75);
  doc.line(marginX, y, rightEdge, y);
  doc.line(marginX, y + 9.5, rightEdge, y + 9.5);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(15, 23, 42);
  doc.text('NET PAY:', marginX + 3, y + 6.4);
  drawPdfCediText(doc, formatMoney(data.netPay, currency), rightEdge - 2, y + 6.4, {
    align: 'right',
    color: [15, 23, 42],
  });

  y += 22;

  // Footer Row: Employer's Signature (Left) + Thank You! Box (Right)
  const footerSigCenterX = marginX + 43;
  doc.setFont('times', 'italic');
  doc.setFontSize(12);
  doc.setTextColor(30, 41, 59);
  doc.text(school.headteacherName || 'Signature', footerSigCenterX, y + 8, { align: 'center' });

  doc.setDrawColor(71, 85, 105);
  doc.setLineWidth(0.4);
  doc.line(marginX + 6, y + 11, marginX + 80, y + 11);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(51, 65, 85);
  doc.text("EMPLOYER'S SIGNATURE", footerSigCenterX, y + 15.5, { align: 'center' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(100, 116, 139);
  doc.text(
    `${data.roleTitle}${data.department ? ` · ${data.department}` : ''}`,
    footerSigCenterX,
    y + 20,
    { align: 'center' }
  );

  const thankX = rightX;
  doc.setFillColor(207, 224, 245); // #CFE0F5
  doc.rect(thankX, y, rightW, 22, 'F');
  doc.setFont('times', 'bold');
  doc.setFontSize(22);
  doc.setTextColor(30, 58, 110); // #1E3A6E
  doc.text('Thank You!', thankX + rightW / 2, y + 13.8, { align: 'center' });

  doc.save(`Payslip_${data.employeeName.replace(/\s+/g, '_')}_${payroll.month}.pdf`);
}

// ============================================================================
// FRONT & BACK STUDENT ID CARD PDF (4 TEMPLATES · CR80 DUPLEX OR A4 FOLD SHEET)
// ============================================================================

function drawCode39PdfBarcode(
  doc: jsPDF,
  value: string,
  x: number,
  y: number,
  w: number,
  h: number,
  inkRgb: [number, number, number]
) {
  const { bars, totalWidth } = buildCode39Bars(value);
  const scale = w / Math.max(1, totalWidth);
  doc.setFillColor(...inkRgb);
  bars.forEach((bar) => {
    doc.rect(x + bar.x * scale, y, bar.width * scale, h, 'F');
  });
}

function drawStudentIdCardFront(
  doc: jsPDF,
  ox: number,
  oy: number,
  school: School,
  student: Student,
  className: string,
  headerLogoPng: string | undefined,
  watermarkPng: string | undefined
) {
  const tplId = getIdCardTemplateId(school);
  const cfg = getIdCardConfig(school);
  const primaryRgb = hexToRgb(cfg.primaryColor);
  const accentRgb = hexToRgb(cfg.accentColor);
  const surfaceRgb = hexToRgb(cfg.surfaceColor);
  const textRgb = hexToRgb(cfg.textColor);
  const primaryFgRgb = hexToRgb(getContrastTextColor(cfg.primaryColor));
  const accentFgRgb = hexToRgb(getContrastTextColor(cfg.accentColor));

  const isPortrait = tplId === 'modern_vertical';
  const cardW = isPortrait ? 54 : 86;
  const cardH = isPortrait ? 86 : 54;

  // Card Background
  doc.setFillColor(...surfaceRgb);
  doc.roundedRect(ox, oy, cardW, cardH, 2.2, 2.2, 'F');

  // Subtle Watermark inside card
  if (cfg.showLogoWatermark && watermarkPng) {
    safeAddImage(doc, watermarkPng, ox + (cardW - 28) / 2, oy + (cardH - 28) / 2 + 3, 28, 28);
  }

  if (tplId === 'modern_vertical') {
    // Portrait CR80 (54 x 86mm)
    doc.setFillColor(...primaryRgb);
    doc.rect(ox, oy, cardW, 20, 'F');
    doc.setFillColor(...accentRgb);
    doc.rect(ox, oy + 20, cardW, 1.4, 'F');

    if (headerLogoPng) {
      doc.setFillColor(255, 255, 255);
      doc.roundedRect(ox + 21.5, oy + 2.2, 11, 11, 1.5, 1.5, 'F');
      safeAddImage(doc, headerLogoPng, ox + 22, oy + 2.7, 10, 10);
    }
    doc.setTextColor(...primaryFgRgb);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.6);
    doc.text(school.name.slice(0, 28).toUpperCase(), ox + cardW / 2, oy + 16.2, { align: 'center' });
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(4.8);
    doc.text('STUDENT IDENTITY CARD', ox + cardW / 2, oy + 19, { align: 'center' });

    // Centered Portrait Photo
    doc.setDrawColor(...accentRgb);
    doc.setFillColor(241, 245, 249);
    doc.setLineWidth(0.5);
    doc.roundedRect(ox + 15.5, oy + 23.5, 23, 26, 1.8, 1.8, 'FD');
    if (!safeAddImage(doc, student.photoUrl, ox + 16, oy + 24, 22, 25)) {
      doc.setFontSize(11);
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(100, 116, 139);
      doc.text(`${student.firstName[0] || ''}${student.lastName[0] || ''}`.toUpperCase(), ox + 27, oy + 38, { align: 'center' });
    }

    // Student Name & Details
    doc.setTextColor(...textRgb);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.2);
    doc.text(`${student.firstName} ${student.lastName}`.slice(0, 24), ox + cardW / 2, oy + 55, { align: 'center' });

    doc.setFillColor(...primaryRgb);
    doc.roundedRect(ox + 9, oy + 57.5, 36, 5.2, 1, 1, 'F');
    doc.setTextColor(...primaryFgRgb);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.4);
    doc.text(student.studentIdCode, ox + cardW / 2, oy + 61, { align: 'center' });

    doc.setTextColor(...textRgb);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.2);
    doc.text(`Class: ${className} (${student.classArm})`, ox + cardW / 2, oy + 66.8, { align: 'center' });
    if (cfg.showBoardingStatus) {
      doc.text(`Status: ${student.boardingStatus} · ${student.gender}`, ox + cardW / 2, oy + 71, { align: 'center' });
    }
    if (cfg.showEmergencyPhone) {
      doc.text(`Emergency: ${student.emergencyContactPhone}`, ox + cardW / 2, oy + 75.2, { align: 'center' });
    }
    if (cfg.showValidUntil) {
      doc.setFillColor(...accentRgb);
      doc.rect(ox, oy + cardH - 6.5, cardW, 6.5, 'F');
      doc.setTextColor(...accentFgRgb);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(5.5);
      doc.text(`VALID: ${cfg.validUntilText.toUpperCase()}`, ox + cardW / 2, oy + cardH - 2.3, { align: 'center' });
    }
  } else if (tplId === 'editorial_minimal') {
    // Clean Minimal Architectural Pass with Vertical Left Accent Bar
    doc.setFillColor(...primaryRgb);
    doc.rect(ox, oy, 5.5, cardH, 'F');
    doc.setFillColor(...accentRgb);
    doc.rect(ox + 5.5, oy, 1.2, cardH, 'F');

    let hx = ox + 10;
    if (headerLogoPng) {
      safeAddImage(doc, headerLogoPng, ox + 9.5, oy + 3.5, 9, 9);
      hx = ox + 20;
    }
    doc.setTextColor(...primaryRgb);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.6);
    doc.text(school.name.slice(0, 32).toUpperCase(), hx, oy + 7.2);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(5.5);
    doc.setTextColor(100, 116, 139);
    doc.text(`STUDENT IDENTITY PASS · ${school.schoolCode}`, hx, oy + 11.2);
    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.3);
    doc.line(ox + 9.5, oy + 14, ox + cardW - 4, oy + 14);

    doc.setTextColor(...textRgb);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.2);
    doc.text(`${student.firstName} ${student.lastName}`.slice(0, 24), ox + 10, oy + 21);

    doc.setFontSize(6.6);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(...primaryRgb);
    doc.text(student.studentIdCode, ox + 10, oy + 26.2);

    doc.setFont('helvetica', 'normal');
    doc.setTextColor(...textRgb);
    doc.setFontSize(6.3);
    let cy = 31;
    doc.text(`Class: ${className} (${student.classArm})`, ox + 10, oy + cy);
    cy += 4.3;
    if (cfg.showBoardingStatus) {
      doc.text(`${student.boardingStatus} Student · ${student.gender}`, ox + 10, oy + cy);
      cy += 4.3;
    }
    if (cfg.showGuardianName) {
      doc.text(`Guardian: ${student.guardianName.slice(0, 22)}`, ox + 10, oy + cy);
      cy += 4.3;
    }
    if (cfg.showEmergencyPhone) {
      doc.text(`Tel: ${student.emergencyContactPhone}`, ox + 10, oy + cy);
    }

    doc.setDrawColor(...primaryRgb);
    doc.setFillColor(241, 245, 249);
    doc.setLineWidth(0.4);
    doc.roundedRect(ox + 60.5, oy + 17.5, 21.5, 25, 1.5, 1.5, 'FD');
    if (!safeAddImage(doc, student.photoUrl, ox + 61, oy + 18, 20.5, 24)) {
      doc.setFontSize(9.5);
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(100, 116, 139);
      doc.text(`${student.firstName[0] || ''}${student.lastName[0] || ''}`.toUpperCase(), ox + 71.2, oy + 31.5, { align: 'center' });
    }
    if (cfg.showValidUntil) {
      doc.setFontSize(5.4);
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(...primaryRgb);
      doc.text(cfg.validUntilText.slice(0, 18), ox + 71.2, oy + 46.8, { align: 'center' });
    }
  } else if (tplId === 'executive_dark') {
    // Deep Executive Header + Gold Framing + Badge Pill
    doc.setFillColor(...primaryRgb);
    doc.rect(ox, oy, cardW, 15.5, 'F');
    doc.setDrawColor(...accentRgb);
    doc.setLineWidth(0.7);
    doc.roundedRect(ox + 1.4, oy + 1.4, cardW - 2.8, cardH - 2.8, 1.8, 1.8, 'S');
    doc.setFillColor(...accentRgb);
    doc.rect(ox, oy + 15.5, cardW, 1.1, 'F');

    let hx = ox + 4.5;
    if (headerLogoPng) {
      doc.setFillColor(255, 255, 255);
      doc.roundedRect(ox + 3.5, oy + 2.8, 10, 10, 1.2, 1.2, 'F');
      if (safeAddImage(doc, headerLogoPng, ox + 4, oy + 3.3, 9, 9)) hx = ox + 15.5;
    }
    doc.setTextColor(...primaryFgRgb);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.4);
    doc.text(school.name.slice(0, 30).toUpperCase(), hx, oy + 7.2);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(5.4);
    doc.text(`OFFICIAL STUDENT PASS · ${cfg.mottoText?.slice(0, 28) || school.schoolCode}`, hx, oy + 12);

    doc.setTextColor(...textRgb);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.6);
    doc.text(`${student.firstName} ${student.lastName}`.slice(0, 25), ox + 4.5, oy + 22.5);

    doc.setFillColor(...primaryRgb);
    doc.roundedRect(ox + 4.5, oy + 24.5, 34, 4.6, 0.8, 0.8, 'F');
    doc.setTextColor(...primaryFgRgb);
    doc.setFontSize(6);
    doc.text(`ID: ${student.studentIdCode}`, ox + 6, oy + 27.6);

    doc.setTextColor(...textRgb);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.2);
    doc.text(`Class: ${className} (${student.classArm})`, ox + 4.5, oy + 34);
    if (cfg.showBoardingStatus) {
      doc.text(`Status: ${student.boardingStatus} · ${student.gender}`, ox + 4.5, oy + 38.5);
    }
    if (cfg.showEmergencyPhone) {
      doc.text(`Emergency: ${student.emergencyContactPhone}`, ox + 4.5, oy + 43);
    }
    if (cfg.showValidUntil) {
      doc.setFont('helvetica', 'bold');
      doc.text(`Valid: ${cfg.validUntilText}`.slice(0, 34), ox + 4.5, oy + 47.8);
    }

    doc.setDrawColor(...accentRgb);
    doc.setFillColor(241, 245, 249);
    doc.setLineWidth(0.5);
    doc.roundedRect(ox + 60, oy + 19, 21.5, 24.5, 1.5, 1.5, 'FD');
    if (!safeAddImage(doc, student.photoUrl, ox + 60.5, oy + 19.5, 20.5, 23.5)) {
      doc.setFontSize(9.5);
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(100, 116, 139);
      doc.text(`${student.firstName[0] || ''}${student.lastName[0] || ''}`.toUpperCase(), ox + 70.7, oy + 32.5, { align: 'center' });
    }
    doc.setFontSize(5);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(...primaryRgb);
    doc.text('VERIFIED STUDENT', ox + 70.7, oy + 47.5, { align: 'center' });
  } else {
    // Classic Institutional Crest (Landscape 86 x 54mm)
    doc.setFillColor(...primaryRgb);
    doc.rect(ox, oy, cardW, 14, 'F');
    doc.setFillColor(...accentRgb);
    doc.rect(ox, oy + 14, cardW, 1.1, 'F');

    let hx = ox + 4;
    if (headerLogoPng) {
      doc.setFillColor(255, 255, 255);
      doc.roundedRect(ox + 3, oy + 2, 10, 10, 1.2, 1.2, 'F');
      if (safeAddImage(doc, headerLogoPng, ox + 3.5, oy + 2.5, 9, 9)) hx = ox + 15;
    }

    doc.setTextColor(...primaryFgRgb);
    doc.setFontSize(7.5);
    doc.setFont('helvetica', 'bold');
    doc.text(school.name.slice(0, 28).toUpperCase(), hx, oy + 6.2);
    doc.setFontSize(5.7);
    doc.setFont('helvetica', 'normal');
    doc.text(`STUDENT IDENTITY CARD · ${school.schoolCode}`, hx, oy + 11);

    doc.setTextColor(...textRgb);
    doc.setFontSize(8.4);
    doc.setFont('helvetica', 'bold');
    doc.text(`${student.firstName} ${student.lastName}`.slice(0, 26), ox + 4, oy + 21.5);

    doc.setFontSize(6.6);
    doc.setFont('helvetica', 'normal');
    let cy = 27;
    doc.text(`ID: ${student.studentIdCode}`, ox + 4, oy + cy);
    cy += 4.6;
    doc.text(`Class: ${className} (${student.classArm})`, ox + 4, oy + cy);
    cy += 4.6;
    if (cfg.showBoardingStatus) {
      doc.text(`Status: ${student.boardingStatus} · ${student.gender}`, ox + 4, oy + cy);
      cy += 4.6;
    }
    if (cfg.showGuardianName) {
      doc.text(`Guardian: ${student.guardianName.slice(0, 22)}`, ox + 4, oy + cy);
      cy += 4.6;
    }
    if (cfg.showEmergencyPhone) {
      doc.text(`Emergency: ${student.emergencyContactPhone}`, ox + 4, oy + cy);
      cy += 4.6;
    }
    if (cfg.showValidUntil) {
      doc.setFont('helvetica', 'bold');
      doc.text(`Valid: ${cfg.validUntilText}`.slice(0, 32), ox + 4, oy + Math.min(cy, 49.5));
    }

    doc.setDrawColor(203, 213, 225);
    doc.setFillColor(241, 245, 249);
    doc.roundedRect(ox + 60.5, oy + 18, 21.5, 25, 1.5, 1.5, 'FD');
    if (!safeAddImage(doc, student.photoUrl, ox + 61, oy + 18.5, 20.5, 24)) {
      doc.setFontSize(9);
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(100, 116, 139);
      doc.text(`${student.firstName[0] || ''}${student.lastName[0] || ''}`.toUpperCase(), ox + 71.2, oy + 31.5, { align: 'center' });
    }
    doc.setFontSize(5.2);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(100, 116, 139);
    doc.text('AUTHORIZED ID', ox + 71.2, oy + 47.5, { align: 'center' });
  }

  // Outer hair-line border
  doc.setDrawColor(...primaryRgb);
  doc.setLineWidth(0.35);
  doc.roundedRect(ox, oy, cardW, cardH, 2.2, 2.2, 'S');
}

function drawStudentIdCardBack(
  doc: jsPDF,
  ox: number,
  oy: number,
  school: School,
  student: Student,
  watermarkPng: string | undefined
) {
  const tplId = getIdCardTemplateId(school);
  const cfg = getIdCardConfig(school);
  const primaryRgb = hexToRgb(cfg.primaryColor);
  const accentRgb = hexToRgb(cfg.accentColor);
  const surfaceRgb = hexToRgb(cfg.surfaceColor);
  const textRgb = hexToRgb(cfg.textColor);
  const primaryFgRgb = hexToRgb(getContrastTextColor(cfg.primaryColor));

  const isPortrait = tplId === 'modern_vertical';
  const cardW = isPortrait ? 54 : 86;
  const cardH = isPortrait ? 86 : 54;

  doc.setFillColor(...surfaceRgb);
  doc.roundedRect(ox, oy, cardW, cardH, 2.2, 2.2, 'F');

  if (cfg.showLogoWatermark && watermarkPng) {
    safeAddImage(doc, watermarkPng, ox + (cardW - 26) / 2, oy + (cardH - 26) / 2, 26, 26);
  }

  // Magnetic-style top institutional stripe
  doc.setFillColor(...primaryRgb);
  doc.rect(ox, oy + 3.2, cardW, 6.2, 'F');
  doc.setTextColor(...primaryFgRgb);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(5.6);
  doc.text(
    isPortrait ? 'VERIFICATION & RETURN' : `${school.name.slice(0, 32).toUpperCase()} · RETURN & TERMS`,
    ox + cardW / 2,
    oy + 7.2,
    { align: 'center' }
  );

  // Return & Terms Notice
  doc.setTextColor(...textRgb);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(5.5);
  const noticeLines = doc.splitTextToSize(cfg.backNoticeText, cardW - 8).slice(0, isPortrait ? 5 : 3);
  doc.text(noticeLines, ox + 4, oy + 14);

  const infoY = oy + (isPortrait ? 31 : 24.5);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(5.6);
  doc.setTextColor(...primaryRgb);
  doc.text('SCHOOL CONTACT', ox + 4, infoY);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(...textRgb);
  doc.setFontSize(5.4);
  doc.text(`${school.address || school.town}, ${school.country}`.slice(0, isPortrait ? 30 : 48), ox + 4, infoY + 3.8);
  doc.text(`Tel: ${school.phone} · ${school.email}`.slice(0, isPortrait ? 30 : 48), ox + 4, infoY + 7.4);

  // Scannable Code-39 Barcode Block
  if (cfg.showQrBarcode) {
    const barY = isPortrait ? oy + 46 : oy + 34.5;
    const barW = cardW - 10;
    const barH = isPortrait ? 11 : 7.5;
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.2);
    doc.roundedRect(ox + 4, barY - 1, barW + 2, barH + 5, 1, 1, 'FD');
    drawCode39PdfBarcode(doc, student.studentIdCode, ox + 5.5, barY, barW - 1, barH, [15, 23, 42]);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(5);
    doc.setTextColor(51, 65, 85);
    doc.text(student.studentIdCode, ox + cardW / 2, barY + barH + 2.8, { align: 'center' });
  }

  // Authorized Signature & Issue Stamp
  const sigY = oy + cardH - 8.5;
  doc.setDrawColor(...textRgb);
  doc.setLineWidth(0.25);
  doc.line(ox + 4, sigY, ox + (isPortrait ? 32 : 42), sigY);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(5.2);
  doc.setTextColor(...textRgb);
  doc.text(school.headteacherName.slice(0, 26), ox + 4, sigY + 3);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(4.7);
  doc.text(cfg.signatureTitle, ox + 4, sigY + 5.7);

  if (!isPortrait) {
    doc.setFontSize(4.8);
    doc.setTextColor(100, 116, 139);
    doc.text(`Issued: ${student.admissionDate || new Date().toISOString().slice(0, 10)}`, ox + cardW - 4, sigY + 3, { align: 'right' });
    doc.text(`Code: ${school.schoolCode}`, ox + cardW - 4, sigY + 5.7, { align: 'right' });
  }

  doc.setFillColor(...accentRgb);
  doc.rect(ox, oy + cardH - 1.5, cardW, 1.5, 'F');
  doc.setDrawColor(...primaryRgb);
  doc.setLineWidth(0.35);
  doc.roundedRect(ox, oy, cardW, cardH, 2.2, 2.2, 'S');
}

export async function downloadStudentIdCardPdf(
  school: School,
  student: Student,
  className: string,
  options?: { layout?: 'cr80_duplex' | 'a4_fold_sheet' }
): Promise<void> {
  const tplId = getIdCardTemplateId(school);
  const cfg = getIdCardConfig(school);
  const layout = options?.layout || 'cr80_duplex';
  const isPortrait = tplId === 'modern_vertical';

  const [headerLogoPng, watermarkPng] = await Promise.all([
    rasterizeLogoToPng(school.logoUrl, { opacity: 1, size: 256 }),
    cfg.showLogoWatermark ? rasterizeLogoToPng(school.logoUrl, { opacity: 0.08, size: 512 }) : Promise.resolve(undefined),
  ]);

  if (layout === 'a4_fold_sheet') {
    const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.setTextColor(15, 23, 42);
    doc.text(`${school.name} — PRINTABLE STUDENT ID CARD (FRONT & BACK)`, 105, 18, { align: 'center' });
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(71, 85, 105);
    doc.text(
      `Student: ${student.firstName} ${student.lastName} (${student.studentIdCode}) · Cut along outer borders, fold along center line & laminate.`,
      105,
      24,
      { align: 'center' }
    );

    const cardW = isPortrait ? 54 : 86;
    const cardH = isPortrait ? 86 : 54;

    if (isPortrait) {
      const startX = (210 - cardW * 2 - 10) / 2;
      const topY = 42;
      doc.setFontSize(7.5);
      doc.text('FRONT SIDE', startX + cardW / 2, topY - 3, { align: 'center' });
      doc.text('BACK SIDE', startX + cardW + 10 + cardW / 2, topY - 3, { align: 'center' });
      drawStudentIdCardFront(doc, startX, topY, school, student, className, headerLogoPng, watermarkPng);
      drawStudentIdCardBack(doc, startX + cardW + 10, topY, school, student, watermarkPng);
      doc.setDrawColor(148, 163, 184);
      doc.setLineDashPattern([1.5, 1.5], 0);
      doc.line(startX + cardW + 5, topY - 4, startX + cardW + 5, topY + cardH + 4);
    } else {
      const startX = (210 - cardW * 2 - 8) / 2;
      const topY = 42;
      doc.setFontSize(7.5);
      doc.text('FRONT SIDE', startX + cardW / 2, topY - 3, { align: 'center' });
      doc.text('BACK SIDE', startX + cardW + 8 + cardW / 2, topY - 3, { align: 'center' });
      drawStudentIdCardFront(doc, startX, topY, school, student, className, headerLogoPng, watermarkPng);
      drawStudentIdCardBack(doc, startX + cardW + 8, topY, school, student, watermarkPng);
      doc.setDrawColor(148, 163, 184);
      doc.setLineDashPattern([1.5, 1.5], 0);
      doc.line(startX + cardW + 4, topY - 4, startX + cardW + 4, topY + cardH + 4);
    }

    doc.save(`IDCard_${student.studentIdCode}_Printable_A4.pdf`);
    return;
  }

  // Standard 2-Page Duplex CR80 PDF (Page 1 = Front, Page 2 = Back)
  const doc = new jsPDF({
    orientation: isPortrait ? 'portrait' : 'landscape',
    unit: 'mm',
    format: [86, 54],
  });
  drawStudentIdCardFront(doc, 0, 0, school, student, className, headerLogoPng, watermarkPng);
  doc.addPage([86, 54], isPortrait ? 'portrait' : 'landscape');
  drawStudentIdCardBack(doc, 0, 0, school, student, watermarkPng);

  doc.save(`IDCard_${student.studentIdCode}_FrontBack.pdf`);
}

// ============================================================================
// SAMPLE FINANCIAL PDF GENERATOR (FOR TEMPLATE STUDIO TESTING)
// ============================================================================

export async function downloadSampleFinancialPdf(school: School): Promise<void> {
  const sampleInvoice: Invoice = {
    id: 'sample_inv',
    schoolId: school.id,
    invoiceNumber: 'INV-SAMPLE-001',
    studentId: 'sample_stu',
    academicYearId: 'ay1',
    termId: 't1',
    items: [
      { label: 'Term Tuition Fee', amount: 1850 },
      { label: 'ICT & Science Lab Levy', amount: 250 },
      { label: 'PTA & Development Dues', amount: 150 },
    ],
    subtotal: 2250,
    discount: 100,
    scholarship: 0,
    totalAmount: 2150,
    paidAmount: 1500,
    balance: 650,
    status: 'partial',
    dueDate: new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10),
    createdAt: new Date().toISOString(),
  };
  const sampleStu: Student = {
    id: 'sample_stu',
    schoolId: school.id,
    studentIdCode: `${school.schoolCode}-2026-001`,
    firstName: 'Ama',
    lastName: 'Mensah',
    dateOfBirth: '2012-05-14',
    gender: 'Female',
    nationality: 'Ghanaian',
    address: school.town || 'Accra',
    admissionDate: '2025-09-01',
    classId: 'cls1',
    classArm: 'A',
    boardingStatus: 'Day',
    studentCategory: 'Regular',
    status: 'active',
    guardianName: 'Kwame Mensah',
    guardianPhone: '0240000000',
    guardianRelationship: 'Father',
    emergencyContactName: 'Kwame Mensah',
    emergencyContactPhone: '0240000000',
    academicHistory: [],
    createdAt: '',
  };
  await downloadInvoicePdf(school, sampleInvoice, sampleStu);
}

export async function downloadSampleReceiptPdf(school: School) {
  const samplePayment: PaymentRecord = {
    id: 'sample_pay',
    schoolId: school.id,
    invoiceId: 'INV-2026-001',
    studentId: 'sample_stu',
    amount: 1500,
    method: 'MTN Mobile Money',
    reference: `RCP-${school.schoolCode}-2026-084`,
    status: 'verified',
    idempotencyKey: 'sample_key_001',
    receivedBy: school.headteacherName || 'School Bursar',
    paidAt: new Date().toISOString(),
  };
  const sampleInvoice: Invoice = {
    id: 'INV-2026-001',
    schoolId: school.id,
    studentId: 'sample_stu',
    academicYearId: 'ay1',
    termId: 't1',
    invoiceNumber: 'INV-2026-001',
    items: [{ label: 'Term Tuition & Levies', amount: 2150 }],
    subtotal: 2150,
    discount: 0,
    scholarship: 0,
    totalAmount: 2150,
    paidAmount: 1500,
    balance: 650,
    status: 'partial',
    dueDate: new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10),
    createdAt: new Date().toISOString(),
  };
  const sampleStu: Student = {
    id: 'sample_stu',
    schoolId: school.id,
    studentIdCode: `${school.schoolCode}-2026-001`,
    firstName: 'Ama',
    lastName: 'Mensah',
    dateOfBirth: '2012-05-14',
    gender: 'Female',
    nationality: 'Ghanaian',
    address: school.town || 'Accra',
    admissionDate: '2025-09-01',
    classId: 'cls1',
    classArm: 'A',
    boardingStatus: 'Day',
    studentCategory: 'Regular',
    status: 'active',
    guardianName: 'Kwame Mensah',
    guardianPhone: '0240000000',
    guardianRelationship: 'Father',
    emergencyContactName: 'Kwame Mensah',
    emergencyContactPhone: '0240000000',
    academicHistory: [],
    createdAt: '',
  };
  await downloadReceiptPdf(school, samplePayment, sampleInvoice, sampleStu);
}

export async function downloadSampleStatementPdf(school: School) {
  const cfg = getFinancialConfig(school);
  await downloadFinancialStatementPdf(
    school,
    cfg.statementTitleText || 'FINANCIAL REPORT SHEET',
    ['Student ID', 'Student Name', 'Class', 'Billed', 'Paid', 'Balance'],
    [
      [`${school.schoolCode}-2026-001`, 'Ama Mensah', 'Basic 6 (A)', formatMoney(2150, school.currency), formatMoney(1500, school.currency), formatMoney(650, school.currency)],
      [`${school.schoolCode}-2026-002`, 'Kofi Boateng', 'Basic 6 (A)', formatMoney(2150, school.currency), formatMoney(2150, school.currency), formatMoney(0, school.currency)],
      [`${school.schoolCode}-2026-003`, 'Abena Osei', 'Basic 5 (B)', formatMoney(1950, school.currency), formatMoney(1200, school.currency), formatMoney(750, school.currency)],
    ]
  );
}

// ============================================================================
// ADMISSION LETTER & BROADSHEET PDFs
// ============================================================================

export async function downloadAdmissionLetterPdf(school: School, student: Student, className: string) {
  const doc = new jsPDF();
  const { startY, primaryRgb, primaryFgRgb: _fg, watermarkPng } = await renderFinancialMasthead(
    doc,
    school,
    'OFFICIAL ADMISSION LETTER',
    student.studentIdCode
  );

  if (student.photoUrl) {
    doc.setDrawColor(203, 213, 225);
    doc.rect(170, startY, 26, 28);
    safeAddImage(doc, student.photoUrl, 170.5, startY + 0.5, 25, 27);
  }

  doc.setFontSize(10.5);
  doc.setTextColor(15, 23, 42);
  doc.text(`Date: ${formatDate(student.admissionDate)}`, 14, startY + 6);
  doc.text(`Admission Number: ${student.studentIdCode}`, 14, startY + 13);
  doc.setFont('helvetica', 'bold');
  doc.text(`Dear ${student.guardianName},`, 14, startY + 24);

  doc.setFont('helvetica', 'normal');
  const paragraph = `We are pleased to inform you that ${student.firstName} ${student.lastName} has been offered admission to ${school.name} into ${className} (${student.classArm}) as a ${student.boardingStatus} student for the current academic session.`;
  doc.text(doc.splitTextToSize(paragraph, 180), 14, startY + 34);

  doc.text(
    doc.splitTextToSize(
      `Please complete fee settlement using reference ${student.studentIdCode} via the Parent Portal or Bursar's office before school reopens.`,
      180
    ),
    14,
    startY + 56
  );

  doc.setFont('helvetica', 'bold');
  doc.text(school.headteacherName, 14, startY + 88);
  doc.setFont('helvetica', 'normal');
  doc.text(`Headteacher / Principal, ${school.name}`, 14, startY + 94);

  drawDocumentWatermark(doc, school, watermarkPng, 210, 155, 95, primaryRgb, 0.06);
  doc.save(`AdmissionLetter_${student.studentIdCode}.pdf`);
}

export async function downloadBroadsheetPdf(
  school: School,
  title: string,
  headers: string[],
  rows: string[][]
) {
  const doc = new jsPDF({ orientation: 'landscape' });
  const { startY, primaryRgb, primaryFgRgb } = await renderFinancialMasthead(doc, school, title);
  runCediAutoTable(doc, {
    startY,
    head: [headers],
    body: rows,
    headStyles: { fillColor: primaryRgb, textColor: primaryFgRgb, fontSize: 8 },
    styles: { fontSize: 7.5 },
  });
  doc.save(`${title.replace(/\s+/g, '_')}.pdf`);
}
