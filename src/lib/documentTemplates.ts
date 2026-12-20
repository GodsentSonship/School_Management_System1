import type {
  FinancialTemplateConfig,
  FinancialTemplateId,
  IdCardTemplateConfig,
  IdCardTemplateId,
  ReportCardTemplateConfig,
  ReportCardTemplateId,
  School,
} from '../types/edugap';
import { sanitizeHexColor } from './reportCardTheme';

export const ID_CARD_TEMPLATES: {
  id: IdCardTemplateId;
  name: string;
  orientation: 'landscape' | 'portrait';
  description: string;
}[] = [
  {
    id: 'classic_crest',
    name: 'Classic Institutional Crest',
    orientation: 'landscape',
    description: 'Horizontal CR80 pass with rich school header banner, side passport photo & full emergency strip.',
  },
  {
    id: 'modern_vertical',
    name: 'Modern Portrait Lanyard',
    orientation: 'portrait',
    description: 'Vertical CR80 badge tailored for neck lanyards with curved top banner & centered portrait.',
  },
  {
    id: 'editorial_minimal',
    name: 'Minimal Accent Stripe',
    orientation: 'landscape',
    description: 'Clean white architectural pass with bold vertical edge bar, crisp typography & watermark.',
  },
  {
    id: 'executive_dark',
    name: 'Executive Gold Frame',
    orientation: 'landscape',
    description: 'Deep executive header & metallic gold framing with high-contrast credentials block.',
  },
];

export const ID_CARD_COLOR_PRESETS: {
  id: string;
  name: string;
  primaryColor: string;
  accentColor: string;
  surfaceColor: string;
  textColor: string;
}[] = [
  {
    id: 'emerald_gold',
    name: 'Heritage Emerald & Gold',
    primaryColor: '#064E3B',
    accentColor: '#D97706',
    surfaceColor: '#FFFFFF',
    textColor: '#0F172A',
  },
  {
    id: 'oxford_navy',
    name: 'Oxford Navy & Sky',
    primaryColor: '#1E3A8A',
    accentColor: '#0284C7',
    surfaceColor: '#F8FAFC',
    textColor: '#0F172A',
  },
  {
    id: 'crimson_amber',
    name: 'Royal Crimson & Amber',
    primaryColor: '#881337',
    accentColor: '#F59E0B',
    surfaceColor: '#FFFDF9',
    textColor: '#1E1B2E',
  },
  {
    id: 'obsidian_gold',
    name: 'Executive Obsidian & Gold',
    primaryColor: '#111827',
    accentColor: '#CA8A04',
    surfaceColor: '#F9FAFB',
    textColor: '#111827',
  },
];

export const REPORT_CARD_TEMPLATES: {
  id: ReportCardTemplateId;
  name: string;
  description: string;
}[] = [
  {
    id: 'pill_grid',
    name: 'Rounded Pill Matrix',
    description: 'Soft rounded subject boxes with separate attendance & remarks panels and logo watermark.',
  },
  {
    id: 'classic_ruled',
    name: 'Classic Ruled Transcript',
    description: 'Formal full-bordered institutional ledger table with double header rule & signature seals.',
  },
  {
    id: 'modern_executive',
    name: 'Executive Performance Card',
    description: 'Split student summary KPI banner with visual score bars, attendance gauge & remarks panel.',
  },
  {
    id: 'compact_transcript',
    name: 'Compact SHS / JHS Ledger',
    description: 'High-density academic transcript sheet tailored for large multi-subject exam broadsheets.',
  },
];

export const FINANCIAL_TEMPLATES: {
  id: FinancialTemplateId;
  name: string;
  description: string;
}[] = [
  {
    id: 'emerald_official',
    name: 'Official School Banner',
    description: 'Full-width color banner header with accent underline, striped ledger table & electronic seal.',
  },
  {
    id: 'corporate_blue',
    name: 'Corporate Bursar Masthead',
    description: 'Clean white masthead with left crest, boxed balance summary cards & structured audit lines.',
  },
  {
    id: 'minimal_monochrome',
    name: 'Laser-Ready Monochrome',
    description: 'High-contrast ink-saving black & slate financial statement ideal for dot-matrix or office printers.',
  },
  {
    id: 'bordered_voucher',
    name: 'Institutional Cash Voucher',
    description: 'Double-framed official voucher border with dedicated Bursar, Cashier & Payer signature lines.',
  },
];

export const FINANCIAL_COLOR_PRESETS: {
  id: string;
  name: string;
  primaryColor: string;
  accentColor: string;
  surfaceColor: string;
  textColor: string;
}[] = [
  {
    id: 'emerald_gold',
    name: 'Emerald & Amber',
    primaryColor: '#064E3B',
    accentColor: '#D97706',
    surfaceColor: '#FFFFFF',
    textColor: '#0F172A',
  },
  {
    id: 'corporate_navy',
    name: 'Corporate Navy',
    primaryColor: '#0F2952',
    accentColor: '#2563EB',
    surfaceColor: '#FFFFFF',
    textColor: '#0F172A',
  },
  {
    id: 'monochrome_ink',
    name: 'Ink Monochrome',
    primaryColor: '#1E293B',
    accentColor: '#64748B',
    surfaceColor: '#FFFFFF',
    textColor: '#0F172A',
  },
  {
    id: 'maroon_gold',
    name: 'Heritage Maroon',
    primaryColor: '#7F1D1D',
    accentColor: '#D97706',
    surfaceColor: '#FFFDFB',
    textColor: '#1E1B18',
  },
  {
    id: 'teal_ivory',
    name: 'Teal & Ivory',
    primaryColor: '#115E59',
    accentColor: '#0D9488',
    surfaceColor: '#F8FAFC',
    textColor: '#0F172A',
  },
  {
    id: 'royal_indigo',
    name: 'Royal Indigo',
    primaryColor: '#312E81',
    accentColor: '#E11D48',
    surfaceColor: '#FFFFFF',
    textColor: '#111827',
  },
];

export function getIdCardTemplateId(school?: Partial<School> | null): IdCardTemplateId {
  return school?.idCardTemplate || 'classic_crest';
}

export function getIdCardConfig(school?: Partial<School> | null): IdCardTemplateConfig {
  const cfg = school?.idCardConfig || {};
  const defaultPrimary = school?.primaryColor || '#064E3B';
  const defaultAccent = school?.accentColor || '#D97706';
  const year = new Date().getFullYear();
  return {
    primaryColor: sanitizeHexColor(cfg.primaryColor, sanitizeHexColor(defaultPrimary, '#064E3B')),
    accentColor: sanitizeHexColor(cfg.accentColor, sanitizeHexColor(defaultAccent, '#D97706')),
    surfaceColor: sanitizeHexColor(cfg.surfaceColor, '#FFFFFF'),
    textColor: sanitizeHexColor(cfg.textColor, '#0F172A'),
    showLogoWatermark: cfg.showLogoWatermark ?? true,
    showQrBarcode: cfg.showQrBarcode ?? true,
    showEmergencyPhone: cfg.showEmergencyPhone ?? true,
    showGuardianName: cfg.showGuardianName ?? true,
    showBoardingStatus: cfg.showBoardingStatus ?? true,
    showValidUntil: cfg.showValidUntil ?? true,
    validUntilText: cfg.validUntilText?.trim() || `${year}/${year + 1} Session`,
    backNoticeText:
      cfg.backNoticeText?.trim() ||
      'This card remains the property of the school. Carry visibly on campus at all times. If found, please return immediately to the School Administration Office or call the official school telephone.',
    signatureTitle: cfg.signatureTitle?.trim() || 'Headteacher / Principal',
    mottoText: cfg.mottoText?.trim() || 'Discipline, Integrity & Excellence',
  };
}

export function getReportCardTemplateId(school?: Partial<School> | null): ReportCardTemplateId {
  return school?.reportCardTemplate || 'pill_grid';
}

export function getReportCardConfig(school?: Partial<School> | null): ReportCardTemplateConfig {
  const cfg = school?.reportCardConfig || {};
  return {
    titleText: cfg.titleText?.trim() || 'REPORT CARD',
    watermarkOpacity:
      typeof cfg.watermarkOpacity === 'number' && cfg.watermarkOpacity >= 0.03 && cfg.watermarkOpacity <= 0.25
        ? cfg.watermarkOpacity
        : 0.09,
    showLogoWatermark: cfg.showLogoWatermark ?? true,
    showGradingScale: cfg.showGradingScale ?? true,
    showAttendanceBreakdown: cfg.showAttendanceBreakdown ?? true,
    showClassPosition: cfg.showClassPosition ?? true,
    showSubjectRemarks: cfg.showSubjectRemarks ?? true,
    showNextTermDate: cfg.showNextTermDate ?? true,
    showFeeSchedule: cfg.showFeeSchedule ?? true,
    footerMotto: cfg.footerMotto?.trim() || '',
    classTeacherSignatureLabel: cfg.classTeacherSignatureLabel?.trim() || 'Class Teacher Signature',
    headteacherSignatureLabel: cfg.headteacherSignatureLabel?.trim() || 'Headteacher Signature',
  };
}

export function getFinancialTemplateId(school?: Partial<School> | null): FinancialTemplateId {
  return school?.financialTemplate || 'emerald_official';
}

export function getFinancialConfig(school?: Partial<School> | null): FinancialTemplateConfig {
  const cfg = school?.financialConfig || {};
  const defaultPrimary = school?.primaryColor || '#064E3B';
  const defaultAccent = school?.accentColor || '#D97706';
  const momoLine = school?.momoMerchantCode ? `MoMo Merchant: ${school.momoMerchantCode}` : '';
  return {
    primaryColor: sanitizeHexColor(cfg.primaryColor, sanitizeHexColor(defaultPrimary, '#064E3B')),
    accentColor: sanitizeHexColor(cfg.accentColor, sanitizeHexColor(defaultAccent, '#D97706')),
    surfaceColor: sanitizeHexColor(cfg.surfaceColor, '#FFFFFF'),
    textColor: sanitizeHexColor(cfg.textColor, '#0F172A'),
    watermarkOpacity:
      typeof cfg.watermarkOpacity === 'number' && cfg.watermarkOpacity >= 0.03 && cfg.watermarkOpacity <= 0.22
        ? cfg.watermarkOpacity
        : 0.07,
    receiptTitleText: cfg.receiptTitleText?.trim() || 'OFFICIAL PAYMENT RECEIPT',
    statementTitleText: cfg.statementTitleText?.trim() || 'FINANCIAL REPORT SHEET',
    headerLayout: cfg.headerLayout === 'centered' ? 'centered' : 'split',
    tableStyle: cfg.tableStyle === 'grid' || cfg.tableStyle === 'bordered' ? cfg.tableStyle : 'striped',
    showLogoWatermark: cfg.showLogoWatermark ?? true,
    showSignatureBlocks: cfg.showSignatureBlocks ?? true,
    showPaymentInstructions: cfg.showPaymentInstructions ?? true,
    showOfficialStamp: cfg.showOfficialStamp ?? true,
    paymentInstructionsText:
      cfg.paymentInstructionsText?.trim() ||
      [
        'Payable via Bank Transfer, Paystack, Hubtel, or Mobile Money.',
        momoLine,
        'Always quote your Student ID & Invoice Number on all deposits.',
      ]
        .filter(Boolean)
        .join(' '),
    bursarTitle: cfg.bursarTitle?.trim() || 'School Bursar / Accountant',
    receiverStampLabel: cfg.receiverStampLabel?.trim() || 'Authorized Stamp & Receiver',
    footerNote:
      cfg.footerNote?.trim() ||
      `Official institutional financial record issued by ${school?.name || 'School Administration'}.`,
  };
}

// Lightweight authentic Code-39 barcode encoder (returns bar/space widths 1=narrow, 2.4=wide)
const CODE39_MAP: Record<string, string> = {
  '0': 'nnnwwnwnn',
  '1': 'wnnwnnnnw',
  '2': 'nnwwnnnnw',
  '3': 'wnwwnnnnn',
  '4': 'nnnwwnnnw',
  '5': 'wnnwwnnnn',
  '6': 'nnwwwnnnn',
  '7': 'nnnwnnwnw',
  '8': 'wnnwnnwnn',
  '9': 'nnwwnnwnn',
  A: 'wnnnnwnnw',
  B: 'nnwnnwnnw',
  C: 'wnwnnwnnn',
  D: 'nnnnwwnnw',
  E: 'wnnnwwnnn',
  F: 'nnwnwwnnn',
  G: 'nnnnnwwnw',
  H: 'wnnnnwwnn',
  I: 'nnwnnwwnn',
  J: 'nnnnwwwnn',
  K: 'wnnnnnnww',
  L: 'nnwnnnnww',
  M: 'wnwnnnnwn',
  N: 'nnnnwnnww',
  O: 'wnnnwnnwn',
  P: 'nnwnwnnwn',
  Q: 'nnnnnnwww',
  R: 'wnnnnnwwn',
  S: 'nnwnnnwwn',
  T: 'nnnnwnwwn',
  U: 'wwnnnnnnw',
  V: 'nwwnnnnnw',
  W: 'wwwnnnnnn',
  X: 'nwnnwnnnw',
  Y: 'wwnnwnnnn',
  Z: 'nwwnwnnnn',
  '-': 'nwnnnnwnw',
  '.': 'wwnnnnwnn',
  ' ': 'nwwnnnwnn',
  '*': 'nwnnwnwnn',
  '/': 'nwnwnnnwn',
  '+': 'nwnnnwnwn',
};

export interface BarcodeBar {
  x: number;
  width: number;
}

export function buildCode39Bars(rawValue: string): { bars: BarcodeBar[]; totalWidth: number } {
  const clean = `*${String(rawValue || 'ID')
    .toUpperCase()
    .replace(/[^0-9A-Z\-.\s/+]/g, '-')
    .slice(0, 18)}*`;
  const bars: BarcodeBar[] = [];
  let cursor = 0;
  for (let c = 0; c < clean.length; c++) {
    const pattern = CODE39_MAP[clean[c]] || CODE39_MAP['-'];
    for (let i = 0; i < pattern.length; i++) {
      const w = pattern[i] === 'w' ? 2.4 : 1;
      if (i % 2 === 0) {
        bars.push({ x: cursor, width: w });
      }
      cursor += w;
    }
    cursor += 1.2; // inter-character gap
  }
  return { bars, totalWidth: cursor };
}
