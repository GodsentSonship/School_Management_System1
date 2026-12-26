import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  CreditCard,
  Globe,
  HelpCircle,
  Image as ImageIcon,
  Layers,
  LayoutDashboard,
  Megaphone,
  Plus,
  RotateCcw,
  Save,
  Sparkles,
  Trash2,
  Upload,
  Users,
} from 'lucide-react';
import type { LandingPageContent, PlatformPricingRules } from '../../types/edugap';
import {
  DEFAULT_LANDING_PAGE_CONTENT,
  getSafeMediaUrl,
  mergeLandingContent,
} from '../../lib/landingContent';
import { readAndCompressImageFile } from '../../lib/utils';
import { savePlatformConfigViaApi } from '../../services/edugapService';
import { Button, Card, Input, Textarea } from '../ui/Primitives';

interface LandingPageEditorProps {
  pricingRules: PlatformPricingRules;
  onSaved: (nextLanding: LandingPageContent) => void;
}

type EditorSection =
  | 'hero'
  | 'ecosystem'
  | 'capabilities'
  | 'portals'
  | 'pricing_about'
  | 'faqs'
  | 'callout_footer';

const SECTION_TABS: {
  key: EditorSection;
  label: string;
  icon: React.FC<{ className?: string }>;
  activeClass: string;
}[] = [
  {
    key: 'hero',
    label: 'Hero & Brand',
    icon: Sparkles,
    activeClass: 'bg-blue-600 text-white border-blue-600',
  },
  {
    key: 'ecosystem',
    label: 'Ecosystem & Stats',
    icon: LayoutDashboard,
    activeClass: 'bg-emerald-600 text-white border-emerald-600',
  },
  {
    key: 'capabilities',
    label: 'Capabilities',
    icon: Layers,
    activeClass: 'bg-violet-600 text-white border-violet-600',
  },
  {
    key: 'portals',
    label: 'Role Portals',
    icon: Users,
    activeClass: 'bg-amber-600 text-white border-amber-600',
  },
  {
    key: 'pricing_about',
    label: 'Pricing, Track & About',
    icon: CreditCard,
    activeClass: 'bg-sky-600 text-white border-sky-600',
  },
  {
    key: 'faqs',
    label: 'FAQs',
    icon: HelpCircle,
    activeClass: 'bg-rose-600 text-white border-rose-600',
  },
  {
    key: 'callout_footer',
    label: 'Callout & Footer',
    icon: Megaphone,
    activeClass: 'bg-indigo-600 text-white border-indigo-600',
  },
];

export const LandingPageEditor: React.FC<LandingPageEditorProps> = ({
  pricingRules,
  onSaved,
}) => {
  const [section, setSection] = useState<EditorSection>('hero');
  const [draft, setDraft] = useState<LandingPageContent>(() =>
    mergeLandingContent(pricingRules.landingContent)
  );
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState<'hero' | 'ecosystem' | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    setDraft(mergeLandingContent(pricingRules.landingContent));
  }, [pricingRules.landingContent]);

  const setField = <K extends keyof LandingPageContent>(
    key: K,
    value: LandingPageContent[K]
  ) => {
    setDraft((prev) => ({ ...prev, [key]: value }));
    setNotice('');
    setError('');
  };

  const handleImageUpload = async (
    target: 'hero' | 'ecosystem',
    file: File | null | undefined
  ) => {
    if (!file) return;
    setError('');
    setNotice('');
    setUploading(target);
    try {
      const dataUrl = await readAndCompressImageFile(file, {
        maxSize: target === 'hero' ? 1400 : 1200,
        quality: 0.78,
      });
      if (dataUrl.length > 680_000) {
        throw new Error('Image is still too large after compression. Please use a smaller JPG/PNG or paste an https:// image URL.');
      }
      if (target === 'hero') {
        setField('heroImageUrl', dataUrl);
      } else {
        setField('ecosystemImageUrl', dataUrl);
      }
      setNotice('Image loaded into preview. Click "Save Website Changes" to publish.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to process image.');
    } finally {
      setUploading(null);
    }
  };

  const handleSave = async () => {
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const payloadRules: PlatformPricingRules = {
        ...pricingRules,
        landingContent: draft,
      };
      await savePlatformConfigViaApi({
        section: 'landing',
        pricingRules: payloadRules,
      });
      onSaved(draft);
      setNotice('Website & home page changes saved and published live.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save website changes.');
    } finally {
      setSaving(false);
    }
  };

  const handleResetDefaults = () => {
    setDraft(mergeLandingContent(DEFAULT_LANDING_PAGE_CONTENT));
    setConfirmReset(false);
    setNotice('Default text restored in editor. Click "Save Website Changes" to apply live.');
    setError('');
  };

  const heroPreview = getSafeMediaUrl(draft.heroImageUrl, '');
  const ecoPreview = getSafeMediaUrl(draft.ecosystemImageUrl, '');

  return (
    <div className="space-y-4">
      {/* Header Banner */}
      <Card className="p-5 sm:p-6 border-indigo-200/80 bg-gradient-to-br from-indigo-50/80 via-white to-blue-50/60 dark:border-indigo-900/50 dark:from-indigo-950/30 dark:via-slate-900 dark:to-slate-900">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1 max-w-2xl">
            <div className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-indigo-700 dark:text-indigo-300">
              <Globe className="h-4 w-4" />
              <span>Website &amp; Home Page Editor</span>
            </div>
            <h2 className="text-lg font-bold text-slate-950 dark:text-white">
              Edit Everything on the Main Home Page
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              Customize headlines, descriptions, photos, stats, capability cards, portal summaries, pricing titles, FAQs, bottom callout band, and footer text. Changes appear live immediately after saving.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {confirmReset ? (
              <>
                <Button size="sm" variant="danger" onClick={handleResetDefaults}>
                  Confirm Reset
                </Button>
                <Button size="sm" variant="outline" onClick={() => setConfirmReset(false)}>
                  Cancel
                </Button>
              </>
            ) : (
              <Button size="sm" variant="outline" onClick={() => setConfirmReset(true)}>
                <RotateCcw className="h-3.5 w-3.5" /> Reset Defaults
              </Button>
            )}
            <Button
              size="sm"
              disabled={saving}
              onClick={handleSave}
              className="bg-indigo-600 hover:bg-indigo-700 text-white"
            >
              <Save className="h-3.5 w-3.5" />
              {saving ? 'Publishing...' : 'Save Website Changes'}
            </Button>
          </div>
        </div>

        {/* Sub-section navigation */}
        <div className="mt-4 flex flex-wrap gap-2">
          {SECTION_TABS.map((t) => {
            const Icon = t.icon;
            const active = section === t.key;
            return (
              <button
                key={t.key}
                type="button"
                onClick={() => setSection(t.key)}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                  active
                    ? t.activeClass
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>
      </Card>

      {notice && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-medium text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
          <span>{notice}</span>
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs font-medium text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">
          {error}
        </div>
      )}

      {/* 1. HERO & BRAND */}
      {section === 'hero' && (
        <Card className="p-5 sm:p-6 space-y-5">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
            <div className="md:col-span-2 space-y-1">
              <label className="font-semibold text-slate-700 dark:text-slate-200">Main Hero Headline</label>
              <Input
                value={draft.heroTitle}
                onChange={(e) => setField('heroTitle', e.target.value)}
                placeholder="EDUGAP School Management System"
              />
            </div>
            <div className="md:col-span-2 space-y-1">
              <label className="font-semibold text-slate-700 dark:text-slate-200">Hero Subtitle</label>
              <Textarea
                rows={2}
                value={draft.heroSubtitle}
                onChange={(e) => setField('heroSubtitle', e.target.value)}
              />
            </div>
            <div className="md:col-span-2 space-y-1">
              <label className="font-semibold text-slate-700 dark:text-slate-200">Hero Tagline / Organization Line</label>
              <Input
                value={draft.heroTagline}
                onChange={(e) => setField('heroTagline', e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <label className="font-semibold text-slate-700 dark:text-slate-200">Login Button Label</label>
              <Input
                value={draft.heroLoginButtonLabel}
                onChange={(e) => setField('heroLoginButtonLabel', e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <label className="font-semibold text-slate-700 dark:text-slate-200">Register School Button Label</label>
              <Input
                value={draft.heroRegisterButtonLabel}
                onChange={(e) => setField('heroRegisterButtonLabel', e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <label className="font-semibold text-slate-700 dark:text-slate-200">About Button Label</label>
              <Input
                value={draft.heroAboutButtonLabel}
                onChange={(e) => setField('heroAboutButtonLabel', e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <label className="font-semibold text-slate-700 dark:text-slate-200">Chat CEO of EduGap Button Label</label>
              <Input
                value={draft.heroWhatsAppButtonLabel}
                onChange={(e) => setField('heroWhatsAppButtonLabel', e.target.value)}
              />
            </div>
          </div>

          <div className="border-t border-slate-200 pt-4 dark:border-slate-800 space-y-3 text-xs">
            <h3 className="font-bold text-sm flex items-center gap-2">
              <ImageIcon className="h-4 w-4 text-blue-600" />
              Hero Background Image (Optional)
            </h3>
            <p className="text-[11px] text-slate-500">
              Leave blank to use the built-in campus banner, upload a photo, or paste an https:// image link.
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <Input
                className="flex-1 min-w-[220px]"
                value={draft.heroImageUrl || ''}
                onChange={(e) => setField('heroImageUrl', e.target.value)}
                placeholder="https://... or upload an image"
              />
              <label className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200">
                <Upload className="h-3.5 w-3.5" />
                {uploading === 'hero' ? 'Loading...' : 'Upload Image'}
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  className="sr-only"
                  onChange={(e) => handleImageUpload('hero', e.target.files?.[0])}
                />
              </label>
              {draft.heroImageUrl && (
                <Button size="sm" variant="outline" onClick={() => setField('heroImageUrl', '')}>
                  Use Default
                </Button>
              )}
            </div>
            {heroPreview && (
              <img
                src={heroPreview}
                alt="Hero preview"
                className="h-36 w-full max-w-md rounded-xl border border-slate-200 object-cover dark:border-slate-700"
              />
            )}
          </div>

          <div className="border-t border-slate-200 pt-4 dark:border-slate-800 grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
            <div className="space-y-1">
              <label className="font-semibold text-slate-700 dark:text-slate-200">Updates Bar Label</label>
              <Input
                value={draft.tickerBadgeLabel}
                onChange={(e) => setField('tickerBadgeLabel', e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <label className="font-semibold text-slate-700 dark:text-slate-200">Track Application Link Label</label>
              <Input
                value={draft.tickerTrackAppLabel}
                onChange={(e) => setField('tickerTrackAppLabel', e.target.value)}
              />
            </div>
          </div>
        </Card>
      )}

      {/* 2. ECOSYSTEM & STATS */}
      {section === 'ecosystem' && (
        <Card className="p-5 sm:p-6 space-y-5 text-xs">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-1">
              <label className="font-semibold">Section Heading</label>
              <Input
                value={draft.ecosystemHeading}
                onChange={(e) => setField('ecosystemHeading', e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <label className="font-semibold">Highlight Eyebrow</label>
              <Input
                value={draft.ecosystemEyebrow}
                onChange={(e) => setField('ecosystemEyebrow', e.target.value)}
              />
            </div>
            <div className="md:col-span-2 space-y-1">
              <label className="font-semibold">Section Subtitle</label>
              <Input
                value={draft.ecosystemSubtitle}
                onChange={(e) => setField('ecosystemSubtitle', e.target.value)}
              />
            </div>
            <div className="md:col-span-2 space-y-1">
              <label className="font-semibold">Feature Card Headline</label>
              <Input
                value={draft.ecosystemCardTitle}
                onChange={(e) => setField('ecosystemCardTitle', e.target.value)}
              />
            </div>
            <div className="md:col-span-2 space-y-1">
              <label className="font-semibold">Feature Card Description</label>
              <Textarea
                rows={3}
                value={draft.ecosystemCardBody}
                onChange={(e) => setField('ecosystemCardBody', e.target.value)}
              />
            </div>
          </div>

          <div className="border-t border-slate-200 pt-4 dark:border-slate-800 space-y-3">
            <h3 className="font-bold text-sm flex items-center gap-2">
              <ImageIcon className="h-4 w-4 text-emerald-600" />
              Classroom / Ecosystem Photo (Optional)
            </h3>
            <div className="flex flex-wrap items-center gap-2">
              <Input
                className="flex-1 min-w-[220px]"
                value={draft.ecosystemImageUrl || ''}
                onChange={(e) => setField('ecosystemImageUrl', e.target.value)}
                placeholder="https://... or upload an image"
              />
              <label className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200">
                <Upload className="h-3.5 w-3.5" />
                {uploading === 'ecosystem' ? 'Loading...' : 'Upload Image'}
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  className="sr-only"
                  onChange={(e) => handleImageUpload('ecosystem', e.target.files?.[0])}
                />
              </label>
              {draft.ecosystemImageUrl && (
                <Button size="sm" variant="outline" onClick={() => setField('ecosystemImageUrl', '')}>
                  Use Default
                </Button>
              )}
            </div>
            {ecoPreview && (
              <img
                src={ecoPreview}
                alt="Ecosystem preview"
                className="h-36 w-full max-w-md rounded-xl border border-slate-200 object-cover dark:border-slate-700"
              />
            )}
          </div>

          <div className="border-t border-slate-200 pt-4 dark:border-slate-800 space-y-3">
            <h3 className="font-bold text-sm">4 Highlight Stat Blocks</h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {draft.ecosystemStats.map((stat, idx) => (
                <div
                  key={idx}
                  className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 space-y-2 dark:border-slate-800 dark:bg-slate-950/40"
                >
                  <div className="text-[11px] font-bold uppercase text-slate-500">Stat {idx + 1}</div>
                  <Input
                    value={stat.value}
                    onChange={(e) => {
                      const next = [...draft.ecosystemStats];
                      next[idx] = { ...next[idx], value: e.target.value };
                      setField('ecosystemStats', next);
                    }}
                    placeholder="Value (e.g. 100%)"
                  />
                  <Input
                    value={stat.label}
                    onChange={(e) => {
                      const next = [...draft.ecosystemStats];
                      next[idx] = { ...next[idx], label: e.target.value };
                      setField('ecosystemStats', next);
                    }}
                    placeholder="Short description"
                  />
                </div>
              ))}
            </div>
          </div>
        </Card>
      )}

      {/* 3. CAPABILITIES */}
      {section === 'capabilities' && (
        <Card className="p-5 sm:p-6 space-y-5 text-xs">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="space-y-1">
              <label className="font-semibold">Section Eyebrow</label>
              <Input
                value={draft.capabilitiesEyebrow}
                onChange={(e) => setField('capabilitiesEyebrow', e.target.value)}
              />
            </div>
            <div className="md:col-span-2 space-y-1">
              <label className="font-semibold">Section Heading</label>
              <Input
                value={draft.capabilitiesHeading}
                onChange={(e) => setField('capabilitiesHeading', e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <label className="font-semibold">Button Label</label>
              <Input
                value={draft.capabilitiesButtonLabel}
                onChange={(e) => setField('capabilitiesButtonLabel', e.target.value)}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {draft.capabilities.map((card, idx) => (
              <div
                key={idx}
                className="rounded-xl border border-violet-200/80 bg-violet-50/40 p-4 space-y-2.5 dark:border-violet-900/50 dark:bg-violet-950/20"
              >
                <div className="text-[11px] font-bold uppercase text-violet-700 dark:text-violet-300">
                  Capability Card {idx + 1}
                </div>
                <Input
                  value={card.title}
                  onChange={(e) => {
                    const next = [...draft.capabilities];
                    next[idx] = { ...next[idx], title: e.target.value };
                    setField('capabilities', next);
                  }}
                />
                <Textarea
                  rows={3}
                  value={card.description}
                  onChange={(e) => {
                    const next = [...draft.capabilities];
                    next[idx] = { ...next[idx], description: e.target.value };
                    setField('capabilities', next);
                  }}
                />
              </div>
            ))}
          </div>
        </Card>
      )}

      {/* 4. ROLE PORTALS */}
      {section === 'portals' && (
        <Card className="p-5 sm:p-6 space-y-5 text-xs">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="space-y-1">
              <label className="font-semibold">Section Eyebrow</label>
              <Input
                value={draft.portalsEyebrow}
                onChange={(e) => setField('portalsEyebrow', e.target.value)}
              />
            </div>
            <div className="md:col-span-2 space-y-1">
              <label className="font-semibold">Section Heading</label>
              <Input
                value={draft.portalsHeading}
                onChange={(e) => setField('portalsHeading', e.target.value)}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {draft.portals.map((card, idx) => (
              <div
                key={idx}
                className="rounded-xl border border-amber-200/80 bg-amber-50/40 p-4 space-y-2.5 dark:border-amber-900/50 dark:bg-amber-950/20"
              >
                <div className="text-[11px] font-bold uppercase text-amber-800 dark:text-amber-300">
                  Portal Card {idx + 1}
                </div>
                <Input
                  value={card.title}
                  onChange={(e) => {
                    const next = [...draft.portals];
                    next[idx] = { ...next[idx], title: e.target.value };
                    setField('portals', next);
                  }}
                />
                <Textarea
                  rows={3}
                  value={card.description}
                  onChange={(e) => {
                    const next = [...draft.portals];
                    next[idx] = { ...next[idx], description: e.target.value };
                    setField('portals', next);
                  }}
                />
              </div>
            ))}
          </div>
        </Card>
      )}

      {/* 5. PRICING, TRACK APP & ABOUT */}
      {section === 'pricing_about' && (
        <div className="space-y-4 text-xs">
          <Card className="p-5 sm:p-6 space-y-3">
            <h3 className="text-sm font-bold text-slate-950 dark:text-white">Pricing Section Header</h3>
            <p className="text-[11px] text-slate-500">
              Individual plan prices and SMS top-up packages are configured under the <strong>Packages</strong> tab.
            </p>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div className="space-y-1">
                <label className="font-semibold">Eyebrow</label>
                <Input
                  value={draft.pricingEyebrow}
                  onChange={(e) => setField('pricingEyebrow', e.target.value)}
                />
              </div>
              <div className="md:col-span-2 space-y-1">
                <label className="font-semibold">Heading</label>
                <Input
                  value={draft.pricingHeading}
                  onChange={(e) => setField('pricingHeading', e.target.value)}
                />
              </div>
            </div>
          </Card>

          <Card className="p-5 sm:p-6 space-y-3">
            <h3 className="text-sm font-bold text-slate-950 dark:text-white">Track Application Card</h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="font-semibold">Eyebrow</label>
                <Input
                  value={draft.trackAppEyebrow}
                  onChange={(e) => setField('trackAppEyebrow', e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <label className="font-semibold">Heading</label>
                <Input
                  value={draft.trackAppHeading}
                  onChange={(e) => setField('trackAppHeading', e.target.value)}
                />
              </div>
              <div className="md:col-span-2 space-y-1">
                <label className="font-semibold">Subtitle</label>
                <Textarea
                  rows={2}
                  value={draft.trackAppSubtitle}
                  onChange={(e) => setField('trackAppSubtitle', e.target.value)}
                />
              </div>
            </div>
          </Card>

          <Card className="p-5 sm:p-6 space-y-3">
            <h3 className="text-sm font-bold text-slate-950 dark:text-white">About Section</h3>
            <p className="text-[11px] text-slate-500">
              Your phone number, email, WhatsApp, and Google Maps link are configured under the <strong>Contact</strong> tab.
            </p>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="font-semibold">Eyebrow</label>
                <Input
                  value={draft.aboutEyebrow}
                  onChange={(e) => setField('aboutEyebrow', e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <label className="font-semibold">Heading</label>
                <Input
                  value={draft.aboutHeading}
                  onChange={(e) => setField('aboutHeading', e.target.value)}
                />
              </div>
              <div className="md:col-span-2 space-y-1">
                <label className="font-semibold">Description</label>
                <Textarea
                  rows={3}
                  value={draft.aboutBody}
                  onChange={(e) => setField('aboutBody', e.target.value)}
                />
              </div>
              <div className="md:col-span-2 space-y-1">
                <label className="font-semibold">Support Hours Line</label>
                <Input
                  value={draft.aboutHoursLabel}
                  onChange={(e) => setField('aboutHoursLabel', e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <label className="font-semibold">Apply Button Label</label>
                <Input
                  value={draft.aboutApplyButtonLabel}
                  onChange={(e) => setField('aboutApplyButtonLabel', e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <label className="font-semibold">Quote Button Label</label>
                <Input
                  value={draft.aboutQuoteButtonLabel}
                  onChange={(e) => setField('aboutQuoteButtonLabel', e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <label className="font-semibold">WhatsApp Button Label</label>
                <Input
                  value={draft.aboutWhatsAppButtonLabel}
                  onChange={(e) => setField('aboutWhatsAppButtonLabel', e.target.value)}
                />
              </div>
            </div>
          </Card>
        </div>
      )}

      {/* 6. FAQs */}
      {section === 'faqs' && (
        <Card className="p-5 sm:p-6 space-y-4 text-xs">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 flex-1 min-w-[260px]">
              <div className="space-y-1">
                <label className="font-semibold">FAQ Eyebrow</label>
                <Input
                  value={draft.faqEyebrow}
                  onChange={(e) => setField('faqEyebrow', e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <label className="font-semibold">FAQ Heading</label>
                <Input
                  value={draft.faqHeading}
                  onChange={(e) => setField('faqHeading', e.target.value)}
                />
              </div>
            </div>
            <Button
              size="sm"
              variant="outline"
              disabled={draft.faqs.length >= 20}
              onClick={() =>
                setField('faqs', [
                  ...draft.faqs,
                  { q: 'New Question?', a: 'Write the clear answer here.' },
                ])
              }
            >
              <Plus className="h-3.5 w-3.5" /> Add FAQ Item
            </Button>
          </div>

          <div className="space-y-3">
            {draft.faqs.map((faq, idx) => (
              <div
                key={idx}
                className="rounded-xl border border-rose-200/80 bg-rose-50/40 p-4 space-y-2.5 dark:border-rose-900/50 dark:bg-rose-950/20"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold uppercase text-rose-700 dark:text-rose-300">
                    Question {idx + 1}
                  </span>
                  {draft.faqs.length > 1 && (
                    <button
                      type="button"
                      onClick={() =>
                        setField(
                          'faqs',
                          draft.faqs.filter((_, i) => i !== idx)
                        )
                      }
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-red-600 hover:underline cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" /> Remove
                    </button>
                  )}
                </div>
                <Input
                  value={faq.q}
                  onChange={(e) => {
                    const next = [...draft.faqs];
                    next[idx] = { ...next[idx], q: e.target.value };
                    setField('faqs', next);
                  }}
                  placeholder="Question"
                />
                <Textarea
                  rows={2}
                  value={faq.a}
                  onChange={(e) => {
                    const next = [...draft.faqs];
                    next[idx] = { ...next[idx], a: e.target.value };
                    setField('faqs', next);
                  }}
                  placeholder="Answer"
                />
              </div>
            ))}
          </div>
        </Card>
      )}

      {/* 7. CALLOUT & FOOTER */}
      {section === 'callout_footer' && (
        <div className="space-y-4 text-xs">
          <Card className="p-5 sm:p-6 space-y-3">
            <h3 className="text-sm font-bold text-slate-950 dark:text-white">Bottom Royal-Blue Callout Band</h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div className="md:col-span-2 space-y-1">
                <label className="font-semibold">Callout Headline</label>
                <Input
                  value={draft.calloutHeading}
                  onChange={(e) => setField('calloutHeading', e.target.value)}
                />
              </div>
              <div className="md:col-span-2 space-y-1">
                <label className="font-semibold">Callout Subtitle</label>
                <Textarea
                  rows={2}
                  value={draft.calloutBody}
                  onChange={(e) => setField('calloutBody', e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <label className="font-semibold">Register Button Label</label>
                <Input
                  value={draft.calloutRegisterButtonLabel}
                  onChange={(e) => setField('calloutRegisterButtonLabel', e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <label className="font-semibold">Log In Button Label</label>
                <Input
                  value={draft.calloutLoginButtonLabel}
                  onChange={(e) => setField('calloutLoginButtonLabel', e.target.value)}
                />
              </div>
            </div>
          </Card>

          <Card className="p-5 sm:p-6 space-y-3">
            <h3 className="text-sm font-bold text-slate-950 dark:text-white">Footer Bar</h3>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div className="space-y-1">
                <label className="font-semibold">Copyright Text (after © Year)</label>
                <Input
                  value={draft.footerCopyrightLabel}
                  onChange={(e) => setField('footerCopyrightLabel', e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <label className="font-semibold">Privacy Policy Link Label</label>
                <Input
                  value={draft.footerPrivacyLabel}
                  onChange={(e) => setField('footerPrivacyLabel', e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <label className="font-semibold">Owner Portal Link Label</label>
                <Input
                  value={draft.footerOwnerPortalLabel}
                  onChange={(e) => setField('footerOwnerPortalLabel', e.target.value)}
                />
              </div>
            </div>
          </Card>
        </div>
      )}

      {/* Bottom Save Bar */}
      <div className="flex justify-end">
        <Button
          disabled={saving}
          onClick={handleSave}
          className="bg-indigo-600 hover:bg-indigo-700 text-white"
        >
          <Save className="h-4 w-4" />
          {saving ? 'Publishing...' : 'Save Website Changes'}
        </Button>
      </div>
    </div>
  );
};
