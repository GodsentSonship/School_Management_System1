import React, { useEffect, useState } from 'react';
import {
  BookOpen,
  Building2,
  CheckCircle2,
  GraduationCap,
  KeyRound,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { Button, Input, Modal } from './ui/Primitives';

export type PortalLoginRole = 'School Administrator' | 'Teacher' | 'Parent' | 'Student';

interface PortalAuthModalProps {
  open: boolean;
  onClose: () => void;
  initialRole?: PortalLoginRole;
  pendingInviteId?: string;
  isSignedIn: boolean;
  signedInEmail?: string | null;
  authError?: string;
  loading?: boolean;
  onAuthenticate: (opts: {
    selectedRole: PortalLoginRole;
    inviteCode?: string;
    intent: 'signin' | 'claim_invite' | 'register_school';
  }) => Promise<void>;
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
    desc: 'Sign in to classes & subjects assigned to you by your School Administrator.',
    icon: BookOpen,
  },
  {
    role: 'Parent',
    title: 'Parent / Guardian',
    desc: 'View only your own child(ren), results, fees & send complaints to Admin.',
    icon: Users,
  },
  {
    role: 'Student',
    title: 'Student',
    desc: 'Access your timetable, learning materials, quizzes, and published grades.',
    icon: GraduationCap,
  },
  {
    role: 'School Administrator',
    title: 'School Administrator',
    desc: 'Configure portals, approve academics/fees, and manage staff & parent invites.',
    icon: ShieldCheck,
  },
];

export const PortalAuthModal: React.FC<PortalAuthModalProps> = ({
  open,
  onClose,
  initialRole = 'Parent',
  pendingInviteId = '',
  isSignedIn,
  signedInEmail,
  authError,
  loading = false,
  onAuthenticate,
}) => {
  const [selectedRole, setSelectedRole] = useState<PortalLoginRole>(initialRole);
  const [inviteInput, setInviteInput] = useState(pendingInviteId);

  useEffect(() => {
    if (pendingInviteId) {
      setInviteInput(pendingInviteId);
    }
  }, [pendingInviteId]);

  useEffect(() => {
    setSelectedRole(initialRole);
  }, [initialRole]);

  const hasInviteCode = Boolean(inviteInput.trim());

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={pendingInviteId ? 'Complete Portal Sign-Up Invitation' : 'Sign In to EDUGAP School Portal'}
      subtitle="Select your portal role or activate an invitation link issued by your School Administrator"
      maxWidth="max-w-2xl"
    >
      <div className="space-y-5">
        {pendingInviteId && (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-xs text-emerald-950 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200 flex items-start gap-2.5">
            <CheckCircle2 className="h-4 w-4 text-emerald-700 dark:text-emerald-400 shrink-0 mt-0.5" />
            <div>
              <div className="font-semibold">Portal Invitation Detected</div>
              <p className="mt-0.5">
                Invite Token: <span className="font-mono font-bold">{pendingInviteId}</span>. Sign in with your Google account below to verify your identity and open your dedicated portal.
              </p>
            </div>
          </div>
        )}

        {authError && (
          <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">
            {authError}
          </div>
        )}

        {/* Role Selector */}
        <div>
          <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-2">
            1. Choose Your Portal Role
          </label>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {ROLE_CARDS.map((item) => {
              const active = selectedRole === item.role;
              return (
                <button
                  key={item.role}
                  type="button"
                  onClick={() => setSelectedRole(item.role)}
                  className={`flex items-start gap-3 rounded-xl border p-3.5 text-left transition-colors cursor-pointer ${
                    active
                      ? 'border-emerald-800 bg-emerald-50/70 dark:border-emerald-500 dark:bg-emerald-950/30'
                      : 'border-slate-200 hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800/40'
                  }`}
                >
                  <item.icon
                    className={`h-5 w-5 shrink-0 mt-0.5 ${
                      active ? 'text-emerald-800 dark:text-emerald-400' : 'text-slate-400'
                    }`}
                  />
                  <div>
                    <div className="text-sm font-semibold text-slate-950 dark:text-white">{item.title}</div>
                    <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">{item.desc}</p>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Invitation Code / Link Box */}
        <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-950/50 space-y-2.5">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-800 dark:text-slate-200">
            <KeyRound className="h-4 w-4 text-emerald-700 dark:text-emerald-400" />
            <span>2. New User Sign-Up? Paste Your Invite Code or SMS Link (Optional for Returning Users)</span>
          </div>
          <Input
            placeholder="Paste invite link (https://.../?invite=inv_...) or Invite Code (e.g. inv_...)"
            value={inviteInput}
            onChange={(e) => setInviteInput(e.target.value)}
          />
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            After a school is set up and has an assigned School Administrator, parents automatically receive a sign-up link via SMS upon student registration, and teachers/students receive invites from their School Administrator.
          </p>
        </div>

        {/* Action Buttons */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          {selectedRole === 'School Administrator' ? (
            <Button
              type="button"
              variant="outline"
              disabled={loading}
              onClick={() =>
                onAuthenticate({
                  selectedRole,
                  intent: 'register_school',
                })
              }
            >
              <Building2 className="h-4 w-4" />
              Register New School Tenant
            </Button>
          ) : (
            <div className="text-xs text-slate-500">
              {isSignedIn ? `Signed in as ${signedInEmail}` : 'Google verification protects child & school records.'}
            </div>
          )}

          <div className="flex items-center gap-2">
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button
              type="button"
              disabled={loading}
              onClick={() =>
                onAuthenticate({
                  selectedRole,
                  inviteCode: inviteInput.trim() || undefined,
                  intent: hasInviteCode ? 'claim_invite' : 'signin',
                })
              }
            >
              {loading
                ? 'Verifying...'
                : hasInviteCode
                  ? `Activate ${selectedRole} Invite`
                  : isSignedIn
                    ? `Enter as ${selectedRole}`
                    : `Continue with Google (${selectedRole})`}
            </Button>
          </div>
        </div>
      </div>
    </Modal>
  );
};
