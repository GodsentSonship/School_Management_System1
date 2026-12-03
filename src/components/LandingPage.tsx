import React, { useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  Building2,
  Check,
  CreditCard,
  FileSpreadsheet,
  GraduationCap,
  Lock,
  MessageSquare,
  Moon,
  ShieldCheck,
  Sun,
  Users,
} from 'lucide-react';
import type {
  BillingCycle,
  ModuleKey,
  PlatformPricingRules,
  SchoolType,
  SubscriptionPlanConfig,
  SubscriptionPlanId,
} from '../types/edugap';
import type { PortalLoginRole } from './PortalAuthModal';
import {
  ALL_MODULES,
  calculateSchoolSubscriptionQuote,
  submitPatronageLead,
} from '../services/edugapService';
import { Button, Card, Input, Modal, PWAInstallButton, Select, Textarea } from './ui/Primitives';
import { formatMoney } from '../lib/utils';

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
          </nav>

          <div className="flex items-center gap-3 shrink-0">
            {isSignedIn ? (
              <Button onClick={onEnterWorkspace} size="sm">
                Open Workspace
              </Button>
            ) : (
              <Button onClick={() => onSignIn()} size="sm">
                Sign In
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
                onClick={() => (isSignedIn ? onStartRegistration() : onSignIn('School Administrator'))}
              >
                {isSignedIn ? 'Register Your School' : 'Sign In & Register School'}
                <ArrowRight className="h-4 w-4" />
              </Button>
              <Button
                size="lg"
                variant="outline"
                onClick={() => openInquiryWithPlan('STANDARD')}
              >
                Request School Setup / Patronize EDUGAP
              </Button>
              <Button
                size="lg"
                variant="outline"
                onClick={() => onSignIn('Parent')}
              >
                Teacher / Parent / Student Sign In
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

      {/* Quiet Footer */}
      <footer className="border-t border-slate-200 bg-white py-8 dark:border-slate-800 dark:bg-slate-950">
        <div className="mx-auto max-w-7xl px-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-xs text-slate-500 dark:text-slate-400">
          <div>
            <span className="font-display font-bold text-slate-900 dark:text-white">EDUGAP</span>
            <span className="mx-2" aria-hidden="true">·</span>
            <span>G’GAP BUSINESS ENTERPRISE</span>
          </div>
          <div>© {new Date().getFullYear()} G’GAP BUSINESS ENTERPRISE</div>
        </div>
      </footer>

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
                <option value="Nursery and Kindergarten">Nursery and Kindergarten</option>
                <option value="Primary School">Primary School</option>
                <option value="Junior High School">Junior High School</option>
                <option value="Senior High School">Senior High School</option>
                <option value="Technical and Vocational">Technical and Vocational</option>
                <option value="College and University">College and University</option>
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
