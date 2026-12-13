import crypto from 'crypto';
import type { SupabaseClient } from '@supabase/supabase-js';

export type StoredPaymentCredentials = {
  paystackPublicKey?: string;
  paystackSecretKey?: string;
  hubtelClientId?: string;
  hubtelClientSecret?: string;
  hubtelPosId?: string;
  mtnMomoSubKey?: string;
  mtnMomoApiUser?: string;
  mtnMomoApiKey?: string;
  mtnMomoEnvironment?: string;
};

export type StoredPlatformSecrets = StoredPaymentCredentials & {
  arkeselApiKey?: string;
  arkeselSandbox?: boolean;
  arkeselDefaultSenderId?: string;
};

export interface SmsTopUpPackageDef {
  id: string;
  name: string;
  credits: number;
  priceGhs: number;
}

export const DEFAULT_SMS_TOPUP_PACKAGES: SmsTopUpPackageDef[] = [
  { id: 'sms_starter_500', name: 'Starter Bundle (500 SMS)', credits: 500, priceGhs: 40 },
  { id: 'sms_standard_1500', name: 'Standard Bundle (1,500 SMS)', credits: 1500, priceGhs: 110 },
  { id: 'sms_growth_5000', name: 'Campus Growth (5,000 SMS)', credits: 5000, priceGhs: 325 },
  { id: 'sms_enterprise_15000', name: 'Institution Mega (15,000 SMS)', credits: 15000, priceGhs: 900 },
];

export class GatewaySchemaMissingError extends Error {
  constructor() {
    super(
      'Database table gateway_secrets is not initialized yet. Run supabase/migrations/002_gateway_secrets_and_sms_topup.sql in your Supabase SQL Editor.'
    );
    this.name = 'GatewaySchemaMissingError';
  }
}

export function isMissingTableErr(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { code?: string; message?: string };
  const code = String(e.code || '');
  const msg = String(e.message || '').toLowerCase();
  return code === '42P01' || code === 'PGRST205' || msg.includes('does not exist') || msg.includes('schema cache');
}

function getCipherKey(): Buffer | null {
  const master = (process.env.GATEWAY_ENCRYPTION_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  if (!master) return null;
  return crypto.createHash('sha256').update(`edugap:vault:v1:${master}`).digest();
}

export function encryptSecretPayload(payload: Record<string, unknown>): string {
  const key = getCipherKey();
  if (!key) {
    throw new Error('Server encryption secret (SUPABASE_SERVICE_ROLE_KEY or GATEWAY_ENCRYPTION_KEY) is not configured.');
  }
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const plaintext = Buffer.from(JSON.stringify(payload), 'utf8');
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1:${iv.toString('base64')}:${tag.toString('base64')}:${encrypted.toString('base64')}`;
}

export function decryptSecretPayload<T extends Record<string, unknown>>(encoded: string): T {
  const key = getCipherKey();
  if (!key || !encoded) return {} as T;
  const parts = encoded.split(':');
  if (parts.length !== 4 || parts[0] !== 'v1') return {} as T;
  try {
    const iv = Buffer.from(parts[1], 'base64');
    const tag = Buffer.from(parts[2], 'base64');
    const data = Buffer.from(parts[3], 'base64');
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    const decrypted = Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
    const parsed = JSON.parse(decrypted);
    return (parsed && typeof parsed === 'object' ? parsed : {}) as T;
  } catch {
    return {} as T;
  }
}

export function maskSecretValue(val?: string): string {
  const trimmed = String(val || '').trim();
  if (!trimmed) return '';
  if (trimmed.length <= 4) return '••••';
  return `••••••••${trimmed.slice(-4)}`;
}

export async function readScopeSecretsWithStatus<T extends Record<string, unknown>>(
  adminClient: SupabaseClient | undefined,
  scopeId: string
): Promise<{ data: T; schemaMissing: boolean }> {
  if (!adminClient || !scopeId) return { data: {} as T, schemaMissing: false };
  try {
    const { data, error } = await adminClient
      .from('gateway_secrets')
      .select('secrets_enc')
      .eq('scope_id', scopeId)
      .maybeSingle();
    if (error) {
      if (isMissingTableErr(error)) return { data: {} as T, schemaMissing: true };
      throw error;
    }
    if (!data?.secrets_enc) return { data: {} as T, schemaMissing: false };
    return { data: decryptSecretPayload<T>(String(data.secrets_enc)), schemaMissing: false };
  } catch (err) {
    if (isMissingTableErr(err)) return { data: {} as T, schemaMissing: true };
    return { data: {} as T, schemaMissing: false };
  }
}

export async function readScopeSecrets<T extends Record<string, unknown>>(
  adminClient: SupabaseClient | undefined,
  scopeId: string
): Promise<T> {
  const res = await readScopeSecretsWithStatus<T>(adminClient, scopeId);
  return res.data;
}

export async function writeScopeSecrets<T extends Record<string, unknown>>(
  adminClient: SupabaseClient,
  scopeId: string,
  updates: Partial<T>,
  clearFields: string[],
  actorEmail: string
): Promise<T> {
  const { data: existingRow, error: readErr } = await adminClient
    .from('gateway_secrets')
    .select('secrets_enc')
    .eq('scope_id', scopeId)
    .maybeSingle();

  if (readErr && isMissingTableErr(readErr)) {
    throw new GatewaySchemaMissingError();
  }

  const current = existingRow?.secrets_enc
    ? decryptSecretPayload<Record<string, unknown>>(String(existingRow.secrets_enc))
    : {};

  const merged: Record<string, unknown> = { ...current };

  for (const field of clearFields) {
    delete merged[field];
  }

  for (const [k, v] of Object.entries(updates)) {
    if (v === undefined) continue;
    if (typeof v === 'string') {
      const trimmed = v.trim();
      if (trimmed) merged[k] = trimmed;
    } else if (typeof v === 'boolean') {
      merged[k] = v;
    }
  }

  const encrypted = encryptSecretPayload(merged);
  const { error: upsertErr } = await adminClient.from('gateway_secrets').upsert({
    scope_id: scopeId,
    secrets_enc: encrypted,
    updated_by: actorEmail,
    updated_at: new Date().toISOString(),
  });

  if (upsertErr) {
    if (isMissingTableErr(upsertErr)) {
      throw new GatewaySchemaMissingError();
    }
    throw upsertErr;
  }

  return merged as T;
}

export async function resolvePlatformSmsCredentials(adminClient?: SupabaseClient): Promise<{
  apiKey: string;
  sandbox: boolean;
  defaultSenderId: string;
  source: 'database' | 'env' | 'none';
  schemaMissing: boolean;
}> {
  const { data: stored, schemaMissing } = await readScopeSecretsWithStatus<StoredPlatformSecrets>(
    adminClient,
    'platform'
  );
  const dbKey = String(stored.arkeselApiKey || '').trim();
  const envKey = (process.env.ARKESEL_API_KEY || '').trim();
  const apiKey = dbKey || envKey;
  const source: 'database' | 'env' | 'none' = dbKey ? 'database' : envKey ? 'env' : 'none';
  const sandbox =
    typeof stored.arkeselSandbox === 'boolean'
      ? stored.arkeselSandbox
      : process.env.ARKESEL_SANDBOX === 'true';
  const defaultSenderId =
    String(stored.arkeselDefaultSenderId || '').trim() ||
    (process.env.ARKESEL_DEFAULT_SENDER_ID || '').trim() ||
    '';

  return { apiKey, sandbox, defaultSenderId, source, schemaMissing };
}

export async function resolvePaymentGatewayCredentials(params: {
  context: 'school_fees' | 'platform_billing';
  schoolId?: string;
  adminClient?: SupabaseClient;
  fallbackHubtelPosId?: string;
}): Promise<{
  paystackSecretKey: string;
  paystackPublicKey: string;
  paystackSource: 'database' | 'env' | 'none';
  hubtelClientId: string;
  hubtelClientSecret: string;
  hubtelPosId: string;
  hubtelSource: 'database' | 'env' | 'none';
  mtnMomoSubKey: string;
  mtnMomoApiUser: string;
  mtnMomoApiKey: string;
  mtnMomoEnvironment: 'sandbox' | 'live';
  mtnMomoSource: 'database' | 'env' | 'none';
}> {
  if (params.context === 'school_fees') {
    const stored = params.schoolId
      ? await readScopeSecrets<StoredPaymentCredentials>(params.adminClient, params.schoolId)
      : {};
    let schoolPos = String(stored.hubtelPosId || params.fallbackHubtelPosId || '').trim();
    if (!schoolPos && params.adminClient && params.schoolId) {
      const { data: sch } = await params.adminClient
        .from('schools')
        .select('data')
        .eq('id', params.schoolId)
        .maybeSingle();
      const extra = (sch?.data || {}) as Record<string, unknown>;
      schoolPos = String(extra.hubtelPosId || '').trim();
    }

    const paystackSecretKey = String(stored.paystackSecretKey || '').trim();
    const paystackPublicKey = String(stored.paystackPublicKey || '').trim();
    const hubtelClientId = String(stored.hubtelClientId || '').trim();
    const hubtelClientSecret = String(stored.hubtelClientSecret || '').trim();
    const mtnMomoSubKey = String(stored.mtnMomoSubKey || '').trim();
    const mtnMomoApiUser = String(stored.mtnMomoApiUser || '').trim();
    const mtnMomoApiKey = String(stored.mtnMomoApiKey || '').trim();
    const mtnMomoEnvironment: 'sandbox' | 'live' =
      String(stored.mtnMomoEnvironment || 'sandbox').trim().toLowerCase() === 'live' ? 'live' : 'sandbox';

    return {
      paystackSecretKey,
      paystackPublicKey,
      paystackSource: paystackSecretKey ? 'database' : 'none',
      hubtelClientId,
      hubtelClientSecret,
      hubtelPosId: schoolPos,
      hubtelSource: hubtelClientId && hubtelClientSecret ? 'database' : 'none',
      mtnMomoSubKey,
      mtnMomoApiUser,
      mtnMomoApiKey,
      mtnMomoEnvironment,
      mtnMomoSource: mtnMomoSubKey && mtnMomoApiUser && mtnMomoApiKey ? 'database' : 'none',
    };
  }

  // platform_billing (used for SMS Package Top-Ups and Platform Subscriptions)
  const stored = await readScopeSecrets<StoredPlatformSecrets>(params.adminClient, 'platform');
  const dbPaystack = String(stored.paystackSecretKey || '').trim();
  const envPaystack = (process.env.PAYSTACK_SECRET_KEY || '').trim();
  const dbPaystackPub = String(stored.paystackPublicKey || '').trim();
  const envPaystackPub = (process.env.PAYSTACK_PUBLIC_KEY || '').trim();

  const dbHubtelId = String(stored.hubtelClientId || '').trim();
  const dbHubtelSecret = String(stored.hubtelClientSecret || '').trim();
  const envHubtelId = (process.env.HUBTEL_CLIENT_ID || '').trim();
  const envHubtelSecret = (process.env.HUBTEL_CLIENT_SECRET || '').trim();
  const hubtelPosId =
    String(stored.hubtelPosId || '').trim() || (process.env.HUBTEL_POS_SALES_ID || '').trim();

  const dbMomoSub = String(stored.mtnMomoSubKey || '').trim();
  const dbMomoUser = String(stored.mtnMomoApiUser || '').trim();
  const dbMomoKey = String(stored.mtnMomoApiKey || '').trim();
  const envMomoSub = (process.env.MTN_MOMO_SUBSCRIPTION_KEY || '').trim();
  const envMomoUser = (process.env.MTN_MOMO_API_USER || '').trim();
  const envMomoKey = (process.env.MTN_MOMO_API_KEY || '').trim();

  const hasDbMomo = Boolean(dbMomoSub && dbMomoUser && dbMomoKey);
  const hasEnvMomo = Boolean(envMomoSub && envMomoUser && envMomoKey);
  const rawEnv =
    String(stored.mtnMomoEnvironment || '').trim().toLowerCase() ||
    (process.env.MTN_MOMO_ENVIRONMENT || 'sandbox').trim().toLowerCase();

  return {
    paystackSecretKey: dbPaystack || envPaystack,
    paystackPublicKey: dbPaystackPub || envPaystackPub,
    paystackSource: dbPaystack ? 'database' : envPaystack ? 'env' : 'none',
    hubtelClientId: dbHubtelId || envHubtelId,
    hubtelClientSecret: dbHubtelSecret || envHubtelSecret,
    hubtelPosId,
    hubtelSource: dbHubtelId && dbHubtelSecret ? 'database' : envHubtelId && envHubtelSecret ? 'env' : 'none',
    mtnMomoSubKey: hasDbMomo ? dbMomoSub : envMomoSub,
    mtnMomoApiUser: hasDbMomo ? dbMomoUser : envMomoUser,
    mtnMomoApiKey: hasDbMomo ? dbMomoKey : envMomoKey,
    mtnMomoEnvironment: rawEnv === 'live' ? 'live' : 'sandbox',
    mtnMomoSource: hasDbMomo ? 'database' : hasEnvMomo ? 'env' : 'none',
  };
}

export function buildMaskedGatewayStatus(creds: Awaited<ReturnType<typeof resolvePaymentGatewayCredentials>>) {
  const paystackMode: 'sandbox' | 'live' | 'configured' | 'unconfigured' = !creds.paystackSecretKey
    ? 'unconfigured'
    : creds.paystackSecretKey.startsWith('sk_test_')
      ? 'sandbox'
      : creds.paystackSecretKey.startsWith('sk_live_')
        ? 'live'
        : 'configured';

  return {
    paystackConfigured: Boolean(creds.paystackSecretKey),
    paystackPublicKey: creds.paystackPublicKey,
    paystackSecretMasked: maskSecretValue(creds.paystackSecretKey),
    paystackMode,
    paystackSource: creds.paystackSource,
    hubtelConfigured: Boolean(creds.hubtelClientId && creds.hubtelClientSecret),
    hubtelClientIdMasked: maskSecretValue(creds.hubtelClientId),
    hubtelClientSecretMasked: maskSecretValue(creds.hubtelClientSecret),
    hubtelPosId: creds.hubtelPosId,
    hubtelSource: creds.hubtelSource,
    mtnMomoConfigured: Boolean(creds.mtnMomoSubKey && creds.mtnMomoApiUser && creds.mtnMomoApiKey),
    mtnMomoSubKeyMasked: maskSecretValue(creds.mtnMomoSubKey),
    mtnMomoApiUserMasked: maskSecretValue(creds.mtnMomoApiUser),
    mtnMomoApiKeyMasked: maskSecretValue(creds.mtnMomoApiKey),
    mtnMomoEnvironment: creds.mtnMomoEnvironment,
    mtnMomoSource: creds.mtnMomoSource,
  };
}

export async function probePaymentGatewayAuth(
  gateway: 'paystack' | 'hubtel' | 'mtnMomo',
  creds: Awaited<ReturnType<typeof resolvePaymentGatewayCredentials>>
): Promise<{ status: number; ok: boolean; configured: boolean; message: string; details?: unknown }> {
  if (gateway === 'paystack') {
    if (!creds.paystackSecretKey) {
      return {
        status: 412,
        ok: false,
        configured: false,
        message: 'Paystack Secret Key is not configured.',
      };
    }
    const response = await fetch('https://api.paystack.co/transaction/totals', {
      headers: { Authorization: `Bearer ${creds.paystackSecretKey}` },
    });
    const data = (await response.json()) as Record<string, unknown>;
    const ok = response.ok && Boolean(data.status);
    return {
      status: response.ok ? 200 : response.status,
      ok,
      configured: true,
      message: ok
        ? `Paystack authenticated (${creds.paystackSecretKey.startsWith('sk_test_') ? 'Sandbox' : 'Live'}).`
        : String(data.message || 'Paystack rejected secret key.'),
      details: data,
    };
  }

  if (gateway === 'hubtel') {
    if (!creds.hubtelClientId || !creds.hubtelClientSecret) {
      return {
        status: 412,
        ok: false,
        configured: false,
        message: 'Hubtel Client ID and Client Secret are required.',
      };
    }
    return {
      status: 200,
      ok: true,
      configured: true,
      message: creds.hubtelPosId
        ? `Hubtel Client ID, Secret & POS Sales ID (${creds.hubtelPosId}) configured.`
        : 'Hubtel Client ID & Secret saved. Add your Hubtel Merchant POS Sales ID to accept checkout.',
    };
  }

  // mtnMomo
  if (!creds.mtnMomoSubKey || !creds.mtnMomoApiUser || !creds.mtnMomoApiKey) {
    return {
      status: 412,
      ok: false,
      configured: false,
      message: 'MTN MoMo Subscription Key, API User, and API Key are required.',
    };
  }
  const baseUrl =
    creds.mtnMomoEnvironment === 'live'
      ? 'https://proxy.momoapi.mtn.com'
      : 'https://sandbox.momodeveloper.mtn.com';
  const basicAuth = Buffer.from(`${creds.mtnMomoApiUser}:${creds.mtnMomoApiKey}`).toString('base64');
  const res = await fetch(`${baseUrl}/collection/token/`, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${basicAuth}`,
      'Ocp-Apim-Subscription-Key': creds.mtnMomoSubKey,
    },
  });
  const text = await res.text();
  let data: Record<string, unknown> = {};
  try {
    data = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  } catch {
    data = { raw: text };
  }
  const ok = res.ok && typeof data.access_token === 'string';
  return {
    status: ok ? 200 : res.status || 502,
    ok,
    configured: true,
    message: ok
      ? `MTN MoMo OAuth Collection token retrieved (${creds.mtnMomoEnvironment}).`
      : String(data.message || data.error || `MTN MoMo auth failed (${res.status}).`),
  };
}
