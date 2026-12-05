import React, { useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  BookOpen,
  Building2,
  Check,
  CheckCircle2,
  Clock,
  CreditCard,
  FileSpreadsheet,
  GraduationCap,
  HelpCircle,
  ImagePlus,
  Lock,
  Mail,
  MessageSquare,
  Moon,
  Phone,
  Search,
  ShieldCheck,
  Sun,
  Users,
  X,
} from 'lucide-react';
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
import { Button, Card, Input, Modal, PWAInstallButton, Select, Textarea } from './ui/Primitives';
import { formatMoney, readAndCompressImageFile } from '../lib/utils';

interface LandingPageProps {
  plans: SubscriptionPlanConfig[];
  pricingRules: PlatformPricingRules;
  isSignedIn: boolean;
  userEmail?: string | null;
  userUid?: string | null;
  pendingInviteId?: string;
  darkMode: boolean;
  patronageModalTrigger?: number;
  onToggleDark: () => void;
  onSignIn: (role?: PortalLoginRole) => void;
  onEnterWorkspace: () => void;
  onOpenOwnerPortal?: () => void;
  onStartRegistration: (
    preselectedPlan?: SubscriptionPlanConfig['id'],
    opts?: { modules?: ModuleKey[]; studentCount?: number }
  ) => void;
}

export const LandingPage: React.FC<LandingPageProps> = ({
  plans,
  pricingRules,
  isSignedIn,
  userEmail,
  userUid,
  pendingInviteId,
  darkMode,
  patronageModalTrigger = 0,
  onToggleDark,
  onSignIn,
  onEnterWorkspace,
  onOpenOwnerPortal,
  onStartRegistration,
}) => {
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
  } | null>(null);
  const [applyForm, setApplyForm] = useState({
    schoolName: '',
    logoUrl: '',
    schoolType: 'Basic School' as SchoolType,
    registrationNumber: '',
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
      maxSize: 240,
      quality: 0.85,
      preserveTransparency: true,
    });
    setApplyForm((prev) => ({ ...prev, logoUrl }));
    e.target.value = '';
  };

  const handleSubmitSchoolApplication = async (e: React.FormEvent) => {
    e.preventDefault();
    setApplyError('');
    if (!applyForm.termsAccepted) {
      setApplyError('Please accept the EDUGAP Terms & Conditions before submitting.');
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
  }, [userEmail]);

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

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      {/* Top Bar Contract: 3 clean zones */}
      <header className="sticky top-0 z-40 border-b border-slate-200/90 bg-white/95 backdrop-blur dark:border-slate-800 dark:bg-slate-950/95">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-8 px-6 py-4">
          <a
            href="#top"
            className="font-display text-xl font-extrabold tracking-tight text-emerald-900 dark:text-emerald-400 whitespace-nowrap shrink-0"
          >
            EDUGAP
          </a>

          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600 dark:text-slate-300">
            <a href="#capabilities" className="hover:text-emerald-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0">
              Capabilities
            </a>
            <a href="#portals" className="hover:text-emerald-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0">
              Portals
            </a>
            <a href="#pricing" className="hover:text-emerald-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0">
              Pricing
            </a>
            <a href="#application-status" className="hover:text-emerald-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0">
              Check Status
            </a>
            <a href="#faq" className="hover:text-emerald-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0">
              FAQ
            </a>
          </nav>

          <div className="flex items-center gap-2.5 shrink-0">
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                setApplyError('');
                setSubmittedRef(null);
                setApplyOpen(true);
              }}
            >
              Register School
            </Button>
            {isSignedIn ? (
              <Button onClick={onEnterWorkspace} size="sm">
                Open Workspace
              </Button>
            ) : (
              <Button onClick={() => onSignIn()} size="sm">
                School Login
              </Button>
            )}
          </div>
        </div>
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

      {/* Purpose Hero Section */}
      <section id="top" className="mx-auto max-w-7xl px-6 pt-12 pb-16 lg:pt-16 lg:pb-20">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-stretch">
          <div className="lg:col-span-6 flex flex-col justify-center space-y-6">
            <div className="flex items-center gap-2 text-xs font-medium text-emerald-800 dark:text-emerald-400">
              <span>EDUGAP School Management System</span>
              <span aria-hidden="true">·</span>
              <span>G’GAP Business Enterprise</span>
            </div>

            <h1
              className="font-display font-bold tracking-tight text-slate-950 dark:text-white leading-[1.08]"
              style={{ fontSize: 'clamp(2.25rem, 4vw, 3.5rem)', textWrap: 'balance' }}
            >
              One isolated platform to run school academics, finances, staff, and parent communication.
            </h1>

            <p className="max-w-xl text-base leading-relaxed text-slate-600 dark:text-slate-300">
              Built for Nursery, Primary, JHS, SHS, Technical, and Tertiary institutions. Every registered school runs in its own isolated portal with student profiles, examination report cards, double-entry fee accounting, payroll, bulk SMS, teacher chat, and parent monitoring.
            </p>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <Button
                size="lg"
                onClick={() => {
                  setApplyError('');
                  setSubmittedRef(null);
                  setApplyOpen(true);
                }}
              >
                Apply / Register Your School
                <ArrowRight className="h-4 w-4" />
              </Button>
              <Button
                size="lg"
                variant="outline"
                onClick={() => onSignIn('Parent')}
              >
                Existing School Login
              </Button>
              <Button
                size="lg"
                variant="outline"
                onClick={() => openInquiryWithPlan('STANDARD')}
              >
                Request Custom Quote
              </Button>
              <PWAInstallButton />
              <button
                type="button"
                onClick={onToggleDark}
                className="inline-flex h-11 items-center gap-1.5 rounded-lg border border-slate-300 px-4 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-900 cursor-pointer whitespace-nowrap shrink-0"
              >
                {darkMode ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
                <span>{darkMode ? 'Light' : 'Dark'}</span>
              </button>
            </div>
          </div>

          <div className="lg:col-span-6">
            <div className="relative h-full min-h-[320px] overflow-hidden rounded-2xl border border-slate-200 dark:border-slate-800 bg-emerald-950">
              <img
                src="/src/assets/images/hero_campus_ghana_1796312511595.jpg"
                alt="School campus environment managed on EDUGAP"
                referrerPolicy="no-referrer"
                className="h-full w-full object-cover"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-slate-950/75 via-slate-950/15 to-transparent" />
              <div className="absolute bottom-5 left-5 right-5 text-white">
                <p className="text-sm font-semibold">
                  Independent Multi-Tenant School Architecture
                </p>
                <p className="mt-1 text-xs text-slate-200">
                  Dedicated school code, branding, fee structures, academic terms, and SMS Sender ID per institution.
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* What EDUGAP Can Do */}
      <section id="capabilities" className="border-t border-slate-200 bg-white py-16 dark:border-slate-800 dark:bg-slate-900/40">
        <div className="mx-auto max-w-7xl px-6 space-y-10">
          <div className="max-w-2xl">
            <p className="text-xs font-semibold text-emerald-800 dark:text-emerald-400">01. What EDUGAP Can Do</p>
            <h2 className="mt-2 font-display text-3xl font-bold tracking-tight text-slate-950 dark:text-white">
              Complete administrative, academic, and financial capabilities.
            </h2>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <Card className="lg:col-span-5 p-6 space-y-3">
              <GraduationCap className="h-5 w-5 text-emerald-800 dark:text-emerald-400" />
              <h3 className="text-base font-semibold text-slate-950 dark:text-white">
                Students, Academics &amp; Examinations
              </h3>
              <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                Admit students with passport photos and ID cards, upload curriculum subjects from Excel, configure custom 100% assessment weights, approve broadsheets, and print official PDF terminal report cards.
              </p>
            </Card>

            <Card className="lg:col-span-7 p-6 space-y-3">
              <CreditCard className="h-5 w-5 text-emerald-800 dark:text-emerald-400" />
              <h3 className="text-base font-semibold text-slate-950 dark:text-white">
                Student Fees, Double-Entry Accounting &amp; HR Payroll
              </h3>
              <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                Generate term invoices, record partial or full payments (Cash, Bank, Mobile Money, Paystack, Hubtel), post balanced journal entries to your Chart of Accounts, track expenses, and run monthly staff payroll with PDF payslips.
              </p>
            </Card>

            <Card className="lg:col-span-6 p-6 space-y-3">
              <MessageSquare className="h-5 w-5 text-emerald-800 dark:text-emerald-400" />
              <h3 className="text-base font-semibold text-slate-950 dark:text-white">
                Bulk SMS, Staff Chat Room &amp; Attendance
              </h3>
              <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                Dispatch bulk SMS to parents, teachers, and external contacts using your school’s Sender ID, communicate inside group or direct staff chat rooms, and log daily student/staff attendance and QR gate scans.
              </p>
            </Card>

            <Card className="lg:col-span-6 p-6 space-y-3">
              <Building2 className="h-5 w-5 text-emerald-800 dark:text-emerald-400" />
              <h3 className="text-base font-semibold text-slate-950 dark:text-white">
                Campus Operations &amp; Audit Control
              </h3>
              <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                Manage library book circulation, inventory and fixed assets, transport fleet routes, boarding houses, clinic and welfare notes, e-learning materials, and immutable school audit logs.
              </p>
            </Card>
          </div>
        </div>
      </section>

      {/* Dedicated Role Portals */}
      <section id="portals" className="py-16">
        <div className="mx-auto max-w-7xl px-6 space-y-8">
          <div className="max-w-2xl">
            <p className="text-xs font-semibold text-emerald-800 dark:text-emerald-400">02. Dedicated Workspaces</p>
            <h2 className="mt-2 font-display text-3xl font-bold tracking-tight text-slate-950 dark:text-white">
              Role-scoped portals for every stakeholder.
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {[
              {
                icon: ShieldCheck,
                title: 'School Administrator & Proprietor',
                desc: 'Full tenant control, custom setup, fee and exam approvals, parent complaint inbox, staff permissions, and analytics.',
              },
              {
                icon: FileSpreadsheet,
                title: 'Accountant & Bursar',
                desc: 'Fee templates, student billing, receipts, expense tracking, double-entry general ledger, and monthly payroll.',
              },
              {
                icon: BookOpen,
                title: 'Teachers Portal',
                desc: 'Scoped strictly to assigned classes and subjects for mark entry, class attendance, timetables, learning notes, and group or direct chat.',
              },
              {
                icon: Users,
                title: 'Parent Portal',
                desc: 'Monitor attendance, exam scores, fee invoices, and receipts, and submit complaints directly to the School Administrator.',
              },
              {
                icon: Lock,
                title: 'Student Portal',
                desc: 'View personal profile, class timetable, published grades, learning materials, assignments, and online quizzes.',
              },
              {
                icon: GraduationCap,
                title: 'Central Platform Owner',
                desc: 'Manage school registrations, custom pricing rules, per-student and per-module fees, and platform announcements.',
              },
            ].map((item) => (
              <Card key={item.title} className="p-6 space-y-2">
                <item.icon className="h-5 w-5 text-emerald-800 dark:text-emerald-400" />
                <h3 className="text-base font-semibold text-slate-950 dark:text-white">{item.title}</h3>
                <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">{item.desc}</p>
              </Card>
            ))}
          </div>
        </div>
      </section>

      {/* Subscription Pricing Section */}
      <section id="pricing" className="border-t border-slate-200 bg-white py-16 dark:border-slate-800 dark:bg-slate-900/40">
        <div className="mx-auto max-w-7xl px-6">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-6">
            <div>
              <p className="text-xs font-semibold text-emerald-800 dark:text-emerald-400">03. Pricing</p>
              <h2 className="mt-2 font-display text-3xl font-bold tracking-tight text-slate-950 dark:text-white">
                Transparent packages &amp; per-student pricing.
              </h2>
            </div>

            <div className="inline-flex items-center gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800 self-start">
              {(['monthly', 'quarterly', 'annual'] as BillingCycle[]).map((cycle) => (
                <button
                  key={cycle}
                  type="button"
                  onClick={() => setBillingCycle(cycle)}
                  className={`rounded-md px-3.5 py-1.5 text-xs font-medium capitalize transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    billingCycle === cycle
                      ? 'bg-white text-emerald-950 shadow-sm dark:bg-slate-900 dark:text-white'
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
                    isFeatured ? 'border-emerald-800 ring-1 ring-emerald-800 dark:border-emerald-500 dark:ring-emerald-500' : ''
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
                        <div className="mt-1 text-xs font-medium text-emerald-800 dark:text-emerald-400 tabular-nums">
                          + {formatMoney(perStudent, pricingRules.currency)} per student · + required modules
                        </div>
                      )}
                    </div>

                    <div className="mt-4 border-t border-slate-200 pt-4 text-xs text-slate-600 dark:border-slate-800 dark:text-slate-300 space-y-2">
                      <div className="flex items-center gap-2 font-medium text-slate-900 dark:text-white">
                        <Check className="h-3.5 w-3.5 text-emerald-700 dark:text-emerald-400 shrink-0" />
                        <span className="tabular-nums">Up to {plan.maxStudents.toLocaleString()} students</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <Check className="h-3.5 w-3.5 text-emerald-700 dark:text-emerald-400 shrink-0" />
                        <span>{plan.includedModules.length} active modules</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <Check className="h-3.5 w-3.5 text-emerald-700 dark:text-emerald-400 shrink-0" />
                        <span>PDF reports &amp; Excel imports</span>
                      </div>
                    </div>
                  </div>

                  <Button
                    className="mt-6 w-full"
                    variant={isFeatured ? 'primary' : 'outline'}
                    onClick={() => (isSignedIn ? onStartRegistration(plan.id) : onSignIn())}
                  >
                    Select {plan.name}
                  </Button>
                </Card>
              );
            })}
          </div>

          {/* Interactive Custom School Requirements & Per-Student Calculator */}
          <Card className="mt-8 p-6 sm:p-8 space-y-5 border-emerald-200 dark:border-emerald-900/60">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div>
                <p className="text-xs font-semibold text-emerald-800 dark:text-emerald-400">
                  Custom Per-Student &amp; Feature Pricing
                </p>
                <h3 className="font-display text-xl font-bold text-slate-950 dark:text-white">
                  Calculate Your School Price
                </h3>
              </div>
              <div className="flex items-center gap-3">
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
                    className={`flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs font-medium cursor-pointer text-left ${
                      checked
                        ? 'border-emerald-700 bg-emerald-50 text-emerald-950 dark:border-emerald-600 dark:bg-emerald-950/40 dark:text-emerald-200'
                        : 'border-slate-200 text-slate-600 dark:border-slate-800 dark:text-slate-400'
                    }`}
                  >
                    <span className="flex items-center gap-2 truncate">
                      <Check className={`h-3.5 w-3.5 shrink-0 ${checked ? 'opacity-100 text-emerald-700 dark:text-emerald-400' : 'opacity-20'}`} />
                      <span className="truncate">{mod.label}</span>
                    </span>
                    <span className="font-mono text-[11px] tabular-nums shrink-0">
                      {monthlyFee === 0 ? 'Included' : `${formatMoney(monthlyFee, pricingRules.currency)}/mo`}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 rounded-xl bg-slate-100 px-5 py-4 dark:bg-slate-800/80">
              <div className="space-y-1 text-xs">
                <div className="text-slate-600 dark:text-slate-300 tabular-nums">
                  Student Seats ({calcStudents} × {formatMoney(customQuote.perStudentRate, pricingRules.currency)}):{' '}
                  <strong className="font-mono">{formatMoney(customQuote.studentSeatCost, pricingRules.currency)}</strong>
                  <span className="mx-2" aria-hidden="true">·</span>
                  Selected Modules ({calcModules.length}):{' '}
                  <strong className="font-mono">{formatMoney(customQuote.moduleCost, pricingRules.currency)}</strong>
                </div>
                <div className="font-display text-lg font-bold text-emerald-900 dark:text-emerald-300 tabular-nums">
                  Estimated Total: {formatMoney(customQuote.finalTotal, pricingRules.currency)} / {billingCycle}
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button variant="outline" onClick={() => openInquiryWithPlan('CUSTOM')}>
                  Request Onboarding Quote
                </Button>
                <Button
                  onClick={() =>
                    isSignedIn
                      ? onStartRegistration('CUSTOM', { modules: calcModules, studentCount: calcStudents })
                      : onSignIn('School Administrator')
                  }
                >
                  Register With Selected Features <ArrowRight className="h-4 w-4" />
                </Button>
              </div>
            </div>
          </Card>
        </div>
      </section>

      {/* Application Status Checker Section */}
      <section id="application-status" className="py-14 border-t border-slate-200 dark:border-slate-800">
        <div className="mx-auto max-w-4xl px-6 space-y-5">
          <div className="text-center space-y-1.5">
            <p className="text-xs font-semibold text-emerald-800 dark:text-emerald-400">04. Track Your School Application</p>
            <h2 className="font-display text-2xl font-bold text-slate-950 dark:text-white">
              Check School Registration Status
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Enter your Application Reference Number (e.g. APP-EDG-123456) to check Platform Owner review progress.
            </p>
          </div>

          <Card className="p-6 space-y-4">
            <form onSubmit={handleCheckStatus} className="flex flex-col sm:flex-row gap-3">
              <Input
                placeholder="Enter Reference Number (e.g. APP-EDG-123456)"
                className="font-mono uppercase"
                value={statusRefInput}
                onChange={(e) => setStatusRefInput(e.target.value)}
              />
              <Button type="submit" disabled={statusChecking} className="shrink-0">
                <Search className="h-4 w-4" />
                {statusChecking ? 'Checking...' : 'Check Status'}
              </Button>
            </form>

            {statusNotFound && (
              <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-200 flex items-center gap-2">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>No school registration request matched reference &ldquo;{statusRefInput.trim().toUpperCase()}&rdquo;. Verify the code or contact EDUGAP support.</span>
              </div>
            )}

            {statusResult && (() => {
              const badgeColor: Record<SchoolApplicationStatus, string> = {
                'Pending Review': 'border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-200',
                'Under Review': 'border-sky-200 bg-sky-50 text-sky-900 dark:border-sky-900 dark:bg-sky-950/30 dark:text-sky-200',
                'Approved': 'border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-200',
                'Rejected': 'border-red-200 bg-red-50 text-red-900 dark:border-red-900 dark:bg-red-950/30 dark:text-red-200',
                'Suspended': 'border-red-200 bg-red-50 text-red-900 dark:border-red-900 dark:bg-red-950/30 dark:text-red-200',
              };
              return (
                <div className={`rounded-xl border p-4 text-xs space-y-2 ${badgeColor[statusResult.status]}`}>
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
                    <div className="pt-1">
                      <Button size="sm" onClick={() => onSignIn('School Administrator')}>
                        Proceed to Administrator Login
                      </Button>
                    </div>
                  )}
                </div>
              );
            })()}
          </Card>
        </div>
      </section>

      {/* Contact, Support & FAQ Section */}
      <section id="faq" className="border-t border-slate-200 bg-white py-14 dark:border-slate-800 dark:bg-slate-900/40">
        <div className="mx-auto max-w-7xl px-6 grid grid-cols-1 lg:grid-cols-12 gap-8">
          <div className="lg:col-span-7 space-y-4">
            <p className="text-xs font-semibold text-emerald-800 dark:text-emerald-400">05. Frequently Asked Questions</p>
            <h2 className="font-display text-2xl font-bold text-slate-950 dark:text-white">
              Onboarding, Privacy &amp; Multi-School Isolation
            </h2>
            <div className="space-y-3 text-xs">
              {[
                {
                  q: 'How does school approval work on EDUGAP?',
                  a: 'Schools submit an application using the Register School form and receive a reference number (APP-EDG-...). Once the Platform Owner approves the school, its isolated tenant, unique School ID, and School Administrator activation link are issued automatically.',
                },
                {
                  q: 'How do teachers and non-teaching staff join their school?',
                  a: 'The School Administrator generates a staff registration link (/join-school/...) inside Staff & HR Management. Staff submit their profile and wait for Administrator verification before portal access is unlocked.',
                },
                {
                  q: 'How do parents receive access to view their children?',
                  a: 'Immediately upon admitting a student, EDUGAP links Father, Mother, and/or Guardian contacts and sends a secure Parent Portal invite via SMS. Parents with multiple wards see only their own children.',
                },
                {
                  q: 'Can each school use its own branding and SMS Sender ID?',
                  a: 'Yes. Each school uploads its official logo (shown on portals, student ID cards, and terminal reports) and sets a custom SMS Sender ID for notifications.',
                },
              ].map((item) => (
                <Card key={item.q} className="p-4 space-y-1.5">
                  <div className="font-semibold text-slate-950 dark:text-white flex items-center gap-2">
                    <HelpCircle className="h-3.5 w-3.5 text-emerald-700 dark:text-emerald-400 shrink-0" />
                    <span>{item.q}</span>
                  </div>
                  <p className="text-slate-600 dark:text-slate-300 leading-relaxed pl-5">{item.a}</p>
                </Card>
              ))}
            </div>
          </div>

          <div className="lg:col-span-5">
            <Card className="p-6 space-y-4 h-full flex flex-col justify-between">
              <div className="space-y-3">
                <p className="text-xs font-semibold text-emerald-800 dark:text-emerald-400">06. Contact &amp; Support</p>
                <h3 className="font-display text-xl font-bold text-slate-950 dark:text-white">
                  G’GAP Business Enterprise Desk
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  Need onboarding assistance, school pricing customization, or help reactivating an administrator invite? Reach the EDUGAP Platform Team directly.
                </p>
                <div className="space-y-2 pt-2 text-xs">
                  <div className="flex items-center gap-2.5 text-slate-700 dark:text-slate-200">
                    <Mail className="h-4 w-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
                    <span>godsentbuz@gmail.com</span>
                  </div>
                  <div className="flex items-center gap-2.5 text-slate-700 dark:text-slate-200">
                    <Phone className="h-4 w-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
                    <span>Onboarding &amp; Arkesel SMS Support Desk</span>
                  </div>
                  <div className="flex items-center gap-2.5 text-slate-700 dark:text-slate-200">
                    <Clock className="h-4 w-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
                    <span>Mon – Sat · Application review &amp; school activation</span>
                  </div>
                </div>
              </div>
              <div className="flex flex-wrap gap-2 pt-4">
                <Button size="sm" onClick={() => { setApplyError(''); setSubmittedRef(null); setApplyOpen(true); }}>
                  Apply for Your School
                </Button>
                <Button size="sm" variant="outline" onClick={() => openInquiryWithPlan('STANDARD')}>
                  Request Setup / Quote
                </Button>
              </div>
            </Card>
          </div>
        </div>
      </section>

      {/* Quiet Footer */}
      <footer className="border-t border-slate-200 bg-white py-8 dark:border-slate-800 dark:bg-slate-950">
        <div className="mx-auto max-w-7xl px-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-xs text-slate-500 dark:text-slate-400">
          <div>
            <span className="font-display font-bold text-slate-900 dark:text-white">EDUGAP</span>
            <span className="mx-2" aria-hidden="true">·</span>
            <span>G’GAP BUSINESS ENTERPRISE</span>
          </div>
          <div className="flex items-center gap-4">
            {onOpenOwnerPortal && (
              <button
                type="button"
                onClick={onOpenOwnerPortal}
                className="hover:text-emerald-800 dark:hover:text-emerald-400 cursor-pointer"
              >
                Platform Owner Portal
              </button>
            )}
            <span>© {new Date().getFullYear()} G’GAP BUSINESS ENTERPRISE</span>
          </div>
        </div>
      </footer>

      {/* Formal School Registration Application Modal */}
      <Modal
        open={applyOpen}
        onClose={() => setApplyOpen(false)}
        title="Register Your School on EDUGAP"
        subtitle="Submit your institution's official application for Platform Owner review and tenant activation"
        maxWidth="max-w-3xl"
      >
        {submittedRef ? (
          <div className="space-y-4 py-4 text-center">
            <CheckCircle2 className="h-12 w-12 text-emerald-700 dark:text-emerald-400 mx-auto" />
            <h3 className="font-display text-xl font-bold text-slate-950 dark:text-white">
              School Application Submitted!
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-300 max-w-md mx-auto leading-relaxed">
              Your application for <strong>{submittedRef.schoolName}</strong> has been received and queued for Platform Owner review. Save your reference number below to track approval status:
            </p>
            <div className="inline-block rounded-xl border border-emerald-300 bg-emerald-50 px-6 py-3 font-mono text-lg font-bold text-emerald-950 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200">
              {submittedRef.referenceNumber}
            </div>
            <p className="text-[11px] text-slate-500">
              SMS confirmation status: <span className="font-mono">{submittedRef.smsStatus}</span>
              {submittedRef.smsStatus !== 'delivered' && ' (Save your reference number above; SMS requires Arkesel key on server)'}
            </p>
            <div className="flex justify-center gap-2 pt-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => navigator.clipboard?.writeText(submittedRef.referenceNumber)}
              >
                Copy Reference
              </Button>
              <Button size="sm" onClick={() => setApplyOpen(false)}>
                Done
              </Button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmitSchoolApplication} className="space-y-4 text-xs">
            {/* Official School Logo */}
            <div className="flex flex-wrap items-center gap-4 rounded-xl border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/60">
              <div className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900">
                {applyForm.logoUrl ? (
                  <img src={applyForm.logoUrl} alt="School logo preview" className="h-full w-full object-contain p-1" />
                ) : (
                  <Building2 className="h-6 w-6 text-slate-400" />
                )}
              </div>
              <div className="space-y-1">
                <div className="font-semibold">Official School Logo (Optional)</div>
                <div className="flex items-center gap-2">
                  <label className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 cursor-pointer">
                    <ImagePlus className="h-3.5 w-3.5" />
                    <span>{applyForm.logoUrl ? 'Change Logo' : 'Upload Logo'}</span>
                    <input type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" className="hidden" onChange={handleApplyLogo} />
                  </label>
                  {applyForm.logoUrl && (
                    <Button type="button" size="sm" variant="ghost" onClick={() => setApplyForm({ ...applyForm, logoUrl: '' })}>
                      <X className="h-3.5 w-3.5" /> Remove
                    </Button>
                  )}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block font-medium mb-1">Official School Name *</label>
                <Input required placeholder="e.g. St. Theresa's Academy" value={applyForm.schoolName} onChange={(e) => setApplyForm({ ...applyForm, schoolName: e.target.value })} />
              </div>
              <div>
                <label className="block font-medium mb-1">School Type *</label>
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
              <div>
                <label className="block font-medium mb-1">School Registration Number (Optional)</label>
                <Input placeholder="GES / MOE / Business Reg No." value={applyForm.registrationNumber} onChange={(e) => setApplyForm({ ...applyForm, registrationNumber: e.target.value })} />
              </div>
              <div>
                <label className="block font-medium mb-1">Region *</label>
                <Input required placeholder="e.g. Greater Accra" value={applyForm.region} onChange={(e) => setApplyForm({ ...applyForm, region: e.target.value })} />
              </div>
              <div>
                <label className="block font-medium mb-1">District *</label>
                <Input required placeholder="e.g. Ayawaso West" value={applyForm.district} onChange={(e) => setApplyForm({ ...applyForm, district: e.target.value })} />
              </div>
              <div>
                <label className="block font-medium mb-1">Town / Location *</label>
                <Input required placeholder="e.g. East Legon, Accra" value={applyForm.town} onChange={(e) => setApplyForm({ ...applyForm, town: e.target.value })} />
              </div>
              <div className="sm:col-span-2">
                <label className="block font-medium mb-1">Physical Address *</label>
                <Input required placeholder="Street / Digital Address (e.g. GA-123-4567)" value={applyForm.address} onChange={(e) => setApplyForm({ ...applyForm, address: e.target.value })} />
              </div>
              <div>
                <label className="block font-medium mb-1">Official School Email *</label>
                <Input type="email" required placeholder="info@school.edu.gh" value={applyForm.officialEmail} onChange={(e) => setApplyForm({ ...applyForm, officialEmail: e.target.value })} />
              </div>
              <div>
                <label className="block font-medium mb-1">School Contact Number *</label>
                <Input required placeholder="+233 24 000 0000" value={applyForm.phone} onChange={(e) => setApplyForm({ ...applyForm, phone: e.target.value })} />
              </div>
              <div>
                <label className="block font-medium mb-1">Headteacher / Principal Full Name *</label>
                <Input required placeholder="e.g. Mrs. Grace Mensah" value={applyForm.headteacherName} onChange={(e) => setApplyForm({ ...applyForm, headteacherName: e.target.value })} />
              </div>
              <div>
                <label className="block font-medium mb-1">Proposed School Admin Full Name *</label>
                <Input required placeholder="Primary IT / System Administrator" value={applyForm.proposedAdminName} onChange={(e) => setApplyForm({ ...applyForm, proposedAdminName: e.target.value })} />
              </div>
              <div>
                <label className="block font-medium mb-1">Proposed Admin Email *</label>
                <Input type="email" required placeholder="admin@school.edu.gh" value={applyForm.proposedAdminEmail} onChange={(e) => setApplyForm({ ...applyForm, proposedAdminEmail: e.target.value })} />
              </div>
              <div>
                <label className="block font-medium mb-1">Proposed Admin Phone *</label>
                <Input required placeholder="+233 24 000 0000" value={applyForm.proposedAdminPhone} onChange={(e) => setApplyForm({ ...applyForm, proposedAdminPhone: e.target.value })} />
              </div>
              <div>
                <label className="block font-medium mb-1">Number of Students *</label>
                <Input type="number" min={1} required value={applyForm.studentCount} onChange={(e) => setApplyForm({ ...applyForm, studentCount: Number(e.target.value) })} />
              </div>
              <div>
                <label className="block font-medium mb-1">Number of Staff *</label>
                <Input type="number" min={1} required value={applyForm.staffCount} onChange={(e) => setApplyForm({ ...applyForm, staffCount: Number(e.target.value) })} />
              </div>
            </div>

            <div>
              <label className="block font-medium mb-1">Additional Information (Optional)</label>
              <Textarea
                className="min-h-[64px]"
                placeholder="Preferred SMS Sender ID, boarding facilities, special modules or onboarding notes..."
                value={applyForm.additionalInfo}
                onChange={(e) => setApplyForm({ ...applyForm, additionalInfo: e.target.value })}
              />
            </div>

            <label className="flex items-start gap-2 cursor-pointer rounded-lg border border-slate-200 p-2.5 dark:border-slate-800">
              <input
                type="checkbox"
                className="mt-0.5"
                checked={applyForm.termsAccepted}
                onChange={(e) => setApplyForm({ ...applyForm, termsAccepted: e.target.checked })}
              />
              <span>
                I confirm that the above school details are accurate and I accept the EDUGAP Multi-Tenant Terms of Service, Privacy Policy, and Platform Owner verification process.
              </span>
            </label>

            {applyError && (
              <div className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2 text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">
                {applyError}
              </div>
            )}

            <div className="flex justify-end gap-2 pt-1">
              <Button type="button" variant="outline" onClick={() => setApplyOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={applySubmitting}>
                {applySubmitting ? 'Submitting Application...' : 'Submit School Application'}
              </Button>
            </div>
          </form>
        )}
      </Modal>

      <Modal
        open={inquiryOpen}
        onClose={() => setInquiryOpen(false)}
        title="Patronize EDUGAP — School Onboarding Inquiry"
        subtitle="Send your school requirements directly to G’GAP Business Enterprise for fast onboarding and pricing setup."
        maxWidth="max-w-xl"
        compact
      >
        <form onSubmit={handleSubmitInquiry} className="space-y-3 text-xs">
          {inquirySuccess && (
            <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200">
              {inquirySuccess}
            </div>
          )}
          {inquiryError && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">
              {inquiryError}
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div>
              <label className="block font-medium mb-1">School Name *</label>
              <Input
                required
                className="h-9 text-xs"
                placeholder="e.g. St. Peter’s Model School"
                value={inquiryForm.schoolName}
                onChange={(e) => setInquiryForm({ ...inquiryForm, schoolName: e.target.value })}
              />
            </div>
            <div>
              <label className="block font-medium mb-1">School Type *</label>
              <Select
                className="h-9 text-xs"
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
              <label className="block font-medium mb-1">Your Full Name *</label>
              <Input
                required
                className="h-9 text-xs"
                placeholder="e.g. Kwame Mensah"
                value={inquiryForm.contactName}
                onChange={(e) => setInquiryForm({ ...inquiryForm, contactName: e.target.value })}
              />
            </div>
            <div>
              <label className="block font-medium mb-1">Role at School</label>
              <Input
                className="h-9 text-xs"
                placeholder="Proprietor / Headteacher / Admin"
                value={inquiryForm.contactRole}
                onChange={(e) => setInquiryForm({ ...inquiryForm, contactRole: e.target.value })}
              />
            </div>
            <div>
              <label className="block font-medium mb-1">Phone / WhatsApp Number *</label>
              <Input
                required
                className="h-9 text-xs"
                placeholder="+233 24 000 0000"
                value={inquiryForm.phone}
                onChange={(e) => setInquiryForm({ ...inquiryForm, phone: e.target.value })}
              />
            </div>
            <div>
              <label className="block font-medium mb-1">Email Address *</label>
              <Input
                required
                type="email"
                className="h-9 text-xs"
                placeholder="headteacher@school.edu.gh"
                value={inquiryForm.email}
                onChange={(e) => setInquiryForm({ ...inquiryForm, email: e.target.value })}
              />
            </div>
            <div>
              <label className="block font-medium mb-1">Town / City</label>
              <Input
                className="h-9 text-xs"
                placeholder="Accra / Kumasi / Takoradi"
                value={inquiryForm.town}
                onChange={(e) => setInquiryForm({ ...inquiryForm, town: e.target.value })}
              />
            </div>
            <div>
              <label className="block font-medium mb-1">Preferred Plan ({calcStudents} students)</label>
              <Select
                className="h-9 text-xs"
                value={inquiryForm.preferredPlan}
                onChange={(e) => setInquiryForm({ ...inquiryForm, preferredPlan: e.target.value as SubscriptionPlanId })}
              >
                {plans.map((p) => (
                  <option key={p.id} value={p.id}>{p.name}</option>
                ))}
                <option value="CUSTOM">CUSTOM ({calcModules.length} selected modules)</option>
              </Select>
            </div>
          </div>
          <div>
            <label className="block font-medium mb-1">What your school wants EDUGAP to handle</label>
            <Textarea
              className="min-h-[68px] text-xs"
              placeholder="Mention student count, SMS Sender ID preference, fees/accounting, or boarding needs..."
              value={inquiryForm.notes}
              onChange={(e) => setInquiryForm({ ...inquiryForm, notes: e.target.value })}
            />
          </div>
          <div className="flex items-center justify-end gap-2 pt-1">
            <Button type="button" variant="outline" size="sm" onClick={() => setInquiryOpen(false)}>
              Close
            </Button>
            <Button type="submit" size="sm" disabled={inquirySubmitting}>
              {inquirySubmitting ? 'Submitting...' : 'Submit School Inquiry'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
