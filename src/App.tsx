import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { User } from '@supabase/supabase-js';
import { AlertTriangle, Clock, KeyRound, LogOut, RefreshCw, ShieldAlert } from 'lucide-react';
import { buildApiUrl, isSupabaseConfigured, safeReadJsonOrNull, supabase, testSupabaseConnection } from './lib/supabase';
import {
  detectIsStandalone,
  readInstalledSchoolSlug,
  setActivePlatformManifest,
  setActiveSchoolManifest,
} from './hooks/usePWAInstall';
import { getSchoolExpiryIso, isSchoolPlanExpired } from './lib/subscription';
import { computeLogoVersion } from './lib/schoolIconGenerator';
import {
  checkOwnerInitAllowed,
  claimPortalInvite,
  DEFAULT_PLATFORM_PRICING_RULES,
  DEFAULT_SUBSCRIPTION_PLANS,
  extractInviteCode,
  getPlatformConfig,
  getPublicInviteMeta,
  getSchoolById,
  getSchoolMemberProfile,
  hydrateSupabaseSession,
  SUPER_ADMIN_EMAIL,
  syncUserProfile,
  verifyPlatformOwnerSession,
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
import { AppErrorBoundary, Button, Card, Input, Modal, OfflineIndicator, PWAInstallButton } from './components/ui/Primitives';
import { LandingPage } from './components/LandingPage';
import { OnboardingWizard } from './components/OnboardingWizard';
import { SuperAdminPortal } from './components/SuperAdminPortal';
import { SchoolWorkspace } from './components/SchoolWorkspace';
import { StaffJoinPage } from './components/StaffJoinPage';
import { OwnerLoginPage } from './components/OwnerLoginPage';
import { SchoolPortalLoginPage } from './components/SchoolPortalLoginPage';
import { PublicPayslipPage } from './components/PublicPayslipPage';
import {
  PortalAuthModal,
  type PortalAuthSubmitOpts,
  type PortalLoginRole,
} from './components/PortalAuthModal';
import {
  ReactivateSubscriptionModal,
  type ExpiredSchoolInfo,
} from './components/modals/ReactivateSubscriptionModal';

type AppView = 'landing' | 'onboarding' | 'super_admin' | 'school_workspace';

function parseJoinTokenFromPath(): string {
  if (typeof window === 'undefined') return '';
  const m = window.location.pathname.match(/^\/join-school\/([^/?#]+)/);
  return m ? decodeURIComponent(m[1]) : '';
}

function parseSchoolSlugFromPath(): string {
  if (typeof window === 'undefined') return '';
  const m = window.location.pathname.match(/^\/school\/([^/?#]+)/);
  return m ? decodeURIComponent(m[1]) : '';
}

function parseOwnerLoginFromPath(): boolean {
  if (typeof window === 'undefined') return false;
  return window.location.pathname === '/owner-login' || window.location.pathname === '/owner-login/';
}

function parsePayslipTokenFromPath(): string {
  if (typeof window === 'undefined') return '';
  const m = window.location.pathname.match(/^\/payslip\/([^/?#]+)/);
  return m ? decodeURIComponent(m[1]) : '';
}

function getUserDisplayName(sbUser: User | null): string {
  if (!sbUser) return '';
  return (
    (sbUser.user_metadata?.displayName as string | undefined) ||
    (sbUser.user_metadata?.full_name as string | undefined) ||
    sbUser.email?.split('@')[0] ||
    ''
  );
}

function isEmailConfirmed(sbUser: User | null): boolean {
  return Boolean(sbUser && sbUser.email_confirmed_at);
}

const OFFLINE_SESSION_PREFIX = 'edugap_offline_session_v1:';

interface OfflineSessionSnapshot {
  isSuper: boolean;
  isPlatformOwner?: boolean;
  platformRole?: string;
  platformPermissions?: string[];
  schoolsList: School[];
  userProf: UserProfile;
  chosenSchool: School | null;
  member: SchoolMember | null;
}

function saveOfflineSessionSnapshot(uid: string, snapshot: OfflineSessionSnapshot): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(`${OFFLINE_SESSION_PREFIX}${uid}`, JSON.stringify(snapshot));
  } catch {
    // Ignore storage quota errors
  }
}

function loadOfflineSessionSnapshot(uid: string): OfflineSessionSnapshot | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(`${OFFLINE_SESSION_PREFIX}${uid}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as OfflineSessionSnapshot;
    if (!parsed || !parsed.userProf || parsed.userProf.uid !== uid) return null;
    return parsed;
  } catch {
    return null;
  }
}

function clearOfflineSessionSnapshot(uid?: string): void {
  if (typeof window === 'undefined') return;
  try {
    if (uid) {
      window.localStorage.removeItem(`${OFFLINE_SESSION_PREFIX}${uid}`);
    }
  } catch {
    // Ignore
  }
}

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
  const [isPlatformOwnerSession, setIsPlatformOwnerSession] = useState(false);
  const [isPlatformStaffSession, setIsPlatformStaffSession] = useState(false);
  const [platformRoleLabel, setPlatformRoleLabel] = useState('');
  const [platformPermissions, setPlatformPermissions] = useState<string[]>([]);
  const [authError, setAuthError] = useState('');

  // Routing / invite / owner portal / password recovery state
  const [joinToken, setJoinToken] = useState<string>(parseJoinTokenFromPath);
  const [payslipToken, setPayslipToken] = useState<string>(parsePayslipTokenFromPath);
  const [schoolPortalSlug, setSchoolPortalSlug] = useState<string>(parseSchoolSlugFromPath);
  const [isOwnerRoute, setIsOwnerRoute] = useState<boolean>(parseOwnerLoginFromPath);
  const [activateAdminMode, setActivateAdminMode] = useState(false);
  const [pendingInviteId, setPendingInviteId] = useState('');
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authModalRegistrationMode, setAuthModalRegistrationMode] = useState(false);
  const [authModalRole, setAuthModalRole] = useState<PortalLoginRole>('Owner');
  const [authModalLoading, setAuthModalLoading] = useState(false);
  const [authModalError, setAuthModalError] = useState('');
  const [authModalNotice, setAuthModalNotice] = useState('');
  const [needsEmailVerification, setNeedsEmailVerification] = useState(false);
  const [pendingVerificationEmail, setPendingVerificationEmail] = useState('');
  const [setupWarning, setSetupWarning] = useState('');
  const [ownerAccountExists, setOwnerAccountExists] = useState(false);
  const [pendingPostVerifyOpts, setPendingPostVerifyOpts] = useState<Pick<
    PortalAuthSubmitOpts,
    'selectedRole' | 'inviteCode' | 'intent' | 'parentVerification'
  > | null>(null);
  const [patronageModalTrigger, setPatronageModalTrigger] = useState(0);
  const [openApplyTrigger, setOpenApplyTrigger] = useState(0);

  // Supabase Password Recovery Modal
  const [recoveryOpen, setRecoveryOpen] = useState(false);
  const [recoveryPassword, setRecoveryPassword] = useState('');
  const [recoveryConfirm, setRecoveryConfirm] = useState('');
  const [recoveryBusy, setRecoveryBusy] = useState(false);
  const [recoveryError, setRecoveryError] = useState('');
  const [recoveryNotice, setRecoveryNotice] = useState('');

  // Brute-force / failed login throttle
  const [failedLoginCount, setFailedLoginCount] = useState(0);
  const [loginLockoutUntil, setLoginLockoutUntil] = useState(0);

  // Expired subscription banner & reactivation modal state
  const [expiredLoginInfo, setExpiredLoginInfo] = useState<ExpiredSchoolInfo | null>(null);
  const [reactivateModalInfo, setReactivateModalInfo] = useState<ExpiredSchoolInfo | null>(null);

  const hydratingUidRef = useRef<string>('');
  const hydratingPromiseRef = useRef<{
    key: string;
    promise: Promise<OfflineSessionSnapshot | null>;
  } | null>(null);
  const manualLoginInProgressRef = useRef<boolean>(false);
  const lastHydratedKeyRef = useRef<string>('');
  const pendingSignupCredsRef = useRef<{ email: string; password: string; fullName: string } | null>(null);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
  }, [darkMode]);

  useEffect(() => {
    if (view !== 'school_workspace') return;
    try {
      const saved = window.localStorage.getItem('edugap_workspace_theme');
      if (saved === 'light') {
        setDarkMode(false);
      } else {
        setDarkMode(true);
      }
    } catch {
      setDarkMode(true);
    }
  }, [view]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onPopState = () => {
      setJoinToken(parseJoinTokenFromPath());
      setPayslipToken(parsePayslipTokenFromPath());
      setSchoolPortalSlug(parseSchoolSlugFromPath());
      setIsOwnerRoute(parseOwnerLoginFromPath());
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const payslipInPath = parsePayslipTokenFromPath();
    if (payslipInPath) {
      setPayslipToken(payslipInPath);
      return;
    }
    const tokenInPath = parseJoinTokenFromPath();
    if (tokenInPath) {
      setJoinToken(tokenInPath);
      return;
    }
    const slugInPath = parseSchoolSlugFromPath();
    if (slugInPath) {
      setSchoolPortalSlug(slugInPath);
      const sp = new URLSearchParams(window.location.search);
      const inv = sp.get('invite');
      if (inv) {
        const cleaned = extractInviteCode(inv);
        if (cleaned) setPendingInviteId(cleaned);
      }
      if (sp.get('activate') === 'admin') setActivateAdminMode(true);
      return;
    }
    if (parseOwnerLoginFromPath()) {
      setIsOwnerRoute(true);
      return;
    }
    const params = new URLSearchParams(window.location.search);
    const inv = params.get('invite');
    const roleParam = params.get('role');
    if (params.get('activate') === 'admin') {
      setActivateAdminMode(true);
    }
    if (inv) {
      const cleaned = extractInviteCode(inv);
      if (cleaned) {
        setPendingInviteId(cleaned);
        if (
          roleParam === 'School Administrator' ||
          roleParam === 'School Proprietor' ||
          roleParam === 'Headteacher/Principal'
        ) {
          setAuthModalRole('School Administrator');
        } else if (roleParam === 'Parent' || roleParam === 'Student') {
          setAuthModalRole(roleParam);
        } else if (roleParam) {
          setAuthModalRole('Teacher');
        }
        // Redirect legacy /?invite=... links (already sent via SMS to teachers, parents, students)
        // straight to the school's branded portal URL so app installation is always enforced!
        getPublicInviteMeta(cleaned)
          .then((meta) => {
            const rawName = meta?.schoolName || meta?.schoolCode || '';
            const slug = String(rawName)
              .toLowerCase()
              .normalize('NFKD')
              .replace(/[\u0300-\u036f]/g, '')
              .replace(/[^a-z0-9]+/g, '-')
              .replace(/^-+|-+$/g, '')
              .slice(0, 56);
            if (meta?.inviteType === 'staff_join_link') {
              window.history.replaceState({}, '', `/join-school/${encodeURIComponent(cleaned)}`);
              setJoinToken(cleaned);
              return;
            }
            if (slug) {
              const roleQuery = roleParam ? `&role=${encodeURIComponent(roleParam)}` : '';
              window.history.replaceState(
                {},
                '',
                `/school/${encodeURIComponent(slug)}?invite=${encodeURIComponent(cleaned)}${roleQuery}`
              );
              setSchoolPortalSlug(slug);
              return;
            }
            setAuthModalRegistrationMode(false);
            setAuthModalOpen(true);
          })
          .catch(() => {
            setAuthModalRegistrationMode(false);
            setAuthModalOpen(true);
          });
      }
      return;
    }
    // If launched from the installed Owner / Platform app (/?portal=owner), skip school redirect
    if (params.get('portal') === 'owner') {
      return;
    }
    // If opened from the installed standalone app icon at /, go straight to the saved school portal
    if (detectIsStandalone() && params.get('view') !== 'site') {
      const savedSlug = readInstalledSchoolSlug();
      if (savedSlug) {
        window.history.replaceState({}, '', `/school/${encodeURIComponent(savedSlug)}`);
        setSchoolPortalSlug(savedSlug);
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
    let active = true;
    testSupabaseConnection().then((result) => {
      if (!active || result.ok) return;
      const diagMessage = result.message || 'Unable to connect to Supabase.';
      if (!result.configured) {
        console.error('Supabase Configuration Diagnostic:', diagMessage);
        setSetupWarning(diagMessage);
      } else {
        console.warn('Supabase Connection Check:', diagMessage);
      }
    });
    fetch(buildApiUrl('/api/supabase/status'))
      .then((r) => (r.ok ? safeReadJsonOrNull<{ ownerAccountExists?: boolean }>(r) : null))
      .then((data) => {
        if (!active || !data) return;
        if (typeof data.ownerAccountExists === 'boolean') {
          setOwnerAccountExists(data.ownerAccountExists);
        }
      })
      .catch(() => {});
    loadPlatform();
    return () => {
      active = false;
    };
  }, []);

  const hydrateUserSession = async (
    sbUser: User,
    preferredSchoolId?: string,
    opts?: { force?: boolean }
  ): Promise<OfflineSessionSnapshot> => {
    const reqKey = `${sbUser.id}:${preferredSchoolId || ''}`;
    if (!opts?.force && hydratingPromiseRef.current && hydratingPromiseRef.current.key === reqKey) {
      const existing = await hydratingPromiseRef.current.promise;
      if (existing) return existing;
    }

    const runHydrate = async (): Promise<OfflineSessionSnapshot> => {
    const isOwnerEmail = (sbUser.email || '').trim().toLowerCase() === SUPER_ADMIN_EMAIL.toLowerCase();
    try {
      const session = await hydrateSupabaseSession(getUserDisplayName(sbUser));
      setSetupWarning('');
      const userProf = session.profile;
      setProfile(userProf);

      const isOwner = Boolean(session.isPlatformAdmin || userProf.role === 'Platform Super Admin' || isOwnerEmail);
      const isStaff = Boolean(isOwner || session.isPlatformStaff);
      const isSuper = isStaff;
      const roleLabel = isOwner ? 'Platform Super Admin' : session.platformRole || '';
      const perms = isOwner ? [] : Array.isArray(session.platformPermissions) ? session.platformPermissions : [];
      setIsPlatformOwnerSession(isOwner);
      setIsPlatformStaffSession(isStaff);
      setPlatformRoleLabel(roleLabel);
      setPlatformPermissions(perms);

      const schoolsList = [...session.schools];

      if (!isSuper && userProf.schoolId && userProf.schoolId !== 'platform' && !schoolsList.some((s) => s.id === userProf.schoolId)) {
        const bound = await getSchoolById(userProf.schoolId);
        if (bound) schoolsList.push(bound);
      }
      setAccessibleSchools(schoolsList);

      let chosenSchool: School | null = null;
      if (preferredSchoolId) {
        chosenSchool = schoolsList.find((s) => s.id === preferredSchoolId) || null;
      }
      // System Owner & Platform Team MUST NEVER be automatically placed into any school's portal.
      // Owner enters a school portal only after explicitly clicking a button for that school.
      if (!isSuper) {
        if (!chosenSchool && userProf.schoolId && userProf.schoolId !== 'platform' && userProf.schoolId !== 'platform_staff') {
          chosenSchool = schoolsList.find((s) => s.id === userProf.schoolId) || null;
        }
        if (!chosenSchool && schoolsList.length > 0) {
          chosenSchool = schoolsList[0];
        }
      }

      if (chosenSchool) {
        setActiveSchool(chosenSchool);
        const mem =
          session.memberships.find((m) => m.schoolId === chosenSchool?.id) ||
          (await getSchoolMemberProfile(chosenSchool.id, sbUser.id));
        setActiveMember(mem);
        const result = {
          isSuper,
          isPlatformOwner: isOwner,
          platformRole: roleLabel,
          platformPermissions: perms,
          schoolsList,
          userProf,
          chosenSchool,
          member: mem,
        };
        saveOfflineSessionSnapshot(sbUser.id, result);
        return result;
      } else {
        setActiveSchool(null);
        setActiveMember(null);
        const result = {
          isSuper,
          isPlatformOwner: isOwner,
          platformRole: roleLabel,
          platformPermissions: perms,
          schoolsList,
          userProf,
          chosenSchool: null,
          member: null,
        };
        saveOfflineSessionSnapshot(sbUser.id, result);
        return result;
      }
    } catch (err) {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        const cached = loadOfflineSessionSnapshot(sbUser.id);
        if (cached) {
          setSetupWarning('');
          setProfile(cached.userProf);
          setAccessibleSchools(cached.schoolsList || []);
          setIsPlatformOwnerSession(Boolean(cached.isPlatformOwner ?? cached.isSuper));
          setIsPlatformStaffSession(Boolean(cached.isSuper));
          setPlatformRoleLabel(cached.platformRole || (cached.isSuper ? 'Platform Super Admin' : ''));
          setPlatformPermissions(Array.isArray(cached.platformPermissions) ? cached.platformPermissions : []);
          if (cached.isSuper) {
            setActiveSchool(null);
            setActiveMember(null);
          } else {
            setActiveSchool(cached.chosenSchool || null);
            setActiveMember(cached.member || null);
            if (cached.chosenSchool) {
              setView('school_workspace');
            }
          }
          return cached;
        }
      }
      if (isOwnerEmail && isEmailConfirmed(sbUser)) {
        const msg =
          err instanceof Error
            ? err.message
            : 'Database tables or backend service key need configuration in Supabase.';
        setSetupWarning(msg);
        const nowIso = new Date().toISOString();
        const fallbackProf: UserProfile = {
          uid: sbUser.id,
          email: sbUser.email || SUPER_ADMIN_EMAIL,
          displayName: getUserDisplayName(sbUser) || 'Platform Super Admin',
          role: 'Platform Super Admin',
          schoolId: 'platform',
          linkedStudentIds: [],
          status: 'active',
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        setProfile(fallbackProf);
        setIsPlatformOwnerSession(true);
        setIsPlatformStaffSession(true);
        setPlatformRoleLabel('Platform Super Admin');
        setPlatformPermissions([]);
        setAccessibleSchools([]);
        setActiveSchool(null);
        setActiveMember(null);
        return {
          isSuper: true,
          isPlatformOwner: true,
          platformRole: 'Platform Super Admin',
          platformPermissions: [],
          schoolsList: [] as School[],
          userProf: fallbackProf,
          chosenSchool: null,
          member: null,
        };
      }
      throw err;
    }
    };

    const promise = runHydrate()
      .then((res) => {
        lastHydratedKeyRef.current = reqKey;
        return res;
      })
      .finally(() => {
        if (hydratingPromiseRef.current?.key === reqKey) {
          hydratingPromiseRef.current = null;
        }
      });
    hydratingPromiseRef.current = { key: reqKey, promise };
    return promise;
  };

  useEffect(() => {
    if (!isSupabaseConfigured) {
      setAuthReady(true);
      return;
    }

    let mounted = true;
    let initialBootResolved = false;

    const applySessionUser = async (sbUser: User | null, eventName?: string) => {
      if (!mounted) return;

      // Silent token refresh or metadata update: just refresh user ref, NEVER re-hydrate or reset active view/school.
      if (eventName === 'TOKEN_REFRESHED' || eventName === 'USER_UPDATED') {
        if (sbUser) setUser(sbUser);
        if (mounted) setAuthReady(true);
        return;
      }

      if (eventName === 'PASSWORD_RECOVERY') {
        setRecoveryOpen(true);
      }

      // If a manual sign-in / invite claim / school portal login is actively running,
      // let it own hydration and navigation so we don't fire duplicate requests or race on activeSchool.
      if (sbUser && manualLoginInProgressRef.current && (eventName === 'SIGNED_IN' || eventName === 'INITIAL_SESSION')) {
        setUser(sbUser);
        if (mounted) setAuthReady(true);
        return;
      }

      if (sbUser && isEmailConfirmed(sbUser)) {
        setUser(sbUser);
        setNeedsEmailVerification(false);
        setPendingVerificationEmail('');
        const alreadyHydratedForUser = lastHydratedKeyRef.current.startsWith(`${sbUser.id}:`);
        if (
          eventName !== 'SIGNED_IN' ||
          !alreadyHydratedForUser
        ) {
          if (hydratingUidRef.current !== sbUser.id) {
            hydratingUidRef.current = sbUser.id;
            try {
              const hydrated = await hydrateUserSession(sbUser);
              if (
                hydrated?.isSuper &&
                typeof window !== 'undefined' &&
                !parseOwnerLoginFromPath() &&
                (window.location.hash.includes('access_token') ||
                  window.location.search.includes('code=') ||
                  new URLSearchParams(window.location.search).get('portal') === 'owner')
              ) {
                try {
                  await verifyPlatformOwnerSession();
                  setIsOwnerRoute(false);
                  setView('super_admin');
                } catch {
                  // Keep user on /owner-login so passcode / 2FA challenge completes first
                  window.history.pushState({}, '', '/owner-login');
                  setIsOwnerRoute(true);
                }
              }
            } catch (err) {
              console.error(err);
              setAuthError(
                err instanceof Error
                  ? err.message
                  : 'Signed in, but could not sync workspace profile yet. Verify Supabase server configuration.'
              );
            } finally {
              hydratingUidRef.current = '';
            }
          }
        }
      } else if (sbUser && !isEmailConfirmed(sbUser)) {
        setUser(sbUser);
        setProfile(null);
        setActiveMember(null);
        setAccessibleSchools([]);
        setActiveSchool(null);
        setNeedsEmailVerification(true);
        setView('landing');
      } else if (eventName === 'SIGNED_OUT' || !initialBootResolved || eventName === 'INITIAL_SESSION') {
        lastHydratedKeyRef.current = '';
        hydratingPromiseRef.current = null;
        setUser(null);
        setProfile(null);
        setActiveMember(null);
        setAccessibleSchools([]);
        setActiveSchool(null);
        setNeedsEmailVerification(false);
        setView('landing');
      }
      initialBootResolved = true;
      if (mounted) setAuthReady(true);
    };

    if (typeof window !== 'undefined') {
      const searchParams = new URLSearchParams(window.location.search);
      const hashStr = window.location.hash.startsWith('#') ? window.location.hash.slice(1) : window.location.hash;
      const hashParams = new URLSearchParams(hashStr);
      const urlErrDesc = searchParams.get('error_description') || hashParams.get('error_description');
      const urlErrCode = searchParams.get('error_code') || hashParams.get('error_code');
      if (urlErrDesc || urlErrCode) {
        const readableErr = (urlErrDesc || urlErrCode || '').replace(/\+/g, ' ');
        if (searchParams.get('auth_action') === 'reset_password' || hashParams.get('type') === 'recovery') {
          setRecoveryError(
            `${readableErr} Request a fresh password reset link and open it in this same browser.`
          );
          setRecoveryOpen(true);
        } else {
          setAuthError(readableErr);
        }
      }
    }

    const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'PASSWORD_RECOVERY') {
        setRecoveryError('');
        setRecoveryOpen(true);
      }
      if (typeof window !== 'undefined' && window.location.search.includes('auth_action=reset_password') && session?.user) {
        setRecoveryOpen(true);
      }
      void applySessionUser(session?.user ?? null, event);
    });

    // Fallback in case INITIAL_SESSION doesn't fire quickly in older environments
    supabase.auth
      .getSession()
      .then(({ data }) => {
        if (!initialBootResolved) {
          void applySessionUser(data.session?.user ?? null, 'INITIAL_SESSION');
        }
      })
      .catch(() => {
        if (mounted) setAuthReady(true);
      });

    return () => {
      mounted = false;
      sub.subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (!user || !activeSchool) {
      setActiveMember(null);
      return;
    }
    if (activeMember && activeMember.schoolId === activeSchool.id && activeMember.uid === user.id) {
      return;
    }
    let cancelled = false;
    getSchoolMemberProfile(activeSchool.id, user.id).then((mem) => {
      if (!cancelled && mem) setActiveMember(mem);
    });
    return () => {
      cancelled = true;
    };
  }, [user?.id, activeSchool?.id, activeMember?.schoolId, activeMember?.uid]);

  const handleOpenAuthModal = (role?: PortalLoginRole) => {
    setAuthError('');
    setAuthModalError('');
    setAuthModalNotice('');
    setAuthModalRegistrationMode(false);
    setAuthModalRole(role || 'Owner');
    setAuthModalOpen(true);
  };

  const handleOpenRegistrationAuth = () => {
    setAuthError('');
    setAuthModalError('');
    setAuthModalNotice('');
    setAuthModalRegistrationMode(true);
    setAuthModalRole('School Administrator');
    setAuthModalOpen(true);
  };

  const formatSupabaseAuthError = (err: unknown): string => {
    const rawMsg = err instanceof Error ? err.message : 'Sign-in or verification failed.';
    const lower = rawMsg.toLowerCase();
    if (lower.includes('invalid login credentials')) {
      return 'Incorrect email or password. Use "Create Account" if you are new, or "Reset Password" if you need to set a password.';
    }
    if (lower.includes('email not confirmed')) {
      return 'Your email address has not been confirmed yet. Open the confirmation link in your inbox, then try again.';
    }
    if (lower.includes('user already registered')) {
      return 'An account with this email already exists. Switch to "Sign In" or use "Reset Password".';
    }
    if (lower.includes('password should be at least')) {
      return 'Password must be at least 6 characters long.';
    }
    if (lower.includes('over_email_send_rate_limit') || lower.includes('email rate limit')) {
      return (
        'Email sending limit reached in Supabase (the default built-in mailer only allows a few emails per hour). ' +
        'Wait for the limit to reset, or configure Custom SMTP (e.g. Resend/Brevo/Gmail SMTP) in Supabase Dashboard → Authentication → Emails → SMTP Settings.'
      );
    }
    if (lower.includes('error sending confirmation email') || lower.includes('error sending recovery email') || lower.includes('error sending magic link')) {
      return (
        'Supabase could not send the verification email. Check Supabase Dashboard → Authentication → Emails → SMTP Settings ' +
        '(and Authentication → Providers → Email → Confirm email), or check Authentication → Logs for the SMTP error.'
      );
    }
    if (lower.includes('rate limit') || lower.includes('too many requests')) {
      return 'Too many attempts detected. Please wait a minute before trying again.';
    }
    if (lower.includes('auth session missing') || lower.includes('session_not_found')) {
      return (
        'Your sign-in or password reset session is missing or has expired. ' +
        'Request a fresh reset link and open it in this same browser (or sign in again). ' +
        'Also confirm your site URL is listed under Supabase Dashboard → Authentication → URL Configuration → Redirect URLs.'
      );
    }
    return rawMsg;
  };

  const completeVerifiedPortalEntry = async (
    sbUser: User,
    opts: Pick<PortalAuthSubmitOpts, 'selectedRole' | 'inviteCode' | 'intent' | 'parentVerification'>
  ) => {
    if (opts.intent === 'register_school') {
      await syncUserProfile({
        uid: sbUser.id,
        email: sbUser.email || '',
        displayName: getUserDisplayName(sbUser),
      });
      await hydrateUserSession(sbUser);
      setAuthModalRegistrationMode(false);
      setAuthModalOpen(false);
      setView('landing');
      setOpenApplyTrigger((c) => c + 1);
      return;
    }

    if (opts.intent === 'claim_invite' && opts.inviteCode) {
      const cleanCode = extractInviteCode(opts.inviteCode);
      const claimed = await claimPortalInvite({
        inviteId: cleanCode,
        uid: sbUser.id,
        email: sbUser.email || '',
        displayName: getUserDisplayName(sbUser) || 'Portal User',
        parentVerification: opts.parentVerification,
      });

      setPendingInviteId('');
      setExpiredLoginInfo(null);
      if (typeof window !== 'undefined' && window.location.search.includes('invite=')) {
        window.history.replaceState({}, document.title, window.location.pathname);
      }

      if (claimed.school) {
        const claimedSchool = claimed.school;
        setActiveSchool(claimedSchool);
        setAccessibleSchools((prev) =>
          prev.some((s) => s.id === claimedSchool.id) ? prev : [claimedSchool, ...prev]
        );
      }
      setActiveMember(claimed.member);
      setProfile((prev) => ({
        uid: sbUser.id,
        email: sbUser.email || prev?.email || '',
        displayName: claimed.member.displayName || getUserDisplayName(sbUser) || prev?.displayName || 'Portal User',
        role: claimed.member.role || prev?.role || 'Unassigned',
        schoolId: claimed.invite.schoolId,
        linkedStudentIds: claimed.member.linkedStudentIds || [],
        employeeId: claimed.member.employeeId || prev?.employeeId,
        status: 'active',
        createdAt: prev?.createdAt || new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      }));
      lastHydratedKeyRef.current = `${sbUser.id}:${claimed.invite.schoolId}`;
      setAuthModalOpen(false);
      setSchoolPortalSlug('');
      if (typeof window !== 'undefined') {
        window.history.replaceState({}, '', '/');
      }
      setView('school_workspace');
      return;
    }

    if (opts.selectedRole !== 'Owner') {
      setAuthModalError(
        'School Administrators, Teachers, and Parents must sign in using the personal link sent to their Email and SMS. Paste your link above to continue.'
      );
      return;
    }

    const session = await hydrateUserSession(sbUser);
    if (!session.isSuper) {
      setAuthModalError(
        `Signed in as ${sbUser.email}, which is not the CEO of EduGap account. Click "Switch Account" to sign in as CEO of EduGap, or paste your Email/SMS portal link above.`
      );
      return;
    }
    try {
      await verifyPlatformOwnerSession();
    } catch (verifyErr) {
      const errObj = verifyErr as { status?: number; code?: string };
      if (errObj?.code === 'MFA_REQUIRED') {
        setAuthModalOpen(false);
        if (typeof window !== 'undefined') {
          window.history.pushState({}, '', '/owner-login');
        }
        setIsOwnerRoute(true);
        return;
      }
      setAuthModalError(
        errObj?.status === 403
          ? 'CEO of EduGap verification requires signing in through the protected CEO Portal.'
          : verifyErr instanceof Error
            ? verifyErr.message
            : 'CEO of EduGap verification failed.'
      );
      return;
    }
    setAuthModalOpen(false);
    setView('super_admin');
  };

  const handlePortalAuthenticate = async (opts: PortalAuthSubmitOpts) => {
    setAuthModalError('');
    setAuthModalNotice('');
    setAuthError('');

    if (!isSupabaseConfigured) {
      setAuthModalError('Configure VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in environment secrets first.');
      return;
    }

    if (
      opts.intent !== 'register_school' &&
      opts.selectedRole !== 'Owner' &&
      (opts.intent !== 'claim_invite' || !opts.inviteCode)
    ) {
      setAuthModalError(
        'School Administrators, Teachers, and Parents can only sign in using their school portal link sent via Email and SMS.'
      );
      return;
    }

    if (opts.emailMode === 'signin' && Date.now() < loginLockoutUntil) {
      const waitSecs = Math.max(1, Math.ceil((loginLockoutUntil - Date.now()) / 1000));
      setAuthModalError(
        `Too many failed sign-in attempts. Please wait ${waitSecs} seconds before trying again, or use "Reset Password".`
      );
      return;
    }

    setAuthModalLoading(true);
    manualLoginInProgressRef.current = true;
    try {
      const { data: currentSessionData } = await supabase.auth.getSession();
      let sbUser = currentSessionData.session?.user ?? null;

      if (sbUser && isEmailConfirmed(sbUser)) {
        setFailedLoginCount(0);
        setLoginLockoutUntil(0);
        await completeVerifiedPortalEntry(sbUser, opts);
        return;
      }

      const cleanEmail = (opts.email || '').trim().toLowerCase();
      if (!cleanEmail) {
        setAuthModalError('Please enter your email address.');
        return;
      }

      if (opts.emailMode === 'reset') {
        const redirectTo =
          typeof window !== 'undefined'
            ? `${window.location.origin}/?auth_action=reset_password`
            : undefined;
        const { error } = await supabase.auth.resetPasswordForEmail(cleanEmail, { redirectTo });
        if (error) throw error;
        setAuthModalNotice(
          `Password reset email sent to ${cleanEmail}. Check your inbox (and Spam), click the link to set your new password, then sign in.`
        );
        return;
      }

      if (!opts.password || opts.password.length < 6) {
        setAuthModalError('Please enter a password of at least 6 characters.');
        return;
      }

      if (opts.emailMode === 'signup') {
        if (opts.intent !== 'register_school' && opts.selectedRole === 'Owner') {
          const gate = await checkOwnerInitAllowed(cleanEmail);
          if (!gate.allowed) {
            setAuthModalError(
              gate.error ||
                'A CEO of EduGap account already exists. Creating another CEO account is permanently disabled.'
            );
            return;
          }
        }
        const redirectTo = typeof window !== 'undefined' ? window.location.origin : undefined;
        const { data, error } = await supabase.auth.signUp({
          email: cleanEmail,
          password: opts.password,
          options: {
            emailRedirectTo: redirectTo,
            data: {
              displayName: opts.fullName?.trim() || cleanEmail.split('@')[0],
            },
          },
        });
        if (error) throw error;

        sbUser = data.user;
        if (!sbUser) {
          throw new Error('Could not create user account.');
        }

        // Supabase anti-enumeration: existing confirmed accounts return identities: [] with no email sent.
        if (Array.isArray(sbUser.identities) && sbUser.identities.length === 0) {
          setAuthModalError(
            `An account with ${cleanEmail} already exists. Switch to "Sign In" (or use "Reset Password" if you forgot your password).`
          );
          return;
        }

        if (!isEmailConfirmed(sbUser) || !data.session) {
          pendingSignupCredsRef.current = {
            email: cleanEmail,
            password: opts.password,
            fullName: opts.fullName?.trim() || '',
          };
          setPendingVerificationEmail(cleanEmail);
          setPendingPostVerifyOpts({
            selectedRole: opts.selectedRole,
            inviteCode: opts.inviteCode,
            intent: opts.intent,
            parentVerification: opts.parentVerification,
          });
          setNeedsEmailVerification(true);
          setAuthModalNotice(
            `Confirmation link sent to ${cleanEmail}. Open your inbox and confirm your email before continuing.`
          );
          return;
        }
      } else {
        const { data, error } = await supabase.auth.signInWithPassword({
          email: cleanEmail,
          password: opts.password,
        });
        if (error) {
          if (error.message.toLowerCase().includes('email not confirmed')) {
            const redirectTo = typeof window !== 'undefined' ? window.location.origin : undefined;
            const { error: resendErr } = await supabase.auth.resend({
              type: 'signup',
              email: cleanEmail,
              options: redirectTo ? { emailRedirectTo: redirectTo } : undefined,
            });
            pendingSignupCredsRef.current = {
              email: cleanEmail,
              password: opts.password,
              fullName: '',
            };
            setPendingVerificationEmail(cleanEmail);
            setPendingPostVerifyOpts({
              selectedRole: opts.selectedRole,
              inviteCode: opts.inviteCode,
              intent: opts.intent,
              parentVerification: opts.parentVerification,
            });
            setNeedsEmailVerification(true);
            if (resendErr) {
              setAuthModalError(formatSupabaseAuthError(resendErr));
            } else {
              setAuthModalNotice(`Confirmation link re-sent to ${cleanEmail}. Please confirm your email first.`);
            }
            return;
          }
          throw error;
        }

        sbUser = data.user;
        setFailedLoginCount(0);
        setLoginLockoutUntil(0);

        if (!isEmailConfirmed(sbUser)) {
          const redirectTo = typeof window !== 'undefined' ? window.location.origin : undefined;
          const { error: resendErr } = await supabase.auth.resend({
            type: 'signup',
            email: cleanEmail,
            options: redirectTo ? { emailRedirectTo: redirectTo } : undefined,
          });
          pendingSignupCredsRef.current = {
            email: cleanEmail,
            password: opts.password,
            fullName: '',
          };
          setPendingVerificationEmail(cleanEmail);
          setPendingPostVerifyOpts({
            selectedRole: opts.selectedRole,
            inviteCode: opts.inviteCode,
            intent: opts.intent,
            parentVerification: opts.parentVerification,
          });
          setNeedsEmailVerification(true);
          if (resendErr) {
            setAuthModalError(formatSupabaseAuthError(resendErr));
          } else {
            setAuthModalNotice(`Confirmation link re-sent to ${cleanEmail}. Please confirm your email first.`);
          }
          return;
        }
      }

      if (sbUser) {
        pendingSignupCredsRef.current = null;
        setPendingVerificationEmail('');
        setUser(sbUser);
        await completeVerifiedPortalEntry(sbUser, opts);
      }
    } catch (err) {
      const errObj = err as {
        code?: string;
        schoolId?: string;
        schoolName?: string;
        schoolCode?: string;
        expiredAt?: string;
      };
      if (errObj?.code === 'SUBSCRIPTION_EXPIRED' && errObj.schoolId) {
        setExpiredLoginInfo({
          schoolId: errObj.schoolId,
          schoolName: errObj.schoolName,
          schoolCode: errObj.schoolCode,
          expiredAt: errObj.expiredAt,
          inviteCode: opts.inviteCode ? extractInviteCode(opts.inviteCode) : undefined,
        });
        // Prevent staying signed in with an expired school session
        await supabase.auth.signOut().catch(() => {});
        setUser(null);
        setAuthModalError('Your subscription is expired. Reactivate your plan to log in again.');
        return;
      }
      if (opts.emailMode === 'signin') {
        const nextCount = failedLoginCount + 1;
        if (nextCount >= 5) {
          setLoginLockoutUntil(Date.now() + 30_000);
          setFailedLoginCount(0);
        } else {
          setFailedLoginCount(nextCount);
        }
      }
      setAuthModalError(formatSupabaseAuthError(err));
    } finally {
      manualLoginInProgressRef.current = false;
      setAuthModalLoading(false);
    }
  };

  const handleCheckEmailVerification = async () => {
    setAuthModalError('');
    setAuthModalNotice('');
    setAuthModalLoading(true);
    try {
      let verifiedUser: User | null = null;
      const { data: sessData } = await supabase.auth.getSession();

      if (sessData.session) {
        const { data } = await supabase.auth.refreshSession();
        verifiedUser = data.user || (await supabase.auth.getUser()).data.user;
      } else if (pendingSignupCredsRef.current) {
        const creds = pendingSignupCredsRef.current;
        const { data, error } = await supabase.auth.signInWithPassword({
          email: creds.email,
          password: creds.password,
        });
        if (error) {
          if (error.message.toLowerCase().includes('email not confirmed')) {
            setAuthModalError(
              'Your email is not confirmed yet. Click the confirmation link in your inbox first (even if it lands on a localhost:3000 page, your email IS confirmed — return here and click "I Have Verified — Continue").'
            );
            return;
          }
          throw error;
        }
        verifiedUser = data.user;
      }

      if (!verifiedUser || !isEmailConfirmed(verifiedUser)) {
        setAuthModalError(
          'No confirmed session found yet. Click the link in your inbox, then click "I Have Verified — Continue" or "Back to Sign In".'
        );
        return;
      }

      pendingSignupCredsRef.current = null;
      setPendingVerificationEmail('');
      setUser(verifiedUser);
      setNeedsEmailVerification(false);
      const targetOpts = pendingPostVerifyOpts || {
        selectedRole: authModalRole,
        inviteCode: pendingInviteId || undefined,
        intent: pendingInviteId ? 'claim_invite' : 'signin',
      };
      setPendingPostVerifyOpts(null);
      await completeVerifiedPortalEntry(verifiedUser, targetOpts);
    } catch (err) {
      setAuthModalError(formatSupabaseAuthError(err));
    } finally {
      setAuthModalLoading(false);
    }
  };

  const handleResendEmailVerification = async () => {
    const emailTarget = user?.email || pendingVerificationEmail || pendingSignupCredsRef.current?.email || '';
    if (!emailTarget) {
      setAuthModalError('Enter your email address in Sign In or Create Account to resend a confirmation link.');
      return;
    }
    setAuthModalError('');
    setAuthModalNotice('');
    setAuthModalLoading(true);
    try {
      const redirectTo = typeof window !== 'undefined' ? window.location.origin : undefined;
      const { error } = await supabase.auth.resend({
        type: 'signup',
        email: emailTarget,
        options: redirectTo ? { emailRedirectTo: redirectTo } : undefined,
      });
      if (error) throw error;
      setAuthModalNotice(`Verification link re-sent to ${emailTarget}.`);
    } catch (err) {
      setAuthModalError(formatSupabaseAuthError(err));
    } finally {
      setAuthModalLoading(false);
    }
  };

  const handleEnterWorkspace = () => {
    if (!user || !isEmailConfirmed(user)) {
      handleOpenAuthModal();
      return;
    }
    const isSuper =
      (user?.email || '').toLowerCase() === SUPER_ADMIN_EMAIL.toLowerCase() ||
      profile?.role === 'Platform Super Admin' ||
      isPlatformStaffSession;
    if (isSuper) {
      // Owner always enters the Platform Super Admin Console first — never auto-dropped into any school portal.
      setActiveSchool(null);
      setActiveMember(null);
      verifyPlatformOwnerSession()
        .then(() => setView('super_admin'))
        .catch(() => {
          if (typeof window !== 'undefined') {
            window.history.pushState({}, '', '/owner-login');
          }
          setIsOwnerRoute(true);
        });
    } else if (activeSchool) {
      setView('school_workspace');
    } else {
      handleOpenAuthModal();
    }
  };

  const handleSignOut = useCallback(async () => {
    clearOfflineSessionSnapshot(user?.id);
    if (isSupabaseConfigured) {
      await supabase.auth.signOut().catch(() => {});
    }
    lastHydratedKeyRef.current = '';
    hydratingPromiseRef.current = null;
    manualLoginInProgressRef.current = false;
    pendingSignupCredsRef.current = null;
    setPendingVerificationEmail('');
    setSetupWarning('');
    setUser(null);
    setProfile(null);
    setIsPlatformOwnerSession(false);
    setIsPlatformStaffSession(false);
    setPlatformRoleLabel('');
    setPlatformPermissions([]);
    setActiveMember(null);
    setAccessibleSchools([]);
    setActiveSchool(null);
    setNeedsEmailVerification(false);
    setPendingPostVerifyOpts(null);
    setActivateAdminMode(false);
    setView('landing');
  }, [user?.id]);

  const handleCompletePasswordRecovery = async (e: React.FormEvent) => {
    e.preventDefault();
    setRecoveryError('');
    setRecoveryNotice('');
    if (recoveryPassword.length < 6) {
      setRecoveryError('Password must be at least 6 characters.');
      return;
    }
    if (recoveryPassword !== recoveryConfirm) {
      setRecoveryError('Passwords do not match.');
      return;
    }
    setRecoveryBusy(true);
    try {
      let { data: sessionData } = await supabase.auth.getSession();
      if (!sessionData.session && typeof window !== 'undefined') {
        const recoveryCode = new URLSearchParams(window.location.search).get('code');
        if (recoveryCode) {
          await supabase.auth.exchangeCodeForSession(recoveryCode).catch(() => {});
          sessionData = (await supabase.auth.getSession()).data;
        }
      }
      if (!sessionData.session) {
        setRecoveryError(
          'Your password reset session is missing or has expired. Request a fresh reset link and open it in this same browser.'
        );
        return;
      }
      const { error } = await supabase.auth.updateUser({ password: recoveryPassword });
      if (error) throw error;
      setRecoveryNotice('Your new password has been saved.');
      setRecoveryPassword('');
      setRecoveryConfirm('');
      if (typeof window !== 'undefined' && (window.location.search.includes('auth_action=') || window.location.hash.includes('type=recovery'))) {
        window.history.replaceState({}, document.title, window.location.pathname);
      }
      setTimeout(() => {
        setRecoveryOpen(false);
        setRecoveryNotice('');
      }, 1200);
    } catch (err) {
      setRecoveryError(formatSupabaseAuthError(err));
    } finally {
      setRecoveryBusy(false);
    }
  };

  // 60-minute genuine inactivity timeout (shared across tabs and safe against mobile tab sleep)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (!user || !isEmailConfirmed(user) || (view !== 'school_workspace' && view !== 'super_admin')) {
      return;
    }
    const INACTIVITY_MS = 60 * 60 * 1000;
    const ACTIVITY_KEY = 'edugap_last_activity_at';
    const recordActivity = () => {
      try {
        window.localStorage.setItem(ACTIVITY_KEY, String(Date.now()));
      } catch {
        // ignore storage quota errors
      }
    };
    let lastWrite = Date.now();
    recordActivity();

    const onActivity = () => {
      const now = Date.now();
      if (now - lastWrite >= 10_000) {
        lastWrite = now;
        recordActivity();
      }
    };

    const events: (keyof WindowEventMap)[] = [
      'mousemove',
      'keydown',
      'mousedown',
      'pointerdown',
      'click',
      'scroll',
      'touchstart',
    ];
    events.forEach((ev) => window.addEventListener(ev, onActivity, { passive: true }));

    const interval = window.setInterval(() => {
      let lastSeen = lastWrite;
      try {
        const stored = Number(window.localStorage.getItem(ACTIVITY_KEY) || 0);
        if (stored > lastSeen) lastSeen = stored;
      } catch {
        // ignore
      }
      if (Date.now() - lastSeen >= INACTIVITY_MS) {
        handleSignOut();
        setAuthError('Your session expired after 60 minutes of inactivity. Please sign in again.');
      }
    }, 60_000);

    return () => {
      window.clearInterval(interval);
      events.forEach((ev) => window.removeEventListener(ev, onActivity));
    };
  }, [user?.id, user?.email_confirmed_at, view, handleSignOut]);

  const isPlatformOwner =
    Boolean(user && isEmailConfirmed(user)) &&
    ((user?.email || '').toLowerCase() === SUPER_ADMIN_EMAIL.toLowerCase() ||
      profile?.role === 'Platform Super Admin' ||
      isPlatformOwnerSession);

  const isSuperAdmin =
    Boolean(user && isEmailConfirmed(user)) &&
    (isPlatformOwner || isPlatformStaffSession);

  // Attach Web App Manifest ONLY for signed-in owner/admin portals or approved school workspaces.
  // The main public landing page stays strictly non-installable (read & register only).
  useEffect(() => {
    if (schoolPortalSlug || joinToken) return;
    if (view === 'super_admin' && user && isSuperAdmin) {
      return setActivePlatformManifest();
    }
    if (view === 'onboarding' && user) {
      return setActivePlatformManifest();
    }
    if (view === 'school_workspace' && user && activeSchool) {
      if (activeSchool.approved === true) {
        const slug = String(activeSchool.portalSlug || activeSchool.name || activeSchool.schoolCode || '')
          .toLowerCase()
          .normalize('NFKD')
          .replace(/[\u0300-\u036f]/g, '')
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-+|-+$/g, '')
          .slice(0, 56);
        if (slug) {
          const expectedLogoVersion = computeLogoVersion(activeSchool.logoUrl || '');
          const hasCurrentIcons = Boolean(
            activeSchool.pwaIcons?.icon192Path &&
              (!expectedLogoVersion || activeSchool.pwaIcons.version === expectedLogoVersion)
          );
          return setActiveSchoolManifest({
            slug,
            schoolName: activeSchool.name,
            primaryColor: activeSchool.primaryColor,
            logoUrl: activeSchool.logoUrl,
            logoVersion: hasCurrentIcons ? activeSchool.pwaIcons?.version : expectedLogoVersion,
            hasCustomPwaIcons: hasCurrentIcons,
          });
        }
      }
      return setActivePlatformManifest();
    }
    return undefined;
  }, [
    view,
    user?.id,
    isSuperAdmin,
    activeSchool?.id,
    activeSchool?.approved,
    activeSchool?.portalSlug,
    activeSchool?.name,
    activeSchool?.schoolCode,
    activeSchool?.primaryColor,
    activeSchool?.logoUrl,
    activeSchool?.pwaIcons?.icon192Path,
    activeSchool?.pwaIcons?.version,
    schoolPortalSlug,
    joinToken,
  ]);

  const isSchoolExpired = Boolean(
    activeSchool && !isSuperAdmin && isSchoolPlanExpired(activeSchool)
  );

  const isSchoolSuspendedOrPending = Boolean(
    activeSchool &&
      !isSuperAdmin &&
      (activeSchool.approved !== true ||
        activeSchool.subscriptionStatus === 'suspended' ||
        isSchoolExpired)
  );

  const isNonTeachingBlocked = Boolean(
    !isSuperAdmin &&
      (activeMember?.role === 'Non-Teaching Staff' || profile?.role === 'Non-Teaching Staff')
  );

  const isMemberBlocked = Boolean(
    !isSuperAdmin &&
      (isNonTeachingBlocked ||
        activeMember?.status === 'pending_approval' ||
        activeMember?.status === 'suspended' ||
        profile?.status === 'pending' ||
        profile?.status === 'suspended')
  );

  const isWorkspaceLocked = isSchoolSuspendedOrPending || isMemberBlocked;

  const resolvedMemberRole = isSuperAdmin
    ? 'Platform Super Admin'
    : activeMember?.role ||
      (activeSchool && user && activeSchool.ownerUid === user.id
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

  if (payslipToken) {
    return (
      <AppErrorBoundary>
        <PublicPayslipPage
          token={payslipToken}
          onExitHome={() => {
            if (typeof window !== 'undefined') {
              window.history.pushState({}, '', '/');
            }
            setPayslipToken('');
            setView('landing');
          }}
        />
      </AppErrorBoundary>
    );
  }

  if (joinToken) {
    return (
      <AppErrorBoundary>
        <StaffJoinPage
          token={joinToken}
          user={user}
          privacyPolicyTitle={pricingRules.privacyPolicyTitle}
          privacyPolicyText={pricingRules.privacyPolicyText}
          privacyPolicyUpdatedAt={pricingRules.privacyPolicyUpdatedAt}
          onExitToHome={() => {
            if (typeof window !== 'undefined') {
              window.history.pushState({}, '', '/');
            }
            setJoinToken('');
            setView('landing');
          }}
          onSignedOut={handleSignOut}
        />
        <OfflineIndicator />
      </AppErrorBoundary>
    );
  }

  if (isOwnerRoute) {
    return (
      <AppErrorBoundary>
        <OwnerLoginPage
          user={user}
          onAuthenticated={async () => {
            const { data } = await supabase.auth.getUser();
            if (data.user) {
              setUser(data.user);
              await hydrateUserSession(data.user);
            }
            if (typeof window !== 'undefined') {
              window.history.pushState({}, '', '/');
            }
            setIsOwnerRoute(false);
            setView('super_admin');
          }}
          onExitHome={() => {
            if (typeof window !== 'undefined') {
              window.history.pushState({}, '', '/');
            }
            setIsOwnerRoute(false);
            setView('landing');
          }}
          onSignOut={handleSignOut}
        />
        <OfflineIndicator />
      </AppErrorBoundary>
    );
  }

  const portalAuthModalElement = (
    <PortalAuthModal
      open={authModalOpen}
      onClose={() => {
        setAuthModalOpen(false);
        setAuthModalRegistrationMode(false);
        setExpiredLoginInfo(null);
      }}
      initialRole={authModalRole}
      pendingInviteId={pendingInviteId}
      registrationMode={authModalRegistrationMode}
      isSignedIn={Boolean(user)}
      isEmailVerified={isEmailConfirmed(user)}
      signedInEmail={user?.email || pendingVerificationEmail}
      authError={authModalError}
      authNotice={authModalNotice}
      needsEmailVerification={needsEmailVerification}
      loading={authModalLoading}
      expiredSubscription={expiredLoginInfo}
      privacyPolicyTitle={pricingRules.privacyPolicyTitle}
      privacyPolicyText={pricingRules.privacyPolicyText}
      privacyPolicyUpdatedAt={pricingRules.privacyPolicyUpdatedAt}
      onAuthenticate={handlePortalAuthenticate}
      onSmsOtpSignupComplete={async ({ email, password, fullName }) => {
        setAuthModalError('');
        setAuthModalNotice('');
        setAuthModalLoading(true);
        try {
          const { data, error } = await supabase.auth.signInWithPassword({ email, password });
          if (error || !data.user) {
            throw error || new Error('Account verified, please sign in with your email and password.');
          }
          setUser(data.user);
          setNeedsEmailVerification(false);
          setPendingVerificationEmail('');
          await syncUserProfile({
            uid: data.user.id,
            email: data.user.email || email,
            displayName: fullName || getUserDisplayName(data.user),
          });
          await hydrateUserSession(data.user);
          setAuthModalRegistrationMode(false);
          setAuthModalOpen(false);
          setView('landing');
          setOpenApplyTrigger((c) => c + 1);
        } catch (err) {
          setAuthModalError(formatSupabaseAuthError(err));
        } finally {
          setAuthModalLoading(false);
        }
      }}
      onCheckVerification={handleCheckEmailVerification}
      onResendVerification={handleResendEmailVerification}
      onSwitchToSignIn={() => {
        setNeedsEmailVerification(false);
        setAuthModalError('');
        setAuthModalNotice('Sign in with your confirmed email and password below.');
      }}
      onSwitchAccount={async () => {
        setAuthModalError('');
        setAuthModalNotice('');
        setExpiredLoginInfo(null);
        await handleSignOut();
      }}
      onOpenPatronageInquiry={() => {
        setAuthModalOpen(false);
        setView('landing');
        setPatronageModalTrigger((c) => c + 1);
      }}
      onReactivateSubscription={(info) => {
        setAuthModalOpen(false);
        setReactivateModalInfo(info);
      }}
    />
  );

  if (schoolPortalSlug) {
    return (
      <AppErrorBoundary>
        <SchoolPortalLoginPage
          schoolSlug={schoolPortalSlug}
          user={user}
          inviteCode={pendingInviteId}
          onOpenInviteAuth={(invCode) => {
            setPendingInviteId(invCode);
            setAuthModalRegistrationMode(false);
            setAuthModalError('');
            setAuthModalNotice('');
            setAuthModalOpen(true);
          }}
          onAuthenticated={async (sbUser, schoolMeta, invCode) => {
            manualLoginInProgressRef.current = true;
            try {
              setUser(sbUser);
              if (invCode) {
                const claimed = await claimPortalInvite({
                  inviteId: extractInviteCode(invCode),
                  uid: sbUser.id,
                  email: sbUser.email || '',
                  displayName: getUserDisplayName(sbUser) || 'Portal User',
                });
                setPendingInviteId('');
                if (claimed.school) {
                  const claimedSchool = claimed.school;
                  setActiveSchool(claimedSchool);
                  setAccessibleSchools((prev) =>
                    prev.some((s) => s.id === claimedSchool.id) ? prev : [claimedSchool, ...prev]
                  );
                }
                setActiveMember(claimed.member);
                setProfile((prev) => ({
                  uid: sbUser.id,
                  email: sbUser.email || prev?.email || '',
                  displayName: claimed.member.displayName || getUserDisplayName(sbUser) || prev?.displayName || 'Portal User',
                  role: claimed.member.role || prev?.role || 'Unassigned',
                  schoolId: claimed.invite.schoolId,
                  linkedStudentIds: claimed.member.linkedStudentIds || [],
                  employeeId: claimed.member.employeeId || prev?.employeeId,
                  status: 'active',
                  createdAt: prev?.createdAt || new Date().toISOString(),
                  updatedAt: new Date().toISOString(),
                }));
                lastHydratedKeyRef.current = `${sbUser.id}:${claimed.invite.schoolId}`;
                if (typeof window !== 'undefined') {
                  window.history.pushState({}, '', '/');
                }
                setSchoolPortalSlug('');
                setView('school_workspace');
                return;
              }

              const hydrated = await hydrateUserSession(sbUser, schoolMeta.id);
              const targetSchool = hydrated.schoolsList.find((s) => s.id === schoolMeta.id) || (await getSchoolById(schoolMeta.id));
              const belongsToSchool =
                hydrated.isSuper ||
                (targetSchool && targetSchool.ownerUid === sbUser.id) ||
                hydrated.userProf.schoolId === schoolMeta.id ||
                Boolean(hydrated.member && hydrated.member.schoolId === schoolMeta.id);

              if (!belongsToSchool || !targetSchool) {
                setActiveSchool(null);
                setActiveMember(null);
                throw new Error(
                  `Your account (${sbUser.email}) is not registered as a member of ${schoolMeta.name}. Sign in with the email you used when registering this school.`
                );
              }

              if (!hydrated.isSuper && isSchoolPlanExpired(targetSchool)) {
                await supabase.auth.signOut().catch(() => {});
                setUser(null);
                const expErr = new Error('Your subscription is expired. Reactivate your plan to log in again.') as Error & { code?: string };
                expErr.code = 'SUBSCRIPTION_EXPIRED';
                throw expErr;
              }

              setActiveSchool(targetSchool);
              if (typeof window !== 'undefined') {
                window.history.pushState({}, '', '/');
              }
              setSchoolPortalSlug('');
              setView('school_workspace');
            } finally {
              manualLoginInProgressRef.current = false;
            }
          }}
          onExitHome={() => {
            if (typeof window !== 'undefined') {
              window.history.pushState({}, '', '/');
            }
            setSchoolPortalSlug('');
            setView('landing');
          }}
          onSignOut={handleSignOut}
        />
        {portalAuthModalElement}
        <ReactivateSubscriptionModal
          open={Boolean(reactivateModalInfo)}
          info={reactivateModalInfo}
          defaultEmail={user?.email || ''}
          onClose={() => setReactivateModalInfo(null)}
        />
        <OfflineIndicator />
      </AppErrorBoundary>
    );
  }

  return (
    <AppErrorBoundary>
      {authError && (
        <div className="fixed top-4 right-4 z-50 flex items-center gap-3 max-w-sm rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800 shadow-lg">
          <span className="flex-1">{authError}</span>
          <button
            type="button"
            onClick={() => setAuthError('')}
            className="font-bold text-red-700 hover:text-red-900 cursor-pointer"
          >
            ✕
          </button>
        </div>
      )}

      {view === 'landing' && (
        <LandingPage
          plans={plans}
          pricingRules={pricingRules}
          announcements={announcements}
          isSignedIn={Boolean(user && isEmailConfirmed(user))}
          userEmail={user?.email}
          userName={getUserDisplayName(user)}
          userUid={user?.id}
          pendingInviteId={pendingInviteId}
          ownerAccountExists={ownerAccountExists}
          darkMode={darkMode}
          patronageModalTrigger={patronageModalTrigger}
          openApplyTrigger={openApplyTrigger}
          onToggleDark={() => setDarkMode(!darkMode)}
          onSignIn={handleOpenAuthModal}
          onRequireRegistrationAuth={handleOpenRegistrationAuth}
          onEnterWorkspace={handleEnterWorkspace}
          onStartRegistration={(plan, opts) => {
            if (plan) setPreselectedPlan(plan);
            setPreselectedModules(opts?.modules);
            setPreselectedStudents(opts?.studentCount);
            if (user && isEmailConfirmed(user)) {
              setView('onboarding');
            } else {
              handleOpenRegistrationAuth();
            }
          }}
        />
      )}

      {view === 'onboarding' && user && (
        <OnboardingWizard
          ownerUid={user.id}
          ownerEmail={user.email || ''}
          ownerName={getUserDisplayName(user) || 'Administrator'}
          plans={plans}
          pricingRules={pricingRules}
          initialPlan={preselectedPlan}
          initialModules={preselectedModules}
          initialStudentCount={preselectedStudents}
          onCancel={() => {
            if (isSuperAdmin) {
              setActiveSchool(null);
              setView('super_admin');
            } else {
              setView(activeSchool ? 'school_workspace' : 'landing');
            }
          }}
          onComplete={(newSchool) => {
            setAccessibleSchools((prev) => [newSchool, ...prev]);
            if (isSuperAdmin) {
              // System Owner must explicitly click "Enter Portal" to enter a school
              setActiveSchool(null);
              setActiveMember(null);
              setView('super_admin');
            } else {
              setActiveSchool(newSchool);
              setView('school_workspace');
            }
          }}
        />
      )}

      {view === 'super_admin' && user && isSuperAdmin && (
        <div className="min-h-screen bg-slate-50 dark:bg-slate-950 overflow-x-clip">
          <header className="border-b border-slate-200 bg-white px-4 sm:px-6 py-3 dark:border-slate-800 dark:bg-slate-900">
            <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 sm:gap-4 min-w-0">
                <button
                  type="button"
                  onClick={() => setView('landing')}
                  className="font-display text-lg font-extrabold text-emerald-900 dark:text-emerald-400 cursor-pointer shrink-0"
                >
                  EDUGAP
                </button>
                <span className="text-xs text-slate-500 truncate max-w-[180px] sm:max-w-none">
                  {isPlatformOwner ? 'Super Admin' : platformRoleLabel || 'Platform Team'} · {user.email}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <PWAInstallButton label="Install App" />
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
            actorUid={user.id}
            actorEmail={user.email || SUPER_ADMIN_EMAIL}
            isPlatformOwner={isPlatformOwner}
            platformRole={isPlatformOwner ? 'Platform Super Admin' : platformRoleLabel}
            platformPermissions={platformPermissions}
            setupWarning={setupWarning}
            onClearSetupWarning={() => setSetupWarning('')}
            onRefreshConfig={loadPlatform}
            onOpenSchool={(school) => {
              if (!isPlatformOwner) return;
              setActiveSchool(school);
              setView('school_workspace');
            }}
            onRegisterNewSchool={() => setView('onboarding')}
          />
        </div>
      )}

      {view === 'school_workspace' && user && activeSchool && isWorkspaceLocked && (
        <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950 p-6">
          <Card className="p-8 max-w-lg w-full space-y-5 border-amber-300 dark:border-amber-800">
            <div className="flex items-center gap-3">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                {activeMember?.status === 'pending_approval' || profile?.status === 'pending' ? (
                  <Clock className="h-6 w-6" />
                ) : (
                  <ShieldAlert className="h-6 w-6" />
                )}
              </div>
              <div>
                <h2 className="font-display text-lg font-bold text-slate-950 dark:text-white">
                  {isNonTeachingBlocked
                    ? 'No Portal Login for Non-Teaching Staff'
                    : activeMember?.status === 'pending_approval' || profile?.status === 'pending'
                      ? 'Account Pending School Administrator Approval'
                      : activeMember?.status === 'suspended' || profile?.status === 'suspended'
                        ? 'Staff / Member Account Suspended'
                        : activeSchool.approved !== true
                          ? 'School Registration Awaiting Platform Approval'
                          : isSchoolExpired
                            ? 'Your Subscription Is Expired'
                            : 'School Workspace Suspended'}
                </h2>
                <p className="text-xs text-slate-500">
                  {activeSchool.name} ({activeSchool.schoolCode}) · Signed in as {user.email}
                </p>
              </div>
            </div>

            <div className="rounded-lg bg-slate-100 dark:bg-slate-800/70 p-4 text-xs text-slate-700 dark:text-slate-200 space-y-1.5">
              {isNonTeachingBlocked ? (
                <p>
                  Non-teaching staff do not need to log in to this portal. Whenever payroll is ready,{' '}
                  <strong>{activeSchool.name}</strong> sends a personal <strong>payslip link by SMS</strong> to your
                  phone — simply tap that link to view and download your PDF payslip anytime.
                </p>
              ) : activeMember?.status === 'pending_approval' || profile?.status === 'pending' ? (
                <p>
                  Your staff registration request has been submitted and your email is verified. For school security,
                  access to records remains locked until your School Administrator approves your account and assigns your
                  portal role.
                </p>
              ) : activeMember?.status === 'suspended' || profile?.status === 'suspended' ? (
                <p>
                  Your user access to <strong>{activeSchool.name}</strong> is currently suspended. Contact your School
                  Administrator to restore access.
                </p>
              ) : activeSchool.approved !== true ? (
                <p>
                  This school application is pending verification and activation by the CEO of EduGap. Once
                  approved, your School Administrator will receive the activation link via email/SMS.
                </p>
              ) : isSchoolExpired ? (
                <>
                  <p className="flex items-center gap-1.5 font-semibold text-red-700 dark:text-red-400">
                    <AlertTriangle className="h-4 w-4" /> Your subscription is expired
                  </p>
                  <p>
                    Access to <strong>{activeSchool.name}</strong> is locked because your subscription plan expired
                    {getSchoolExpiryIso(activeSchool)
                      ? ` on ${new Date(getSchoolExpiryIso(activeSchool)!).toLocaleDateString()}`
                      : ''}
                    . Reactivate your subscription to regain access to your school workspace.
                  </p>
                </>
              ) : (
                <>
                  <p className="flex items-center gap-1.5 font-semibold text-red-700 dark:text-red-400">
                    <AlertTriangle className="h-4 w-4" /> Workspace Access Temporarily Suspended
                  </p>
                  <p>
                    Reason: {activeSchool.statusReason || 'Subscription or administrative suspension by CEO of EduGap.'}
                  </p>
                </>
              )}
            </div>

            <div className="flex flex-wrap justify-end gap-2">
              {accessibleSchools.length > 1 && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    const next = accessibleSchools.find((s) => s.id !== activeSchool.id);
                    if (next) setActiveSchool(next);
                  }}
                >
                  Switch School
                </Button>
              )}
              {isSchoolExpired && (
                <Button
                  size="sm"
                  className="bg-red-600 text-white hover:bg-red-700"
                  onClick={() =>
                    setReactivateModalInfo({
                      schoolId: activeSchool.id,
                      schoolName: activeSchool.name,
                      schoolCode: activeSchool.schoolCode,
                      expiredAt: getSchoolExpiryIso(activeSchool),
                    })
                  }
                >
                  <RefreshCw className="h-3.5 w-3.5" /> Reactivate Subscription
                </Button>
              )}
              <Button size="sm" variant="outline" onClick={() => setView('landing')}>
                Back to Home
              </Button>
              <Button size="sm" variant="gold" onClick={handleSignOut}>
                <LogOut className="h-3.5 w-3.5" /> Sign Out
              </Button>
            </div>
          </Card>
        </div>
      )}

      {view === 'school_workspace' && user && activeSchool && !isWorkspaceLocked && (
        <SchoolWorkspace
          school={activeSchool}
          allAccessibleSchools={accessibleSchools}
          isSuperAdmin={isPlatformOwner}
          memberRole={resolvedMemberRole}
          linkedStudentIds={resolvedLinkedStudentIds}
          linkedEmployeeId={resolvedEmployeeId}
          actorUid={user.id}
          actorEmail={user.email || ''}
          darkMode={darkMode}
          mustChangePasswordInitial={Boolean(user.user_metadata?.mustChangePassword)}
          showAdminActivationBanner={activateAdminMode}
          ownerPricingRules={pricingRules}
          onToggleDark={() => {
            const next = !darkMode;
            setDarkMode(next);
            try {
              window.localStorage.setItem('edugap_workspace_theme', next ? 'dark' : 'light');
            } catch {
              // ignore storage quota errors
            }
          }}
          onSwitchSchool={(sch) => setActiveSchool(sch)}
          onSchoolUpdated={(updated) =>
            setActiveSchool((prev) => (prev && prev.id === updated.id ? updated : prev))
          }
          onRegisterNewSchool={() => setView('onboarding')}
          onSignOut={handleSignOut}
        />
      )}

      {view === 'school_workspace' && user && !activeSchool && (
        <div className="min-h-screen flex items-center justify-center p-6">
          <Card className="p-6 max-w-md text-center space-y-4">
            <h2 className="font-display text-lg font-bold">
              {profile?.status === 'pending'
                ? 'Registration Pending Approval'
                : profile?.status === 'suspended'
                  ? 'Account Suspended'
                  : 'No School Tenant Selected'}
            </h2>
            <p className="text-xs text-slate-500">
              {profile?.status === 'pending'
                ? 'Your staff registration is awaiting School Administrator approval.'
                : profile?.status === 'suspended'
                  ? 'Your account is currently suspended. Contact your School Administrator or EDUGAP Support.'
                  : 'Register a new school tenant or activate an invite code to launch your EDUGAP workspace.'}
            </p>
            <div className="flex justify-center gap-2">
              {!isMemberBlocked && (
                <>
                  <Button variant="outline" onClick={() => handleOpenAuthModal()}>Activate Invite</Button>
                  {isPlatformOwner && (
                    <Button onClick={() => setView('onboarding')}>Register School</Button>
                  )}
                </>
              )}
              <Button variant="ghost" onClick={handleSignOut}>Sign Out</Button>
            </div>
          </Card>
        </div>
      )}

      {portalAuthModalElement}

      <ReactivateSubscriptionModal
        open={Boolean(reactivateModalInfo)}
        info={reactivateModalInfo}
        defaultEmail={user?.email || ''}
        onClose={() => setReactivateModalInfo(null)}
      />

      {/* Supabase Password Recovery Modal */}
      <Modal
        open={recoveryOpen}
        onClose={() => setRecoveryOpen(false)}
        title="Set Your New EDUGAP Password"
        subtitle="Complete your Supabase password reset request"
        maxWidth="max-w-md"
      >
        <form onSubmit={handleCompletePasswordRecovery} className="space-y-3 text-xs">
          <div>
            <label className="block font-medium mb-1">New Password (min 6 characters)</label>
            <Input
              type="password"
              required
              minLength={6}
              value={recoveryPassword}
              onChange={(e) => setRecoveryPassword(e.target.value)}
            />
          </div>
          <div>
            <label className="block font-medium mb-1">Confirm New Password</label>
            <Input
              type="password"
              required
              minLength={6}
              value={recoveryConfirm}
              onChange={(e) => setRecoveryConfirm(e.target.value)}
            />
          </div>
          {recoveryNotice && (
            <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-emerald-900">
              {recoveryNotice}
            </div>
          )}
          {recoveryError && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-red-800">
              {recoveryError}
            </div>
          )}
          <div className="flex justify-end gap-2 pt-1">
            <Button type="button" variant="outline" onClick={() => setRecoveryOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={recoveryBusy}>
              <KeyRound className="h-3.5 w-3.5" />
              {recoveryBusy ? 'Saving...' : 'Update Password'}
            </Button>
          </div>
        </form>
      </Modal>

      <OfflineIndicator />
    </AppErrorBoundary>
  );
}
