import type {
  LandingCapabilityItem,
  LandingFaqItem,
  LandingPageContent,
  LandingPortalCardItem,
  LandingStatItem,
} from '../types/edugap';

export const DEFAULT_LANDING_PAGE_CONTENT: LandingPageContent = {
  // Hero Section
  heroTitle: 'EDUGAP School Management System',
  heroSubtitle: 'Growing Schools Together Through Academics, Finance & Community',
  heroTagline: 'G’GAP Business Enterprise · Every School, One Isolated Portal',
  heroImageUrl: '',
  heroLoginButtonLabel: 'Portal Login',
  heroRegisterButtonLabel: 'Register Your School',
  heroAboutButtonLabel: 'About EDUGAP',
  heroWhatsAppButtonLabel: 'WhatsApp Owner',

  // Ticker Strip
  tickerBadgeLabel: 'Latest Updates',
  tickerTrackAppLabel: 'Track Application',

  // Ecosystem Section
  ecosystemHeading: 'Our School Ecosystem',
  ecosystemSubtitle:
    'Active classrooms, fee administration, staff collaboration, and parent updates in one place.',
  ecosystemImageUrl: '',
  ecosystemEyebrow: 'Built for Modern Institutions',
  ecosystemCardTitle: 'Every department aligned around one accurate source of truth.',
  ecosystemCardBody:
    'From student admission forms and printable front-and-back ID cards to double-entry Cedis fee ledgers, vacation online classrooms, and parent progress dashboards, every registered institution runs cleanly in its own dedicated space.',
  ecosystemStats: [
    { value: '100%', label: 'Isolated tenant data per school' },
    { value: '6 Portals', label: 'Admin, Bursar, Teacher, Parent, Student & Owner' },
    { value: 'GH₵', label: 'Ghana Cedis billing, Mobile Money & payslips' },
    { value: 'PDF & SMS', label: 'Custom report cards, IDs & Sender ID alerts' },
  ],

  // Capabilities Section
  capabilitiesEyebrow: 'Core Capabilities',
  capabilitiesHeading: 'Complete administrative, academic, and financial operations.',
  capabilitiesButtonLabel: 'Request Custom Demo',
  capabilities: [
    {
      title: 'Students, Academics & Report Cards',
      description:
        'Admit students with passport photos, generate printable front-and-back ID cards, configure 100% assessment weights, approve broadsheets, and customize report card color themes with your school logo watermark.',
    },
    {
      title: 'Student Fees, Double-Entry Accounting & HR Payroll',
      description:
        'Generate term invoices, record partial or full payments (Cash, Bank, Mobile Money, Paystack, Hubtel), post balanced journal entries to your Chart of Accounts, download official Cedis receipts, and run monthly payroll with PDF payslips.',
    },
    {
      title: 'Bulk SMS, Staff Chat Room & Online Classrooms',
      description:
        'Dispatch bulk SMS to parents and staff using your school’s Sender ID, host vacation online classrooms with downloadable study materials and assignments, and collaborate in dedicated staff chat rooms.',
    },
    {
      title: 'Reopening Registration, Campus Logistics & Audit Logs',
      description:
        'Let returning students confirm reopening attendance before administrator deadlines, track library circulation, transport routes, boarding houses, clinic notes, and immutable school audit trails.',
    },
  ],

  // Dedicated Role Portals
  portalsEyebrow: 'Dedicated Workspaces',
  portalsHeading: 'Role-scoped portals for every school stakeholder.',
  portals: [
    {
      title: 'School Administrator & Proprietor',
      description:
        'Full control over your school tenant: branding, report/ID templates, staff onboarding, reopening deadlines, analytics, and instant role previews.',
    },
    {
      title: 'Accountant & Bursar',
      description:
        'Fee templates, student billing, Cedis PDF receipts, expense tracking, double-entry general ledger, and monthly payroll.',
    },
    {
      title: 'Teachers Portal',
      description:
        'Scoped strictly to assigned classes and subjects for mark entry, attendance, vacation online classrooms, file uploads, and assignments.',
    },
    {
      title: 'Parent Portal',
      description:
        'Track your ward’s progress charts, attendance, assignments, school book lists, fee balances, and message class teachers or administrators.',
    },
    {
      title: 'Student Portal',
      description:
        'Update personal profile details, register for school reopening before deadlines, access online lessons, timetables, grades, and ID cards.',
    },
    {
      title: 'Central Platform Owner',
      description:
        'Approve school applications, manage per-student and per-module subscription pricing rules, and broadcast platform announcements.',
    },
  ],

  // Pricing Section Header
  pricingEyebrow: 'Flexible Licensing',
  pricingHeading: 'Transparent packages & per-student pricing.',

  // Track Application Card
  trackAppEyebrow: 'Track Your School Application',
  trackAppHeading: 'Check School Registration Status',
  trackAppSubtitle:
    'Enter your Application Reference Number (e.g. APP-EDG-123456) to check Platform Owner approval and activation link delivery.',

  // About Section
  aboutEyebrow: 'About EDUGAP',
  aboutHeading: 'G’GAP Business Enterprise Desk',
  aboutBody:
    'EDUGAP is engineered by G’GAP Business Enterprise to give basic schools, high schools, technical institutes, and colleges complete administrative autonomy—keeping academic records, Cedis accounting, staff accounts, and family portals strictly isolated per institution.',
  aboutHoursLabel: 'Mon – Sat · Application review & school activation',
  aboutApplyButtonLabel: 'Apply for Your School',
  aboutQuoteButtonLabel: 'Request Setup / Quote',
  aboutWhatsAppButtonLabel: 'WhatsApp System Owner',

  // FAQ Section
  faqEyebrow: 'Frequently Asked Questions',
  faqHeading: 'Onboarding, Privacy & Multi-School Isolation',
  faqs: [
    {
      q: 'How does school approval work on EDUGAP?',
      a: 'Schools submit an application using Register Your School and receive a reference number (APP-EDG-...). Once the Platform Owner approves the school, its isolated tenant, unique School ID, and School Administrator activation link are issued automatically.',
    },
    {
      q: 'How do teachers and non-teaching staff join their school?',
      a: 'The School Administrator issues a personal sign-in link accompanied by a temporary password inside Staff & HR Management so verified teachers can sign in immediately and access only their assigned classes.',
    },
    {
      q: 'How do parents receive access to view their children?',
      a: 'Immediately upon admitting a student, EDUGAP links parent contacts and dispatches their Parent Portal access. Parents see their ward’s progress charts, teacher contact, assignments, book list, and fee records.',
    },
    {
      q: 'Can each school use its own branding, report templates, and Sender ID?',
      a: 'Yes. Each school uploads its official crest (applied as a background watermark on report cards and student IDs), selects custom report/ID color templates, and configures its SMS Sender ID.',
    },
  ],

  // Bottom Callout Band
  calloutHeading: 'Join EDUGAP Today',
  calloutBody:
    'Academics, fee accounting, and a school community that cares. There is a place for your institution here.',
  calloutRegisterButtonLabel: 'Register Your School',
  calloutLoginButtonLabel: 'Log In',

  // Footer Bar
  footerCopyrightLabel: 'EDUGAP · G’GAP Business Enterprise',
  footerPrivacyLabel: 'Privacy Policy',
  footerOwnerPortalLabel: 'Owner Portal',
};

/**
 * Only permit relative paths, http(s) URLs, or raster base64 data URIs.
 * Blocks javascript:, data:text/html, and data:image/svg+xml payloads.
 */
export function getSafeMediaUrl(raw: string | undefined, fallback: string): string {
  const val = String(raw || '').trim();
  if (!val) return fallback;
  if (val.startsWith('/') && !val.startsWith('//')) return val;
  if (/^data:image\/(png|jpeg|jpg|webp|gif);base64,[a-z0-9+/=]+$/i.test(val)) return val;
  try {
    const parsed = new URL(val);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') return parsed.toString();
  } catch {
    return fallback;
  }
  return fallback;
}

function pickStr(raw: unknown, fallback: string): string {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : fallback;
}

function mergeStats(raw: unknown, fallback: LandingStatItem[]): LandingStatItem[] {
  if (!Array.isArray(raw) || raw.length === 0) return fallback;
  return fallback.map((def, idx) => {
    const item = raw[idx] as Partial<LandingStatItem> | undefined;
    return {
      value: pickStr(item?.value, def.value),
      label: pickStr(item?.label, def.label),
    };
  });
}

function mergeCapabilities(
  raw: unknown,
  fallback: LandingCapabilityItem[]
): LandingCapabilityItem[] {
  if (!Array.isArray(raw) || raw.length === 0) return fallback;
  return fallback.map((def, idx) => {
    const item = raw[idx] as Partial<LandingCapabilityItem> | undefined;
    return {
      title: pickStr(item?.title, def.title),
      description: pickStr(item?.description, def.description),
    };
  });
}

function mergePortals(raw: unknown, fallback: LandingPortalCardItem[]): LandingPortalCardItem[] {
  if (!Array.isArray(raw) || raw.length === 0) return fallback;
  return fallback.map((def, idx) => {
    const item = raw[idx] as Partial<LandingPortalCardItem> | undefined;
    return {
      title: pickStr(item?.title, def.title),
      description: pickStr(item?.description, def.description),
    };
  });
}

function mergeFaqs(raw: unknown, fallback: LandingFaqItem[]): LandingFaqItem[] {
  if (!Array.isArray(raw)) return fallback;
  const cleaned = raw
    .map((entry) => {
      const item = entry as Partial<LandingFaqItem> | undefined;
      const q = typeof item?.q === 'string' ? item.q.trim() : '';
      const a = typeof item?.a === 'string' ? item.a.trim() : '';
      return q && a ? { q, a } : null;
    })
    .filter((x): x is LandingFaqItem => x !== null);
  return cleaned.length > 0 ? cleaned : fallback;
}

export function mergeLandingContent(
  raw?: Partial<LandingPageContent> | null
): LandingPageContent {
  const src = raw && typeof raw === 'object' ? raw : {};
  const d = DEFAULT_LANDING_PAGE_CONTENT;
  return {
    heroTitle: pickStr(src.heroTitle, d.heroTitle),
    heroSubtitle: pickStr(src.heroSubtitle, d.heroSubtitle),
    heroTagline: pickStr(src.heroTagline, d.heroTagline),
    heroImageUrl: typeof src.heroImageUrl === 'string' ? src.heroImageUrl.trim() : '',
    heroLoginButtonLabel: pickStr(src.heroLoginButtonLabel, d.heroLoginButtonLabel),
    heroRegisterButtonLabel: pickStr(src.heroRegisterButtonLabel, d.heroRegisterButtonLabel),
    heroAboutButtonLabel: pickStr(src.heroAboutButtonLabel, d.heroAboutButtonLabel),
    heroWhatsAppButtonLabel: pickStr(src.heroWhatsAppButtonLabel, d.heroWhatsAppButtonLabel),

    tickerBadgeLabel: pickStr(src.tickerBadgeLabel, d.tickerBadgeLabel),
    tickerTrackAppLabel: pickStr(src.tickerTrackAppLabel, d.tickerTrackAppLabel),

    ecosystemHeading: pickStr(src.ecosystemHeading, d.ecosystemHeading),
    ecosystemSubtitle: pickStr(src.ecosystemSubtitle, d.ecosystemSubtitle),
    ecosystemImageUrl:
      typeof src.ecosystemImageUrl === 'string' ? src.ecosystemImageUrl.trim() : '',
    ecosystemEyebrow: pickStr(src.ecosystemEyebrow, d.ecosystemEyebrow),
    ecosystemCardTitle: pickStr(src.ecosystemCardTitle, d.ecosystemCardTitle),
    ecosystemCardBody: pickStr(src.ecosystemCardBody, d.ecosystemCardBody),
    ecosystemStats: mergeStats(src.ecosystemStats, d.ecosystemStats),

    capabilitiesEyebrow: pickStr(src.capabilitiesEyebrow, d.capabilitiesEyebrow),
    capabilitiesHeading: pickStr(src.capabilitiesHeading, d.capabilitiesHeading),
    capabilitiesButtonLabel: pickStr(src.capabilitiesButtonLabel, d.capabilitiesButtonLabel),
    capabilities: mergeCapabilities(src.capabilities, d.capabilities),

    portalsEyebrow: pickStr(src.portalsEyebrow, d.portalsEyebrow),
    portalsHeading: pickStr(src.portalsHeading, d.portalsHeading),
    portals: mergePortals(src.portals, d.portals),

    pricingEyebrow: pickStr(src.pricingEyebrow, d.pricingEyebrow),
    pricingHeading: pickStr(src.pricingHeading, d.pricingHeading),

    trackAppEyebrow: pickStr(src.trackAppEyebrow, d.trackAppEyebrow),
    trackAppHeading: pickStr(src.trackAppHeading, d.trackAppHeading),
    trackAppSubtitle: pickStr(src.trackAppSubtitle, d.trackAppSubtitle),

    aboutEyebrow: pickStr(src.aboutEyebrow, d.aboutEyebrow),
    aboutHeading: pickStr(src.aboutHeading, d.aboutHeading),
    aboutBody: pickStr(src.aboutBody, d.aboutBody),
    aboutHoursLabel: pickStr(src.aboutHoursLabel, d.aboutHoursLabel),
    aboutApplyButtonLabel: pickStr(src.aboutApplyButtonLabel, d.aboutApplyButtonLabel),
    aboutQuoteButtonLabel: pickStr(src.aboutQuoteButtonLabel, d.aboutQuoteButtonLabel),
    aboutWhatsAppButtonLabel: pickStr(src.aboutWhatsAppButtonLabel, d.aboutWhatsAppButtonLabel),

    faqEyebrow: pickStr(src.faqEyebrow, d.faqEyebrow),
    faqHeading: pickStr(src.faqHeading, d.faqHeading),
    faqs: mergeFaqs(src.faqs, d.faqs),

    calloutHeading: pickStr(src.calloutHeading, d.calloutHeading),
    calloutBody: pickStr(src.calloutBody, d.calloutBody),
    calloutRegisterButtonLabel: pickStr(
      src.calloutRegisterButtonLabel,
      d.calloutRegisterButtonLabel
    ),
    calloutLoginButtonLabel: pickStr(src.calloutLoginButtonLabel, d.calloutLoginButtonLabel),

    footerCopyrightLabel: pickStr(src.footerCopyrightLabel, d.footerCopyrightLabel),
    footerPrivacyLabel: pickStr(src.footerPrivacyLabel, d.footerPrivacyLabel),
    footerOwnerPortalLabel: pickStr(src.footerOwnerPortalLabel, d.footerOwnerPortalLabel),
  };
}
