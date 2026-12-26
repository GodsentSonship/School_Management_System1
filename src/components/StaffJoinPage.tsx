import React, { useEffect, useState } from 'react';
import type { User } from '@supabase/supabase-js';
import {
  AlertCircle,
  ArrowLeft,
  Building2,
  Camera,
  CheckCircle2,
  Clock,
  LogOut,
  Mail,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { isSupabaseConfigured, supabase } from '../lib/supabase';
import { PasswordResetPanel } from './auth/PasswordResetPanel';
import {
  getPublicInviteMeta,
  submitStaffRegistrationApplication,
  syncUserProfile,
} from '../services/edugapService';
import type { PortalInvite, PublicInviteMeta, StaffApplication } from '../types/edugap';
import { getInitials, readAndCompressImageFile } from '../lib/utils';
import {
  saveInstalledSchoolSlug,
  setActiveSchoolManifest,
  usePWAInstall,
} from '../hooks/usePWAInstall';
import { SchoolInstallGate } from './pwa/SchoolInstallGate';
import { PrivacyPolicyConsent } from './PrivacyPolicyConsent';
import { Button, Card, Input, Select } from './ui/Primitives';

interface StaffJoinPageProps {
  token: string;
  user: User | null;
  privacyPolicyTitle?: string;
  privacyPolicyText?: string;
  privacyPolicyUpdatedAt?: string;
  onExitToHome: () => void;
  onSignedOut: () => Promise<void>;
}

export const StaffJoinPage: React.FC<StaffJoinPageProps> = ({
  token,
  user,
  privacyPolicyTitle,
  privacyPolicyText,
  privacyPolicyUpdatedAt,
  onExitToHome,
  onSignedOut,
}) => {
  const [meta, setMeta] = useState<PublicInviteMeta | null>(null);
  const [loadingMeta, setLoadingMeta] = useState(true);
  const [metaError, setMetaError] = useState('');

  // Supabase Email/Password step states
  const [emailMode, setEmailMode] = useState<'signup' | 'signin' | 'reset'>('signup');
  const [authEmail, setAuthEmail] = useState('');
  const [authPassword, setAuthPassword] = useState('');
  const [authName, setAuthName] = useState('');
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState('');
  const [authNotice, setAuthNotice] = useState('');
  const [awaitingVerification, setAwaitingVerification] = useState(false);
  const [policyRead, setPolicyRead] = useState(false);
  const [policyAccepted, setPolicyAccepted] = useState(false);
  const { isStandalone } = usePWAInstall();
  const [installCompletedInTab, setInstallCompletedInTab] = useState(false);

  useEffect(() => {
    if (!meta) return;
    const slug = String(meta.portalSlug || meta.schoolName || meta.schoolCode || '')
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 56);
    if (!slug) return;
    if (isStandalone) {
      saveInstalledSchoolSlug(slug);
    }
    return setActiveSchoolManifest({
      slug,
      schoolName: meta.schoolName,
      primaryColor: meta.primaryColor,
      joinToken: token,
      logoUrl: meta.logoUrl,
      logoVersion: meta.logoVersion,
      hasCustomPwaIcons: meta.hasCustomPwaIcons,
    });
  }, [meta, token, isStandalone]);

  // Staff profile application form states
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [submittedApp, setSubmittedApp] = useState<StaffApplication | null>(null);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);

  const [form, setForm] = useState({
    fullName: '',
    gender: 'Male' as 'Male' | 'Female',
    dateOfBirth: '',
    phone: '',
    email: '',
    address: '',
    staffIdCode: '',
    department: 'Academics',
    position: 'Subject Teacher',
    employmentCategory: 'Teaching' as 'Teaching' | 'Non-Teaching',
    qualification: '',
    photoUrl: '',
  });

  useEffect(() => {
    let active = true;
    setLoadingMeta(true);
    setMetaError('');
    getPublicInviteMeta(token)
      .then((res) => {
        if (!active) return;
        if (!res) {
          setMetaError('This staff registration link is invalid or no longer exists.');
          return;
        }
        if (res.inviteType !== 'staff_join_link') {
          setMetaError('This link is not a staff recruitment registration URL. Use the Sign In modal instead.');
          return;
        }
        if (res.status === 'revoked') {
          setMetaError('This staff registration link has been revoked by the School Administrator.');
          return;
        }
        if (res.expiresAt && new Date(res.expiresAt).getTime() < Date.now()) {
          setMetaError('This staff registration link has expired. Request a new link from your School Administrator.');
          return;
        }
        if (typeof res.maxUses === 'number' && res.maxUses > 0 && (res.usageCount || 0) >= res.maxUses) {
          setMetaError('This registration link has reached its maximum submission limit.');
          return;
        }
        setMeta(res);
      })
      .catch(() => {
        if (active) setMetaError('Unable to verify staff registration link.');
      })
      .finally(() => {
        if (active) setLoadingMeta(false);
      });
    return () => {
      active = false;
    };
  }, [token]);

  useEffect(() => {
    if (user) {
      const metaName =
        (user.user_metadata?.displayName as string | undefined) ||
        (user.user_metadata?.full_name as string | undefined) ||
        '';
      setForm((prev) => ({
        ...prev,
        fullName: prev.fullName || metaName,
        email: prev.email || user.email || '',
      }));
      setAwaitingVerification(!user.email_confirmed_at);
    } else {
      setAwaitingVerification(false);
    }
  }, [user]);

  const isFieldRequired = (field: string): boolean => {
    const reqList = meta?.requiredFields || ['fullName', 'gender', 'phone', 'email', 'department', 'position'];
    return reqList.includes(field);
  };

  const isUserVerified = Boolean(user && user.email_confirmed_at);

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError('');
    setAuthNotice('');

    if (!isSupabaseConfigured) {
      setAuthError('Supabase environment variables are not configured on this deployment.');
      return;
    }

    const cleanEmail = authEmail.trim().toLowerCase();
    if (!cleanEmail) {
      setAuthError('Please enter a valid email address.');
      return;
    }

    setAuthBusy(true);
    try {
      if (emailMode === 'reset') {
        const redirectTo =
          typeof window !== 'undefined'
            ? `${window.location.origin}/join-school/${encodeURIComponent(token)}?auth_action=reset_password`
            : undefined;
        const { error } = await supabase.auth.resetPasswordForEmail(cleanEmail, { redirectTo });
        if (error) throw error;
        setAuthNotice(`Password reset link sent to ${cleanEmail}. Check your inbox, set your password, then sign in.`);
        return;
      }

      if (authPassword.length < 6) {
        setAuthError('Please enter a password of at least 6 characters.');
        return;
      }

      if (emailMode === 'signup') {
        if (!policyRead || !policyAccepted) {
          setAuthError('Please read and accept the EDUGAP Privacy Policy before creating an account.');
          setAuthBusy(false);
          return;
        }
        const redirectTo =
          typeof window !== 'undefined'
            ? `${window.location.origin}/join-school/${encodeURIComponent(token)}`
            : undefined;
        const { data, error } = await supabase.auth.signUp({
          email: cleanEmail,
          password: authPassword,
          options: {
            emailRedirectTo: redirectTo,
            data: { displayName: authName.trim() || cleanEmail.split('@')[0] },
          },
        });
        if (error) throw error;

        if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
          setAuthError(
            `An account with ${cleanEmail} already exists. Switch to "Sign In" to access your invite.`
          );
          return;
        }

        if (data.session && data.user?.email_confirmed_at) {
          await syncUserProfile({
            uid: data.user.id,
            email: data.user.email || cleanEmail,
            displayName: authName.trim() || cleanEmail.split('@')[0],
          });
          setAwaitingVerification(false);
        } else {
          setAwaitingVerification(true);
          setAuthNotice(
            `Confirmation email sent to ${cleanEmail}. Open your inbox and click the link, then click "I Have Verified — Continue".`
          );
        }
      } else {
        const { data, error } = await supabase.auth.signInWithPassword({
          email: cleanEmail,
          password: authPassword,
        });
        if (error) throw error;
        if (!data.user?.email_confirmed_at) {
          const redirectTo =
            typeof window !== 'undefined'
              ? `${window.location.origin}/join-school/${encodeURIComponent(token)}`
              : undefined;
          const { error: resendErr } = await supabase.auth.resend({
            type: 'signup',
            email: cleanEmail,
            options: redirectTo ? { emailRedirectTo: redirectTo } : undefined,
          });
          setAwaitingVerification(true);
          if (resendErr) {
            setAuthError(resendErr.message);
          } else {
            setAuthNotice(`Confirmation link re-sent to ${cleanEmail}. Please confirm your email first.`);
          }
        } else {
          await syncUserProfile({
            uid: data.user.id,
            email: data.user.email || cleanEmail,
            displayName:
              (data.user.user_metadata?.displayName as string | undefined) || authName.trim() || cleanEmail.split('@')[0],
          });
          setAwaitingVerification(false);
        }
      }
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleCheckVerified = async () => {
    setAuthBusy(true);
    setAuthError('');
    try {
      let verifiedUser: User | null = null;
      const { data: sessData } = await supabase.auth.getSession();

      if (sessData.session) {
        const { data } = await supabase.auth.refreshSession();
        verifiedUser = data.user || (await supabase.auth.getUser()).data.user;
      } else if (authEmail.trim() && authPassword) {
        const { data, error } = await supabase.auth.signInWithPassword({
          email: authEmail.trim().toLowerCase(),
          password: authPassword,
        });
        if (error) {
          if (error.message.toLowerCase().includes('email not confirmed')) {
            setAuthError(
              'Email not confirmed yet. Click the confirmation link in your inbox first (even if it redirects to localhost:3000, your email will be confirmed — then return here and click Continue).'
            );
            return;
          }
          throw error;
        }
        verifiedUser = data.user;
      }

      if (!verifiedUser?.email_confirmed_at) {
        setAuthError(
          'Email not verified yet. Open the confirmation link in your inbox, then click "I Have Verified — Continue" or use "Back to Sign In".'
        );
        return;
      }

      await syncUserProfile({
        uid: verifiedUser.id,
        email: verifiedUser.email || '',
        displayName:
          (verifiedUser.user_metadata?.displayName as string | undefined) || authName.trim() || 'Staff Applicant',
      });
      setAwaitingVerification(false);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Unable to confirm verification status.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleResendConfirmation = async () => {
    const targetEmail = user?.email || authEmail.trim();
    if (!targetEmail) return;
    setAuthBusy(true);
    setAuthError('');
    try {
      const redirectTo =
        typeof window !== 'undefined'
          ? `${window.location.origin}/join-school/${encodeURIComponent(token)}`
          : undefined;
      const { error } = await supabase.auth.resend({
        type: 'signup',
        email: targetEmail,
        options: redirectTo ? { emailRedirectTo: redirectTo } : undefined,
      });
      if (error) throw error;
      setAuthNotice(`Confirmation email re-sent to ${targetEmail}.`);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Could not resend confirmation link.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingPhoto(true);
    try {
      const dataUrl = await readAndCompressImageFile(file, { maxSize: 320, quality: 0.84 });
      setForm((prev) => ({ ...prev, photoUrl: dataUrl }));
    } finally {
      setUploadingPhoto(false);
      e.target.value = '';
    }
  };

  const handleSubmitApplication = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!meta || !user || !isUserVerified) return;
    setSubmitError('');

    if (!form.fullName.trim() || !form.phone.trim() || !form.email.trim()) {
      setSubmitError('Please fill in your full name, phone number, and email address.');
      return;
    }
    if (isFieldRequired('photoUrl') && !form.photoUrl) {
      setSubmitError('A profile photograph is required by this school.');
      return;
    }

    const posLower = form.position.toLowerCase();
    const inferredRole: PortalInvite['role'] =
      form.employmentCategory === 'Non-Teaching'
        ? 'Non-Teaching Staff'
        : posLower.includes('head') || posLower.includes('hod') || posLower.includes('departmental')
          ? 'Departmental Head'
          : posLower.includes('class')
            ? 'Class Teacher'
            : 'Teacher';

    setSubmitting(true);
    try {
      await syncUserProfile({
        uid: user.id,
        email: user.email || form.email.trim(),
        displayName: form.fullName.trim(),
      });
      const created = await submitStaffRegistrationApplication({
        meta,
        applicantUid: user.id,
        form: {
          ...form,
          staffCategory: form.employmentCategory,
          departmentOrSubject: form.department,
          requestedRole: inferredRole,
        },
      });
      setSubmittedApp(created);
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Unable to submit staff registration.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100 py-8 px-4">
      <div className="mx-auto max-w-2xl space-y-6">
        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={onExitToHome}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-emerald-900 dark:text-slate-300 dark:hover:text-white cursor-pointer"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Back to EDUGAP Home
          </button>
          <span className="font-display text-sm font-extrabold text-emerald-900 dark:text-emerald-400">
            EDUGAP Staff Onboarding
          </span>
        </div>

        {loadingMeta ? (
          <Card className="p-8 text-center text-sm text-slate-500">
            Verifying school recruitment link...
          </Card>
        ) : metaError || !meta ? (
          <Card className="p-8 text-center space-y-4">
            <AlertCircle className="h-10 w-10 text-amber-600 mx-auto" />
            <h1 className="font-display text-xl font-bold">Registration Link Unavailable</h1>
            <p className="text-sm text-slate-600 dark:text-slate-300">{metaError}</p>
            <div className="pt-2">
              <Button onClick={onExitToHome}>Return to EDUGAP</Button>
            </div>
          </Card>
        ) : !isStandalone && !installCompletedInTab && !submittedApp ? (
          <div className="flex justify-center pt-2">
            <SchoolInstallGate
              meta={{
                id: meta.schoolId,
                name: meta.schoolName,
                schoolCode: meta.schoolCode,
                portalSlug:
                  String(meta.schoolName || meta.schoolCode || '')
                    .toLowerCase()
                    .normalize('NFKD')
                    .replace(/[\u0300-\u036f]/g, '')
                    .replace(/[^a-z0-9]+/g, '-')
                    .replace(/^-+|-+$/g, '')
                    .slice(0, 56) || meta.schoolCode.toLowerCase(),
                logoUrl: meta.logoUrl || '',
                schoolType: '',
                country: '',
                region: '',
                town: '',
                primaryColor: '#064e3b',
                approved: true,
                subscriptionStatus: 'active',
                subscriptionExpired: Boolean(meta.subscriptionExpired),
              }}
              portalUrl={
                typeof window !== 'undefined'
                  ? window.location.href
                  : `https://schoolmgnsyt.edugap.uk/join-school/${encodeURIComponent(token)}`
              }
              onProceedAfterInstall={() => setInstallCompletedInTab(true)}
            />
          </div>
        ) : submittedApp ? (
          <Card className="p-8 text-center space-y-4 border-emerald-200 dark:border-emerald-900">
            <Clock className="h-12 w-12 text-amber-600 mx-auto" />
            <h1 className="font-display text-2xl font-bold text-slate-950 dark:text-white">
              Registration Submitted — Pending Approval
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-300 max-w-lg mx-auto leading-relaxed">
              Thank you, <strong>{submittedApp.fullName}</strong>. Your staff profile for{' '}
              <strong>{meta.schoolName}</strong> ({meta.schoolCode}) has been received. Your account remains locked until the School Administrator verifies and approves your registration, at which point your personal portal sign-in link will be sent to your Email and SMS.
            </p>
            <div className="rounded-xl bg-slate-100 dark:bg-slate-900 p-4 text-xs text-left max-w-md mx-auto space-y-1">
              <div><strong>Application ID:</strong> <span className="font-mono">{submittedApp.id}</span></div>
              <div><strong>Category:</strong> {submittedApp.employmentCategory} · {submittedApp.department}</div>
              <div><strong>Position:</strong> {submittedApp.position}</div>
              <div><strong>Notification Contact:</strong> {submittedApp.phone} · {submittedApp.email}</div>
            </div>
            <div className="flex justify-center gap-3 pt-2">
              <Button variant="outline" onClick={onSignedOut}>
                <LogOut className="h-3.5 w-3.5" /> Sign Out
              </Button>
              <Button onClick={onExitToHome}>Return to EDUGAP Home</Button>
            </div>
          </Card>
        ) : (
          <div className="space-y-5">
            {/* School Branding Card */}
            <Card className="p-5 flex items-center gap-4 border-emerald-200 dark:border-emerald-900">
              {meta.logoUrl ? (
                <img
                  src={meta.logoUrl}
                  alt={meta.schoolName}
                  referrerPolicy="no-referrer"
                  className="h-14 w-14 rounded-xl object-contain bg-white border border-slate-200 p-1 shrink-0"
                />
              ) : (
                <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl bg-emerald-900 text-white font-bold">
                  <Building2 className="h-6 w-6" />
                </div>
              )}
              <div className="min-w-0">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-emerald-800 dark:text-emerald-400">
                  Official Staff Registration Portal
                </p>
                <h1 className="font-display text-lg font-bold text-slate-950 dark:text-white truncate">
                  {meta.schoolName}
                </h1>
                <p className="text-xs text-slate-500 font-mono">
                  Tenant ID: {meta.schoolCode} · Requires School Admin Approval
                </p>
              </div>
            </Card>

            {/* Step 1: Verified Supabase Account Auth */}
            {!isUserVerified ? (
              <Card className="p-6 space-y-4">
                <div className="flex items-start gap-2.5">
                  <ShieldCheck className="h-5 w-5 text-emerald-800 dark:text-emerald-400 shrink-0 mt-0.5" />
                  <div>
                    <h2 className="text-base font-bold">Step 1: Verify Your Account Identity</h2>
                    <p className="text-xs text-slate-500">
                      Create or sign into your personal EDUGAP login so the School Administrator can securely activate your portal upon approval.
                    </p>
                  </div>
                </div>

                {awaitingVerification ? (
                  <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-xs text-amber-950 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200 space-y-3">
                    <div className="flex items-start gap-2">
                      <Mail className="h-4 w-4 shrink-0 mt-0.5" />
                      <div className="space-y-1">
                        <div className="font-semibold">Confirm your email ({user?.email || authEmail})</div>
                        <p>
                          Open the confirmation link in your inbox, then click <strong>I Have Verified — Continue</strong>.
                        </p>
                        <p className="text-[11px] opacity-90">
                          If the link opens a <code className="font-mono">localhost:3000</code> page, Supabase has already confirmed your email — return here and click Continue or Back to Sign In.
                        </p>
                      </div>
                    </div>
                    {authError && (
                      <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-red-800">
                        {authError}
                      </div>
                    )}
                    {authNotice && (
                      <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-emerald-900">
                        {authNotice}
                      </div>
                    )}
                    <div className="flex flex-wrap gap-2">
                      <Button size="sm" disabled={authBusy} onClick={handleCheckVerified}>
                        {authBusy ? 'Checking...' : 'I Have Verified — Continue'}
                      </Button>
                      <Button size="sm" variant="outline" disabled={authBusy} onClick={handleResendConfirmation}>
                        Resend Link
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={authBusy}
                        onClick={() => {
                          setAwaitingVerification(false);
                          setEmailMode('signin');
                          setAuthError('');
                        }}
                      >
                        Back to Sign In
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={async () => {
                          setAwaitingVerification(false);
                          await onSignedOut();
                        }}
                      >
                        Use Different Email
                      </Button>
                    </div>
                  </div>
                ) : (
                  <form onSubmit={handleAuthSubmit} className="space-y-3 text-xs">
                    <div className="flex items-center justify-between border-b border-slate-200 pb-2 dark:border-slate-800">
                      <span className="font-semibold text-emerald-800 dark:text-emerald-400">
                        Supabase Email &amp; Password
                      </span>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => setEmailMode('signup')}
                          className={`cursor-pointer ${emailMode === 'signup' ? 'font-bold text-slate-900 dark:text-white underline underline-offset-4' : 'text-slate-500'}`}
                        >
                          New Account
                        </button>
                        <span className="text-slate-300">|</span>
                        <button
                          type="button"
                          onClick={() => setEmailMode('signin')}
                          className={`cursor-pointer ${emailMode === 'signin' ? 'font-bold text-slate-900 dark:text-white underline underline-offset-4' : 'text-slate-500'}`}
                        >
                          Existing Account
                        </button>
                        <span className="text-slate-300">|</span>
                        <button
                          type="button"
                          onClick={() => setEmailMode('reset')}
                          className={`cursor-pointer ${emailMode === 'reset' ? 'font-bold text-slate-900 dark:text-white underline underline-offset-4' : 'text-slate-500'}`}
                        >
                          Reset Password
                        </button>
                      </div>
                    </div>

                    {emailMode === 'reset' ? (
                      <PasswordResetPanel
                        compact
                        accent="emerald"
                        email={authEmail}
                        onEmailChange={setAuthEmail}
                        onSendEmailReset={async (cleanEmail) => {
                          if (!isSupabaseConfigured) {
                            throw new Error('Supabase environment variables are not configured on this deployment.');
                          }
                          const redirectTo =
                            typeof window !== 'undefined'
                              ? `${window.location.origin}/join-school/${encodeURIComponent(token)}?auth_action=reset_password`
                              : undefined;
                          const { error } = await supabase.auth.resetPasswordForEmail(cleanEmail, { redirectTo });
                          if (error) throw error;
                        }}
                        onBackToSignIn={() => {
                          setEmailMode('signin');
                          setAuthError('');
                          setAuthNotice('');
                        }}
                      />
                    ) : (
                      <>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                          {emailMode === 'signup' && (
                            <Input
                              className="sm:col-span-2"
                              required
                              placeholder="Your Full Name"
                              value={authName}
                              onChange={(e) => setAuthName(e.target.value)}
                            />
                          )}
                          <Input
                            type="email"
                            required
                            placeholder="Email Address"
                            value={authEmail}
                            onChange={(e) => setAuthEmail(e.target.value)}
                          />
                          <Input
                            type="password"
                            required
                            placeholder="Password (min 6 chars)"
                            value={authPassword}
                            onChange={(e) => setAuthPassword(e.target.value)}
                          />
                        </div>

                        {emailMode === 'signup' && (
                          <PrivacyPolicyConsent
                            policyTitle={privacyPolicyTitle}
                            policyText={privacyPolicyText}
                            policyUpdatedAt={privacyPolicyUpdatedAt}
                            hasRead={policyRead}
                            accepted={policyAccepted}
                            onMarkReadAndAccept={() => {
                              setPolicyRead(true);
                              setPolicyAccepted(true);
                            }}
                            onToggleAccept={(checked) => setPolicyAccepted(checked)}
                          />
                        )}

                        {authNotice && (
                          <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-emerald-900">
                            {authNotice}
                          </div>
                        )}
                        {authError && (
                          <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-red-800">
                            {authError}
                          </div>
                        )}

                        <Button
                          type="submit"
                          disabled={authBusy || (emailMode === 'signup' && (!policyRead || !policyAccepted))}
                        >
                          {authBusy
                            ? 'Please wait...'
                            : emailMode === 'signup'
                              ? 'Create Verified Account'
                              : 'Sign In & Continue'}
                        </Button>
                      </>
                    )}
                  </form>
                )}
              </Card>
            ) : (
              /* Step 2: Detailed Multi-Section Staff Registration Form */
              <div className="space-y-6">
                <Card className="p-6 flex flex-wrap items-center justify-between gap-4">
                  <div>
                    <h2 className="font-display text-xl font-bold text-slate-950 dark:text-white">
                      Step 2: Complete Staff Registration Form
                    </h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Signed in as <span className="font-mono font-semibold text-slate-700 dark:text-slate-300">{user?.email}</span> · Complete all sections below to submit your profile for School Administrator approval.
                    </p>
                  </div>
                  <Button size="sm" variant="outline" onClick={onSignedOut}>
                    <LogOut className="h-3.5 w-3.5" /> Switch Account
                  </Button>
                </Card>

                <form onSubmit={handleSubmitApplication} className="space-y-6 text-xs">
                  {/* Section 01: Profile Photo & Personal Identity */}
                  <Card className="p-6 space-y-5">
                    <div className="border-b border-slate-200 pb-3 dark:border-slate-800">
                      <h3 className="text-base font-bold text-slate-950 dark:text-white">01. Personal Identity &amp; Profile Photograph</h3>
                      <p className="text-xs text-slate-500">
                        Your legal name, photograph, and identification details for staff records and payslips.
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-5 rounded-xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-900/50">
                      {form.photoUrl ? (
                        <img
                          src={form.photoUrl}
                          alt="Staff preview"
                          referrerPolicy="no-referrer"
                          className="h-20 w-20 rounded-xl object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                        />
                      ) : (
                        <div className="flex h-20 w-20 shrink-0 items-center justify-center rounded-xl border border-dashed border-slate-300 bg-white text-xs font-bold text-slate-400 dark:border-slate-700 dark:bg-slate-950">
                          {form.fullName ? getInitials(form.fullName) : 'PHOTO'}
                        </div>
                      )}
                      <div className="space-y-1.5 flex-1 min-w-0 w-full sm:min-w-[200px]">
                        <div className="font-semibold text-slate-900 dark:text-white">
                          Staff Passport / Profile Photograph {isFieldRequired('photoUrl') ? '*' : '(Optional)'}
                        </div>
                        <p className="text-slate-500">
                          Clear headshot portrait on a neutral background for your staff profile and school directory.
                        </p>
                        <div className="flex items-center gap-2 pt-1">
                          <label className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 cursor-pointer">
                            <Camera className="h-3.5 w-3.5" />
                            <span>{uploadingPhoto ? 'Uploading Photo...' : form.photoUrl ? 'Change Photo' : 'Upload Photo'}</span>
                            <input type="file" accept="image/*" className="hidden" onChange={handlePhotoUpload} />
                          </label>
                          {form.photoUrl && (
                            <Button type="button" size="sm" variant="ghost" onClick={() => setForm({ ...form, photoUrl: '' })}>
                              <Trash2 className="h-3.5 w-3.5" /> Remove
                            </Button>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label className="block font-medium mb-1.5">Full Legal Name *</label>
                        <Input required placeholder="e.g. Mr. Samuel Osei-Bonsu" value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} />
                      </div>
                      <div>
                        <label className="block font-medium mb-1.5">Gender *</label>
                        <Select value={form.gender} onChange={(e) => setForm({ ...form, gender: e.target.value as 'Male' | 'Female' })}>
                          <option value="Male">Male</option>
                          <option value="Female">Female</option>
                        </Select>
                      </div>
                      <div>
                        <label className="block font-medium mb-1.5">
                          Date of Birth {isFieldRequired('dateOfBirth') ? '*' : '(Optional)'}
                        </label>
                        <Input
                          type="date"
                          required={isFieldRequired('dateOfBirth')}
                          value={form.dateOfBirth}
                          onChange={(e) => setForm({ ...form, dateOfBirth: e.target.value })}
                        />
                      </div>
                      <div>
                        <label className="block font-medium mb-1.5">
                          Existing Staff ID {isFieldRequired('staffIdCode') ? '*' : '(If Already Assigned)'}
                        </label>
                        <Input
                          required={isFieldRequired('staffIdCode')}
                          placeholder="Optional existing staff ID code"
                          value={form.staffIdCode}
                          onChange={(e) => setForm({ ...form, staffIdCode: e.target.value })}
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <label className="block font-medium mb-1.5">
                          Residential / Digital Address {isFieldRequired('address') ? '*' : '(Optional)'}
                        </label>
                        <Input
                          required={isFieldRequired('address')}
                          placeholder="Town, Street / House Number or GhanaPost GPS"
                          value={form.address}
                          onChange={(e) => setForm({ ...form, address: e.target.value })}
                        />
                      </div>
                    </div>
                  </Card>

                  {/* Section 02: Contact Information */}
                  <Card className="p-6 space-y-4">
                    <div className="border-b border-slate-200 pb-3 dark:border-slate-800">
                      <h3 className="text-base font-bold text-slate-950 dark:text-white">02. Contact &amp; Notification Details</h3>
                      <p className="text-xs text-slate-500">
                        Used by the school administration for official communications and account security alerts.
                      </p>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label className="block font-medium mb-1.5">Mobile Phone / WhatsApp Number *</label>
                        <Input
                          required
                          placeholder="e.g. +233 24 400 0000"
                          value={form.phone}
                          onChange={(e) => setForm({ ...form, phone: e.target.value })}
                        />
                      </div>
                      <div>
                        <label className="block font-medium mb-1.5">Official / Login Email Address *</label>
                        <Input
                          type="email"
                          required
                          placeholder="staff@school.edu.gh"
                          value={form.email}
                          onChange={(e) => setForm({ ...form, email: e.target.value })}
                        />
                      </div>
                    </div>
                  </Card>

                  {/* Section 03: Role, Department & Qualifications */}
                  <Card className="p-6 space-y-4">
                    <div className="border-b border-slate-200 pb-3 dark:border-slate-800">
                      <h3 className="text-base font-bold text-slate-950 dark:text-white">03. Employment Category, Role &amp; Qualifications</h3>
                      <p className="text-xs text-slate-500">
                        Specify your staff category, primary department, role title, and highest academic qualification.
                      </p>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label className="block font-medium mb-1.5">Employment Category *</label>
                        <Select
                          value={form.employmentCategory}
                          onChange={(e) =>
                            setForm({
                              ...form,
                              employmentCategory: e.target.value as 'Teaching' | 'Non-Teaching',
                            })
                          }
                        >
                          <option value="Teaching">Teaching Staff</option>
                          <option value="Non-Teaching">Non-Teaching / Administrative Staff</option>
                        </Select>
                      </div>
                      <div>
                        <label className="block font-medium mb-1.5">Department / Unit *</label>
                        <Input
                          required
                          placeholder="e.g. Mathematics, Primary, Finance, Library"
                          value={form.department}
                          onChange={(e) => setForm({ ...form, department: e.target.value })}
                        />
                      </div>
                      <div>
                        <label className="block font-medium mb-1.5">Position / Role Title *</label>
                        <Input
                          required
                          placeholder="e.g. Subject Teacher, Class Teacher, Bursar"
                          value={form.position}
                          onChange={(e) => setForm({ ...form, position: e.target.value })}
                        />
                      </div>
                      <div>
                        <label className="block font-medium mb-1.5">
                          Highest Academic / Professional Qualification {isFieldRequired('qualification') ? '*' : '(Optional)'}
                        </label>
                        <Input
                          required={isFieldRequired('qualification')}
                          placeholder="e.g. B.Ed Mathematics, HND Accounting, Diploma in Education"
                          value={form.qualification}
                          onChange={(e) => setForm({ ...form, qualification: e.target.value })}
                        />
                      </div>
                    </div>
                  </Card>

                  {submitError && (
                    <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-red-800 dark:border-red-900 dark:bg-red-950/30 dark:text-red-300">
                      {submitError}
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
                    <p className="text-xs text-slate-500">
                      Submitting places your registration in the School Administrator approval queue for portal role activation.
                    </p>
                    <div className="flex items-center gap-2">
                      <Button type="button" variant="outline" onClick={onExitToHome}>
                        Cancel &amp; Exit
                      </Button>
                      <Button type="submit" disabled={submitting}>
                        <CheckCircle2 className="h-4 w-4" />
                        {submitting ? 'Submitting Registration...' : 'Submit for Admin Approval'}
                      </Button>
                    </div>
                  </div>
                </form>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
