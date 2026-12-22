import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  GraduationCap,
  Loader2,
  MoreVertical,
  PlusSquare,
  Share,
  ShieldCheck,
  Smartphone,
} from 'lucide-react';
import type { PublicSchoolPortalMeta } from '../../services/edugapService';
import { saveInstalledSchoolSlug, usePWAInstall } from '../../hooks/usePWAInstall';
import { Button, Card } from '../ui/Primitives';

interface SchoolInstallGateProps {
  meta: PublicSchoolPortalMeta;
  portalUrl: string;
  onProceedAfterInstall: () => void;
}

export const SchoolInstallGate: React.FC<SchoolInstallGateProps> = ({
  meta,
  portalUrl,
  onProceedAfterInstall,
}) => {
  const {
    isInstallable,
    justInstalledInBrowser,
    isIOS,
    isInAppBrowser,
    isChromiumLike,
    install,
  } = usePWAInstall();

  const [prompting, setPrompting] = useState(false);
  const [dismissedMsg, setDismissedMsg] = useState('');
  const [copied, setCopied] = useState(false);
  const [waitingForPrompt, setWaitingForPrompt] = useState(true);

  useEffect(() => {
    if (isInstallable || isIOS || isInAppBrowser || justInstalledInBrowser) {
      setWaitingForPrompt(false);
      return;
    }
    const timer = window.setTimeout(() => setWaitingForPrompt(false), 3500);
    return () => window.clearTimeout(timer);
  }, [isInstallable, isIOS, isInAppBrowser, justInstalledInBrowser]);

  useEffect(() => {
    if (justInstalledInBrowser) {
      saveInstalledSchoolSlug(meta.portalSlug);
    }
  }, [justInstalledInBrowser, meta.portalSlug]);

  const handleInstallClick = async () => {
    setDismissedMsg('');
    setPrompting(true);
    try {
      const outcome = await install();
      if (outcome === 'accepted') {
        saveInstalledSchoolSlug(meta.portalSlug);
      } else if (outcome === 'dismissed') {
        setDismissedMsg('App installation is required before you can sign in. Tap the button above to install.');
      } else {
        setDismissedMsg('Your browser did not open the installer. Follow the manual install step below or open this link in Google Chrome or Microsoft Edge.');
      }
    } finally {
      setPrompting(false);
    }
  };

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard?.writeText(portalUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      setCopied(false);
    }
  };

  return (
    <Card className="w-full max-w-md overflow-hidden shadow-xl border-slate-200 dark:border-slate-800">
      {/* Branded school header */}
      <div
        className="p-6 text-white text-center space-y-2.5"
        style={{
          background: `linear-gradient(135deg, ${meta.primaryColor || '#064e3b'} 0%, #0f172a 100%)`,
        }}
      >
        {meta.logoUrl ? (
          <img
            src={meta.logoUrl}
            alt={meta.name}
            className="mx-auto h-16 w-16 rounded-2xl bg-white p-1.5 object-contain shadow-md"
          />
        ) : (
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-white/15 backdrop-blur">
            <GraduationCap className="h-8 w-8 text-white" />
          </div>
        )}
        <div>
          <h1 className="font-display text-xl font-bold leading-tight">{meta.name}</h1>
          <p className="text-[11px] text-white/80 mt-0.5">
            {[meta.town, meta.region, meta.country].filter(Boolean).join(', ')} · Code:{' '}
            <span className="font-mono font-semibold">{meta.schoolCode}</span>
          </p>
        </div>
      </div>

      <div className="p-6 space-y-4">
        {justInstalledInBrowser ? (
          <div className="space-y-4 text-center">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
              <CheckCircle2 className="h-6 w-6" />
            </div>
            <div className="space-y-1">
              <h2 className="font-display text-lg font-bold text-slate-950 dark:text-white">
                App Installed Successfully
              </h2>
              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                <strong>{meta.name}</strong> has been added to your device. Open the app icon from your Home Screen or Desktop to sign in anytime—or continue below to complete your first sign-in.
              </p>
            </div>
            <Button type="button" className="w-full" onClick={onProceedAfterInstall}>
              <ShieldCheck className="h-4 w-4" /> Continue to Sign In
            </Button>
          </div>
        ) : (
          <>
            <div className="flex items-start gap-3 rounded-xl border border-emerald-200 bg-emerald-50/70 p-3.5 text-xs text-emerald-950 dark:border-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-100">
              <Smartphone className="h-5 w-5 shrink-0 mt-0.5 text-emerald-700 dark:text-emerald-400" />
              <div className="space-y-1">
                <p className="font-bold text-sm leading-snug">Install App Required to Sign In</p>
                <p className="leading-relaxed text-emerald-900/90 dark:text-emerald-200/90">
                  To protect school records and keep your portal fast and available offline, please install <strong>{meta.name}</strong> on this device before signing in. You only need to do this once.
                </p>
              </div>
            </div>

            {isInAppBrowser ? (
              <div className="space-y-3 rounded-xl border border-amber-300 bg-amber-50 p-4 text-xs text-amber-950 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100">
                <div className="flex items-start gap-2">
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-amber-700 dark:text-amber-400" />
                  <p className="font-semibold">Open in your main browser to install</p>
                </div>
                <ol className="list-decimal pl-5 space-y-1.5 leading-relaxed">
                  <li>
                    Tap the menu button (<strong>⋮</strong> or <strong>Share</strong>) in the corner of this screen.
                  </li>
                  <li>
                    Choose <strong>{isIOS ? 'Open in Safari' : 'Open in Chrome / Browser'}</strong>.
                  </li>
                  <li>Install the app from there, then sign in with your account credentials.</li>
                </ol>
                <Button type="button" size="sm" variant="outline" className="w-full bg-white dark:bg-slate-900" onClick={handleCopyLink}>
                  {copied ? <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                  {copied ? 'School Link Copied' : 'Copy School Link'}
                </Button>
              </div>
            ) : isInstallable ? (
              <div className="space-y-3">
                <Button
                  type="button"
                  size="lg"
                  className="w-full py-3 text-sm font-semibold shadow-sm"
                  disabled={prompting}
                  onClick={handleInstallClick}
                >
                  {prompting ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" /> Opening Installer...
                    </>
                  ) : (
                    <>
                      <Download className="h-4 w-4" /> Install {meta.name} App
                    </>
                  )}
                </Button>
                <p className="text-[11px] text-center text-slate-500 dark:text-slate-400">
                  Works on Android phones, Windows, macOS, and Chromebooks. Takes just a few seconds.
                </p>
              </div>
            ) : isIOS ? (
              <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200">
                <p className="font-bold text-slate-950 dark:text-white">
                  Install on iPhone / iPad (3 quick steps):
                </p>
                <ol className="space-y-2.5">
                  <li className="flex items-start gap-2.5">
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
                      <Share className="h-3.5 w-3.5" />
                    </span>
                    <span className="pt-0.5 leading-snug">
                      Tap the <strong>Share</strong> button in Safari&apos;s bottom toolbar.
                    </span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
                      <PlusSquare className="h-3.5 w-3.5" />
                    </span>
                    <span className="pt-0.5 leading-snug">
                      Scroll down and tap <strong>Add to Home Screen</strong>.
                    </span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
                      <Smartphone className="h-3.5 w-3.5" />
                    </span>
                    <span className="pt-0.5 leading-snug">
                      Tap <strong>Add</strong>, then open <strong>{meta.name}</strong> from your Home Screen to sign in.
                    </span>
                  </li>
                </ol>
                <Button type="button" size="sm" variant="outline" className="w-full" onClick={handleCopyLink}>
                  {copied ? <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                  {copied ? 'School Link Copied' : 'Copy School Link'}
                </Button>
              </div>
            ) : waitingForPrompt ? (
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-5 text-center space-y-2 dark:border-slate-800 dark:bg-slate-900">
                <Loader2 className="h-6 w-6 animate-spin text-emerald-700 mx-auto" />
                <p className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  Preparing the {meta.name} app installer...
                </p>
              </div>
            ) : (
              <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200">
                <div className="flex items-start gap-2">
                  {isChromiumLike ? (
                    <MoreVertical className="h-4 w-4 shrink-0 mt-0.5 text-emerald-700 dark:text-emerald-400" />
                  ) : (
                    <ExternalLink className="h-4 w-4 shrink-0 mt-0.5 text-emerald-700 dark:text-emerald-400" />
                  )}
                  <p className="font-bold text-slate-950 dark:text-white">
                    {isChromiumLike
                      ? 'Install from your browser menu'
                      : 'Open in Chrome, Edge, or Safari to install'}
                  </p>
                </div>
                {isChromiumLike ? (
                  <ol className="list-decimal pl-5 space-y-1.5 leading-relaxed">
                    <li>
                      Open your browser menu (<strong>⋮</strong>) or click the <strong>Install</strong> icon inside the address bar.
                    </li>
                    <li>
                      Select <strong>Install {meta.name}</strong> or <strong>Add to Home screen</strong>.
                    </li>
                    <li>Once installed, launch the app from your Home Screen or Desktop to sign in.</li>
                  </ol>
                ) : (
                  <p className="leading-relaxed">
                    This browser does not support installing web apps directly. Copy the link below and open it in <strong>Google Chrome</strong>, <strong>Microsoft Edge</strong>, or <strong>Safari</strong> on iPhone/iPad to install and sign in.
                  </p>
                )}
                <Button type="button" size="sm" variant="outline" className="w-full" onClick={handleCopyLink}>
                  {copied ? <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                  {copied ? 'School Link Copied' : 'Copy School Link'}
                </Button>
              </div>
            )}

            {dismissedMsg && (
              <div className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-950 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200 flex items-start gap-2">
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-amber-700" />
                <span>{dismissedMsg}</span>
              </div>
            )}

            <div className="border-t border-slate-200 dark:border-slate-800 pt-3 text-center text-[11px] text-slate-500 dark:text-slate-400">
              Already installed? Close this browser tab and open <strong>{meta.name}</strong> from your Home Screen or Desktop.
            </div>
          </>
        )}
      </div>
    </Card>
  );
};
