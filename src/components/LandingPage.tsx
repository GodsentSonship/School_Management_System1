import React, { useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Building2,
  Check,
  CheckCircle2,
  ChevronDown,
  Clock,
  CreditCard,
  FileSpreadsheet,
  Globe,
  GraduationCap,
  HelpCircle,
  ImagePlus,
  Lock,
  Mail,
  Megaphone,
  Menu,
  MessageCircle,
  MessageSquare,
  Moon,
  Phone,
  Search,
  ShieldCheck,
  Sun,
  Users,
  X,
} from 'lucide-react';
import { PrivacyPolicyConsent, PrivacyPolicyModal } from './PrivacyPolicyConsent';
import heroCampusImg from '../assets/images/hero_campus_ghana_1796312511595.jpg';
import classroomImg from '../assets/images/portal_classroom_learning_1796312511764.jpg';
import type {
  ApplicationPublicStatus,
  BillingCycle,
  ModuleKey,
  PlatformPricingRules,
  SchoolApplicationStatus,
  SchoolType,
  SubscriptionPlanConfig,
  SubscriptionPlanId,
} from '../types/edugap';
import type { PortalLoginRole } from './PortalAuthModal';
import {
  ALL_MODULES,
  calculateSchoolSubscriptionQuote,
  checkSchoolApplicationStatus,
  submitPatronageLead,
  submitSchoolApplication,
} from '../services/edugapService';
import { Button, Card, Input, Select, Textarea } from './ui/Primitives';
import { LocationCascadeFields, SearchableSelect } from './ui/SearchableSelect';
import { loadCountries, type CountryOption } from '../data/locations';
import { formatMoney, readAndCompressImageFile } from '../lib/utils';
import { resolveOwnerWhatsAppHref, WhatsAppButton, WhatsAppIcon } from '../lib/whatsapp';

interface LandingPageProps {
  plans: SubscriptionPlanConfig[];
  pricingRules: PlatformPricingRules;
  announcements?: { id: string; title: string; body: string; createdAt: string }[];
  isSignedIn: boolean;
  userEmail?: string | null;
  userName?: string | null;
  userUid?: string | null;
  pendingInviteId?: string;
  ownerAccountExists?: boolean;
  darkMode: boolean;
  patronageModalTrigger?: number;
  openApplyTrigger?: number;
  onToggleDark: () => void;
  onSignIn: (role?: PortalLoginRole) => void;
  onRequireRegistrationAuth?: () => void;
  onEnterWorkspace: () => void;
  onStartRegistration: (
    preselectedPlan?: SubscriptionPlanConfig['id'],
    opts?: { modules?: ModuleKey[]; studentCount?: number }
  ) => void;
}

export const LandingPage: React.FC<LandingPageProps> = ({
  plans,
  pricingRules,
  announcements = [],
  isSignedIn,
  userEmail,
  userName,
  userUid,
  pendingInviteId,
  ownerAccountExists = false,
  darkMode,
  patronageModalTrigger = 0,
  openApplyTrigger = 0,
  onToggleDark,
  onSignIn,
  onRequireRegistrationAuth,
  onEnterWorkspace,
  onStartRegistration,
}) => {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [privacyModalOpen, setPrivacyModalOpen] = useState(false);
  const ownerWhatsAppHref = resolveOwnerWhatsAppHref(
    pricingRules,
    'Hello EDUGAP System Owner, I would like to learn more about EDUGAP for my school.'
  );
  const [applyPolicyRead, setApplyPolicyRead] = useState(false);
  const [billingCycle, setBillingCycle] = useState<BillingCycle>('annual');
  const [calcStudents, setCalcStudents] = useState(200);
  const [calcModules, setCalcModules] = useState<ModuleKey[]>([
    'dashboard', 'students', 'parents', 'academics', 'examinations', 'fees', 'sms', 'attendance', 'reports', 'settings',
  ]);
  const [inquiryOpen, setInquiryOpen] = useState(false);
  const [inquirySubmitting, setInquirySubmitting] = useState(false);
  const [inquirySuccess, setInquirySuccess] = useState('');
  const [inquiryError, setInquiryError] = useState('');
  const [inquiryForm, setInquiryForm] = useState<{
    schoolName: string;
    schoolType: SchoolType;
    contactName: string;
    contactRole: string;
    email: string;
    phone: string;
    country: string;
    town: string;
    preferredPlan: SubscriptionPlanId;
    notes: string;
  }>({
    schoolName: '',
    schoolType: 'Primary School',
    contactName: '',
    contactRole: 'Proprietor / Headteacher',
    email: userEmail || '',
    phone: '',
    country: 'Ghana',
    town: '',
    preferredPlan: 'STANDARD',
    notes: '',
  });

  // Formal School Registration Application modal state
  const [applyOpen, setApplyOpen] = useState(false);
  const [applySubmitting, setApplySubmitting] = useState(false);
  const [applyError, setApplyError] = useState('');
  const [submittedRef, setSubmittedRef] = useState<{
    referenceNumber: string;
    schoolName: string;
    smsStatus: string;
    ownerEmailStatus?: string;
  } | null>(null);
  const [applyForm, setApplyForm] = useState({
    schoolName: '',
    logoUrl: '',
    schoolType: 'Basic School' as SchoolType,
    registrationNumber: '',
    country: 'Ghana',
    region: '',
    district: '',
    town: '',
    address: '',
    officialEmail: '',
    phone: '',
    headteacherName: '',
    proposedAdminName: '',
    proposedAdminEmail: '',
    proposedAdminPhone: '',
    studentCount: 250,
    staffCount: 18,
    additionalInfo: '',
    termsAccepted: false,
  });

  // Public Application Status Checker
  const [statusRefInput, setStatusRefInput] = useState('');
  const [statusChecking, setStatusChecking] = useState(false);
  const [statusResult, setStatusResult] = useState<ApplicationPublicStatus | null>(null);
  const [statusNotFound, setStatusNotFound] = useState(false);

  // Lazy-loaded world countries list for the Setup Quote Inquiry form
  const [worldCountries, setWorldCountries] = useState<CountryOption[]>([]);
  React.useEffect(() => {
    if (!inquiryOpen || worldCountries.length > 0) return;
    let active = true;
    loadCountries().then((list) => {
      if (active) setWorldCountries(list);
    });
    return () => {
      active = false;
    };
  }, [inquiryOpen, worldCountries.length]);

  const handleCheckStatus = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!statusRefInput.trim()) return;
    setStatusChecking(true);
    setStatusNotFound(false);
    setStatusResult(null);
    try {
      const res = await checkSchoolApplicationStatus(statusRefInput);
      if (res) {
        setStatusResult(res);
      } else {
        setStatusNotFound(true);
      }
    } finally {
      setStatusChecking(false);
    }
  };

  const handleApplyLogo = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const logoUrl = await readAndCompressImageFile(file, {
      maxSize: 384,
      quality: 0.85,
      preserveTransparency: true,
    });
    setApplyForm((prev) => ({ ...prev, logoUrl }));
    e.target.value = '';
  };

  const handleSubmitSchoolApplication = async (e: React.FormEvent) => {
    e.preventDefault();
    setApplyError('');
    if (!applyPolicyRead || !applyForm.termsAccepted) {
      setApplyError('Please read and accept the EDUGAP Privacy Policy and Terms & Conditions before submitting.');
      return;
    }
    setApplySubmitting(true);
    try {
      const res = await submitSchoolApplication({
        ...applyForm,
        studentCount: Number(applyForm.studentCount) || 0,
        staffCount: Number(applyForm.staffCount) || 0,
      });
      setSubmittedRef({
        referenceNumber: res.application.referenceNumber,
        schoolName: applyForm.schoolName.trim(),
        smsStatus: res.smsResult.status,
        ownerEmailStatus: res.ownerEmailResult?.status,
      });
      setStatusRefInput(res.application.referenceNumber);
    } catch (err) {
      setApplyError(err instanceof Error ? err.message : 'Unable to submit school application.');
    } finally {
      setApplySubmitting(false);
    }
  };

  React.useEffect(() => {
    if (patronageModalTrigger > 0) {
      setInquirySuccess('');
      setInquiryError('');
      setInquiryOpen(true);
    }
  }, [patronageModalTrigger]);

  React.useEffect(() => {
    if (userEmail && !inquiryForm.email) {
      setInquiryForm((prev) => ({ ...prev, email: userEmail }));
    }
    if (userEmail) {
      setApplyForm((prev) => ({
        ...prev,
        proposedAdminEmail: prev.proposedAdminEmail || userEmail,
        proposedAdminName: prev.proposedAdminName || userName || '',
      }));
    }
  }, [userEmail, userName]);

  React.useEffect(() => {
    if (openApplyTrigger > 0 && isSignedIn) {
      setApplyError('');
      setSubmittedRef(null);
      setMobileMenuOpen(false);
      setApplyOpen(true);
    }
  }, [openApplyTrigger, isSignedIn]);

  const openInquiryWithPlan = (planId: SubscriptionPlanId = 'CUSTOM') => {
    setInquirySuccess('');
    setInquiryError('');
    setInquiryForm((prev) => ({ ...prev, preferredPlan: planId }));
    setInquiryOpen(true);
  };

  const handleSubmitInquiry = async (e: React.FormEvent) => {
    e.preventDefault();
    setInquiryError('');
    setInquirySuccess('');
    if (inquiryForm.schoolName.trim().length < 2 || inquiryForm.contactName.trim().length < 2) {
      setInquiryError('Please enter your school name and contact person name.');
      return;
    }
    if (!inquiryForm.email.trim().includes('@') || inquiryForm.phone.trim().length < 6) {
      setInquiryError('Please provide a valid email address and phone/WhatsApp number.');
      return;
    }
    setInquirySubmitting(true);
    try {
      const selectedQuote = calculateSchoolSubscriptionQuote({
        plans,
        pricingRules,
        planId: inquiryForm.preferredPlan,
        billingCycle,
        studentCount: calcStudents,
        enabledModules: calcModules,
        pricingModelOverride: inquiryForm.preferredPlan === 'CUSTOM' ? 'per_student' : undefined,
      });
      await submitPatronageLead({
        schoolName: inquiryForm.schoolName,
        schoolType: inquiryForm.schoolType,
        contactName: inquiryForm.contactName,
        contactRole: inquiryForm.contactRole,
        email: inquiryForm.email,
        phone: inquiryForm.phone,
        country: inquiryForm.country,
        town: inquiryForm.town,
        estimatedStudents: calcStudents,
        preferredPlan: inquiryForm.preferredPlan,
        billingCycle,
        requestedModules: calcModules,
        estimatedQuoteGhs: selectedQuote.finalTotal,
        notes: inquiryForm.notes,
        submittedByUid: userUid || undefined,
      });
      setInquirySuccess(
        `Thank you! Your school patronage request for "${inquiryForm.schoolName.trim()}" has been sent directly to G’GAP Business Enterprise. Our system owner will reach out via ${inquiryForm.phone.trim()} / ${inquiryForm.email.trim()}.`
      );
      setInquiryForm((prev) => ({ ...prev, schoolName: '', contactName: '', phone: '', town: '', notes: '' }));
    } catch (err) {
      setInquiryError(err instanceof Error ? err.message : 'Unable to submit inquiry. Please try again.');
    } finally {
      setInquirySubmitting(false);
    }
  };

  const customQuote = calculateSchoolSubscriptionQuote({
    plans,
    pricingRules,
    planId: 'CUSTOM',
    billingCycle,
    studentCount: calcStudents,
    enabledModules: calcModules,
    pricingModelOverride: 'per_student',
  });

  if (applyOpen) {
    return (
      <div className="min-h-screen bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
        <header className="sticky top-0 z-40 border-b border-slate-200/90 bg-white/95 backdrop-blur dark:border-slate-800 dark:bg-slate-950/95">
          <div className="mx-auto flex max-w-5xl items-center justify-between gap-4 px-6 py-4">
            <button
              type="button"
              onClick={() => setApplyOpen(false)}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-800 hover:text-emerald-950 dark:text-emerald-400 dark:hover:text-emerald-300 cursor-pointer"
            >
              <ArrowLeft className="h-4 w-4" /> Back to EDUGAP Home
            </button>
            <span className="font-display text-lg font-extrabold tracking-tight text-emerald-900 dark:text-emerald-400">
              EDUGAP
            </span>
            <button
              type="button"
              onClick={onToggleDark}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-300 px-3 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-900 cursor-pointer"
            >
              {darkMode ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
              <span>{darkMode ? 'Light' : 'Dark'}</span>
            </button>
          </div>
        </header>

        <main className="mx-auto max-w-5xl px-6 py-8 space-y-6">
          <div className="border-b border-slate-200 pb-4 dark:border-slate-800 space-y-2">
            <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-950 dark:text-white">
              Register Your School on EDUGAP
            </h1>
            <p className="text-xs sm:text-sm text-slate-500">
              Submit your institution&apos;s official application for Platform Owner review. After approval, you will receive an SMS with a link bearing your school&apos;s name to sign in using your signup email and password.
            </p>
            {userEmail && (
              <div className="inline-flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200">
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                <span>
                  Signed in as <strong>{userName ? `${userName} (${userEmail})` : userEmail}</strong> — this account will be linked to your school upon approval.
                </span>
              </div>
            )}
          </div>

          {submittedRef ? (
            <Card className="p-8 sm:p-10 text-center space-y-5">
              <CheckCircle2 className="h-14 w-14 text-emerald-700 dark:text-emerald-400 mx-auto" />
              <h2 className="font-display text-2xl font-bold text-slate-950 dark:text-white">
                School Application Submitted!
              </h2>
              <p className="text-sm text-slate-600 dark:text-slate-300 max-w-lg mx-auto leading-relaxed">
                Your application for <strong>{submittedRef.schoolName}</strong> has been received and queued for Platform Owner review. Save your reference number below to track approval status:
              </p>
              <div className="inline-block rounded-xl border border-emerald-300 bg-emerald-50 px-8 py-4 font-mono text-xl font-bold text-emerald-950 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200">
                {submittedRef.referenceNumber}
              </div>
              <div className="text-xs text-slate-500 space-y-1">
                <p>
                  SMS confirmation status: <span className="font-mono">{submittedRef.smsStatus}</span>
                  {submittedRef.smsStatus !== 'delivered' && ' (Save your reference number above for status tracking)'}
                </p>
                {submittedRef.ownerEmailStatus && (
                  <p>
                    System Owner email alert: <span className="font-mono">{submittedRef.ownerEmailStatus}</span>
                    {submittedRef.ownerEmailStatus === 'sent'
                      ? ' — the platform owner has been notified for review.'
                      : ' — your application is saved and queued for review in the owner console.'}
                  </p>
                )}
              </div>
              <div className="flex flex-wrap justify-center gap-3 pt-2">
                <Button
                  variant="outline"
                  onClick={() => navigator.clipboard?.writeText(submittedRef.referenceNumber)}
                >
                  Copy Reference Number
                </Button>
                <Button onClick={() => setApplyOpen(false)}>
                  Return to EDUGAP Home
                </Button>
              </div>
            </Card>
          ) : (
            <form onSubmit={handleSubmitSchoolApplication} className="space-y-6 text-xs">
              {/* 01. School Identity & Crest */}
              <Card className="p-6 space-y-5">
                <div className="border-b border-slate-200 pb-3 dark:border-slate-800">
                  <h2 className="text-base font-bold text-slate-950 dark:text-white">01. Institution Identity &amp; Official Crest</h2>
                  <p className="text-xs text-slate-500">
                    School name, educational level classification, registration certificate reference, and crest/logo.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-5 rounded-xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-950/60">
                  <div className="flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900">
                    {applyForm.logoUrl ? (
                      <img src={applyForm.logoUrl} alt="School logo preview" className="h-full w-full object-contain p-1.5" />
                    ) : (
                      <Building2 className="h-8 w-8 text-slate-400" />
                    )}
                  </div>
                  <div className="space-y-1.5 flex-1 min-w-0 w-full sm:min-w-[220px]">
                    <div className="font-semibold text-slate-900 dark:text-white">Official School Logo / Crest (Optional)</div>
                    <p className="text-slate-500">
                      Used on your portal header, Student ID cards, terminal report cards (including watermark), and financial receipts.
                    </p>
                    <div className="flex items-center gap-2 pt-1">
                      <label className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 cursor-pointer">
                        <ImagePlus className="h-3.5 w-3.5" />
                        <span>{applyForm.logoUrl ? 'Change Logo' : 'Upload School Logo'}</span>
                        <input type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" className="hidden" onChange={handleApplyLogo} />
                      </label>
                      {applyForm.logoUrl && (
                        <Button type="button" size="sm" variant="ghost" onClick={() => setApplyForm({ ...applyForm, logoUrl: '' })}>
                          <X className="h-3.5 w-3.5" /> Remove Logo
                        </Button>
                      )}
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div className="sm:col-span-2">
                    <label className="block font-medium mb-1.5">Official School Name *</label>
                    <Input required placeholder="e.g. St. Theresa's Academy" value={applyForm.schoolName} onChange={(e) => setApplyForm({ ...applyForm, schoolName: e.target.value })} />
                  </div>
                  <div>
                    <label className="block font-medium mb-1.5">School Type / Level *</label>
                    <Select value={applyForm.schoolType} onChange={(e) => setApplyForm({ ...applyForm, schoolType: e.target.value as SchoolType })}>
                      <option value="Basic School">Basic School</option>
                      <option value="Nursery and Kindergarten">Nursery and Kindergarten</option>
                      <option value="Primary School">Primary School</option>
                      <option value="Junior High School">Junior High School (JHS)</option>
                      <option value="Senior High School">Senior High School (SHS)</option>
                      <option value="Technical and Vocational">Technical / Vocational</option>
                      <option value="College and University">Tertiary / College</option>
                      <option value="Other">Other</option>
                    </Select>
                  </div>
                  <div className="sm:col-span-3">
                    <label className="block font-medium mb-1.5">GES / Ministry / Business Registration Number (Optional)</label>
                    <Input placeholder="e.g. GES-GR-2026-0842 or Registrar General Reg. No." value={applyForm.registrationNumber} onChange={(e) => setApplyForm({ ...applyForm, registrationNumber: e.target.value })} />
                  </div>
                </div>
              </Card>

              {/* 02. Location & Contact Channels */}
              <Card className="p-6 space-y-4">
                <div className="border-b border-slate-200 pb-3 dark:border-slate-800">
                  <h2 className="text-base font-bold text-slate-950 dark:text-white">02. Campus Location &amp; Official Contacts</h2>
                  <p className="text-xs text-slate-500">
                    Physical campus address and primary contact numbers/emails printed on official school correspondence.
                  </p>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <LocationCascadeFields
                    country={applyForm.country}
                    region={applyForm.region}
                    district={applyForm.district}
                    required
                    labelClassName="block font-medium mb-1.5"
                    onChange={(next) =>
                      setApplyForm({
                        ...applyForm,
                        country: next.country,
                        region: next.region,
                        district: next.district,
                      })
                    }
                  />
                  <div>
                    <label className="block font-medium mb-1.5">Town / Suburb *</label>
                    <Input required placeholder="e.g. East Legon, Accra" value={applyForm.town} onChange={(e) => setApplyForm({ ...applyForm, town: e.target.value })} />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block font-medium mb-1.5">Physical / Digital Address *</label>
                    <Input required placeholder="Street / Plot No. / GhanaPost GPS (e.g. GA-123-4567)" value={applyForm.address} onChange={(e) => setApplyForm({ ...applyForm, address: e.target.value })} />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block font-medium mb-1.5">Official School Email *</label>
                    <Input type="email" required placeholder="info@school.edu.gh" value={applyForm.officialEmail} onChange={(e) => setApplyForm({ ...applyForm, officialEmail: e.target.value })} />
                  </div>
                  <div>
                    <label className="block font-medium mb-1.5">School Contact Phone *</label>
                    <Input required placeholder="+233 24 000 0000" value={applyForm.phone} onChange={(e) => setApplyForm({ ...applyForm, phone: e.target.value })} />
                  </div>
                </div>
              </Card>

              {/* 03. Leadership & Primary Administrator */}
              <Card className="p-6 space-y-4">
                <div className="border-b border-slate-200 pb-3 dark:border-slate-800">
                  <h2 className="text-base font-bold text-slate-950 dark:text-white">03. School Leadership &amp; Primary System Administrator</h2>
                  <p className="text-xs text-slate-500">
                    After approval, you will receive an SMS with a portal link bearing your school&apos;s name to sign in with the email and password you signed up with.
                  </p>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block font-medium mb-1.5">Headteacher / Principal Full Name *</label>
                    <Input required placeholder="e.g. Mrs. Grace Mensah" value={applyForm.headteacherName} onChange={(e) => setApplyForm({ ...applyForm, headteacherName: e.target.value })} />
                  </div>
                  <div>
                    <label className="block font-medium mb-1.5">Proposed School Admin Full Name *</label>
                    <Input required placeholder="Primary IT / System Administrator" value={applyForm.proposedAdminName} onChange={(e) => setApplyForm({ ...applyForm, proposedAdminName: e.target.value })} />
                  </div>
                  <div>
                    <label className="block font-medium mb-1.5">Proposed Admin Email *</label>
                    <Input type="email" required placeholder="admin@school.edu.gh" value={applyForm.proposedAdminEmail} onChange={(e) => setApplyForm({ ...applyForm, proposedAdminEmail: e.target.value })} />
                  </div>
                  <div>
                    <label className="block font-medium mb-1.5">Proposed Admin Phone *</label>
                    <Input required placeholder="+233 24 000 0000" value={applyForm.proposedAdminPhone} onChange={(e) => setApplyForm({ ...applyForm, proposedAdminPhone: e.target.value })} />
                  </div>
                </div>
              </Card>

              {/* 04. Enrollment Size & Confirmation */}
              <Card className="p-6 space-y-4">
                <div className="border-b border-slate-200 pb-3 dark:border-slate-800">
                  <h2 className="text-base font-bold text-slate-950 dark:text-white">04. School Size, Facilities &amp; Declaration</h2>
                  <p className="text-xs text-slate-500">
                    Helps provision appropriate student capacity, SMS quotas, and optional modules.
                  </p>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block font-medium mb-1.5">Current Number of Students *</label>
                    <Input type="number" min={1} required value={applyForm.studentCount} onChange={(e) => setApplyForm({ ...applyForm, studentCount: Number(e.target.value) })} />
                  </div>
                  <div>
                    <label className="block font-medium mb-1.5">Current Number of Teaching &amp; Non-Teaching Staff *</label>
                    <Input type="number" min={1} required value={applyForm.staffCount} onChange={(e) => setApplyForm({ ...applyForm, staffCount: Number(e.target.value) })} />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block font-medium mb-1.5">Additional Onboarding Information (Optional)</label>
                    <Textarea
                      className="min-h-[84px]"
                      placeholder="Preferred SMS Sender ID (max 11 chars), boarding facilities, fee gateway preference, or special onboarding notes..."
                      value={applyForm.additionalInfo}
                      onChange={(e) => setApplyForm({ ...applyForm, additionalInfo: e.target.value })}
                    />
                  </div>
                </div>

                <PrivacyPolicyConsent
                  policyTitle={pricingRules.privacyPolicyTitle}
                  policyText={pricingRules.privacyPolicyText}
                  policyUpdatedAt={pricingRules.privacyPolicyUpdatedAt}
                  hasRead={applyPolicyRead}
                  accepted={applyForm.termsAccepted}
                  onMarkReadAndAccept={() => {
                    setApplyPolicyRead(true);
                    setApplyForm({ ...applyForm, termsAccepted: true });
                  }}
                  onToggleAccept={(checked) => setApplyForm({ ...applyForm, termsAccepted: checked })}
                  label="I have read and accept the EDUGAP Privacy Policy, Multi-Tenant Terms of Service, and Platform Owner verification process."
                />
              </Card>

              {applyError && (
                <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">
                  {applyError}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
                <p className="text-xs text-slate-500">
                  You will receive a tracking reference number immediately upon submission.
                </p>
                <div className="flex items-center gap-2">
                  <Button type="button" variant="outline" onClick={() => setApplyOpen(false)}>
                    Cancel &amp; Return
                  </Button>
                  <Button type="submit" disabled={applySubmitting}>
                    {applySubmitting ? 'Submitting Application...' : 'Submit School Application'}
                  </Button>
                </div>
              </div>
            </form>
          )}
        </main>
      </div>
    );
  }

  if (inquiryOpen) {
    return (
      <div className="min-h-screen bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
        <header className="sticky top-0 z-40 border-b border-slate-200/90 bg-white/95 backdrop-blur dark:border-slate-800 dark:bg-slate-950/95">
          <div className="mx-auto flex max-w-4xl items-center justify-between gap-4 px-6 py-4">
            <button
              type="button"
              onClick={() => setInquiryOpen(false)}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-800 hover:text-emerald-950 dark:text-emerald-400 dark:hover:text-emerald-300 cursor-pointer"
            >
              <ArrowLeft className="h-4 w-4" /> Back to EDUGAP Home
            </button>
            <span className="font-display text-lg font-extrabold tracking-tight text-emerald-900 dark:text-emerald-400">
              EDUGAP
            </span>
            <button
              type="button"
              onClick={onToggleDark}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-300 px-3 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-900 cursor-pointer"
            >
              {darkMode ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
              <span>{darkMode ? 'Light' : 'Dark'}</span>
            </button>
          </div>
        </header>

        <main className="mx-auto max-w-4xl px-6 py-8 space-y-6">
          <div className="border-b border-slate-200 pb-4 dark:border-slate-800">
            <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-950 dark:text-white">
              Patronize EDUGAP — School Onboarding Inquiry
            </h1>
            <p className="text-xs sm:text-sm text-slate-500 mt-1">
              Share your school requirements directly with G’GAP Business Enterprise for tailored pricing, live walkthroughs, and fast tenant onboarding.
            </p>
          </div>

          <form onSubmit={handleSubmitInquiry} className="space-y-6 text-xs">
            {inquirySuccess && (
              <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200">
                {inquirySuccess}
              </div>
            )}
            {inquiryError && (
              <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">
                {inquiryError}
              </div>
            )}

            <Card className="p-6 space-y-4">
              <div className="border-b border-slate-200 pb-3 dark:border-slate-800">
                <h2 className="text-base font-bold text-slate-950 dark:text-white">01. Institution &amp; Contact Person</h2>
                <p className="text-xs text-slate-500">Tell us about your school and how our onboarding team can reach you.</p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block font-medium mb-1.5">School Name *</label>
                  <Input
                    required
                    placeholder="e.g. St. Peter’s Model School"
                    value={inquiryForm.schoolName}
                    onChange={(e) => setInquiryForm({ ...inquiryForm, schoolName: e.target.value })}
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1.5">School Type *</label>
                  <Select
                    value={inquiryForm.schoolType}
                    onChange={(e) => setInquiryForm({ ...inquiryForm, schoolType: e.target.value as SchoolType })}
                  >
                    <option value="Basic School">Basic School</option>
                    <option value="Nursery and Kindergarten">Nursery and Kindergarten</option>
                    <option value="Primary School">Primary School</option>
                    <option value="Junior High School">Junior High School</option>
                    <option value="Senior High School">Senior High School</option>
                    <option value="Technical and Vocational">Technical and Vocational</option>
                    <option value="College and University">College and University</option>
                    <option value="Other">Other</option>
                  </Select>
                </div>
                <div>
                  <label className="block font-medium mb-1.5">Your Full Name *</label>
                  <Input
                    required
                    placeholder="e.g. Kwame Mensah"
                    value={inquiryForm.contactName}
                    onChange={(e) => setInquiryForm({ ...inquiryForm, contactName: e.target.value })}
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1.5">Role at School</label>
                  <Input
                    placeholder="Proprietor / Headteacher / Admin"
                    value={inquiryForm.contactRole}
                    onChange={(e) => setInquiryForm({ ...inquiryForm, contactRole: e.target.value })}
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1.5">Phone / WhatsApp Number *</label>
                  <Input
                    required
                    placeholder="+233 24 000 0000"
                    value={inquiryForm.phone}
                    onChange={(e) => setInquiryForm({ ...inquiryForm, phone: e.target.value })}
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1.5">Email Address *</label>
                  <Input
                    required
                    type="email"
                    placeholder="headteacher@school.edu.gh"
                    value={inquiryForm.email}
                    onChange={(e) => setInquiryForm({ ...inquiryForm, email: e.target.value })}
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1.5">Town / City</label>
                  <Input
                    placeholder="Accra / Kumasi / Takoradi"
                    value={inquiryForm.town}
                    onChange={(e) => setInquiryForm({ ...inquiryForm, town: e.target.value })}
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1.5">Country</label>
                  <SearchableSelect
                    value={inquiryForm.country}
                    onChange={(nextCountry) => setInquiryForm({ ...inquiryForm, country: nextCountry })}
                    options={worldCountries.map((c) => ({
                      value: c.name,
                      label: c.name,
                      badge: c.code,
                      keywords: c.code,
                    }))}
                    pinnedValues={['Ghana', 'Nigeria', 'Kenya', 'South Africa', 'United Kingdom', 'United States']}
                    placeholder="Select country..."
                    searchPlaceholder="Search all countries or code (e.g. GH)..."
                    loading={inquiryOpen && worldCountries.length === 0}
                    icon={<Globe className="h-3.5 w-3.5" />}
                  />
                </div>
              </div>
            </Card>

            <Card className="p-6 space-y-4">
              <div className="border-b border-slate-200 pb-3 dark:border-slate-800">
                <h2 className="text-base font-bold text-slate-950 dark:text-white">02. Subscription Plan &amp; Requirements</h2>
                <p className="text-xs text-slate-500">
                  Pre-filled from your selected calculator estimate ({calcStudents} students · {calcModules.length} modules · {billingCycle} billing).
                </p>
              </div>
              <div>
                <label className="block font-medium mb-1.5">Preferred Plan ({calcStudents} students)</label>
                <Select
                  value={inquiryForm.preferredPlan}
                  onChange={(e) => setInquiryForm({ ...inquiryForm, preferredPlan: e.target.value as SubscriptionPlanId })}
                >
                  {plans.map((p) => (
                    <option key={p.id} value={p.id}>{p.name}</option>
                  ))}
                  <option value="CUSTOM">CUSTOM ({calcModules.length} selected modules)</option>
                </Select>
              </div>
              <div>
                <label className="block font-medium mb-1.5">What Your School Wants EDUGAP to Handle</label>
                <Textarea
                  className="min-h-[110px]"
                  placeholder="Mention student count, SMS Sender ID preference, fees/accounting, transport/boarding needs, or preferred onboarding timeline..."
                  value={inquiryForm.notes}
                  onChange={(e) => setInquiryForm({ ...inquiryForm, notes: e.target.value })}
                />
              </div>
            </Card>

            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
              <p className="text-xs text-slate-500">G’GAP Business Enterprise responds promptly via WhatsApp, phone, or email.</p>
              <div className="flex items-center gap-2">
                <Button type="button" variant="outline" onClick={() => setInquiryOpen(false)}>
                  Cancel &amp; Return
                </Button>
                <Button type="submit" disabled={inquirySubmitting}>
                  {inquirySubmitting ? 'Submitting...' : 'Submit School Inquiry'}
                </Button>
              </div>
            </div>
          </form>
        </main>
      </div>
    );
  }

  const tickerUpdates =
    announcements.length > 0
      ? announcements
      : [
          {
            id: 'welcome-default',
            title: 'WELCOME TO EDUGAP',
            body: 'Complete isolated portals for Nursery, Primary, JHS, SHS, Technical & Tertiary schools.',
            createdAt: '',
          },
          {
            id: 'features-default',
            title: 'CAMPUS SUITE',
            body: 'Manage admissions, front-and-back student IDs, custom report cards, Cedis fee ledgers, and parent updates in one place.',
            createdAt: '',
          },
        ];

  const tickerDurationSec = Math.max(36, tickerUpdates.length * 22);

  const openSchoolRegistration = () => {
    setMobileMenuOpen(false);
    if (!isSignedIn) {
      onRequireRegistrationAuth?.();
      return;
    }
    setApplyError('');
    setSubmittedRef(null);
    setApplyOpen(true);
  };

  return (
    <div className="min-h-screen w-full max-w-full overflow-x-clip bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      {/* Top Bar Contract: Clean white sticky header, 3 zones */}
      <header className="sticky top-0 z-40 border-b border-slate-200/90 bg-white/95 backdrop-blur dark:border-slate-800 dark:bg-slate-950/95">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 sm:gap-8 px-4 sm:px-6 py-3 sm:py-3.5">
          <a
            href="#top"
            className="inline-flex items-center gap-2.5 whitespace-nowrap shrink-0"
          >
            <img
              src="/icon.svg"
              alt="EDUGAP Crest"
              referrerPolicy="no-referrer"
              className="h-9 w-9 rounded-lg shrink-0 object-cover"
            />
            <span className="font-display text-lg font-extrabold tracking-tight text-[#14356b] dark:text-white">
              EDUGAP
            </span>
          </a>

          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600 dark:text-slate-300">
            <a
              href="#capabilities"
              className="hover:text-[#14356b] dark:hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              Features
            </a>
            <a
              href="#ecosystem"
              className="hover:text-[#14356b] dark:hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              Our Ecosystem
            </a>
            <a
              href="#pricing"
              className="hover:text-[#14356b] dark:hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              Pricing
            </a>
            <a
              href="#about-edugap"
              className="hover:text-[#14356b] dark:hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              About EDUGAP
            </a>
            {(!ownerAccountExists || isSignedIn) && (
              <button
                type="button"
                onClick={() => (isSignedIn ? onEnterWorkspace() : onSignIn())}
                className="hover:text-[#14356b] dark:hover:text-white transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                {isSignedIn ? 'Open Workspace' : 'Log in'}
              </button>
            )}
          </nav>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              aria-label="Toggle navigation menu"
              className="inline-flex md:hidden h-9 w-9 items-center justify-center rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 cursor-pointer"
            >
              {mobileMenuOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
            </button>
            <Button
              size="sm"
              className="bg-[#1b3668] text-white hover:bg-[#142952] dark:bg-emerald-600 dark:hover:bg-emerald-500 px-5 whitespace-nowrap shrink-0"
              onClick={openSchoolRegistration}
            >
              Get Started
            </Button>
          </div>
        </div>

        {mobileMenuOpen && (
          <div className="border-t border-slate-200 bg-white px-6 py-4 md:hidden dark:border-slate-800 dark:bg-slate-950">
            <div className="flex flex-col gap-3 text-sm font-medium text-slate-700 dark:text-slate-200">
              <a href="#capabilities" onClick={() => setMobileMenuOpen(false)}>Features</a>
              <a href="#ecosystem" onClick={() => setMobileMenuOpen(false)}>Our Ecosystem</a>
              <a href="#pricing" onClick={() => setMobileMenuOpen(false)}>Pricing</a>
              <a href="#about-edugap" onClick={() => setMobileMenuOpen(false)}>About EDUGAP</a>
              {(!ownerAccountExists || isSignedIn) && (
                <button
                  type="button"
                  className="text-left font-semibold text-[#14356b] dark:text-emerald-400 cursor-pointer"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    if (isSignedIn) onEnterWorkspace();
                    else onSignIn();
                  }}
                >
                  {isSignedIn ? 'Open Workspace' : 'Log in'}
                </button>
              )}
            </div>
          </div>
        )}
      </header>

      {pendingInviteId && (
        <div className="border-b border-emerald-200 bg-emerald-50 px-6 py-3 dark:border-emerald-900 dark:bg-emerald-950/50">
          <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 text-xs">
            <div className="text-emerald-950 dark:text-emerald-200">
              <strong>Portal Sign-Up Link Detected:</strong> Invitation code{' '}
              <span className="font-mono font-bold">{pendingInviteId}</span> is ready to activate.
            </div>
            <Button size="sm" onClick={() => onSignIn()}>
              Complete Portal Sign-Up
            </Button>
          </div>
        </div>
      )}

      {/* Full-Bleed Architectural Campus Hero */}
      <section id="top" className="relative overflow-hidden bg-[#0e2e62]">
        <img
          src={heroCampusImg}
          alt="School campus powered by EDUGAP"
          referrerPolicy="no-referrer"
          className="absolute inset-0 h-full w-full object-cover object-center"
        />
        <div className="absolute inset-0 bg-gradient-to-b from-[#174896]/82 via-[#113978]/80 to-[#0a234f]/92 dark:from-[#0a1f42]/88 dark:via-[#071835]/88 dark:to-[#040f24]/95" />

        <div className="relative z-10 mx-auto flex max-w-4xl flex-col items-center px-4 sm:px-6 py-14 sm:py-24 lg:py-28 text-center">
          <h1
            className="font-display font-bold tracking-tight text-white leading-[1.1] drop-shadow-sm"
            style={{ fontSize: 'clamp(1.75rem, 5vw, 3.65rem)', textWrap: 'balance' }}
          >
            EDUGAP School Management System
          </h1>

          <p className="mt-3 sm:mt-4 max-w-2xl text-sm sm:text-xl font-normal text-blue-50/95 leading-relaxed">
            Growing Schools Together Through Academics, Finance &amp; Community
          </p>

          <p className="mt-2 text-xs sm:text-base font-bold text-white/95 tracking-wide">
            G’GAP Business Enterprise · Every School, One Isolated Portal
          </p>

          <div className="mt-7 sm:mt-8 flex w-full max-w-xs sm:max-w-none flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center justify-center gap-3 sm:gap-3.5">
            {(!ownerAccountExists || isSignedIn) && (
              <button
                type="button"
                onClick={() => (isSignedIn ? onEnterWorkspace() : onSignIn('Owner'))}
                className="inline-flex h-11 sm:h-12 items-center justify-center rounded-xl bg-white px-6 sm:px-7 text-sm font-semibold text-[#14356b] shadow-lg shadow-slate-950/20 transition-colors hover:bg-blue-50 cursor-pointer whitespace-nowrap"
              >
                {isSignedIn ? 'Open Workspace' : 'Portal Login'}
              </button>
            )}

            <button
              type="button"
              onClick={openSchoolRegistration}
              className={
                ownerAccountExists && !isSignedIn
                  ? 'inline-flex h-11 sm:h-12 items-center justify-center rounded-xl bg-white px-6 sm:px-7 text-sm font-semibold text-[#14356b] shadow-lg shadow-slate-950/20 transition-colors hover:bg-blue-50 cursor-pointer whitespace-nowrap'
                  : 'inline-flex h-11 sm:h-12 items-center justify-center rounded-xl border border-white/60 bg-white/20 px-6 sm:px-7 text-sm font-semibold text-white backdrop-blur-md transition-colors hover:bg-white/30 cursor-pointer whitespace-nowrap'
              }
            >
              Register Your School
            </button>

            <a
              href="#about-edugap"
              className="inline-flex h-11 sm:h-12 items-center justify-center rounded-xl border border-white/60 bg-transparent px-6 sm:px-7 text-sm font-semibold text-white transition-colors hover:bg-white/15 whitespace-nowrap"
            >
              About EDUGAP
            </a>

            {ownerWhatsAppHref && (
              <WhatsAppButton
                href={ownerWhatsAppHref}
                label="WhatsApp Owner"
                size="lg"
                className="shadow-lg shadow-emerald-950/30"
              />
            )}
          </div>

          <a
            href="#ecosystem"
            aria-label="Scroll to school ecosystem section"
            className="mt-6 sm:mt-8 inline-flex h-9 w-9 items-center justify-center rounded-full text-white/85 transition-colors hover:bg-white/15 hover:text-white"
          >
            <ChevronDown className="h-5 w-5" />
          </a>
        </div>
      </section>

      {/* Flush Updates & Quick Tools Strip (Fixed Left Label + Slow Right-to-Left Animated Updates) */}
      <div className="border-t border-white/15 bg-[#1b3668] text-white dark:bg-[#0e1f40]">
        <div className="mx-auto flex max-w-7xl flex-col lg:flex-row lg:items-stretch">
          {/* Row 1 on mobile & Left+Center on desktop: Latest Updates fixed left + Animated Ticker */}
          <div className="flex flex-1 min-w-0 items-stretch overflow-hidden">
            <div className="flex items-center gap-2 bg-[#2a5298] px-3.5 sm:px-5 py-3 text-[11px] sm:text-xs font-bold uppercase tracking-wider text-white dark:bg-[#19366c] shrink-0 z-10 shadow-[4px_0_12px_-4px_rgba(0,0,0,0.3)]">
              <Megaphone className="h-3.5 w-3.5 sm:h-4 sm:w-4 text-amber-300 shrink-0" />
              <span className="whitespace-nowrap">Latest Updates</span>
            </div>

            <div
              className="edugap-ticker-container relative flex-1 min-w-0 overflow-hidden flex items-center py-3"
              aria-label="Latest system updates"
            >
              <div className="pointer-events-none absolute inset-y-0 left-0 w-5 bg-gradient-to-r from-[#1b3668] dark:from-[#0e1f40] to-transparent z-10" />
              <div className="pointer-events-none absolute inset-y-0 right-0 w-6 bg-gradient-to-l from-[#1b3668] dark:from-[#0e1f40] to-transparent z-10" />

              <div
                className="edugap-ticker-track items-center text-xs sm:text-sm"
                style={{ ['--ticker-duration' as string]: `${tickerDurationSec}s` }}
              >
                {[0, 1].map((loopIndex) => (
                  <div
                    key={loopIndex}
                    aria-hidden={loopIndex === 1}
                    className="flex items-center gap-10 pr-10 whitespace-nowrap"
                  >
                    {tickerUpdates.map((item) => (
                      <div key={`${loopIndex}-${item.id}`} className="inline-flex items-center gap-2.5">
                        <span className="font-bold uppercase tracking-wide text-amber-300">
                          {item.title}
                        </span>
                        {item.createdAt && (
                          <span className="font-mono text-[11px] text-blue-200/80">
                            ({item.createdAt.slice(0, 10)})
                          </span>
                        )}
                        <span className="text-blue-100/90">— {item.body}</span>
                        <span className="text-amber-300/60 pl-4" aria-hidden="true">•</span>
                      </div>
                    ))}
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Utility Actions: Balanced bottom row on mobile, clean right-side bar on desktop */}
          <div className="flex flex-wrap items-center justify-between lg:justify-end gap-2 sm:gap-3 border-t border-white/15 lg:border-t-0 lg:border-l px-3.5 sm:px-5 py-2.5 lg:py-2 bg-[#162d57] lg:bg-transparent dark:bg-[#0a1730] lg:dark:bg-transparent shrink-0">
            <a
              href="#application-status"
              className="text-xs font-semibold text-amber-300 hover:text-amber-200 underline-offset-4 hover:underline whitespace-nowrap"
            >
              Track Application
            </a>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onToggleDark}
                aria-label="Toggle dark mode"
                className="inline-flex items-center gap-1.5 rounded-lg border border-white/25 bg-white/10 px-2.5 sm:px-3 py-1.5 text-xs font-medium text-white hover:bg-white/20 cursor-pointer whitespace-nowrap"
              >
                {darkMode ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
                <span>{darkMode ? 'Light' : 'Dark'}</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Centered Ecosystem Intro (Inspired by Our Community editorial section) */}
      <section id="ecosystem" className="bg-white py-12 sm:py-20 dark:bg-slate-950">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 space-y-10 sm:space-y-12">
          <div className="mx-auto max-w-2xl text-center space-y-3">
            <h2
              className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-slate-950 dark:text-white"
              style={{ textWrap: 'balance' }}
            >
              Our School Ecosystem
            </h2>
            <p className="text-base text-slate-600 dark:text-slate-300 leading-relaxed">
              Active classrooms, fee administration, staff collaboration, and parent updates in one place.
            </p>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
            <div className="lg:col-span-6">
              <div className="overflow-hidden rounded-2xl border border-slate-200 bg-slate-100 dark:border-slate-800 dark:bg-slate-900">
                <img
                  src={classroomImg}
                  alt="Teachers and students engaging in classroom learning on EDUGAP"
                  referrerPolicy="no-referrer"
                  className="aspect-[16/10] w-full object-cover"
                />
              </div>
            </div>

            <div className="lg:col-span-6 space-y-6">
              <div className="space-y-2">
                <p className="text-xs font-semibold uppercase tracking-wider text-[#1b3668] dark:text-emerald-400">
                  Built for Modern Institutions
                </p>
                <h3 className="font-display text-2xl font-bold tracking-tight text-slate-950 dark:text-white">
                  Every department aligned around one accurate source of truth.
                </h3>
                <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                  From student admission forms and printable front-and-back ID cards to double-entry Cedis fee ledgers, vacation online classrooms, and parent progress dashboards, every registered institution runs cleanly in its own dedicated space.
                </p>
              </div>

              <div className="grid grid-cols-2 gap-x-6 gap-y-5 border-t border-slate-200 pt-6 dark:border-slate-800">
                <div>
                  <div className="font-display text-2xl font-bold text-[#14356b] dark:text-emerald-400 tabular-nums">
                    100%
                  </div>
                  <div className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">
                    Isolated tenant data per school
                  </div>
                </div>
                <div>
                  <div className="font-display text-2xl font-bold text-[#14356b] dark:text-emerald-400 tabular-nums">
                    6 Portals
                  </div>
                  <div className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">
                    Admin, Bursar, Teacher, Parent, Student &amp; Owner
                  </div>
                </div>
                <div>
                  <div className="font-display text-2xl font-bold text-[#14356b] dark:text-emerald-400 tabular-nums">
                    GH₵
                  </div>
                  <div className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">
                    Ghana Cedis billing, Mobile Money &amp; payslips
                  </div>
                </div>
                <div>
                  <div className="font-display text-2xl font-bold text-[#14356b] dark:text-emerald-400 tabular-nums">
                    PDF &amp; SMS
                  </div>
                  <div className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">
                    Custom report cards, IDs &amp; Sender ID alerts
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* What EDUGAP Can Do */}
      <section id="capabilities" className="border-t border-slate-200 bg-slate-50 py-12 sm:py-16 dark:border-slate-800 dark:bg-slate-900/40">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 space-y-8 sm:space-y-10">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
            <div className="max-w-2xl">
              <p className="text-xs font-semibold uppercase tracking-wider text-[#1b3668] dark:text-emerald-400">
                Core Capabilities
              </p>
              <h2 className="mt-2 font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-950 dark:text-white">
                Complete administrative, academic, and financial operations.
              </h2>
            </div>
            <Button variant="outline" size="sm" className="self-start md:self-auto" onClick={() => openInquiryWithPlan('STANDARD')}>
              Request Custom Demo
            </Button>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 sm:gap-6">
            <Card className="lg:col-span-5 p-5 sm:p-6 space-y-3">
              <GraduationCap className="h-5 w-5 text-[#1b3668] dark:text-emerald-400" />
              <h3 className="text-base font-semibold text-slate-950 dark:text-white">
                Students, Academics &amp; Report Cards
              </h3>
              <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                Admit students with passport photos, generate printable front-and-back ID cards, configure 100% assessment weights, approve broadsheets, and customize report card color themes with your school logo watermark.
              </p>
            </Card>

            <Card className="lg:col-span-7 p-5 sm:p-6 space-y-3">
              <CreditCard className="h-5 w-5 text-[#1b3668] dark:text-emerald-400" />
              <h3 className="text-base font-semibold text-slate-950 dark:text-white">
                Student Fees, Double-Entry Accounting &amp; HR Payroll
              </h3>
              <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                Generate term invoices, record partial or full payments (Cash, Bank, Mobile Money, Paystack, Hubtel), post balanced journal entries to your Chart of Accounts, download official Cedis receipts, and run monthly payroll with PDF payslips.
              </p>
            </Card>

            <Card className="lg:col-span-6 p-5 sm:p-6 space-y-3">
              <MessageSquare className="h-5 w-5 text-[#1b3668] dark:text-emerald-400" />
              <h3 className="text-base font-semibold text-slate-950 dark:text-white">
                Bulk SMS, Staff Chat Room &amp; Online Classrooms
              </h3>
              <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                Dispatch bulk SMS to parents and staff using your school’s Sender ID, host vacation online classrooms with downloadable study materials and assignments, and collaborate in dedicated staff chat rooms.
              </p>
            </Card>

            <Card className="lg:col-span-6 p-5 sm:p-6 space-y-3">
              <Building2 className="h-5 w-5 text-[#1b3668] dark:text-emerald-400" />
              <h3 className="text-base font-semibold text-slate-950 dark:text-white">
                Reopening Registration, Campus Logistics &amp; Audit Logs
              </h3>
              <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                Let returning students confirm reopening attendance before administrator deadlines, track library circulation, transport routes, boarding houses, clinic notes, and immutable school audit trails.
              </p>
            </Card>
          </div>
        </div>
      </section>

      {/* Dedicated Role Portals */}
      <section id="portals" className="border-t border-slate-200 bg-white py-12 sm:py-16 dark:border-slate-800 dark:bg-slate-950">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 space-y-8">
          <div className="max-w-2xl">
            <p className="text-xs font-semibold uppercase tracking-wider text-[#1b3668] dark:text-emerald-400">
              Dedicated Workspaces
            </p>
            <h2 className="mt-2 font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-950 dark:text-white">
              Role-scoped portals for every school stakeholder.
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-5">
            {[
              {
                icon: ShieldCheck,
                title: 'School Administrator & Proprietor',
                desc: 'Full control over your school tenant: branding, report/ID templates, staff onboarding, reopening deadlines, analytics, and instant role previews.',
              },
              {
                icon: FileSpreadsheet,
                title: 'Accountant & Bursar',
                desc: 'Fee templates, student billing, Cedis PDF receipts, expense tracking, double-entry general ledger, and monthly payroll.',
              },
              {
                icon: BookOpen,
                title: 'Teachers Portal',
                desc: 'Scoped strictly to assigned classes and subjects for mark entry, attendance, vacation online classrooms, file uploads, and assignments.',
              },
              {
                icon: Users,
                title: 'Parent Portal',
                desc: 'Track your ward’s progress charts, attendance, assignments, school book lists, fee balances, and message class teachers or administrators.',
              },
              {
                icon: Lock,
                title: 'Student Portal',
                desc: 'Update personal profile details, register for school reopening before deadlines, access online lessons, timetables, grades, and ID cards.',
              },
              {
                icon: GraduationCap,
                title: 'Central Platform Owner',
                desc: 'Approve school applications, manage per-student and per-module subscription pricing rules, and broadcast platform announcements.',
              },
            ].map((item) => (
              <Card key={item.title} className="p-5 sm:p-6 space-y-2.5">
                <item.icon className="h-5 w-5 text-[#1b3668] dark:text-emerald-400" />
                <h3 className="text-base font-semibold text-slate-950 dark:text-white">{item.title}</h3>
                <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">{item.desc}</p>
              </Card>
            ))}
          </div>
        </div>
      </section>

      {/* Subscription Pricing Section */}
      <section id="pricing" className="border-t border-slate-200 bg-slate-50 py-12 sm:py-16 dark:border-slate-800 dark:bg-slate-900/40">
        <div className="mx-auto max-w-7xl px-4 sm:px-6">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-5">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-[#1b3668] dark:text-emerald-400">
                Flexible Licensing
              </p>
              <h2 className="mt-2 font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-950 dark:text-white">
                Transparent packages &amp; per-student pricing.
              </h2>
            </div>

            <div className="inline-flex items-center gap-1 rounded-lg bg-slate-200/80 p-1 dark:bg-slate-800 self-start">
              {(['monthly', 'quarterly', 'annual'] as BillingCycle[]).map((cycle) => (
                <button
                  key={cycle}
                  type="button"
                  onClick={() => setBillingCycle(cycle)}
                  className={`rounded-md px-3.5 py-1.5 text-xs font-medium capitalize transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    billingCycle === cycle
                      ? 'bg-white text-[#14356b] shadow-sm dark:bg-slate-900 dark:text-white'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-300'
                  }`}
                >
                  {cycle}
                </button>
              ))}
            </div>
          </div>

          <div className="mt-10 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-5">
            {plans.map((plan) => {
              const price =
                billingCycle === 'monthly'
                  ? plan.monthlyPriceGhs
                  : billingCycle === 'quarterly'
                    ? plan.quarterlyPriceGhs
                    : plan.annualPriceGhs;
              const perStudent =
                billingCycle === 'monthly'
                  ? (plan.perStudentMonthlyGhs ?? pricingRules.perStudentMonthlyGhs)
                  : billingCycle === 'quarterly'
                    ? (plan.perStudentQuarterlyGhs ?? pricingRules.perStudentQuarterlyGhs)
                    : (plan.perStudentAnnualGhs ?? pricingRules.perStudentAnnualGhs);
              const isFeatured = plan.id === 'PROFESSIONAL';
              return (
                <Card
                  key={plan.id}
                  className={`p-6 flex flex-col justify-between ${
                    isFeatured
                      ? 'border-[#1b3668] ring-1 ring-[#1b3668] dark:border-emerald-500 dark:ring-emerald-500'
                      : ''
                  }`}
                >
                  <div>
                    <div className="flex items-center justify-between">
                      <h3 className="font-display text-lg font-bold">{plan.name}</h3>
                      {isFeatured && (
                        <span className="text-xs font-semibold text-amber-600 dark:text-amber-400">Popular</span>
                      )}
                    </div>
                    <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{plan.tagline}</p>

                    <div className="mt-5">
                      <span className="font-display text-3xl font-bold tabular-nums">
                        {formatMoney(price, pricingRules.currency)}
                      </span>
                      <span className="text-xs text-slate-500 dark:text-slate-400"> / {billingCycle}</span>
                      {pricingRules.pricingModel !== 'flat_tier' && (
                        <div className="mt-1 text-xs font-medium text-[#1b3668] dark:text-emerald-400 tabular-nums">
                          + {formatMoney(perStudent, pricingRules.currency)} per student · + required modules
                        </div>
                      )}
                    </div>

                    <div className="mt-4 border-t border-slate-200 pt-4 text-xs text-slate-600 dark:border-slate-800 dark:text-slate-300 space-y-2">
                      <div className="flex items-center gap-2 font-medium text-slate-900 dark:text-white">
                        <Check className="h-3.5 w-3.5 text-[#1b3668] dark:text-emerald-400 shrink-0" />
                        <span className="tabular-nums">Up to {plan.maxStudents.toLocaleString()} students</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <Check className="h-3.5 w-3.5 text-[#1b3668] dark:text-emerald-400 shrink-0" />
                        <span>{plan.includedModules.length} active modules</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <Check className="h-3.5 w-3.5 text-[#1b3668] dark:text-emerald-400 shrink-0" />
                        <span>PDF reports &amp; Excel imports</span>
                      </div>
                    </div>
                  </div>

                  <Button
                    className={`mt-6 w-full ${
                      isFeatured ? 'bg-[#1b3668] hover:bg-[#142952] text-white dark:bg-emerald-600 dark:hover:bg-emerald-500' : ''
                    }`}
                    variant={isFeatured ? 'primary' : 'outline'}
                    onClick={() => {
                      if (isSignedIn) {
                        onStartRegistration(plan.id);
                      } else {
                        openSchoolRegistration();
                      }
                    }}
                  >
                    Select {plan.name}
                  </Button>
                </Card>
              );
            })}
          </div>

          {/* Interactive Custom School Requirements & Per-Student Calculator */}
          <Card className="mt-8 p-4 sm:p-8 space-y-5 border-slate-200 dark:border-slate-800">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-[#1b3668] dark:text-emerald-400">
                  Custom Per-Student &amp; Feature Pricing
                </p>
                <h3 className="font-display text-lg sm:text-xl font-bold text-slate-950 dark:text-white">
                  Calculate Your School Price
                </h3>
              </div>
              <div className="flex items-center justify-between sm:justify-start gap-3">
                <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                  Number of Students:
                </label>
                <Input
                  type="number"
                  min={1}
                  max={50000}
                  className="w-28 font-mono tabular-nums"
                  value={calcStudents}
                  onChange={(e) => setCalcStudents(Math.max(0, Number(e.target.value)))}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {ALL_MODULES.map((mod) => {
                const checked = calcModules.includes(mod.key);
                const monthlyFee = pricingRules.moduleMonthlyPricesGhs?.[mod.key] ?? 0;
                return (
                  <button
                    key={mod.key}
                    type="button"
                    onClick={() =>
                      setCalcModules((prev) =>
                        prev.includes(mod.key) ? prev.filter((k) => k !== mod.key) : [...prev, mod.key]
                      )
                    }
                    className={`flex w-full min-w-0 items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs font-medium cursor-pointer text-left ${
                      checked
                        ? 'border-[#1b3668] bg-blue-50/70 text-[#14356b] dark:border-emerald-600 dark:bg-emerald-950/40 dark:text-emerald-200'
                        : 'border-slate-200 text-slate-600 dark:border-slate-800 dark:text-slate-400'
                    }`}
                  >
                    <span className="flex items-center gap-2 min-w-0 truncate">
                      <Check
                        className={`h-3.5 w-3.5 shrink-0 ${
                          checked ? 'opacity-100 text-[#1b3668] dark:text-emerald-400' : 'opacity-20'
                        }`}
                      />
                      <span className="truncate">{mod.label}</span>
                    </span>
                    <span className="font-mono text-[11px] tabular-nums shrink-0">
                      {monthlyFee === 0 ? 'Included' : `${formatMoney(monthlyFee, pricingRules.currency)}/mo`}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 rounded-xl bg-slate-100 px-4 sm:px-5 py-4 dark:bg-slate-800/80">
              <div className="space-y-1 text-xs min-w-0">
                <div className="text-slate-600 dark:text-slate-300 tabular-nums flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span>
                    Student Seats ({calcStudents} × {formatMoney(customQuote.perStudentRate, pricingRules.currency)}):{' '}
                    <strong className="font-mono">{formatMoney(customQuote.studentSeatCost, pricingRules.currency)}</strong>
                  </span>
                  <span className="hidden sm:inline" aria-hidden="true">·</span>
                  <span>
                    Selected Modules ({calcModules.length}):{' '}
                    <strong className="font-mono">{formatMoney(customQuote.moduleCost, pricingRules.currency)}</strong>
                  </span>
                </div>
                <div className="font-display text-base sm:text-lg font-bold text-[#14356b] dark:text-emerald-300 tabular-nums">
                  Estimated Total: {formatMoney(customQuote.finalTotal, pricingRules.currency)} / {billingCycle}
                </div>
              </div>
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 shrink-0">
                <Button variant="outline" className="w-full sm:w-auto" onClick={() => openInquiryWithPlan('CUSTOM')}>
                  Request Onboarding Quote
                </Button>
                <Button
                  className="w-full sm:w-auto bg-[#1b3668] hover:bg-[#142952] text-white dark:bg-emerald-600 dark:hover:bg-emerald-500"
                  onClick={() => {
                    if (isSignedIn) {
                      onStartRegistration('CUSTOM', { modules: calcModules, studentCount: calcStudents });
                    } else {
                      openSchoolRegistration();
                    }
                  }}
                >
                  Register With Selected Features <ArrowRight className="h-4 w-4" />
                </Button>
              </div>
            </div>
          </Card>
        </div>
      </section>

      {/* Application Status Checker & About EDUGAP Split */}
      <section id="application-status" className="border-t border-slate-200 bg-white py-12 sm:py-16 dark:border-slate-800 dark:bg-slate-950">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 grid grid-cols-1 lg:grid-cols-12 gap-6 sm:gap-8 items-stretch">
          <div className="lg:col-span-6">
            <Card className="p-5 sm:p-8 h-full flex flex-col justify-between space-y-5">
              <div className="space-y-2">
                <p className="text-xs font-semibold uppercase tracking-wider text-[#1b3668] dark:text-emerald-400">
                  Track Your School Application
                </p>
                <h2 className="font-display text-2xl font-bold text-slate-950 dark:text-white">
                  Check School Registration Status
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                  Enter your Application Reference Number (e.g. APP-EDG-123456) to check Platform Owner approval and activation link delivery.
                </p>
              </div>

              <div className="space-y-4">
                <form onSubmit={handleCheckStatus} className="flex flex-col sm:flex-row gap-3">
                  <Input
                    placeholder="Enter Reference Number (e.g. APP-EDG-123456)"
                    className="font-mono uppercase"
                    value={statusRefInput}
                    onChange={(e) => setStatusRefInput(e.target.value)}
                  />
                  <Button
                    type="submit"
                    disabled={statusChecking}
                    className="shrink-0 bg-[#1b3668] hover:bg-[#142952] text-white dark:bg-emerald-600 dark:hover:bg-emerald-500"
                  >
                    <Search className="h-4 w-4" />
                    {statusChecking ? 'Checking...' : 'Check Status'}
                  </Button>
                </form>

                {statusNotFound && (
                  <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-200 flex items-center gap-2">
                    <AlertCircle className="h-4 w-4 shrink-0" />
                    <span>
                      No school registration request matched reference &ldquo;{statusRefInput.trim().toUpperCase()}&rdquo;. Verify the code or contact EDUGAP support.
                    </span>
                  </div>
                )}

                {statusResult && (() => {
                  const statusTone: Record<SchoolApplicationStatus, string> = {
                    'Pending Review': 'border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-200',
                    'Under Review': 'border-sky-200 bg-sky-50 text-sky-900 dark:border-sky-900 dark:bg-sky-950/30 dark:text-sky-200',
                    'Approved': 'border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-200',
                    'Rejected': 'border-red-200 bg-red-50 text-red-900 dark:border-red-900 dark:bg-red-950/30 dark:text-red-200',
                    'Suspended': 'border-red-200 bg-red-50 text-red-900 dark:border-red-900 dark:bg-red-950/30 dark:text-red-200',
                  };
                  return (
                    <div className={`rounded-xl border p-4 text-xs space-y-2 ${statusTone[statusResult.status]}`}>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="font-semibold text-sm">{statusResult.schoolName}</div>
                        <span className="font-mono font-bold px-2.5 py-0.5 rounded-md bg-white/70 dark:bg-slate-900/60">
                          {statusResult.status}
                        </span>
                      </div>
                      <div className="font-mono text-[11px] opacity-80">
                        Reference: {statusResult.referenceNumber} · Updated: {(statusResult.updatedAt || '').slice(0, 10) || '—'}
                      </div>
                      {statusResult.statusNote && <p className="leading-relaxed">{statusResult.statusNote}</p>}
                      {statusResult.status === 'Approved' && (
                        <div className="pt-1 space-y-2">
                          <p className="font-medium">
                            Your School Administrator login link and temporary password have been sent via SMS to your proposed administrator&apos;s phone number. Open that link to sign in.
                          </p>
                          <Button size="sm" variant="outline" onClick={() => onSignIn('Owner')}>
                            Paste Activation Link to Sign In
                          </Button>
                        </div>
                      )}
                    </div>
                  );
                })()}
              </div>
            </Card>
          </div>

          <div id="about-edugap" className="lg:col-span-6">
            <Card className="p-6 sm:p-8 h-full flex flex-col justify-between space-y-5">
              <div className="space-y-3">
                <p className="text-xs font-semibold uppercase tracking-wider text-[#1b3668] dark:text-emerald-400">
                  About EDUGAP
                </p>
                <h2 className="font-display text-2xl font-bold text-slate-950 dark:text-white">
                  G’GAP Business Enterprise Desk
                </h2>
                <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                  EDUGAP is engineered by G’GAP Business Enterprise to give basic schools, high schools, technical institutes, and colleges complete administrative autonomy—keeping academic records, Cedis accounting, staff accounts, and family portals strictly isolated per institution.
                </p>
                <div className="space-y-2 pt-2 text-xs">
                  <div className="flex items-center gap-2.5 text-slate-700 dark:text-slate-200">
                    <Mail className="h-4 w-4 text-[#1b3668] dark:text-emerald-400 shrink-0" />
                    <span>godsentbuz@gmail.com</span>
                  </div>
                  <div className="flex items-center gap-2.5 text-slate-700 dark:text-slate-200">
                    <Phone className="h-4 w-4 text-[#1b3668] dark:text-emerald-400 shrink-0" />
                    <span>Onboarding &amp; Arkesel SMS Support Desk</span>
                  </div>
                  <div className="flex items-center gap-2.5 text-slate-700 dark:text-slate-200">
                    <Clock className="h-4 w-4 text-[#1b3668] dark:text-emerald-400 shrink-0" />
                    <span>Mon – Sat · Application review &amp; school activation</span>
                  </div>
                </div>
              </div>
              <div className="flex flex-wrap gap-2.5 pt-2">
                <Button
                  size="sm"
                  className="bg-[#1b3668] hover:bg-[#142952] text-white dark:bg-emerald-600 dark:hover:bg-emerald-500"
                  onClick={openSchoolRegistration}
                >
                  Apply for Your School
                </Button>
                <Button size="sm" variant="outline" onClick={() => openInquiryWithPlan('STANDARD')}>
                  Request Setup / Quote
                </Button>
                {ownerWhatsAppHref ? (
                  <WhatsAppButton
                    href={ownerWhatsAppHref}
                    label="WhatsApp System Owner"
                    size="sm"
                  />
                ) : (
                  <Button
                    size="sm"
                    onClick={() => openInquiryWithPlan('STANDARD')}
                    className="bg-[#16a34a] text-white hover:bg-[#15803d]"
                  >
                    <WhatsAppIcon className="h-3.5 w-3.5" /> Contact Owner
                  </Button>
                )}
              </div>
            </Card>
          </div>
        </div>
      </section>

      {/* Frequently Asked Questions */}
      <section id="faq" className="border-t border-slate-200 bg-slate-50 py-12 sm:py-14 dark:border-slate-800 dark:bg-slate-900/40">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 space-y-6">
          <div className="max-w-2xl">
            <p className="text-xs font-semibold uppercase tracking-wider text-[#1b3668] dark:text-emerald-400">
              Frequently Asked Questions
            </p>
            <h2 className="mt-1 font-display text-2xl font-bold text-slate-950 dark:text-white">
              Onboarding, Privacy &amp; Multi-School Isolation
            </h2>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
            {[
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
            ].map((item) => (
              <Card key={item.q} className="p-4 sm:p-5 space-y-2">
                <div className="font-semibold text-sm text-slate-950 dark:text-white flex items-center gap-2">
                  <HelpCircle className="h-4 w-4 text-[#1b3668] dark:text-emerald-400 shrink-0" />
                  <span>{item.q}</span>
                </div>
                <p className="text-slate-600 dark:text-slate-300 leading-relaxed pl-6">{item.a}</p>
              </Card>
            ))}
          </div>
        </div>
      </section>

      {/* Bottom Royal-Blue Callout Band (Matching Reference First Image) */}
      <section className="bg-[#1f2c8c] py-12 sm:py-16 px-4 sm:px-6 text-center text-white dark:bg-[#0d1c4a]">
        <div className="mx-auto max-w-2xl space-y-5">
          <div className="space-y-2.5">
            <h2
              className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-white"
              style={{ textWrap: 'balance' }}
            >
              Join EDUGAP Today
            </h2>
            <p className="text-sm sm:text-base text-blue-100/95 leading-relaxed">
              Academics, fee accounting, and a school community that cares. There is a place for your institution here.
            </p>
          </div>

          <div className="flex items-center justify-center gap-3.5 pt-1">
            <a
              href="#about-edugap"
              aria-label="Contact Phone Desk"
              className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-white/15 text-white transition-colors hover:bg-white/25"
            >
              <Phone className="h-4 w-4" />
            </a>
            {ownerWhatsAppHref ? (
              <a
                href={ownerWhatsAppHref}
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Contact System Owner on WhatsApp"
                title="Contact System Owner on WhatsApp"
                className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-[#16a34a] text-white shadow-sm transition-colors hover:bg-[#15803d]"
              >
                <WhatsAppIcon className="h-5 w-5" />
              </a>
            ) : (
              <button
                type="button"
                onClick={() => openInquiryWithPlan('STANDARD')}
                aria-label="Request WhatsApp or Setup Support"
                className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-white/15 text-white transition-colors hover:bg-white/25 cursor-pointer"
              >
                <MessageCircle className="h-4 w-4" />
              </button>
            )}
            <a
              href="mailto:godsentbuz@gmail.com"
              aria-label="Email G'GAP Business Enterprise"
              className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-white/15 text-white transition-colors hover:bg-white/25"
            >
              <Mail className="h-4 w-4" />
            </a>
            <a
              href="#application-status"
              aria-label="Track School Application Online"
              className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-white/15 text-white transition-colors hover:bg-white/25"
            >
              <Globe className="h-4 w-4" />
            </a>
          </div>

          <div className="mx-auto flex w-full max-w-xs sm:max-w-none flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center justify-center gap-3 sm:gap-3.5 pt-2">
            <button
              type="button"
              onClick={openSchoolRegistration}
              className="inline-flex h-11 items-center justify-center rounded-xl bg-white px-7 text-sm font-semibold text-[#1b2f80] shadow-md transition-colors hover:bg-blue-50 cursor-pointer whitespace-nowrap"
            >
              Register Your School
            </button>
            {(!ownerAccountExists || isSignedIn) && (
              <button
                type="button"
                onClick={() => (isSignedIn ? onEnterWorkspace() : onSignIn())}
                className="inline-flex h-11 items-center justify-center rounded-xl border border-white/55 bg-white/10 px-7 text-sm font-semibold text-white transition-colors hover:bg-white/20 cursor-pointer whitespace-nowrap"
              >
                {isSignedIn ? 'Open Workspace' : 'Log In'}
              </button>
            )}
          </div>
        </div>
      </section>

      {/* Clean Centered Copyright & Privacy Policy Bar */}
      <footer className="border-t border-slate-200 bg-white py-4 px-6 text-center text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
        <div className="mx-auto flex max-w-4xl flex-wrap items-center justify-center gap-x-2 gap-y-1">
          <span>© {new Date().getFullYear()} EDUGAP · G’GAP Business Enterprise</span>
          <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">·</span>
          <button
            type="button"
            onClick={() => setPrivacyModalOpen(true)}
            className="font-semibold text-[#1f2c8c] hover:underline dark:text-emerald-400 cursor-pointer"
          >
            Privacy Policy
          </button>
          <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">·</span>
          <a
            href="/owner-login"
            onClick={(e) => {
              if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
              e.preventDefault();
              window.history.pushState({}, '', '/owner-login');
              window.dispatchEvent(new PopStateEvent('popstate'));
            }}
            className="text-slate-400 hover:text-slate-700 dark:text-slate-500 dark:hover:text-slate-300 transition-colors"
          >
            Owner Portal
          </a>
        </div>
      </footer>

      <PrivacyPolicyModal
        open={privacyModalOpen}
        onClose={() => setPrivacyModalOpen(false)}
        title={pricingRules.privacyPolicyTitle}
        text={pricingRules.privacyPolicyText}
        updatedAt={pricingRules.privacyPolicyUpdatedAt}
      />
    </div>
  );
};
