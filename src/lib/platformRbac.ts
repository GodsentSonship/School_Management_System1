import type { PlatformPermissionKey, PlatformStaffRole } from '../types/edugap';

export interface PlatformPermissionDef {
  key: PlatformPermissionKey;
  label: string;
  description: string;
  category: 'Operations' | 'Growth & Sales' | 'Support' | 'Security & System';
  ownerOnly?: boolean;
}

export const PLATFORM_PERMISSION_DEFS: PlatformPermissionDef[] = [
  {
    key: 'view_overview',
    label: 'View Dashboard Overview',
    description: 'See summary metrics across schools, requests, and users.',
    category: 'Operations',
  },
  {
    key: 'manage_applications',
    label: 'School Registration Requests',
    description: 'Review incoming applications, request clarification, and approve schools.',
    category: 'Operations',
  },
  {
    key: 'view_schools',
    label: 'View School Tenants',
    description: 'Browse all registered schools, plans, and subscription statuses.',
    category: 'Operations',
  },
  {
    key: 'manage_schools',
    label: 'Manage Schools & Invites',
    description: 'Suspend/reactivate schools, adjust SMS quotas, and resend admin SMS invites.',
    category: 'Operations',
  },
  {
    key: 'delete_schools',
    label: 'Delete Schools & Requests',
    description: 'Permanently delete school tenants or registration applications.',
    category: 'Security & System',
  },
  {
    key: 'manage_users',
    label: 'Manage Platform Users',
    description: 'View user accounts and suspend or reactivate non-owner accounts.',
    category: 'Support',
  },
  {
    key: 'manage_leads',
    label: 'Patronage & Sales Leads',
    description: 'Follow up on prospective school leads and update lead statuses.',
    category: 'Growth & Sales',
  },
  {
    key: 'manage_packages',
    label: 'Pricing & Packages',
    description: 'Edit subscription plans, per-student pricing, and custom school quotes.',
    category: 'Growth & Sales',
  },
  {
    key: 'manage_tickets',
    label: 'Support Tickets',
    description: 'View, respond to, and resolve incoming school support tickets.',
    category: 'Support',
  },
  {
    key: 'manage_announcements',
    label: 'Platform Announcements',
    description: 'Publish announcements visible to school administrators.',
    category: 'Growth & Sales',
  },
  {
    key: 'manage_privacy',
    label: 'Privacy Policy & Agreements',
    description: 'Edit platform privacy policy and security agreement notices.',
    category: 'Operations',
  },
  {
    key: 'manage_recruitment',
    label: 'Recruitment & Interviews',
    description: 'Manage listed job applicants, schedule mandatory interview date/time/venue, and send interview SMS alerts.',
    category: 'Operations',
  },
  {
    key: 'view_activities',
    label: 'Audit & Activity Logs',
    description: 'Inspect platform activity history and security events.',
    category: 'Support',
  },
  {
    key: 'manage_gateways',
    label: 'Payment & SMS Gateways',
    description: 'Manage Arkesel, Paystack, Hubtel, and MTN MoMo API credentials.',
    category: 'Security & System',
    ownerOnly: true,
  },
  {
    key: 'manage_migration',
    label: 'Data Migration',
    description: 'Import database snapshots and run platform-wide data tools.',
    category: 'Security & System',
    ownerOnly: true,
  },
  {
    key: 'manage_team',
    label: 'Team & Access Control',
    description: 'Hire, suspend, remove staff and assign platform permissions.',
    category: 'Security & System',
    ownerOnly: true,
  },
];

export const ASSIGNABLE_PLATFORM_PERMISSIONS: PlatformPermissionKey[] = PLATFORM_PERMISSION_DEFS
  .filter((p) => !p.ownerOnly)
  .map((p) => p.key);

export const PLATFORM_STAFF_ROLES: {
  role: PlatformStaffRole;
  tagline: string;
  description: string;
  defaultPermissions: PlatformPermissionKey[];
}[] = [
  {
    role: 'System Administrator',
    tagline: 'Day-to-day Operations',
    description: 'Approves school registrations, manages tenants, users, announcements, policies, and audit logs. Cannot alter gateway API keys, run data migrations, or manage the owner team.',
    defaultPermissions: [
      'view_overview',
      'manage_applications',
      'view_schools',
      'manage_schools',
      'manage_users',
      'manage_leads',
      'manage_packages',
      'manage_tickets',
      'manage_announcements',
      'manage_privacy',
      'manage_recruitment',
      'view_activities',
    ],
  },
  {
    role: 'Hiring Officer',
    tagline: 'Recruitment & Interviews',
    description: 'Reviews listed applicants, schedules mandatory interview date, time, and venue with automatic SMS notifications, and updates hiring stages.',
    defaultPermissions: [
      'view_overview',
      'manage_recruitment',
      'view_activities',
    ],
  },
  {
    role: 'Sales Manager',
    tagline: 'Acquisition & Pricing',
    description: 'Handles incoming school registration requests, sales leads, pricing packages, custom quotes, and platform announcements.',
    defaultPermissions: [
      'view_overview',
      'manage_applications',
      'view_schools',
      'manage_leads',
      'manage_packages',
      'manage_announcements',
    ],
  },
  {
    role: 'Technical Support',
    tagline: 'School Helpdesk & Setup',
    description: 'Resolves support tickets, manages SMS quotas and invite resends, assists with user account statuses, and inspects activity logs.',
    defaultPermissions: [
      'view_overview',
      'view_schools',
      'manage_schools',
      'manage_users',
      'manage_tickets',
      'view_activities',
    ],
  },
];

export function getDefaultPermissionsForPlatformRole(role: PlatformStaffRole): PlatformPermissionKey[] {
  const found = PLATFORM_STAFF_ROLES.find((r) => r.role === role);
  return found ? [...found.defaultPermissions] : ['view_overview'];
}

export function sanitizeAssignablePermissions(perms: string[]): PlatformPermissionKey[] {
  const allowed = new Set<string>(ASSIGNABLE_PLATFORM_PERMISSIONS);
  return Array.from(new Set(perms.filter((p) => allowed.has(p)))) as PlatformPermissionKey[];
}

export function hasClientPlatformPerm(
  isPlatformOwner: boolean,
  permissions: string[],
  required: PlatformPermissionKey
): boolean {
  if (isPlatformOwner) return true;
  if (required === 'manage_team' || required === 'manage_gateways' || required === 'manage_migration') {
    return false;
  }
  return permissions.includes(required);
}
