import type { School } from '../types/edugap';

export function parseExpiryTimestamp(raw?: string | null): number | null {
  if (!raw) return null;
  const trimmed = String(raw).trim();
  if (!trimmed) return null;
  // Date-only values (YYYY-MM-DD) remain valid through the end of that UTC day
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    const endOfDay = new Date(`${trimmed}T23:59:59.999Z`).getTime();
    return Number.isFinite(endOfDay) ? endOfDay : null;
  }
  const ts = new Date(trimmed).getTime();
  return Number.isFinite(ts) ? ts : null;
}

export function getSchoolExpiryIso(
  school?: Pick<School, 'subscriptionExpiresAt' | 'trialEndsAt'> | null
): string | undefined {
  if (!school) return undefined;
  return school.subscriptionExpiresAt || school.trialEndsAt || undefined;
}

export function isSchoolPlanExpired(
  school?: (Pick<School, 'subscriptionStatus' | 'subscriptionExpiresAt' | 'trialEndsAt'> & {
    subscriptionExpired?: boolean;
  }) | null,
  nowMs: number = Date.now()
): boolean {
  if (!school) return false;
  if (school.subscriptionExpired === true) return true;
  if (String(school.subscriptionStatus || '').toLowerCase() === 'expired') return true;
  const expiryMs = parseExpiryTimestamp(getSchoolExpiryIso(school));
  if (expiryMs === null) return false;
  return expiryMs <= nowMs;
}
