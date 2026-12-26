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
  Smartphone,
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
  verifyPlatformOwnerSession,
} from '../services/edugapService';
import { PasswordResetPanel } from './auth/PasswordResetPanel';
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
  ownerAccessCodeRequired?: boolean;
}

const LOCKOUT_STORAGE_KEY = 'edugap_owner_login_lockout_v1';
const MAX_CLIENT_FAILURES = 5;
const LOCKOUT_MS = 60 * 1000;
const RESET_COOLDOWN_MS = 60 * 1000;

function readStoredLockout(): { fails: number; until: number } {
  if (typeof window === 'undefined') return { fails: 0, until: 0 };
  try {
    const raw = window.sessionStorage.getItem(LOCKOUT_STORAGE_KEY);
    if (!raw) return { fails: 0, until: 0 };
    const parsed = JSON.parse(raw) as { fails?: number; until?: number };
    return {
      fails: typeof parsed.fails === 'number' ? parsed.fails : 0,
      until: typeof parsed.until === 'number' ? parsed.until : 0,
    };
  } catch {
    return { fails: 0, until: 0 };
  }
}

function writeStoredLockout(state: { fails: number; until: number }) {
  if (typeof window === 'undefined') return;
  try {
    if (state.fails <= 0 && state.until <= 0) {
      window.sessionStorage.removeItem(LOCKOUT_STORAGE_KEY);
    } else {
      window.sessionStorage.setItem(LOCKOUT_STORAGE_KEY, JSON.stringify(state));
    }
  } catch {
    // ignore storage errors
  }
}

export const OwnerLoginPage: React.FC<OwnerLoginPageProps> = ({
  user,
  onAuthenticated,
  onExitHome,
  onSignOut,
}) => {
  const [statusInfo, setStatusInfo] = useState<SupabaseStatusInfo | null>(null);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [accessCode, setAccessCode] = useState('');
  const [mode, setMode] = useState<'signin' | 'init_owner' | 'reset'>('signin');
  const [awaitingVerification, setAwaitingVerification] = useState(false);

  // Two-factor Authenticator App (TOTP) challenge state
  const [mfaChallengeFactorId, setMfaChallengeFactorId] = useState<string | null>(null);
  const [mfaCode, setMfaCode] = useState('');

  // Brute-force lockout & reset cooldown
  const [failedCount, setFailedCount] = useState<number>(() => readStoredLockout().fails);
  const [lockoutUntil, setLockoutUntil] = useState<number>(() => readStoredLockout().until);
  const [resetCooldownUntil, setResetCooldownUntil] = useState<number>(0);
  const [nowTick, setNowTick] = useState<number>(() => Date.now());

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const configDiagnostics = getSupabaseConfigDiagnostics();
  const [apiStatusError, setApiStatusError] = useState('');

  useEffect(() => {
    if (lockoutUntil <= Date.now() && resetCooldownUntil <= Date.now()) return;
    const id = window.setInterval(() => setNowTick(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [lockoutUntil, resetCooldownUntil]);

  useEffect(() => {
    let active = true;
    setApiStatusError('');
    fetch(buildApiUrl('/api/supabase/status'))
      .then((r) => parseJsonResponse<SupabaseStatusInfo>(r, '/api/supabase/status'))
      .then((data) => {
        if (!active || !data) return;
        setStatusInfo(data);
        if (data.ownerAccountExists === false) {
          setMode('init_owner');
        } else {
          setMode((prev) => (prev === 'init_owner' ? 'signin' : prev));
        }
      })
      .catch((err) => {
        if (!active) return;
        // Fail closed: keep mode as 'signin' when status check cannot be reached
        setMode('signin');
        setApiStatusError(
          err instanceof Error
            ? err.message
            : 'Unable to verify server security status right now.'
        );
      });
    return () => {
      active = false;
    };
  }, []);

  const recordFailedAttempt = () => {
    const nextFails = failedCount + 1;
    const nextUntil = nextFails >= MAX_CLIENT_FAILURES ? Date.now() + LOCKOUT_MS : 0;
    setFailedCount(nextFails);
    setLockoutUntil(nextUntil);
    setNowTick(Date.now());
    writeStoredLockout({ fails: nextFails, until: nextUntil });
  };

  const clearFailedAttempts = () => {
    setFailedCount(0);
    setLockoutUntil(0);
    writeStoredLockout({ fails: 0, until: 0 });
  };

  const verifyOrProceedAsOwner = async (codeOverride?: string) => {
    // Require Authenticator App 2FA (aal2) before owner verification if enrolled
    const { data: aalData } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
    if (aalData?.nextLevel === 'aal2' && aalData.currentLevel !== 'aal2') {
      const { data: factorList } = await supabase.auth.mfa.listFactors();
      const verifiedTotp = (factorList?.totp || []).find((f) => String(f.status || '') === 'verified');
      if (verifiedTotp) {
        setMfaChallengeFactorId(verifiedTotp.id);
        setMfaCode('');
        setNotice('Enter the 6-digit code from your Authenticator App to finish signing in.');
        return false;
      }
    }

    try {
      await verifyPlatformOwnerSession((codeOverride ?? accessCode).trim());
      clearFailedAttempts();
      setMfaChallengeFactorId(null);
      setMfaCode('');
      await onAuthenticated();
      return true;
    } catch (verifyErr) {
      const errObj = verifyErr as { status?: number; code?: string };
      if (errObj?.code === 'MFA_REQUIRED') {
        const { data: factorList } = await supabase.auth.mfa.listFactors();
        const verifiedTotp = (factorList?.totp || []).find((f) => String(f.status || '') === 'verified');
        if (verifiedTotp) {
          setMfaChallengeFactorId(verifiedTotp.id);
          setMfaCode('');
          setNotice('Enter the 6-digit code from your Authenticator App to finish signing in.');
          return false;
        }
      }
      // Fail closed: always clear the browser session if server owner verification does not succeed
      await supabase.auth.signOut().catch(() => {});
      if (errObj?.status === 403 || errObj?.status === 401) {
        recordFailedAttempt();
        throw new Error('Access denied. Please verify your owner credentials and try again.');
      }
      throw verifyErr;
    }
  };

  const handleMfaSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!mfaChallengeFactorId || !/^\d{6}$/.test(mfaCode.trim())) {
      setError('Enter the 6-digit code from your Authenticator App.');
      return;
    }
    if (lockoutUntil > Date.now()) {
      const waitSecs = Math.max(1, Math.ceil((lockoutUntil - Date.now()) / 1000));
      setError(`Too many failed attempts. Wait ${waitSecs}s before trying again.`);
      return;
    }
    setBusy(true);
    try {
      const { error: verifyErr } = await supabase.auth.mfa.challengeAndVerify({
        factorId: mfaChallengeFactorId,
        code: mfaCode.trim(),
      });
      if (verifyErr) {
        recordFailedAttempt();
        setError('Invalid or expired 6-digit verification code. Try again.');
        return;
      }
      await verifyOrProceedAsOwner();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Two-factor verification failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');

    if (!isSupabaseConfigured) {
      setError(
        configDiagnostics.message ||
          'Authentication environment variables are not configured on this deployment yet.'
      );
      return;
    }

    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail) {
      setError('Please enter your owner email address.');
      return;
    }

    if (mode !== 'reset' && lockoutUntil > Date.now()) {
      const waitSecs = Math.max(1, Math.ceil((lockoutUntil - Date.now()) / 1000));
      setError(`Too many failed attempts. Wait ${waitSecs} seconds before trying again.`);
      return;
    }

    if (mode === 'reset' && resetCooldownUntil > Date.now()) {
      const waitSecs = Math.max(1, Math.ceil((resetCooldownUntil - Date.now()) / 1000));
      setError(`Please wait ${waitSecs} seconds before requesting another recovery link.`);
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
        await supabase.auth.resetPasswordForEmail(cleanEmail, { redirectTo });
        setResetCooldownUntil(Date.now() + RESET_COOLDOWN_MS);
        setNowTick(Date.now());
        // Always show generic response to prevent email enumeration
        setNotice(
          'If this address is authorized, a password recovery link has been sent to its inbox.'
        );
        return;
      }

      if (!password || password.length < 6) {
        setError('Please enter a password of at least 6 characters.');
        return;
      }

      if (statusInfo?.ownerAccessCodeRequired && !accessCode.trim()) {
        setError('Enter the Owner Access Passcode to continue.');
        return;
      }

      if (mode === 'init_owner') {
        if (statusInfo?.ownerAccountExists !== false) {
          setMode('signin');
          setError('Owner initialization is disabled.');
          return;
        }
        const gate = await checkOwnerInitAllowed(cleanEmail, accessCode.trim());
        if (!gate.allowed) {
          if (gate.ownerAccountExists) {
            setStatusInfo((prev) => ({ ...(prev || {}), ownerAccountExists: true }));
            setMode('signin');
          }
          setError(gate.error || 'Owner initialization is disabled.');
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

        if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
          setError(`An account with ${cleanEmail} already exists. Switch to Sign In.`);
          return;
        }

        if (data.session && data.user?.email_confirmed_at) {
          await verifyOrProceedAsOwner();
          return;
        }
        setAwaitingVerification(true);
        setNotice(
          'Owner confirmation link sent. Open your inbox and click the link, then return here to complete sign-in.'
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
          setAwaitingVerification(true);
          setNotice(
            'Your email address has not been confirmed yet. Check your inbox for the verification link, then try signing in again.'
          );
          return;
        }
        recordFailedAttempt();
        setError('Invalid credentials. Please verify your email, password, and access passcode.');
        return;
      }

      if (!data.user?.email_confirmed_at) {
        await supabase.auth.signOut().catch(() => {});
        setAwaitingVerification(true);
        setNotice('Please confirm your email address via the inbox link before entering.');
        return;
      }

      await verifyOrProceedAsOwner();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to verify Owner credentials right now.');
    } finally {
      setBusy(false);
    }
  };

  const handleCheckVerifiedAndEnter = async () => {
    setError('');
    setNotice('');
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !password) {
      setError('Enter your email and password above to continue.');
      return;
    }
    setBusy(true);
    try {
      const { data, error: signInErr } = await supabase.auth.signInWithPassword({
        email: cleanEmail,
        password,
      });
      if (signInErr || !data.user?.email_confirmed_at) {
        setError('Email verification is still pending or credentials are invalid.');
        return;
      }
      setAwaitingVerification(false);
      await verifyOrProceedAsOwner();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to enter Owner Console.');
    } finally {
      setBusy(false);
    }
  };

  const lockoutSecs = lockoutUntil > nowTick ? Math.ceil((lockoutUntil - nowTick) / 1000) : 0;
  const resetSecs = resetCooldownUntil > nowTick ? Math.ceil((resetCooldownUntil - nowTick) / 1000) : 0;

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
                Platform Owner &amp; Team Sign-In
              </h1>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Protected administration portal for the System Owner and authorized EDUGAP team members (System Administrator, Sales Manager, Technical Support). Requires verified credentials
                {statusInfo?.ownerAccessCodeRequired ? ', your access passcode (for owner)' : ''}, and two-factor verification if enabled.
              </p>
            </div>
          </div>

          {!isSupabaseConfigured && (
            <div className="rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-950 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200 whitespace-pre-line">
              {configDiagnostics.message ||
                'Supabase environment variables are not configured on this deployment yet.'}
            </div>
          )}

          {apiStatusError && (
            <div className="rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-950 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
              <strong>Server Verification Unavailable:</strong> {apiStatusError}
            </div>
          )}

          {statusInfo && statusInfo.serverConfigured && statusInfo.schemaReady === false && (
            <div className="rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-950 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
              <strong>Database Setup Needed:</strong> Run the SQL schema migration in Supabase SQL Editor before signing in.
            </div>
          )}

          {user && user.email_confirmed_at && !mfaChallengeFactorId && (
            <div className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs flex items-center justify-between gap-2 dark:border-slate-800 dark:bg-slate-900">
              <span className="truncate text-slate-600 dark:text-slate-300">
                Active session detected
              </span>
              <div className="flex items-center gap-1.5 shrink-0">
                <Button
                  size="sm"
                  disabled={busy || lockoutSecs > 0}
                  onClick={async () => {
                    setError('');
                    setBusy(true);
                    try {
                      await verifyOrProceedAsOwner();
                    } catch (err) {
                      setError(err instanceof Error ? err.message : 'Access denied.');
                    } finally {
                      setBusy(false);
                    }
                  }}
                >
                  Verify &amp; Enter
                </Button>
                <Button size="sm" variant="ghost" onClick={onSignOut} title="Sign Out">
                  <LogOut className="h-3.5 w-3.5" />
                </Button>
              </div>
            </div>
          )}

          {mfaChallengeFactorId ? (
            <form onSubmit={handleMfaSubmit} className="space-y-4 text-xs">
              <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 p-3.5 dark:border-emerald-900 dark:bg-emerald-950/30 flex items-start gap-2.5">
                <Smartphone className="h-5 w-5 text-emerald-700 dark:text-emerald-400 shrink-0 mt-0.5" />
                <div className="space-y-0.5">
                  <div className="font-semibold text-emerald-950 dark:text-emerald-200">
                    Two-Factor Verification Required
                  </div>
                  <p className="text-[11px] text-slate-600 dark:text-slate-300">
                    Open your Authenticator App and enter the current 6-digit security code for your EDUGAP Owner account.
                  </p>
                </div>
              </div>

              <div>
                <label className="block font-medium mb-1">6-Digit Authenticator Code</label>
                <Input
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  required
                  placeholder="000000"
                  className="text-center font-mono text-lg tracking-[0.35em]"
                  value={mfaCode}
                  onChange={(e) => setMfaCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                />
              </div>

              {error && (
                <div className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2 text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300 flex items-start gap-2">
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-red-600" />
                  <span>{error}</span>
                </div>
              )}

              <div className="flex flex-col gap-2">
                <Button type="submit" className="w-full" disabled={busy || lockoutSecs > 0}>
                  <ShieldCheck className="h-4 w-4" />
                  {busy
                    ? 'Verifying Code...'
                    : lockoutSecs > 0
                      ? `Locked (${lockoutSecs}s)`
                      : 'Verify Code & Enter Console'}
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  className="w-full"
                  onClick={async () => {
                    setMfaChallengeFactorId(null);
                    setMfaCode('');
                    setError('');
                    setNotice('');
                    await onSignOut();
                  }}
                >
                  Cancel &amp; Sign Out
                </Button>
              </div>
            </form>
          ) : (
            <>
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
                  Reset Password
                </button>
              </div>

              {mode === 'reset' ? (
                <PasswordResetPanel
                  accent="navy"
                  email={email}
                  onEmailChange={setEmail}
                  onSendEmailReset={async (cleanEmail) => {
                    if (!isSupabaseConfigured) {
                      throw new Error(
                        configDiagnostics.message ||
                          'Authentication environment variables are not configured on this deployment yet.'
                      );
                    }
                    if (resetCooldownUntil > Date.now()) {
                      const waitSecs = Math.max(1, Math.ceil((resetCooldownUntil - Date.now()) / 1000));
                      throw new Error(`Please wait ${waitSecs} seconds before requesting another recovery link.`);
                    }
                    const redirectTo =
                      typeof window !== 'undefined'
                        ? `${window.location.origin}/owner-login?auth_action=reset_password`
                        : undefined;
                    await supabase.auth.resetPasswordForEmail(cleanEmail, { redirectTo });
                    setResetCooldownUntil(Date.now() + RESET_COOLDOWN_MS);
                    setNowTick(Date.now());
                  }}
                  onResetSuccess={(msg) => {
                    setNotice(msg);
                  }}
                  onBackToSignIn={() => {
                    setMode('signin');
                    setError('');
                    setNotice('');
                  }}
                />
              ) : (
              <form onSubmit={handleSubmit} className="space-y-3.5 text-xs">
                <div>
                  <label className="block font-medium mb-1">Owner Email Address</label>
                  <Input
                    type="email"
                    required
                    autoComplete="username"
                    placeholder="Enter authorized email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                  />
                </div>

                <div>
                  <label className="block font-medium mb-1">
                    {mode === 'init_owner' ? 'Choose Owner Password (min 6 chars)' : 'Password'}
                  </label>
                  <Input
                    type="password"
                    required
                    minLength={6}
                    autoComplete={mode === 'init_owner' ? 'new-password' : 'current-password'}
                    placeholder="Enter your password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                  />
                </div>

                {statusInfo?.ownerAccessCodeRequired && (
                  <div>
                    <label className="block font-medium mb-1">Owner Access Passcode</label>
                    <Input
                      type="password"
                      required
                      autoComplete="off"
                      placeholder="Enter private owner passcode"
                      value={accessCode}
                      onChange={(e) => setAccessCode(e.target.value)}
                    />
                  </div>
                )}

                {awaitingVerification && (
                  <div className="rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-amber-950 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200 space-y-2">
                    <div className="flex items-start gap-2">
                      <Mail className="h-4 w-4 shrink-0 mt-0.5 text-amber-700" />
                      <div className="space-y-1">
                        <div className="font-semibold">Confirm Your Email</div>
                        <p className="text-[11px] leading-snug">
                          Open your confirmation email and click the verification link, then click below to continue.
                        </p>
                      </div>
                    </div>
                    <Button type="button" size="sm" disabled={busy} onClick={handleCheckVerifiedAndEnter}>
                      {busy ? 'Signing In...' : 'I Have Verified — Continue'}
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

                <Button
                  type="submit"
                  className="w-full"
                  disabled={busy || lockoutSecs > 0}
                >
                  {mode === 'init_owner' ? (
                    <>
                      <UserPlus className="h-4 w-4" />
                      {busy ? 'Creating Owner Account...' : 'Create Platform Owner Account'}
                    </>
                  ) : (
                    <>
                      <Lock className="h-4 w-4" />
                      {busy
                        ? 'Verifying Credentials...'
                        : lockoutSecs > 0
                          ? `Temporarily Locked (${lockoutSecs}s)`
                          : 'Sign In to Owner Portal'}
                    </>
                  )}
                </Button>
              </form>
              )}
            </>
          )}

          <p className="text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
            Protected by server-side owner verification, login lockout after repeated failures, and optional Authenticator App 2FA.
          </p>
        </Card>
      </div>
    </div>
  );
};
