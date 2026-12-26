import React, { useEffect, useState } from 'react';
import type { User } from '@supabase/supabase-js';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  Building2,
  CheckCircle2,
  GraduationCap,
  KeyRound,
  Loader2,
  Lock,
  LogOut,
  Mail,
  RefreshCw,
} from 'lucide-react';
import { isSupabaseConfigured, supabase } from '../lib/supabase';
import { PasswordResetPanel } from './auth/PasswordResetPanel';
import {
  getPublicSchoolPortalMeta,
  type PublicSchoolPortalMeta,
} from '../services/edugapService';
import {
  saveInstalledSchoolSlug,
  setActiveSchoolManifest,
  usePWAInstall,
} from '../hooks/usePWAInstall';
import { SchoolInstallGate } from './pwa/SchoolInstallGate';
import { Button, Card, Input } from './ui/Primitives';
import {
  ReactivateSubscriptionModal,
  type ExpiredSchoolInfo,
} from './modals/ReactivateSubscriptionModal';

interface SchoolPortalLoginPageProps {
  schoolSlug: string;
  user: User | null;
  inviteCode?: string;
  onAuthenticated: (sbUser: User, schoolMeta: PublicSchoolPortalMeta, inviteCode?: string) => Promise<void>;
  onOpenInviteAuth?: (inviteCode: string) => void;
  onExitHome: () => void;
  onSignOut: () => Promise<void>;
}

export const SchoolPortalLoginPage: React.FC<SchoolPortalLoginPageProps> = ({
  schoolSlug,
  user,
  inviteCode = '',
  onAuthenticated,
  onOpenInviteAuth,
  onExitHome,
  onSignOut,
}) => {
  const [meta, setMeta] = useState<PublicSchoolPortalMeta | null>(null);
  const [loadingMeta, setLoadingMeta] = useState(true);
  const [metaError, setMetaError] = useState('');

  const [mode, setMode] = useState<'signin' | 'reset'>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [reactivateInfo, setReactivateInfo] = useState<ExpiredSchoolInfo | null>(null);
  const { isStandalone } = usePWAInstall();
  const [installCompletedInTab, setInstallCompletedInTab] = useState(false);

  // Dynamically attach per-school Web App Manifest ONLY on approved school portal links.
  // Leaving this page cleans up the manifest link so the main public site stays non-installable.
  useEffect(() => {
    if (!meta || !meta.approved) return;
    if (isStandalone) {
      saveInstalledSchoolSlug(meta.portalSlug);
    }
    return setActiveSchoolManifest({
      slug: meta.portalSlug,
      schoolName: meta.name,
      primaryColor: meta.primaryColor,
      inviteCode: inviteCode || undefined,
      logoUrl: meta.logoUrl,
      logoVersion: meta.logoVersion,
      hasCustomPwaIcons: meta.hasCustomPwaIcons,
    });
  }, [meta, inviteCode, isStandalone]);

  useEffect(() => {
    let active = true;
    setLoadingMeta(true);
    setMetaError('');
    getPublicSchoolPortalMeta(schoolSlug)
      .then((res) => {
        if (!active) return;
        if (!res) {
          setMeta(null);
          setMetaError('This school portal link was not found. Double-check the URL from your SMS.');
          return;
        }
        setMeta(res);
      })
      .catch((err) => {
        if (!active) return;
        setMetaError(err instanceof Error ? err.message : 'Unable to load school portal.');
      })
      .finally(() => {
        if (active) setLoadingMeta(false);
      });
    return () => {
      active = false;
    };
  }, [schoolSlug]);

  const handleEnterWithCurrentSession = async () => {
    if (!user || !meta) return;
    setError('');
    setNotice('');
    setBusy(true);
    try {
      await onAuthenticated(user, meta, inviteCode || undefined);
    } catch (err) {
      const errObj = err as {
        code?: string;
        schoolId?: string;
        schoolName?: string;
        schoolCode?: string;
        expiredAt?: string;
      };
      if (errObj?.code === 'SUBSCRIPTION_EXPIRED' && meta) {
        setError('Your subscription is expired. Reactivate your plan to log in again.');
        return;
      }
      setError(err instanceof Error ? err.message : 'Unable to open this school portal.');
    } finally {
      setBusy(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');

    if (!meta) return;
    if (!isSupabaseConfigured) {
      setError('Authentication is not configured on this deployment yet.');
      return;
    }

    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      setError('Please enter the email address you signed up with.');
      return;
    }

    if (mode === 'reset') {
      setBusy(true);
      try {
        const redirectTo =
          typeof window !== 'undefined'
            ? `${window.location.origin}/school/${encodeURIComponent(meta.portalSlug)}?auth_action=reset_password`
            : undefined;
        const { error: resetErr } = await supabase.auth.resetPasswordForEmail(cleanEmail, { redirectTo });
        if (resetErr) throw resetErr;
        setNotice(`Password reset link sent to ${cleanEmail}. Open your inbox to reset your password.`);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to send reset email.');
      } finally {
        setBusy(false);
      }
      return;
    }

    if (!password || password.length < 6) {
      setError('Please enter your password (at least 6 characters).');
      return;
    }

    setBusy(true);
    try {
      const { data, error: signErr } = await supabase.auth.signInWithPassword({
        email: cleanEmail,
        password,
      });
      if (signErr) {
        const lower = signErr.message.toLowerCase();
        if (lower.includes('invalid login credentials')) {
          setError('Incorrect email or password. Use the exact email and password you signed up with, or click "Forgot Password".');
        } else if (lower.includes('email not confirmed')) {
          setError('Your email address has not been confirmed yet. Open the verification link in your inbox first.');
        } else {
          setError(signErr.message);
        }
        return;
      }
      if (!data.user) {
        throw new Error('Could not establish a sign-in session.');
      }
      await onAuthenticated(data.user, meta, inviteCode || undefined);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sign in to this school portal.');
    } finally {
      setBusy(false);
    }
  };

  const formattedExpiry = (() => {
    if (!meta?.expiredAt) return '';
    const d = new Date(meta.expiredAt);
    return Number.isNaN(d.getTime())
      ? meta.expiredAt
      : d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
  })();

  const isExpired = Boolean(meta?.subscriptionExpired);
  const isSuspended = Boolean(meta && (!meta.approved || meta.subscriptionStatus === 'suspended'));
  const hasVerifiedSession = Boolean(user && user.email_confirmed_at);

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100 flex flex-col">
      <header className="border-b border-slate-200/80 bg-white/95 backdrop-blur px-4 sm:px-6 py-3.5 dark:border-slate-800 dark:bg-slate-950/95">
        <div className="mx-auto flex max-w-4xl items-center justify-between gap-4">
          <button
            type="button"
            onClick={onExitHome}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-800 hover:text-emerald-950 dark:text-emerald-400 dark:hover:text-emerald-300 cursor-pointer"
          >
            <ArrowLeft className="h-4 w-4" /> Back to EDUGAP
          </button>
          <span className="font-display text-sm font-extrabold tracking-tight text-slate-900 dark:text-white">
            EDUGAP School Portal
          </span>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center p-4 sm:p-6">
        {loadingMeta ? (
          <Card className="w-full max-w-md p-8 text-center space-y-3">
            <Loader2 className="h-8 w-8 animate-spin text-emerald-700 mx-auto" />
            <p className="text-xs text-slate-500">Loading school portal...</p>
          </Card>
        ) : metaError || !meta ? (
          <Card className="w-full max-w-md p-8 text-center space-y-4">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
              <Building2 className="h-6 w-6" />
            </div>
            <h1 className="font-display text-xl font-bold">School Portal Not Found</h1>
            <p className="text-xs text-slate-500 leading-relaxed">
              {metaError || 'Check the school portal link sent to your SMS and try again.'}
            </p>
            <Button size="sm" onClick={onExitHome}>
              Return to Home
            </Button>
          </Card>
        ) : meta.approved &&
          !meta.subscriptionExpired &&
          meta.subscriptionStatus !== 'suspended' &&
          !isStandalone &&
          !installCompletedInTab ? (
          <SchoolInstallGate
            meta={meta}
            portalUrl={
              typeof window !== 'undefined'
                ? window.location.href
                : `https://schoolmgnsyt.edugap.uk/school/${encodeURIComponent(meta.portalSlug)}`
            }
            onProceedAfterInstall={() => setInstallCompletedInTab(true)}
          />
        ) : (
          <Card className="w-full max-w-md overflow-hidden shadow-lg">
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
              {isExpired && (
                <div className="rounded-xl border border-red-300 bg-red-50 p-3.5 text-xs text-red-950 dark:border-red-800 dark:bg-red-950/40 dark:text-red-100 space-y-2.5">
                  <div className="flex items-start gap-2">
                    <AlertTriangle className="h-4 w-4 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
                    <div>
                      <div className="font-bold">Your subscription is expired</div>
                      <p className="text-[11px] leading-snug mt-0.5">
                        Access to <strong>{meta.name}</strong> is locked
                        {formattedExpiry ? ` (expired ${formattedExpiry})` : ''}. Reactivate your plan to sign in again.
                      </p>
                    </div>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    className="w-full bg-red-600 text-white hover:bg-red-700"
                    onClick={() =>
                      setReactivateInfo({
                        schoolId: meta.id,
                        schoolName: meta.name,
                        schoolCode: meta.schoolCode,
                        expiredAt: meta.expiredAt,
                        inviteCode: inviteCode || undefined,
                      })
                    }
                  >
                    <RefreshCw className="h-3.5 w-3.5" /> Reactivate Subscription
                  </Button>
                </div>
              )}

              {!isExpired && isSuspended && (
                <div className="rounded-xl border border-amber-300 bg-amber-50 p-3.5 text-xs text-amber-950 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200 flex items-start gap-2">
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-amber-700" />
                  <span>
                    This school portal is currently pending approval or temporarily suspended. Contact the Platform Owner for assistance.
                  </span>
                </div>
              )}

              {hasVerifiedSession ? (
                <div className="space-y-3">
                  <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3.5 text-xs dark:border-emerald-900 dark:bg-emerald-950/30">
                    <p className="text-slate-600 dark:text-slate-300">Signed in as</p>
                    <p className="font-semibold text-slate-950 dark:text-white mt-0.5">{user?.email}</p>
                  </div>
                  <Button
                    type="button"
                    className="w-full"
                    disabled={busy || isExpired}
                    onClick={handleEnterWithCurrentSession}
                  >
                    {busy ? 'Opening Portal...' : `Open ${meta.name} Portal`}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="w-full"
                    disabled={busy}
                    onClick={async () => {
                      setError('');
                      await onSignOut();
                    }}
                  >
                    <LogOut className="h-3.5 w-3.5" /> Switch Account
                  </Button>
                </div>
              ) : mode === 'reset' ? (
                <div className="space-y-3 text-xs">
                  <div className="text-center space-y-1">
                    <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                      Reset Your Password
                    </h2>
                  </div>
                  <PasswordResetPanel
                    accent="emerald"
                    email={email}
                    onEmailChange={setEmail}
                    onSendEmailReset={async (cleanEmail) => {
                      if (!isSupabaseConfigured) {
                        throw new Error('Authentication is not configured on this deployment yet.');
                      }
                      const redirectTo =
                        typeof window !== 'undefined' && meta
                          ? `${window.location.origin}/school/${encodeURIComponent(meta.portalSlug)}?auth_action=reset_password`
                          : undefined;
                      const { error: resetErr } = await supabase.auth.resetPasswordForEmail(cleanEmail, { redirectTo });
                      if (resetErr) throw resetErr;
                    }}
                    onResetSuccess={(msg) => {
                      setNotice(msg);
                    }}
                    onBackToSignIn={() => {
                      setError('');
                      setNotice('');
                      setMode('signin');
                    }}
                  />
                </div>
              ) : (
                <form onSubmit={handleSubmit} className="space-y-3.5 text-xs">
                  <div className="text-center space-y-1">
                    <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                      Sign In to Your School Portal
                    </h2>
                    <p className="text-[11px] text-slate-500">
                      Use the email and password you used when signing up for your account.
                    </p>
                  </div>

                  <div>
                    <label className="block font-medium mb-1">Email Address</label>
                    <div className="relative">
                      <Mail className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
                      <Input
                        type="email"
                        required
                        className="pl-8"
                        placeholder="you@school.edu.gh"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block font-medium mb-1">Password</label>
                    <div className="relative">
                      <Lock className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
                      <Input
                        type="password"
                        required
                        className="pl-8"
                        placeholder="Your signup password"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                      />
                    </div>
                  </div>

                  <Button
                    type="submit"
                    className="w-full"
                    disabled={busy || isExpired}
                  >
                    <KeyRound className="h-3.5 w-3.5" />
                    {busy ? 'Signing In...' : 'Sign In to Portal'}
                  </Button>

                  <div className="text-center space-y-2">
                    <button
                      type="button"
                      onClick={() => {
                        setError('');
                        setNotice('');
                        setMode('reset');
                      }}
                      className="text-[11px] font-semibold text-emerald-800 hover:underline dark:text-emerald-400 cursor-pointer"
                    >
                      Forgot Password?
                    </button>

                    {inviteCode && onOpenInviteAuth && !isExpired && (
                      <div className="border-t border-slate-200 dark:border-slate-800 pt-3">
                        <p className="text-[11px] text-slate-500 mb-2">
                          First time receiving an invite as a Teacher, Parent, or Student?
                        </p>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="w-full"
                          onClick={() => onOpenInviteAuth(inviteCode)}
                        >
                          Activate Invite / Create Account
                        </Button>
                      </div>
                    )}
                  </div>
                </form>
              )}

              {notice && (
                <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200 flex items-start gap-2">
                  <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5 text-emerald-600" />
                  <span>{notice}</span>
                </div>
              )}

              {error && (
                <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300 flex items-start gap-2">
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-red-600" />
                  <span>{error}</span>
                </div>
              )}
            </div>
          </Card>
        )}
      </main>

      <ReactivateSubscriptionModal
        open={Boolean(reactivateInfo)}
        info={reactivateInfo}
        defaultEmail={user?.email || email}
        onClose={() => setReactivateInfo(null)}
      />
    </div>
  );
};
