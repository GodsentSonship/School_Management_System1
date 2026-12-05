import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const supabaseUrl = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim() || '';
const supabaseAnonKey = (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined)?.trim() || '';

export const isSupabaseConfigured = Boolean(supabaseUrl && supabaseAnonKey);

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
  const message =
    error && typeof error === 'object' && 'message' in error
      ? String((error as { message?: unknown }).message || 'Database request failed')
      : error instanceof Error
        ? error.message
        : String(error);

  const errInfo: SupabaseErrorInfo = {
    error: message,
    operationType,
    path,
  };
  console.error('Supabase Error:', JSON.stringify(errInfo));
  throw new Error(message);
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
  const token = await getSupabaseAccessToken();
  const headers = new Headers(init.headers || {});
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  if (!headers.has('Content-Type') && init.body && typeof init.body === 'string') {
    headers.set('Content-Type', 'application/json');
  }
  return fetch(input, { ...init, headers });
}

export async function testSupabaseConnection(): Promise<{
  ok: boolean;
  configured: boolean;
  message?: string;
}> {
  if (!isSupabaseConfigured) {
    return {
      ok: false,
      configured: false,
      message: 'Configure VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in environment secrets.',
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
