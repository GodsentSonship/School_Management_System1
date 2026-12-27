import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  CheckCircle2,
  Crown,
  GraduationCap,
  KeyRound,
  Lock,
  LogOut,
  Mail,
  ShieldCheck,
  Smartphone,
  Users,
} from 'lucide-react';
import { buildApiUrl, isSupabaseConfigured, safeReadJsonOrNull, supabase } from '../lib/supabase';
import { PasswordResetPanel } from './auth/PasswordResetPanel';
import {
  DEFAULT_SECURITY_AGREEMENT_TEXT,
  DEFAULT_SECURITY_AGREEMENT_TITLE,
  extractInviteCode,
  getPublicInviteMeta,
  sendSignupSmsOtp,
  verifySignupSmsOtpAndCreateAccount,
} from '../services/edugapService';
import type { PublicInviteMeta } from '../types/edugap';
import { PrivacyPolicyConsent, SecurityAgreementConsent } from './PrivacyPolicyConsent';
import { Button, Input, Modal } from './ui/Primitives';

export type PortalLoginRole = 'Owner' | 'School Administrator' | 'Teacher' | 'Parent' | 'Student';
export type AuthMethod = 'email';
export type EmailAuthMode = 'signin' | 'signup' | 'reset';

export interface PortalAuthSubmitOpts {
  selectedRole: PortalLoginRole;
  inviteCode?: string;
  intent: 'signin' | 'claim_invite' | 'register_school';
  authMethod: AuthMethod;
  emailMode?: EmailAuthMode;
  email?: string;
  password?: string;
  fullName?: string;
  parentVerification?: {
    childFullName: string;
    childDob: string;
    parentPhone: string;
  };
}

interface PortalAuthModalProps {
  open: boolean;
  onClose: () => void;
  initialRole?: PortalLoginRole;
  pendingInviteId?: string;
  registrationMode?: boolean;
  isSignedIn: boolean;
  isEmailVerified?: boolean;
  signedInEmail?: string | null;
  authError?: string;
  authNotice?: string;
  needsEmailVerification?: boolean;
  loading?: boolean;
  expiredSubscription?: {
    schoolId: string;
    schoolName?: string;
    schoolCode?: string;
    expiredAt?: string;
    inviteCode?: string;
  } | null;
  privacyPolicyTitle?: string;
  privacyPolicyText?: string;
  privacyPolicyUpdatedAt?: string;
  onAuthenticate: (opts: PortalAuthSubmitOpts) => Promise<void>;
  onSmsOtpSignupComplete?: (creds: { email: string; password: string; fullName: string; phone: string }) => Promise<void>;
  onCheckVerification?: () => Promise<void>;
  onResendVerification?: () => Promise<void>;
  onSwitchToSignIn?: () => void;
  onSwitchAccount?: () => Promise<void>;
  onOpenPatronageInquiry?: () => void;
  onReactivateSubscription?: (info: {
    schoolId: string;
    schoolName?: string;
    schoolCode?: string;
    expiredAt?: string;
    inviteCode?: string;
  }) => void;
}

const ROLE_CARDS: {
  role: PortalLoginRole;
  title: string;
  desc: string;
  inactiveNote: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  {
    role: 'Owner',
    title: 'CEO of EduGap',
    desc: 'CEO of EduGap console for school approvals, pricing, SMS keys & tenant oversight.',
    inactiveNote: 'Use CEO portal login without an invite link',
    icon: Crown,
  },
  {
    role: 'School Administrator',
    title: 'School Administrator',
    desc: 'Full school workspace access via the login link & temporary password sent by SMS.',
    inactiveNote: 'Sign in via SMS link',
    icon: ShieldCheck,
  },
  {
    role: 'Teacher',
    title: 'Teacher / Staff',
    desc: 'Scoped access to assigned classes, subjects & staff chat via Admin link.',
    inactiveNote: 'Sign in via Admin Email / SMS link',
    icon: BookOpen,
  },
  {
    role: 'Parent',
    title: 'Parent / Guardian',
    desc: 'Child-only grades, attendance & fee access via Email / SMS link.',
    inactiveNote: 'Sign in via Parent Email / SMS link',
    icon: Users,
  },
  {
    role: 'Student',
    title: 'Student',
    desc: 'Personal timetable, assignments & grades via school invite link.',
    inactiveNote: 'Sign in via Student link',
    icon: GraduationCap,
  },
];

function mapInviteHintToLoginRole(hint?: string): PortalLoginRole {
  const clean = (hint || '').trim();
  if (
    clean === 'School Administrator' ||
    clean === 'School Proprietor' ||
    clean === 'Headteacher/Principal'
  ) {
    return 'School Administrator';
  }
  if (clean === 'Parent') return 'Parent';
  if (clean === 'Student') return 'Student';
  if (
    clean === 'Teacher' ||
    clean === 'Class Teacher' ||
    clean === 'Departmental Head' ||
    clean === 'Accountant' ||
    clean === 'Bursar' ||
    clean === 'Assistant Administrator' ||
    clean === 'Human Resource Manager' ||
    clean === 'Examination Officer' ||
    clean === 'Librarian' ||
    clean === 'Storekeeper' ||
    clean === 'Transport Manager' ||
    clean === 'Non-Teaching Staff'
  ) {
    return 'Teacher';
  }
  return 'Teacher';
}

export const PortalAuthModal: React.FC<PortalAuthModalProps> = ({
  open,
  onClose,
  initialRole = 'Owner',
  pendingInviteId = '',
  registrationMode = false,
  isSignedIn,
  isEmailVerified = false,
  signedInEmail,
  authError,
  authNotice,
  needsEmailVerification = false,
  loading = false,
  expiredSubscription = null,
  privacyPolicyTitle,
  privacyPolicyText,
  privacyPolicyUpdatedAt,
  onAuthenticate,
  onSmsOtpSignupComplete,
  onCheckVerification,
  onResendVerification,
  onSwitchToSignIn,
  onSwitchAccount,
  onOpenPatronageInquiry,
  onReactivateSubscription,
}) => {
  const [selectedRole, setSelectedRole] = useState<PortalLoginRole>(initialRole);
  const [inviteInput, setInviteInput] = useState(pendingInviteId);
  const [emailMode, setEmailMode] = useState<EmailAuthMode>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [signupPhone, setSignupPhone] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [otpMaskedPhone, setOtpMaskedPhone] = useState('');
  const [otpCooldown, setOtpCooldown] = useState(0);
  const [otpBusy, setOtpBusy] = useState(false);
  const [otpSandboxWarn, setOtpSandboxWarn] = useState(false);
  const [otpLocalError, setOtpLocalError] = useState('');
  const [otpLocalNotice, setOtpLocalNotice] = useState('');
  const [agreementRead, setAgreementRead] = useState(false);
  const [agreementAccepted, setAgreementAccepted] = useState(false);
  const [childFullName, setChildFullName] = useState('');
  const [childDob, setChildDob] = useState('');
  const [parentPhone, setParentPhone] = useState('');
  const [policyRead, setPolicyRead] = useState(false);
  const [policyAccepted, setPolicyAccepted] = useState(false);

  const [ownerAccountExists, setOwnerAccountExists] = useState<boolean | null>(null);
  const [inviteMeta, setInviteMeta] = useState<PublicInviteMeta | null>(null);
  const [inviteChecking, setInviteChecking] = useState(false);
  const [inviteLookupError, setInviteLookupError] = useState('');

  useEffect(() => {
    if (!open) return;
    let active = true;
    fetch(buildApiUrl('/api/supabase/status'))
      .then((r) => (r.ok ? safeReadJsonOrNull<{ ownerAccountExists?: boolean }>(r) : null))
      .then((data) => {
        if (!active || !data) return;
        if (typeof data.ownerAccountExists === 'boolean') {
          setOwnerAccountExists(data.ownerAccountExists);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [open]);

  useEffect(() => {
    if (pendingInviteId) {
      setInviteInput(pendingInviteId);
    }
  }, [pendingInviteId]);

  useEffect(() => {
    const token = extractInviteCode(inviteInput);
    if (!token) {
      setInviteMeta(null);
      setInviteLookupError('');
      setInviteChecking(false);
      setSelectedRole('Owner');
      return;
    }

    let active = true;
    const isInitialFromProp = Boolean(pendingInviteId && inviteInput === pendingInviteId);
    setInviteChecking(true);
    setInviteLookupError('');

    const timer = window.setTimeout(() => {
      getPublicInviteMeta(token)
        .then((meta) => {
          if (!active) return;
          if (!meta) {
            setInviteMeta(null);
            setInviteLookupError('Invitation code or link not found. Check the link from your Email or SMS.');
            setSelectedRole('Owner');
            return;
          }
          if (meta.inviteType === 'staff_join_link') {
            setInviteMeta(null);
            setInviteLookupError('This is a staff application form link. Open /join-school/' + meta.id + ' in your browser.');
            setSelectedRole('Owner');
            return;
          }
          if (meta.status === 'revoked') {
            setInviteMeta(null);
            setInviteLookupError('This portal link has been revoked by your School Administrator.');
            setSelectedRole('Owner');
            return;
          }
          if (
            meta.status === 'pending' &&
            meta.expiresAt &&
            new Date(meta.expiresAt).getTime() < Date.now()
          ) {
            setInviteMeta(null);
            setInviteLookupError('This portal invitation link has expired. Ask your administrator for a fresh link.');
            setSelectedRole('Owner');
            return;
          }
          setInviteMeta(meta);
          setInviteLookupError('');
          setSelectedRole(mapInviteHintToLoginRole(meta.role));
          if (meta.status === 'claimed') {
            setEmailMode((prev) => (prev === 'signup' ? 'signin' : prev));
          }
        })
        .catch(() => {
          if (!active) return;
          setInviteMeta(null);
          setInviteLookupError('Unable to verify portal invitation link right now.');
        })
        .finally(() => {
          if (active) setInviteChecking(false);
        });
    }, isInitialFromProp ? 0 : 250);

    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [inviteInput, pendingInviteId]);

  useEffect(() => {
    if (!inviteMeta) {
      setSelectedRole('Owner');
    }
  }, [initialRole, inviteMeta]);

  // Reset mode when opening in school registration signup mode
  useEffect(() => {
    if (open && registrationMode) {
      setEmailMode('signup');
      setOtpSent(false);
      setOtpCode('');
      setOtpLocalError('');
      setOtpLocalNotice('');
      setOtpSandboxWarn(false);
    } else if (open && !registrationMode && !inviteMeta) {
      setEmailMode('signin');
    }
  }, [open, registrationMode, inviteMeta]);

  useEffect(() => {
    if (otpCooldown <= 0) return;
    const timer = window.setTimeout(() => setOtpCooldown((c) => Math.max(0, c - 1)), 1000);
    return () => window.clearTimeout(timer);
  }, [otpCooldown]);

  const handleSendOtp = async () => {
    setOtpLocalError('');
    setOtpLocalNotice('');
    setOtpSandboxWarn(false);
    if (!agreementRead || !agreementAccepted) {
      setOtpLocalError('Please read and accept the Security, Acknowledgement & Agreement Note first.');
      return;
    }
    if (fullName.trim().length < 2) {
      setOtpLocalError('Please enter your full name.');
      return;
    }
    if (!email.trim() || !email.trim().includes('@')) {
      setOtpLocalError('Please enter a valid email address.');
      return;
    }
    if (signupPhone.replace(/\D/g, '').length < 9) {
      setOtpLocalError('Please enter a valid mobile phone number for SMS OTP (e.g. 0556804408).');
      return;
    }
    if (password.length < 6) {
      setOtpLocalError('Password must be at least 6 characters long.');
      return;
    }
    setOtpBusy(true);
    try {
      const res = await sendSignupSmsOtp({
        fullName: fullName.trim(),
        email: email.trim().toLowerCase(),
        phone: signupPhone.trim(),
        password,
        agreementAccepted: true,
        agreementTitle: DEFAULT_SECURITY_AGREEMENT_TITLE,
      });
      setOtpSent(true);
      setOtpMaskedPhone(res.phoneMasked);
      setOtpCooldown(res.cooldownSeconds || 60);
      setOtpSandboxWarn(Boolean(res.sandbox));
      setOtpLocalNotice(
        res.sandbox
          ? `OTP generated in Sandbox Mode (${res.phoneMasked}). Disable Arkesel Sandbox Mode in Super Admin → Gateways to deliver real SMS codes.`
          : `6-digit verification code sent via SMS to ${res.phoneMasked}. Enter it below (expires in 10 minutes).`
      );
    } catch (err) {
      setOtpLocalError(err instanceof Error ? err.message : 'Unable to send SMS verification code.');
    } finally {
      setOtpBusy(false);
    }
  };

  const handleVerifyOtpAndSignup = async () => {
    setOtpLocalError('');
    setOtpLocalNotice('');
    const cleanOtp = otpCode.replace(/\D/g, '');
    if (cleanOtp.length !== 6) {
      setOtpLocalError('Enter the 6-digit verification code sent to your phone.');
      return;
    }
    setOtpBusy(true);
    try {
      const verified = await verifySignupSmsOtpAndCreateAccount({
        fullName: fullName.trim(),
        email: email.trim().toLowerCase(),
        phone: signupPhone.trim(),
        password,
        otp: cleanOtp,
        agreementAccepted: true,
        agreementTitle: DEFAULT_SECURITY_AGREEMENT_TITLE,
      });
      setOtpLocalNotice('Phone verified and account created! Signing you in...');
      if (onSmsOtpSignupComplete) {
        await onSmsOtpSignupComplete({
          email: verified.email,
          password,
          fullName: fullName.trim(),
          phone: verified.phone,
        });
      }
    } catch (err) {
      setOtpLocalError(err instanceof Error ? err.message : 'Unable to verify SMS code.');
    } finally {
      setOtpBusy(false);
    }
  };

  // Single-owner lockout: if Owner is selected and an owner already exists, disallow Create Account mode (unless registering a school)
  useEffect(() => {
    if (
      !registrationMode &&
      !inviteMeta &&
      selectedRole === 'Owner' &&
      ownerAccountExists !== false &&
      emailMode === 'signup'
    ) {
      setEmailMode('signin');
    }
  }, [registrationMode, inviteMeta, selectedRole, ownerAccountExists, emailMode]);

  const validInviteToken = inviteMeta ? extractInviteCode(inviteInput) : '';
  const hasValidInvite = Boolean(inviteMeta && validInviteToken);
  const readyVerifiedSession = isSignedIn && isEmailVerified;
  const allowCreateAccount = registrationMode
    ? true
    : hasValidInvite
      ? inviteMeta?.status === 'pending'
      : ownerAccountExists === false;

  const isRoleActive = (role: PortalLoginRole): boolean => {
    if (registrationMode) return false;
    if (hasValidInvite && inviteMeta) {
      return role === mapInviteHintToLoginRole(inviteMeta.role);
    }
    return role === 'Owner';
  };

  const requiresParentVerification =
    !registrationMode &&
    hasValidInvite &&
    (inviteMeta?.role === 'Parent' || selectedRole === 'Parent') &&
    inviteMeta?.status !== 'claimed';
  const parentVerificationComplete =
    !requiresParentVerification ||
    (childFullName.trim().length >= 2 &&
      /^\d{4}-\d{2}-\d{2}$/.test(childDob.trim()) &&
      parentPhone.replace(/\D/g, '').length >= 9);

  const requiresPolicyAcceptance =
    !readyVerifiedSession && emailMode === 'signup' && allowCreateAccount;
  const canSubmit =
    !inviteChecking &&
    (registrationMode || hasValidInvite || selectedRole === 'Owner') &&
    parentVerificationComplete &&
    (!requiresPolicyAcceptance || (policyRead && policyAccepted));

  const triggerSubmit = (intent: 'signin' | 'claim_invite' | 'register_school') => {
    if (!canSubmit) return;
    onAuthenticate({
      selectedRole: registrationMode ? 'School Administrator' : selectedRole,
      inviteCode: !registrationMode && hasValidInvite ? validInviteToken : undefined,
      intent,
      authMethod: 'email',
      emailMode,
      email: email.trim(),
      password,
      fullName: fullName.trim(),
      parentVerification: requiresParentVerification
        ? {
            childFullName: childFullName.trim(),
            childDob: childDob.trim(),
            parentPhone: parentPhone.trim(),
          }
        : undefined,
    });
  };

  const primaryIntent: 'signin' | 'claim_invite' | 'register_school' = registrationMode
    ? 'register_school'
    : hasValidInvite
      ? 'claim_invite'
      : 'signin';

  const getPrimaryLabel = () => {
    if (loading) return 'Verifying...';
    if (readyVerifiedSession) {
      if (registrationMode) return 'Continue to School Registration';
      return hasValidInvite
        ? `Open ${inviteMeta?.role || selectedRole} Portal`
        : 'Sign in as Owner';
    }
    if (emailMode === 'reset') return 'Send Password Reset Email';
    if (emailMode === 'signup') {
      return registrationMode
        ? 'Create Account & Continue'
        : 'Create Account & Verify Email';
    }
    if (registrationMode) return 'Sign In & Register School';
    if (hasValidInvite) {
      return inviteMeta?.status === 'claimed'
        ? `Sign In (${inviteMeta.role || selectedRole})`
        : `Sign In & Activate ${inviteMeta?.role || selectedRole}`;
    }
    return 'Sign in as Owner';
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={
        registrationMode
          ? 'Create Account to Register Your School'
          : hasValidInvite
            ? `EDUGAP Portal Sign-In · ${inviteMeta?.schoolName}`
            : 'EDUGAP Sign-In'
      }
      subtitle={
        registrationMode
          ? 'First read and accept the Security, Acknowledgement & Agreement Note, then verify your phone with an SMS OTP code before registering your school.'
          : hasValidInvite
            ? `Personal link verified for ${inviteMeta?.role || selectedRole} access.`
            : 'Sign in as the CEO of EduGap, or paste your personal Email/SMS link for School Admin, Teacher, or Parent access.'
      }
      maxWidth="max-w-2xl"
      compact
    >
      <div className="space-y-3">
        {!isSupabaseConfigured && (
          <div className="rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2 text-xs text-amber-950 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
            Configure <strong>VITE_SUPABASE_URL</strong> and <strong>VITE_SUPABASE_ANON_KEY</strong> to enable portal authentication.
          </div>
        )}

        {hasValidInvite && inviteMeta && !inviteMeta.subscriptionExpired && (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs text-emerald-950 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200 flex items-start gap-2.5">
            <CheckCircle2 className="h-4 w-4 text-emerald-700 dark:text-emerald-400 shrink-0 mt-0.5" />
            <div>
              <span className="font-semibold">
                {inviteMeta.status === 'claimed' ? 'Verified Portal Sign-In Link:' : 'Verified Portal Activation Link:'}
              </span>{' '}
              <span className="font-mono font-bold">{inviteMeta.id}</span> for{' '}
              <strong>{inviteMeta.schoolName}</strong> ({inviteMeta.role || selectedRole}).
            </div>
          </div>
        )}

        {((hasValidInvite && inviteMeta?.subscriptionExpired) || expiredSubscription) && (() => {
          const expInfo = expiredSubscription || {
            schoolId: inviteMeta!.schoolId,
            schoolName: inviteMeta!.schoolName,
            schoolCode: inviteMeta!.schoolCode,
            expiredAt: inviteMeta!.subscriptionExpiresAt,
            inviteCode: inviteMeta!.id,
          };
          const expDateLabel = expInfo.expiredAt
            ? (() => {
                const d = new Date(expInfo.expiredAt);
                return Number.isFinite(d.getTime()) ? d.toLocaleDateString() : expInfo.expiredAt;
              })()
            : '';
          return (
            <div className="rounded-xl border border-red-300 bg-red-50 p-3.5 text-xs text-red-950 dark:border-red-800 dark:bg-red-950/40 dark:text-red-100 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-start gap-2.5 min-w-0">
                <AlertCircle className="h-4 w-4 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
                <div className="space-y-0.5">
                  <div className="font-bold text-red-900 dark:text-red-200">
                    Your subscription is expired
                  </div>
                  <p className="text-[11px] leading-relaxed">
                    Access to <strong>{expInfo.schoolName || 'this school portal'}</strong> is locked
                    {expDateLabel ? ` (expired ${expDateLabel})` : ''}. Reactivate your plan to log in again.
                  </p>
                </div>
              </div>
              {onReactivateSubscription && (
                <Button
                  type="button"
                  size="sm"
                  className="bg-red-600 text-white hover:bg-red-700 shrink-0"
                  onClick={() => onReactivateSubscription(expInfo)}
                >
                  Reactivate Subscription
                </Button>
              )}
            </div>
          );
        })()}

        {/* Role Selector & Invitation Link Box (hidden in signup-for-school-registration mode) */}
        {!registrationMode && (
          <>
            <div>
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300">
                  1. Portal Access Role
                </label>
                {!hasValidInvite && (
                  <span className="text-[11px] text-slate-500">
                    School Admins, Teachers &amp; Parents sign in strictly via their Email/SMS link
                  </span>
                )}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {ROLE_CARDS.map((item) => {
                  const enabled = isRoleActive(item.role);
                  const active = selectedRole === item.role && enabled;
                  const spanFull = item.role === 'Owner';
                  return (
                    <button
                      key={item.role}
                      type="button"
                      disabled={!enabled}
                      onClick={() => {
                        if (enabled) setSelectedRole(item.role);
                      }}
                      className={`${spanFull ? 'sm:col-span-2' : ''} flex items-start gap-2.5 rounded-xl border p-2.5 text-left transition-colors ${
                        !enabled
                          ? 'border-slate-200 bg-slate-100/70 opacity-50 cursor-not-allowed dark:border-slate-800 dark:bg-slate-900/40'
                          : active
                            ? 'border-emerald-800 bg-emerald-50/70 cursor-pointer dark:border-emerald-500 dark:bg-emerald-950/30'
                            : 'border-slate-200 hover:bg-slate-50 cursor-pointer dark:border-slate-800 dark:hover:bg-slate-800/40'
                      }`}
                    >
                      {enabled ? (
                        <item.icon
                          className={`h-4 w-4 shrink-0 mt-0.5 ${
                            active ? 'text-emerald-800 dark:text-emerald-400' : 'text-slate-400'
                          }`}
                        />
                      ) : (
                        <Lock className="h-4 w-4 shrink-0 mt-0.5 text-slate-400" />
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-sm font-semibold text-slate-950 dark:text-white leading-tight">
                            {item.title}
                          </span>
                          {!enabled && (
                            <span className="text-[10px] font-medium text-slate-500 whitespace-nowrap">
                              {item.inactiveNote}
                            </span>
                          )}
                        </div>
                        <p className="mt-0.5 text-[11px] leading-snug text-slate-500 dark:text-slate-400">{item.desc}</p>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Invitation Link Box */}
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-2.5 dark:border-slate-800 dark:bg-slate-950/50 space-y-1.5">
              <div className="flex items-center justify-between gap-2 text-xs font-semibold text-slate-800 dark:text-slate-200">
                <span className="flex items-center gap-2">
                  <KeyRound className="h-3.5 w-3.5 text-emerald-700 dark:text-emerald-400 shrink-0" />
                  <span>2. School Admin / Teacher / Parent Portal Link (Sent via Email &amp; SMS)</span>
                </span>
                {inviteChecking && <span className="text-[11px] font-normal text-slate-500">Checking link...</span>}
              </div>
              <Input
                className="h-9 text-xs font-mono"
                placeholder="Paste your portal link (https://.../?invite=inv_...) to unlock School Admin, Teacher, or Parent sign-in"
                value={inviteInput}
                onChange={(e) => setInviteInput(e.target.value)}
              />
              {inviteLookupError && (
                <p className="text-[11px] text-red-700 dark:text-red-400">{inviteLookupError}</p>
              )}
            </div>
          </>
        )}

        {/* Child & Admission Verification for new Parent portal registration */}
        {requiresParentVerification && (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-3 dark:border-emerald-900 dark:bg-emerald-950/30 space-y-2">
            <div className="flex items-center gap-2 text-xs font-semibold text-emerald-900 dark:text-emerald-200">
              <Users className="h-3.5 w-3.5 shrink-0" />
              <span>Child &amp; Admission Verification (Required to Link Your Child)</span>
            </div>
            <p className="text-[11px] leading-snug text-slate-600 dark:text-slate-300">
              Enter your child&apos;s exact full name, date of birth, and the parent telephone number used during admission.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <Input
                className="h-9 text-xs sm:col-span-3"
                placeholder="Child's Full Name (as used at admission)"
                value={childFullName}
                onChange={(e) => setChildFullName(e.target.value)}
              />
              <Input
                className="h-9 text-xs sm:col-span-1"
                type="date"
                aria-label="Child's Date of Birth"
                value={childDob}
                onChange={(e) => setChildDob(e.target.value)}
              />
              <Input
                className="h-9 text-xs sm:col-span-2"
                type="tel"
                placeholder="Parent Telephone Number used for admission (e.g. 0241234567)"
                value={parentPhone}
                onChange={(e) => setParentPhone(e.target.value)}
              />
            </div>
          </div>
        )}

        {/* Verification Notice */}
        {(needsEmailVerification || (isSignedIn && !isEmailVerified)) && (
          <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200 space-y-2">
            <div className="flex items-start gap-2">
              <Mail className="h-4 w-4 shrink-0 mt-0.5 text-amber-700 dark:text-amber-400" />
              <div className="space-y-1">
                <div className="font-semibold">Confirm Your Email Address to Unlock Portal Access</div>
                <p className="leading-snug">
                  A verification email was sent to <span className="font-semibold">{signedInEmail || email}</span>. Open your inbox (and check Spam), click the confirmation link, then click <strong>I Have Verified — Continue</strong>.
                </p>
                <p className="text-[11px] leading-snug text-amber-900/90 dark:text-amber-300/90">
                  Note: If clicking the email link opens a <code className="font-mono">localhost:3000</code> page, Supabase has already confirmed your email — return to this tab and click <strong>I Have Verified — Continue</strong> or <strong>Back to Sign In</strong>.
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {onCheckVerification && (
                <Button type="button" size="sm" disabled={loading} onClick={onCheckVerification}>
                  {loading ? 'Checking...' : 'I Have Verified — Continue'}
                </Button>
              )}
              {onResendVerification && (
                <Button type="button" variant="outline" size="sm" disabled={loading} onClick={onResendVerification}>
                  Resend Verification Email
                </Button>
              )}
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={loading}
                onClick={() => {
                  setEmailMode('signin');
                  onSwitchToSignIn?.();
                }}
              >
                Back to Sign In
              </Button>
              {onSwitchAccount && (
                <Button type="button" variant="ghost" size="sm" disabled={loading} onClick={onSwitchAccount}>
                  <LogOut className="h-3.5 w-3.5" />
                  Use Different Account
                </Button>
              )}
            </div>
          </div>
        )}

        {/* Active Verified Session OR Email/Password Form */}
        {readyVerifiedSession ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50/60 px-3.5 py-2.5 text-xs dark:border-emerald-900 dark:bg-emerald-950/30">
            <div className="text-slate-800 dark:text-slate-200">
              Signed in as <strong className="font-semibold">{signedInEmail}</strong>
            </div>
            {onSwitchAccount && (
              <Button type="button" variant="outline" size="sm" onClick={onSwitchAccount}>
                <LogOut className="h-3.5 w-3.5" />
                Switch Account
              </Button>
            )}
          </div>
        ) : !needsEmailVerification && !(isSignedIn && !isEmailVerified) ? (
          <div className="rounded-xl border border-slate-200 p-3 dark:border-slate-800 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 pb-1.5">
              <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                {registrationMode
                  ? 'Account Credentials (For School Registration)'
                  : `3. Account Credentials (${hasValidInvite ? `${inviteMeta?.role || selectedRole} Link` : 'CEO of EduGap'})`}
              </span>
              <div className="flex items-center gap-3 text-xs">
                <button
                  type="button"
                  onClick={() => setEmailMode('signin')}
                  className={`font-semibold cursor-pointer ${
                    emailMode === 'signin'
                      ? 'text-emerald-800 dark:text-emerald-400 underline underline-offset-4'
                      : 'text-slate-500 hover:text-slate-800 dark:text-slate-400'
                  }`}
                >
                  Sign In
                </button>
                {allowCreateAccount && (
                  <button
                    type="button"
                    onClick={() => setEmailMode('signup')}
                    className={`font-semibold cursor-pointer ${
                      emailMode === 'signup'
                        ? 'text-emerald-800 dark:text-emerald-400 underline underline-offset-4'
                        : 'text-slate-500 hover:text-slate-800 dark:text-slate-400'
                    }`}
                  >
                    Create Account
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setEmailMode('reset')}
                  className={`font-semibold cursor-pointer ${
                    emailMode === 'reset'
                      ? 'text-emerald-800 dark:text-emerald-400 underline underline-offset-4'
                      : 'text-slate-500 hover:text-slate-800 dark:text-slate-400'
                  }`}
                >
                  Reset Password
                </button>
              </div>
            </div>

            {registrationMode && emailMode === 'signup' ? (
              <div className="space-y-3">
                <SecurityAgreementConsent
                  title={DEFAULT_SECURITY_AGREEMENT_TITLE}
                  text={DEFAULT_SECURITY_AGREEMENT_TEXT}
                  hasRead={agreementRead}
                  accepted={agreementAccepted}
                  onMarkReadAndAccept={() => {
                    setAgreementRead(true);
                    setAgreementAccepted(true);
                    setOtpLocalError('');
                  }}
                  onToggleAccept={(checked) => setAgreementAccepted(checked)}
                />

                <div
                  className={`rounded-xl border p-3 space-y-2.5 transition-opacity ${
                    agreementRead && agreementAccepted
                      ? 'border-slate-200 dark:border-slate-800 opacity-100'
                      : 'border-slate-200/70 dark:border-slate-800/70 opacity-55'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-xs font-semibold text-slate-800 dark:text-slate-200">
                    <span className="flex items-center gap-1.5">
                      <Smartphone className="h-3.5 w-3.5 text-emerald-700 dark:text-emerald-400" />
                      <span>Step 2: Account Details &amp; SMS OTP Verification</span>
                    </span>
                    {!agreementAccepted && (
                      <span className="text-[11px] font-normal text-amber-700 dark:text-amber-400">
                        Accept agreement above to unlock
                      </span>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <Input
                      className="h-9 text-xs sm:col-span-2"
                      placeholder="Full Name (e.g. Kwame Mensah)"
                      value={fullName}
                      disabled={!agreementAccepted || otpSent || otpBusy}
                      onChange={(e) => setFullName(e.target.value)}
                    />
                    <Input
                      className="h-9 text-xs"
                      type="email"
                      placeholder="Email address (for portal login)"
                      value={email}
                      disabled={!agreementAccepted || otpSent || otpBusy}
                      onChange={(e) => setEmail(e.target.value)}
                    />
                    <Input
                      className="h-9 text-xs"
                      type="tel"
                      placeholder="Mobile Phone for SMS OTP (e.g. 0556804408)"
                      value={signupPhone}
                      disabled={!agreementAccepted || otpSent || otpBusy}
                      onChange={(e) => setSignupPhone(e.target.value)}
                    />
                    <Input
                      className="h-9 text-xs sm:col-span-2"
                      type="password"
                      placeholder="Create password (min 6 characters)"
                      value={password}
                      disabled={!agreementAccepted || otpSent || otpBusy}
                      onChange={(e) => setPassword(e.target.value)}
                    />
                  </div>

                  {!otpSent ? (
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <span className="text-[11px] text-slate-500">
                        We will send a 6-digit verification code via SMS — no email confirmation needed.
                      </span>
                      <Button
                        type="button"
                        size="sm"
                        disabled={!agreementRead || !agreementAccepted || otpBusy || !isSupabaseConfigured}
                        onClick={handleSendOtp}
                      >
                        <Smartphone className="h-3.5 w-3.5" />
                        {otpBusy ? 'Sending OTP...' : 'Send SMS Verification Code'}
                      </Button>
                    </div>
                  ) : (
                    <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 p-3 space-y-2.5 dark:border-emerald-900 dark:bg-emerald-950/30">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-emerald-950 dark:text-emerald-200">
                          Step 3: Enter 6-Digit Code Sent to {otpMaskedPhone || signupPhone}
                        </span>
                        <button
                          type="button"
                          disabled={otpBusy}
                          onClick={() => {
                            setOtpSent(false);
                            setOtpCode('');
                            setOtpLocalError('');
                            setOtpLocalNotice('');
                          }}
                          className="text-[11px] font-semibold text-slate-600 hover:underline dark:text-slate-300 cursor-pointer"
                        >
                          Edit Details
                        </button>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <Input
                          className="h-10 w-44 text-center font-mono text-base tracking-[0.35em]"
                          inputMode="numeric"
                          maxLength={6}
                          placeholder="000000"
                          value={otpCode}
                          disabled={otpBusy}
                          onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                        />
                        <Button
                          type="button"
                          size="sm"
                          disabled={otpBusy || otpCode.replace(/\D/g, '').length !== 6}
                          onClick={handleVerifyOtpAndSignup}
                        >
                          {otpBusy ? 'Verifying...' : 'Verify Code & Create Account'}
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={otpBusy || otpCooldown > 0}
                          onClick={handleSendOtp}
                        >
                          {otpCooldown > 0 ? `Resend in ${otpCooldown}s` : 'Resend Code'}
                        </Button>
                      </div>
                    </div>
                  )}
                </div>

                {otpLocalNotice && (
                  <div
                    className={`rounded-lg border px-3.5 py-2 text-xs flex items-start gap-2 ${
                      otpSandboxWarn
                        ? 'border-amber-300 bg-amber-50 text-amber-950 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200'
                        : 'border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200'
                    }`}
                  >
                    <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5 text-emerald-600 dark:text-emerald-400" />
                    <div className="leading-relaxed">{otpLocalNotice}</div>
                  </div>
                )}

                {otpLocalError && (
                  <div className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2 text-xs text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300 flex items-start gap-2">
                    <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-red-600 dark:text-red-400" />
                    <div className="leading-relaxed">{otpLocalError}</div>
                  </div>
                )}
              </div>
            ) : emailMode === 'reset' ? (
              <PasswordResetPanel
                compact
                accent="emerald"
                email={email}
                onEmailChange={setEmail}
                onSendEmailReset={async (cleanEmail) => {
                  if (!isSupabaseConfigured) {
                    throw new Error('Authentication is not configured on this deployment yet.');
                  }
                  const redirectTo =
                    typeof window !== 'undefined'
                      ? `${window.location.origin}/?auth_action=reset_password`
                      : undefined;
                  const { error } = await supabase.auth.resetPasswordForEmail(cleanEmail, { redirectTo });
                  if (error) throw error;
                }}
                onBackToSignIn={() => setEmailMode('signin')}
              />
            ) : (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {emailMode === 'signup' && allowCreateAccount && (
                    <Input
                      className="h-9 text-xs sm:col-span-2"
                      placeholder="Full Name (e.g. Kwame Mensah)"
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                    />
                  )}
                  <Input
                    className="h-9 text-xs"
                    type="email"
                    placeholder="Email address (e.g. name@school.edu.gh)"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                  />
                  <Input
                    className="h-9 text-xs"
                    type="password"
                    placeholder={
                      emailMode === 'signup'
                        ? 'Create password (min 6 chars)'
                        : hasValidInvite
                          ? 'Temporary or personal password'
                          : 'Password'
                    }
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                  />
                </div>
                {emailMode === 'signup' && allowCreateAccount && (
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
              </>
            )}

            {emailMode !== 'reset' && (
              <p className="text-[11px] leading-snug text-slate-500 dark:text-slate-400">
                {registrationMode
                  ? emailMode === 'signup'
                    ? 'After verifying your phone with SMS OTP, the school registration form opens automatically. Once approved, we SMS your school’s unique portal link (/school/<school-name>).'
                    : 'Already signed up? Sign in with your email and password to continue to the school registration form.'
                  : hasValidInvite
                    ? emailMode === 'signin'
                      ? 'Enter your Email and the Temporary Password sent via SMS/Email (or your existing password) to sign in and activate your portal immediately. Switch to "Create Account" only if no password was provided.'
                      : 'Read and accept the Privacy Policy, create your portal password, and confirm your email address.'
                    : !hasValidInvite && ownerAccountExists
                      ? 'Single-CEO protection is active. Only the registered CEO of EduGap can sign in directly; all school portals require a personal Email/SMS link.'
                      : 'Verified portal sign-in with strict school and role isolation.'}
              </p>
            )}
          </div>
        ) : null}

        {authNotice && (
          <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200 flex items-start gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5 text-emerald-600 dark:text-emerald-400" />
            <div className="leading-relaxed">{authNotice}</div>
          </div>
        )}

        {authError && (
          <div className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2 text-xs text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300 flex items-start gap-2">
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-red-600 dark:text-red-400" />
            <div className="leading-relaxed">{authError}</div>
          </div>
        )}

        {/* Action Buttons */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
          <div className="flex flex-wrap items-center gap-2">
            <div className="text-[11px] text-slate-500">
              {registrationMode
                ? 'After verification, the school registration form opens automatically.'
                : hasValidInvite
                  ? 'Link-authenticated school portal session.'
                  : 'Single-owner sign-in; schools & parents use their Email/SMS links.'}
            </div>
            {onOpenPatronageInquiry && (
              <button
                type="button"
                onClick={onOpenPatronageInquiry}
                className="text-[11px] font-semibold text-emerald-800 hover:underline dark:text-emerald-400 cursor-pointer"
              >
                Want EDUGAP for your school? Request Setup / Quote
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            <Button type="button" variant="outline" size="sm" onClick={onClose}>
              Cancel
            </Button>
            {!needsEmailVerification &&
              !(isSignedIn && !isEmailVerified) &&
              emailMode !== 'reset' &&
              !(registrationMode && emailMode === 'signup' && !readyVerifiedSession) && (
                <Button
                  type="button"
                  size="sm"
                  disabled={loading || !canSubmit || Boolean(hasValidInvite && inviteMeta?.subscriptionExpired)}
                  onClick={() => triggerSubmit(primaryIntent)}
                >
                  {getPrimaryLabel()}
                </Button>
              )}
          </div>
        </div>
      </div>
    </Modal>
  );
};
