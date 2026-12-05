import React, { useState } from 'react';
import type { User } from '@supabase/supabase-js';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  KeyRound,
  Lock,
  LogOut,
  ShieldCheck,
} from 'lucide-react';
import { isSupabaseConfigured, supabase } from '../lib/supabase';
import { SUPER_ADMIN_EMAIL, verifyPlatformOwnerSession } from '../services/edugapService';
import { Button, Card, Input } from './ui/Primitives';

interface OwnerLoginPageProps {
  user: User | null;
  onAuthenticated: () => Promise<void>;
  onExitHome: () => void;
  onSignOut: () => Promise<void>;
}

export const OwnerLoginPage: React.FC<OwnerLoginPageProps> = ({
  user,
  onAuthenticated,
  onExitHome,
  onSignOut,
}) => {
  const [email, setEmail] = useState(SUPER_ADMIN_EMAIL);
  const [password, setPassword] = useState('');
  const [mode, setMode] = useState<'signin' | 'reset'>('signin');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');

    if (!isSupabaseConfigured) {
      setError(
        'Supabase environment variables (VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY) are not configured on this deployment yet.'
      );
      return;
    }

    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail) {
      setError('Please enter the Platform Owner email address.');
      return;
    }

    setBusy(true);
    try {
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

      if (!password) {
        setError('Please enter your password.');
        return;
      }

      const { data, error: signInErr } = await supabase.auth.signInWithPassword({
        email: cleanEmail,
        password,
      });
      if (signInErr) throw signInErr;

      if (!data.user?.email_confirmed_at) {
        await supabase.auth.signOut();
        setError('Your owner email address is not confirmed yet. Check your inbox and verify first.');
        return;
      }

      try {
        await verifyPlatformOwnerSession();
      } catch (verifyErr) {
        await supabase.auth.signOut();
        throw verifyErr;
      }

      await onAuthenticated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Platform Owner authentication failed.');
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
            <div className="rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-950 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
              Set <strong>VITE_SUPABASE_URL</strong>, <strong>VITE_SUPABASE_ANON_KEY</strong>,{' '}
              <strong>SUPABASE_URL</strong>, and <strong>SUPABASE_SERVICE_ROLE_KEY</strong> in your environment to activate Supabase login.
            </div>
          )}

          {user && user.email_confirmed_at && (
            <div className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs flex items-center justify-between gap-2 dark:border-slate-800 dark:bg-slate-900">
              <span className="truncate">
                Signed in as <strong className="font-mono">{user.email}</strong>
              </span>
              <div className="flex items-center gap-1.5 shrink-0">
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  onClick={async () => {
                    setError('');
                    setBusy(true);
                    try {
                      await verifyPlatformOwnerSession();
                      await onAuthenticated();
                    } catch (err) {
                      setError(err instanceof Error ? err.message : 'Access denied.');
                    } finally {
                      setBusy(false);
                    }
                  }}
                >
                  Open Portal
                </Button>
                <Button size="sm" variant="ghost" onClick={onSignOut}>
                  <LogOut className="h-3.5 w-3.5" />
                </Button>
              </div>
            </div>
          )}

          <div className="flex items-center gap-4 border-b border-slate-200 pb-2 text-xs dark:border-slate-800">
            <button
              type="button"
              onClick={() => {
                setMode('signin');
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
            <button
              type="button"
              onClick={() => {
                setMode('reset');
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
                placeholder={SUPER_ADMIN_EMAIL}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>

            {mode === 'signin' && (
              <div>
                <label className="block font-medium mb-1">Password</label>
                <Input
                  type="password"
                  required
                  placeholder="Enter your Supabase Auth password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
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
              ) : (
                <>
                  <Lock className="h-4 w-4" />
                  {busy ? 'Verifying Owner Credentials...' : 'Sign In to Owner Portal'}
                </>
              )}
            </Button>
          </form>

          <p className="text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
            First time signing in on a fresh Supabase project? Create your owner user (<strong>{SUPER_ADMIN_EMAIL}</strong>) once in Supabase Dashboard → Authentication → Users (with Auto Confirm enabled), then sign in here.
          </p>
        </Card>
      </div>
    </div>
  );
};
