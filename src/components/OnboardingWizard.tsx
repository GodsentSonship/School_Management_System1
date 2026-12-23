import React, { useMemo, useState } from 'react';
import { ArrowLeft, ArrowRight, Building2, Check, FileSpreadsheet, ImagePlus, MessageSquare, Plus, Trash2, X } from 'lucide-react';
import type {
  AssessmentComponent,
  BillingCycle,
  FeeStructure,
  ModuleKey,
  PlatformPricingRules,
  School,
  SchoolType,
  SubscriptionPlanConfig,
  SubscriptionPlanId,
} from '../types/edugap';
import {
  ALL_MODULES,
  calculateSchoolSubscriptionQuote,
  DEFAULT_ASSESSMENT_COMPONENTS,
  DEFAULT_GRADING_SCALE,
  registerSchoolTenant,
} from '../services/edugapService';
import { formatMoney, readAndCompressImageFile } from '../lib/utils';
import { Button, Card, Input, PWAInstallButton, Select } from './ui/Primitives';
import { LocationCascadeFields } from './ui/SearchableSelect';

interface OnboardingWizardProps {
  ownerUid: string;
  ownerEmail: string;
  ownerName: string;
  plans: SubscriptionPlanConfig[];
  pricingRules: PlatformPricingRules;
  initialPlan?: SubscriptionPlanId;
  initialModules?: ModuleKey[];
  initialStudentCount?: number;
  onCancel?: () => void;
  onComplete: (school: School) => void;
}

const SCHOOL_TYPES: SchoolType[] = [
  'Nursery and Kindergarten',
  'Primary School',
  'Junior High School',
  'Senior High School',
  'Technical and Vocational',
  'College and University',
];

function deriveSchoolInitials(schoolName: string): string {
  const words = schoolName
    .trim()
    .split(/\s+/)
    .map((w) => w.replace(/[^a-zA-Z0-9]/g, ''))
    .filter(Boolean);
  if (words.length >= 2) {
    const initials = words.map((w) => w[0]).join('').toUpperCase();
    if (initials.length >= 3) return initials.slice(0, 11);
  }
  return schoolName.replace(/[^a-zA-Z0-9]/g, '').slice(0, 11).toUpperCase();
}

export const OnboardingWizard: React.FC<OnboardingWizardProps> = ({
  ownerUid,
  ownerEmail,
  ownerName,
  plans,
  pricingRules,
  initialPlan = 'STANDARD',
  initialModules,
  initialStudentCount,
  onCancel,
  onComplete,
}) => {
  const [step, setStep] = useState(1);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  // Step 1: School Identity, Location & SMS Configuration
  const [name, setName] = useState('');
  const [schoolType, setSchoolType] = useState<SchoolType>('Senior High School');
  const [registrationNumber, setRegistrationNumber] = useState('');
  const [country, setCountry] = useState('Ghana');
  const [region, setRegion] = useState('Greater Accra');
  const [district, setDistrict] = useState('Accra Metropolitan');
  const [town, setTown] = useState('East Legon');
  const [address, setAddress] = useState('');
  const [email, setEmail] = useState(ownerEmail);
  const [phone, setPhone] = useState('+233 ');
  const [website, setWebsite] = useState('');
  const [proprietorName, setProprietorName] = useState(ownerName);
  const [headteacherName, setHeadteacherName] = useState(ownerName);
  const [currency, setCurrency] = useState('GHS');
  const [logoUrl, setLogoUrl] = useState('');
  const [workingDays, setWorkingDays] = useState<string[]>(['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday']);

  // SMS Sender ID & Notification Targets (configured during registration by school administrator)
  const [smsEnabled, setSmsEnabled] = useState<boolean>(initialModules ? initialModules.includes('sms') : true);
  const [smsSenderId, setSmsSenderId] = useState('');
  const [smsSenderIdTouched, setSmsSenderIdTouched] = useState(false);
  const [smsNotificationTargets, setSmsNotificationTargets] = useState<('parents' | 'teachers' | 'others')[]>([
    'parents',
    'teachers',
  ]);

  // Step 2: Plan, Student Count & Activated Modules
  const [selectedPlan, setSelectedPlan] = useState<SubscriptionPlanId>(initialPlan);
  const [billingCycle, setBillingCycle] = useState<BillingCycle>('annual');
  const [estimatedStudentCount, setEstimatedStudentCount] = useState<number>(initialStudentCount ?? 150);
  const defaultPlanObj = plans.find((p) => p.id === initialPlan) || plans[1] || plans[0];
  const [enabledModules, setEnabledModules] = useState<ModuleKey[]>(() => {
    const base = initialModules && initialModules.length > 0 ? initialModules : defaultPlanObj.includedModules;
    if (!base.includes('sms')) return [...base, 'sms'];
    return base;
  });

  // Step 3: Academic Year, Terms & Classes (Subjects are loaded/imported after setup)
  const [academicYearName, setAcademicYearName] = useState('2026/2027 Academic Year');
  const [academicYearStart, setAcademicYearStart] = useState('2026-09-01');
  const [academicYearEnd, setAcademicYearEnd] = useState('2027-07-31');
  const [termName, setTermName] = useState('Term 1');
  const [termStart, setTermStart] = useState('2026-09-07');
  const [termEnd, setTermEnd] = useState('2026-12-18');
  const [reopeningDate, setReopeningDate] = useState('2027-01-12');

  const [classes, setClasses] = useState<{ name: string; armsText: string; capacity: number }[]>([
    { name: 'Form 1', armsText: 'A, B', capacity: 40 },
    { name: 'Form 2', armsText: 'A, B', capacity: 40 },
    { name: 'Form 3', armsText: 'A', capacity: 40 },
  ]);

  // Step 4: Configurable Assessment Weights (must sum to 100%) & Fee Templates
  const [assessmentComponents, setAssessmentComponents] = useState<AssessmentComponent[]>(
    DEFAULT_ASSESSMENT_COMPONENTS
  );
  const [feeTemplates, setFeeTemplates] = useState<{ name: string; category: FeeStructure['category']; amount: number }[]>([
    { name: 'Term Tuition Fee', category: 'Tuition', amount: 1850 },
    { name: 'ICT & Laboratory Levy', category: 'ICT', amount: 250 },
    { name: 'PTA Development Levy', category: 'PTA', amount: 100 },
  ]);

  const totalAssessmentWeight = assessmentComponents.reduce((sum, c) => sum + Number(c.weight || 0), 0);

  const liveQuote = useMemo(
    () =>
      calculateSchoolSubscriptionQuote({
        plans,
        pricingRules,
        planId: selectedPlan,
        billingCycle,
        studentCount: estimatedStudentCount,
        enabledModules,
        pricingModelOverride: selectedPlan === 'CUSTOM' ? 'per_student' : pricingRules.pricingModel,
      }),
    [plans, pricingRules, selectedPlan, billingCycle, estimatedStudentCount, enabledModules]
  );

  const handlePlanChange = (planId: SubscriptionPlanId) => {
    setSelectedPlan(planId);
    if (planId === 'CUSTOM') {
      const next = new Set<ModuleKey>(['dashboard', 'students', 'settings']);
      if (smsEnabled) next.add('sms');
      setEnabledModules(Array.from(next));
      return;
    }
    const p = plans.find((x) => x.id === planId);
    if (p) {
      const mods = new Set(p.includedModules);
      if (smsEnabled) mods.add('sms');
      setEnabledModules(Array.from(mods));
    }
  };

  const toggleDay = (day: string) => {
    setWorkingDays((prev) => (prev.includes(day) ? prev.filter((d) => d !== day) : [...prev, day]));
  };

  const toggleModule = (mod: ModuleKey) => {
    setEnabledModules((prev) => {
      const exists = prev.includes(mod);
      const next = exists ? prev.filter((m) => m !== mod) : [...prev, mod];
      if (mod === 'sms') setSmsEnabled(!exists);
      return next;
    });
  };

  const toggleSmsEnabled = (checked: boolean) => {
    setSmsEnabled(checked);
    setEnabledModules((prev) => {
      if (checked) return prev.includes('sms') ? prev : [...prev, 'sms'];
      return prev.filter((m) => m !== 'sms');
    });
  };

  const toggleSmsTarget = (target: 'parents' | 'teachers' | 'others') => {
    setSmsNotificationTargets((prev) =>
      prev.includes(target) ? prev.filter((t) => t !== target) : [...prev, target]
    );
  };

  const handleFinish = async () => {
    setError('');
    if (!name.trim() || !proprietorName.trim() || !headteacherName.trim()) {
      setError('School name, proprietor, and headteacher names are required.');
      setStep(1);
      return;
    }
    const resolvedSenderId = (smsSenderId || deriveSchoolInitials(name) || 'EDUGAP')
      .replace(/[^a-zA-Z0-9 ]/g, '')
      .trim()
      .slice(0, 11)
      .toUpperCase();

    if (smsEnabled && resolvedSenderId.replace(/\s+/g, '').length < 3) {
      setError('Please enter a valid SMS Sender ID / school initials (3 to 11 alphanumeric characters).');
      setStep(1);
      return;
    }
    if (Math.abs(totalAssessmentWeight - 100) > 0.01) {
      setError(`Assessment weights must equal exactly 100% (currently ${totalAssessmentWeight}%).`);
      return;
    }

    const finalModules = smsEnabled && !enabledModules.includes('sms')
      ? [...enabledModules, 'sms' as ModuleKey]
      : enabledModules;

    setSubmitting(true);
    try {
      const school = await registerSchoolTenant({
        ownerUid,
        ownerEmail,
        ownerName: proprietorName,
        schoolInput: {
          name: name.trim(),
          schoolType,
          registrationNumber: registrationNumber.trim() || `REG-${Date.now().toString().slice(-5)}`,
          country: country.trim(),
          region: region.trim(),
          district: district.trim(),
          town: town.trim(),
          address: address.trim() || `${town}, ${region}`,
          email: email.trim(),
          phone: phone.trim(),
          website: website.trim(),
          proprietorName: proprietorName.trim(),
          headteacherName: headteacherName.trim(),
          currency,
          dateFormat: 'YYYY-MM-DD',
          timezone: 'Africa/Accra',
          workingDays,
          ...(logoUrl ? { logoUrl } : {}),
          primaryColor: '#064e3b',
          accentColor: '#d97706',
          subscriptionPlan: selectedPlan,
          billingCycle,
          enabledModules: finalModules,
          estimatedStudentCount: Math.max(1, Number(estimatedStudentCount) || 1),
          pricingModelApplied: selectedPlan === 'CUSTOM' ? 'per_student' : pricingRules.pricingModel,
          assessmentComponents,
          gradingScale: DEFAULT_GRADING_SCALE,
          smsSenderId: resolvedSenderId || 'EDUGAP',
          smsEnabled,
          smsNotificationTargets,
        },
        initialSetup: {
          academicYearName,
          academicYearStart,
          academicYearEnd,
          termName,
          termStart,
          termEnd,
          reopeningDate,
          classes: classes.map((c) => ({
            name: c.name.trim(),
            arms: c.armsText.split(',').map((a) => a.trim()).filter(Boolean),
            capacity: Number(c.capacity) || 40,
          })),
          subjects: [],
          feeTemplates,
        },
      });
      onComplete(school);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create school tenant.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 py-10 px-4">
      <div className="mx-auto max-w-4xl space-y-6">
        <div className="flex items-center justify-between gap-4">
          <div>
            <p className="text-xs font-semibold text-emerald-800 dark:text-emerald-400">EDUGAP Tenant Provisioning</p>
            <h1 className="font-display text-2xl font-bold text-slate-950 dark:text-white">
              School Registration &amp; Initial Setup Wizard
            </h1>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <PWAInstallButton label="Install App" />
            {onCancel && (
              <Button variant="outline" size="sm" onClick={onCancel}>
                Back
              </Button>
            )}
          </div>
        </div>

        {/* Stepper */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {[
            { num: 1, label: '01. School & SMS ID' },
            { num: 2, label: '02. Plan & Pricing' },
            { num: 3, label: '03. Calendar & Classes' },
            { num: 4, label: '04. Grading & Fees' },
          ].map((item) => (
            <button
              key={item.num}
              type="button"
              onClick={() => setStep(item.num)}
              className={`rounded-lg border px-3 py-2.5 text-left text-xs font-semibold transition-colors cursor-pointer ${
                step === item.num
                  ? 'border-emerald-800 bg-emerald-900 text-white'
                  : step > item.num
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300'
                    : 'border-slate-200 bg-white text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        {error && (
          <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">
            {error}
          </div>
        )}

        <Card className="p-6 sm:p-8 space-y-6">
          {step === 1 && (
            <div className="space-y-5">
              <h2 className="text-lg font-semibold">Institutional Identity &amp; Leadership</h2>

              {/* School Logo Upload */}
              <div className="flex flex-wrap items-center gap-4 rounded-xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-950/50">
                <div className="flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900">
                  {logoUrl ? (
                    <img
                      src={logoUrl}
                      alt="School logo preview"
                      referrerPolicy="no-referrer"
                      className="h-full w-full object-contain p-1"
                    />
                  ) : (
                    <Building2 className="h-8 w-8 text-slate-400" />
                  )}
                </div>
                <div className="flex-1 min-w-0 w-full sm:min-w-[200px] space-y-1.5">
                  <div className="text-sm font-semibold">School Crest / Official Logo</div>
                  <p className="text-xs text-slate-500">
                    Appears on the school portal header, Terminal Report Cards, Student ID Cards, Invoices, and Official Receipts.
                  </p>
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <label className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-emerald-800 bg-emerald-900 px-3 text-xs font-medium text-white hover:bg-emerald-800 cursor-pointer whitespace-nowrap">
                      <ImagePlus className="h-3.5 w-3.5" />
                      <span>{logoUrl ? 'Change Logo' : 'Upload School Logo'}</span>
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp,image/svg+xml"
                        className="hidden"
                        onChange={async (e) => {
                          const file = e.target.files?.[0];
                          if (!file) return;
                          const compressed = await readAndCompressImageFile(file, {
                            maxSize: 384,
                            quality: 0.88,
                            preserveTransparency: true,
                          });
                          setLogoUrl(compressed);
                          e.target.value = '';
                        }}
                      />
                    </label>
                    {logoUrl && (
                      <Button type="button" size="sm" variant="outline" onClick={() => setLogoUrl('')}>
                        <X className="h-3.5 w-3.5" /> Remove
                      </Button>
                    )}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium mb-1">School Name *</label>
                  <Input
                    placeholder="e.g. St. Theresa International Academy"
                    value={name}
                    onChange={(e) => {
                      const val = e.target.value;
                      setName(val);
                      if (!smsSenderIdTouched) {
                        setSmsSenderId(deriveSchoolInitials(val));
                      }
                    }}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">School Type *</label>
                  <Select value={schoolType} onChange={(e) => setSchoolType(e.target.value as SchoolType)}>
                    {SCHOOL_TYPES.map((t) => (
                      <option key={t} value={t}>{t}</option>
                    ))}
                  </Select>
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Registration / GES Code</label>
                  <Input placeholder="e.g. GES/GAR/2026/041" value={registrationNumber} onChange={(e) => setRegistrationNumber(e.target.value)} />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">School Fees Currency</label>
                  <Select value={currency} onChange={(e) => setCurrency(e.target.value)}>
                    <option value="GHS">GHS (Ghana Cedis)</option>
                    <option value="USD">USD (US Dollar)</option>
                    <option value="GBP">GBP (British Pound)</option>
                    <option value="NGN">NGN (Nigerian Naira)</option>
                    <option value="KES">KES (Kenyan Shilling)</option>
                  </Select>
                </div>
                <LocationCascadeFields
                  country={country}
                  region={region}
                  district={district}
                  required
                  labelClassName="block text-xs font-medium mb-1"
                  onChange={(next) => {
                    setCountry(next.country);
                    setRegion(next.region);
                    setDistrict(next.district);
                  }}
                />
                <div>
                  <label className="block text-xs font-medium mb-1">Town / City</label>
                  <Input value={town} onChange={(e) => setTown(e.target.value)} />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Physical Address</label>
                  <Input placeholder="Street / Plot / Digital Address (GA-183-9021)" value={address} onChange={(e) => setAddress(e.target.value)} />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Official Email</label>
                  <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Telephone Number</label>
                  <Input value={phone} onChange={(e) => setPhone(e.target.value)} />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Website (Optional)</label>
                  <Input placeholder="https://..." value={website} onChange={(e) => setWebsite(e.target.value)} />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Proprietor Name *</label>
                  <Input value={proprietorName} onChange={(e) => setProprietorName(e.target.value)} />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Headteacher / Principal *</label>
                  <Input value={headteacherName} onChange={(e) => setHeadteacherName(e.target.value)} />
                </div>
              </div>

              {/* SMS Sender ID & Notifications Setup */}
              <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-4 dark:border-emerald-900/60 dark:bg-emerald-950/20 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-start gap-2.5">
                    <MessageSquare className="h-5 w-5 text-emerald-800 dark:text-emerald-400 mt-0.5 shrink-0" />
                    <div>
                      <div className="text-sm font-semibold text-slate-950 dark:text-white">
                        School SMS Alerts &amp; Sender ID Configuration
                      </div>
                      <p className="text-xs text-slate-600 dark:text-slate-400">
                        Set your school’s official initials / Sender ID used when the school’s System Administrator dispatches SMS to parents, teachers, and other contacts.
                      </p>
                    </div>
                  </div>
                  <label className="inline-flex items-center gap-2 text-xs font-semibold cursor-pointer">
                    <input
                      type="checkbox"
                      checked={smsEnabled}
                      onChange={(e) => toggleSmsEnabled(e.target.checked)}
                    />
                    <span>Enable SMS Dispatch</span>
                  </label>
                </div>

                {smsEnabled && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
                    <div>
                      <label className="block text-xs font-medium mb-1">
                        School Initials / SMS Sender ID (Max 11 alphanumeric chars) *
                      </label>
                      <Input
                        maxLength={11}
                        placeholder="e.g. STIA or PREMPEH"
                        value={smsSenderId}
                        onChange={(e) => {
                          setSmsSenderIdTouched(true);
                          setSmsSenderId(e.target.value.replace(/[^a-zA-Z0-9 ]/g, '').slice(0, 11).toUpperCase());
                        }}
                      />
                      <p className="mt-1 text-[11px] text-slate-500">
                        Preview on recipient phone: <strong className="font-mono text-emerald-900 dark:text-emerald-300">{smsSenderId || deriveSchoolInitials(name) || 'EDUGAP'}</strong> · Sent &amp; managed by School System Administrator
                      </p>
                    </div>

                    <div>
                      <label className="block text-xs font-medium mb-1.5">Default SMS Audience Groups</label>
                      <div className="space-y-1.5">
                        {[
                          { key: 'parents' as const, label: 'Parents & Guardians (Fees, Results, Attendance)' },
                          { key: 'teachers' as const, label: 'Teachers & Staff (Meetings, Timetable, Notices)' },
                          { key: 'others' as const, label: 'Others (PTA Executives, Board & Custom Numbers)' },
                        ].map((item) => (
                          <label key={item.key} className="flex items-center gap-2 text-xs cursor-pointer">
                            <input
                              type="checkbox"
                              checked={smsNotificationTargets.includes(item.key)}
                              onChange={() => toggleSmsTarget(item.key)}
                            />
                            <span>{item.label}</span>
                          </label>
                        ))}
                      </div>
                    </div>
                  </div>
                )}
              </div>

              <div>
                <label className="block text-xs font-medium mb-2">School Working Days</label>
                <div className="flex flex-wrap gap-2">
                  {['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'].map((d) => (
                    <button
                      key={d}
                      type="button"
                      onClick={() => toggleDay(d)}
                      className={`rounded-lg border px-3 py-1.5 text-xs font-medium cursor-pointer ${
                        workingDays.includes(d)
                          ? 'border-emerald-800 bg-emerald-900 text-white'
                          : 'border-slate-300 text-slate-700 dark:border-slate-700 dark:text-slate-300'
                      }`}
                    >
                      {d}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h2 className="text-lg font-semibold">Subscription Plan, Student Enrollment &amp; Required Features</h2>
                  <p className="text-xs text-slate-500">
                    Pricing adapts to your enrolled student count and the capabilities your school requires.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <div className="w-36">
                    <label className="block text-[11px] font-medium text-slate-500 mb-0.5">Student Count</label>
                    <Input
                      type="number"
                      min={1}
                      value={estimatedStudentCount}
                      onChange={(e) => setEstimatedStudentCount(Math.max(1, Number(e.target.value) || 1))}
                    />
                  </div>
                  <div className="w-40">
                    <label className="block text-[11px] font-medium text-slate-500 mb-0.5">Billing Cycle</label>
                    <Select value={billingCycle} onChange={(e) => setBillingCycle(e.target.value as BillingCycle)}>
                      <option value="monthly">Monthly Billing</option>
                      <option value="quarterly">Quarterly Billing</option>
                      <option value="annual">Annual Billing</option>
                    </Select>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {plans.map((p) => {
                  const perStu =
                    billingCycle === 'monthly'
                      ? (p.perStudentMonthlyGhs ?? pricingRules.perStudentMonthlyGhs)
                      : billingCycle === 'quarterly'
                        ? (p.perStudentQuarterlyGhs ?? pricingRules.perStudentQuarterlyGhs)
                        : (p.perStudentAnnualGhs ?? pricingRules.perStudentAnnualGhs);
                  const baseAmt =
                    billingCycle === 'monthly'
                      ? p.monthlyPriceGhs
                      : billingCycle === 'quarterly'
                        ? p.quarterlyPriceGhs
                        : p.annualPriceGhs;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => handlePlanChange(p.id)}
                      className={`rounded-xl border p-4 text-left transition-colors cursor-pointer ${
                        selectedPlan === p.id
                          ? 'border-emerald-800 bg-emerald-50/70 dark:border-emerald-500 dark:bg-emerald-950/30'
                          : 'border-slate-200 dark:border-slate-800'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-display font-bold">{p.name}</span>
                        <span className="text-[11px] font-mono tabular-nums text-slate-500">Max {p.maxStudents}</span>
                      </div>
                      <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{p.tagline}</p>
                      <div className="mt-2 text-xs font-mono font-semibold text-emerald-900 dark:text-emerald-300 tabular-nums">
                        {pricingRules.pricingModel === 'per_student'
                          ? `${formatMoney(perStu, pricingRules.currency)} / student`
                          : pricingRules.pricingModel === 'flat_tier'
                            ? `${formatMoney(baseAmt, pricingRules.currency)} / ${billingCycle}`
                            : `${formatMoney(baseAmt, pricingRules.currency)} + ${formatMoney(perStu, pricingRules.currency)}/student`}
                      </div>
                    </button>
                  );
                })}

                <button
                  type="button"
                  onClick={() => handlePlanChange('CUSTOM')}
                  className={`rounded-xl border p-4 text-left transition-colors cursor-pointer ${
                    selectedPlan === 'CUSTOM'
                      ? 'border-amber-600 bg-amber-50/70 dark:border-amber-500 dark:bg-amber-950/20'
                      : 'border-slate-200 dark:border-slate-800'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-display font-bold">CUSTOM BUILD</span>
                    <span className="text-[11px] font-mono text-amber-700 dark:text-amber-400">Pay As Required</span>
                  </div>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                    No base bundle fee — pay strictly per student seat and the exact modules your school enables.
                  </p>
                  <div className="mt-2 text-xs font-mono font-semibold text-amber-800 dark:text-amber-300 tabular-nums">
                    From {formatMoney(
                      billingCycle === 'monthly'
                        ? pricingRules.perStudentMonthlyGhs
                        : billingCycle === 'quarterly'
                          ? pricingRules.perStudentQuarterlyGhs
                          : pricingRules.perStudentAnnualGhs,
                      pricingRules.currency
                    )} / student
                  </div>
                </button>
              </div>

              <div>
                <p className="text-xs font-medium mb-2">
                  Required System Features for Your School ({enabledModules.length} selected)
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {ALL_MODULES.map((m) => {
                    const active = enabledModules.includes(m.key);
                    const modPrice = Number(pricingRules.moduleMonthlyPricesGhs?.[m.key] ?? 0);
                    return (
                      <button
                        key={m.key}
                        type="button"
                        onClick={() => toggleModule(m.key)}
                        className={`flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-left text-xs font-medium cursor-pointer ${
                          active
                            ? 'border-emerald-700 bg-emerald-900/10 text-emerald-950 dark:bg-emerald-900/30 dark:text-emerald-200'
                            : 'border-slate-200 text-slate-500 dark:border-slate-800'
                        }`}
                      >
                        <span className="flex items-center gap-2 min-w-0">
                          <Check className={`h-3.5 w-3.5 shrink-0 ${active ? 'opacity-100 text-emerald-700 dark:text-emerald-400' : 'opacity-20'}`} />
                          <span className="truncate">{m.label}</span>
                        </span>
                        <span className="shrink-0 font-mono text-[10px] tabular-nums text-slate-500">
                          {modPrice > 0 ? `+${formatMoney(modPrice, pricingRules.currency)}/mo` : 'Core'}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Live Dynamic Quote Summary */}
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-950/60">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-2.5 dark:border-slate-800">
                  <div className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                    Live Subscription Quote ({billingCycle} · {estimatedStudentCount} students · {enabledModules.length} modules)
                  </div>
                  <span className="text-base font-mono font-extrabold text-emerald-900 dark:text-emerald-400 tabular-nums">
                    {formatMoney(liveQuote.finalTotal, pricingRules.currency)} / {billingCycle}
                  </span>
                </div>
                <div className="mt-3 grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                  <div>
                    <div className="text-slate-500">Base Tier Fee</div>
                    <div className="font-mono font-semibold tabular-nums">{formatMoney(liveQuote.basePlanCost, pricingRules.currency)}</div>
                  </div>
                  <div>
                    <div className="text-slate-500">Per-Student Seat Charge ({estimatedStudentCount} × {formatMoney(liveQuote.perStudentRate, pricingRules.currency)})</div>
                    <div className="font-mono font-semibold tabular-nums">{formatMoney(liveQuote.studentSeatCost, pricingRules.currency)}</div>
                  </div>
                  <div>
                    <div className="text-slate-500">Selected Requirements Charge</div>
                    <div className="font-mono font-semibold tabular-nums">{formatMoney(liveQuote.moduleCost, pricingRules.currency)}</div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-6">
              <h2 className="text-lg font-semibold">Academic Year, Terms, Classes &amp; Subjects</h2>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-medium mb-1">Academic Year</label>
                  <Input value={academicYearName} onChange={(e) => setAcademicYearName(e.target.value)} />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Year Start</label>
                  <Input type="date" value={academicYearStart} onChange={(e) => setAcademicYearStart(e.target.value)} />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Year End</label>
                  <Input type="date" value={academicYearEnd} onChange={(e) => setAcademicYearEnd(e.target.value)} />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Initial Term</label>
                  <Input value={termName} onChange={(e) => setTermName(e.target.value)} />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Term Start</label>
                  <Input type="date" value={termStart} onChange={(e) => setTermStart(e.target.value)} />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Next Reopening Date</label>
                  <Input type="date" value={reopeningDate} onChange={(e) => setReopeningDate(e.target.value)} />
                </div>
              </div>

              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-semibold">Initial Classes &amp; Arms</h3>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => setClasses([...classes, { name: `Class ${classes.length + 1}`, armsText: 'A', capacity: 40 }])}
                  >
                    <Plus className="h-3.5 w-3.5" /> Add Class
                  </Button>
                </div>
                {classes.map((cls, idx) => (
                  <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                    <div className="col-span-5">
                      <Input
                        value={cls.name}
                        placeholder="Class Name"
                        onChange={(e) => {
                          const next = [...classes];
                          next[idx].name = e.target.value;
                          setClasses(next);
                        }}
                      />
                    </div>
                    <div className="col-span-4">
                      <Input
                        value={cls.armsText}
                        placeholder="Arms (e.g. A, B)"
                        onChange={(e) => {
                          const next = [...classes];
                          next[idx].armsText = e.target.value;
                          setClasses(next);
                        }}
                      />
                    </div>
                    <div className="col-span-2">
                      <Input
                        type="number"
                        value={cls.capacity}
                        onChange={(e) => {
                          const next = [...classes];
                          next[idx].capacity = Number(e.target.value);
                          setClasses(next);
                        }}
                      />
                    </div>
                    <div className="col-span-1 flex justify-end">
                      <button
                        type="button"
                        onClick={() => setClasses(classes.filter((_, i) => i !== idx))}
                        className="p-2 text-slate-400 hover:text-red-600 cursor-pointer"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-950/50 flex items-start gap-3">
                <FileSpreadsheet className="h-5 w-5 text-emerald-800 dark:text-emerald-400 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <div className="text-sm font-semibold">Subjects Loaded After Setup</div>
                  <p className="text-xs text-slate-600 dark:text-slate-400">
                    Once your school tenant is created, go to <strong>Academics → Classes &amp; Subjects</strong> to add subjects individually or bulk-upload your curriculum from an Excel spreadsheet and assign subject teachers and classes.
                  </p>
                </div>
              </div>
            </div>
          )}

          {step === 4 && (
            <div className="space-y-6">
              <div className="flex items-center justify-between gap-4">
                <div>
                  <h2 className="text-lg font-semibold">Configurable Assessment Weights &amp; Fee Structure</h2>
                  <p className="text-xs text-slate-500">Total assessment weight must equal exactly 100%.</p>
                </div>
                <span
                  className={`text-sm font-mono font-bold tabular-nums ${
                    Math.abs(totalAssessmentWeight - 100) < 0.01 ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-600'
                  }`}
                >
                  Total: {totalAssessmentWeight}%
                </span>
              </div>

              <div className="space-y-2.5">
                {assessmentComponents.map((comp, idx) => (
                  <div key={comp.id} className="grid grid-cols-12 gap-2 items-center">
                    <div className="col-span-7">
                      <Input
                        value={comp.name}
                        onChange={(e) => {
                          const next = [...assessmentComponents];
                          next[idx].name = e.target.value;
                          setAssessmentComponents(next);
                        }}
                      />
                    </div>
                    <div className="col-span-4">
                      <Input
                        type="number"
                        value={comp.weight}
                        onChange={(e) => {
                          const next = [...assessmentComponents];
                          next[idx].weight = Number(e.target.value);
                          setAssessmentComponents(next);
                        }}
                      />
                    </div>
                    <div className="col-span-1 flex justify-end">
                      <button
                        type="button"
                        onClick={() => setAssessmentComponents(assessmentComponents.filter((_, i) => i !== idx))}
                        className="p-2 text-slate-400 hover:text-red-600 cursor-pointer"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                ))}
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    setAssessmentComponents([
                      ...assessmentComponents,
                      { id: `comp_${Date.now()}`, name: 'Oral / Practical', weight: 0 },
                    ])
                  }
                >
                  <Plus className="h-3.5 w-3.5" /> Add Component
                </Button>
              </div>

              <div className="border-t border-slate-200 pt-5 dark:border-slate-800 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-semibold">Initial Fee Items ({currency})</h3>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      setFeeTemplates([...feeTemplates, { name: 'Library Levy', category: 'Library', amount: 80 }])
                    }
                  >
                    <Plus className="h-3.5 w-3.5" /> Add Fee Item
                  </Button>
                </div>
                {feeTemplates.map((fee, idx) => (
                  <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                    <div className="col-span-5">
                      <Input
                        value={fee.name}
                        onChange={(e) => {
                          const next = [...feeTemplates];
                          next[idx].name = e.target.value;
                          setFeeTemplates(next);
                        }}
                      />
                    </div>
                    <div className="col-span-4">
                      <Select
                        value={fee.category}
                        onChange={(e) => {
                          const next = [...feeTemplates];
                          next[idx].category = e.target.value as FeeStructure['category'];
                          setFeeTemplates(next);
                        }}
                      >
                        {['Tuition', 'Admission', 'Registration', 'Examination', 'ICT', 'PTA', 'Development', 'Library', 'Sports', 'Feeding', 'Transport', 'Boarding', 'Uniform', 'Other'].map((cat) => (
                          <option key={cat} value={cat}>{cat}</option>
                        ))}
                      </Select>
                    </div>
                    <div className="col-span-2">
                      <Input
                        type="number"
                        value={fee.amount}
                        onChange={(e) => {
                          const next = [...feeTemplates];
                          next[idx].amount = Number(e.target.value);
                          setFeeTemplates(next);
                        }}
                      />
                    </div>
                    <div className="col-span-1 flex justify-end">
                      <button
                        type="button"
                        onClick={() => setFeeTemplates(feeTemplates.filter((_, i) => i !== idx))}
                        className="p-2 text-slate-400 hover:text-red-600 cursor-pointer"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="flex items-center justify-between border-t border-slate-200 pt-5 dark:border-slate-800">
            <Button
              type="button"
              variant="outline"
              disabled={step === 1}
              onClick={() => setStep(step - 1)}
            >
              <ArrowLeft className="h-4 w-4" /> Previous
            </Button>

            {step < 4 ? (
              <Button type="button" onClick={() => setStep(step + 1)}>
                Next Step <ArrowRight className="h-4 w-4" />
              </Button>
            ) : (
              <Button type="button" disabled={submitting} onClick={handleFinish}>
                {submitting ? 'Provisioning Tenant...' : 'Create School Tenant'}
              </Button>
            )}
          </div>
        </Card>
      </div>
    </div>
  );
};
