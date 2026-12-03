import React, { useEffect, useState } from 'react';
import {
  Building2,
  CheckCircle2,
  Copy,
  Megaphone,
  PauseCircle,
  Pencil,
  Plus,
  RefreshCw,
  Shield,
  Ticket,
  Trash2,
  UserPlus,
} from 'lucide-react';
import type {
  ModuleKey,
  PlatformPricingRules,
  PortalInvite,
  PricingModelType,
  School,
  SubscriptionPlanConfig,
  SubscriptionPlanId,
  SubscriptionStatus,
  SupportTicket,
} from '../types/edugap';
import {
  ALL_MODULES,
  calculateSchoolSubscriptionQuote,
  createPortalInvite,
  listAllSchoolsForAdmin,
  listSchoolPortalInvites,
  listSupportTickets,
  revokePortalInvite,
  savePlatformConfig,
  updateSchoolCustomPrice,
  updateSchoolProfile,
  updateSupportTicketStatus,
} from '../services/edugapService';
import { formatMoney } from '../lib/utils';
import { Button, Card, Input, Modal, Select, Textarea } from './ui/Primitives';

interface SuperAdminPortalProps {
  plans: SubscriptionPlanConfig[];
  pricingRules: PlatformPricingRules;
  announcements: { id: string; title: string; body: string; createdAt: string }[];
  defaultTrialDays: number;
  actorUid: string;
  onRefreshConfig: () => Promise<void>;
  onOpenSchool: (school: School) => void;
  onRegisterNewSchool: () => void;
}

export const SuperAdminPortal: React.FC<SuperAdminPortalProps> = ({
  plans,
  pricingRules,
  announcements,
  defaultTrialDays,
  actorUid,
  onRefreshConfig,
  onOpenSchool,
  onRegisterNewSchool,
}) => {
  const [tab, setTab] = useState<'schools' | 'packages' | 'tickets' | 'announcements' | 'gateways'>('schools');
  const [schools, setSchools] = useState<School[]>([]);
  const [tickets, setTickets] = useState<SupportTicket[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [gatewayStatus, setGatewayStatus] = useState<Record<string, boolean>>({});
  const [editablePlans, setEditablePlans] = useState<SubscriptionPlanConfig[]>(plans);
  const [editablePricing, setEditablePricing] = useState<PlatformPricingRules>(pricingRules);
  const [trialDays, setTrialDays] = useState(defaultTrialDays);
  const [newAnnouncement, setNewAnnouncement] = useState({ title: '', body: '' });
  const [statusMessage, setStatusMessage] = useState('');

  // Custom school price override modal
  const [priceModalSchool, setPriceModalSchool] = useState<School | null>(null);
  const [overrideAmountInput, setOverrideAmountInput] = useState('');

  // Assign School Administrator modal
  const [adminModalSchool, setAdminModalSchool] = useState<School | null>(null);
  const [adminInvites, setAdminInvites] = useState<PortalInvite[]>([]);
  const [adminInviteForm, setAdminInviteForm] = useState({
    targetName: '',
    targetEmail: '',
    targetPhone: '',
    sendSms: true,
  });
  const [latestAdminUrl, setLatestAdminUrl] = useState('');
  const [assigningAdmin, setAssigningAdmin] = useState(false);

  const loadData = async () => {
    setLoading(true);
    try {
      const [allSchools, allTickets, gwRes] = await Promise.all([
        listAllSchoolsForAdmin(),
        listSupportTickets(),
        fetch('/api/integrations/status').then((r) => (r.ok ? r.json() : {})).catch(() => ({})),
      ]);
      setSchools(allSchools);
      setTickets(allTickets);
      setGatewayStatus(gwRes as Record<string, boolean>);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  useEffect(() => {
    setEditablePlans(plans);
    setEditablePricing(pricingRules);
    setTrialDays(defaultTrialDays);
  }, [plans, pricingRules, defaultTrialDays]);

  const handleToggleSchoolStatus = async (school: School, nextStatus: SubscriptionStatus, approved = school.approved) => {
    await updateSchoolProfile(school.id, { subscriptionStatus: nextStatus, approved });
    setStatusMessage(`Updated ${school.name} to ${nextStatus}.`);
    await loadData();
  };

  const handlePlanChangeForSchool = async (school: School, nextPlan: SubscriptionPlanId) => {
    await updateSchoolProfile(school.id, { subscriptionPlan: nextPlan });
    setStatusMessage(`Updated ${school.name} package to ${nextPlan}.`);
    await loadData();
  };

  const handleSavePackages = async () => {
    await savePlatformConfig({
      plans: editablePlans,
      pricingRules: editablePricing,
      announcements,
      defaultTrialDays: trialDays,
    });
    await onRefreshConfig();
    setStatusMessage('System owner custom pricing (per-student rates, module fees, and packages) saved.');
  };

  const handleSaveSchoolOverride = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!priceModalSchool) return;
    const trimmed = overrideAmountInput.trim();
    const numeric = trimmed === '' ? null : Number(trimmed);
    if (numeric !== null && (!Number.isFinite(numeric) || numeric < 0)) return;
    await updateSchoolCustomPrice(priceModalSchool.id, numeric);
    setStatusMessage(
      numeric === null
        ? `Cleared custom price override for ${priceModalSchool.name}; reverted to dynamic per-student + module calculation.`
        : `Set custom subscription price for ${priceModalSchool.name} to ${formatMoney(numeric, 'GHS')}.`
    );
    setPriceModalSchool(null);
    await loadData();
  };

  const openAssignAdminModal = async (school: School) => {
    setAdminModalSchool(school);
    setLatestAdminUrl('');
    setAdminInviteForm({
      targetName: school.headteacherName || '',
      targetEmail: school.email || '',
      targetPhone: school.phone || '',
      sendSms: true,
    });
    try {
      const list = await listSchoolPortalInvites(school.id);
      setAdminInvites(list);
    } catch {
      setAdminInvites([]);
    }
  };

  const handleAssignSchoolAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adminModalSchool || !adminInviteForm.targetName.trim()) return;
    setAssigningAdmin(true);
    try {
      const res = await createPortalInvite({
        school: adminModalSchool,
        role: 'School Administrator',
        targetName: adminInviteForm.targetName.trim(),
        targetEmail: adminInviteForm.targetEmail.trim(),
        targetPhone: adminInviteForm.targetPhone.trim(),
        createdByUid: actorUid,
        sendSms: adminInviteForm.sendSms && Boolean(adminInviteForm.targetPhone.trim()),
      });
      setLatestAdminUrl(res.signupUrl);
      const list = await listSchoolPortalInvites(adminModalSchool.id);
      setAdminInvites(list);
      const smsNote = res.smsResult
        ? res.smsResult.status === 'delivered'
          ? ' and sent via SMS'
          : ' (SMS queued/requires Arkesel key; share the link below)'
        : '';
      setStatusMessage(
        `Created School Administrator sign-up invite for ${adminInviteForm.targetName.trim()} at ${adminModalSchool.name}${smsNote}.`
      );
    } finally {
      setAssigningAdmin(false);
    }
  };

  const handlePublishAnnouncement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newAnnouncement.title.trim() || !newAnnouncement.body.trim()) return;
    const next = [
      {
        id: `ann_${Date.now()}`,
        title: newAnnouncement.title.trim(),
        body: newAnnouncement.body.trim(),
        createdAt: new Date().toISOString().slice(0, 10),
      },
      ...announcements,
    ];
    await savePlatformConfig({
      plans: editablePlans,
      pricingRules: editablePricing,
      announcements: next,
      defaultTrialDays: trialDays,
    });
    await onRefreshConfig();
    setNewAnnouncement({ title: '', body: '' });
    setStatusMessage('Platform announcement published.');
  };

  const filteredSchools = schools.filter(
    (s) =>
      s.name.toLowerCase().includes(search.toLowerCase()) ||
      s.schoolCode.toLowerCase().includes(search.toLowerCase()) ||
      s.town.toLowerCase().includes(search.toLowerCase())
  );

  const activeCount = schools.filter((s) => s.subscriptionStatus === 'active' || s.subscriptionStatus === 'trial').length;
  const suspendedCount = schools.filter((s) => s.subscriptionStatus === 'suspended').length;
  const estimatedArr = schools.reduce((sum, s) => {
    if (s.subscriptionStatus === 'suspended') return sum;
    const quote = calculateSchoolSubscriptionQuote({
      plans,
      pricingRules,
      planId: s.subscriptionPlan,
      billingCycle: s.billingCycle || 'annual',
      studentCount: s.estimatedStudentCount ?? 0,
      enabledModules: s.enabledModules || [],
      pricingModelOverride: s.pricingModelApplied,
      customOverrideGhs: s.customSubscriptionPriceGhs,
    });
    const multiplier = s.billingCycle === 'monthly' ? 12 : s.billingCycle === 'quarterly' ? 4 : 1;
    return sum + quote.finalTotal * multiplier;
  }, 0);

  return (
    <div className="mx-auto max-w-7xl px-6 py-8 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <p className="text-xs font-semibold text-emerald-800 dark:text-emerald-400">
            G’GAP BUSINESS ENTERPRISE · Central Control Plane
          </p>
          <h1 className="font-display text-2xl font-bold text-slate-950 dark:text-white">
            Platform Super Administrator Console
          </h1>
        </div>
        <div className="flex items-center gap-3">
          <Button variant="outline" size="sm" onClick={loadData}>
            <RefreshCw className="h-3.5 w-3.5" /> Refresh
          </Button>
          <Button size="sm" onClick={onRegisterNewSchool}>
            <Plus className="h-3.5 w-3.5" /> Register School Tenant
          </Button>
        </div>
      </div>

      {statusMessage && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-medium text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300">
          {statusMessage}
        </div>
      )}

      {/* Platform KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card className="p-5">
          <p className="text-xs text-slate-500 dark:text-slate-400">Total Registered Schools</p>
          <p className="mt-1 font-display text-2xl font-bold tabular-nums">{schools.length}</p>
        </Card>
        <Card className="p-5">
          <p className="text-xs text-slate-500 dark:text-slate-400">Active / Trial Tenants</p>
          <p className="mt-1 font-display text-2xl font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">{activeCount}</p>
        </Card>
        <Card className="p-5">
          <p className="text-xs text-slate-500 dark:text-slate-400">Suspended Tenants</p>
          <p className="mt-1 font-display text-2xl font-bold text-amber-600 tabular-nums">{suspendedCount}</p>
        </Card>
        <Card className="p-5">
          <p className="text-xs text-slate-500 dark:text-slate-400">Annual Subscription Value</p>
          <p className="mt-1 font-display text-2xl font-bold tabular-nums">{formatMoney(estimatedArr, 'GHS')}</p>
        </Card>
      </div>

      {/* Navigation Tabs */}
      <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-900 w-fit">
        {[
          { key: 'schools', label: 'School Tenants', icon: Building2 },
          { key: 'packages', label: 'Pricing & Packages', icon: Shield },
          { key: 'tickets', label: `Support Requests (${tickets.length})`, icon: Ticket },
          { key: 'announcements', label: 'Announcements', icon: Megaphone },
          { key: 'gateways', label: 'Gateways & Config', icon: CheckCircle2 },
        ].map((item) => (
          <button
            key={item.key}
            type="button"
            onClick={() => setTab(item.key as typeof tab)}
            className={`flex items-center gap-2 rounded-md px-3.5 py-2 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              tab === item.key
                ? 'bg-white text-emerald-950 shadow-sm dark:bg-slate-800 dark:text-white'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-300'
            }`}
          >
            <item.icon className="h-3.5 w-3.5" />
            <span>{item.label}</span>
          </button>
        ))}
      </div>

      {tab === 'schools' && (
        <Card className="overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 px-6 py-4 dark:border-slate-800">
            <h2 className="text-base font-semibold">Registered Schools Directory</h2>
            <Input
              className="max-w-xs"
              placeholder="Search school name, code, town..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-950">
                <tr>
                  <th className="px-5 py-3 font-medium">School &amp; SMS Sender ID</th>
                  <th className="px-5 py-3 font-medium">Requirements &amp; Plan</th>
                  <th className="px-5 py-3 font-medium">Billing Quote</th>
                  <th className="px-5 py-3 font-medium">Status &amp; Expiry</th>
                  <th className="px-5 py-3 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {loading ? (
                  <tr>
                    <td colSpan={5} className="px-5 py-8 text-center text-xs text-slate-500">
                      Loading school tenants from Firestore...
                    </td>
                  </tr>
                ) : filteredSchools.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-5 py-8 text-center text-xs text-slate-500">
                      No schools registered yet. Click &ldquo;Register School Tenant&rdquo; to create your first school.
                    </td>
                  </tr>
                ) : (
                  filteredSchools.map((s) => {
                    const quote = calculateSchoolSubscriptionQuote({
                      plans,
                      pricingRules,
                      planId: s.subscriptionPlan,
                      billingCycle: s.billingCycle || 'annual',
                      studentCount: s.estimatedStudentCount ?? 0,
                      enabledModules: s.enabledModules || [],
                      pricingModelOverride: s.pricingModelApplied,
                      customOverrideGhs: s.customSubscriptionPriceGhs,
                    });
                    return (
                      <tr key={s.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40">
                        <td className="px-5 py-3.5">
                          <div className="font-semibold text-slate-950 dark:text-white">{s.name}</div>
                          <div className="text-xs font-mono text-slate-500">
                            {s.schoolCode} · Sender ID: {s.smsSenderId || 'EDUGAP'}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            {s.town}, {s.country} · {s.schoolType}
                          </div>
                        </td>
                        <td className="px-5 py-3.5 space-y-1">
                          <Select
                            className="h-8 w-36 text-xs"
                            value={s.subscriptionPlan}
                            onChange={(e) => handlePlanChangeForSchool(s, e.target.value as SubscriptionPlanId)}
                          >
                            {plans.map((p) => (
                              <option key={p.id} value={p.id}>{p.name}</option>
                            ))}
                            <option value="CUSTOM">CUSTOM</option>
                          </Select>
                          <div className="text-[11px] text-slate-500 tabular-nums">
                            {s.estimatedStudentCount ?? 0} students · {(s.enabledModules || []).length} modules
                          </div>
                        </td>
                        <td className="px-5 py-3.5 text-xs">
                          <div className="font-mono font-bold text-slate-900 dark:text-white tabular-nums">
                            {formatMoney(quote.finalTotal, 'GHS')} / {s.billingCycle || 'annual'}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            {quote.isOverridden
                              ? 'Custom owner override'
                              : `Calc: Base ${quote.basePlanCost} + Seats ${quote.studentSeatCost} + Modules ${quote.moduleCost}`}
                          </div>
                        </td>
                        <td className="px-5 py-3.5 text-xs">
                          <div className={`font-semibold capitalize ${s.subscriptionStatus === 'suspended' ? 'text-red-600' : 'text-emerald-700 dark:text-emerald-400'}`}>
                            {s.subscriptionStatus} {s.approved ? '· Approved' : '· Pending'}
                          </div>
                          <div className="text-slate-500 font-mono tabular-nums">Exp: {s.subscriptionExpiresAt}</div>
                        </td>
                        <td className="px-5 py-3.5 text-right space-x-1.5 whitespace-nowrap">
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => openAssignAdminModal(s)}
                          >
                            <UserPlus className="h-3.5 w-3.5" /> Assign Admin
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              setPriceModalSchool(s);
                              setOverrideAmountInput(
                                typeof s.customSubscriptionPriceGhs === 'number'
                                  ? String(s.customSubscriptionPriceGhs)
                                  : ''
                              );
                            }}
                          >
                            <Pencil className="h-3.5 w-3.5" /> Set Price
                          </Button>
                          <Button size="sm" variant="outline" onClick={() => onOpenSchool(s)}>
                            Enter Portal
                          </Button>
                          {s.subscriptionStatus === 'suspended' ? (
                            <Button size="sm" onClick={() => handleToggleSchoolStatus(s, 'active', true)}>
                              Reactivate
                            </Button>
                          ) : (
                            <Button size="sm" variant="ghost" onClick={() => handleToggleSchoolStatus(s, 'suspended')}>
                              <PauseCircle className="h-3.5 w-3.5 text-amber-600" /> Suspend
                            </Button>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {tab === 'packages' && (
        <div className="space-y-6">
          {/* System Owner Dynamic Per-Student & Feature Pricing Rules */}
          <Card className="p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <h2 className="text-base font-semibold">System Owner Pricing Rules (Per Student &amp; Per Feature)</h2>
                <p className="text-xs text-slate-500">
                  Set your own pricing per enrolled student and per module/capability requested by each school. Changes apply immediately to public quotes and new signups.
                </p>
              </div>
              <div className="flex items-center gap-3">
                <label className="text-xs font-medium">Default Trial Days:</label>
                <Input
                  type="number"
                  className="w-20 h-9"
                  value={trialDays}
                  onChange={(e) => setTrialDays(Number(e.target.value))}
                />
                <Button size="sm" onClick={handleSavePackages}>Save All Pricing</Button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 text-xs">
              <div className="lg:col-span-2">
                <label className="block font-medium mb-1">Active Pricing Model</label>
                <Select
                  value={editablePricing.pricingModel}
                  onChange={(e) =>
                    setEditablePricing({ ...editablePricing, pricingModel: e.target.value as PricingModelType })
                  }
                >
                  <option value="hybrid">Hybrid (Base Tier + Per Student + Selected Modules)</option>
                  <option value="per_student">Usage-Based (Per Student + Selected Modules Only)</option>
                  <option value="flat_tier">Flat Package Tier (+ Optional Extra Modules)</option>
                </Select>
              </div>
              <div>
                <label className="block font-medium mb-1">Per Student / Month (GHS)</label>
                <Input
                  type="number"
                  step="0.5"
                  value={editablePricing.perStudentMonthlyGhs}
                  onChange={(e) =>
                    setEditablePricing({ ...editablePricing, perStudentMonthlyGhs: Number(e.target.value) })
                  }
                />
              </div>
              <div>
                <label className="block font-medium mb-1">Per Student / Quarter (GHS)</label>
                <Input
                  type="number"
                  step="0.5"
                  value={editablePricing.perStudentQuarterlyGhs}
                  onChange={(e) =>
                    setEditablePricing({ ...editablePricing, perStudentQuarterlyGhs: Number(e.target.value) })
                  }
                />
              </div>
              <div>
                <label className="block font-medium mb-1">Per Student / Year (GHS)</label>
                <Input
                  type="number"
                  step="0.5"
                  value={editablePricing.perStudentAnnualGhs}
                  onChange={(e) =>
                    setEditablePricing({ ...editablePricing, perStudentAnnualGhs: Number(e.target.value) })
                  }
                />
              </div>
            </div>

            <div className="border-t border-slate-200 pt-4 dark:border-slate-800 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold">Feature / Module Monthly Pricing (GHS)</h3>
                  <p className="text-xs text-slate-500">
                    Schools are billed according to the specific capabilities they require the system to perform.
                  </p>
                </div>
                <div className="flex items-center gap-2 text-xs">
                  <label className="font-medium">SMS Credit Price (GHS):</label>
                  <Input
                    type="number"
                    step="0.01"
                    className="w-24 h-8"
                    value={editablePricing.smsCreditPriceGhs}
                    onChange={(e) =>
                      setEditablePricing({ ...editablePricing, smsCreditPriceGhs: Number(e.target.value) })
                    }
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {ALL_MODULES.map((mod) => (
                  <div
                    key={mod.key}
                    className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 px-3 py-2 text-xs dark:border-slate-800"
                  >
                    <span className="font-medium truncate">{mod.label}</span>
                    <div className="flex items-center gap-1 shrink-0">
                      <span className="text-slate-400">GHS</span>
                      <Input
                        type="number"
                        min={0}
                        step="1"
                        className="w-20 h-7 text-right font-mono"
                        value={editablePricing.moduleMonthlyPricesGhs?.[mod.key] ?? 0}
                        onChange={(e) => {
                          const nextModules: Record<ModuleKey, number> = {
                            ...editablePricing.moduleMonthlyPricesGhs,
                            [mod.key]: Math.max(0, Number(e.target.value)),
                          };
                          setEditablePricing({ ...editablePricing, moduleMonthlyPricesGhs: nextModules });
                        }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </Card>

          {/* Subscription Tiers Matrix */}
          <Card className="p-6 space-y-4">
            <div>
              <h2 className="text-base font-semibold">Subscription Tiers &amp; Per-Tier Student Rates</h2>
              <p className="text-xs text-slate-500">Customize base package fees and per-student seat pricing for each tier.</p>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {editablePlans.map((plan, idx) => (
                <Card key={plan.id} className="p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="font-display font-bold">{plan.name}</span>
                    <span className="text-xs text-slate-500">{plan.includedModules.length} modules</span>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
                    <div>
                      <label className="block mb-1">Max Students</label>
                      <Input
                        type="number"
                        value={plan.maxStudents}
                        onChange={(e) => {
                          const next = [...editablePlans];
                          next[idx].maxStudents = Number(e.target.value);
                          setEditablePlans(next);
                        }}
                      />
                    </div>
                    <div>
                      <label className="block mb-1">Base Monthly (GHS)</label>
                      <Input
                        type="number"
                        value={plan.monthlyPriceGhs}
                        onChange={(e) => {
                          const next = [...editablePlans];
                          next[idx].monthlyPriceGhs = Number(e.target.value);
                          setEditablePlans(next);
                        }}
                      />
                    </div>
                    <div>
                      <label className="block mb-1">Base Quarterly (GHS)</label>
                      <Input
                        type="number"
                        value={plan.quarterlyPriceGhs}
                        onChange={(e) => {
                          const next = [...editablePlans];
                          next[idx].quarterlyPriceGhs = Number(e.target.value);
                          setEditablePlans(next);
                        }}
                      />
                    </div>
                    <div>
                      <label className="block mb-1">Base Annual (GHS)</label>
                      <Input
                        type="number"
                        value={plan.annualPriceGhs}
                        onChange={(e) => {
                          const next = [...editablePlans];
                          next[idx].annualPriceGhs = Number(e.target.value);
                          setEditablePlans(next);
                        }}
                      />
                    </div>
                    <div>
                      <label className="block mb-1">Per Student / Mo</label>
                      <Input
                        type="number"
                        step="0.5"
                        value={plan.perStudentMonthlyGhs ?? editablePricing.perStudentMonthlyGhs}
                        onChange={(e) => {
                          const next = [...editablePlans];
                          next[idx].perStudentMonthlyGhs = Number(e.target.value);
                          setEditablePlans(next);
                        }}
                      />
                    </div>
                    <div>
                      <label className="block mb-1">Per Student / Yr</label>
                      <Input
                        type="number"
                        step="0.5"
                        value={plan.perStudentAnnualGhs ?? editablePricing.perStudentAnnualGhs}
                        onChange={(e) => {
                          const next = [...editablePlans];
                          next[idx].perStudentAnnualGhs = Number(e.target.value);
                          setEditablePlans(next);
                        }}
                      />
                    </div>
                  </div>
                </Card>
              ))}
            </div>
          </Card>
        </div>
      )}

      {tab === 'tickets' && (
        <Card className="p-6 space-y-4">
          <h2 className="text-base font-semibold">School Support Queue</h2>
          {tickets.length === 0 ? (
            <p className="text-sm text-slate-500">No support requests filed across tenants.</p>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-slate-800">
              {tickets.map((t) => (
                <div key={t.id} className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div>
                    <div className="text-sm font-semibold">{t.subject}</div>
                    <div className="text-xs text-slate-500">
                      {t.schoolName} · {t.createdByEmail} · Priority: {t.priority}
                    </div>
                    <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">{t.message}</p>
                  </div>
                  <Select
                    className="w-36 h-9 text-xs"
                    value={t.status}
                    onChange={async (e) => {
                      await updateSupportTicketStatus(t.id, e.target.value as SupportTicket['status']);
                      await loadData();
                    }}
                  >
                    <option value="open">Open</option>
                    <option value="in_progress">In Progress</option>
                    <option value="resolved">Resolved</option>
                  </Select>
                </div>
              ))}
            </div>
          )}
        </Card>
      )}

      {tab === 'announcements' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <Card className="lg:col-span-5 p-6">
            <h2 className="text-base font-semibold mb-4">Broadcast Platform Announcement</h2>
            <form onSubmit={handlePublishAnnouncement} className="space-y-4">
              <div>
                <label className="block text-xs font-medium mb-1">Title</label>
                <Input
                  required
                  placeholder="e.g. Scheduled Maintenance or WAEC Update"
                  value={newAnnouncement.title}
                  onChange={(e) => setNewAnnouncement({ ...newAnnouncement, title: e.target.value })}
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Message</label>
                <Textarea
                  required
                  placeholder="Announcement visible to all school administrators..."
                  value={newAnnouncement.body}
                  onChange={(e) => setNewAnnouncement({ ...newAnnouncement, body: e.target.value })}
                />
              </div>
              <Button type="submit" className="w-full">Publish Announcement</Button>
            </form>
          </Card>

          <Card className="lg:col-span-7 p-6 space-y-4">
            <h2 className="text-base font-semibold">Published Platform Notices</h2>
            {announcements.length === 0 ? (
              <p className="text-sm text-slate-500">No announcements published yet.</p>
            ) : (
              <div className="divide-y divide-slate-200 dark:divide-slate-800">
                {announcements.map((a) => (
                  <div key={a.id} className="py-3">
                    <div className="flex items-center justify-between">
                      <span className="text-sm font-semibold">{a.title}</span>
                      <span className="text-xs font-mono text-slate-500">{a.createdAt}</span>
                    </div>
                    <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">{a.body}</p>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      )}

      {tab === 'gateways' && (
        <Card className="p-6 space-y-4">
          <h2 className="text-base font-semibold">Server-Side Gateway Credentials Status</h2>
          <p className="text-xs text-slate-500">
            External SMS and payment keys live strictly on the Express backend via environment secrets (`ARKESEL_API_KEY`, `PAYSTACK_SECRET_KEY`, `HUBTEL_CLIENT_ID`, `MTN_MOMO_SUBSCRIPTION_KEY`).
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {[
              { key: 'arkesel', label: 'Arkesel Bulk SMS', env: 'ARKESEL_API_KEY' },
              { key: 'paystack', label: 'Paystack Gateway', env: 'PAYSTACK_SECRET_KEY' },
              { key: 'hubtel', label: 'Hubtel Payments', env: 'HUBTEL_CLIENT_ID / SECRET' },
              { key: 'mtnMomo', label: 'MTN Mobile Money', env: 'MTN_MOMO_SUBSCRIPTION_KEY' },
            ].map((gw) => {
              const configured = Boolean(gatewayStatus[gw.key]);
              return (
                <Card key={gw.key} className="p-4 space-y-1.5">
                  <div className="text-sm font-semibold">{gw.label}</div>
                  <div className={`text-xs font-medium ${configured ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-700 dark:text-amber-400'}`}>
                    {configured ? 'Configured on Server' : 'Requires Server Secret'}
                  </div>
                  <div className="text-[11px] font-mono text-slate-500">{gw.env}</div>
                </Card>
              );
            })}
          </div>
        </Card>
      )}

      {/* Custom School Subscription Price Override Modal */}
      <Modal
        open={Boolean(priceModalSchool)}
        onClose={() => setPriceModalSchool(null)}
        title={`Custom Subscription Price · ${priceModalSchool?.name || ''}`}
        subtitle="Set a negotiated custom price for this school or leave blank to use per-student + module calculation"
        maxWidth="max-w-md"
      >
        {priceModalSchool && (
          <form onSubmit={handleSaveSchoolOverride} className="space-y-4 text-xs">
            <div className="rounded-lg bg-slate-100 p-3 dark:bg-slate-800 space-y-1">
              <div>Students Enrolled/Est.: <strong className="tabular-nums">{priceModalSchool.estimatedStudentCount ?? 0}</strong></div>
              <div>Required Modules: <strong className="tabular-nums">{(priceModalSchool.enabledModules || []).length}</strong></div>
              <div>Billing Cycle: <strong className="capitalize">{priceModalSchool.billingCycle || 'annual'}</strong></div>
            </div>
            <div>
              <label className="block font-medium mb-1">Custom Price Override (GHS per {priceModalSchool.billingCycle || 'annual'})</label>
              <Input
                type="number"
                step="1"
                min={0}
                placeholder="Leave empty for automatic per-student + module price"
                value={overrideAmountInput}
                onChange={(e) => setOverrideAmountInput(e.target.value)}
              />
            </div>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setPriceModalSchool(null)}>
                Cancel
              </Button>
              <Button type="submit">Save School Price</Button>
            </div>
          </form>
        )}
      </Modal>

      {/* Assign School Administrator Modal */}
      <Modal
        open={Boolean(adminModalSchool)}
        onClose={() => setAdminModalSchool(null)}
        title={`Assign School Administrator · ${adminModalSchool?.name || ''}`}
        subtitle="Appoint an administrator who can configure student, parent, and staff sign-ups for this school"
        maxWidth="max-w-xl"
      >
        {adminModalSchool && (
          <div className="space-y-5 text-xs">
            <form onSubmit={handleAssignSchoolAdmin} className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium mb-1">Administrator Full Name *</label>
                  <Input
                    required
                    placeholder="e.g. Mr. Kwame Mensah"
                    value={adminInviteForm.targetName}
                    onChange={(e) => setAdminInviteForm({ ...adminInviteForm, targetName: e.target.value })}
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1">Phone Number (for SMS link)</label>
                  <Input
                    placeholder="e.g. 0244000000"
                    value={adminInviteForm.targetPhone}
                    onChange={(e) => setAdminInviteForm({ ...adminInviteForm, targetPhone: e.target.value })}
                  />
                </div>
              </div>
              <div>
                <label className="block font-medium mb-1">Google / Work Email (Optional)</label>
                <Input
                  type="email"
                  placeholder="admin@school.edu.gh"
                  value={adminInviteForm.targetEmail}
                  onChange={(e) => setAdminInviteForm({ ...adminInviteForm, targetEmail: e.target.value })}
                />
              </div>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={adminInviteForm.sendSms}
                  onChange={(e) => setAdminInviteForm({ ...adminInviteForm, sendSms: e.target.checked })}
                />
                <span>Send School Administrator invite link via SMS automatically</span>
              </label>
              <Button type="submit" disabled={assigningAdmin}>
                <UserPlus className="h-3.5 w-3.5" />
                {assigningAdmin ? 'Creating Admin Invite...' : 'Generate School Administrator Invite'}
              </Button>
            </form>

            {latestAdminUrl && (
              <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 dark:border-emerald-900 dark:bg-emerald-950/40 space-y-2">
                <div className="font-semibold text-emerald-950 dark:text-emerald-200">
                  Administrator Sign-Up Link Ready
                </div>
                <div className="flex items-center gap-2">
                  <Input readOnly value={latestAdminUrl} className="font-mono text-[11px] h-8" />
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => navigator.clipboard?.writeText(latestAdminUrl)}
                  >
                    <Copy className="h-3.5 w-3.5" /> Copy
                  </Button>
                </div>
              </div>
            )}

            <div className="border-t border-slate-200 pt-3 dark:border-slate-800 space-y-2">
              <div className="font-semibold">Issued Portal Invites ({adminInvites.length})</div>
              {adminInvites.length === 0 ? (
                <p className="text-slate-500">No invites issued for this school yet.</p>
              ) : (
                <div className="divide-y divide-slate-200 dark:divide-slate-800 max-h-48 overflow-y-auto">
                  {adminInvites.map((inv) => {
                    const link = `${typeof window !== 'undefined' ? window.location.origin : ''}/?invite=${inv.id}`;
                    return (
                      <div key={inv.id} className="py-2 flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-semibold truncate">
                            {inv.targetName} · {inv.role}
                          </div>
                          <div className="font-mono text-[11px] text-slate-500">
                            {inv.id} · {inv.status}
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => navigator.clipboard?.writeText(link)}
                          >
                            <Copy className="h-3 w-3" /> Link
                          </Button>
                          {inv.status === 'pending' && (
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              onClick={async () => {
                                await revokePortalInvite(inv.id);
                                const list = await listSchoolPortalInvites(adminModalSchool.id);
                                setAdminInvites(list);
                              }}
                            >
                              <Trash2 className="h-3 w-3 text-red-600" />
                            </Button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};
