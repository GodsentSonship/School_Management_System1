import React, { useEffect, useState } from 'react';
import type { User } from '@supabase/supabase-js';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  KeyRound,
  Lock,
  LogOut,
  Mail,
  ShieldCheck,
  UserPlus,
} from 'lucide-react';
import {
  buildApiUrl,
  getSupabaseConfigDiagnostics,
  isSupabaseConfigured,
  parseJsonResponse,
  supabase,
} from '../lib/supabase';
import {
  checkOwnerInitAllowed,
  SUPER_ADMIN_EMAIL,
  verifyPlatformOwnerSession,
} from '../services/edugapService';
import { Button, Card, Input } from './ui/Primitives';

interface OwnerLoginPageProps {
  user: User | null;
  onAuthenticated: () => Promise<void>;
  onExitHome: () => void;
  onSignOut: () => Promise<void>;
}

interface SupabaseStatusInfo {
  configured?: boolean;
  clientConfigured?: boolean;
  serverConfigured?: boolean;
  schemaReady?: boolean;
  ownerAccountExists?: boolean;
  ownerEmail?: string;
}

export const OwnerLoginPage: React.FC<OwnerLoginPageProps> = ({
  user,
  onAuthenticated,
  onExitHome,
  onSignOut,
}) => {
  const [statusInfo, setStatusInfo] = useState<SupabaseStatusInfo | null>(null);
  const expectedOwnerEmail = (statusInfo?.ownerEmail || SUPER_ADMIN_EMAIL).trim().toLowerCase();

  const [email, setEmail] = useState(SUPER_ADMIN_EMAIL);
  const [password, setPassword] = useState('');
  const [mode, setMode] = useState<'signin' | 'init_owner' | 'reset'>('signin');
  const [awaitingVerification, setAwaitingVerification] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const configDiagnostics = getSupabaseConfigDiagnostics();
  const [apiStatusError, setApiStatusError] = useState('');

  useEffect(() => {
    let active = true;
    setApiStatusError('');
    fetch(buildApiUrl('/api/supabase/status'))
      .then((r) => parseJsonResponse<SupabaseStatusInfo>(r, '/api/supabase/status'))
      .then((data) => {
        if (!active || !data) return;
        setStatusInfo(data);
        if (data.ownerEmail) {
          setEmail(data.ownerEmail);
        }
        if (data.ownerAccountExists === false) {
          setMode('init_owner');
        } else if (data.ownerAccountExists === true) {
          setMode((prev) => (prev === 'init_owner' ? 'signin' : prev));
        }
      })
      .catch((err) => {
        if (!active) return;
        setApiStatusError(
          err instanceof Error
            ? err.message
            : 'Unable to reach /api/supabase/status on this deployment.'
        );
      });
    return () => {
      active = false;
    };
  }, []);

  const verifyOrProceedAsOwner = async (signedInEmail: string) => {
    try {
      await verifyPlatformOwnerSession();
      await onAuthenticated();
    } catch (verifyErr) {
      const httpStatus = (verifyErr as { status?: number })?.status;
      if (httpStatus === 403 || signedInEmail.toLowerCase() !== expectedOwnerEmail) {
        await supabase.auth.signOut();
        throw verifyErr;
      }
      // Server env (412) or SQL tables (503) not ready yet, but Supabase Auth verified the owner email.
      await onAuthenticated();
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');

    if (!isSupabaseConfigured) {
      setError(
        configDiagnostics.message ||
          'Supabase environment variables (VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY) are not configured on this deployment yet.'
      );
      return;
    }

    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail) {
      setError('Please enter the Platform Owner email address.');
      return;
    }

    if (cleanEmail !== expectedOwnerEmail) {
      setError(`Only the designated Platform Owner email (${expectedOwnerEmail}) may sign into this portal.`);
      return;
    }

    setBusy(true);
    try {
      const ownerRedirectUrl =
        typeof window !== 'undefined' ? `${window.location.origin}/owner-login` : undefined;

      if (mode === 'reset') {
        const redirectTo =
          typeof window !== 'undefined'
            ? `${window.location.origin}/owner-login?auth_action=reset_password`
            : undefined;
        const { error: resetErr } = await supabase.auth.resetPasswordForEmail(cleanEmail, {
          redirectTo,
        });
        if (resetErr) throw resetErr;
        setNotice(
          `Password recovery link sent to ${cleanEmail} (if this account exists in Supabase Auth). Open your inbox to set a new password.`
        );
        return;
      }

      if (!password || password.length < 6) {
        setError('Please enter a password of at least 6 characters.');
        return;
      }

      if (mode === 'init_owner') {
        if (statusInfo?.ownerAccountExists === true) {
          setMode('signin');
          setError('An application owner already exists. Creating another owner account is permanently disabled.');
          return;
        }
        const gate = await checkOwnerInitAllowed(cleanEmail);
        if (!gate.allowed) {
          if (gate.ownerAccountExists) {
            setStatusInfo((prev) => ({ ...(prev || {}), ownerAccountExists: true }));
            setMode('signin');
          }
          setError(
            gate.error ||
              'An application owner already exists. Creating another owner account is permanently disabled.'
          );
          return;
        }
        const { data, error: signUpErr } = await supabase.auth.signUp({
          email: cleanEmail,
          password,
          options: {
            emailRedirectTo: ownerRedirectUrl,
            data: { displayName: 'Platform Owner' },
          },
        });
        if (signUpErr) throw signUpErr;

        if (data.session && data.user?.email_confirmed_at) {
          await verifyOrProceedAsOwner(data.user.email || cleanEmail);
          return;
        }
        setAwaitingVerification(true);
        setNotice(
          `Owner confirmation link sent to ${cleanEmail}. Open your inbox and click the link, then click "I Have Verified — Enter Console".`
        );
        return;
      }

      const { data, error: signInErr } = await supabase.auth.signInWithPassword({
        email: cleanEmail,
        password,
      });
      if (signInErr) {
        const lower = signInErr.message.toLowerCase();
        if (lower.includes('email not confirmed')) {
          await supabase.auth
            .resend({
              type: 'signup',
              email: cleanEmail,
              options: ownerRedirectUrl ? { emailRedirectTo: ownerRedirectUrl } : undefined,
            })
            .catch(() => {});
          setAwaitingVerification(true);
          setNotice(
            `Confirmation link re-sent to ${cleanEmail}. Click the email link (even if it redirects to localhost:3000), then click "I Have Verified — Enter Console".`
          );
          return;
        }
        if (lower.includes('invalid login credentials') && statusInfo?.ownerAccountExists === false) {
          throw new Error(
            `No Supabase Auth account exists yet for ${expectedOwnerEmail}. Click "Initialize Owner Account" above to create it now.`
          );
        }
        throw signInErr;
      }

      if (!data.user?.email_confirmed_at) {
        setAwaitingVerification(true);
        setNotice(`Please confirm ${cleanEmail} via the link in your inbox before entering.`);
        return;
      }

      await verifyOrProceedAsOwner(data.user.email || cleanEmail);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Platform Owner authentication failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleCheckVerifiedAndEnter = async () => {
    setError('');
    setNotice('');
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !password) {
      setError('Enter your password above, then click "I Have Verified — Enter Console".');
      return;
    }
    setBusy(true);
    try {
      const { data, error: signInErr } = await supabase.auth.signInWithPassword({
        email: cleanEmail,
        password,
      });
      if (signInErr) {
        if (signInErr.message.toLowerCase().includes('email not confirmed')) {
          setError(
            'Your email is not confirmed yet. Click the link in your inbox first (if it opens localhost:3000, your email IS confirmed — return here and click again).'
          );
          return;
        }
        throw signInErr;
      }
      if (!data.user?.email_confirmed_at) {
        setError('Your email is still pending confirmation.');
        return;
      }
      setAwaitingVerification(false);
      await verifyOrProceedAsOwner(data.user.email || cleanEmail);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to enter Owner Console.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100 flex flex-col justify-center px-4 py-10">
      <div className="mx-auto w-full max-w-md space-y-5">
        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={onExitHome}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-emerald-900 dark:text-slate-300 dark:hover:text-white cursor-pointer"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Back to EDUGAP
          </button>
          <span className="font-display text-sm font-extrabold text-emerald-900 dark:text-emerald-400">
            EDUGAP · Platform Governance
          </span>
        </div>

        <Card className="p-6 sm:p-7 space-y-5 border-emerald-200 dark:border-emerald-900">
          <div className="flex items-start gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-emerald-900 text-white">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <div>
              <h1 className="font-display text-xl font-bold text-slate-950 dark:text-white">
                Platform Owner Sign-In
              </h1>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Restricted control portal for school approvals, pricing, and tenant oversight. Public registration is disabled.
              </p>
            </div>
          </div>

          {!isSupabaseConfigured && (
            <div className="rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-950 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200 whitespace-pre-line">
              {configDiagnostics.message || (
                <>
                  Set <strong>VITE_SUPABASE_URL</strong>, <strong>VITE_SUPABASE_ANON_KEY</strong>,{' '}
                  <strong>SUPABASE_URL</strong>, and <strong>SUPABASE_SERVICE_ROLE_KEY</strong> in your environment to activate Supabase login.
                </>
              )}
            </div>
          )}

          {apiStatusError && (
            <div className="rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-950 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200 whitespace-pre-line">
              <strong>Backend API Check Failed:</strong> {apiStatusError}
            </div>
          )}

          {statusInfo && statusInfo.serverConfigured && statusInfo.schemaReady === false && (
            <div className="rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-950 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
              <strong>One-Time Database Setup Needed:</strong> Run{' '}
              <code className="font-mono">supabase/migrations/001_edugap_schema_and_rls.sql</code> in your Supabase SQL Editor so school &amp; user tables exist.
            </div>
          )}

          {user && user.email_confirmed_at && (user.email || '').toLowerCase() === expectedOwnerEmail && (
            <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 px-3.5 py-2.5 text-xs flex items-center justify-between gap-2 dark:border-emerald-900 dark:bg-emerald-950/30">
              <span className="truncate">
                Signed in as <strong className="font-mono">{user.email}</strong>
              </span>
              <div className="flex items-center gap-1.5 shrink-0">
                <Button
                  size="sm"
                  disabled={busy}
                  onClick={async () => {
                    setError('');
                    setBusy(true);
                    try {
                      await verifyOrProceedAsOwner(user.email || '');
                    } catch (err) {
                      setError(err instanceof Error ? err.message : 'Access denied.');
                    } finally {
                      setBusy(false);
                    }
                  }}
                >
                  Open Super Admin Console
                </Button>
                <Button size="sm" variant="ghost" onClick={onSignOut}>
                  <LogOut className="h-3.5 w-3.5" />
                </Button>
              </div>
            </div>
          )}

          {user && user.email_confirmed_at && (user.email || '').toLowerCase() !== expectedOwnerEmail && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs flex items-center justify-between gap-2 text-amber-950 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200">
              <span className="truncate">
                Signed in as <strong className="font-mono">{user.email}</strong> (not Platform Owner).
              </span>
              <Button size="sm" variant="outline" onClick={onSignOut}>
                <LogOut className="h-3.5 w-3.5" /> Sign Out
              </Button>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-4 border-b border-slate-200 pb-2 text-xs dark:border-slate-800">
            <button
              type="button"
              onClick={() => {
                setMode('signin');
                setAwaitingVerification(false);
                setError('');
                setNotice('');
              }}
              className={`font-semibold cursor-pointer ${
                mode === 'signin'
                  ? 'text-emerald-800 dark:text-emerald-400 underline underline-offset-4'
                  : 'text-slate-500 hover:text-slate-800 dark:text-slate-400'
              }`}
            >
              Owner Sign In
            </button>
            {statusInfo?.ownerAccountExists === false && (
              <button
                type="button"
                onClick={() => {
                  setMode('init_owner');
                  setAwaitingVerification(false);
                  setError('');
                  setNotice('');
                }}
                className={`font-semibold cursor-pointer ${
                  mode === 'init_owner'
                    ? 'text-emerald-800 dark:text-emerald-400 underline underline-offset-4'
                    : 'text-slate-500 hover:text-slate-800 dark:text-slate-400'
                }`}
              >
                Initialize Owner Account
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setMode('reset');
                setAwaitingVerification(false);
                setError('');
                setNotice('');
              }}
              className={`font-semibold cursor-pointer ${
                mode === 'reset'
                  ? 'text-emerald-800 dark:text-emerald-400 underline underline-offset-4'
                  : 'text-slate-500 hover:text-slate-800 dark:text-slate-400'
              }`}
            >
              Reset / Set Owner Password
            </button>
          </div>

          <form onSubmit={handleSubmit} className="space-y-3.5 text-xs">
            <div>
              <label className="block font-medium mb-1">Owner Email Address</label>
              <Input
                type="email"
                required
                placeholder={expectedOwnerEmail}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>

            {mode !== 'reset' && (
              <div>
                <label className="block font-medium mb-1">
                  {mode === 'init_owner' ? 'Choose Owner Password (min 6 chars)' : 'Password'}
                </label>
                <Input
                  type="password"
                  required
                  minLength={6}
                  placeholder="Enter your Supabase Auth password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
              </div>
            )}

            {awaitingVerification && (
              <div className="rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-amber-950 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200 space-y-2">
                <div className="flex items-start gap-2">
                  <Mail className="h-4 w-4 shrink-0 mt-0.5 text-amber-700" />
                  <div className="space-y-1">
                    <div className="font-semibold">Confirm Your Owner Email</div>
                    <p className="text-[11px] leading-snug">
                      If clicking the inbox link opens <code className="font-mono">localhost:3000</code>, Supabase has already confirmed your email — return here and click the button below.
                    </p>
                  </div>
                </div>
                <Button type="button" size="sm" disabled={busy} onClick={handleCheckVerifiedAndEnter}>
                  {busy ? 'Signing In...' : 'I Have Verified — Enter Console'}
                </Button>
              </div>
            )}

            {notice && (
              <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200 flex items-start gap-2">
                <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5 text-emerald-600" />
                <span>{notice}</span>
              </div>
            )}

            {error && (
              <div className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2 text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300 flex items-start gap-2">
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-red-600" />
                <span>{error}</span>
              </div>
            )}

            <Button type="submit" className="w-full" disabled={busy}>
              {mode === 'reset' ? (
                <>
                  <KeyRound className="h-4 w-4" />
                  {busy ? 'Sending Recovery Link...' : 'Send Owner Password Setup / Reset Link'}
                </>
              ) : mode === 'init_owner' ? (
                <>
                  <UserPlus className="h-4 w-4" />
                  {busy ? 'Creating Owner Account...' : 'Create Platform Owner Account'}
                </>
              ) : (
                <>
                  <Lock className="h-4 w-4" />
                  {busy ? 'Verifying Owner Credentials...' : 'Sign In to Owner Portal'}
                </>
              )}
            </Button>
          </form>

          <p className="text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
            Reserved strictly for <strong>{expectedOwnerEmail}</strong>. You can also sign in directly from the home page <strong>School Login</strong> modal using your verified owner email.
          </p>
        </Card>
      </div>
    </div>
  );
};
