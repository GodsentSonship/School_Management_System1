import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  Building2,
  CheckCircle2,
  GraduationCap,
  KeyRound,
  LogOut,
  Mail,
  ShieldCheck,
  Users,
} from 'lucide-react';
import firebaseConfig from '../../firebase-applet-config.json';
import { Button, Input, Modal } from './ui/Primitives';

export type PortalLoginRole = 'School Administrator' | 'Teacher' | 'Parent' | 'Student';
export type AuthMethod = 'google' | 'email';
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
}

interface PortalAuthModalProps {
  open: boolean;
  onClose: () => void;
  initialRole?: PortalLoginRole;
  pendingInviteId?: string;
  isSignedIn: boolean;
  isEmailVerified?: boolean;
  signedInEmail?: string | null;
  authError?: string;
  authNotice?: string;
  needsEmailVerification?: boolean;
  loading?: boolean;
  onAuthenticate: (opts: PortalAuthSubmitOpts) => Promise<void>;
  onCheckVerification?: () => Promise<void>;
  onResendVerification?: () => Promise<void>;
  onSwitchAccount?: () => Promise<void>;
}

const ROLE_CARDS: {
  role: PortalLoginRole;
  title: string;
  desc: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  {
    role: 'Teacher',
    title: 'Teacher / Staff',
    desc: 'Access assigned classes, subjects & staff chat.',
    icon: BookOpen,
  },
  {
    role: 'Parent',
    title: 'Parent / Guardian',
    desc: 'View your own child(ren), fees, results & complaints.',
    icon: Users,
  },
  {
    role: 'Student',
    title: 'Student',
    desc: 'View timetable, learning materials, quizzes & grades.',
    icon: GraduationCap,
  },
  {
    role: 'School Administrator',
    title: 'School Administrator',
    desc: 'Configure portals, academics, fees & issue invites.',
    icon: ShieldCheck,
  },
];

function domainMatchesHost(expected: string, hostname: string): boolean {
  if (!expected || !hostname) return false;
  const escaped = expected.replace(/\./g, '\\.');
  const re = new RegExp(`^(.+\\.${escaped}|${escaped})$`, 'i');
  return re.test(hostname);
}

export const PortalAuthModal: React.FC<PortalAuthModalProps> = ({
  open,
  onClose,
  initialRole = 'Parent',
  pendingInviteId = '',
  isSignedIn,
  isEmailVerified = false,
  signedInEmail,
  authError,
  authNotice,
  needsEmailVerification = false,
  loading = false,
  onAuthenticate,
  onCheckVerification,
  onResendVerification,
  onSwitchAccount,
}) => {
  const [selectedRole, setSelectedRole] = useState<PortalLoginRole>(initialRole);
  const [inviteInput, setInviteInput] = useState(pendingInviteId);
  const [authMethod, setAuthMethod] = useState<AuthMethod>('email');
  const [emailMode, setEmailMode] = useState<EmailAuthMode>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [googleAuthorizedHere, setGoogleAuthorizedHere] = useState<boolean | null>(null);

  useEffect(() => {
    if (pendingInviteId) {
      setInviteInput(pendingInviteId);
    }
  }, [pendingInviteId]);

  useEffect(() => {
    setSelectedRole(initialRole);
  }, [initialRole]);

  useEffect(() => {
    if (!open || typeof window === 'undefined') return;
    const host = window.location.hostname;
    let active = true;
    fetch(`https://www.googleapis.com/identitytoolkit/v3/relyingparty/getProjectConfig?key=${firebaseConfig.apiKey}`)
      .then((res) => res.json())
      .then((data: { authorizedDomains?: string[] }) => {
        if (!active || !Array.isArray(data.authorizedDomains)) return;
        const ok = data.authorizedDomains.some((d) => domainMatchesHost(d, host));
        setGoogleAuthorizedHere(ok);
        setAuthMethod(ok ? 'google' : 'email');
      })
      .catch(() => {
        if (active) {
          setGoogleAuthorizedHere(null);
        }
      });
    return () => {
      active = false;
    };
  }, [open]);

  const hasInviteCode = Boolean(inviteInput.trim());
  const readyVerifiedSession = isSignedIn && isEmailVerified;
  const currentHost = typeof window !== 'undefined' ? window.location.hostname : '';

  const triggerSubmit = (intent: 'signin' | 'claim_invite' | 'register_school') => {
    onAuthenticate({
      selectedRole,
      inviteCode: inviteInput.trim() || undefined,
      intent,
      authMethod,
      emailMode,
      email: email.trim(),
      password,
      fullName: fullName.trim(),
    });
  };

  const primaryIntent: 'signin' | 'claim_invite' = hasInviteCode ? 'claim_invite' : 'signin';

  const getPrimaryLabel = () => {
    if (loading) return 'Verifying...';
    if (readyVerifiedSession) {
      return hasInviteCode ? `Activate ${selectedRole} Invite` : `Enter as ${selectedRole}`;
    }
    if (authMethod === 'google') {
      return hasInviteCode
        ? `Continue with Google & Activate Invite`
        : `Continue with Google (${selectedRole})`;
    }
    if (emailMode === 'reset') return 'Send Password Reset Email';
    if (emailMode === 'signup') return `Create Account & Continue`;
    return hasInviteCode ? `Sign In & Activate Invite` : `Sign In (${selectedRole})`;
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={pendingInviteId ? 'Complete Portal Sign-Up Invitation' : 'Sign In to EDUGAP School Portal'}
      subtitle="Select your portal role, activate an invite, or sign in with Email & Password / Google"
      maxWidth="max-w-2xl"
      compact
    >
      <div className="space-y-3">
        {pendingInviteId && (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs text-emerald-950 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200 flex items-start gap-2.5">
            <CheckCircle2 className="h-4 w-4 text-emerald-700 dark:text-emerald-400 shrink-0 mt-0.5" />
            <div>
              <span className="font-semibold">Portal Invitation Detected:</span>{' '}
              <span className="font-mono font-bold">{pendingInviteId}</span> — sign in below to open your portal.
            </div>
          </div>
        )}

        {/* Role Selector */}
        <div>
          <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
            1. Choose Your Portal Role
          </label>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {ROLE_CARDS.map((item) => {
              const active = selectedRole === item.role;
              return (
                <button
                  key={item.role}
                  type="button"
                  onClick={() => setSelectedRole(item.role)}
                  className={`flex items-start gap-2.5 rounded-xl border p-2.5 text-left transition-colors cursor-pointer ${
                    active
                      ? 'border-emerald-800 bg-emerald-50/70 dark:border-emerald-500 dark:bg-emerald-950/30'
                      : 'border-slate-200 hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800/40'
                  }`}
                >
                  <item.icon
                    className={`h-4 w-4 shrink-0 mt-0.5 ${
                      active ? 'text-emerald-800 dark:text-emerald-400' : 'text-slate-400'
                    }`}
                  />
                  <div>
                    <div className="text-sm font-semibold text-slate-950 dark:text-white leading-tight">{item.title}</div>
                    <p className="mt-0.5 text-[11px] leading-snug text-slate-500 dark:text-slate-400">{item.desc}</p>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Invitation Code / Link Box */}
        <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-2.5 dark:border-slate-800 dark:bg-slate-950/50 space-y-1.5">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-800 dark:text-slate-200">
            <KeyRound className="h-3.5 w-3.5 text-emerald-700 dark:text-emerald-400 shrink-0" />
            <span>2. Invite Code or SMS Link (Optional for Returning Users)</span>
          </div>
          <Input
            className="h-9 text-xs"
            placeholder="Paste invite link (https://.../?invite=inv_...) or Invite Code (e.g. inv_...)"
            value={inviteInput}
            onChange={(e) => setInviteInput(e.target.value)}
          />
        </div>

        {/* Verification Notice (for newly created Email/Password accounts) */}
        {(needsEmailVerification || (isSignedIn && !isEmailVerified)) && (
          <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200 space-y-2">
            <div className="flex items-start gap-2">
              <Mail className="h-4 w-4 shrink-0 mt-0.5 text-amber-700 dark:text-amber-400" />
              <div>
                <div className="font-semibold">Verify Your Email Address to Unlock Portal Access</div>
                <p className="mt-0.5 leading-snug">
                  A verification link was sent to <span className="font-semibold">{signedInEmail || email}</span>. Open your inbox (and check Spam), click the link, then click <strong>I Have Verified — Continue</strong>.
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
              {onSwitchAccount && (
                <Button type="button" variant="ghost" size="sm" disabled={loading} onClick={onSwitchAccount}>
                  <LogOut className="h-3.5 w-3.5" />
                  Use Different Account
                </Button>
              )}
            </div>
          </div>
        )}

        {/* Active Verified Session OR Sign-In Method Tabs */}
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
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                3. Account Verification Method
              </span>
              <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5 dark:border-slate-700 dark:bg-slate-800">
                <button
                  type="button"
                  onClick={() => setAuthMethod('email')}
                  className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                    authMethod === 'email'
                      ? 'bg-white text-emerald-900 shadow-xs dark:bg-slate-900 dark:text-emerald-400'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-300'
                  }`}
                >
                  Email & Password
                </button>
                <button
                  type="button"
                  onClick={() => setAuthMethod('google')}
                  className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                    authMethod === 'google'
                      ? 'bg-white text-emerald-900 shadow-xs dark:bg-slate-900 dark:text-emerald-400'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-300'
                  }`}
                >
                  Google Sign-In
                </button>
              </div>
            </div>

            {authMethod === 'email' ? (
              <div className="space-y-2">
                <div className="flex items-center gap-3 text-xs border-b border-slate-200 dark:border-slate-800 pb-1.5">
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
                  <button
                    type="button"
                    onClick={() => setEmailMode('reset')}
                    className={`font-semibold cursor-pointer ${
                      emailMode === 'reset'
                        ? 'text-emerald-800 dark:text-emerald-400 underline underline-offset-4'
                        : 'text-slate-500 hover:text-slate-800 dark:text-slate-400'
                    }`}
                  >
                    Set / Reset Password
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {emailMode === 'signup' && (
                    <Input
                      className="h-9 text-xs sm:col-span-2"
                      placeholder="Full Name (e.g. Kwame Mensah)"
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                    />
                  )}
                  <Input
                    className={`h-9 text-xs ${emailMode === 'reset' ? 'sm:col-span-2' : ''}`}
                    type="email"
                    placeholder="Email address (e.g. admin@school.edu.gh)"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                  />
                  {emailMode !== 'reset' && (
                    <Input
                      className="h-9 text-xs"
                      type="password"
                      placeholder={emailMode === 'signup' ? 'Create password (min 6 chars)' : 'Password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                    />
                  )}
                </div>
                <p className="text-[11px] leading-snug text-slate-500 dark:text-slate-400">
                  {emailMode === 'reset'
                    ? 'Enter your email to receive a password link (existing Google users can also set a password here to sign in on Vercel).'
                    : 'Works directly on Vercel, custom domains, and mobile without domain popups.'}
                </p>
              </div>
            ) : (
              <div className="text-[11px] leading-snug text-slate-500 dark:text-slate-400">
                {googleAuthorizedHere === false ? (
                  <span className="text-amber-700 dark:text-amber-300">
                    Domain <strong className="font-mono">{currentHost}</strong> is not yet listed under Firebase Console → Authentication → Settings → Authorized domains. Use <strong>Email & Password</strong> above right now, or add <strong className="font-mono">vercel.app</strong> / <strong className="font-mono">{currentHost}</strong> in Firebase Console to enable Google Sign-In.
                  </span>
                ) : (
                  'Click below to verify your Google account and open your portal.'
                )}
              </div>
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
          {selectedRole === 'School Administrator' && emailMode !== 'reset' ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={loading}
              onClick={() => triggerSubmit('register_school')}
            >
              <Building2 className="h-4 w-4" />
              Register New School Tenant
            </Button>
          ) : (
            <div className="text-[11px] text-slate-500">
              Verified authentication protects child &amp; school records.
            </div>
          )}

          <div className="flex items-center gap-2">
            <Button type="button" variant="outline" size="sm" onClick={onClose}>
              Cancel
            </Button>
            {!needsEmailVerification && !(isSignedIn && !isEmailVerified) && (
              <Button
                type="button"
                size="sm"
                disabled={loading}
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
