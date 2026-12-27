import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  KeyRound,
  Lock,
  PauseCircle,
  Pencil,
  PlayCircle,
  Plus,
  RefreshCw,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  UserPlus,
  Users,
} from 'lucide-react';
import type {
  PlatformPermissionKey,
  PlatformStaffRole,
  PlatformTeamMember,
} from '../../types/edugap';
import {
  PLATFORM_PERMISSION_DEFS,
  PLATFORM_STAFF_ROLES,
  getDefaultPermissionsForPlatformRole,
} from '../../lib/platformRbac';
import {
  createPlatformTeamMember,
  listPlatformTeamMembers,
  removePlatformTeamMember,
  updatePlatformTeamMember,
} from '../../services/edugapService';
import { Button, Card, Input, Modal, Select, Textarea } from '../ui/Primitives';

interface PlatformTeamManagerProps {
  ownerEmail: string;
  onNotice?: (msg: string) => void;
}

const ROLE_BADGE_CLASSES: Record<PlatformStaffRole, string> = {
  'System Administrator':
    'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800',
  'Sales Manager':
    'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 border-amber-200 dark:border-amber-800',
  'Technical Support':
    'bg-sky-100 text-sky-800 dark:bg-sky-950/60 dark:text-sky-300 border-sky-200 dark:border-sky-800',
  'Hiring Officer':
    'bg-indigo-100 text-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300 border-indigo-200 dark:border-indigo-800',
};

const CATEGORIES: Array<'Operations' | 'Growth & Sales' | 'Support' | 'Security & System'> = [
  'Operations',
  'Growth & Sales',
  'Support',
  'Security & System',
];

function generateStrongTempPassword(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$';
  const arr = new Uint32Array(12);
  crypto.getRandomValues(arr);
  return Array.from(arr, (n) => chars[n % chars.length]).join('');
}

export const PlatformTeamManager: React.FC<PlatformTeamManagerProps> = ({
  ownerEmail,
  onNotice,
}) => {
  const [members, setMembers] = useState<PlatformTeamMember[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // Add / Edit modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editingMember, setEditingMember] = useState<PlatformTeamMember | null>(null);
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<PlatformStaffRole>('Technical Support');
  const [permissions, setPermissions] = useState<Set<PlatformPermissionKey>>(
    new Set(getDefaultPermissionsForPlatformRole('Technical Support'))
  );
  const [notes, setNotes] = useState('');
  const [sendSms, setSendSms] = useState(true);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');

  // Delete confirmation modal
  const [deleteTarget, setDeleteTarget] = useState<PlatformTeamMember | null>(null);
  const [deleteAccountAlso, setDeleteAccountAlso] = useState(true);
  const [deleting, setDeleting] = useState(false);
  const [togglingId, setTogglingId] = useState<string | null>(null);

  const loadMembers = async () => {
    setLoading(true);
    setError('');
    try {
      const list = await listPlatformTeamMembers();
      setMembers(list);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load team members.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadMembers();
  }, []);

  const openAddModal = (presetRole: PlatformStaffRole = 'Technical Support') => {
    setEditingMember(null);
    setFullName('');
    setEmail('');
    setPhone('');
    setPassword(generateStrongTempPassword());
    setRole(presetRole);
    setPermissions(new Set(getDefaultPermissionsForPlatformRole(presetRole)));
    setNotes('');
    setSendSms(true);
    setFormError('');
    setModalOpen(true);
  };

  const openEditModal = (member: PlatformTeamMember) => {
    setEditingMember(member);
    setFullName(member.fullName);
    setEmail(member.email);
    setPhone(member.phone || '');
    setPassword('');
    setRole(member.role);
    setPermissions(new Set(member.permissions));
    setNotes(member.notes || '');
    setSendSms(false);
    setFormError('');
    setModalOpen(true);
  };

  const handleRolePresetChange = (nextRole: PlatformStaffRole) => {
    setRole(nextRole);
    setPermissions(new Set(getDefaultPermissionsForPlatformRole(nextRole)));
  };

  const togglePermission = (key: PlatformPermissionKey) => {
    setPermissions((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    if (fullName.trim().length < 2) {
      setFormError('Please enter the team member’s full name.');
      return;
    }
    if (!editingMember && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setFormError('Please enter a valid email address.');
      return;
    }
    if (!editingMember && password.trim().length < 8) {
      setFormError('Initial password must be at least 8 characters.');
      return;
    }
    if (editingMember && password.trim() && password.trim().length < 8) {
      setFormError('New password must be at least 8 characters.');
      return;
    }
    const permList = Array.from(permissions);
    if (permList.length === 0) {
      setFormError('Select at least one permission for this staff member.');
      return;
    }

    setSaving(true);
    try {
      if (editingMember) {
        await updatePlatformTeamMember(editingMember.userId, {
          fullName: fullName.trim(),
          phone: phone.trim(),
          role,
          permissions: permList,
          notes: notes.trim(),
          ...(password.trim() ? { newPassword: password.trim() } : {}),
        });
        const msg = `Updated ${fullName.trim()} (${role}) with ${permList.length} permission(s).`;
        setNotice(msg);
        onNotice?.(msg);
      } else {
        const res = await createPlatformTeamMember({
          fullName: fullName.trim(),
          email: email.trim().toLowerCase(),
          phone: phone.trim() || undefined,
          password: password.trim(),
          role,
          permissions: permList,
          notes: notes.trim() || undefined,
          sendSms: sendSms && Boolean(phone.trim()),
        });
        const smsNote =
          res.smsStatus === 'sent'
            ? ' Login SMS sent.'
            : res.smsStatus === 'failed'
              ? ` Account created, but SMS failed: ${res.smsDetail || 'Check Arkesel settings.'}`
              : '';
        const msg = `Added ${res.member.fullName} as ${res.member.role}.${smsNote}`;
        setNotice(msg);
        onNotice?.(msg);
      }
      setModalOpen(false);
      await loadMembers();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to save team member.');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleStatus = async (member: PlatformTeamMember) => {
    const nextStatus = member.status === 'active' ? 'suspended' : 'active';
    setTogglingId(member.userId);
    setError('');
    try {
      await updatePlatformTeamMember(member.userId, { status: nextStatus });
      const msg =
        nextStatus === 'suspended'
          ? `Suspended ${member.fullName}. Their platform console access is blocked immediately.`
          : `Reactivated ${member.fullName}.`;
      setNotice(msg);
      onNotice?.(msg);
      await loadMembers();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update status.');
    } finally {
      setTogglingId(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    setError('');
    try {
      await removePlatformTeamMember(deleteTarget.userId, deleteAccountAlso);
      const msg = deleteAccountAlso
        ? `Permanently deleted ${deleteTarget.fullName} from the platform team and Supabase database.`
        : `Removed ${deleteTarget.fullName} from your platform team.`;
      setNotice(msg);
      onNotice?.(msg);
      setDeleteTarget(null);
      setDeleteAccountAlso(true);
      await loadMembers();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to remove team member.');
    } finally {
      setDeleting(false);
    }
  };

  const activeCount = members.filter((m) => m.status === 'active').length;

  return (
    <div className="space-y-6">
      {/* Header & Summary */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="font-display text-lg font-bold flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-emerald-700 dark:text-emerald-400" />
            Platform Team &amp; Access Control
          </h2>
          <p className="text-xs text-slate-500 mt-0.5 max-w-2xl">
            Employ System Administrators, Sales Managers, and Technical Support staff with granular, server-enforced permissions. Team members sign in via <strong>/owner-login</strong> and only see the tabs and actions you grant.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={loadMembers} disabled={loading}>
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
          </Button>
          <Button size="sm" onClick={() => openAddModal('System Administrator')}>
            <UserPlus className="h-3.5 w-3.5" /> Add Team Member
          </Button>
        </div>
      </div>

      {notice && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-medium text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {error && (
        <div className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs font-medium text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">
          <ShieldAlert className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Role Preset Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {PLATFORM_STAFF_ROLES.map((preset) => {
          const count = members.filter((m) => m.role === preset.role && m.status === 'active').length;
          return (
            <Card key={preset.role} className="p-5 flex flex-col justify-between gap-4">
              <div className="space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <span
                    className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-bold ${ROLE_BADGE_CLASSES[preset.role]}`}
                  >
                    {preset.role}
                  </span>
                  <span className="text-xs font-semibold text-slate-500 tabular-nums">
                    {count} active
                  </span>
                </div>
                <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                  {preset.tagline}
                </p>
                <p className="text-xs text-slate-500 leading-relaxed">{preset.description}</p>
              </div>
              <div className="flex items-center justify-between border-t border-slate-200 pt-3 dark:border-slate-800">
                <span className="text-[11px] text-slate-500">
                  {preset.defaultPermissions.length} default permissions
                </span>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => openAddModal(preset.role)}
                >
                  <Plus className="h-3.5 w-3.5" /> Hire
                </Button>
              </div>
            </Card>
          );
        })}
      </div>

      {/* System Owner Safeguard Card + Active Staff Table */}
      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-6 py-4 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <Users className="h-4 w-4 text-emerald-700 dark:text-emerald-400" />
            <div>
              <h3 className="text-sm font-bold">
                Authorized Platform Team ({activeCount} Active · {members.length} Total)
              </h3>
              <p className="text-[11px] text-slate-500">
                Gateway API keys, Data Migration, and Team Management stay strictly reserved for the CEO of EduGap.
              </p>
            </div>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300">
            <Lock className="h-3 w-3" /> Owner Protected: {ownerEmail}
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-[11px] uppercase tracking-wide text-slate-500 dark:border-slate-800 dark:bg-slate-950/60">
              <tr>
                <th className="px-5 py-3 font-semibold">Team Member</th>
                <th className="px-4 py-3 font-semibold">Role</th>
                <th className="px-4 py-3 font-semibold">Access Scope</th>
                <th className="px-4 py-3 font-semibold">Status</th>
                <th className="px-4 py-3 font-semibold">Last Sign-In</th>
                <th className="px-5 py-3 font-semibold text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {loading ? (
                <tr>
                  <td colSpan={6} className="px-5 py-8 text-center text-slate-500">
                    Loading platform team...
                  </td>
                </tr>
              ) : members.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-5 py-10 text-center text-slate-500">
                    <div className="max-w-md mx-auto space-y-2">
                      <Shield className="h-7 w-7 mx-auto text-slate-400" />
                      <div className="font-semibold text-slate-700 dark:text-slate-200">
                        No platform team members added yet
                      </div>
                      <p className="text-xs">
                        Add a System Administrator, Sales Manager, or Technical Support person to help manage schools safely without sharing your owner account.
                      </p>
                    </div>
                  </td>
                </tr>
              ) : (
                members.map((m) => (
                  <tr key={m.userId} className="hover:bg-slate-50/70 dark:hover:bg-slate-900/40">
                    <td className="px-5 py-3.5">
                      <div className="font-semibold text-slate-900 dark:text-white">{m.fullName}</div>
                      <div className="text-[11px] text-slate-500">{m.email}</div>
                      {m.phone && <div className="text-[11px] font-mono text-slate-400">{m.phone}</div>}
                    </td>
                    <td className="px-4 py-3.5">
                      <span
                        className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-bold whitespace-nowrap ${ROLE_BADGE_CLASSES[m.role]}`}
                      >
                        {m.role}
                      </span>
                    </td>
                    <td className="px-4 py-3.5">
                      <div className="font-semibold text-slate-800 dark:text-slate-200">
                        {m.permissions.length} permission{m.permissions.length === 1 ? '' : 's'}
                      </div>
                      <div className="text-[11px] text-slate-500 max-w-xs truncate">
                        {m.permissions
                          .map((k) => PLATFORM_PERMISSION_DEFS.find((d) => d.key === k)?.label || k)
                          .join(', ')}
                      </div>
                    </td>
                    <td className="px-4 py-3.5">
                      <span
                        className={`inline-flex items-center rounded-md px-2 py-0.5 text-[11px] font-semibold ${
                          m.status === 'active'
                            ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                            : 'bg-red-100 text-red-800 dark:bg-red-950/60 dark:text-red-300'
                        }`}
                      >
                        {m.status === 'active' ? 'Active' : 'Suspended'}
                      </span>
                    </td>
                    <td className="px-4 py-3.5 text-[11px] text-slate-500 tabular-nums">
                      {m.lastLoginAt ? new Date(m.lastLoginAt).toLocaleString() : 'Never'}
                    </td>
                    <td className="px-5 py-3.5">
                      <div className="flex items-center justify-end gap-1.5">
                        <Button size="sm" variant="outline" onClick={() => openEditModal(m)}>
                          <Pencil className="h-3.5 w-3.5" /> Edit
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={togglingId === m.userId}
                          onClick={() => handleToggleStatus(m)}
                        >
                          {m.status === 'active' ? (
                            <>
                              <PauseCircle className="h-3.5 w-3.5" /> Suspend
                            </>
                          ) : (
                            <>
                              <PlayCircle className="h-3.5 w-3.5" /> Activate
                            </>
                          )}
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          className="text-red-600 hover:bg-red-50 hover:text-red-700 dark:text-red-400"
                          onClick={() => setDeleteTarget(m)}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Card>

      {/* Add / Edit Modal */}
      <Modal
        open={modalOpen}
        onClose={() => {
          if (!saving) setModalOpen(false);
        }}
        title={editingMember ? `Edit Team Member — ${editingMember.fullName}` : 'Add Platform Team Member'}
        subtitle="Assign a role preset and customize exact permissions. Changes apply immediately on the server."
        maxWidth="max-w-3xl"
      >
        <form onSubmit={handleSave} className="space-y-5">
          {formError && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">
              {formError}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1">
              <label className="text-xs font-semibold">Full Name *</label>
              <Input
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="e.g. Kwame Mensah"
                required
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs font-semibold">Role *</label>
              <Select
                value={role}
                onChange={(e) => handleRolePresetChange(e.target.value as PlatformStaffRole)}
              >
                {PLATFORM_STAFF_ROLES.map((r) => (
                  <option key={r.role} value={r.role}>
                    {r.role} — {r.tagline}
                  </option>
                ))}
              </Select>
            </div>

            <div className="space-y-1">
              <label className="text-xs font-semibold">Email Address *</label>
              <Input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="staff@edugap.uk"
                disabled={Boolean(editingMember)}
                required
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs font-semibold">Phone Number (for SMS Login Details)</label>
              <Input
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="e.g. 0556804408"
              />
            </div>

            <div className="space-y-1 sm:col-span-2">
              <div className="flex items-center justify-between gap-2">
                <label className="text-xs font-semibold flex items-center gap-1.5">
                  <KeyRound className="h-3.5 w-3.5" />
                  {editingMember ? 'Reset Password (optional — leave blank to keep current)' : 'Initial Password * (min 8 chars)'}
                </label>
                <button
                  type="button"
                  onClick={() => setPassword(generateStrongTempPassword())}
                  className="text-[11px] font-semibold text-emerald-700 hover:underline dark:text-emerald-400 cursor-pointer"
                >
                  Generate Strong Password
                </button>
              </div>
              <Input
                type="text"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={editingMember ? 'Leave blank to keep existing password' : 'Minimum 8 characters'}
                required={!editingMember}
              />
            </div>
          </div>

          {/* Granular Access Control Matrix */}
          <div className="space-y-3 border-t border-slate-200 pt-4 dark:border-slate-800">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h4 className="text-xs font-bold uppercase tracking-wide text-slate-700 dark:text-slate-200">
                  Access Permissions ({permissions.size} selected)
                </h4>
                <p className="text-[11px] text-slate-500">
                  Role presets select recommended permissions automatically. Fine-tune below if needed.
                </p>
              </div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setPermissions(new Set(getDefaultPermissionsForPlatformRole(role)))}
              >
                Reset to {role} Defaults
              </Button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 max-h-[300px] overflow-y-auto pr-1">
              {CATEGORIES.map((cat) => {
                const defs = PLATFORM_PERMISSION_DEFS.filter((d) => d.category === cat);
                return (
                  <div
                    key={cat}
                    className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 space-y-2 dark:border-slate-800 dark:bg-slate-950/40"
                  >
                    <div className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
                      {cat}
                    </div>
                    <div className="space-y-1.5">
                      {defs.map((def) => {
                        const checked = def.ownerOnly ? false : permissions.has(def.key);
                        return (
                          <label
                            key={def.key}
                            className={`flex items-start gap-2 rounded-lg p-1.5 text-xs ${
                              def.ownerOnly
                                ? 'opacity-60 cursor-not-allowed'
                                : 'hover:bg-white dark:hover:bg-slate-900 cursor-pointer'
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              disabled={Boolean(def.ownerOnly)}
                              onChange={() => {
                                if (!def.ownerOnly) togglePermission(def.key);
                              }}
                              className="mt-0.5 rounded border-slate-300 text-emerald-800"
                            />
                            <div className="min-w-0">
                              <div className="font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                                <span>{def.label}</span>
                                {def.ownerOnly && (
                                  <span className="inline-flex items-center gap-0.5 rounded bg-slate-200 px-1.5 py-0.5 text-[9px] font-bold text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                                    <Lock className="h-2.5 w-2.5" /> Owner Only
                                  </span>
                                )}
                              </div>
                              <div className="text-[11px] text-slate-500 leading-snug">
                                {def.description}
                              </div>
                            </div>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="space-y-1">
            <label className="text-xs font-semibold">Internal Note (optional)</label>
            <Textarea
              className="min-h-[60px] text-xs"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="e.g. Handles Ashanti & Western Region school onboarding..."
            />
          </div>

          {!editingMember && (
            <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={sendSms}
                onChange={(e) => setSendSms(e.target.checked)}
                disabled={!phone.trim()}
                className="rounded border-slate-300 text-emerald-800"
              />
              <span>
                Send login URL and password via SMS to this team member (requires phone number)
              </span>
            </label>
          )}

          <div className="flex items-center justify-end gap-2 border-t border-slate-200 pt-4 dark:border-slate-800">
            <Button
              type="button"
              variant="outline"
              disabled={saving}
              onClick={() => setModalOpen(false)}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={saving}>
              {saving
                ? 'Saving...'
                : editingMember
                  ? 'Save Changes & Permissions'
                  : 'Create Team Member'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Delete Confirmation Modal */}
      <Modal
        open={Boolean(deleteTarget)}
        onClose={() => {
          if (!deleting) setDeleteTarget(null);
        }}
        title="Remove Platform Team Member"
        subtitle="Their access to the platform console will be revoked immediately."
        maxWidth="max-w-md"
        compact
      >
        {deleteTarget && (
          <div className="space-y-4">
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              Remove <strong>{deleteTarget.fullName}</strong> ({deleteTarget.email}) from the <strong>{deleteTarget.role}</strong> role? They will no longer be able to sign in to the platform console.
            </p>
            <label className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50/80 p-3 text-xs text-red-900 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-200 cursor-pointer">
              <input
                type="checkbox"
                className="mt-0.5"
                checked={deleteAccountAlso}
                onChange={(e) => setDeleteAccountAlso(e.target.checked)}
              />
              <span>
                Also permanently delete their user profile, memberships, activity entries, and Supabase Auth login.
              </span>
            </label>
            <div className="flex items-center justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={deleting}
                onClick={() => {
                  setDeleteTarget(null);
                  setDeleteAccountAlso(true);
                }}
              >
                Cancel
              </Button>
              <Button
                type="button"
                variant="danger"
                size="sm"
                disabled={deleting}
                onClick={handleConfirmDelete}
              >
                {deleting ? 'Deleting...' : deleteAccountAlso ? 'Permanently Delete' : 'Remove Access'}
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};
