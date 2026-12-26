import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  ExternalLink,
  GraduationCap,
  HelpCircle,
  Home,
  KeyRound,
  Lock,
  LogOut,
  MessageSquare,
  Phone,
  Printer,
  Save,
  Settings,
  ShieldCheck,
  Smartphone,
  Utensils,
  Wifi,
  CreditCard,
} from 'lucide-react';
import type { School, Student } from '../../types/edugap';
import { updateSchoolProfile } from '../../services/edugapService';
import { supabase } from '../../lib/supabase';
import { formatDate } from '../../lib/utils';
import {
  buildWhatsAppHref,
  isValidWhatsAppInput,
  resolveSchoolParentGroupHref,
  resolveSchoolWhatsAppHref,
  WhatsAppButton,
  WhatsAppIcon,
} from '../../lib/whatsapp';
import { Button, Card, Input, Modal, PWAInstallButton, Textarea } from '../ui/Primitives';
import type { ParentPortalTab } from '../dashboards/ParentDashboardOverview';

const MENU_DAYS: Array<'Monday' | 'Tuesday' | 'Wednesday' | 'Thursday' | 'Friday'> = [
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
];

type FeedingDayEntry = {
  day: 'Monday' | 'Tuesday' | 'Wednesday' | 'Thursday' | 'Friday';
  breakfast: string;
  snack?: string;
  lunch: string;
  notes?: string;
};

function getSafeExternalUrl(raw?: string): string | null {
  if (!raw) return null;
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
  } catch {
    return null;
  }
  return null;
}

function getTodayWeekdayName(): string {
  return new Date().toLocaleDateString('en-US', { weekday: 'long' });
}

// ============================================================================
// 1. PARENT WEEKLY CANTEEN / FEEDING MENU TAB
// ============================================================================
interface ParentWeeklyMenuTabProps {
  school: School;
}

export const ParentWeeklyMenuTab: React.FC<ParentWeeklyMenuTabProps> = ({ school }) => {
  const menu = school.weeklyFeedingMenu;
  const days: FeedingDayEntry[] = useMemo(() => {
    const existing = Array.isArray(menu?.days) ? menu.days : [];
    return MENU_DAYS.map((day) => {
      const found = existing.find((d) => d.day === day);
      return found || { day, breakfast: '', snack: '', lunch: '', notes: '' };
    });
  }, [menu?.days]);

  const hasMeals = days.some(
    (d) => (d.breakfast || '').trim() || (d.snack || '').trim() || (d.lunch || '').trim()
  );
  const todayName = getTodayWeekdayName();
  const todayEntry = days.find((d) => d.day === todayName);

  return (
    <div className="space-y-5">
      <Card className="p-5 sm:p-6 flex flex-wrap items-center justify-between gap-4 border-t-4 border-t-amber-500">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-xs font-semibold text-amber-700 dark:text-amber-400">
            <Utensils className="h-4 w-4" />
            <span>{school.name} Canteen</span>
          </div>
          <h2 className="font-display text-xl font-bold text-slate-950 dark:text-white">
            {menu?.title?.trim() || 'Weekly Canteen & Feeding Menu'}
          </h2>
          <p className="text-xs text-slate-500">
            {menu?.effectiveWeek?.trim()
              ? `Schedule: ${menu.effectiveWeek.trim()}`
              : 'Planned breakfast, snack, and lunch meals for Monday to Friday.'}
            {menu?.dailyCostLabel?.trim() ? ` · ${menu.dailyCostLabel.trim()}` : ''}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 print:hidden">
          {menu?.updatedAt && (
            <span className="text-[11px] text-slate-500">
              Updated {formatDate(menu.updatedAt)}
            </span>
          )}
          {hasMeals && (
            <Button size="sm" variant="outline" onClick={() => window.print()}>
              <Printer className="h-3.5 w-3.5" /> Print Menu
            </Button>
          )}
        </div>
      </Card>

      {!hasMeals ? (
        <Card className="p-10 text-center space-y-2">
          <Utensils className="h-8 w-8 mx-auto text-slate-400" />
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">
            No Feeding Menu Published Yet
          </h3>
          <p className="text-xs text-slate-500 max-w-md mx-auto">
            The school administrator has not posted this week&apos;s canteen menu yet. Once published in School Settings, breakfast and lunch plans will appear right here automatically.
          </p>
        </Card>
      ) : (
        <>
          {todayEntry && (todayEntry.breakfast || todayEntry.lunch || todayEntry.snack) && (
            <Card className="p-5 bg-amber-50/70 border-amber-200 dark:bg-amber-950/25 dark:border-amber-900/60 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold uppercase tracking-wider text-amber-800 dark:text-amber-300">
                  Today&apos;s Menu · {todayEntry.day}
                </span>
                {menu?.dailyCostLabel?.trim() && (
                  <span className="text-xs font-semibold text-amber-900 dark:text-amber-200">
                    {menu.dailyCostLabel.trim()}
                  </span>
                )}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                <div className="rounded-lg bg-white p-3 border border-amber-200/70 dark:bg-slate-900 dark:border-amber-900/40">
                  <div className="text-[10px] font-bold uppercase tracking-wide text-slate-500">Breakfast</div>
                  <div className="mt-1 font-semibold text-slate-900 dark:text-white">
                    {todayEntry.breakfast?.trim() || '—'}
                  </div>
                </div>
                <div className="rounded-lg bg-white p-3 border border-amber-200/70 dark:bg-slate-900 dark:border-amber-900/40">
                  <div className="text-[10px] font-bold uppercase tracking-wide text-slate-500">Snack</div>
                  <div className="mt-1 font-semibold text-slate-900 dark:text-white">
                    {todayEntry.snack?.trim() || '—'}
                  </div>
                </div>
                <div className="rounded-lg bg-white p-3 border border-amber-200/70 dark:bg-slate-900 dark:border-amber-900/40">
                  <div className="text-[10px] font-bold uppercase tracking-wide text-slate-500">Lunch</div>
                  <div className="mt-1 font-semibold text-slate-900 dark:text-white">
                    {todayEntry.lunch?.trim() || '—'}
                  </div>
                </div>
              </div>
            </Card>
          )}

          {/* Desktop Table View */}
          <Card className="hidden md:block overflow-hidden">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#0b3a75] text-white">
                <tr>
                  <th className="px-4 py-3 font-bold uppercase tracking-wider w-32">Day</th>
                  <th className="px-4 py-3 font-bold uppercase tracking-wider">Breakfast</th>
                  <th className="px-4 py-3 font-bold uppercase tracking-wider">Mid-Morning Snack</th>
                  <th className="px-4 py-3 font-bold uppercase tracking-wider">Lunch</th>
                  <th className="px-4 py-3 font-bold uppercase tracking-wider w-44">Notes / Allergens</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {days.map((d) => {
                  const isToday = d.day === todayName;
                  return (
                    <tr
                      key={d.day}
                      className={
                        isToday
                          ? 'bg-amber-50/70 dark:bg-amber-950/20'
                          : 'hover:bg-slate-50/70 dark:hover:bg-slate-900/50'
                      }
                    >
                      <td className="px-4 py-3.5 font-bold text-slate-950 dark:text-white whitespace-nowrap">
                        {d.day}
                        {isToday && (
                          <span className="ml-1.5 inline-block rounded bg-amber-500 px-1.5 py-0.5 text-[9px] font-bold uppercase text-white">
                            Today
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3.5 text-slate-800 dark:text-slate-200">
                        {d.breakfast?.trim() || '—'}
                      </td>
                      <td className="px-4 py-3.5 text-slate-700 dark:text-slate-300">
                        {d.snack?.trim() || '—'}
                      </td>
                      <td className="px-4 py-3.5 font-medium text-slate-900 dark:text-white">
                        {d.lunch?.trim() || '—'}
                      </td>
                      <td className="px-4 py-3.5 text-slate-500">
                        {d.notes?.trim() || '—'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </Card>

          {/* Mobile Card View */}
          <div className="grid grid-cols-1 gap-3 md:hidden">
            {days.map((d) => {
              const isToday = d.day === todayName;
              return (
                <Card
                  key={d.day}
                  className={`p-4 space-y-2.5 ${
                    isToday ? 'border-amber-400 bg-amber-50/40 dark:bg-amber-950/20' : ''
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-bold text-slate-950 dark:text-white">{d.day}</h3>
                    {isToday && (
                      <span className="rounded bg-amber-500 px-2 py-0.5 text-[10px] font-bold uppercase text-white">
                        Today
                      </span>
                    )}
                  </div>
                  <div className="space-y-1.5 text-xs">
                    <div>
                      <span className="font-semibold text-slate-500">Breakfast: </span>
                      <span className="text-slate-900 dark:text-white">{d.breakfast?.trim() || '—'}</span>
                    </div>
                    {d.snack?.trim() && (
                      <div>
                        <span className="font-semibold text-slate-500">Snack: </span>
                        <span className="text-slate-900 dark:text-white">{d.snack.trim()}</span>
                      </div>
                    )}
                    <div>
                      <span className="font-semibold text-slate-500">Lunch: </span>
                      <span className="font-medium text-slate-900 dark:text-white">{d.lunch?.trim() || '—'}</span>
                    </div>
                    {d.notes?.trim() && (
                      <p className="text-[11px] text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 rounded px-2 py-1">
                        {d.notes.trim()}
                      </p>
                    )}
                  </div>
                </Card>
              );
            })}
          </div>

          {menu?.mealNote?.trim() && (
            <Card className="p-4 text-xs text-slate-600 dark:text-slate-300 border-l-4 border-l-emerald-500">
              <strong className="text-slate-900 dark:text-white">Dietary &amp; Canteen Note: </strong>
              {menu.mealNote.trim()}
            </Card>
          )}
        </>
      )}
    </div>
  );
};

// ============================================================================
// 2. ADMIN WEEKLY FEEDING MENU & PARENT SUPPORT EDITOR (SETTINGS)
// ============================================================================
interface AdminFeedingMenuEditorCardProps {
  school: School;
  actorEmail: string;
  onSchoolUpdated?: (school: School) => void;
  onSaved?: (msg: string) => void;
}

export const AdminFeedingMenuEditorCard: React.FC<AdminFeedingMenuEditorCardProps> = ({
  school,
  actorEmail,
  onSchoolUpdated,
  onSaved,
}) => {
  const existing = school.weeklyFeedingMenu;
  const [title, setTitle] = useState(existing?.title || 'Weekly Canteen Menu');
  const [effectiveWeek, setEffectiveWeek] = useState(existing?.effectiveWeek || '');
  const [dailyCostLabel, setDailyCostLabel] = useState(existing?.dailyCostLabel || '');
  const [mealNote, setMealNote] = useState(existing?.mealNote || '');
  const [parentWhatsAppUrl, setParentWhatsAppUrl] = useState(school.parentWhatsAppUrl || '');
  const [parentSupportPhone, setParentSupportPhone] = useState(school.parentSupportPhone || '');
  const [days, setDays] = useState<FeedingDayEntry[]>(() =>
    MENU_DAYS.map((day) => {
      const found = existing?.days?.find((d) => d.day === day);
      return {
        day,
        breakfast: found?.breakfast || '',
        snack: found?.snack || '',
        lunch: found?.lunch || '',
        notes: found?.notes || '',
      };
    })
  );
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState('');

  const updateDayField = (
    dayName: FeedingDayEntry['day'],
    field: 'breakfast' | 'snack' | 'lunch' | 'notes',
    value: string
  ) => {
    setDays((prev) => prev.map((d) => (d.day === dayName ? { ...d, [field]: value } : d)));
  };

  const handleSave = async () => {
    setError('');
    setFeedback('');
    const trimmedWa = parentWhatsAppUrl.trim();
    if (trimmedWa && !getSafeExternalUrl(trimmedWa)) {
      setError('Parents WhatsApp / Support link must start with https:// or http://.');
      return;
    }
    setSaving(true);
    try {
      const nextMenu = {
        title: title.trim() || 'Weekly Canteen Menu',
        effectiveWeek: effectiveWeek.trim(),
        dailyCostLabel: dailyCostLabel.trim(),
        mealNote: mealNote.trim(),
        days: days.map((d) => ({
          day: d.day,
          breakfast: d.breakfast.trim(),
          snack: (d.snack || '').trim(),
          lunch: d.lunch.trim(),
          notes: (d.notes || '').trim(),
        })),
        updatedAt: new Date().toISOString(),
        updatedBy: actorEmail,
      };
      await updateSchoolProfile(school.id, {
        weeklyFeedingMenu: nextMenu,
        parentWhatsAppUrl: trimmedWa || '',
        parentWhatsAppGroupUrl: trimmedWa || '',
        parentSupportPhone: parentSupportPhone.trim() || '',
      });
      const updatedSchool: School = {
        ...school,
        weeklyFeedingMenu: nextMenu,
        parentWhatsAppUrl: trimmedWa || '',
        parentWhatsAppGroupUrl: trimmedWa || '',
        parentSupportPhone: parentSupportPhone.trim() || '',
      };
      onSchoolUpdated?.(updatedSchool);
      const ok = 'Published weekly feeding menu and parent support links to the Parent Portal.';
      setFeedback(ok);
      onSaved?.(ok);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save feeding menu.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card className="p-5 sm:p-6 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-base font-bold text-slate-950 dark:text-white flex items-center gap-2">
            <Utensils className="h-4 w-4 text-amber-600 dark:text-amber-400" />
            <span>Weekly Feeding Menu &amp; Parent Support Links</span>
          </h3>
          <p className="text-xs text-slate-500">
            Publish breakfast, snack, and lunch plans for parents to view in the Parent Portal Menu tab, plus your parents&apos; WhatsApp group or help desk phone.
          </p>
        </div>
        <Button size="sm" disabled={saving} onClick={() => void handleSave()}>
          <Save className="h-3.5 w-3.5" />
          {saving ? 'Saving...' : 'Save Menu & Support'}
        </Button>
      </div>

      {error && (
        <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300">
          {error}
        </div>
      )}
      {feedback && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300">
          {feedback}
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
        <div>
          <label className="block font-medium mb-1">Menu Title</label>
          <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Weekly Canteen Menu" />
        </div>
        <div>
          <label className="block font-medium mb-1">Week / Term Label</label>
          <Input
            value={effectiveWeek}
            onChange={(e) => setEffectiveWeek(e.target.value)}
            placeholder="e.g. Week 4 · Term 1"
          />
        </div>
        <div>
          <label className="block font-medium mb-1">Daily Meal Cost (Optional)</label>
          <Input
            value={dailyCostLabel}
            onChange={(e) => setDailyCostLabel(e.target.value)}
            placeholder="e.g. GHS 15 / day"
          />
        </div>
      </div>

      <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
        <table className="w-full text-left text-xs">
          <thead className="bg-slate-50 dark:bg-slate-900 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-3 py-2 w-28">Day</th>
              <th className="px-3 py-2">Breakfast</th>
              <th className="px-3 py-2">Snack (Optional)</th>
              <th className="px-3 py-2">Lunch</th>
              <th className="px-3 py-2 w-40">Note / Allergen</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
            {days.map((d) => (
              <tr key={d.day}>
                <td className="px-3 py-2 font-bold text-slate-900 dark:text-white">{d.day}</td>
                <td className="px-2 py-1.5">
                  <Input
                    className="h-8 text-xs"
                    placeholder="e.g. Tom Brown & bread"
                    value={d.breakfast}
                    onChange={(e) => updateDayField(d.day, 'breakfast', e.target.value)}
                  />
                </td>
                <td className="px-2 py-1.5">
                  <Input
                    className="h-8 text-xs"
                    placeholder="e.g. Fruit cup"
                    value={d.snack || ''}
                    onChange={(e) => updateDayField(d.day, 'snack', e.target.value)}
                  />
                </td>
                <td className="px-2 py-1.5">
                  <Input
                    className="h-8 text-xs"
                    placeholder="e.g. Jollof rice & chicken"
                    value={d.lunch}
                    onChange={(e) => updateDayField(d.day, 'lunch', e.target.value)}
                  />
                </td>
                <td className="px-2 py-1.5">
                  <Input
                    className="h-8 text-xs"
                    placeholder="e.g. Nut-free"
                    value={d.notes || ''}
                    onChange={(e) => updateDayField(d.day, 'notes', e.target.value)}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div>
        <label className="block text-xs font-medium mb-1">General Dietary / Canteen Notice</label>
        <Textarea
          rows={2}
          placeholder="e.g. Please notify the school office about any student food allergies."
          value={mealNote}
          onChange={(e) => setMealNote(e.target.value)}
        />
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs pt-2 border-t border-slate-200 dark:border-slate-800">
        <div>
          <label className="block font-medium mb-1">Parents&apos; WhatsApp Group Link (Optional)</label>
          <Input
            type="url"
            placeholder="https://chat.whatsapp.com/..."
            value={parentWhatsAppUrl}
            onChange={(e) => setParentWhatsAppUrl(e.target.value)}
          />
        </div>
        <div>
          <label className="block font-medium mb-1">Parent Help Desk Phone (Optional)</label>
          <Input
            placeholder="e.g. +233 24 000 0000"
            value={parentSupportPhone}
            onChange={(e) => setParentSupportPhone(e.target.value)}
          />
        </div>
      </div>
    </Card>
  );
};

// ============================================================================
// 2B. SCHOOL WHATSAPP BUTTON EDITOR CARD (STUDENTS, TEACHERS & PARENTS)
// ============================================================================
interface SchoolWhatsAppEditorCardProps {
  school: School;
  onSchoolUpdated?: (school: School) => void;
  onSaved?: (msg: string) => void;
}

export const SchoolWhatsAppEditorCard: React.FC<SchoolWhatsAppEditorCardProps> = ({
  school,
  onSchoolUpdated,
  onSaved,
}) => {
  const [waPhone, setWaPhone] = useState(school.schoolWhatsAppPhone || '');
  const [waUrl, setWaUrl] = useState(school.schoolWhatsAppUrl || '');
  const [staffGroupUrl, setStaffGroupUrl] = useState(school.staffWhatsAppGroupUrl || '');
  const [parentGroupUrl, setParentGroupUrl] = useState(
    school.parentWhatsAppGroupUrl || school.parentWhatsAppUrl || ''
  );
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState('');

  const previewDirectHref =
    buildWhatsAppHref(waUrl, `Hello ${school.name}, I am reaching out from the school portal.`) ||
    buildWhatsAppHref(waPhone, `Hello ${school.name}, I am reaching out from the school portal.`);
  const previewStaffGroupHref = buildWhatsAppHref(staffGroupUrl);
  const previewParentGroupHref = buildWhatsAppHref(parentGroupUrl);

  const handleSave = async () => {
    setError('');
    setFeedback('');
    const trimmedPhone = waPhone.trim();
    const trimmedUrl = waUrl.trim();
    const trimmedStaffGroup = staffGroupUrl.trim();
    const trimmedParentGroup = parentGroupUrl.trim();
    if (trimmedPhone && !buildWhatsAppHref(trimmedPhone)) {
      setError('Enter a valid school WhatsApp phone number (e.g. +233 24 123 4567 or 024 123 4567).');
      return;
    }
    if (trimmedUrl && !isValidWhatsAppInput(trimmedUrl)) {
      setError('School WhatsApp link must be a valid https://wa.me/..., https://chat.whatsapp.com/..., or WhatsApp channel URL.');
      return;
    }
    if (trimmedStaffGroup && !isValidWhatsAppInput(trimmedStaffGroup)) {
      setError('Staff WhatsApp group link must be a valid https://chat.whatsapp.com/... or WhatsApp URL.');
      return;
    }
    if (trimmedParentGroup && !isValidWhatsAppInput(trimmedParentGroup)) {
      setError("Parents' WhatsApp group link must be a valid https://chat.whatsapp.com/... or WhatsApp URL.");
      return;
    }
    setSaving(true);
    try {
      const updates: Partial<School> = {
        schoolWhatsAppPhone: trimmedPhone,
        schoolWhatsAppUrl: trimmedUrl,
        staffWhatsAppGroupUrl: trimmedStaffGroup,
        parentWhatsAppGroupUrl: trimmedParentGroup,
        parentWhatsAppUrl: trimmedParentGroup,
      };
      await updateSchoolProfile(school.id, updates);
      onSchoolUpdated?.({ ...school, ...updates });
      const msg =
        trimmedPhone || trimmedUrl || trimmedStaffGroup || trimmedParentGroup
          ? 'School WhatsApp chat and separate Staff/Parent group links updated.'
          : 'School WhatsApp settings cleared.';
      setFeedback(msg);
      onSaved?.(msg);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save school WhatsApp settings.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card className="p-6 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#16a34a] text-white shadow-sm">
            <WhatsAppIcon className="h-5 w-5" />
          </div>
          <div>
            <h3 className="font-display text-base font-bold text-slate-950 dark:text-white">
              School WhatsApp Chat &amp; Group Links
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5 leading-relaxed">
              Configure your school&apos;s direct WhatsApp chat button (for staff, parents, and students) plus separate invite links for the <strong>Staff WhatsApp Group</strong> and <strong>Parents&apos; WhatsApp Group</strong>.
            </p>
          </div>
        </div>
        <Button
          size="sm"
          disabled={saving}
          onClick={handleSave}
          className="bg-[#16a34a] text-white hover:bg-[#15803d]"
        >
          <Save className="h-3.5 w-3.5" />
          {saving ? 'Saving...' : 'Save WhatsApp'}
        </Button>
      </div>

      {error && (
        <div className="rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-xs text-red-900 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200">
          {error}
        </div>
      )}
      {feedback && (
        <div className="rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200">
          {feedback}
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
        <div>
          <label className="block font-semibold mb-1">School WhatsApp Phone Number (Direct Chat)</label>
          <Input
            placeholder="e.g. +233 24 123 4567 or 024 123 4567"
            value={waPhone}
            onChange={(e) => setWaPhone(e.target.value)}
          />
          <p className="mt-1 text-[11px] text-slate-500">
            Staff, parents, and students tap to send a direct WhatsApp message to the school.
          </p>
        </div>
        <div>
          <label className="block font-semibold mb-1">School WhatsApp Direct Link / Page (Optional)</label>
          <Input
            type="url"
            placeholder="https://wa.me/233..."
            value={waUrl}
            onChange={(e) => setWaUrl(e.target.value)}
          />
          <p className="mt-1 text-[11px] text-slate-500">
            Optional direct wa.me or channel link. Overrides the phone number if filled.
          </p>
        </div>
        <div>
          <label className="block font-semibold mb-1">Staff WhatsApp Group Link (Staff Only)</label>
          <Input
            type="url"
            placeholder="https://chat.whatsapp.com/..."
            value={staffGroupUrl}
            onChange={(e) => setStaffGroupUrl(e.target.value)}
          />
          <p className="mt-1 text-[11px] text-slate-500">
            Visible only to teachers and school staff inside their portals.
          </p>
        </div>
        <div>
          <label className="block font-semibold mb-1">Parents&apos; WhatsApp Group Link (Parents Only)</label>
          <Input
            type="url"
            placeholder="https://chat.whatsapp.com/..."
            value={parentGroupUrl}
            onChange={(e) => setParentGroupUrl(e.target.value)}
          />
          <p className="mt-1 text-[11px] text-slate-500">
            Visible only to parents/guardians inside the Parent Portal.
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50/60 px-4 py-3 text-xs dark:border-emerald-900 dark:bg-emerald-950/25">
        <span className="text-slate-700 dark:text-slate-300">
          {previewDirectHref || previewStaffGroupHref || previewParentGroupHref
            ? 'Live previews:'
            : 'Enter a phone number or group link above to enable WhatsApp buttons.'}
        </span>
        <div className="flex flex-wrap items-center gap-2">
          {previewDirectHref && (
            <WhatsAppButton
              href={previewDirectHref}
              label="School WhatsApp"
              size="xs"
              title="Direct chat shown to staff, parents, and students"
            />
          )}
          {previewStaffGroupHref && (
            <WhatsAppButton
              href={previewStaffGroupHref}
              label="Staff Group"
              size="xs"
              variant="soft"
              title="Group link shown only to staff"
            />
          )}
          {previewParentGroupHref && (
            <WhatsAppButton
              href={previewParentGroupHref}
              label="Parents Group"
              size="xs"
              variant="outline"
              title="Group link shown only to parents"
            />
          )}
        </div>
      </div>
    </Card>
  );
};

// ============================================================================
// 3. PARENT SETTINGS, SECURITY, PASSWORD & HELP TAB
// ============================================================================
interface ParentSettingsTabProps {
  school: School;
  actorEmail: string;
  scopedStudents: Student[];
  onSignOut?: () => void;
  onNavigateTab: (tab: ParentPortalTab) => void;
}

export const ParentSettingsTab: React.FC<ParentSettingsTabProps> = ({
  school,
  actorEmail,
  scopedStudents,
  onSignOut,
  onNavigateTab,
}) => {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [pwBusy, setPwBusy] = useState(false);
  const [pwError, setPwError] = useState('');
  const [pwSuccess, setPwSuccess] = useState('');
  const [signOutModalOpen, setSignOutModalOpen] = useState(false);

  const safeWaUrl = resolveSchoolWhatsAppHref(
    school,
    `Hello ${school.name}, I am a parent reaching out from the Parent Portal.`
  );
  const safeParentGroupUrl = resolveSchoolParentGroupHref(school);
  const primaryGuardianName = scopedStudents[0]?.guardianName || actorEmail.split('@')[0] || 'Parent';
  const primaryGuardianPhone = scopedStudents[0]?.guardianPhone || '';

  const handleUpdatePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwError('');
    setPwSuccess('');
    if (!currentPassword) {
      setPwError('Enter your current password to confirm your identity.');
      return;
    }
    if (newPassword.length < 6) {
      setPwError('New password must be at least 6 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setPwError('New password and confirmation do not match.');
      return;
    }
    setPwBusy(true);
    try {
      // Verify current password first before allowing change
      const { error: verifyErr } = await supabase.auth.signInWithPassword({
        email: actorEmail,
        password: currentPassword,
      });
      if (verifyErr) {
        setPwError('Current password is incorrect.');
        return;
      }
      const { error: updErr } = await supabase.auth.updateUser({
        password: newPassword,
        data: { mustChangePassword: false },
      });
      if (updErr) throw updErr;
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setPwSuccess('Your password has been updated securely.');
    } catch (err) {
      setPwError(err instanceof Error ? err.message : 'Unable to update password right now.');
    } finally {
      setPwBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Profile & Install */}
        <Card className="lg:col-span-5 p-5 sm:p-6 space-y-4">
          <div className="flex items-center gap-2.5">
            <Settings className="h-5 w-5 text-[#0b3a75] dark:text-amber-400" />
            <div>
              <h2 className="text-base font-bold text-slate-950 dark:text-white">
                Account &amp; Profile
              </h2>
              <p className="text-xs text-slate-500">Your linked guardian details at {school.name}</p>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-2 text-xs dark:border-slate-800 dark:bg-slate-900">
            <div className="flex justify-between gap-2">
              <span className="text-slate-500">Guardian Name</span>
              <span className="font-semibold text-slate-900 dark:text-white">{primaryGuardianName}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-slate-500">Login Email</span>
              <span className="font-mono text-slate-900 dark:text-white truncate">{actorEmail}</span>
            </div>
            {primaryGuardianPhone && (
              <div className="flex justify-between gap-2">
                <span className="text-slate-500">Registered Phone</span>
                <span className="font-mono text-slate-900 dark:text-white">{primaryGuardianPhone}</span>
              </div>
            )}
            <div className="flex justify-between gap-2">
              <span className="text-slate-500">Linked Ward(s)</span>
              <span className="font-semibold text-slate-900 dark:text-white">
                {scopedStudents.length} student{scopedStudents.length === 1 ? '' : 's'}
              </span>
            </div>
          </div>

          <p className="text-[11px] text-slate-500">
            To update your phone number or ward records, please message the school office so records stay verified.
          </p>

          <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-800 dark:text-slate-200">
              <Smartphone className="h-4 w-4 text-emerald-600" />
              <span>Install {school.name} App</span>
            </div>
            <PWAInstallButton />
          </div>

          {onSignOut && (
            <div className="pt-3 border-t border-slate-200 dark:border-slate-800">
              <Button
                type="button"
                variant="outline"
                className="w-full text-rose-700 border-rose-200 hover:bg-rose-50 dark:text-rose-400 dark:border-rose-900 dark:hover:bg-rose-950/40"
                onClick={() => setSignOutModalOpen(true)}
              >
                <LogOut className="h-4 w-4" /> Sign Out of Parent Portal
              </Button>
            </div>
          )}
        </Card>

        {/* Change Password */}
        <Card className="lg:col-span-7 p-5 sm:p-6 space-y-4">
          <div className="flex items-center gap-2.5">
            <KeyRound className="h-5 w-5 text-[#0b3a75] dark:text-amber-400" />
            <div>
              <h2 className="text-base font-bold text-slate-950 dark:text-white">
                Change Password &amp; Privacy
              </h2>
              <p className="text-xs text-slate-500">
                Keep your password private — school staff will never ask you to share it in a group chat.
              </p>
            </div>
          </div>

          <form onSubmit={handleUpdatePassword} className="space-y-3 max-w-md">
            <div>
              <label className="block text-xs font-medium mb-1">Current Password</label>
              <Input
                type="password"
                autoComplete="current-password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                required
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">New Password</label>
              <Input
                type="password"
                autoComplete="new-password"
                minLength={6}
                placeholder="Minimum 6 characters"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                required
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Confirm New Password</label>
              <Input
                type="password"
                autoComplete="new-password"
                minLength={6}
                placeholder="Re-enter new password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                required
              />
            </div>

            {pwError && (
              <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300">
                {pwError}
              </div>
            )}
            {pwSuccess && (
              <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300">
                {pwSuccess}
              </div>
            )}

            <Button type="submit" disabled={pwBusy}>
              <Lock className="h-3.5 w-3.5" />
              {pwBusy ? 'Updating Password...' : 'Change Password'}
            </Button>
          </form>

          <div className="rounded-xl border border-emerald-200/80 bg-emerald-50/60 p-3.5 text-xs text-emerald-950 dark:border-emerald-900/60 dark:bg-emerald-950/25 dark:text-emerald-200 flex items-start gap-2.5">
            <ShieldCheck className="h-4 w-4 text-emerald-700 dark:text-emerald-400 shrink-0 mt-0.5" />
            <span>
              On a shared phone or computer, always sign out when you finish checking reports or paying fees. Only approve Mobile Money prompts that you started yourself.
            </span>
          </div>
        </Card>
      </div>

      {/* Help, Troubleshooting & Parents' WhatsApp Group */}
      <Card className="p-5 sm:p-6 space-y-4">
        <div className="flex items-center gap-2">
          <HelpCircle className="h-5 w-5 text-sky-600 dark:text-sky-400" />
          <h3 className="text-base font-bold text-slate-950 dark:text-white">
            Sign-In Help &amp; Parent Support
          </h3>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
          <div className="rounded-xl border border-slate-200 p-3.5 space-y-1 dark:border-slate-800">
            <div className="flex items-center gap-1.5 font-bold text-slate-900 dark:text-white">
              <CheckCircle2 className="h-4 w-4 text-emerald-600" /> Check Your Details
            </div>
            <p className="text-slate-500">
              Confirm you are signing in with the exact email/phone registered with {school.name} at admission.
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 p-3.5 space-y-1 dark:border-slate-800">
            <div className="flex items-center gap-1.5 font-bold text-slate-900 dark:text-white">
              <Lock className="h-4 w-4 text-sky-600" /> Check Password Letters
            </div>
            <p className="text-slate-500">
              Passwords are case-sensitive. Check capital letters and spaces before trying again.
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 p-3.5 space-y-1 dark:border-slate-800">
            <div className="flex items-center gap-1.5 font-bold text-slate-900 dark:text-white">
              <Wifi className="h-4 w-4 text-amber-600" /> Stable Connection
            </div>
            <p className="text-slate-500">
              Make sure you have a stable internet connection when downloading PDF reports or verifying Mobile Money payments.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 pt-1">
          <Button size="sm" onClick={() => onNavigateTab('messages')}>
            <MessageSquare className="h-3.5 w-3.5" /> Message School Office
          </Button>
          {(school.parentSupportPhone || school.phone) && (
            <a
              href={`tel:${(school.parentSupportPhone || school.phone || '').replace(/\s+/g, '')}`}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
            >
              <Phone className="h-3.5 w-3.5 text-emerald-600" />
              Call Support ({school.parentSupportPhone || school.phone})
            </a>
          )}
          {safeWaUrl && (
            <WhatsAppButton
              href={safeWaUrl}
              label="Message School on WhatsApp"
              size="sm"
            />
          )}
          {safeParentGroupUrl && (
            <WhatsAppButton
              href={safeParentGroupUrl}
              label="Join Parents' WhatsApp Group"
              size="sm"
              variant="soft"
              title="Open the Parents' WhatsApp Group"
            />
          )}
        </div>
      </Card>

      <Modal
        open={signOutModalOpen}
        onClose={() => setSignOutModalOpen(false)}
        title="Sign Out of Parent Portal?"
        subtitle={school.name}
        maxWidth="max-w-sm"
        compact
      >
        <div className="space-y-4 text-xs">
          <p className="text-slate-600 dark:text-slate-300">
            Are you sure you want to sign out? Signing out keeps your ward&apos;s account safe on shared devices.
          </p>
          <div className="flex justify-end gap-2">
            <Button size="sm" variant="outline" onClick={() => setSignOutModalOpen(false)}>
              Cancel
            </Button>
            <Button
              size="sm"
              className="bg-rose-600 hover:bg-rose-700 text-white"
              onClick={() => {
                setSignOutModalOpen(false);
                onSignOut?.();
              }}
            >
              <LogOut className="h-3.5 w-3.5" /> Yes, Sign Out
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
};

// ============================================================================
// 4. MOBILE-FIRST PARENT BOTTOM NAVIGATION BAR
// ============================================================================
interface ParentMobileBottomBarProps {
  activeTab: ParentPortalTab;
  unreadRepliesCount?: number;
  onSelect: (tab: ParentPortalTab) => void;
}

export const ParentMobileBottomBar: React.FC<ParentMobileBottomBarProps> = ({
  activeTab,
  unreadRepliesCount = 0,
  onSelect,
}) => {
  const items: {
    key: ParentPortalTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    badge?: number;
  }[] = [
    { key: 'overview', label: 'Home', icon: Home },
    { key: 'financials', label: 'Fees', icon: CreditCard },
    { key: 'academics', label: 'Reports', icon: GraduationCap },
    { key: 'menu', label: 'Menu', icon: Utensils },
    { key: 'messages', label: 'Messages', icon: MessageSquare, badge: unreadRepliesCount },
    { key: 'settings', label: 'Settings', icon: Settings },
  ];

  return (
    <nav
      aria-label="Parent Portal Navigation"
      className="fixed bottom-0 inset-x-0 z-40 lg:hidden border-t border-slate-200 bg-white/95 backdrop-blur-md dark:border-slate-800 dark:bg-[#140a13]/95 print:hidden"
    >
      <div className="grid grid-cols-6 max-w-2xl mx-auto">
        {items.map((item) => {
          const active = activeTab === item.key;
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => onSelect(item.key)}
              className={`relative flex flex-col items-center justify-center py-2.5 gap-0.5 text-[10px] font-semibold transition-colors cursor-pointer ${
                active
                  ? 'text-[#0b3a75] dark:text-amber-400'
                  : 'text-slate-500 hover:text-slate-900 dark:text-rose-200/60 dark:hover:text-white'
              }`}
            >
              <span className="relative">
                <item.icon className={`h-4 w-4 ${active ? 'stroke-[2.4]' : ''}`} />
                {item.badge && item.badge > 0 ? (
                  <span className="absolute -top-1.5 -right-2 min-w-[14px] h-[14px] rounded-full bg-rose-600 px-1 text-[9px] font-bold text-white flex items-center justify-center">
                    {item.badge > 9 ? '9+' : item.badge}
                  </span>
                ) : null}
              </span>
              <span className="truncate max-w-full px-0.5">{item.label}</span>
              {active && (
                <span className="absolute top-0 inset-x-3 h-0.5 rounded-full bg-[#0b3a75] dark:bg-amber-400" />
              )}
            </button>
          );
        })}
      </div>
    </nav>
  );
};
