import React, { useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  BadgeDollarSign,
  Briefcase,
  Building2,
  CheckCircle2,
  ClipboardList,
  Clock,
  Copy,
  Crown,
  Database,
  Eye,
  FileCheck2,
  FileText,
  Globe,
  GraduationCap,
  Headphones,
  KeyRound,
  Lock,
  Mail,
  MapPin,
  Megaphone,
  MessageCircle,
  MessageSquare,
  PauseCircle,
  Pencil,
  Phone,
  Plus,
  RefreshCw,
  Send,
  Shield,
  ShieldCheck,
  Smartphone,
  Ticket,
  Trash2,
  TrendingUp,
  Upload,
  UserPlus,
  Users,
  Wallet,
  XCircle,
} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import type {
  AdminSenderIdRequest,
  ModuleKey,
  PatronageLead,
  PlatformActivity,
  PlatformGatewaySettingsStatus,
  PlatformPermissionKey,
  PlatformPricingRules,
  PortalInvite,
  PricingModelType,
  School,
  SchoolApplication,
  SchoolApplicationStatus,
  SmsTopUpPackage,
  SubscriptionPlanConfig,
  SubscriptionPlanId,
  SubscriptionStatus,
  SupportTicket,
  UserProfile,
} from '../types/edugap';
import {
  ALL_MODULES,
  approveSchoolApplication,
  calculateSchoolSubscriptionQuote,
  clearPlatformActivitiesViaApi,
  createPortalInvite,
  deletePlatformActivityViaApi,
  deletePlatformLeadViaApi,
  deletePlatformTicketViaApi,
  deleteSchoolApplicationByAdmin,
  deleteSchoolByAdmin,
  deleteUserByAdmin,
  DEFAULT_PRIVACY_POLICY_TEXT,
  DEFAULT_PRIVACY_POLICY_TITLE,
  DEFAULT_SMS_TOPUP_PACKAGES,
  fetchPlatformWorkspaceData,
  getPlatformGatewaySettings,
  importMigratedSnapshot,
  listAdminSenderIdRequests,
  listSchoolInvitesViaAdminApi,
  resendPortalInviteSms,
  revokePortalInvite,
  savePlatformConfigViaApi,
  savePlatformGatewaySettings,
  suspendOrReactivateSchool,
  updatePlatformLeadStatusViaApi,
  updatePlatformTicketStatusViaApi,
  updateSchoolApplicationStatus,
  updateSchoolMetaViaAdminApi,
  updateSchoolSmsQuota,
  updateUserStatusByAdmin,
} from '../services/edugapService';
import { hasClientPlatformPerm } from '../lib/platformRbac';
import { buildApiUrl, parseJsonResponse, safeReadJsonOrNull, supabase } from '../lib/supabase';
import { isSchoolPlanExpired } from '../lib/subscription';
import { formatMoney } from '../lib/utils';
import {
  buildGmailComposeHref,
  buildGoogleMapsHref,
  buildTelHref,
  buildWhatsAppHref,
  isValidGoogleMapsUrl,
  isValidWhatsAppInput,
  WhatsAppButton,
  WhatsAppIcon,
} from '../lib/whatsapp';
import { Button, Card, Input, Modal, Select, Textarea } from './ui/Primitives';
import { PlatformTeamManager } from './superadmin/PlatformTeamManager';
import { LandingPageEditor } from './superadmin/LandingPageEditor';
import { RecruitmentPanel } from './superadmin/RecruitmentPanel';
import { SenderIdRequestsPanel } from './superadmin/SenderIdRequestsPanel';

interface SuperAdminPortalProps {
  plans: SubscriptionPlanConfig[];
  pricingRules: PlatformPricingRules;
  announcements: { id: string; title: string; body: string; createdAt: string }[];
  defaultTrialDays: number;
  actorUid: string;
  actorEmail?: string;
  isPlatformOwner?: boolean;
  platformRole?: string;
  platformPermissions?: string[];
  setupWarning?: string;
  onClearSetupWarning?: () => void;
  onRefreshConfig: () => Promise<void>;
  onOpenSchool: (school: School) => void;
  onRegisterNewSchool: () => void;
}

export const SuperAdminPortal: React.FC<SuperAdminPortalProps> = ({
  plans,
  pricingRules,
  announcements,
  defaultTrialDays,
  actorUid,
  actorEmail = '',
  isPlatformOwner = true,
  platformRole = 'Platform Super Admin',
  platformPermissions = [],
  setupWarning = '',
  onClearSetupWarning,
  onRefreshConfig,
  onOpenSchool,
  onRegisterNewSchool,
}) => {
  const can = (perm: PlatformPermissionKey) =>
    hasClientPlatformPerm(isPlatformOwner, platformPermissions, perm);

  const [tab, setTab] = useState<
    | 'schools'
    | 'applications'
    | 'leads'
    | 'packages'
    | 'tickets'
    | 'announcements'
    | 'privacy'
    | 'contact'
    | 'website'
    | 'activities'
    | 'recruitment'
    | 'senderIds'
    | 'team'
    | 'gateways'
    | 'migration'
  >('schools');
  const [schools, setSchools] = useState<School[]>([]);
  const [applications, setApplications] = useState<SchoolApplication[]>([]);
  const [activities, setActivities] = useState<PlatformActivity[]>([]);
  const [senderIdRequests, setSenderIdRequests] = useState<AdminSenderIdRequest[]>([]);
  const [loadingSenderIds, setLoadingSenderIds] = useState(false);
  const [aggregates, setAggregates] = useState({
    totalAdmins: 0,
    totalStaff: 0,
    totalStudents: 0,
    totalParents: 0,
  });
  const [appStatusFilter, setAppStatusFilter] = useState<'All' | SchoolApplicationStatus>('All');
  const [reviewingApp, setReviewingApp] = useState<SchoolApplication | null>(null);
  const [reviewActionNote, setReviewActionNote] = useState('');
  const [appActionBusy, setAppActionBusy] = useState(false);
  const [approvedResult, setApprovedResult] = useState<{
    schoolId: string;
    schoolName: string;
    schoolCode: string;
    inviteId: string;
    targetPhone?: string;
    activationUrl: string;
    activationCode: string;
    temporaryPassword?: string;
    accountStatus?: string;
    smsStatus: string;
    smsDetail?: string;
    smsSandbox?: boolean;
    emailStatus?: string;
  } | null>(null);
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [leads, setLeads] = useState<PatronageLead[]>([]);
  const [tickets, setTickets] = useState<SupportTicket[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [gatewayStatus, setGatewayStatus] = useState<{
    arkesel?: boolean;
    paystack?: boolean;
    hubtel?: boolean;
    mtnMomo?: boolean;
    gatewaySchemaReady?: boolean;
    modes?: {
      arkeselSandbox?: boolean;
      paystackMode?: string;
      hubtelPosEnvConfigured?: boolean;
      mtnMomoEnvironment?: string;
    };
  }>({});
  const [gatewayProbeResults, setGatewayProbeResults] = useState<
    Record<string, { testing: boolean; ok?: boolean; message?: string }>
  >({});
  const [editablePlans, setEditablePlans] = useState<SubscriptionPlanConfig[]>(plans);
  const [editablePricing, setEditablePricing] = useState<PlatformPricingRules>(pricingRules);
  const [trialDays, setTrialDays] = useState(defaultTrialDays);
  const [newAnnouncement, setNewAnnouncement] = useState({ title: '', body: '' });
  const [privacyPolicyTitle, setPrivacyPolicyTitle] = useState(
    pricingRules.privacyPolicyTitle || DEFAULT_PRIVACY_POLICY_TITLE
  );
  const [privacyPolicyText, setPrivacyPolicyText] = useState(
    pricingRules.privacyPolicyText || DEFAULT_PRIVACY_POLICY_TEXT
  );
  const [savingPrivacyPolicy, setSavingPrivacyPolicy] = useState(false);
  const [ownerWaPhone, setOwnerWaPhone] = useState(pricingRules.ownerWhatsAppPhone || '');
  const [ownerWaUrl, setOwnerWaUrl] = useState(pricingRules.ownerWhatsAppUrl || '');
  const [ownerCallPhone, setOwnerCallPhone] = useState(pricingRules.ownerPhone || '');
  const [ownerEmailAddr, setOwnerEmailAddr] = useState(pricingRules.ownerEmail || '');
  const [ownerLocationText, setOwnerLocationText] = useState(pricingRules.ownerLocation || '');
  const [ownerMapLink, setOwnerMapLink] = useState(pricingRules.ownerMapUrl || '');
  const [savingOwnerContact, setSavingOwnerContact] = useState(false);
  const [ownerContactError, setOwnerContactError] = useState('');
  const [statusMessage, setStatusMessage] = useState('');

  // Custom school price override modal
  const [priceModalSchool, setPriceModalSchool] = useState<School | null>(null);
  const [overrideAmountInput, setOverrideAmountInput] = useState('');

  // Per-school SMS Quota & Credit Limit modal
  const [smsQuotaModalSchool, setSmsQuotaModalSchool] = useState<School | null>(null);
  const [smsLimitInput, setSmsLimitInput] = useState('100');
  const [smsCreditsInput, setSmsCreditsInput] = useState('100');
  const [savingSmsQuota, setSavingSmsQuota] = useState(false);

  // Permanent school deletion modal (System Owner only)
  const [deleteModalSchool, setDeleteModalSchool] = useState<School | null>(null);
  const [deleteConfirmInput, setDeleteConfirmInput] = useState('');
  const [deleteSchoolUsers, setDeleteSchoolUsers] = useState(true);
  const [deleteError, setDeleteError] = useState('');
  const [deletingSchool, setDeletingSchool] = useState(false);

  // Permanent school registration request deletion modal (System Owner only)
  const [deleteModalApp, setDeleteModalApp] = useState<SchoolApplication | null>(null);
  const [deleteAppConfirmInput, setDeleteAppConfirmInput] = useState('');
  const [deleteAppAlsoSchool, setDeleteAppAlsoSchool] = useState(true);
  const [deleteAppError, setDeleteAppError] = useState('');
  const [deletingApp, setDeletingApp] = useState(false);

  // Permanent user deletion modal (System Owner / manage_users)
  const [deleteModalUser, setDeleteModalUser] = useState<UserProfile | null>(null);
  const [deleteUserConfirmInput, setDeleteUserConfirmInput] = useState('');
  const [deleteUserError, setDeleteUserError] = useState('');
  const [deletingUser, setDeletingUser] = useState(false);

  // Inline permanent delete confirmations for leads, tickets, announcements, and activity logs
  const [confirmDeleteLeadId, setConfirmDeleteLeadId] = useState<string | null>(null);
  const [deletingLeadId, setDeletingLeadId] = useState<string | null>(null);
  const [confirmDeleteTicketId, setConfirmDeleteTicketId] = useState<string | null>(null);
  const [deletingTicketId, setDeletingTicketId] = useState<string | null>(null);
  const [confirmDeleteAnnouncementId, setConfirmDeleteAnnouncementId] = useState<string | null>(null);
  const [deletingAnnouncementId, setDeletingAnnouncementId] = useState<string | null>(null);
  const [confirmDeleteActivityId, setConfirmDeleteActivityId] = useState<string | null>(null);
  const [confirmClearAllActivities, setConfirmClearAllActivities] = useState(false);
  const [deletingActivityId, setDeletingActivityId] = useState<string | null>(null);

  // Platform Owner single SMS API Key + Platform Billing Gateways state
  const [platformGwStatus, setPlatformGwStatus] = useState<PlatformGatewaySettingsStatus | null>(null);
  const [savingGw, setSavingGw] = useState(false);
  const [gwSaveAlert, setGwSaveAlert] = useState<{ ok: boolean; text: string } | null>(null);
  const [gwForm, setGwForm] = useState({
    arkeselApiKey: '',
    arkeselSandbox: false,
    arkeselDefaultSenderId: '',
    paystackPublicKey: '',
    paystackSecretKey: '',
    hubtelClientId: '',
    hubtelClientSecret: '',
    hubtelPosId: '',
    mtnMomoSubKey: '',
    mtnMomoApiUser: '',
    mtnMomoApiKey: '',
    mtnMomoEnvironment: 'sandbox' as 'sandbox' | 'live',
  });

  // Assign School Administrator modal
  const [adminModalSchool, setAdminModalSchool] = useState<School | null>(null);
  const [adminInvites, setAdminInvites] = useState<PortalInvite[]>([]);
  const [adminInviteForm, setAdminInviteForm] = useState({
    targetName: '',
    targetEmail: '',
    targetPhone: '',
    sendSms: true,
  });
  const [latestAdminUrl, setLatestAdminUrl] = useState('');
  const [latestAdminInviteId, setLatestAdminInviteId] = useState('');
  const [latestAdminTempPassword, setLatestAdminTempPassword] = useState('');
  const [latestAdminNote, setLatestAdminNote] = useState('');
  const [latestAdminSmsResult, setLatestAdminSmsResult] = useState<{
    status: string;
    detail?: string;
    error?: string;
    sandbox?: boolean;
  } | null>(null);
  const [adminModalError, setAdminModalError] = useState('');
  const [resendingInviteId, setResendingInviteId] = useState('');
  const [assigningAdmin, setAssigningAdmin] = useState(false);

  // Platform Owner Authenticator App 2FA (TOTP MFA) state
  const [mfaFactors, setMfaFactors] = useState<{ id: string; friendly_name?: string; status: string }[]>([]);
  const [mfaLoading, setMfaLoading] = useState(false);
  const [mfaEnrollData, setMfaEnrollData] = useState<{
    factorId: string;
    qrCodeUri: string;
    secret: string;
  } | null>(null);
  const [mfaVerifyCode, setMfaVerifyCode] = useState('');
  const [mfaMessage, setMfaMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [ownerAccessCodeActive, setOwnerAccessCodeActive] = useState<boolean | null>(null);

  // Firestore -> Supabase migration importer state
  const [migrationJson, setMigrationJson] = useState('');
  const [migrationBusy, setMigrationBusy] = useState(false);
  const [migrationResult, setMigrationResult] = useState<{
    schoolsImported: number;
    usersProvisioned: number;
    tenantRecordsImported: number;
    warnings: string[];
  } | null>(null);

  const [loadWarning, setLoadWarning] = useState('');

  const loadSenderIdRequests = async () => {
    if (!can('manage_schools')) return;
    setLoadingSenderIds(true);
    try {
      const list = await listAdminSenderIdRequests();
      setSenderIdRequests(list);
    } catch {
      // keep existing state on transient error
    } finally {
      setLoadingSenderIds(false);
    }
  };

  const loadData = async () => {
    setLoading(true);
    setLoadWarning('');
    try {
      const [workspaceRes, gwRes, platGw, sbStatus, senderReqRes] = await Promise.all([
        fetchPlatformWorkspaceData().catch((err) => {
          setLoadWarning(
            err instanceof Error
              ? err.message
              : 'Database tables may not be initialized yet. Run supabase/migrations/001_edugap_schema_and_rls.sql in Supabase SQL Editor.'
          );
          return null;
        }),
        isPlatformOwner
          ? fetch(buildApiUrl('/api/integrations/status'))
              .then((r) => (r.ok ? safeReadJsonOrNull<Record<string, unknown>>(r) : null))
              .then((d) => d || {})
              .catch(() => ({}))
          : Promise.resolve({}),
        isPlatformOwner ? getPlatformGatewaySettings().catch(() => null) : Promise.resolve(null),
        fetch(buildApiUrl('/api/supabase/status'))
          .then((r) => (r.ok ? safeReadJsonOrNull<{ serverConfigured?: boolean }>(r) : null))
          .catch(() => null),
        can('manage_schools') ? listAdminSenderIdRequests().catch(() => null) : Promise.resolve(null),
      ]);
      if (sbStatus?.serverConfigured && onClearSetupWarning) {
        onClearSetupWarning();
      }
      if (workspaceRes) {
        setSchools(workspaceRes.schools);
        setApplications(workspaceRes.applications);
        setActivities(workspaceRes.activities);
        setTickets(workspaceRes.tickets);
        setUsers(workspaceRes.users);
        setLeads(workspaceRes.leads);
        setAggregates(workspaceRes.aggregates);
      }
      if (senderReqRes) {
        setSenderIdRequests(senderReqRes);
      }
      setGatewayStatus(gwRes as typeof gatewayStatus);
      if (platGw) {
        setPlatformGwStatus(platGw);
        setGwForm((prev) => ({
          ...prev,
          arkeselSandbox: platGw.arkeselSandbox,
          arkeselDefaultSenderId: platGw.arkeselDefaultSenderId || '',
          paystackPublicKey: platGw.billing.paystackPublicKey || '',
          hubtelPosId: platGw.billing.hubtelPosId || '',
          mtnMomoEnvironment: platGw.billing.mtnMomoEnvironment || 'sandbox',
        }));
      }
    } finally {
      setLoading(false);
    }
  };

  const handleProbeGateway = async (gatewayKey: 'arkesel' | 'paystack' | 'hubtel' | 'mtnMomo') => {
    setGatewayProbeResults((prev) => ({
      ...prev,
      [gatewayKey]: { testing: true },
    }));
    try {
      const res = await fetch(buildApiUrl('/api/integrations/test'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ gateway: gatewayKey }),
      });
      const data = await parseJsonResponse<{
        ok?: boolean;
        error?: string;
        missingEnv?: string[];
        details?: { message?: string; error?: string; status?: unknown; data?: unknown };
      }>(res, '/api/integrations/test');
      const message = data.ok
        ? data.details?.message || 'Authenticated successfully with provider.'
        : data.error || data.details?.error || `Provider check returned HTTP ${res.status}.`;
      setGatewayProbeResults((prev) => ({
        ...prev,
        [gatewayKey]: { testing: false, ok: Boolean(data.ok), message },
      }));
    } catch (err) {
      setGatewayProbeResults((prev) => ({
        ...prev,
        [gatewayKey]: {
          testing: false,
          ok: false,
          message: err instanceof Error ? err.message : 'Unable to reach test endpoint.',
        },
      }));
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  useEffect(() => {
    setEditablePlans(plans);
    setEditablePricing(pricingRules);
    setTrialDays(defaultTrialDays);
    setOwnerWaPhone(pricingRules.ownerWhatsAppPhone || '');
    setOwnerWaUrl(pricingRules.ownerWhatsAppUrl || '');
    setOwnerCallPhone(pricingRules.ownerPhone || '');
    setOwnerEmailAddr(pricingRules.ownerEmail || '');
    setOwnerLocationText(pricingRules.ownerLocation || '');
    setOwnerMapLink(pricingRules.ownerMapUrl || '');
  }, [plans, pricingRules, defaultTrialDays]);

  const handleToggleSchoolStatus = async (school: School, nextStatus: SubscriptionStatus) => {
    const expired = isSchoolPlanExpired(school);
    const res = await suspendOrReactivateSchool({
      school,
      suspend: nextStatus === 'suspended',
      reason: nextStatus === 'suspended' ? 'Suspended by CEO of EduGap' : undefined,
      extendDays: nextStatus === 'active' && expired ? 30 : undefined,
      actorUid,
      actorEmail,
    });
    setStatusMessage(
      nextStatus === 'suspended'
        ? `Suspended ${school.name}.`
        : res.subscriptionExpiresAt
          ? `Reactivated ${school.name} (extended through ${res.subscriptionExpiresAt.slice(0, 10)}).`
          : `Reactivated ${school.name}.`
    );
    await loadData();
  };

  const handleConfirmDeleteSchool = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!deleteModalSchool) return;
    setDeleteError('');
    const trimmed = deleteConfirmInput.trim();
    const matches =
      trimmed.toLowerCase() === deleteModalSchool.name.trim().toLowerCase() ||
      trimmed.toLowerCase() === deleteModalSchool.schoolCode.trim().toLowerCase();
    if (!matches) {
      setDeleteError(
        `Please type "${deleteModalSchool.name}" or "${deleteModalSchool.schoolCode}" to confirm permanent deletion.`
      );
      return;
    }
    setDeletingSchool(true);
    try {
      const deletedName = deleteModalSchool.name;
      const deletedCode = deleteModalSchool.schoolCode;
      const delRes = await deleteSchoolByAdmin({
        schoolId: deleteModalSchool.id,
        confirmText: trimmed,
        deleteExclusiveUsers: deleteSchoolUsers,
      });
      setDeleteModalSchool(null);
      setDeleteConfirmInput('');
      setDeleteSchoolUsers(true);
      setDeleteError('');
      setStatusMessage(
        `Permanently deleted ${deletedName} (${deletedCode}) and all its Supabase records${
          delRes.deletedUsersCount ? ` (${delRes.deletedUsersCount} exclusive user account(s) removed)` : ''
        }.`
      );
      await loadData();
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : 'Unable to delete school.');
    } finally {
      setDeletingSchool(false);
    }
  };

  const handleConfirmDeleteUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!deleteModalUser) return;
    setDeleteUserError('');
    const trimmed = deleteUserConfirmInput.trim().toLowerCase();
    const expectedEmail = (deleteModalUser.email || '').trim().toLowerCase();
    if (expectedEmail && trimmed !== expectedEmail) {
      setDeleteUserError(`Please type "${deleteModalUser.email}" to confirm permanent deletion.`);
      return;
    }
    setDeletingUser(true);
    try {
      const targetEmail = deleteModalUser.email;
      await deleteUserByAdmin({
        uid: deleteModalUser.uid,
        email: targetEmail,
      });
      setDeleteModalUser(null);
      setDeleteUserConfirmInput('');
      setDeleteUserError('');
      setStatusMessage(
        `Permanently deleted ${targetEmail} from the system, database tables, and Supabase Auth.`
      );
      await loadData();
    } catch (err) {
      setDeleteUserError(err instanceof Error ? err.message : 'Unable to delete user.');
    } finally {
      setDeletingUser(false);
    }
  };

  const handleDeleteAnnouncement = async (announcementId: string) => {
    setDeletingAnnouncementId(announcementId);
    try {
      const next = announcements.filter((a) => a.id !== announcementId);
      await savePlatformConfigViaApi({
        section: 'announcements',
        announcements: next,
      });
      setConfirmDeleteAnnouncementId(null);
      setStatusMessage('Announcement permanently deleted from Supabase.');
      await onRefreshConfig();
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : 'Unable to delete announcement.');
    } finally {
      setDeletingAnnouncementId(null);
    }
  };

  const openDeleteAppModal = (app: SchoolApplication) => {
    setDeleteModalApp(app);
    setDeleteAppConfirmInput('');
    setDeleteAppAlsoSchool(Boolean(app.approvedSchoolId && schools.some((s) => s.id === app.approvedSchoolId)));
    setDeleteAppError('');
  };

  const handleConfirmDeleteApp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!deleteModalApp) return;
    setDeleteAppError('');
    const linkedSchool = deleteModalApp.approvedSchoolId
      ? schools.find((s) => s.id === deleteModalApp.approvedSchoolId) || null
      : null;
    const trimmed = deleteAppConfirmInput.trim().toLowerCase();
    const matches =
      Boolean(trimmed) &&
      (trimmed === deleteModalApp.schoolName.trim().toLowerCase() ||
        trimmed === deleteModalApp.referenceNumber.trim().toLowerCase() ||
        (linkedSchool &&
          (trimmed === linkedSchool.name.trim().toLowerCase() ||
            trimmed === linkedSchool.schoolCode.trim().toLowerCase())));
    if (!matches) {
      setDeleteAppError(
        `Please type "${deleteModalApp.schoolName}" or "${deleteModalApp.referenceNumber}" to confirm deletion.`
      );
      return;
    }
    setDeletingApp(true);
    try {
      const deletedName = deleteModalApp.schoolName;
      const deletedRef = deleteModalApp.referenceNumber;
      const res = await deleteSchoolApplicationByAdmin({
        applicationId: deleteModalApp.id,
        confirmText: deleteAppConfirmInput.trim(),
        deleteLinkedSchool: Boolean(linkedSchool && deleteAppAlsoSchool),
      });
      setDeleteModalApp(null);
      setDeleteAppConfirmInput('');
      setDeleteAppError('');
      if (reviewingApp?.id === deleteModalApp.id) {
        setReviewingApp(null);
      }
      setStatusMessage(
        res.deletedLinkedSchoolId
          ? `Permanently deleted registration request for ${deletedName} (${deletedRef}) and its linked school tenant.`
          : `Deleted school registration request for ${deletedName} (${deletedRef}).`
      );
      await loadData();
    } catch (err) {
      setDeleteAppError(
        err instanceof Error ? err.message : 'Unable to delete school registration request.'
      );
    } finally {
      setDeletingApp(false);
    }
  };

  const handleApproveApplication = async (app: SchoolApplication) => {
    setAppActionBusy(true);
    try {
      const res = await approveSchoolApplication({
        application: app,
        actorUid,
        actorEmail,
      });
      setApprovedResult({
        schoolId: res.school.id,
        schoolName: res.school.name,
        schoolCode: res.school.schoolCode,
        inviteId: res.inviteId,
        targetPhone: res.targetPhone || app.proposedAdminPhone || app.phone,
        activationUrl: res.activationUrl,
        activationCode: res.activationCode,
        temporaryPassword: res.temporaryPassword,
        accountStatus: res.accountStatus,
        smsStatus: res.smsResult.status,
        smsDetail: res.smsResult.detail || res.smsResult.error,
        smsSandbox: res.smsResult.sandbox,
        emailStatus: res.emailStatus,
      });
      setReviewingApp(null);
      const isExistingSignup = res.accountStatus === 'existing_signup';
      setStatusMessage(
        res.smsResult.sandbox
          ? `Approved ${res.school.name} (${res.school.schoolCode}), but SMS was simulated in Sandbox Mode — disable Sandbox Mode in Gateways to deliver real SMS.`
          : res.smsResult.status === 'delivered'
            ? isExistingSignup
              ? `Approved ${res.school.name} (${res.school.schoolCode}). School portal link sent via SMS — user signs in with their signup email and password.`
              : `Approved ${res.school.name} (${res.school.schoolCode}). School portal link and temporary password sent via SMS.`
            : `Approved ${res.school.name} (${res.school.schoolCode}). SMS failed: ${
                res.smsResult.error || res.smsResult.detail || res.smsResult.status
              }`
      );
      await loadData();
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : 'Unable to approve application.');
    } finally {
      setAppActionBusy(false);
    }
  };

  const handleResendApprovedSchoolSms = async () => {
    if (!approvedResult?.schoolId || !approvedResult.inviteId) return;
    setResendingInviteId(approvedResult.inviteId);
    try {
      const res = await resendPortalInviteSms({
        schoolId: approvedResult.schoolId,
        inviteId: approvedResult.inviteId,
        phone: approvedResult.targetPhone || undefined,
        regeneratePassword: false,
      });
      setApprovedResult((prev) =>
        prev
          ? {
              ...prev,
              activationUrl: res.signupUrl || prev.activationUrl,
              targetPhone: res.targetPhone || prev.targetPhone,
              smsStatus: res.smsResult.status,
              smsDetail: res.smsResult.detail || res.smsResult.error,
              smsSandbox: res.smsResult.sandbox,
            }
          : prev
      );
      setStatusMessage(
        res.smsResult.sandbox
          ? 'SMS simulated in Sandbox Mode — disable Sandbox Mode in Gateways to deliver live SMS.'
          : res.smsResult.status === 'delivered'
            ? `School portal link SMS resent to ${res.targetPhone || approvedResult.targetPhone || 'administrator'}.`
            : `SMS resend failed: ${res.smsResult.error || res.smsResult.detail || res.smsResult.status}`
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to resend approval SMS.';
      setApprovedResult((prev) =>
        prev ? { ...prev, smsStatus: 'failed', smsDetail: msg, smsSandbox: false } : prev
      );
      setStatusMessage(msg);
    } finally {
      setResendingInviteId('');
    }
  };

  const handleApplicationReviewUpdate = async (
    app: SchoolApplication,
    status: 'Under Review' | 'Rejected' | 'Suspended'
  ) => {
    setAppActionBusy(true);
    try {
      const res = await updateSchoolApplicationStatus({
        application: app,
        status,
        reason: reviewActionNote.trim() || `Marked as ${status} by CEO of EduGap`,
        actorUid,
        actorEmail,
      });
      setReviewingApp(null);
      setReviewActionNote('');
      setStatusMessage(
        `Updated ${app.schoolName} (${app.referenceNumber}) to ${status}.${
          res.smsResult ? ` SMS status: ${res.smsResult.status}` : ''
        }`
      );
      await loadData();
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : 'Unable to update application.');
    } finally {
      setAppActionBusy(false);
    }
  };

  const handlePlanChangeForSchool = async (school: School, nextPlan: SubscriptionPlanId) => {
    try {
      await updateSchoolMetaViaAdminApi(school.id, { subscriptionPlan: nextPlan });
      setStatusMessage(`Updated ${school.name} package to ${nextPlan}.`);
      await loadData();
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : 'Unable to update school package.');
    }
  };

  const handleSavePackages = async () => {
    try {
      await savePlatformConfigViaApi({
        section: 'packages',
        plans: editablePlans,
        pricingRules: editablePricing,
        announcements,
        defaultTrialDays: trialDays,
      });
      await onRefreshConfig();
      setStatusMessage('CEO of EduGap custom pricing (per-student rates, module fees, and packages) saved.');
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : 'Unable to save pricing rules.');
    }
  };

  const handleSaveSchoolOverride = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!priceModalSchool) return;
    const trimmed = overrideAmountInput.trim();
    const numeric = trimmed === '' ? null : Number(trimmed);
    if (numeric !== null && (!Number.isFinite(numeric) || numeric < 0)) return;
    try {
      await updateSchoolMetaViaAdminApi(priceModalSchool.id, {
        customSubscriptionPriceGhs: numeric,
        pricingModelApplied: numeric === null ? undefined : 'custom',
      });
      setStatusMessage(
        numeric === null
          ? `Cleared custom price override for ${priceModalSchool.name}; reverted to dynamic per-student + module calculation.`
          : `Set custom subscription price for ${priceModalSchool.name} to ${formatMoney(numeric, 'GHS')}.`
      );
      setPriceModalSchool(null);
      await loadData();
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : 'Unable to update school price.');
    }
  };

  const handleSaveSchoolSmsQuota = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!smsQuotaModalSchool) return;
    const parsedLimit = Math.max(0, Math.floor(Number(smsLimitInput) || 0));
    const parsedCredits = Math.max(0, Math.floor(Number(smsCreditsInput) || 0));
    setSavingSmsQuota(true);
    try {
      const res = await updateSchoolSmsQuota(smsQuotaModalSchool.id, {
        smsLimit: parsedLimit,
        smsCredits: parsedCredits,
      });
      setStatusMessage(
        `Updated SMS quota for ${smsQuotaModalSchool.name}: Limit ${res.smsLimit.toLocaleString()} SMS, Available ${res.smsCredits.toLocaleString()} credits (${res.smsArkeselActive ? 'Arkesel Active' : 'Arkesel Deactivated'}).`
      );
      setSmsQuotaModalSchool(null);
      await loadData();
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : 'Unable to save school SMS quota.');
    } finally {
      setSavingSmsQuota(false);
    }
  };

  const handleSavePlatformGateways = async (clearFields: string[] = []) => {
    setSavingGw(true);
    setStatusMessage('');
    setGwSaveAlert(null);
    try {
      const nextStatus = await savePlatformGatewaySettings({
        ...(gwForm.arkeselApiKey.trim() ? { arkeselApiKey: gwForm.arkeselApiKey.trim() } : {}),
        arkeselSandbox: gwForm.arkeselSandbox,
        ...(gwForm.arkeselDefaultSenderId.trim()
          ? { arkeselDefaultSenderId: gwForm.arkeselDefaultSenderId.trim() }
          : {}),
        ...(gwForm.paystackPublicKey.trim() ? { paystackPublicKey: gwForm.paystackPublicKey.trim() } : {}),
        ...(gwForm.paystackSecretKey.trim() ? { paystackSecretKey: gwForm.paystackSecretKey.trim() } : {}),
        ...(gwForm.hubtelClientId.trim() ? { hubtelClientId: gwForm.hubtelClientId.trim() } : {}),
        ...(gwForm.hubtelClientSecret.trim() ? { hubtelClientSecret: gwForm.hubtelClientSecret.trim() } : {}),
        ...(gwForm.hubtelPosId.trim() ? { hubtelPosId: gwForm.hubtelPosId.trim() } : {}),
        ...(gwForm.mtnMomoSubKey.trim() ? { mtnMomoSubKey: gwForm.mtnMomoSubKey.trim() } : {}),
        ...(gwForm.mtnMomoApiUser.trim() ? { mtnMomoApiUser: gwForm.mtnMomoApiUser.trim() } : {}),
        ...(gwForm.mtnMomoApiKey.trim() ? { mtnMomoApiKey: gwForm.mtnMomoApiKey.trim() } : {}),
        mtnMomoEnvironment: gwForm.mtnMomoEnvironment,
        clearFields,
      });
      setPlatformGwStatus(nextStatus);
      setGwForm((prev) => ({
        ...prev,
        arkeselApiKey: '',
        paystackSecretKey: '',
        hubtelClientId: '',
        hubtelClientSecret: '',
        mtnMomoSubKey: '',
        mtnMomoApiUser: '',
        mtnMomoApiKey: '',
      }));
      const okMsg =
        clearFields.length > 0
          ? 'Cleared selected platform gateway credential(s) from encrypted store.'
          : 'Saved encrypted CEO of EduGap SMS API Key and billing gateway credentials.';
      setGwSaveAlert({ ok: true, text: okMsg });
      setStatusMessage(okMsg);
      await loadData();
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : 'Unable to save platform gateway credentials.';
      setGwSaveAlert({ ok: false, text: errMsg });
      setStatusMessage(errMsg);
    } finally {
      setSavingGw(false);
    }
  };

  const loadOwnerSecurityState = async () => {
    setMfaLoading(true);
    try {
      const [{ data }, statusData] = await Promise.all([
        supabase.auth.mfa.listFactors(),
        fetch(buildApiUrl('/api/supabase/status'))
          .then((r) => (r.ok ? safeReadJsonOrNull<{ ownerAccessCodeRequired?: boolean }>(r) : null))
          .catch(() => null),
      ]);
      const totp = (data?.totp || []).map((f) => ({
        id: f.id,
        friendly_name: f.friendly_name,
        status: String(f.status || ''),
      }));
      setMfaFactors(totp);
      if (statusData && typeof statusData.ownerAccessCodeRequired === 'boolean') {
        setOwnerAccessCodeActive(statusData.ownerAccessCodeRequired);
      }
    } catch {
      // Ignore if MFA list isn't available yet
    } finally {
      setMfaLoading(false);
    }
  };

  useEffect(() => {
    if (tab === 'migration' && isPlatformOwner) {
      loadOwnerSecurityState().catch(() => {});
    }
  }, [tab, isPlatformOwner]);

  const handleStartMfaEnroll = async () => {
    setMfaLoading(true);
    setMfaMessage(null);
    try {
      const { data, error } = await supabase.auth.mfa.enroll({
        factorType: 'totp',
        friendlyName: 'CEO of EduGap Authenticator',
      });
      if (error || !data) {
        throw error || new Error('Unable to start authenticator enrollment.');
      }
      setMfaEnrollData({
        factorId: data.id,
        qrCodeUri: data.totp.uri,
        secret: data.totp.secret,
      });
      setMfaVerifyCode('');
    } catch (err) {
      const rawMsg = err instanceof Error ? err.message : 'Unable to start 2FA setup.';
      setMfaMessage({
        ok: false,
        text: rawMsg.toLowerCase().includes('auth session missing')
          ? 'Your sign-in session has expired. Sign out and sign back in to manage 2FA.'
          : rawMsg,
      });
    } finally {
      setMfaLoading(false);
    }
  };

  const handleConfirmMfaEnroll = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!mfaEnrollData || !/^\d{6}$/.test(mfaVerifyCode.trim())) {
      setMfaMessage({ ok: false, text: 'Enter the 6-digit code shown in your authenticator app.' });
      return;
    }
    setMfaLoading(true);
    setMfaMessage(null);
    try {
      const { error } = await supabase.auth.mfa.challengeAndVerify({
        factorId: mfaEnrollData.factorId,
        code: mfaVerifyCode.trim(),
      });
      if (error) throw error;
      setMfaEnrollData(null);
      setMfaVerifyCode('');
      setMfaMessage({
        ok: true,
        text: 'Authenticator App 2FA is now active. Your Owner login now requires a 6-digit code after password sign-in.',
      });
      await loadOwnerSecurityState();
    } catch (err) {
      const rawMsg = err instanceof Error ? err.message : 'Invalid verification code. Try again.';
      setMfaMessage({
        ok: false,
        text: rawMsg.toLowerCase().includes('auth session missing')
          ? 'Your sign-in session has expired. Sign out and sign back in to manage 2FA.'
          : rawMsg,
      });
    } finally {
      setMfaLoading(false);
    }
  };

  const handleRemoveMfaFactor = async (factorId: string) => {
    setMfaLoading(true);
    setMfaMessage(null);
    try {
      const { error } = await supabase.auth.mfa.unenroll({ factorId });
      if (error) throw error;
      setMfaMessage({
        ok: true,
        text: 'Authenticator factor removed. You can enroll a new device anytime.',
      });
      await loadOwnerSecurityState();
    } catch (err) {
      const rawMsg = err instanceof Error ? err.message : 'Unable to remove authenticator factor.';
      setMfaMessage({
        ok: false,
        text: rawMsg.toLowerCase().includes('auth session missing')
          ? 'Your sign-in session has expired. Sign out and sign back in to manage 2FA.'
          : rawMsg,
      });
    } finally {
      setMfaLoading(false);
    }
  };

  const handleSwitchArkeselLiveMode = async () => {
    setSavingGw(true);
    setGwSaveAlert(null);
    try {
      const nextStatus = await savePlatformGatewaySettings({ arkeselSandbox: false });
      setPlatformGwStatus(nextStatus);
      setGwForm((prev) => ({ ...prev, arkeselSandbox: false }));
      const msg =
        'Switched Platform Arkesel SMS to Live Mode. New School Administrator & Staff invites will now deliver real SMS messages to handsets.';
      setGwSaveAlert({ ok: true, text: msg });
      setStatusMessage(msg);
      await loadData();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to switch Arkesel to Live Mode.';
      setGwSaveAlert({ ok: false, text: msg });
      setStatusMessage(msg);
    } finally {
      setSavingGw(false);
    }
  };

  const openAssignAdminModal = async (school: School) => {
    setAdminModalSchool(school);
    setLatestAdminUrl('');
    setLatestAdminInviteId('');
    setLatestAdminTempPassword('');
    setLatestAdminNote('');
    setLatestAdminSmsResult(null);
    setAdminModalError('');
    setAdminInviteForm({
      targetName: school.headteacherName || '',
      targetEmail: school.email || '',
      targetPhone: school.phone || '',
      sendSms: true,
    });
    try {
      const list = await listSchoolInvitesViaAdminApi(school.id);
      setAdminInvites(list);
    } catch {
      setAdminInvites([]);
    }
  };

  const handleAssignSchoolAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adminModalSchool || !adminInviteForm.targetName.trim()) return;
    setAssigningAdmin(true);
    setAdminModalError('');
    setLatestAdminSmsResult(null);
    try {
      const res = await createPortalInvite({
        school: adminModalSchool,
        role: 'School Administrator',
        targetName: adminInviteForm.targetName.trim(),
        targetEmail: adminInviteForm.targetEmail.trim(),
        targetPhone: adminInviteForm.targetPhone.trim(),
        createdByUid: actorUid,
        sendSms: adminInviteForm.sendSms && Boolean(adminInviteForm.targetPhone.trim()),
      });
      setLatestAdminUrl(res.signupUrl);
      setLatestAdminInviteId(res.invite.id);
      setLatestAdminTempPassword(res.temporaryPassword || '');
      setLatestAdminNote(res.accountDetail || '');
      setLatestAdminSmsResult(res.smsResult || null);
      const list = await listSchoolInvitesViaAdminApi(adminModalSchool.id);
      setAdminInvites(list);
      const smsNote = res.smsResult
        ? res.smsResult.sandbox
          ? ' · SMS: simulated in Sandbox Mode (not delivered to handset)'
          : res.smsResult.status === 'delivered'
            ? ' · SMS: delivered live'
            : ` · SMS: ${res.smsResult.status}${res.smsResult.error ? ` (${res.smsResult.error})` : ''}`
        : '';
      setStatusMessage(
        `Created School Administrator login link for ${adminInviteForm.targetName.trim()} at ${adminModalSchool.name}${
          res.temporaryPassword ? ' with temporary password' : ''
        }${smsNote}.`
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to generate School Administrator invite.';
      setAdminModalError(msg);
      setStatusMessage(msg);
    } finally {
      setAssigningAdmin(false);
    }
  };

  const handleResendAdminInviteSms = async (params: {
    inviteId: string;
    phone?: string;
    regeneratePassword?: boolean;
  }) => {
    if (!adminModalSchool) return;
    setResendingInviteId(params.inviteId);
    setAdminModalError('');
    try {
      const res = await resendPortalInviteSms({
        schoolId: adminModalSchool.id,
        inviteId: params.inviteId,
        phone: params.phone?.trim() || adminInviteForm.targetPhone.trim() || undefined,
        regeneratePassword: params.regeneratePassword,
      });
      setLatestAdminInviteId(res.inviteId);
      if (res.signupUrl) setLatestAdminUrl(res.signupUrl);
      if (res.temporaryPassword) setLatestAdminTempPassword(res.temporaryPassword);
      if (res.accountDetail) setLatestAdminNote(res.accountDetail);
      setLatestAdminSmsResult(res.smsResult);
      setStatusMessage(
        res.smsResult.sandbox
          ? 'SMS simulated in Sandbox Mode — disable Sandbox Mode in Gateways to deliver real SMS.'
          : res.smsResult.status === 'delivered'
            ? `Resent School Administrator SMS to ${res.targetPhone || 'recipient'}.`
            : `SMS resend failed: ${res.smsResult.error || res.smsResult.detail || res.smsResult.status}`
      );
      const list = await listSchoolInvitesViaAdminApi(adminModalSchool.id);
      setAdminInvites(list);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to resend invite SMS.';
      setAdminModalError(msg);
      setLatestAdminSmsResult({ status: 'failed', detail: msg, error: msg });
    } finally {
      setResendingInviteId('');
    }
  };

  const handlePublishAnnouncement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newAnnouncement.title.trim() || !newAnnouncement.body.trim()) return;
    const next = [
      {
        id: `ann_${Date.now()}`,
        title: newAnnouncement.title.trim(),
        body: newAnnouncement.body.trim(),
        createdAt: new Date().toISOString().slice(0, 10),
      },
      ...announcements,
    ];
    try {
      await savePlatformConfigViaApi({
        section: 'announcements',
        announcements: next,
      });
      await onRefreshConfig();
      setNewAnnouncement({ title: '', body: '' });
      setStatusMessage('Platform announcement published.');
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : 'Unable to publish announcement.');
    }
  };

  const handleSavePrivacyPolicy = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!privacyPolicyTitle.trim() || !privacyPolicyText.trim()) return;
    setSavingPrivacyPolicy(true);
    try {
      const updatedAt = new Date().toISOString().slice(0, 10);
      const nextPricing: PlatformPricingRules = {
        ...editablePricing,
        privacyPolicyTitle: privacyPolicyTitle.trim(),
        privacyPolicyText: privacyPolicyText.trim(),
        privacyPolicyUpdatedAt: updatedAt,
      };
      setEditablePricing(nextPricing);
      await savePlatformConfigViaApi({
        section: 'privacy',
        pricingRules: nextPricing,
      });
      await onRefreshConfig();
      setStatusMessage('EDUGAP Privacy Policy updated and published for all portal signups and the front page.');
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : 'Unable to update Privacy Policy.');
    } finally {
      setSavingPrivacyPolicy(false);
    }
  };

  const handleSaveOwnerContact = async (e: React.FormEvent) => {
    e.preventDefault();
    setOwnerContactError('');
    const trimmedPhone = ownerWaPhone.trim();
    const trimmedUrl = ownerWaUrl.trim();
    const trimmedCall = ownerCallPhone.trim();
    const trimmedEmail = ownerEmailAddr.trim();
    const trimmedLocation = ownerLocationText.trim();
    const trimmedMapUrl = ownerMapLink.trim();

    if (trimmedPhone && !buildWhatsAppHref(trimmedPhone)) {
      setOwnerContactError('Please enter a valid WhatsApp phone number including country code (e.g. +233 24 000 0000 or 024 000 0000).');
      return;
    }
    if (trimmedUrl && !isValidWhatsAppInput(trimmedUrl)) {
      setOwnerContactError('WhatsApp link must be a valid https://wa.me/... or https://chat.whatsapp.com/... URL.');
      return;
    }
    if (trimmedCall && !buildTelHref(trimmedCall)) {
      setOwnerContactError('Please enter a valid phone number for direct calling.');
      return;
    }
    if (trimmedEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setOwnerContactError('Please enter a valid email address for the Gmail icon.');
      return;
    }
    if (trimmedMapUrl && !isValidGoogleMapsUrl(trimmedMapUrl)) {
      setOwnerContactError('Google Maps link must be a valid https://maps.app.goo.gl/... or https://www.google.com/maps/... URL.');
      return;
    }

    setSavingOwnerContact(true);
    try {
      const nextPricing: PlatformPricingRules = {
        ...editablePricing,
        ownerWhatsAppPhone: trimmedPhone,
        ownerWhatsAppUrl: trimmedUrl,
        ownerPhone: trimmedCall,
        ownerEmail: trimmedEmail,
        ownerLocation: trimmedLocation,
        ownerMapUrl: trimmedMapUrl,
      };
      setEditablePricing(nextPricing);
      await savePlatformConfigViaApi({
        section: 'contact',
        pricingRules: nextPricing,
      });
      await onRefreshConfig();
      setStatusMessage(
        'Owner contact icons (Call, WhatsApp, Gmail & Google Maps) saved and live on the Main Website.'
      );
    } catch (err) {
      setOwnerContactError(err instanceof Error ? err.message : 'Unable to save owner contact details.');
    } finally {
      setSavingOwnerContact(false);
    }
  };

  const filteredSchools = schools.filter(
    (s) =>
      s.name.toLowerCase().includes(search.toLowerCase()) ||
      s.schoolCode.toLowerCase().includes(search.toLowerCase()) ||
      s.town.toLowerCase().includes(search.toLowerCase())
  );

  const activeCount = schools.filter(
    (s) => s.approved && s.subscriptionStatus !== 'suspended' && !isSchoolPlanExpired(s)
  ).length;
  const suspendedCount = schools.filter(
    (s) => s.subscriptionStatus === 'suspended' || isSchoolPlanExpired(s)
  ).length;
  const pendingAppsCount = applications.filter((a) => a.status === 'Pending Review' || a.status === 'Under Review').length;
  const approvedAppsCount = applications.filter((a) => a.status === 'Approved').length;
  const rejectedAppsCount = applications.filter((a) => a.status === 'Rejected').length;
  const filteredApplications = applications.filter((a) => {
    const matchesStatus = appStatusFilter === 'All' || a.status === appStatusFilter;
    const q = search.toLowerCase();
    const matchesSearch =
      !q ||
      a.schoolName.toLowerCase().includes(q) ||
      a.referenceNumber.toLowerCase().includes(q) ||
      a.town.toLowerCase().includes(q) ||
      a.proposedAdminName.toLowerCase().includes(q);
    return matchesStatus && matchesSearch;
  });
  const estimatedArr = schools.reduce((sum, s) => {
    if (s.subscriptionStatus === 'suspended' || isSchoolPlanExpired(s)) return sum;
    const quote = calculateSchoolSubscriptionQuote({
      plans,
      pricingRules,
      planId: s.subscriptionPlan,
      billingCycle: s.billingCycle || 'annual',
      studentCount: s.estimatedStudentCount ?? 0,
      enabledModules: s.enabledModules || [],
      pricingModelOverride: s.pricingModelApplied,
      customOverrideGhs: s.customSubscriptionPriceGhs,
    });
    const multiplier = s.billingCycle === 'monthly' ? 12 : s.billingCycle === 'quarterly' ? 4 : 1;
    return sum + quote.finalTotal * multiplier;
  }, 0);

  const ownerPreviewHref =
    buildWhatsAppHref(ownerWaUrl, 'Hello EDUGAP Team, I need support.') ||
    buildWhatsAppHref(ownerWaPhone, 'Hello EDUGAP Team, I need support.');
  const ownerPreviewTelHref = buildTelHref(ownerCallPhone) || buildTelHref(ownerWaPhone);
  const ownerPreviewGmailHref = buildGmailComposeHref(
    ownerEmailAddr.trim() || 'godsentbuz@gmail.com',
    'EDUGAP Support Inquiry'
  );
  const ownerPreviewMapsHref =
    buildGoogleMapsHref(ownerMapLink) || buildGoogleMapsHref(ownerLocationText);

  const allowedTabs: {
    key: typeof tab;
    label: string;
    count?: string;
    icon: React.ComponentType<{ className?: string }>;
    accentClass: string;
    activeClass: string;
  }[] = [
    ...(can('manage_applications')
      ? [{
          key: 'applications' as const,
          label: 'Requests',
          count: pendingAppsCount > 0 ? `${pendingAppsCount}` : undefined,
          icon: FileCheck2,
          accentClass: 'text-amber-600 dark:text-amber-400',
          activeClass: 'bg-amber-600 text-white shadow-sm',
        }]
      : []),
    ...(can('view_schools') || can('manage_schools') || can('delete_schools')
      ? [{
          key: 'schools' as const,
          label: 'Schools',
          count: `${schools.length}`,
          icon: Building2,
          accentClass: 'text-emerald-600 dark:text-emerald-400',
          activeClass: 'bg-emerald-700 text-white shadow-sm',
        }]
      : []),
    ...(can('manage_leads') || can('manage_users')
      ? [{
          key: 'leads' as const,
          label: 'Users & Leads',
          count: `${users.length + leads.length}`,
          icon: Users,
          accentClass: 'text-blue-600 dark:text-blue-400',
          activeClass: 'bg-blue-700 text-white shadow-sm',
        }]
      : []),
    ...(can('manage_packages')
      ? [{
          key: 'packages' as const,
          label: 'Pricing',
          icon: BadgeDollarSign,
          accentClass: 'text-violet-600 dark:text-violet-400',
          activeClass: 'bg-violet-700 text-white shadow-sm',
        }]
      : []),
    ...(can('manage_tickets')
      ? [{
          key: 'tickets' as const,
          label: 'Support',
          count: tickets.length > 0 ? `${tickets.length}` : undefined,
          icon: Ticket,
          accentClass: 'text-rose-600 dark:text-rose-400',
          activeClass: 'bg-rose-600 text-white shadow-sm',
        }]
      : []),
    ...(can('manage_announcements')
      ? [{
          key: 'announcements' as const,
          label: 'Notices',
          icon: Megaphone,
          accentClass: 'text-orange-600 dark:text-orange-400',
          activeClass: 'bg-orange-600 text-white shadow-sm',
        }]
      : []),
    ...(isPlatformOwner || can('manage_packages')
      ? [{
          key: 'contact' as const,
          label: 'Contact',
          icon: MessageCircle,
          accentClass: 'text-green-600 dark:text-green-400',
          activeClass: 'bg-[#16a34a] text-white shadow-sm',
        }]
      : []),
    ...(isPlatformOwner || can('manage_packages') || can('manage_announcements')
      ? [{
          key: 'website' as const,
          label: 'Website',
          icon: Globe,
          accentClass: 'text-indigo-600 dark:text-indigo-400',
          activeClass: 'bg-indigo-600 text-white shadow-sm',
        }]
      : []),
    ...(can('manage_privacy')
      ? [{
          key: 'privacy' as const,
          label: 'Privacy',
          icon: FileText,
          accentClass: 'text-slate-600 dark:text-slate-400',
          activeClass: 'bg-slate-800 text-white shadow-sm dark:bg-slate-600',
        }]
      : []),
    ...(can('view_activities')
      ? [{
          key: 'activities' as const,
          label: 'Activity',
          count: activities.length > 0 ? `${activities.length}` : undefined,
          icon: Activity,
          accentClass: 'text-sky-600 dark:text-sky-400',
          activeClass: 'bg-sky-700 text-white shadow-sm',
        }]
      : []),
    ...(can('manage_schools')
      ? [{
          key: 'senderIds' as const,
          label: 'Sender IDs',
          count: (() => {
            const pendingCount = senderIdRequests.filter(
              (r) => r.status === 'pending' || r.status === 'manual_required' || r.status === 'not_registered'
            ).length;
            return pendingCount > 0 ? `${pendingCount}` : undefined;
          })(),
          icon: Send,
          accentClass: 'text-orange-600 dark:text-orange-400',
          activeClass: 'bg-orange-600 text-white shadow-sm',
        }]
      : []),
    ...(can('manage_recruitment')
      ? [{
          key: 'recruitment' as const,
          label: 'Recruitment',
          icon: Briefcase,
          accentClass: 'text-indigo-600 dark:text-indigo-400',
          activeClass: 'bg-indigo-700 text-white shadow-sm',
        }]
      : []),
    ...(isPlatformOwner
      ? [{
          key: 'team' as const,
          label: 'Team',
          icon: ShieldCheck,
          accentClass: 'text-indigo-600 dark:text-indigo-400',
          activeClass: 'bg-indigo-700 text-white shadow-sm',
        }]
      : []),
    ...(isPlatformOwner
      ? [{
          key: 'gateways' as const,
          label: 'Gateways',
          icon: Wallet,
          accentClass: 'text-teal-600 dark:text-teal-400',
          activeClass: 'bg-teal-700 text-white shadow-sm',
        }]
      : []),
    ...(isPlatformOwner
      ? [{
          key: 'migration' as const,
          label: 'Migration',
          icon: Database,
          accentClass: 'text-cyan-700 dark:text-cyan-400',
          activeClass: 'bg-cyan-700 text-white shadow-sm',
        }]
      : []),
  ];

  useEffect(() => {
    if (allowedTabs.length > 0 && !allowedTabs.some((t) => t.key === tab)) {
      setTab(allowedTabs[0].key);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isPlatformOwner, platformPermissions.join(','), tab]);

  const quickActions: {
    tabKey: typeof tab;
    title: string;
    subtitle: string;
    icon: React.ComponentType<{ className?: string }>;
    tileBg: string;
    iconBg: string;
    hoverBorder: string;
  }[] = [
    ...(can('manage_applications')
      ? [{
          tabKey: 'applications' as const,
          title: 'New School Requests',
          subtitle: pendingAppsCount > 0 ? `${pendingAppsCount} waiting review` : 'All caught up',
          icon: FileCheck2,
          tileBg: 'bg-amber-50/70 dark:bg-amber-950/25',
          iconBg: 'bg-amber-500 text-white',
          hoverBorder: 'hover:border-amber-400 dark:hover:border-amber-600',
        }]
      : []),
    ...(can('view_schools') || can('manage_schools')
      ? [{
          tabKey: 'schools' as const,
          title: 'Manage Schools',
          subtitle: `${activeCount} live · ${suspendedCount} paused`,
          icon: Building2,
          tileBg: 'bg-emerald-50/70 dark:bg-emerald-950/25',
          iconBg: 'bg-emerald-600 text-white',
          hoverBorder: 'hover:border-emerald-400 dark:hover:border-emerald-600',
        }]
      : []),
    ...(can('manage_leads') || can('manage_users')
      ? [{
          tabKey: 'leads' as const,
          title: 'Users & Inquiries',
          subtitle: `${users.length} accounts · ${leads.length} leads`,
          icon: Users,
          tileBg: 'bg-blue-50/70 dark:bg-blue-950/25',
          iconBg: 'bg-blue-600 text-white',
          hoverBorder: 'hover:border-blue-400 dark:hover:border-blue-600',
        }]
      : []),
    ...(can('manage_tickets')
      ? [{
          tabKey: 'tickets' as const,
          title: 'Support Desk',
          subtitle: `${tickets.length} ticket${tickets.length === 1 ? '' : 's'} logged`,
          icon: Headphones,
          tileBg: 'bg-rose-50/70 dark:bg-rose-950/25',
          iconBg: 'bg-rose-600 text-white',
          hoverBorder: 'hover:border-rose-400 dark:hover:border-rose-600',
        }]
      : []),
    ...(isPlatformOwner || can('manage_packages')
      ? [{
          tabKey: 'contact' as const,
          title: 'Owner Contact',
          subtitle: ownerPreviewHref ? 'Call, WhatsApp & Map' : 'Set phone, email & map',
          icon: MessageCircle,
          tileBg: 'bg-green-50/80 dark:bg-green-950/25',
          iconBg: 'bg-[#16a34a] text-white',
          hoverBorder: 'hover:border-green-400 dark:hover:border-green-600',
        }]
      : []),
    ...(isPlatformOwner || can('manage_packages') || can('manage_announcements')
      ? [{
          tabKey: 'website' as const,
          title: 'Edit Home Page',
          subtitle: 'Hero, cards, FAQs & footer',
          icon: Globe,
          tileBg: 'bg-indigo-50/80 dark:bg-indigo-950/25',
          iconBg: 'bg-indigo-600 text-white',
          hoverBorder: 'hover:border-indigo-400 dark:hover:border-indigo-600',
        }]
      : []),
    ...(can('manage_packages')
      ? [{
          tabKey: 'packages' as const,
          title: 'Plans & Pricing',
          subtitle: `${editablePlans.length} active plans`,
          icon: BadgeDollarSign,
          tileBg: 'bg-violet-50/70 dark:bg-violet-950/25',
          iconBg: 'bg-violet-600 text-white',
          hoverBorder: 'hover:border-violet-400 dark:hover:border-violet-600',
        }]
      : []),
    ...(isPlatformOwner
      ? [{
          tabKey: 'gateways' as const,
          title: 'SMS & Payments',
          subtitle: 'Arkesel, Paystack, MoMo',
          icon: Wallet,
          tileBg: 'bg-teal-50/70 dark:bg-teal-950/25',
          iconBg: 'bg-teal-600 text-white',
          hoverBorder: 'hover:border-teal-400 dark:hover:border-teal-600',
        }]
      : []),
    ...(isPlatformOwner
      ? [{
          tabKey: 'team' as const,
          title: 'Team & Access',
          subtitle: 'Staff roles & permissions',
          icon: ShieldCheck,
          tileBg: 'bg-indigo-50/70 dark:bg-indigo-950/25',
          iconBg: 'bg-indigo-600 text-white',
          hoverBorder: 'hover:border-indigo-400 dark:hover:border-indigo-600',
        }]
      : []),
  ];

  return (
    <div className="mx-auto max-w-7xl px-3.5 sm:px-6 py-5 sm:py-8 space-y-5 sm:space-y-6">
      {/* Colorful System Owner Header */}
      <div className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-[#0f2350] via-[#133b6e] to-[#065f46] p-5 sm:p-7 text-white shadow-lg">
        <div className="relative z-10 flex flex-col lg:flex-row lg:items-center justify-between gap-5">
          <div className="flex items-start gap-4 min-w-0">
            <div className="flex h-12 w-12 sm:h-14 sm:w-14 shrink-0 items-center justify-center rounded-2xl bg-amber-400 text-[#0f2350] shadow-md">
              <Crown className="h-6 w-6 sm:h-7 sm:w-7" />
            </div>
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-emerald-200">
                <span>G’GAP Business Enterprise</span>
                <span aria-hidden="true">·</span>
                <span>{isPlatformOwner ? 'CEO of EduGap Home' : platformRole}</span>
              </div>
              <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-white">
                {isPlatformOwner ? 'CEO of EduGap Control Center' : `Platform Console — ${platformRole}`}
              </h1>
              <p className="text-xs sm:text-sm text-blue-100/90 max-w-2xl">
                Approve new schools, monitor students and staff, manage payments &amp; SMS, and keep every school running smoothly.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <Button
              variant="outline"
              size="sm"
              onClick={loadData}
              className="border-white/30 bg-white/10 text-white hover:bg-white/20 hover:text-white"
            >
              <RefreshCw className="h-3.5 w-3.5" /> Refresh
            </Button>
            {(isPlatformOwner || can('manage_packages')) && (
              <Button
                size="sm"
                onClick={() => setTab('contact')}
                className="bg-[#16a34a] text-white hover:bg-[#15803d] border border-green-300/30"
              >
                <WhatsAppIcon className="h-3.5 w-3.5" />
                {ownerPreviewHref ? 'WhatsApp Live' : 'Set WhatsApp'}
              </Button>
            )}
            {isPlatformOwner && (
              <Button
                size="sm"
                onClick={onRegisterNewSchool}
                className="bg-amber-400 text-[#0f2350] hover:bg-amber-300 font-semibold"
              >
                <Plus className="h-3.5 w-3.5" /> Add New School
              </Button>
            )}
          </div>
        </div>
      </div>

      {(setupWarning || loadWarning) && (
        <div className="rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-950 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200 space-y-1">
          <div className="font-semibold">Supabase Setup Action Required</div>
          <p className="whitespace-pre-line">{setupWarning || loadWarning}</p>
        </div>
      )}

      {statusMessage && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-medium text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300">
          {statusMessage}
        </div>
      )}

      {approvedResult && (
        <Card className="p-4 border-emerald-300 bg-emerald-50/70 dark:border-emerald-800 dark:bg-emerald-950/30 space-y-2.5 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="font-semibold text-emerald-950 dark:text-emerald-200">
              Tenant Provisioned: {approvedResult.schoolName} ({approvedResult.schoolCode})
            </div>
            <div className="flex items-center gap-2">
              {approvedResult.inviteId && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={resendingInviteId === approvedResult.inviteId}
                  onClick={handleResendApprovedSchoolSms}
                >
                  <Send className="h-3.5 w-3.5" />
                  {resendingInviteId === approvedResult.inviteId ? 'Sending SMS...' : 'Resend SMS'}
                </Button>
              )}
              <button
                type="button"
                onClick={() => setApprovedResult(null)}
                className="text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Input readOnly value={approvedResult.activationUrl} className="font-mono text-[11px] h-8 flex-1 min-w-0 w-full sm:min-w-[240px]" />
            <Button size="sm" variant="outline" onClick={() => navigator.clipboard?.writeText(approvedResult.activationUrl)}>
              <Copy className="h-3.5 w-3.5" /> Copy School Portal Link
            </Button>
          </div>
          <div
            className={`rounded-lg border px-3 py-2 text-[11px] flex items-start gap-2 ${
              approvedResult.smsSandbox
                ? 'border-amber-300 bg-amber-50 text-amber-950 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-100'
                : approvedResult.smsStatus === 'delivered'
                  ? 'border-emerald-300 bg-white/70 text-emerald-950 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-200'
                  : 'border-red-300 bg-red-50 text-red-900 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200'
            }`}
          >
            {approvedResult.smsSandbox ? (
              <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5 text-amber-700" />
            ) : approvedResult.smsStatus === 'delivered' ? (
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0 mt-0.5 text-emerald-700" />
            ) : (
              <XCircle className="h-3.5 w-3.5 shrink-0 mt-0.5 text-red-600" />
            )}
            <div className="space-y-0.5">
              <div className="font-semibold">
                SMS Status: {approvedResult.smsSandbox ? 'Sandbox (Simulated)' : approvedResult.smsStatus}
                {approvedResult.targetPhone ? ` · To ${approvedResult.targetPhone}` : ''}
              </div>
              {approvedResult.smsDetail && (
                <div className="leading-snug">{approvedResult.smsDetail}</div>
              )}
            </div>
          </div>
          {approvedResult.accountStatus === 'existing_signup' ? (
            <div className="text-[11px] text-emerald-900 dark:text-emerald-200">
              Linked to applicant&apos;s existing signup account — they will sign in at the link above using the email and password they signed up with.
            </div>
          ) : (
            <>
              {approvedResult.temporaryPassword && (
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <span className="font-semibold text-emerald-950 dark:text-emerald-200">Temporary Password:</span>
                  <code className="rounded bg-white dark:bg-slate-900 border border-emerald-300 dark:border-emerald-700 px-2 py-0.5 font-mono font-bold">
                    {approvedResult.temporaryPassword}
                  </code>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => navigator.clipboard?.writeText(approvedResult.temporaryPassword || '')}
                  >
                    <Copy className="h-3.5 w-3.5" /> Copy Password
                  </Button>
                </div>
              )}
              <div className="text-[11px] text-slate-600 dark:text-slate-300">
                One-Time Activation Code: <strong className="font-mono">{approvedResult.activationCode}</strong>
              </div>
            </>
          )}
        </Card>
      )}

      {/* Color-Coded Summary KPIs */}
      {can('view_overview') && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <button
            type="button"
            onClick={() => can('view_schools') || can('manage_schools') ? setTab('schools') : undefined}
            className="text-left rounded-xl border border-emerald-200 bg-white p-4 shadow-sm hover:shadow-md hover:border-emerald-400 transition-all cursor-pointer dark:border-emerald-900/70 dark:bg-slate-900"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">Registered Schools</p>
                <p className="mt-1 font-display text-3xl font-bold text-slate-950 dark:text-white tabular-nums">{schools.length}</p>
              </div>
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300">
                <Building2 className="h-5 w-5" />
              </div>
            </div>
            <p className="mt-2.5 text-[11px] font-medium text-slate-600 dark:text-slate-400 tabular-nums">
              {activeCount} active · {suspendedCount} paused/expired
            </p>
          </button>

          <button
            type="button"
            onClick={() => can('manage_applications') ? setTab('applications') : undefined}
            className="text-left rounded-xl border border-amber-200 bg-white p-4 shadow-sm hover:shadow-md hover:border-amber-400 transition-all cursor-pointer dark:border-amber-900/70 dark:bg-slate-900"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-amber-700 dark:text-amber-400">Waiting Approval</p>
                <p className="mt-1 font-display text-3xl font-bold text-amber-600 dark:text-amber-400 tabular-nums">{pendingAppsCount}</p>
              </div>
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300">
                <Clock className="h-5 w-5" />
              </div>
            </div>
            <p className="mt-2.5 text-[11px] font-medium text-slate-600 dark:text-slate-400 tabular-nums">
              {approvedAppsCount} approved · {rejectedAppsCount} declined
            </p>
          </button>

          <button
            type="button"
            onClick={() => can('manage_users') || can('manage_leads') ? setTab('leads') : undefined}
            className="text-left rounded-xl border border-blue-200 bg-white p-4 shadow-sm hover:shadow-md hover:border-blue-400 transition-all cursor-pointer dark:border-blue-900/70 dark:bg-slate-900"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-blue-700 dark:text-blue-400">People Using System</p>
                <p className="mt-1 font-display text-3xl font-bold text-slate-950 dark:text-white tabular-nums">{users.length}</p>
              </div>
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-blue-100 text-blue-700 dark:bg-blue-950 dark:text-blue-300">
                <Users className="h-5 w-5" />
              </div>
            </div>
            <p className="mt-2.5 text-[11px] font-medium text-slate-600 dark:text-slate-400 tabular-nums">
              {aggregates.totalAdmins} admins · {aggregates.totalStaff} staff · {aggregates.totalParents} parents
            </p>
          </button>

          <button
            type="button"
            onClick={() => can('manage_packages') ? setTab('packages') : undefined}
            className="text-left rounded-xl border border-violet-200 bg-white p-4 shadow-sm hover:shadow-md hover:border-violet-400 transition-all cursor-pointer dark:border-violet-900/70 dark:bg-slate-900"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-violet-700 dark:text-violet-400">Yearly Plan Value</p>
                <p className="mt-1 font-display text-2xl font-bold text-violet-700 dark:text-violet-300 tabular-nums">
                  {formatMoney(estimatedArr, 'GHS')}
                </p>
              </div>
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-violet-100 text-violet-700 dark:bg-violet-950 dark:text-violet-300">
                <TrendingUp className="h-5 w-5" />
              </div>
            </div>
            <p className="mt-2.5 text-[11px] font-medium text-slate-600 dark:text-slate-400 tabular-nums flex items-center gap-1">
              <GraduationCap className="h-3.5 w-3.5 shrink-0" />
              <span>{aggregates.totalStudents} students enrolled</span>
            </p>
          </button>
        </div>
      )}

      {/* Quick Tasks — Easy Visual Shortcuts */}
      {quickActions.length > 0 && (
        <div className="space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">Quick Tasks</h2>
            <span className="text-xs text-slate-500 dark:text-slate-400">Tap any card to open</span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {quickActions.map((qa) => {
              const isSelected = tab === qa.tabKey;
              return (
                <button
                  key={qa.tabKey}
                  type="button"
                  onClick={() => setTab(qa.tabKey)}
                  className={`group flex items-center gap-3 rounded-xl border p-3 text-left transition-all cursor-pointer ${qa.tileBg} ${qa.hoverBorder} ${
                    isSelected
                      ? 'border-slate-900 ring-1 ring-slate-900/10 dark:border-white dark:ring-white/20'
                      : 'border-slate-200/80 dark:border-slate-800'
                  }`}
                >
                  <div className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg shadow-sm ${qa.iconBg}`}>
                    <qa.icon className="h-4 w-4" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-bold text-slate-900 dark:text-white truncate">{qa.title}</div>
                    <div className="text-[11px] text-slate-600 dark:text-slate-400 truncate">{qa.subtitle}</div>
                  </div>
                  <ArrowRight className="h-3.5 w-3.5 text-slate-400 group-hover:translate-x-0.5 transition-transform shrink-0 hidden sm:block" />
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Color-Coded Navigation Tabs */}
      <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-slate-200 bg-white p-1.5 shadow-sm dark:border-slate-800 dark:bg-slate-900 w-full">
        {allowedTabs.map((item) => {
          const isActive = tab === item.key;
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => setTab(item.key)}
              className={`flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                isActive
                  ? item.activeClass
                  : 'text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
              }`}
            >
              <item.icon className={`h-3.5 w-3.5 shrink-0 ${isActive ? 'text-white' : item.accentClass}`} />
              <span>{item.label}</span>
              {item.count !== undefined && (
                <span className={`font-mono text-[11px] tabular-nums ${isActive ? 'text-white/90' : 'text-slate-500 dark:text-slate-400'}`}>
                  {item.count}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {tab === 'applications' && can('manage_applications') && (
        <Card className="overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-6 py-4 dark:border-slate-800">
            <div>
              <h2 className="text-base font-semibold">SCHOOL REGISTRATION REQUESTS</h2>
              <p className="text-xs text-slate-500">
                Review incoming school applications, verify institution details, approve tenant provisioning, or request clarification.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Select
                className="w-40 h-9 text-xs"
                value={appStatusFilter}
                onChange={(e) => setAppStatusFilter(e.target.value as 'All' | SchoolApplicationStatus)}
              >
                <option value="All">All Statuses</option>
                <option value="Pending Review">Pending Review</option>
                <option value="Under Review">Under Review</option>
                <option value="Approved">Approved</option>
                <option value="Rejected">Rejected</option>
                <option value="Suspended">Suspended</option>
              </Select>
              <Input
                className="w-52 h-9 text-xs"
                placeholder="Search reference or school..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-slate-500 dark:border-slate-800 dark:bg-slate-950">
                <tr>
                  <th className="px-5 py-3 font-medium">Ref &amp; Institution</th>
                  <th className="px-5 py-3 font-medium">Location &amp; Scale</th>
                  <th className="px-5 py-3 font-medium">Proposed Administrator</th>
                  <th className="px-5 py-3 font-medium">Status</th>
                  <th className="px-5 py-3 font-medium text-right">Owner Review</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {filteredApplications.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-5 py-8 text-center text-slate-500">
                      No school registration applications match this filter.
                    </td>
                  </tr>
                ) : (
                  filteredApplications.map((app) => (
                    <tr key={app.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                      <td className="px-5 py-3.5">
                        <div className="flex items-center gap-3">
                          {app.logoUrl ? (
                            <img src={app.logoUrl} alt={app.schoolName} className="h-9 w-9 rounded-lg object-contain border border-slate-200 bg-white p-0.5 shrink-0" />
                          ) : (
                            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-500 dark:bg-slate-800">
                              <Building2 className="h-4 w-4" />
                            </div>
                          )}
                          <div>
                            <div className="font-semibold text-slate-950 dark:text-white">{app.schoolName}</div>
                            <div className="font-mono text-[11px] text-emerald-800 dark:text-emerald-400">
                              {app.referenceNumber} · {app.schoolType}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="px-5 py-3.5">
                        <div>{app.town}, {app.district} ({app.region})</div>
                        <div className="text-[11px] text-slate-500 tabular-nums">
                          {app.studentCount} students · {app.staffCount} staff
                        </div>
                      </td>
                      <td className="px-5 py-3.5">
                        <div className="font-medium">{app.proposedAdminName}</div>
                        <div className="font-mono text-[11px] text-slate-500">
                          {app.proposedAdminEmail} · {app.proposedAdminPhone}
                        </div>
                      </td>
                      <td className="px-5 py-3.5">
                        <span
                          className={`inline-block rounded-md px-2 py-0.5 font-semibold ${
                            app.status === 'Approved'
                              ? 'bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-300'
                              : app.status === 'Rejected' || app.status === 'Suspended'
                                ? 'bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300'
                                : 'bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-300'
                          }`}
                        >
                          {app.status}
                        </span>
                      </td>
                      <td className="px-5 py-3.5 text-right space-x-1.5 whitespace-nowrap">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            setReviewingApp(app);
                            setReviewActionNote(app.reviewNotes || app.rejectionReason || '');
                          }}
                        >
                          <Eye className="h-3.5 w-3.5" /> Inspect
                        </Button>
                        {(app.status === 'Pending Review' || app.status === 'Under Review') && (
                          <Button
                            size="sm"
                            disabled={appActionBusy}
                            onClick={() => handleApproveApplication(app)}
                          >
                            Approve &amp; Create Tenant
                          </Button>
                        )}
                        {can('delete_schools') && (
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={appActionBusy || deletingApp}
                            title="Delete school registration request"
                            className="border-red-200 text-red-700 hover:bg-red-50 dark:border-red-900 dark:text-red-400 dark:hover:bg-red-950/40"
                            onClick={() => openDeleteAppModal(app)}
                          >
                            <Trash2 className="h-3.5 w-3.5" /> Delete
                          </Button>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {tab === 'schools' && (can('view_schools') || can('manage_schools') || can('delete_schools')) && (
        <Card className="overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 px-6 py-4 dark:border-slate-800">
            <h2 className="text-base font-semibold">Registered Schools Directory</h2>
            <Input
              className="max-w-xs"
              placeholder="Search school name, code, town..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-950">
                <tr>
                  <th className="px-5 py-3 font-medium">School &amp; SMS Sender ID</th>
                  <th className="px-5 py-3 font-medium">Requirements &amp; Plan</th>
                  <th className="px-5 py-3 font-medium">Billing Quote</th>
                  <th className="px-5 py-3 font-medium">Status &amp; Expiry</th>
                  <th className="px-5 py-3 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {loading ? (
                  <tr>
                    <td colSpan={5} className="px-5 py-8 text-center text-xs text-slate-500">
                      Loading school tenants from Supabase...
                    </td>
                  </tr>
                ) : filteredSchools.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-5 py-8 text-center text-xs text-slate-500">
                      No schools registered yet. Click &ldquo;Register School Tenant&rdquo; to create your first school.
                    </td>
                  </tr>
                ) : (
                  filteredSchools.map((s) => {
                    const quote = calculateSchoolSubscriptionQuote({
                      plans,
                      pricingRules,
                      planId: s.subscriptionPlan,
                      billingCycle: s.billingCycle || 'annual',
                      studentCount: s.estimatedStudentCount ?? 0,
                      enabledModules: s.enabledModules || [],
                      pricingModelOverride: s.pricingModelApplied,
                      customOverrideGhs: s.customSubscriptionPriceGhs,
                    });
                    return (
                      <tr key={s.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40">
                        <td className="px-5 py-3.5">
                          <div className="font-semibold text-slate-950 dark:text-white">{s.name}</div>
                          <div className="text-xs font-mono text-slate-500">
                            {s.schoolCode} · Sender ID: {s.smsSenderId || 'EDUGAP'}
                            {s.smsSenderStatus === 'approved' ? (
                              <span className="ml-1 text-emerald-700 dark:text-emerald-400 font-sans font-semibold">
                                (Approved)
                              </span>
                            ) : s.smsSenderStatus === 'manual_required' || s.smsSenderStatus === 'pending' ? (
                              <button
                                type="button"
                                onClick={() => setTab('senderIds')}
                                className="ml-1 text-amber-700 dark:text-amber-400 font-sans font-semibold underline cursor-pointer"
                              >
                                (Pending)
                              </button>
                            ) : null}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            {s.town}, {s.country} · {s.schoolType}
                          </div>
                        </td>
                        <td className="px-5 py-3.5 space-y-1">
                          <Select
                            className="h-8 w-36 text-xs"
                            value={s.subscriptionPlan}
                            disabled={!can('manage_packages') && !can('manage_schools')}
                            onChange={(e) => handlePlanChangeForSchool(s, e.target.value as SubscriptionPlanId)}
                          >
                            {plans.map((p) => (
                              <option key={p.id} value={p.id}>{p.name}</option>
                            ))}
                            <option value="CUSTOM">CUSTOM</option>
                          </Select>
                          <div className="text-[11px] text-slate-500 tabular-nums">
                            {s.estimatedStudentCount ?? 0} students · {(s.enabledModules || []).length} modules
                          </div>
                        </td>
                        <td className="px-5 py-3.5 text-xs">
                          <div className="font-mono font-bold text-slate-900 dark:text-white tabular-nums">
                            {formatMoney(quote.finalTotal, 'GHS')} / {s.billingCycle || 'annual'}
                          </div>
                          <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                            SMS: {s.smsCredits} / {s.smsLimit ?? 100} cr
                            {(s.smsCredits <= 0 ||
                              (s.smsLimit !== undefined && s.smsLimit <= 0) ||
                              s.smsEnabled === false ||
                              s.smsArkeselActive === false) && (
                              <span className="ml-1 font-sans font-semibold text-red-600 dark:text-red-400">
                                · Arkesel Off
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            {quote.isOverridden
                              ? 'Custom owner override'
                              : `Calc: Base ${quote.basePlanCost} + Seats ${quote.studentSeatCost} + Modules ${quote.moduleCost}`}
                          </div>
                        </td>
                        <td className="px-5 py-3.5 text-xs">
                          {(() => {
                            const expired = isSchoolPlanExpired(s);
                            const isBlocked = s.subscriptionStatus === 'suspended' || expired;
                            return (
                              <>
                                <div className={`font-semibold capitalize ${isBlocked ? 'text-red-600' : 'text-emerald-700 dark:text-emerald-400'}`}>
                                  {expired ? 'Expired' : s.subscriptionStatus} {s.approved ? '· Approved' : '· Pending'}
                                </div>
                                <div className="text-slate-500 font-mono tabular-nums">
                                  Exp: {s.subscriptionExpiresAt ? String(s.subscriptionExpiresAt).slice(0, 10) : '—'}
                                </div>
                              </>
                            );
                          })()}
                        </td>
                        <td className="px-5 py-3.5 text-right space-x-1.5 whitespace-nowrap">
                          {can('manage_schools') && (
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => openAssignAdminModal(s)}
                            >
                              <UserPlus className="h-3.5 w-3.5" /> Assign Admin
                            </Button>
                          )}
                          {can('manage_schools') && (
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => {
                                setSmsQuotaModalSchool(s);
                                setSmsLimitInput(String(s.smsLimit ?? Math.max(100, s.smsCredits)));
                                setSmsCreditsInput(String(s.smsCredits ?? 100));
                              }}
                            >
                              <MessageSquare className="h-3.5 w-3.5" /> SMS Limit
                            </Button>
                          )}
                          {can('manage_packages') && (
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => {
                                setPriceModalSchool(s);
                                setOverrideAmountInput(
                                  typeof s.customSubscriptionPriceGhs === 'number'
                                    ? String(s.customSubscriptionPriceGhs)
                                    : ''
                                );
                              }}
                            >
                              <Pencil className="h-3.5 w-3.5" /> Set Price
                            </Button>
                          )}
                          {isPlatformOwner && (
                            <Button size="sm" variant="outline" onClick={() => onOpenSchool(s)}>
                              Enter Portal
                            </Button>
                          )}
                          {can('manage_schools') && (
                            s.subscriptionStatus === 'suspended' || isSchoolPlanExpired(s) ? (
                              <Button size="sm" onClick={() => handleToggleSchoolStatus(s, 'active')}>
                                {isSchoolPlanExpired(s) ? 'Reactivate (+30d)' : 'Reactivate'}
                              </Button>
                            ) : (
                              <Button size="sm" variant="ghost" onClick={() => handleToggleSchoolStatus(s, 'suspended')}>
                                <PauseCircle className="h-3.5 w-3.5 text-amber-600" /> Suspend
                              </Button>
                            )
                          )}
                          {can('delete_schools') && (
                            <Button
                              size="sm"
                              variant="ghost"
                              className="text-red-600 hover:bg-red-50 hover:text-red-700 dark:text-red-400 dark:hover:bg-red-950/40"
                              onClick={() => {
                                setDeleteModalSchool(s);
                                setDeleteConfirmInput('');
                                setDeleteError('');
                              }}
                            >
                              <Trash2 className="h-3.5 w-3.5" /> Delete
                            </Button>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {tab === 'leads' && (can('manage_leads') || can('manage_users')) && (
        <div className="space-y-6">
          {/* Prospective School Patronage Requests */}
          <Card className="overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-6 py-4 dark:border-slate-800">
              <div>
                <h2 className="text-base font-semibold flex items-center gap-2">
                  <ClipboardList className="h-4 w-4 text-emerald-700 dark:text-emerald-400" />
                  Prospective Schools &amp; Patronage Inquiries ({leads.length})
                </h2>
                <p className="text-xs text-slate-500">
                  Schools and proprietors who requested a quote, demo, or setup of EDUGAP.
                </p>
              </div>
              <Button size="sm" onClick={onRegisterNewSchool}>
                <Plus className="h-3.5 w-3.5" /> Onboard School
              </Button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-slate-500 dark:border-slate-800 dark:bg-slate-950">
                  <tr>
                    <th className="px-5 py-3 font-medium">School &amp; Contact</th>
                    <th className="px-5 py-3 font-medium">Requirements &amp; Quote</th>
                    <th className="px-5 py-3 font-medium">Notes</th>
                    <th className="px-5 py-3 font-medium text-right">Follow-Up Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {leads.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="px-5 py-8 text-center text-slate-500">
                        No patronage inquiries submitted yet. Prospective schools can submit requests from the landing page.
                      </td>
                    </tr>
                  ) : (
                    leads.map((lead) => (
                      <tr key={lead.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                        <td className="px-5 py-3.5">
                          <div className="font-semibold text-slate-950 dark:text-white">{lead.schoolName}</div>
                          <div className="text-slate-600 dark:text-slate-300">
                            {lead.contactName} ({lead.contactRole || 'Contact'})
                          </div>
                          <div className="font-mono text-[11px] text-slate-500">
                            {lead.phone} · {lead.email}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            {lead.town ? `${lead.town}, ` : ''}{lead.country || 'Ghana'} · {lead.schoolType}
                          </div>
                        </td>
                        <td className="px-5 py-3.5">
                          <div className="font-semibold tabular-nums">
                            {lead.estimatedStudents} students · {lead.preferredPlan} ({lead.billingCycle})
                          </div>
                          <div className="font-mono font-bold text-emerald-800 dark:text-emerald-400 tabular-nums">
                            Est. {formatMoney(lead.estimatedQuoteGhs || 0, 'GHS')}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            {(lead.requestedModules || []).length} requested modules
                          </div>
                        </td>
                        <td className="px-5 py-3.5 max-w-xs text-slate-600 dark:text-slate-300">
                          {lead.notes || '—'}
                        </td>
                        <td className="px-5 py-3.5 text-right whitespace-nowrap space-x-2">
                          <div className="inline-flex items-center justify-end gap-2">
                            <Select
                              className="inline-block w-36 h-8 text-xs"
                              value={lead.status}
                              disabled={!can('manage_leads')}
                              onChange={async (e) => {
                                try {
                                  await updatePlatformLeadStatusViaApi(lead.id, e.target.value as PatronageLead['status']);
                                  setStatusMessage(`Updated patronage lead "${lead.schoolName}" to ${e.target.value}.`);
                                  await loadData();
                                } catch (err) {
                                  setStatusMessage(err instanceof Error ? err.message : 'Unable to update lead status.');
                                }
                              }}
                            >
                              <option value="new">New Inquiry</option>
                              <option value="contacted">Contacted</option>
                              <option value="demo_scheduled">Demo Scheduled</option>
                              <option value="onboarded">Onboarded</option>
                              <option value="archived">Archived</option>
                            </Select>
                            {can('manage_leads') &&
                              (confirmDeleteLeadId === lead.id ? (
                                <div className="inline-flex items-center gap-1">
                                  <Button
                                    size="sm"
                                    variant="danger"
                                    disabled={deletingLeadId === lead.id}
                                    onClick={async () => {
                                      setDeletingLeadId(lead.id);
                                      try {
                                        await deletePlatformLeadViaApi(lead.id);
                                        setConfirmDeleteLeadId(null);
                                        setStatusMessage(`Permanently deleted inquiry from "${lead.schoolName}".`);
                                        await loadData();
                                      } catch (err) {
                                        setStatusMessage(err instanceof Error ? err.message : 'Unable to delete inquiry.');
                                      } finally {
                                        setDeletingLeadId(null);
                                      }
                                    }}
                                  >
                                    {deletingLeadId === lead.id ? '...' : 'Confirm'}
                                  </Button>
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    disabled={deletingLeadId === lead.id}
                                    onClick={() => setConfirmDeleteLeadId(null)}
                                  >
                                    Cancel
                                  </Button>
                                </div>
                              ) : (
                                <Button
                                  size="sm"
                                  variant="outline"
                                  title={`Delete inquiry from ${lead.schoolName}`}
                                  onClick={() => setConfirmDeleteLeadId(lead.id)}
                                  className="text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/40"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </Button>
                              ))}
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </Card>

          {/* Signed-Up Platform Users Directory */}
          <Card className="overflow-hidden">
            <div className="border-b border-slate-200 px-6 py-4 dark:border-slate-800">
              <h2 className="text-base font-semibold">Signed-On Platform Users ({users.length})</h2>
              <p className="text-xs text-slate-500">
                Every user who has signed into EDUGAP, including unassigned accounts awaiting school setup or portal invites.
              </p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-slate-500 dark:border-slate-800 dark:bg-slate-950">
                  <tr>
                    <th className="px-5 py-3 font-medium">User</th>
                    <th className="px-5 py-3 font-medium">Role &amp; Tenant</th>
                    <th className="px-5 py-3 font-medium">Signed Up</th>
                    <th className="px-5 py-3 font-medium text-right">Account Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {users.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="px-5 py-8 text-center text-slate-500">
                        No signed-on user profiles found.
                      </td>
                    </tr>
                  ) : (
                    users.map((u) => {
                      const matchedSchool = schools.find((s) => s.id === u.schoolId);
                      return (
                        <tr key={u.uid} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                          <td className="px-5 py-3">
                            <div className="font-semibold text-slate-950 dark:text-white">{u.displayName || 'Unnamed User'}</div>
                            <div className="font-mono text-[11px] text-slate-500">{u.email}</div>
                          </td>
                          <td className="px-5 py-3">
                            <div className="font-medium">{u.role}</div>
                            <div className="text-[11px] text-slate-500">
                              {matchedSchool ? `${matchedSchool.name} (${matchedSchool.schoolCode})` : u.schoolId || 'Unassigned'}
                            </div>
                          </td>
                          <td className="px-5 py-3 font-mono text-[11px] text-slate-500 tabular-nums">
                            {(u.createdAt || '').slice(0, 10) || '—'}
                          </td>
                          <td className="px-5 py-3 text-right whitespace-nowrap">
                            <div className="inline-flex items-center justify-end gap-2">
                              <Select
                                className="inline-block w-32 h-8 text-xs"
                                value={u.status}
                                disabled={!can('manage_users')}
                                onChange={async (e) => {
                                  try {
                                    await updateUserStatusByAdmin(u.uid, e.target.value as UserProfile['status']);
                                    setStatusMessage(`Updated ${u.email} status to ${e.target.value}.`);
                                    await loadData();
                                  } catch (err) {
                                    setStatusMessage(err instanceof Error ? err.message : 'Unable to update user status.');
                                  }
                                }}
                              >
                                <option value="active">Active</option>
                                <option value="pending">Pending</option>
                                <option value="suspended">Suspended</option>
                              </Select>
                              {can('manage_users') &&
                                u.uid !== actorUid &&
                                u.role !== 'Platform Super Admin' && (
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    title={`Permanently delete ${u.email}`}
                                    onClick={() => {
                                      setDeleteModalUser(u);
                                      setDeleteUserConfirmInput('');
                                      setDeleteUserError('');
                                    }}
                                    className="text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/40"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </Button>
                                )}
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      )}

      {tab === 'packages' && can('manage_packages') && (
        <div className="space-y-6">
          {/* System Owner Dynamic Per-Student & Feature Pricing Rules */}
          <Card className="p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <h2 className="text-base font-semibold">CEO of EduGap Pricing Rules (Per Student &amp; Per Feature)</h2>
                <p className="text-xs text-slate-500">
                  Set your own pricing per enrolled student and per module/capability requested by each school. Changes apply immediately to public quotes and new signups.
                </p>
              </div>
              <div className="flex items-center gap-3">
                <label className="text-xs font-medium">Default Trial Days:</label>
                <Input
                  type="number"
                  className="w-20 h-9"
                  value={trialDays}
                  onChange={(e) => setTrialDays(Number(e.target.value))}
                />
                <Button size="sm" onClick={handleSavePackages}>Save All Pricing</Button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 text-xs">
              <div className="lg:col-span-2">
                <label className="block font-medium mb-1">Active Pricing Model</label>
                <Select
                  value={editablePricing.pricingModel}
                  onChange={(e) =>
                    setEditablePricing({ ...editablePricing, pricingModel: e.target.value as PricingModelType })
                  }
                >
                  <option value="hybrid">Hybrid (Base Tier + Per Student + Selected Modules)</option>
                  <option value="per_student">Usage-Based (Per Student + Selected Modules Only)</option>
                  <option value="flat_tier">Flat Package Tier (+ Optional Extra Modules)</option>
                </Select>
              </div>
              <div>
                <label className="block font-medium mb-1">Per Student / Month (GHS)</label>
                <Input
                  type="number"
                  step="0.5"
                  value={editablePricing.perStudentMonthlyGhs}
                  onChange={(e) =>
                    setEditablePricing({ ...editablePricing, perStudentMonthlyGhs: Number(e.target.value) })
                  }
                />
              </div>
              <div>
                <label className="block font-medium mb-1">Per Student / Quarter (GHS)</label>
                <Input
                  type="number"
                  step="0.5"
                  value={editablePricing.perStudentQuarterlyGhs}
                  onChange={(e) =>
                    setEditablePricing({ ...editablePricing, perStudentQuarterlyGhs: Number(e.target.value) })
                  }
                />
              </div>
              <div>
                <label className="block font-medium mb-1">Per Student / Year (GHS)</label>
                <Input
                  type="number"
                  step="0.5"
                  value={editablePricing.perStudentAnnualGhs}
                  onChange={(e) =>
                    setEditablePricing({ ...editablePricing, perStudentAnnualGhs: Number(e.target.value) })
                  }
                />
              </div>
            </div>

            <div className="border-t border-slate-200 pt-4 dark:border-slate-800 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold">Feature / Module Monthly Pricing (GHS)</h3>
                  <p className="text-xs text-slate-500">
                    Schools are billed according to the specific capabilities they require the system to perform.
                  </p>
                </div>
                <div className="flex items-center gap-2 text-xs">
                  <label className="font-medium">SMS Credit Price (GHS):</label>
                  <Input
                    type="number"
                    step="0.01"
                    className="w-24 h-8"
                    value={editablePricing.smsCreditPriceGhs}
                    onChange={(e) =>
                      setEditablePricing({ ...editablePricing, smsCreditPriceGhs: Number(e.target.value) })
                    }
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {ALL_MODULES.map((mod) => (
                  <div
                    key={mod.key}
                    className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 px-3 py-2 text-xs dark:border-slate-800"
                  >
                    <span className="font-medium truncate">{mod.label}</span>
                    <div className="flex items-center gap-1 shrink-0">
                      <span className="text-slate-400">GHS</span>
                      <Input
                        type="number"
                        min={0}
                        step="1"
                        className="w-20 h-7 text-right font-mono"
                        value={editablePricing.moduleMonthlyPricesGhs?.[mod.key] ?? 0}
                        onChange={(e) => {
                          const nextModules: Record<ModuleKey, number> = {
                            ...editablePricing.moduleMonthlyPricesGhs,
                            [mod.key]: Math.max(0, Number(e.target.value)),
                          };
                          setEditablePricing({ ...editablePricing, moduleMonthlyPricesGhs: nextModules });
                        }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </Card>

          {/* Subscription Tiers Matrix */}
          <Card className="p-6 space-y-4">
            <div>
              <h2 className="text-base font-semibold">Subscription Tiers &amp; Per-Tier Student Rates</h2>
              <p className="text-xs text-slate-500">Customize base package fees and per-student seat pricing for each tier.</p>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {editablePlans.map((plan, idx) => (
                <Card key={plan.id} className="p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="font-display font-bold">{plan.name}</span>
                    <span className="text-xs text-slate-500">{plan.includedModules.length} modules</span>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
                    <div>
                      <label className="block mb-1">Max Students</label>
                      <Input
                        type="number"
                        value={plan.maxStudents}
                        onChange={(e) => {
                          const next = [...editablePlans];
                          next[idx].maxStudents = Number(e.target.value);
                          setEditablePlans(next);
                        }}
                      />
                    </div>
                    <div>
                      <label className="block mb-1">Base Monthly (GHS)</label>
                      <Input
                        type="number"
                        value={plan.monthlyPriceGhs}
                        onChange={(e) => {
                          const next = [...editablePlans];
                          next[idx].monthlyPriceGhs = Number(e.target.value);
                          setEditablePlans(next);
                        }}
                      />
                    </div>
                    <div>
                      <label className="block mb-1">Base Quarterly (GHS)</label>
                      <Input
                        type="number"
                        value={plan.quarterlyPriceGhs}
                        onChange={(e) => {
                          const next = [...editablePlans];
                          next[idx].quarterlyPriceGhs = Number(e.target.value);
                          setEditablePlans(next);
                        }}
                      />
                    </div>
                    <div>
                      <label className="block mb-1">Base Annual (GHS)</label>
                      <Input
                        type="number"
                        value={plan.annualPriceGhs}
                        onChange={(e) => {
                          const next = [...editablePlans];
                          next[idx].annualPriceGhs = Number(e.target.value);
                          setEditablePlans(next);
                        }}
                      />
                    </div>
                    <div>
                      <label className="block mb-1">Per Student / Mo</label>
                      <Input
                        type="number"
                        step="0.5"
                        value={plan.perStudentMonthlyGhs ?? editablePricing.perStudentMonthlyGhs}
                        onChange={(e) => {
                          const next = [...editablePlans];
                          next[idx].perStudentMonthlyGhs = Number(e.target.value);
                          setEditablePlans(next);
                        }}
                      />
                    </div>
                    <div>
                      <label className="block mb-1">Per Student / Yr</label>
                      <Input
                        type="number"
                        step="0.5"
                        value={plan.perStudentAnnualGhs ?? editablePricing.perStudentAnnualGhs}
                        onChange={(e) => {
                          const next = [...editablePlans];
                          next[idx].perStudentAnnualGhs = Number(e.target.value);
                          setEditablePlans(next);
                        }}
                      />
                    </div>
                  </div>
                </Card>
              ))}
            </div>
          </Card>

          {/* SMS Top-Up Packages (Paid by schools when reaching their SMS limit) */}
          <Card className="p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold">SMS Top-Up Packages (School Self-Service Amounts)</h2>
                <p className="text-xs text-slate-500">
                  Set the exact bundle credits and GHS prices offered to schools whenever they hit their assigned SMS limit and trigger a top-up. When a school pays for a top-up, <strong>85%</strong> of the package units are automatically credited to their account (15% retained as platform margin).
                </p>
              </div>
              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    const current = editablePricing.smsTopUpPackages || DEFAULT_SMS_TOPUP_PACKAGES;
                    const nextPkg: SmsTopUpPackage = {
                      id: `sms_pkg_${Date.now().toString().slice(-5)}`,
                      name: 'Custom SMS Bundle',
                      credits: 1000,
                      priceGhs: 75,
                    };
                    setEditablePricing({
                      ...editablePricing,
                      smsTopUpPackages: [...current, nextPkg],
                    });
                  }}
                >
                  <Plus className="h-3.5 w-3.5" /> Add SMS Package
                </Button>
                <Button size="sm" onClick={handleSavePackages}>
                  Save SMS Packages
                </Button>
              </div>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
              {(editablePricing.smsTopUpPackages || DEFAULT_SMS_TOPUP_PACKAGES).map((pkg, idx, arr) => (
                <Card key={pkg.id} className="p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <Input
                      className="h-8 font-semibold"
                      value={pkg.name}
                      onChange={(e) => {
                        const next = [...arr];
                        next[idx] = { ...pkg, name: e.target.value };
                        setEditablePricing({ ...editablePricing, smsTopUpPackages: next });
                      }}
                    />
                    {arr.length > 1 && (
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() => {
                          const next = arr.filter((_, i) => i !== idx);
                          setEditablePricing({ ...editablePricing, smsTopUpPackages: next });
                        }}
                      >
                        <Trash2 className="h-3.5 w-3.5 text-red-600" />
                      </Button>
                    )}
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] text-slate-500 mb-1">SMS Credits</label>
                      <Input
                        type="number"
                        min={1}
                        value={pkg.credits}
                        onChange={(e) => {
                          const next = [...arr];
                          next[idx] = { ...pkg, credits: Math.max(1, Number(e.target.value)) };
                          setEditablePricing({ ...editablePricing, smsTopUpPackages: next });
                        }}
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-500 mb-1">Top-Up Amount (GHS)</label>
                      <Input
                        type="number"
                        min={1}
                        step="0.5"
                        value={pkg.priceGhs}
                        onChange={(e) => {
                          const next = [...arr];
                          next[idx] = { ...pkg, priceGhs: Math.max(1, Number(e.target.value)) };
                          setEditablePricing({ ...editablePricing, smsTopUpPackages: next });
                        }}
                      />
                    </div>
                  </div>
                </Card>
              ))}
            </div>
          </Card>
        </div>
      )}

      {tab === 'tickets' && can('manage_tickets') && (
        <Card className="p-6 space-y-4">
          <h2 className="text-base font-semibold">School Support Queue</h2>
          {tickets.length === 0 ? (
            <p className="text-sm text-slate-500">No support requests filed across tenants.</p>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-slate-800">
              {tickets.map((t) => (
                <div key={t.id} className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div>
                    <div className="text-sm font-semibold">{t.subject}</div>
                    <div className="text-xs text-slate-500">
                      {t.schoolName} · {t.createdByEmail} · Priority: {t.priority}
                    </div>
                    <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">{t.message}</p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <Select
                      className="w-36 h-9 text-xs"
                      value={t.status}
                      disabled={!can('manage_tickets')}
                      onChange={async (e) => {
                        try {
                          await updatePlatformTicketStatusViaApi(t.id, e.target.value as SupportTicket['status']);
                          await loadData();
                        } catch (err) {
                          setStatusMessage(err instanceof Error ? err.message : 'Unable to update support ticket.');
                        }
                      }}
                    >
                      <option value="open">Open</option>
                      <option value="in_progress">In Progress</option>
                      <option value="resolved">Resolved</option>
                    </Select>
                    {can('manage_tickets') &&
                      (confirmDeleteTicketId === t.id ? (
                        <div className="inline-flex items-center gap-1">
                          <Button
                            size="sm"
                            variant="danger"
                            disabled={deletingTicketId === t.id}
                            onClick={async () => {
                              setDeletingTicketId(t.id);
                              try {
                                await deletePlatformTicketViaApi(t.id);
                                setConfirmDeleteTicketId(null);
                                setStatusMessage(`Permanently deleted support ticket "${t.subject}".`);
                                await loadData();
                              } catch (err) {
                                setStatusMessage(err instanceof Error ? err.message : 'Unable to delete ticket.');
                              } finally {
                                setDeletingTicketId(null);
                              }
                            }}
                          >
                            {deletingTicketId === t.id ? '...' : 'Confirm'}
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={deletingTicketId === t.id}
                            onClick={() => setConfirmDeleteTicketId(null)}
                          >
                            Cancel
                          </Button>
                        </div>
                      ) : (
                        <Button
                          size="sm"
                          variant="outline"
                          title={`Delete ticket ${t.subject}`}
                          onClick={() => setConfirmDeleteTicketId(t.id)}
                          className="text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/40"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      )}

      {tab === 'announcements' && can('manage_announcements') && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <Card className="lg:col-span-5 p-6">
            <h2 className="text-base font-semibold mb-4">Broadcast Platform Announcement</h2>
            <form onSubmit={handlePublishAnnouncement} className="space-y-4">
              <div>
                <label className="block text-xs font-medium mb-1">Title</label>
                <Input
                  required
                  placeholder="e.g. Scheduled Maintenance or WAEC Update"
                  value={newAnnouncement.title}
                  onChange={(e) => setNewAnnouncement({ ...newAnnouncement, title: e.target.value })}
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Message</label>
                <Textarea
                  required
                  placeholder="Announcement visible to all school administrators..."
                  value={newAnnouncement.body}
                  onChange={(e) => setNewAnnouncement({ ...newAnnouncement, body: e.target.value })}
                />
              </div>
              <Button type="submit" className="w-full">Publish Announcement</Button>
            </form>
          </Card>

          <Card className="lg:col-span-7 p-6 space-y-4">
            <h2 className="text-base font-semibold">Published Platform Notices</h2>
            {announcements.length === 0 ? (
              <p className="text-sm text-slate-500">No announcements published yet.</p>
            ) : (
              <div className="divide-y divide-slate-200 dark:divide-slate-800">
                {announcements.map((a) => (
                  <div key={a.id} className="py-3 flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-semibold">{a.title}</span>
                        <span className="text-xs font-mono text-slate-500">{a.createdAt}</span>
                      </div>
                      <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">{a.body}</p>
                    </div>
                    {confirmDeleteAnnouncementId === a.id ? (
                      <div className="inline-flex items-center gap-1 shrink-0">
                        <Button
                          size="sm"
                          variant="danger"
                          disabled={deletingAnnouncementId === a.id}
                          onClick={() => handleDeleteAnnouncement(a.id)}
                        >
                          {deletingAnnouncementId === a.id ? '...' : 'Confirm'}
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={deletingAnnouncementId === a.id}
                          onClick={() => setConfirmDeleteAnnouncementId(null)}
                        >
                          Cancel
                        </Button>
                      </div>
                    ) : (
                      <Button
                        size="sm"
                        variant="outline"
                        title="Delete announcement"
                        onClick={() => setConfirmDeleteAnnouncementId(a.id)}
                        className="shrink-0 text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/40"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      )}

      {tab === 'website' && (isPlatformOwner || can('manage_packages') || can('manage_announcements')) && (
        <LandingPageEditor
          pricingRules={pricingRules}
          onSaved={async () => {
            await onRefreshConfig();
          }}
        />
      )}

      {tab === 'contact' && (isPlatformOwner || can('manage_packages')) && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <Card className="lg:col-span-7 p-6 space-y-5">
            <div className="flex items-start gap-3">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#16a34a] text-white shadow-sm">
                <WhatsAppIcon className="h-5 w-5" />
              </div>
              <div>
                <h2 className="font-display text-lg font-bold text-slate-950 dark:text-white">
                  CEO of EduGap Contact Icons
                </h2>
                <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5 leading-relaxed">
                  Configure your direct <strong>Call</strong>, <strong>WhatsApp</strong>, <strong>Gmail</strong>, and <strong>Google Maps</strong> links. Tapping any icon on the Main Website opens that app right on the visitor&apos;s device with your details preloaded.
                </p>
              </div>
            </div>

            {ownerContactError && (
              <div className="rounded-lg border border-red-300 bg-red-50 px-3.5 py-2.5 text-xs text-red-900 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200">
                {ownerContactError}
              </div>
            )}

            <form onSubmit={handleSaveOwnerContact} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200 mb-1.5">
                    <WhatsAppIcon className="h-3.5 w-3.5 text-emerald-600" />
                    <span>CEO of EduGap WhatsApp Number</span>
                  </label>
                  <Input
                    placeholder="e.g. +233 24 123 4567 or 024 123 4567"
                    value={ownerWaPhone}
                    onChange={(e) => setOwnerWaPhone(e.target.value)}
                  />
                  <p className="mt-1 text-[11px] text-slate-500">
                    Ghana numbers starting with 0 convert to +233 automatically.
                  </p>
                </div>

                <div>
                  <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200 mb-1.5">
                    <Phone className="h-3.5 w-3.5 text-blue-600" />
                    <span>Call Phone Number (Optional)</span>
                  </label>
                  <Input
                    type="tel"
                    placeholder="Same as WhatsApp if left blank"
                    value={ownerCallPhone}
                    onChange={(e) => setOwnerCallPhone(e.target.value)}
                  />
                  <p className="mt-1 text-[11px] text-slate-500">
                    Opens the phone dialer with this number preloaded.
                  </p>
                </div>
              </div>

              <div>
                <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200 mb-1.5">
                  <Globe className="h-3.5 w-3.5 text-emerald-600" />
                  <span>WhatsApp Link / Group / Channel (Optional)</span>
                </label>
                <Input
                  type="url"
                  placeholder="e.g. https://wa.me/233241234567 or https://chat.whatsapp.com/..."
                  value={ownerWaUrl}
                  onChange={(e) => setOwnerWaUrl(e.target.value)}
                />
                <p className="mt-1 text-[11px] text-slate-500">
                  If filled, this link takes priority over the WhatsApp number above.
                </p>
              </div>

              <div>
                <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200 mb-1.5">
                  <Mail className="h-3.5 w-3.5 text-rose-600" />
                  <span>Owner Email (for Gmail icon)</span>
                </label>
                <Input
                  type="email"
                  placeholder="godsentbuz@gmail.com"
                  value={ownerEmailAddr}
                  onChange={(e) => setOwnerEmailAddr(e.target.value)}
                />
                <p className="mt-1 text-[11px] text-slate-500">
                  Opens Gmail with this email address preloaded. Defaults to godsentbuz@gmail.com if left blank.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200 mb-1.5">
                    <MapPin className="h-3.5 w-3.5 text-amber-600" />
                    <span>Office Location / Address</span>
                  </label>
                  <Input
                    placeholder="e.g. Kasoa, Central Region, Ghana"
                    value={ownerLocationText}
                    onChange={(e) => setOwnerLocationText(e.target.value)}
                  />
                  <p className="mt-1 text-[11px] text-slate-500">
                    Address, town, or GPS coordinates to search on Google Maps.
                  </p>
                </div>

                <div>
                  <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200 mb-1.5">
                    <MapPin className="h-3.5 w-3.5 text-amber-600" />
                    <span>Google Maps Link (Optional)</span>
                  </label>
                  <Input
                    type="url"
                    placeholder="https://maps.app.goo.gl/..."
                    value={ownerMapLink}
                    onChange={(e) => setOwnerMapLink(e.target.value)}
                  />
                  <p className="mt-1 text-[11px] text-slate-500">
                    If filled, this pin link takes priority over the address.
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setOwnerWaPhone('');
                    setOwnerWaUrl('');
                    setOwnerCallPhone('');
                    setOwnerEmailAddr('');
                    setOwnerLocationText('');
                    setOwnerMapLink('');
                    setOwnerContactError('');
                  }}
                >
                  Clear Fields
                </Button>
                <Button
                  type="submit"
                  disabled={savingOwnerContact}
                  className="bg-[#16a34a] text-white hover:bg-[#15803d]"
                >
                  <WhatsAppIcon className="h-4 w-4" />
                  {savingOwnerContact ? 'Saving...' : 'Save Contact Details'}
                </Button>
              </div>
            </form>
          </Card>

          <Card className="lg:col-span-5 p-6 space-y-4">
            <h3 className="text-sm font-bold text-slate-950 dark:text-white flex items-center gap-2">
              <Eye className="h-4 w-4 text-emerald-600" />
              <span>Live Device-Action Preview</span>
            </h3>
            <div className="rounded-xl bg-[#1f2c8c] p-5 text-center space-y-3 text-white">
              <p className="text-xs text-blue-100">
                Tap any icon below to test how it opens on your device:
              </p>
              <div className="flex flex-wrap items-center justify-center gap-3">
                {ownerPreviewTelHref ? (
                  <a
                    href={ownerPreviewTelHref}
                    title="Test Phone Dialer"
                    aria-label="Test Phone Dialer"
                    className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-white/15 text-white hover:bg-white/25 transition-colors"
                  >
                    <Phone className="h-4 w-4" />
                  </a>
                ) : (
                  <span className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-white/10 text-white/40" title="Enter a phone number">
                    <Phone className="h-4 w-4" />
                  </span>
                )}
                {ownerPreviewHref ? (
                  <a
                    href={ownerPreviewHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    title="Test WhatsApp"
                    aria-label="Test WhatsApp"
                    className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-[#16a34a] text-white hover:bg-[#15803d] transition-colors"
                  >
                    <WhatsAppIcon className="h-5 w-5" />
                  </a>
                ) : (
                  <span className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-white/10 text-white/40" title="Enter a WhatsApp number or link">
                    <WhatsAppIcon className="h-5 w-5" />
                  </span>
                )}
                <a
                  href={ownerPreviewGmailHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  title="Test Gmail Compose"
                  aria-label="Test Gmail Compose"
                  className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-white/15 text-white hover:bg-white/25 transition-colors"
                >
                  <Mail className="h-4 w-4" />
                </a>
                {ownerPreviewMapsHref ? (
                  <a
                    href={ownerPreviewMapsHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    title="Test Google Maps Location"
                    aria-label="Test Google Maps Location"
                    className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-white/15 text-white hover:bg-white/25 transition-colors"
                  >
                    <MapPin className="h-4 w-4" />
                  </a>
                ) : (
                  <span className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-white/10 text-white/40" title="Enter an address or Google Maps link">
                    <MapPin className="h-4 w-4" />
                  </span>
                )}
              </div>
              <div className="space-y-1 text-[11px] text-blue-100/85 pt-1">
                {ownerPreviewTelHref && <p>Call: {ownerCallPhone.trim() || ownerWaPhone.trim()}</p>}
                <p>Gmail: {ownerEmailAddr.trim() || 'godsentbuz@gmail.com'}</p>
                {ownerPreviewMapsHref && <p>Map: {ownerLocationText.trim() || 'Custom Google Maps Pin'}</p>}
              </div>
            </div>

            <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-4 text-center space-y-2.5 dark:border-emerald-900 dark:bg-emerald-950/25">
              {ownerPreviewHref ? (
                <WhatsAppButton
                  href={ownerPreviewHref}
                  label="Chat CEO of EduGap"
                  size="sm"
                />
              ) : (
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Enter a WhatsApp number or link to enable the green WhatsApp button.
                </p>
              )}
            </div>

            <div className="space-y-2 text-xs text-slate-600 dark:text-slate-300 pt-2 border-t border-slate-200 dark:border-slate-800">
              <p className="font-semibold text-slate-900 dark:text-white">Where these icons appear:</p>
              <div className="flex items-start gap-2">
                <Globe className="h-3.5 w-3.5 text-blue-600 shrink-0 mt-0.5" />
                <span><strong>Main Website:</strong> Visitors can call, WhatsApp, email via Gmail, or open your location on Google Maps right from the home page.</span>
              </div>
              <div className="flex items-start gap-2">
                <Building2 className="h-3.5 w-3.5 text-emerald-600 shrink-0 mt-0.5" />
                <span><strong>School Admin Dashboard:</strong> Every school administrator sees a direct WhatsApp button with their school name &amp; code pre-filled.</span>
              </div>
            </div>
          </Card>
        </div>
      )}

      {tab === 'privacy' && can('manage_privacy') && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <Card className="lg:col-span-7 p-6">
            <div className="mb-4 flex items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-semibold text-slate-950 dark:text-white">
                  System Privacy Policy Editor
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Every user must read and accept this policy before creating an account or registering a school.
                </p>
              </div>
              {editablePricing.privacyPolicyUpdatedAt && (
                <span className="text-[11px] font-mono text-slate-500">
                  Updated: {editablePricing.privacyPolicyUpdatedAt}
                </span>
              )}
            </div>
            <form onSubmit={handleSavePrivacyPolicy} className="space-y-4">
              <div>
                <label className="block text-xs font-medium mb-1">Policy Title</label>
                <Input
                  required
                  value={privacyPolicyTitle}
                  onChange={(e) => setPrivacyPolicyTitle(e.target.value)}
                  placeholder="EDUGAP Privacy Policy & Data Protection Notice"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Policy Content</label>
                <Textarea
                  required
                  className="min-h-[320px] font-sans text-xs leading-relaxed"
                  value={privacyPolicyText}
                  onChange={(e) => setPrivacyPolicyText(e.target.value)}
                  placeholder="Enter clear sections covering school data isolation, user accounts, student records, and inquiries..."
                />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setPrivacyPolicyTitle(DEFAULT_PRIVACY_POLICY_TITLE);
                    setPrivacyPolicyText(DEFAULT_PRIVACY_POLICY_TEXT);
                  }}
                >
                  Restore Default Template
                </Button>
                <Button type="submit" disabled={savingPrivacyPolicy}>
                  {savingPrivacyPolicy ? 'Saving Policy...' : 'Publish Privacy Policy'}
                </Button>
              </div>
            </form>
          </Card>

          <Card className="lg:col-span-5 p-6 space-y-3">
            <h3 className="text-sm font-semibold text-slate-950 dark:text-white">
              Live Policy Preview (Shown on Signup &amp; Footer)
            </h3>
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-950 max-h-[420px] overflow-y-auto space-y-2">
              <div className="font-display text-sm font-bold text-[#14356b] dark:text-emerald-400">
                {privacyPolicyTitle || DEFAULT_PRIVACY_POLICY_TITLE}
              </div>
              <div className="whitespace-pre-wrap text-xs leading-relaxed text-slate-700 dark:text-slate-300">
                {privacyPolicyText || DEFAULT_PRIVACY_POLICY_TEXT}
              </div>
            </div>
          </Card>
        </div>
      )}

      {tab === 'activities' && can('view_activities') && (
        <Card className="p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-semibold">Recent System Activities</h2>
            {isPlatformOwner && activities.length > 0 &&
              (confirmClearAllActivities ? (
                <div className="inline-flex items-center gap-2">
                  <Button
                    size="sm"
                    variant="danger"
                    disabled={deletingActivityId === '__all__'}
                    onClick={async () => {
                      setDeletingActivityId('__all__');
                      try {
                        await clearPlatformActivitiesViaApi();
                        setConfirmClearAllActivities(false);
                        setStatusMessage('All activity logs permanently cleared from Supabase.');
                        await loadData();
                      } catch (err) {
                        setStatusMessage(err instanceof Error ? err.message : 'Unable to clear activity logs.');
                      } finally {
                        setDeletingActivityId(null);
                      }
                    }}
                  >
                    {deletingActivityId === '__all__' ? 'Clearing...' : 'Confirm Clear All'}
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={deletingActivityId === '__all__'}
                    onClick={() => setConfirmClearAllActivities(false)}
                  >
                    Cancel
                  </Button>
                </div>
              ) : (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setConfirmClearAllActivities(true)}
                  className="text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/40"
                >
                  <Trash2 className="h-3.5 w-3.5" /> Clear All Logs
                </Button>
              ))}
          </div>
          {activities.length === 0 ? (
            <p className="text-xs text-slate-500">No platform activities recorded yet.</p>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
              {activities.map((act) => (
                <div key={act.id} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-semibold text-slate-950 dark:text-white">{act.summary}</div>
                    <div className="text-[11px] text-slate-500">
                      <span className="font-mono">{act.action}</span>
                      {act.actorEmail ? ` · by ${act.actorEmail}` : ''}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <div className="font-mono text-[11px] text-slate-500">
                      {(act.createdAt || '').slice(0, 16).replace('T', ' ')}
                    </div>
                    {confirmDeleteActivityId === act.id ? (
                      <div className="inline-flex items-center gap-1">
                        <Button
                          size="sm"
                          variant="danger"
                          disabled={deletingActivityId === act.id}
                          onClick={async () => {
                            setDeletingActivityId(act.id);
                            try {
                              await deletePlatformActivityViaApi(act.id);
                              setConfirmDeleteActivityId(null);
                              await loadData();
                            } catch (err) {
                              setStatusMessage(err instanceof Error ? err.message : 'Unable to delete activity entry.');
                            } finally {
                              setDeletingActivityId(null);
                            }
                          }}
                        >
                          {deletingActivityId === act.id ? '...' : 'Confirm'}
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={deletingActivityId === act.id}
                          onClick={() => setConfirmDeleteActivityId(null)}
                        >
                          Cancel
                        </Button>
                      </div>
                    ) : (
                      <Button
                        size="sm"
                        variant="outline"
                        title="Delete activity entry"
                        onClick={() => setConfirmDeleteActivityId(act.id)}
                        className="text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/40"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      )}

      {tab === 'gateways' && isPlatformOwner && (
        <div className="space-y-6">
          {gatewayStatus.gatewaySchemaReady === false && (
            <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-xs text-amber-950 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200 space-y-1">
              <div className="font-semibold">Action Required: Encrypted Gateway Vault Table Not Initialized in Supabase</div>
              <p>
                Your Supabase database does not have <code className="font-mono font-semibold">public.gateway_secrets</code> yet, so saving keys from this page cannot persist until you run{' '}
                <code className="font-mono font-semibold">supabase/migrations/002_gateway_secrets_and_sms_topup.sql</code> in your Supabase SQL Editor (or set <code className="font-mono font-semibold">ARKESEL_API_KEY</code> in this server&apos;s environment secrets).
              </p>
            </div>
          )}

          {(platformGwStatus?.arkeselSandbox === true || gatewayStatus.modes?.arkeselSandbox === true) && (
            <div className="rounded-xl border border-amber-400 bg-amber-50 p-4 text-xs text-amber-950 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-100 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-start gap-2.5 max-w-2xl">
                <AlertTriangle className="h-4 w-4 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
                <div className="space-y-0.5">
                  <div className="font-semibold">Arkesel Sandbox Mode Is Active — Real SMS Messages Are Not Being Sent</div>
                  <p className="text-[11px] leading-relaxed">
                    While Sandbox Mode is enabled, Arkesel simulates API responses without delivering text messages to real phone numbers (including School Administrator and Staff invites). Switch to Live SMS Mode to deliver messages to handsets.
                  </p>
                </div>
              </div>
              <Button
                type="button"
                size="sm"
                disabled={savingGw}
                onClick={handleSwitchArkeselLiveMode}
              >
                {savingGw ? 'Switching...' : 'Switch to Live SMS Mode'}
              </Button>
            </div>
          )}

          {gwSaveAlert && (
            <div
              className={`rounded-xl border p-4 text-xs font-medium ${
                gwSaveAlert.ok
                  ? 'border-emerald-300 bg-emerald-50 text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200'
                  : 'border-red-300 bg-red-50 text-red-900 dark:border-red-800 dark:bg-red-950/40 dark:text-red-200'
              }`}
            >
              {gwSaveAlert.text}
            </div>
          )}

          {/* Status Overview + Live Auth Probe */}
          <Card className="p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold">Central Platform SMS Key &amp; Billing Gateways</h2>
                <p className="text-xs text-slate-500">
                  Configure <strong>one central Arkesel SMS API key</strong> for all schools (schools only choose their Sender ID and buy SMS packages from you). School tuition fee collection uses each school&apos;s own payment keys configured in their School Settings.
                </p>
              </div>
              <Button size="sm" variant="outline" onClick={loadData}>
                <RefreshCw className="h-3.5 w-3.5" /> Refresh Status
              </Button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {[
                {
                  key: 'arkesel' as const,
                  label: 'Platform Arkesel SMS',
                  source: platformGwStatus?.arkeselSource || (gatewayStatus.arkesel ? 'env' : 'none'),
                  masked: platformGwStatus?.arkeselApiKeyMasked || '',
                  modeLabel: gatewayStatus.modes?.arkeselSandbox ? 'Mode: Free Sandbox' : 'Mode: Live SMS',
                },
                {
                  key: 'paystack' as const,
                  label: 'Platform Paystack (Top-Ups)',
                  source: platformGwStatus?.billing.paystackSource || 'none',
                  masked: platformGwStatus?.billing.paystackSecretMasked || '',
                  modeLabel: `Mode: ${platformGwStatus?.billing.paystackMode || gatewayStatus.modes?.paystackMode || 'unconfigured'}`,
                },
                {
                  key: 'hubtel' as const,
                  label: 'Platform Hubtel (Top-Ups)',
                  source: platformGwStatus?.billing.hubtelSource || 'none',
                  masked: platformGwStatus?.billing.hubtelClientSecretMasked || '',
                  modeLabel: platformGwStatus?.billing.hubtelPosId
                    ? `POS ID: ${platformGwStatus.billing.hubtelPosId}`
                    : 'POS ID: Not set',
                },
                {
                  key: 'mtnMomo' as const,
                  label: 'Platform MTN MoMo (Top-Ups)',
                  source: platformGwStatus?.billing.mtnMomoSource || 'none',
                  masked: platformGwStatus?.billing.mtnMomoApiKeyMasked || '',
                  modeLabel: `Env: ${platformGwStatus?.billing.mtnMomoEnvironment || gatewayStatus.modes?.mtnMomoEnvironment || 'sandbox'}`,
                },
              ].map((gw) => {
                const configured =
                  Boolean(gatewayStatus[gw.key]) ||
                  (gw.key === 'arkesel' && Boolean(platformGwStatus?.arkeselConfigured));
                const probe = gatewayProbeResults[gw.key];
                return (
                  <Card key={gw.key} className="p-4 space-y-2.5 flex flex-col justify-between">
                    <div className="space-y-1">
                      <div className="text-sm font-semibold">{gw.label}</div>
                      <div className={`text-xs font-medium ${configured ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-700 dark:text-amber-400'}`}>
                        {configured ? `Configured (${gw.source})` : 'Not Configured'}
                      </div>
                      <div className="text-[11px] text-slate-500">{gw.modeLabel}</div>
                      {gw.masked && (
                        <div className="text-[11px] font-mono text-slate-500">Key: {gw.masked}</div>
                      )}
                    </div>
                    <div className="space-y-1.5 pt-1">
                      <Button
                        size="sm"
                        variant="outline"
                        className="w-full"
                        disabled={probe?.testing}
                        onClick={() => handleProbeGateway(gw.key)}
                      >
                        {probe?.testing ? 'Testing Auth...' : 'Test API Auth'}
                      </Button>
                      {probe && !probe.testing && probe.message && (
                        <p className={`text-[11px] leading-snug ${probe.ok ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-700 dark:text-amber-300'}`}>
                          {probe.message}
                        </p>
                      )}
                    </div>
                  </Card>
                );
              })}
            </div>
          </Card>

          {/* Single Central Arkesel SMS API Key Form */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <Card className="lg:col-span-5 p-6 space-y-4">
              <div className="flex items-start gap-2.5">
                <MessageSquare className="h-5 w-5 text-emerald-700 dark:text-emerald-400 shrink-0 mt-0.5" />
                <div>
                  <h3 className="text-base font-semibold">Single Platform SMS API Key (Arkesel)</h3>
                  <p className="text-xs text-slate-500">
                    Encrypted at rest on the backend. Schools never view or configure an SMS API key—they only set their school&apos;s SMS Sender ID and consume credits up to the limit you assign.
                  </p>
                </div>
              </div>
              <div className="space-y-3 text-xs">
                <div>
                  <label className="block font-medium mb-1">
                    Arkesel API Key {platformGwStatus?.arkeselApiKeyMasked ? `(Saved: ${platformGwStatus.arkeselApiKeyMasked})` : ''}
                  </label>
                  <Input
                    type="password"
                    autoComplete="new-password"
                    placeholder="Paste new ARKESEL_API_KEY to set or rotate"
                    value={gwForm.arkeselApiKey}
                    onChange={(e) => setGwForm({ ...gwForm, arkeselApiKey: e.target.value })}
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1">Default Fallback Sender ID (Max 11 chars)</label>
                  <Input
                    maxLength={11}
                    placeholder="e.g. EDUGAP"
                    value={gwForm.arkeselDefaultSenderId}
                    onChange={(e) =>
                      setGwForm({
                        ...gwForm,
                        arkeselDefaultSenderId: e.target.value.replace(/[^a-zA-Z0-9 ]/g, '').toUpperCase(),
                      })
                    }
                  />
                </div>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={gwForm.arkeselSandbox}
                    onChange={(e) => setGwForm({ ...gwForm, arkeselSandbox: e.target.checked })}
                  />
                  <span>Enable Arkesel Free Sandbox Mode (test only without live handset delivery)</span>
                </label>
                <div className="flex flex-wrap gap-2 pt-1">
                  <Button
                    type="button"
                    size="sm"
                    disabled={savingGw}
                    onClick={() => handleSavePlatformGateways()}
                  >
                    <KeyRound className="h-3.5 w-3.5" />
                    {savingGw ? 'Saving...' : 'Save Platform SMS Key'}
                  </Button>
                  {platformGwStatus?.arkeselSource === 'database' && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={savingGw}
                      onClick={() => handleSavePlatformGateways(['arkeselApiKey'])}
                    >
                      Clear DB Key
                    </Button>
                  )}
                </div>
              </div>
            </Card>

            {/* Platform Owner Billing Gateways (for SMS Top-Ups) */}
            <Card className="lg:col-span-7 p-6 space-y-4">
              <div>
                <h3 className="text-base font-semibold">Platform Billing Gateways (For SMS Package Top-Ups)</h3>
                <p className="text-xs text-slate-500">
                  Payments made by schools when buying SMS top-up packages settle directly to these CEO of EduGap merchant credentials (separate from school student fee accounts).
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div>
                  <label className="block font-medium mb-1">Paystack Public Key</label>
                  <Input
                    placeholder="pk_test_... or pk_live_..."
                    value={gwForm.paystackPublicKey}
                    onChange={(e) => setGwForm({ ...gwForm, paystackPublicKey: e.target.value })}
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1">
                    Paystack Secret Key {platformGwStatus?.billing.paystackSecretMasked ? `(${platformGwStatus.billing.paystackSecretMasked})` : ''}
                  </label>
                  <Input
                    type="password"
                    autoComplete="new-password"
                    placeholder="sk_test_... or sk_live_..."
                    value={gwForm.paystackSecretKey}
                    onChange={(e) => setGwForm({ ...gwForm, paystackSecretKey: e.target.value })}
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1">
                    Hubtel Client ID {platformGwStatus?.billing.hubtelClientIdMasked ? `(${platformGwStatus.billing.hubtelClientIdMasked})` : ''}
                  </label>
                  <Input
                    type="password"
                    autoComplete="new-password"
                    placeholder="Enter Hubtel Client ID"
                    value={gwForm.hubtelClientId}
                    onChange={(e) => setGwForm({ ...gwForm, hubtelClientId: e.target.value })}
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1">
                    Hubtel Client Secret {platformGwStatus?.billing.hubtelClientSecretMasked ? `(${platformGwStatus.billing.hubtelClientSecretMasked})` : ''}
                  </label>
                  <Input
                    type="password"
                    autoComplete="new-password"
                    placeholder="Enter Hubtel Client Secret"
                    value={gwForm.hubtelClientSecret}
                    onChange={(e) => setGwForm({ ...gwForm, hubtelClientSecret: e.target.value })}
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1">Hubtel Merchant POS Sales ID</label>
                  <Input
                    placeholder="e.g. 2021234"
                    value={gwForm.hubtelPosId}
                    onChange={(e) => setGwForm({ ...gwForm, hubtelPosId: e.target.value })}
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1">MTN MoMo Environment</label>
                  <Select
                    value={gwForm.mtnMomoEnvironment}
                    onChange={(e) => setGwForm({ ...gwForm, mtnMomoEnvironment: e.target.value as 'sandbox' | 'live' })}
                  >
                    <option value="sandbox">Sandbox (Free Testing)</option>
                    <option value="live">Live Production</option>
                  </Select>
                </div>
                <div>
                  <label className="block font-medium mb-1">
                    MTN MoMo Subscription Key {platformGwStatus?.billing.mtnMomoSubKeyMasked ? `(${platformGwStatus.billing.mtnMomoSubKeyMasked})` : ''}
                  </label>
                  <Input
                    type="password"
                    autoComplete="new-password"
                    placeholder="Ocp-Apim-Subscription-Key"
                    value={gwForm.mtnMomoSubKey}
                    onChange={(e) => setGwForm({ ...gwForm, mtnMomoSubKey: e.target.value })}
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1">
                    MTN MoMo API User {platformGwStatus?.billing.mtnMomoApiUserMasked ? `(${platformGwStatus.billing.mtnMomoApiUserMasked})` : ''}
                  </label>
                  <Input
                    type="password"
                    autoComplete="new-password"
                    placeholder="UUID API User"
                    value={gwForm.mtnMomoApiUser}
                    onChange={(e) => setGwForm({ ...gwForm, mtnMomoApiUser: e.target.value })}
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block font-medium mb-1">
                    MTN MoMo API Key {platformGwStatus?.billing.mtnMomoApiKeyMasked ? `(${platformGwStatus.billing.mtnMomoApiKeyMasked})` : ''}
                  </label>
                  <Input
                    type="password"
                    autoComplete="new-password"
                    placeholder="MTN MoMo API Key"
                    value={gwForm.mtnMomoApiKey}
                    onChange={(e) => setGwForm({ ...gwForm, mtnMomoApiKey: e.target.value })}
                  />
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  size="sm"
                  disabled={savingGw}
                  onClick={() => handleSavePlatformGateways()}
                >
                  {savingGw ? 'Saving...' : 'Save Platform Billing Gateways'}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={savingGw}
                  onClick={() =>
                    handleSavePlatformGateways([
                      'paystackSecretKey',
                      'hubtelClientId',
                      'hubtelClientSecret',
                      'mtnMomoSubKey',
                      'mtnMomoApiUser',
                      'mtnMomoApiKey',
                    ])
                  }
                >
                  Clear DB Billing Keys
                </Button>
              </div>
            </Card>
          </div>
        </div>
      )}

      {tab === 'senderIds' && can('manage_schools') && (
        <SenderIdRequestsPanel
          requests={senderIdRequests}
          loading={loadingSenderIds}
          onRefresh={async () => {
            await Promise.all([loadSenderIdRequests(), loadData()]);
          }}
          onNotice={(msg) => setStatusMessage(msg)}
        />
      )}

      {tab === 'recruitment' && can('manage_recruitment') && (
        <RecruitmentPanel
          actorEmail={actorEmail}
          platformRole={platformRole}
          isPlatformOwner={isPlatformOwner}
          onNotice={(msg) => setStatusMessage(msg)}
        />
      )}

      {tab === 'team' && isPlatformOwner && (
        <PlatformTeamManager ownerEmail={actorEmail} onNotice={(msg) => setStatusMessage(msg)} />
      )}

      {tab === 'migration' && isPlatformOwner && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <Card className="lg:col-span-5 p-6 space-y-4">
            <h2 className="text-base font-semibold flex items-center gap-2">
              <Shield className="h-4 w-4 text-emerald-700 dark:text-emerald-400" />
              CEO of EduGap Access &amp; Supabase Checklist
            </h2>
            <div className="space-y-2 text-xs text-slate-600 dark:text-slate-300">
              <p>
                Use this protected URL whenever you want to sign straight into the CEO of EduGap portal:
              </p>
              <div className="flex items-center gap-2">
                <Input
                  readOnly
                  className="font-mono text-[11px] h-8"
                  value={`${typeof window !== 'undefined' ? window.location.origin : ''}/owner-login`}
                />
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    navigator.clipboard?.writeText(
                      `${typeof window !== 'undefined' ? window.location.origin : ''}/owner-login`
                    )
                  }
                >
                  <Copy className="h-3.5 w-3.5" />
                </Button>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-900/60 space-y-1">
                <div className="font-semibold text-slate-900 dark:text-white">Active Owner Account</div>
                {actorEmail && <div className="font-mono text-[11px]">{actorEmail}</div>}
                <div className="flex flex-wrap items-center gap-2 pt-1 text-[11px]">
                  <span className={ownerAccessCodeActive ? 'text-emerald-700 dark:text-emerald-400 font-medium' : 'text-amber-700 dark:text-amber-300 font-medium'}>
                    <Lock className="inline h-3 w-3 mr-1" />
                    {ownerAccessCodeActive
                      ? 'Owner Access Passcode: Active'
                      : 'Optional: set OWNER_ACCESS_CODE secret for an extra passcode layer'}
                  </span>
                </div>
              </div>

              <div className="rounded-lg border border-emerald-200 bg-emerald-50/60 p-3.5 dark:border-emerald-900 dark:bg-emerald-950/30 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="font-semibold text-emerald-950 dark:text-emerald-200 flex items-center gap-1.5">
                      <Smartphone className="h-3.5 w-3.5" />
                      Two-Factor Authentication (Authenticator App)
                    </div>
                    <p className="text-[11px] text-slate-600 dark:text-slate-300 mt-0.5">
                      Require a 6-digit rotating code from Google Authenticator, Authy, or 1Password every time the Owner signs in.
                    </p>
                  </div>
                </div>

                {mfaFactors.filter((f) => f.status === 'verified').length > 0 ? (
                  <div className="space-y-2">
                    {mfaFactors
                      .filter((f) => f.status === 'verified')
                      .map((factor) => (
                        <div
                          key={factor.id}
                          className="flex items-center justify-between gap-2 rounded-md border border-emerald-300 bg-white px-2.5 py-2 dark:border-emerald-800 dark:bg-slate-900"
                        >
                          <div className="min-w-0">
                            <div className="font-semibold text-emerald-800 dark:text-emerald-300">
                              Active · {factor.friendly_name || 'Authenticator App'}
                            </div>
                          </div>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={mfaLoading}
                            onClick={() => handleRemoveMfaFactor(factor.id)}
                          >
                            Remove
                          </Button>
                        </div>
                      ))}
                  </div>
                ) : mfaEnrollData ? (
                  <form onSubmit={handleConfirmMfaEnroll} className="space-y-3">
                    <div className="flex flex-col items-center gap-2 rounded-lg border border-slate-200 bg-white p-3 dark:border-slate-700 dark:bg-white">
                      <QRCodeSVG value={mfaEnrollData.qrCodeUri} size={156} level="M" />
                    </div>
                    <div className="text-[11px] text-slate-600 dark:text-slate-300 break-all">
                      Or enter setup key manually:{' '}
                      <code className="font-mono font-semibold text-slate-900 dark:text-white">{mfaEnrollData.secret}</code>
                    </div>
                    <div className="flex items-center gap-2">
                      <Input
                        inputMode="numeric"
                        maxLength={6}
                        autoComplete="one-time-code"
                        placeholder="6-digit code"
                        className="h-8 font-mono tracking-widest text-center"
                        value={mfaVerifyCode}
                        onChange={(e) => setMfaVerifyCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                      />
                      <Button type="submit" size="sm" disabled={mfaLoading}>
                        {mfaLoading ? 'Verifying...' : 'Enable 2FA'}
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() => {
                          setMfaEnrollData(null);
                          setMfaVerifyCode('');
                        }}
                      >
                        Cancel
                      </Button>
                    </div>
                  </form>
                ) : (
                  <Button
                    type="button"
                    size="sm"
                    disabled={mfaLoading}
                    onClick={handleStartMfaEnroll}
                  >
                    <Smartphone className="h-3.5 w-3.5" />
                    {mfaLoading ? 'Preparing...' : 'Set Up Authenticator App (2FA)'}
                  </Button>
                )}

                {mfaMessage && (
                  <div
                    className={`rounded-md px-2.5 py-1.5 text-[11px] font-medium ${
                      mfaMessage.ok
                        ? 'bg-emerald-100 text-emerald-900 dark:bg-emerald-900/50 dark:text-emerald-200'
                        : 'bg-red-100 text-red-800 dark:bg-red-950/60 dark:text-red-300'
                    }`}
                  >
                    {mfaMessage.text}
                  </div>
                )}
              </div>
            </div>
          </Card>

          <Card className="lg:col-span-7 p-6 space-y-4">
            <div>
              <h2 className="text-base font-semibold flex items-center gap-2">
                <Database className="h-4 w-4 text-emerald-700 dark:text-emerald-400" />
                Conflict-Safe Snapshot Importer (Firestore → Supabase)
              </h2>
              <p className="text-xs text-slate-500">
                Upload or paste a JSON snapshot exported from legacy Firestore collections (<code className="font-mono">schools</code>,{' '}
                <code className="font-mono">users</code>, <code className="font-mono">schoolApplications</code>,{' '}
                <code className="font-mono">patronageLeads</code>, and nested school records like{' '}
                <code className="font-mono">students</code>, <code className="font-mono">invoices</code>,{' '}
                <code className="font-mono">payments</code>). Imports are idempotent and will never overwrite newer data destructively.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3 text-xs">
              <label className="inline-flex h-9 items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 cursor-pointer">
                <Upload className="h-3.5 w-3.5" />
                <span>Load Snapshot JSON File</span>
                <input
                  type="file"
                  accept="application/json,.json"
                  className="hidden"
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    const text = await file.text();
                    setMigrationJson(text);
                    e.target.value = '';
                  }}
                />
              </label>
              <Button
                size="sm"
                disabled={migrationBusy || !migrationJson.trim()}
                onClick={async () => {
                  setMigrationBusy(true);
                  setStatusMessage('');
                  setMigrationResult(null);
                  try {
                    const parsed = JSON.parse(migrationJson) as Record<string, unknown>;
                    const stats = await importMigratedSnapshot(parsed);
                    setMigrationResult(stats);
                    setStatusMessage(
                      `Imported ${stats.schoolsImported} schools, provisioned ${stats.usersProvisioned} users, and synced ${stats.tenantRecordsImported} tenant records.`
                    );
                    await loadData();
                  } catch (err) {
                    setStatusMessage(
                      err instanceof Error ? err.message : 'Invalid JSON snapshot or import failed.'
                    );
                  } finally {
                    setMigrationBusy(false);
                  }
                }}
              >
                {migrationBusy ? 'Importing Snapshot...' : 'Run Safe Idempotent Import'}
              </Button>
            </div>

            <Textarea
              className="min-h-[160px] font-mono text-[11px]"
              placeholder='Paste JSON export e.g. { "schools": [...], "users": [...], "tenantData": { "<schoolId>": { "students": [...], "guardians": [...] } } }'
              value={migrationJson}
              onChange={(e) => setMigrationJson(e.target.value)}
            />

            {migrationResult && (
              <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-950 dark:border-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-200 space-y-1">
                <div className="font-semibold">Migration Import Summary</div>
                <div>
                  Schools imported: <strong>{migrationResult.schoolsImported}</strong> · Users provisioned:{' '}
                  <strong>{migrationResult.usersProvisioned}</strong> · Tenant records imported:{' '}
                  <strong>{migrationResult.tenantRecordsImported}</strong>
                </div>
                {migrationResult.warnings.length > 0 && (
                  <ul className="list-disc pl-4 text-[11px] text-amber-800 dark:text-amber-300">
                    {migrationResult.warnings.slice(0, 8).map((w, i) => (
                      <li key={i}>{w}</li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </Card>
        </div>
      )}

      {/* Inspect & Approve / Reject School Registration Application Modal */}
      <Modal
        open={Boolean(reviewingApp)}
        onClose={() => setReviewingApp(null)}
        title={`School Application Review · ${reviewingApp?.referenceNumber || ''}`}
        subtitle={reviewingApp ? `${reviewingApp.schoolName} (${reviewingApp.schoolType})` : ''}
        maxWidth="max-w-2xl"
      >
        {reviewingApp && (
          <div className="space-y-4 text-xs">
            <div className="flex items-center gap-3 rounded-xl bg-slate-50 p-3 dark:bg-slate-800/60">
              {reviewingApp.logoUrl && (
                <img src={reviewingApp.logoUrl} alt={reviewingApp.schoolName} className="h-12 w-12 rounded-lg object-contain bg-white border border-slate-200 p-0.5" />
              )}
              <div>
                <div className="text-sm font-bold">{reviewingApp.schoolName}</div>
                <div className="text-slate-500">
                  Reg No: {reviewingApp.registrationNumber || 'N/A'} · Status: <strong>{reviewingApp.status}</strong>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-xl border border-slate-200 p-3.5 dark:border-slate-800">
              <div><strong>Location:</strong> {reviewingApp.country || 'Ghana'} · {reviewingApp.region} / {reviewingApp.district}</div>
              <div><strong>Town / Location:</strong> {reviewingApp.town}</div>
              <div className="sm:col-span-2"><strong>Physical Address:</strong> {reviewingApp.address}</div>
              <div><strong>Official Email:</strong> {reviewingApp.officialEmail}</div>
              <div><strong>School Contact:</strong> {reviewingApp.phone}</div>
              <div><strong>Headteacher / Principal:</strong> {reviewingApp.headteacherName}</div>
              <div><strong>Scale:</strong> {reviewingApp.studentCount} students · {reviewingApp.staffCount} staff</div>
              <div><strong>Proposed Admin:</strong> {reviewingApp.proposedAdminName}</div>
              <div><strong>Admin Contact:</strong> {reviewingApp.proposedAdminEmail} · {reviewingApp.proposedAdminPhone}</div>
              {reviewingApp.additionalInfo && (
                <div className="sm:col-span-2 pt-1 border-t border-slate-200 dark:border-slate-800">
                  <strong>Additional Notes:</strong> {reviewingApp.additionalInfo}
                </div>
              )}
            </div>

            <div>
              <label className="block font-medium mb-1">Review Notes / Request Additional Info / Rejection Reason</label>
              <Textarea
                placeholder="Enter note to applicant (required if rejecting or requesting clarification)..."
                value={reviewActionNote}
                onChange={(e) => setReviewActionNote(e.target.value)}
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <div className="flex flex-wrap gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  disabled={appActionBusy}
                  onClick={() => handleApplicationReviewUpdate(reviewingApp, 'Under Review')}
                >
                  Request Info / Under Review
                </Button>
                <Button
                  size="sm"
                  variant="danger"
                  disabled={appActionBusy || !reviewActionNote.trim()}
                  onClick={() => handleApplicationReviewUpdate(reviewingApp, 'Rejected')}
                >
                  <XCircle className="h-3.5 w-3.5" /> Reject
                </Button>
                {can('delete_schools') && (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={appActionBusy || deletingApp}
                    className="border-red-200 text-red-700 hover:bg-red-50 dark:border-red-900 dark:text-red-400 dark:hover:bg-red-950/40"
                    onClick={() => openDeleteAppModal(reviewingApp)}
                  >
                    <Trash2 className="h-3.5 w-3.5" /> Delete
                  </Button>
                )}
              </div>
              <div className="flex gap-2">
                <Button size="sm" variant="outline" onClick={() => setReviewingApp(null)}>
                  Close
                </Button>
                {(reviewingApp.status === 'Pending Review' || reviewingApp.status === 'Under Review') && (
                  <Button
                    size="sm"
                    disabled={appActionBusy}
                    onClick={() => handleApproveApplication(reviewingApp)}
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    {appActionBusy ? 'Provisioning...' : 'Approve & Provision School'}
                  </Button>
                )}
              </div>
            </div>
          </div>
        )}
      </Modal>

      {/* Custom School Subscription Price Override Modal */}
      <Modal
        open={Boolean(priceModalSchool)}
        onClose={() => setPriceModalSchool(null)}
        title={`Custom Subscription Price · ${priceModalSchool?.name || ''}`}
        subtitle="Set a negotiated custom price for this school or leave blank to use per-student + module calculation"
        maxWidth="max-w-md"
      >
        {priceModalSchool && (
          <form onSubmit={handleSaveSchoolOverride} className="space-y-4 text-xs">
            <div className="rounded-lg bg-slate-100 p-3 dark:bg-slate-800 space-y-1">
              <div>Students Enrolled/Est.: <strong className="tabular-nums">{priceModalSchool.estimatedStudentCount ?? 0}</strong></div>
              <div>Required Modules: <strong className="tabular-nums">{(priceModalSchool.enabledModules || []).length}</strong></div>
              <div>Billing Cycle: <strong className="capitalize">{priceModalSchool.billingCycle || 'annual'}</strong></div>
            </div>
            <div>
              <label className="block font-medium mb-1">Custom Price Override (GHS per {priceModalSchool.billingCycle || 'annual'})</label>
              <Input
                type="number"
                step="1"
                min={0}
                placeholder="Leave empty for automatic per-student + module price"
                value={overrideAmountInput}
                onChange={(e) => setOverrideAmountInput(e.target.value)}
              />
            </div>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setPriceModalSchool(null)}>
                Cancel
              </Button>
              <Button type="submit">Save School Price</Button>
            </div>
          </form>
        )}
      </Modal>

      {/* Assign School Administrator Modal */}
      <Modal
        open={Boolean(adminModalSchool)}
        onClose={() => setAdminModalSchool(null)}
        title={`Assign School Administrator · ${adminModalSchool?.name || ''}`}
        subtitle="Appoint an administrator who can configure student, parent, and staff sign-ups for this school"
        maxWidth="max-w-xl"
      >
        {adminModalSchool && (
          <div className="space-y-5 text-xs">
            <form onSubmit={handleAssignSchoolAdmin} className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium mb-1">Administrator Full Name *</label>
                  <Input
                    required
                    placeholder="e.g. Mr. Kwame Mensah"
                    value={adminInviteForm.targetName}
                    onChange={(e) => setAdminInviteForm({ ...adminInviteForm, targetName: e.target.value })}
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1">Phone Number (for SMS link &amp; temp password) *</label>
                  <Input
                    required
                    placeholder="e.g. 0244000000"
                    value={adminInviteForm.targetPhone}
                    onChange={(e) => setAdminInviteForm({ ...adminInviteForm, targetPhone: e.target.value })}
                  />
                </div>
              </div>
              <div>
                <label className="block font-medium mb-1">Admin Email (used as login ID)</label>
                <Input
                  type="email"
                  placeholder="admin@school.edu.gh"
                  value={adminInviteForm.targetEmail}
                  onChange={(e) => setAdminInviteForm({ ...adminInviteForm, targetEmail: e.target.value })}
                />
              </div>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={adminInviteForm.sendSms}
                  onChange={(e) => setAdminInviteForm({ ...adminInviteForm, sendSms: e.target.checked })}
                />
                <span>Send login link &amp; temporary password via SMS (instead of email)</span>
              </label>
              <Button type="submit" disabled={assigningAdmin}>
                <UserPlus className="h-3.5 w-3.5" />
                {assigningAdmin ? 'Creating Admin Invite...' : 'Generate School Administrator Invite'}
              </Button>
            </form>

            {adminModalError && (
              <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300 flex items-start gap-2">
                <XCircle className="h-4 w-4 shrink-0 mt-0.5 text-red-600" />
                <span>{adminModalError}</span>
              </div>
            )}

            {latestAdminSmsResult && (
              <div
                className={`rounded-lg border p-3 space-y-2 ${
                  latestAdminSmsResult.sandbox
                    ? 'border-amber-300 bg-amber-50 text-amber-950 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-100'
                    : latestAdminSmsResult.status === 'delivered'
                      ? 'border-emerald-300 bg-emerald-50 text-emerald-950 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200'
                      : 'border-red-300 bg-red-50 text-red-900 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200'
                }`}
              >
                <div className="flex items-start gap-2">
                  {latestAdminSmsResult.sandbox ? (
                    <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-amber-700 dark:text-amber-400" />
                  ) : latestAdminSmsResult.status === 'delivered' ? (
                    <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5 text-emerald-700 dark:text-emerald-400" />
                  ) : (
                    <XCircle className="h-4 w-4 shrink-0 mt-0.5 text-red-600" />
                  )}
                  <div className="space-y-1 min-w-0">
                    <div className="font-semibold">
                      {latestAdminSmsResult.sandbox
                        ? 'SMS Simulated in Sandbox Mode (Not Delivered to Phone)'
                        : latestAdminSmsResult.status === 'delivered'
                          ? 'SMS Delivered via Arkesel (Live)'
                          : `SMS Not Delivered (${latestAdminSmsResult.status})`}
                    </div>
                    <p className="text-[11px] leading-snug">
                      {latestAdminSmsResult.error || latestAdminSmsResult.detail}
                    </p>
                  </div>
                </div>
                {(latestAdminSmsResult.sandbox || latestAdminSmsResult.status === 'requires_credentials') && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setAdminModalSchool(null);
                      setTab('gateways');
                    }}
                  >
                    Open Gateways to Configure Live SMS
                  </Button>
                )}
              </div>
            )}

            {latestAdminUrl && (
              <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 dark:border-emerald-900 dark:bg-emerald-950/40 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="font-semibold text-emerald-950 dark:text-emerald-200">
                    Administrator Sign-Up Link Ready
                  </div>
                  {latestAdminInviteId && (
                    <div className="flex items-center gap-1.5">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={resendingInviteId === latestAdminInviteId}
                        onClick={() =>
                          handleResendAdminInviteSms({
                            inviteId: latestAdminInviteId,
                            phone: adminInviteForm.targetPhone || undefined,
                            regeneratePassword: false,
                          })
                        }
                      >
                        <Send className="h-3 w-3" />
                        {resendingInviteId === latestAdminInviteId ? 'Sending...' : 'Resend SMS'}
                      </Button>
                    </div>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <Input readOnly value={latestAdminUrl} className="font-mono text-[11px] h-8" />
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => navigator.clipboard?.writeText(latestAdminUrl)}
                  >
                    <Copy className="h-3.5 w-3.5" /> Copy
                  </Button>
                </div>
                {latestAdminTempPassword ? (
                  <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-emerald-200/70 dark:border-emerald-800/70">
                    <span className="font-semibold text-emerald-950 dark:text-emerald-200">Temporary Password:</span>
                    <code className="rounded bg-white dark:bg-slate-900 border border-emerald-300 dark:border-emerald-700 px-2 py-0.5 font-mono font-bold">
                      {latestAdminTempPassword}
                    </code>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => navigator.clipboard?.writeText(latestAdminTempPassword)}
                    >
                      <Copy className="h-3 w-3" /> Copy Password
                    </Button>
                  </div>
                ) : latestAdminNote ? (
                  <p className="text-[11px] text-slate-600 dark:text-slate-300">{latestAdminNote}</p>
                ) : null}
              </div>
            )}

            <div className="border-t border-slate-200 pt-3 dark:border-slate-800 space-y-2">
              <div className="font-semibold">Issued Portal Invites ({adminInvites.length})</div>
              {adminInvites.length === 0 ? (
                <p className="text-slate-500">No invites issued for this school yet.</p>
              ) : (
                <div className="divide-y divide-slate-200 dark:divide-slate-800 max-h-56 overflow-y-auto">
                  {adminInvites.map((inv) => {
                    const origin = typeof window !== 'undefined' ? window.location.origin : '';
                    const link =
                      adminModalSchool.portalSlug
                        ? inv.role === 'School Administrator' && inv.status === 'claimed'
                          ? `${origin}/school/${adminModalSchool.portalSlug}`
                          : `${origin}/school/${adminModalSchool.portalSlug}?invite=${encodeURIComponent(inv.id)}&role=${encodeURIComponent(inv.role)}`
                        : `${origin}/?invite=${inv.id}`;
                    const isBusy = resendingInviteId === inv.id;
                    const canResendSms =
                      inv.status === 'pending' || (inv.status === 'claimed' && inv.role === 'School Administrator');
                    return (
                      <div key={inv.id} className="py-2 flex flex-wrap items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-semibold truncate">
                            {inv.targetName} · {inv.role}
                          </div>
                          <div className="font-mono text-[11px] text-slate-500">
                            {inv.id} · {inv.status}
                            {inv.targetPhone ? ` · ${inv.targetPhone}` : ''}
                          </div>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                          {canResendSms && (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              disabled={isBusy}
                              title="Resend SMS to this invite phone number"
                              onClick={() =>
                                handleResendAdminInviteSms({
                                  inviteId: inv.id,
                                  phone: inv.targetPhone || adminInviteForm.targetPhone,
                                  regeneratePassword: false,
                                })
                              }
                            >
                              <Send className="h-3 w-3" /> {isBusy ? 'Sending...' : 'Resend SMS'}
                            </Button>
                          )}
                          {inv.status === 'pending' && (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              disabled={isBusy}
                              title="Generate a fresh temporary password and resend via SMS"
                              onClick={() =>
                                handleResendAdminInviteSms({
                                  inviteId: inv.id,
                                  phone: inv.targetPhone || adminInviteForm.targetPhone,
                                  regeneratePassword: true,
                                })
                              }
                            >
                              <KeyRound className="h-3 w-3" /> New PW + SMS
                            </Button>
                          )}
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => navigator.clipboard?.writeText(link)}
                          >
                            <Copy className="h-3 w-3" /> Link
                          </Button>
                          {inv.status === 'pending' && (
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              onClick={async () => {
                                await revokePortalInvite(inv.id);
                                const list = await listSchoolInvitesViaAdminApi(adminModalSchool.id);
                                setAdminInvites(list);
                              }}
                            >
                              <Trash2 className="h-3 w-3 text-red-600" />
                            </Button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}
      </Modal>
      {/* Per-School SMS Limit & Credits Quota Modal */}
      <Modal
        open={Boolean(smsQuotaModalSchool)}
        onClose={() => setSmsQuotaModalSchool(null)}
        title={`School SMS Quota & Limit · ${smsQuotaModalSchool?.name || ''}`}
        subtitle="Set the maximum SMS credit allocation before the school is prompted to purchase a top-up package"
        maxWidth="max-w-md"
      >
        {smsQuotaModalSchool && (
          <form onSubmit={handleSaveSchoolSmsQuota} className="space-y-4 text-xs">
            <div className="rounded-lg bg-slate-100 p-3 dark:bg-slate-800 space-y-1">
              <div>Current Remaining Credits: <strong className="font-mono tabular-nums">{smsQuotaModalSchool.smsCredits}</strong></div>
              <div>Current Remaining Limit: <strong className="font-mono tabular-nums">{smsQuotaModalSchool.smsLimit ?? 100}</strong></div>
              <div>Lifetime SMS Sent: <strong className="font-mono tabular-nums">{smsQuotaModalSchool.smsTotalUsed ?? 0}</strong></div>
              <div className="text-[11px] text-slate-500 pt-1">
                Setting both limit and credits to <strong>&gt; 0</strong> automatically activates the school&apos;s Arkesel link. Setting either to <strong>0</strong> deactivates it.
              </div>
            </div>
            <div>
              <label className="block font-medium mb-1">SMS Quota Limit (Max Credits)</label>
              <Input
                type="number"
                min={0}
                required
                value={smsLimitInput}
                onChange={(e) => setSmsLimitInput(e.target.value)}
              />
            </div>
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="font-medium">Available SMS Credits</label>
                <button
                  type="button"
                  className="text-[11px] text-emerald-700 dark:text-emerald-400 underline cursor-pointer"
                  onClick={() => setSmsCreditsInput(smsLimitInput)}
                >
                  Match Available to Limit
                </button>
              </div>
              <Input
                type="number"
                min={0}
                required
                value={smsCreditsInput}
                onChange={(e) => setSmsCreditsInput(e.target.value)}
              />
            </div>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setSmsQuotaModalSchool(null)}>
                Cancel
              </Button>
              <Button type="submit" disabled={savingSmsQuota}>
                {savingSmsQuota ? 'Saving...' : 'Save SMS Quota'}
              </Button>
            </div>
          </form>
        )}
      </Modal>

      {/* Permanent School Deletion Confirmation Modal (System Owner Only) */}
      <Modal
        open={Boolean(deleteModalSchool)}
        onClose={() => {
          if (deletingSchool) return;
          setDeleteModalSchool(null);
          setDeleteConfirmInput('');
          setDeleteError('');
        }}
        title={`Delete School · ${deleteModalSchool?.name || ''}`}
        subtitle="Permanent action — removes this school tenant and all of its students, staff, classes, fees, and records"
        maxWidth="max-w-md"
      >
        {deleteModalSchool && (
          <form onSubmit={handleConfirmDeleteSchool} className="space-y-4 text-xs">
            <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-red-900 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200 space-y-1">
              <div className="font-semibold">This cannot be undone.</div>
              <p className="leading-relaxed">
                Deleting <strong>{deleteModalSchool.name}</strong> (
                <code className="font-mono">{deleteModalSchool.schoolCode}</code>) permanently removes
                its tenant workspace, memberships, invites, students, staff, classes, invoices, payments, marks,
                SMS logs, linked registration requests, tracking records, and activity logs from Supabase.
                Other schools and your CEO of EduGap account are not affected.
              </p>
            </div>
            <label className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-amber-950 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200 cursor-pointer">
              <input
                type="checkbox"
                className="mt-0.5"
                checked={deleteSchoolUsers}
                onChange={(e) => setDeleteSchoolUsers(e.target.checked)}
              />
              <span>
                Also permanently delete user profiles and Supabase Auth logins that belong <strong>only</strong> to this school.
              </span>
            </label>
            <div>
              <label className="block font-medium mb-1">
                Type <strong>{deleteModalSchool.name}</strong> or{' '}
                <code className="font-mono">{deleteModalSchool.schoolCode}</code> to confirm
              </label>
              <Input
                required
                autoComplete="off"
                placeholder={deleteModalSchool.schoolCode}
                value={deleteConfirmInput}
                onChange={(e) => {
                  setDeleteConfirmInput(e.target.value);
                  if (deleteError) setDeleteError('');
                }}
              />
            </div>
            {deleteError && (
              <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">
                {deleteError}
              </div>
            )}
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                disabled={deletingSchool}
                onClick={() => {
                  setDeleteModalSchool(null);
                  setDeleteConfirmInput('');
                  setDeleteError('');
                }}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={
                  deletingSchool ||
                  (deleteConfirmInput.trim().toLowerCase() !== deleteModalSchool.name.trim().toLowerCase() &&
                    deleteConfirmInput.trim().toLowerCase() !== deleteModalSchool.schoolCode.trim().toLowerCase())
                }
                className="bg-red-600 text-white hover:bg-red-700 disabled:opacity-50"
              >
                <Trash2 className="h-3.5 w-3.5" />
                {deletingSchool ? 'Deleting...' : 'Permanently Delete School'}
              </Button>
            </div>
          </form>
        )}
      </Modal>

      {/* Permanent School Registration Request Deletion Modal (System Owner Only) */}
      <Modal
        open={Boolean(deleteModalApp)}
        onClose={() => {
          if (deletingApp) return;
          setDeleteModalApp(null);
          setDeleteAppConfirmInput('');
          setDeleteAppError('');
        }}
        title={`Delete School Request · ${deleteModalApp?.schoolName || ''}`}
        subtitle="Permanent action — removes this school registration request from the CEO of EduGap queue"
        maxWidth="max-w-md"
      >
        {deleteModalApp &&
          (() => {
            const linkedSchool = deleteModalApp.approvedSchoolId
              ? schools.find((s) => s.id === deleteModalApp.approvedSchoolId) || null
              : null;
            const trimmed = deleteAppConfirmInput.trim().toLowerCase();
            const isConfirmed =
              Boolean(trimmed) &&
              (trimmed === deleteModalApp.schoolName.trim().toLowerCase() ||
                trimmed === deleteModalApp.referenceNumber.trim().toLowerCase() ||
                (linkedSchool &&
                  (trimmed === linkedSchool.name.trim().toLowerCase() ||
                    trimmed === linkedSchool.schoolCode.trim().toLowerCase())));
            return (
              <form onSubmit={handleConfirmDeleteApp} className="space-y-4 text-xs">
                <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-red-900 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200 space-y-1">
                  <div className="font-semibold">This cannot be undone.</div>
                  <p className="leading-relaxed">
                    Deleting <strong>{deleteModalApp.schoolName}</strong> (
                    <code className="font-mono">{deleteModalApp.referenceNumber}</code>) permanently removes
                    this registration request and its public status tracking record.
                  </p>
                </div>

                {linkedSchool && (
                  <label className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-amber-950 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200 cursor-pointer">
                    <input
                      type="checkbox"
                      className="mt-0.5"
                      checked={deleteAppAlsoSchool}
                      onChange={(e) => setDeleteAppAlsoSchool(e.target.checked)}
                    />
                    <span>
                      Also permanently delete the linked school tenant{' '}
                      <strong>{linkedSchool.name}</strong> (
                      <code className="font-mono">{linkedSchool.schoolCode}</code>) and all of its
                      students, staff, classes, fees, and records.
                    </span>
                  </label>
                )}

                <div>
                  <label className="block font-medium mb-1">
                    Type <strong>{deleteModalApp.schoolName}</strong> or{' '}
                    <code className="font-mono">{deleteModalApp.referenceNumber}</code> to confirm
                  </label>
                  <Input
                    required
                    autoComplete="off"
                    placeholder={deleteModalApp.referenceNumber}
                    value={deleteAppConfirmInput}
                    onChange={(e) => {
                      setDeleteAppConfirmInput(e.target.value);
                      if (deleteAppError) setDeleteAppError('');
                    }}
                  />
                </div>

                {deleteAppError && (
                  <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">
                    {deleteAppError}
                  </div>
                )}

                <div className="flex justify-end gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    disabled={deletingApp}
                    onClick={() => {
                      setDeleteModalApp(null);
                      setDeleteAppConfirmInput('');
                      setDeleteAppError('');
                    }}
                  >
                    Cancel
                  </Button>
                  <Button
                    type="submit"
                    disabled={deletingApp || !isConfirmed}
                    className="bg-red-600 text-white hover:bg-red-700 disabled:opacity-50"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    {deletingApp
                      ? 'Deleting...'
                      : linkedSchool && deleteAppAlsoSchool
                        ? 'Delete Request & School'
                        : 'Permanently Delete Request'}
                  </Button>
                </div>
              </form>
            );
          })()}
      </Modal>

      {/* Permanent User Deletion Modal (System Owner / manage_users) */}
      <Modal
        open={Boolean(deleteModalUser)}
        onClose={() => {
          if (deletingUser) return;
          setDeleteModalUser(null);
          setDeleteUserConfirmInput('');
          setDeleteUserError('');
        }}
        title={`Permanently Delete User · ${deleteModalUser?.displayName || deleteModalUser?.email || ''}`}
        subtitle="Removes this user from the system, all related Supabase tables, and Supabase Auth"
        maxWidth="max-w-md"
      >
        {deleteModalUser && (
          <form onSubmit={handleConfirmDeleteUser} className="space-y-4 text-xs">
            <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-red-900 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200 space-y-1">
              <div className="font-semibold">This cannot be undone.</div>
              <p className="leading-relaxed">
                Deleting <strong>{deleteModalUser.displayName || deleteModalUser.email}</strong> (
                <code className="font-mono">{deleteModalUser.email}</code>) permanently removes their profile,
                school memberships, invites, staff/guardian records, support tickets, inquiries, activity logs,
                and Supabase Auth login.
              </p>
            </div>
            <div>
              <label className="block font-medium mb-1">
                Type <code className="font-mono font-bold">{deleteModalUser.email}</code> to confirm
              </label>
              <Input
                required
                autoComplete="off"
                placeholder={deleteModalUser.email}
                value={deleteUserConfirmInput}
                onChange={(e) => {
                  setDeleteUserConfirmInput(e.target.value);
                  if (deleteUserError) setDeleteUserError('');
                }}
              />
            </div>
            {deleteUserError && (
              <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">
                {deleteUserError}
              </div>
            )}
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                disabled={deletingUser}
                onClick={() => {
                  setDeleteModalUser(null);
                  setDeleteUserConfirmInput('');
                  setDeleteUserError('');
                }}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={
                  deletingUser ||
                  deleteUserConfirmInput.trim().toLowerCase() !== (deleteModalUser.email || '').trim().toLowerCase()
                }
                className="bg-red-600 text-white hover:bg-red-700 disabled:opacity-50"
              >
                <Trash2 className="h-3.5 w-3.5" />
                {deletingUser ? 'Deleting...' : 'Permanently Delete User'}
              </Button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
};
