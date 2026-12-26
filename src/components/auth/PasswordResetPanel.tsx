import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  KeyRound,
  Loader2,
  Mail,
  MessageSquare,
} from 'lucide-react';
import {
  sendPasswordResetSmsOtp,
  verifyPasswordResetSmsOtp,
} from '../../services/edugapService';
import { Button, Input } from '../ui/Primitives';

interface PasswordResetPanelProps {
  email: string;
  onEmailChange: (value: string) => void;
  onSendEmailReset: (cleanEmail: string) => Promise<void>;
  onResetSuccess?: (message: string, cleanEmail: string) => void;
  onBackToSignIn: () => void;
  accent?: 'emerald' | 'navy' | 'amber';
  compact?: boolean;
}

export const PasswordResetPanel: React.FC<PasswordResetPanelProps> = ({
  email,
  onEmailChange,
  onSendEmailReset,
  onResetSuccess,
  onBackToSignIn,
  accent = 'emerald',
  compact = false,
}) => {
  const [method, setMethod] = useState<'sms' | 'email' | null>(null);
  const [phone, setPhone] = useState('');
  const [otp, setOtp] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [smsStep, setSmsStep] = useState<'request' | 'verify'>('request');
  const [busy, setBusy] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = window.setInterval(() => {
      setCooldown((prev) => (prev > 1 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [cooldown]);

  const activeBtnClass =
    accent === 'navy'
      ? 'border-[#1b3668] bg-[#1b3668]/8 text-[#1b3668] dark:border-emerald-500 dark:bg-emerald-950/40 dark:text-emerald-300'
      : accent === 'amber'
        ? 'border-amber-500 bg-amber-50 text-amber-900 dark:border-amber-500 dark:bg-amber-950/40 dark:text-amber-200'
        : 'border-emerald-600 bg-emerald-50 text-emerald-900 dark:border-emerald-500 dark:bg-emerald-950/40 dark:text-emerald-300';

  const primaryBtnClass =
    accent === 'navy'
      ? 'bg-[#1b3668] hover:bg-[#142952] text-white dark:bg-emerald-600 dark:hover:bg-emerald-500'
      : accent === 'amber'
        ? 'bg-amber-600 hover:bg-amber-700 text-white'
        : 'bg-emerald-700 hover:bg-emerald-800 text-white dark:bg-emerald-600 dark:hover:bg-emerald-500';

  const handleEmailReset = async () => {
    setError('');
    setNotice('');
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setError('Please enter a valid email address for your account.');
      return;
    }
    setBusy(true);
    try {
      await onSendEmailReset(cleanEmail);
      setNotice(
        `If an account exists for ${cleanEmail}, a password reset link has been sent to its inbox.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to send email reset link.');
    } finally {
      setBusy(false);
    }
  };

  const handleSendSmsOtp = async () => {
    setError('');
    setNotice('');
    const cleanEmail = email.trim().toLowerCase();
    const cleanPhone = phone.trim();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setError('Please enter the email address linked to your account.');
      return;
    }
    if (cleanPhone.replace(/\D/g, '').length < 9) {
      setError('Please enter your registered phone number (e.g. 0556804408 or +233556804408).');
      return;
    }
    setBusy(true);
    try {
      const res = await sendPasswordResetSmsOtp({
        email: cleanEmail,
        phone: cleanPhone,
      });
      setSmsStep('verify');
      setCooldown(res.cooldownSeconds || 60);
      setNotice(res.message);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to send SMS reset code.');
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyAndReset = async () => {
    setError('');
    setNotice('');
    const cleanEmail = email.trim().toLowerCase();
    const cleanOtp = otp.replace(/\D/g, '');
    if (!/^\d{6}$/.test(cleanOtp)) {
      setError('Enter the 6-digit verification code sent to your phone.');
      return;
    }
    if (newPassword.length < 6) {
      setError('New password must be at least 6 characters long.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('Passwords do not match. Please re-enter the same new password.');
      return;
    }
    setBusy(true);
    try {
      const res = await verifyPasswordResetSmsOtp({
        email: cleanEmail,
        phone: phone.trim(),
        otp: cleanOtp,
        newPassword,
      });
      setOtp('');
      setNewPassword('');
      setConfirmPassword('');
      setNotice(res.message);
      onResetSuccess?.(res.message, cleanEmail);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reset password.');
    } finally {
      setBusy(false);
    }
  };

  const resetMethodChange = (next: 'sms' | 'email') => {
    setMethod(next);
    setError('');
    setNotice('');
    if (next === 'sms') {
      setSmsStep('request');
    }
  };

  return (
    <div className={compact ? 'space-y-3' : 'space-y-4'}>
      <div className="space-y-1">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100">
          <KeyRound className="h-3.5 w-3.5 shrink-0 text-emerald-700 dark:text-emerald-400" />
          <span>Choose how to verify your identity</span>
        </div>
        <p className="text-[11px] text-slate-500 dark:text-slate-400">
          Select either SMS OTP (6-digit code to your registered phone) or Email Verification (reset link to your inbox).
        </p>
      </div>

      {/* Method Picker Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        <button
          type="button"
          onClick={() => resetMethodChange('sms')}
          className={`flex items-start gap-2.5 rounded-xl border p-3 text-left transition-colors cursor-pointer ${
            method === 'sms'
              ? activeBtnClass
              : 'border-slate-200 bg-white hover:border-slate-300 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-slate-700'
          }`}
        >
          <span className="mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
            <MessageSquare className="h-4 w-4" />
          </span>
          <span className="min-w-0">
            <span className="block text-xs font-bold text-slate-900 dark:text-white">
              SMS OTP
            </span>
            <span className="block text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
              6-digit code via Arkesel SMS
            </span>
          </span>
        </button>

        <button
          type="button"
          onClick={() => resetMethodChange('email')}
          className={`flex items-start gap-2.5 rounded-xl border p-3 text-left transition-colors cursor-pointer ${
            method === 'email'
              ? activeBtnClass
              : 'border-slate-200 bg-white hover:border-slate-300 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-slate-700'
          }`}
        >
          <span className="mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-blue-100 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300">
            <Mail className="h-4 w-4" />
          </span>
          <span className="min-w-0">
            <span className="block text-xs font-bold text-slate-900 dark:text-white">
              Email Verification
            </span>
            <span className="block text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
              Secure link to your email inbox
            </span>
          </span>
        </button>
      </div>

      {/* Email Verification Flow */}
      {method === 'email' && (
        <div className="space-y-2.5 rounded-xl border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-900/50">
          <div className="space-y-1">
            <label className="text-[11px] font-medium text-slate-700 dark:text-slate-300">
              Account Email Address
            </label>
            <Input
              type="email"
              value={email}
              onChange={(e) => onEmailChange(e.target.value)}
              placeholder="name@school.edu.gh"
              className="h-9 text-xs"
            />
          </div>
          <Button
            type="button"
            size="sm"
            disabled={busy}
            onClick={handleEmailReset}
            className={`w-full ${primaryBtnClass}`}
          >
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Mail className="h-3.5 w-3.5" />}
            {busy ? 'Sending Reset Link...' : 'Send Email Reset Link'}
          </Button>
        </div>
      )}

      {/* SMS OTP Flow */}
      {method === 'sms' && (
        <div className="space-y-2.5 rounded-xl border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-900/50">
          <div className="space-y-1">
            <label className="text-[11px] font-medium text-slate-700 dark:text-slate-300">
              Account Email Address
            </label>
            <Input
              type="email"
              value={email}
              disabled={smsStep === 'verify'}
              onChange={(e) => onEmailChange(e.target.value)}
              placeholder="name@school.edu.gh"
              className="h-9 text-xs"
            />
          </div>

          <div className="space-y-1">
            <label className="text-[11px] font-medium text-slate-700 dark:text-slate-300">
              Registered Phone Number
            </label>
            <Input
              type="tel"
              value={phone}
              disabled={smsStep === 'verify'}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="e.g. 0556804408 or +233556804408"
              className="h-9 text-xs"
            />
          </div>

          {smsStep === 'request' ? (
            <Button
              type="button"
              size="sm"
              disabled={busy}
              onClick={handleSendSmsOtp}
              className={`w-full ${primaryBtnClass}`}
            >
              {busy ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <MessageSquare className="h-3.5 w-3.5" />
              )}
              {busy ? 'Sending SMS Code...' : 'Send 6-Digit SMS Code'}
            </Button>
          ) : (
            <div className="space-y-2.5 border-t border-slate-200 pt-2.5 dark:border-slate-800">
              <div className="space-y-1">
                <label className="text-[11px] font-medium text-slate-700 dark:text-slate-300">
                  6-Digit SMS Code
                </label>
                <Input
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  value={otp}
                  onChange={(e) => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="Enter 6-digit code"
                  className="h-9 text-xs font-mono tracking-[0.25em]"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <div className="space-y-1">
                  <label className="text-[11px] font-medium text-slate-700 dark:text-slate-300">
                    New Password
                  </label>
                  <Input
                    type="password"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="Min 6 characters"
                    className="h-9 text-xs"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[11px] font-medium text-slate-700 dark:text-slate-300">
                    Confirm Password
                  </label>
                  <Input
                    type="password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Repeat new password"
                    className="h-9 text-xs"
                  />
                </div>
              </div>

              <Button
                type="button"
                size="sm"
                disabled={busy}
                onClick={handleVerifyAndReset}
                className={`w-full ${primaryBtnClass}`}
              >
                {busy ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <KeyRound className="h-3.5 w-3.5" />
                )}
                {busy ? 'Resetting Password...' : 'Verify Code & Reset Password'}
              </Button>

              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <button
                  type="button"
                  onClick={() => {
                    setSmsStep('request');
                    setOtp('');
                    setError('');
                    setNotice('');
                  }}
                  className="text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer"
                >
                  Change email or phone
                </button>
                <button
                  type="button"
                  disabled={cooldown > 0 || busy}
                  onClick={handleSendSmsOtp}
                  className="font-semibold text-emerald-700 hover:underline disabled:opacity-50 dark:text-emerald-400 cursor-pointer"
                >
                  {cooldown > 0 ? `Resend in ${cooldown}s` : 'Resend SMS code'}
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {notice && (
        <div className="flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
          <span className="leading-relaxed">{notice}</span>
        </div>
      )}

      {error && (
        <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600 dark:text-red-400" />
          <span className="leading-relaxed">{error}</span>
        </div>
      )}

      <div className="pt-0.5">
        <button
          type="button"
          onClick={onBackToSignIn}
          className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white cursor-pointer"
        >
          <ArrowLeft className="h-3.5 w-3.5" /> Back to Sign In
        </button>
      </div>
    </div>
  );
};
