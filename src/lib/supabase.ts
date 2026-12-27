import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const supabaseUrl = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim() || '';
const supabaseAnonKey = (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined)?.trim() || '';
const rawApiBaseUrl = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.trim() || '';

export const apiBaseUrl = rawApiBaseUrl.replace(/\/+$/, '');

export function buildApiUrl(path: string): string {
  if (!path) return path;
  if (/^https?:\/\//i.test(path)) return path;
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  return apiBaseUrl ? `${apiBaseUrl}${normalizedPath}` : normalizedPath;
}

export interface SupabaseConfigDiagnostics {
  configured: boolean;
  missingVars: string[];
  invalidUrl: boolean;
  urlPresent: boolean;
  anonKeyPresent: boolean;
  message?: string;
}

export function getSupabaseConfigDiagnostics(): SupabaseConfigDiagnostics {
  const missingVars: string[] = [];
  if (!supabaseUrl) missingVars.push('VITE_SUPABASE_URL');
  if (!supabaseAnonKey) missingVars.push('VITE_SUPABASE_ANON_KEY');

  let invalidUrl = false;
  if (supabaseUrl) {
    try {
      const parsed = new URL(supabaseUrl);
      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
        invalidUrl = true;
      }
      if (parsed.hostname.includes('placeholder.supabase.co')) {
        invalidUrl = true;
      }
    } catch {
      invalidUrl = true;
    }
  }

  const configured = missingVars.length === 0 && !invalidUrl;
  let message: string | undefined;
  if (missingVars.length > 0) {
    message =
      `Missing required frontend environment variable${missingVars.length > 1 ? 's' : ''}: ${missingVars.join(', ')}. ` +
      'Configure them in your deployment build environment and redeploy (Vite embeds VITE_* variables at build time).';
  } else if (invalidUrl) {
    message =
      'VITE_SUPABASE_URL is invalid or set to a placeholder URL. Set it to your full Supabase Project URL (e.g. https://<project-ref>.supabase.co) and rebuild.';
  }

  return {
    configured,
    missingVars,
    invalidUrl,
    urlPresent: Boolean(supabaseUrl),
    anonKeyPresent: Boolean(supabaseAnonKey),
    message,
  };
}

export const supabaseConfigDiagnostics = getSupabaseConfigDiagnostics();
export const isSupabaseConfigured = supabaseConfigDiagnostics.configured;

const FALLBACK_URL = 'https://placeholder.supabase.co';
const FALLBACK_KEY = 'placeholder-anon-key-configure-vite-supabase-env-vars';

export const supabase: SupabaseClient = createClient(
  supabaseUrl || FALLBACK_URL,
  supabaseAnonKey || FALLBACK_KEY,
  {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
    },
  }
);

function buildNonJsonApiError(res: Response, endpoint: string, bodyText: string): Error & {
  status?: number;
  code?: string;
} {
  const statusLabel = `HTTP ${res.status}${res.statusText ? ` ${res.statusText}` : ''}`;
  const trimmed = bodyText.trim();
  const isHtml =
    /^\s*(?:<!doctype\s+html|<html\b)/i.test(trimmed) ||
    (res.headers.get('content-type') || '').toLowerCase().includes('text/html');

  let message: string;
  if (!trimmed) {
    message =
      `API endpoint ${endpoint} returned an empty response (${statusLabel}). ` +
      'This usually means the live Cloudflare deployment is still serving static assets only (the backend Worker in worker/index.ts + wrangler.jsonc has not been pushed and redeployed yet). ' +
      'Push the latest code to GitHub and redeploy with "npm run build" and "npx wrangler deploy", or set VITE_API_BASE_URL if hosting the backend separately.';
  } else if (isHtml) {
    message =
      `API endpoint ${endpoint} returned an HTML page instead of JSON (${statusLabel}). ` +
      'The /api/* route is being intercepted by the SPA fallback because worker/index.ts is not handling /api/* on this live deployment yet. ' +
      'Push the latest wrangler.jsonc and worker/index.ts to GitHub and redeploy, or set VITE_API_BASE_URL.';
  } else {
    message = `API endpoint ${endpoint} returned invalid JSON (${statusLabel}): ${trimmed.slice(0, 180)}`;
  }

  const err = new Error(message) as Error & { status?: number; code?: string };
  err.status = res.status;
  err.code = isHtml ? 'API_RETURNED_HTML' : !trimmed ? 'API_EMPTY_RESPONSE' : 'API_INVALID_JSON';
  return err;
}

export async function parseJsonResponse<T>(res: Response, endpointLabel?: string): Promise<T> {
  const endpoint = endpointLabel || res.url || 'API endpoint';
  const rawText = await res.text();
  if (!rawText.trim()) {
    throw buildNonJsonApiError(res, endpoint, rawText);
  }
  try {
    return JSON.parse(rawText) as T;
  } catch {
    throw buildNonJsonApiError(res, endpoint, rawText);
  }
}

export async function safeReadJsonOrNull<T>(res: Response): Promise<T | null> {
  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  if (contentType.includes('text/html')) return null;
  const rawText = await res.text().catch(() => '');
  const trimmed = rawText.trim();
  if (!trimmed || /^\s*(?:<!doctype\s+html|<html\b)/i.test(trimmed)) return null;
  try {
    return JSON.parse(trimmed) as T;
  } catch {
    return null;
  }
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface SupabaseErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
}

export function handleSupabaseError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const rawMessage =
    error && typeof error === 'object' && 'message' in error
      ? String((error as { message?: unknown }).message || 'Database request failed')
      : error instanceof Error
        ? error.message
        : String(error);

  const isNetworkFailure =
    rawMessage.toLowerCase().includes('failed to fetch') ||
    rawMessage.toLowerCase().includes('networkerror') ||
    rawMessage.toLowerCase().includes('load failed');

  const message = isNetworkFailure
    ? `Unable to reach Supabase (${path || operationType}): ${rawMessage}. Check your internet connection, VPN/ad-blocker, or confirm your Supabase project URL (${supabaseUrl || 'not set'}) is active.`
    : rawMessage;

  const errInfo: SupabaseErrorInfo = {
    error: message,
    operationType,
    path,
  };
  console.error('Supabase Error:', JSON.stringify(errInfo));
  throw new Error(message);
}

let inflightRefreshPromise: Promise<string> | null = null;

async function refreshAccessTokenOnce(): Promise<string> {
  if (!isSupabaseConfigured) return '';
  if (!inflightRefreshPromise) {
    inflightRefreshPromise = supabase.auth
      .refreshSession()
      .then(({ data }) => data.session?.access_token || '')
      .catch(() => '')
      .finally(() => {
        inflightRefreshPromise = null;
      });
  }
  return inflightRefreshPromise;
}

export async function getSupabaseAccessToken(): Promise<string> {
  if (!isSupabaseConfigured) return '';
  const { data } = await supabase.auth.getSession();
  return data.session?.access_token || '';
}

export async function authenticatedFetch(
  input: RequestInfo | URL,
  init: RequestInit = {}
): Promise<Response> {
  const target = typeof input === 'string' ? buildApiUrl(input) : input;
  const targetLabel = typeof target === 'string' ? target : target instanceof URL ? target.toString() : target.url;
  const token = await getSupabaseAccessToken();
  const buildHeaders = (bearer: string) => {
    const h = new Headers(init.headers || {});
    if (bearer) {
      h.set('Authorization', `Bearer ${bearer}`);
    }
    if (!h.has('Content-Type') && init.body && typeof init.body === 'string') {
      h.set('Content-Type', 'application/json');
    }
    return h;
  };
  try {
    const res = await fetch(target, { ...init, headers: buildHeaders(token) });
    if (res.status === 401 && token && isSupabaseConfigured) {
      const refreshedToken = await refreshAccessTokenOnce();
      if (refreshedToken && refreshedToken !== token) {
        return await fetch(target, { ...init, headers: buildHeaders(refreshedToken) });
      }
    }
    return res;
  } catch (err) {
    const rawMsg = err instanceof Error ? err.message : String(err);
    const wrapped = new Error(
      `Network error calling ${targetLabel} (${rawMsg}). Check your connection, browser blocker/VPN, or deployed Worker status.`
    ) as Error & { code?: string };
    wrapped.code = 'API_NETWORK_ERROR';
    throw wrapped;
  }
}

export async function testSupabaseConnection(): Promise<{
  ok: boolean;
  configured: boolean;
  message?: string;
  missingVars?: string[];
}> {
  const diag = getSupabaseConfigDiagnostics();
  if (!diag.configured) {
    return {
      ok: false,
      configured: false,
      missingVars: diag.missingVars,
      message: diag.message,
    };
  }
  try {
    const { error } = await supabase.from('platform_config').select('id').limit(1);
    if (error) {
      return { ok: false, configured: true, message: error.message };
    }
    return { ok: true, configured: true };
  } catch (err) {
    return {
      ok: false,
      configured: true,
      message: err instanceof Error ? err.message : 'Unable to reach Supabase.',
    };
  }
}
