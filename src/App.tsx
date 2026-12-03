import React, { useEffect, useState } from 'react';
import {
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  type User,
} from 'firebase/auth';
import { auth, googleProvider, testFirestoreConnection } from './lib/firebase';
import {
  claimPortalInvite,
  DEFAULT_PLATFORM_PRICING_RULES,
  DEFAULT_SUBSCRIPTION_PLANS,
  extractInviteCode,
  getPlatformConfig,
  getSchoolById,
  getSchoolMemberProfile,
  listAllSchoolsForAdmin,
  listOwnedSchools,
  SUPER_ADMIN_EMAIL,
  syncUserProfile,
} from './services/edugapService';
import type {
  ModuleKey,
  PlatformPricingRules,
  School,
  SchoolMember,
  SubscriptionPlanConfig,
  SubscriptionPlanId,
  UserProfile,
} from './types/edugap';
import { AppErrorBoundary, Button, Card, OfflineIndicator } from './components/ui/Primitives';
import { LandingPage } from './components/LandingPage';
import { OnboardingWizard } from './components/OnboardingWizard';
import { SuperAdminPortal } from './components/SuperAdminPortal';
import { SchoolWorkspace } from './components/SchoolWorkspace';
import {
  PortalAuthModal,
  type PortalAuthSubmitOpts,
  type PortalLoginRole,
} from './components/PortalAuthModal';

type AppView = 'landing' | 'onboarding' | 'super_admin' | 'school_workspace';

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [activeMember, setActiveMember] = useState<SchoolMember | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [view, setView] = useState<AppView>('landing');
  const [darkMode, setDarkMode] = useState(false);

  const [plans, setPlans] = useState<SubscriptionPlanConfig[]>(DEFAULT_SUBSCRIPTION_PLANS);
  const [pricingRules, setPricingRules] = useState<PlatformPricingRules>(DEFAULT_PLATFORM_PRICING_RULES);
  const [announcements, setAnnouncements] = useState<{ id: string; title: string; body: string; createdAt: string }[]>([]);
  const [defaultTrialDays, setDefaultTrialDays] = useState(14);
  const [preselectedPlan, setPreselectedPlan] = useState<SubscriptionPlanId>('STANDARD');
  const [preselectedModules, setPreselectedModules] = useState<ModuleKey[] | undefined>(undefined);
  const [preselectedStudents, setPreselectedStudents] = useState<number | undefined>(undefined);

  const [accessibleSchools, setAccessibleSchools] = useState<School[]>([]);
  const [activeSchool, setActiveSchool] = useState<School | null>(null);
  const [authError, setAuthError] = useState('');

  // Portal Auth Modal & URL invite token state
  const [pendingInviteId, setPendingInviteId] = useState('');
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authModalRole, setAuthModalRole] = useState<PortalLoginRole>('Parent');
  const [authModalLoading, setAuthModalLoading] = useState(false);
  const [authModalError, setAuthModalError] = useState('');
  const [authModalNotice, setAuthModalNotice] = useState('');
  const [needsEmailVerification, setNeedsEmailVerification] = useState(false);
  const [pendingPostVerifyOpts, setPendingPostVerifyOpts] = useState<Pick<
    PortalAuthSubmitOpts,
    'selectedRole' | 'inviteCode' | 'intent'
  > | null>(null);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
  }, [darkMode]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const inv = params.get('invite');
    const roleParam = params.get('role');
    if (inv) {
      const cleaned = extractInviteCode(inv);
      if (cleaned) {
        setPendingInviteId(cleaned);
        setAuthModalOpen(true);
      }
    }
    if (roleParam === 'Teacher' || roleParam === 'Parent' || roleParam === 'Student' || roleParam === 'School Administrator') {
      setAuthModalRole(roleParam);
      if (!inv) {
        setAuthModalOpen(true);
      }
    }
  }, []);

  const loadPlatform = async () => {
    const cfg = await getPlatformConfig();
    setPlans(cfg.plans);
    setPricingRules(cfg.pricingRules);
    setAnnouncements(cfg.announcements);
    setDefaultTrialDays(cfg.defaultTrialDays);
  };

  useEffect(() => {
    testFirestoreConnection();
    loadPlatform();
  }, []);

  const hydrateUserSession = async (fbUser: User, preferredSchoolId?: string) => {
    const userProf = await syncUserProfile({
      uid: fbUser.uid,
      email: fbUser.email || '',
      displayName: fbUser.displayName || '',
    });
    setProfile(userProf);

    const isSuper =
      (fbUser.email || '').toLowerCase() === SUPER_ADMIN_EMAIL.toLowerCase() ||
      userProf.role === 'Platform Super Admin';

    let schoolsList: School[] = [];
    if (isSuper) {
      schoolsList = await listAllSchoolsForAdmin();
    } else {
      schoolsList = await listOwnedSchools(fbUser.uid);
      if (userProf.schoolId && userProf.schoolId !== 'platform' && !schoolsList.some((s) => s.id === userProf.schoolId)) {
        const bound = await getSchoolById(userProf.schoolId);
        if (bound) schoolsList.push(bound);
      }
    }
    setAccessibleSchools(schoolsList);

    let chosenSchool: School | null = null;
    if (preferredSchoolId) {
      chosenSchool = schoolsList.find((s) => s.id === preferredSchoolId) || null;
    }
    if (!chosenSchool && userProf.schoolId && userProf.schoolId !== 'platform') {
      chosenSchool = schoolsList.find((s) => s.id === userProf.schoolId) || null;
    }
    if (!chosenSchool && schoolsList.length > 0) {
      chosenSchool = schoolsList[0];
    }

    if (chosenSchool) {
      setActiveSchool(chosenSchool);
      const mem = await getSchoolMemberProfile(chosenSchool.id, fbUser.uid);
      setActiveMember(mem);
      return { isSuper, schoolsList, userProf, chosenSchool, member: mem };
    } else {
      setActiveMember(null);
      return { isSuper, schoolsList, userProf, chosenSchool: null, member: null };
    }
  };

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (fbUser) => {
      setUser(fbUser);
      if (fbUser && fbUser.emailVerified) {
        setNeedsEmailVerification(false);
        try {
          await hydrateUserSession(fbUser);
        } catch (err) {
          console.error(err);
        }
      } else if (fbUser && !fbUser.emailVerified) {
        setProfile(null);
        setActiveMember(null);
        setAccessibleSchools([]);
        setActiveSchool(null);
        setNeedsEmailVerification(true);
        setView('landing');
      } else {
        setProfile(null);
        setActiveMember(null);
        setAccessibleSchools([]);
        setActiveSchool(null);
        setNeedsEmailVerification(false);
        setView('landing');
      }
      setAuthReady(true);
    });
    return () => unsub();
  }, []);

  useEffect(() => {
    if (!user || !activeSchool) {
      setActiveMember(null);
      return;
    }
    let cancelled = false;
    getSchoolMemberProfile(activeSchool.id, user.uid).then((mem) => {
      if (!cancelled) setActiveMember(mem);
    });
    return () => {
      cancelled = true;
    };
  }, [user?.uid, activeSchool?.id]);

  const handleOpenAuthModal = (role?: PortalLoginRole) => {
    setAuthError('');
    setAuthModalError('');
    setAuthModalNotice('');
    if (role) {
      setAuthModalRole(role);
    } else if (profile?.role === 'Teacher' || profile?.role === 'Class Teacher') {
      setAuthModalRole('Teacher');
    } else if (profile?.role === 'Student') {
      setAuthModalRole('Student');
    } else if (profile?.role === 'School Administrator' || profile?.role === 'Platform Super Admin') {
      setAuthModalRole('School Administrator');
    } else {
      setAuthModalRole('Parent');
    }
    setAuthModalOpen(true);
  };

  const formatFirebaseAuthError = (err: unknown): string => {
    const code = (err as { code?: string })?.code || '';
    const rawMsg = err instanceof Error ? err.message : 'Sign-in or invite verification failed.';
    const host = typeof window !== 'undefined' ? window.location.hostname : '';
    if (code === 'auth/unauthorized-domain' || rawMsg.includes('auth/unauthorized-domain')) {
      return `Google Sign-In is not authorized for "${host || 'this domain'}" yet. Use the Email & Password tab above to sign in immediately, or add "vercel.app" (or "${host || 'your domain'}") under Firebase Console → Authentication → Settings → Authorized domains (Project: gen-lang-client-0768924667).`;
    }
    if (code === 'auth/popup-blocked' || rawMsg.includes('auth/popup-blocked')) {
      return 'Your browser blocked the Google sign-in popup window. Allow popups for this site or switch to Email & Password above.';
    }
    if (code === 'auth/popup-closed-by-user' || rawMsg.includes('auth/popup-closed-by-user')) {
      return 'Sign-in popup was closed before completing Google verification. Try again or use Email & Password.';
    }
    if (
      code === 'auth/invalid-credential' ||
      code === 'auth/wrong-password' ||
      code === 'auth/user-not-found'
    ) {
      return 'Incorrect email or password. Use "Create Account" if you are new, or "Set / Reset Password" if you previously signed in with Google.';
    }
    if (code === 'auth/email-already-in-use') {
      return 'An account with this email already exists. Switch to "Sign In" or use "Set / Reset Password".';
    }
    if (code === 'auth/weak-password') {
      return 'Password must be at least 6 characters long.';
    }
    if (code === 'auth/invalid-email') {
      return 'Please enter a valid email address.';
    }
    if (code === 'auth/too-many-requests') {
      return 'Too many attempts detected. Please wait a minute before trying again.';
    }
    return rawMsg;
  };

  const completeVerifiedPortalEntry = async (
    fbUser: User,
    opts: Pick<PortalAuthSubmitOpts, 'selectedRole' | 'inviteCode' | 'intent'>
  ) => {
    if (opts.intent === 'register_school') {
      await hydrateUserSession(fbUser);
      setAuthModalOpen(false);
      setView('onboarding');
      return;
    }

    if (opts.intent === 'claim_invite' && opts.inviteCode) {
      const cleanCode = extractInviteCode(opts.inviteCode);
      await syncUserProfile({
        uid: fbUser.uid,
        email: fbUser.email || '',
        displayName: fbUser.displayName || '',
      });
      const claimed = await claimPortalInvite({
        inviteId: cleanCode,
        uid: fbUser.uid,
        email: fbUser.email || '',
        displayName: fbUser.displayName || fbUser.email?.split('@')[0] || 'Portal User',
      });

      setPendingInviteId('');
      if (typeof window !== 'undefined' && window.location.search.includes('invite=')) {
        window.history.replaceState({}, document.title, window.location.pathname);
      }

      await hydrateUserSession(fbUser, claimed.invite.schoolId);
      if (claimed.school) {
        setActiveSchool(claimed.school);
      }
      setActiveMember(claimed.member);
      setAuthModalOpen(false);
      setView('school_workspace');
      return;
    }

    const session = await hydrateUserSession(fbUser);
    if (session.isSuper && opts.selectedRole === 'School Administrator') {
      setAuthModalOpen(false);
      setView(session.schoolsList.length > 0 && session.chosenSchool ? 'school_workspace' : 'super_admin');
      return;
    }

    if (session.schoolsList.length > 0 && session.chosenSchool) {
      setActiveSchool(session.chosenSchool);
      setAuthModalOpen(false);
      setView('school_workspace');
      return;
    }

    if (opts.selectedRole === 'School Administrator') {
      setAuthModalOpen(false);
      setView('onboarding');
      return;
    }

    setAuthModalError(
      `No active ${opts.selectedRole} portal membership was found for ${fbUser.email}. Ask your School Administrator to issue your portal sign-up link or paste your invite code above (Parents automatically receive an SMS sign-up link upon student registration).`
    );
  };

  const handlePortalAuthenticate = async (opts: PortalAuthSubmitOpts) => {
    setAuthModalError('');
    setAuthModalNotice('');
    setAuthError('');
    setAuthModalLoading(true);
    try {
      let fbUser = auth.currentUser;

      if (fbUser && fbUser.emailVerified) {
        await completeVerifiedPortalEntry(fbUser, opts);
        return;
      }

      if (opts.authMethod === 'email') {
        const cleanEmail = (opts.email || '').trim();
        if (!cleanEmail) {
          setAuthModalError('Please enter your email address.');
          return;
        }
        if (opts.emailMode === 'reset') {
          await sendPasswordResetEmail(auth, cleanEmail);
          setAuthModalNotice(
            `Password setup/reset email sent to ${cleanEmail}. Check your inbox (and Spam), set your password, then sign in.`
          );
          return;
        }
        if (!opts.password || opts.password.length < 6) {
          setAuthModalError('Please enter a password of at least 6 characters.');
          return;
        }

        if (opts.emailMode === 'signup') {
          const cred = await createUserWithEmailAndPassword(auth, cleanEmail, opts.password);
          if (opts.fullName?.trim()) {
            await updateProfile(cred.user, { displayName: opts.fullName.trim() });
          }
          await sendEmailVerification(cred.user);
          setPendingPostVerifyOpts({
            selectedRole: opts.selectedRole,
            inviteCode: opts.inviteCode,
            intent: opts.intent,
          });
          setNeedsEmailVerification(true);
          setAuthModalNotice(`Verification email sent to ${cleanEmail}.`);
          return;
        }

        const cred = await signInWithEmailAndPassword(auth, cleanEmail, opts.password);
        fbUser = cred.user;
        if (!fbUser.emailVerified) {
          await sendEmailVerification(fbUser);
          setPendingPostVerifyOpts({
            selectedRole: opts.selectedRole,
            inviteCode: opts.inviteCode,
            intent: opts.intent,
          });
          setNeedsEmailVerification(true);
          setAuthModalNotice(`Verification link re-sent to ${cleanEmail}. Please verify before continuing.`);
          return;
        }
      } else {
        const cred = await signInWithPopup(auth, googleProvider);
        fbUser = cred.user;
      }

      if (fbUser) {
        await completeVerifiedPortalEntry(fbUser, opts);
      }
    } catch (err) {
      setAuthModalError(formatFirebaseAuthError(err));
    } finally {
      setAuthModalLoading(false);
    }
  };

  const handleCheckEmailVerification = async () => {
    const current = auth.currentUser;
    if (!current) {
      setNeedsEmailVerification(false);
      return;
    }
    setAuthModalError('');
    setAuthModalNotice('');
    setAuthModalLoading(true);
    try {
      await current.reload();
      await current.getIdToken(true);
      const refreshed = auth.currentUser;
      setUser(refreshed);
      if (!refreshed?.emailVerified) {
        setAuthModalError(
          'Your email is not verified yet. Please click the verification link in your inbox (check Spam if needed), then click "I Have Verified — Continue".'
        );
        return;
      }
      setNeedsEmailVerification(false);
      const targetOpts = pendingPostVerifyOpts || {
        selectedRole: authModalRole,
        inviteCode: pendingInviteId || undefined,
        intent: pendingInviteId ? 'claim_invite' : 'signin',
      };
      setPendingPostVerifyOpts(null);
      await completeVerifiedPortalEntry(refreshed, targetOpts);
    } catch (err) {
      setAuthModalError(formatFirebaseAuthError(err));
    } finally {
      setAuthModalLoading(false);
    }
  };

  const handleResendEmailVerification = async () => {
    const current = auth.currentUser;
    if (!current) return;
    setAuthModalError('');
    setAuthModalNotice('');
    setAuthModalLoading(true);
    try {
      await sendEmailVerification(current);
      setAuthModalNotice(`Verification link re-sent to ${current.email}.`);
    } catch (err) {
      setAuthModalError(formatFirebaseAuthError(err));
    } finally {
      setAuthModalLoading(false);
    }
  };

  const handleEnterWorkspace = () => {
    if (!user || !user.emailVerified) {
      handleOpenAuthModal();
      return;
    }
    const isSuper =
      (user?.email || '').toLowerCase() === SUPER_ADMIN_EMAIL.toLowerCase() ||
      profile?.role === 'Platform Super Admin';
    if (isSuper && !activeSchool) {
      setView('super_admin');
    } else if (activeSchool) {
      setView('school_workspace');
    } else {
      handleOpenAuthModal();
    }
  };

  const handleSignOut = async () => {
    await signOut(auth);
    setActiveMember(null);
    setNeedsEmailVerification(false);
    setPendingPostVerifyOpts(null);
    setView('landing');
  };

  const isSuperAdmin =
    Boolean(user && user.emailVerified) &&
    ((user?.email || '').toLowerCase() === SUPER_ADMIN_EMAIL.toLowerCase() ||
      profile?.role === 'Platform Super Admin');

  const resolvedMemberRole = isSuperAdmin
    ? 'Platform Super Admin'
    : activeMember?.role ||
      (activeSchool && user && activeSchool.ownerUid === user.uid
        ? 'School Administrator'
        : profile?.role && profile.role !== 'Unassigned'
          ? profile.role
          : 'School Administrator');

  const resolvedLinkedStudentIds = activeMember?.linkedStudentIds || profile?.linkedStudentIds || [];
  const resolvedEmployeeId = activeMember?.employeeId || profile?.employeeId || '';

  if (!authReady) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950 text-sm text-slate-600 dark:text-slate-300">
        Initializing EDUGAP Workspace...
      </div>
    );
  }

  return (
    <AppErrorBoundary>
      {authError && (
        <div className="fixed top-4 right-4 z-50 max-w-sm rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800 shadow-lg">
          {authError}
        </div>
      )}

      {view === 'landing' && (
        <LandingPage
          plans={plans}
          pricingRules={pricingRules}
          isSignedIn={Boolean(user && user.emailVerified)}
          userEmail={user?.email}
          pendingInviteId={pendingInviteId}
          darkMode={darkMode}
          onToggleDark={() => setDarkMode(!darkMode)}
          onSignIn={handleOpenAuthModal}
          onEnterWorkspace={handleEnterWorkspace}
          onStartRegistration={(plan, opts) => {
            if (plan) setPreselectedPlan(plan);
            setPreselectedModules(opts?.modules);
            setPreselectedStudents(opts?.studentCount);
            if (user && user.emailVerified) {
              setView('onboarding');
            } else {
              handleOpenAuthModal('School Administrator');
            }
          }}
        />
      )}

      {view === 'onboarding' && user && (
        <OnboardingWizard
          ownerUid={user.uid}
          ownerEmail={user.email || ''}
          ownerName={user.displayName || user.email?.split('@')[0] || 'Administrator'}
          plans={plans}
          pricingRules={pricingRules}
          initialPlan={preselectedPlan}
          initialModules={preselectedModules}
          initialStudentCount={preselectedStudents}
          onCancel={() => setView(activeSchool ? 'school_workspace' : isSuperAdmin ? 'super_admin' : 'landing')}
          onComplete={(newSchool) => {
            setAccessibleSchools((prev) => [newSchool, ...prev]);
            setActiveSchool(newSchool);
            setView('school_workspace');
          }}
        />
      )}

      {view === 'super_admin' && user && isSuperAdmin && (
        <div className="min-h-screen bg-slate-50 dark:bg-slate-950">
          <header className="border-b border-slate-200 bg-white px-6 py-3.5 dark:border-slate-800 dark:bg-slate-900">
            <div className="mx-auto flex max-w-7xl items-center justify-between gap-4">
              <div className="flex items-center gap-4">
                <button
                  type="button"
                  onClick={() => setView('landing')}
                  className="font-display text-lg font-extrabold text-emerald-900 dark:text-emerald-400 cursor-pointer"
                >
                  EDUGAP
                </button>
                <span className="text-xs text-slate-500">Super Admin Portal · {user.email}</span>
              </div>
              <div className="flex items-center gap-2">
                {activeSchool && (
                  <Button size="sm" variant="outline" onClick={() => setView('school_workspace')}>
                    Open {activeSchool.schoolCode}
                  </Button>
                )}
                <Button size="sm" variant="outline" onClick={() => setDarkMode(!darkMode)}>
                  {darkMode ? 'Light' : 'Dark'}
                </Button>
                <Button size="sm" variant="ghost" onClick={handleSignOut}>
                  Sign Out
                </Button>
              </div>
            </div>
          </header>
          <SuperAdminPortal
            plans={plans}
            pricingRules={pricingRules}
            announcements={announcements}
            defaultTrialDays={defaultTrialDays}
            actorUid={user.uid}
            onRefreshConfig={loadPlatform}
            onOpenSchool={(school) => {
              setActiveSchool(school);
              setView('school_workspace');
            }}
            onRegisterNewSchool={() => setView('onboarding')}
          />
        </div>
      )}

      {view === 'school_workspace' && user && activeSchool && (
        <SchoolWorkspace
          school={activeSchool}
          allAccessibleSchools={accessibleSchools}
          isSuperAdmin={isSuperAdmin}
          memberRole={resolvedMemberRole}
          linkedStudentIds={resolvedLinkedStudentIds}
          linkedEmployeeId={resolvedEmployeeId}
          actorUid={user.uid}
          actorEmail={user.email || ''}
          darkMode={darkMode}
          onToggleDark={() => setDarkMode(!darkMode)}
          onSwitchSchool={(sch) => setActiveSchool(sch)}
          onOpenSuperAdmin={() => setView('super_admin')}
          onRegisterNewSchool={() => setView('onboarding')}
          onSignOut={handleSignOut}
        />
      )}

      {view === 'school_workspace' && user && !activeSchool && (
        <div className="min-h-screen flex items-center justify-center p-6">
          <Card className="p-6 max-w-md text-center space-y-4">
            <h2 className="font-display text-lg font-bold">No School Tenant Selected</h2>
            <p className="text-xs text-slate-500">Register a new school tenant or activate an invite code to launch your EDUGAP workspace.</p>
            <div className="flex justify-center gap-2">
              <Button variant="outline" onClick={() => handleOpenAuthModal()}>Activate Invite</Button>
              <Button onClick={() => setView('onboarding')}>Register School</Button>
            </div>
          </Card>
        </div>
      )}

      <PortalAuthModal
        open={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
        initialRole={authModalRole}
        pendingInviteId={pendingInviteId}
        isSignedIn={Boolean(user)}
        isEmailVerified={Boolean(user?.emailVerified)}
        signedInEmail={user?.email}
        authError={authModalError}
        authNotice={authModalNotice}
        needsEmailVerification={needsEmailVerification}
        loading={authModalLoading}
        onAuthenticate={handlePortalAuthenticate}
        onCheckVerification={handleCheckEmailVerification}
        onResendVerification={handleResendEmailVerification}
        onSwitchAccount={async () => {
          setAuthModalError('');
          setAuthModalNotice('');
          await handleSignOut();
        }}
      />

      <OfflineIndicator />
    </AppErrorBoundary>
  );
}
