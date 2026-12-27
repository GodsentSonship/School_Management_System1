import crypto from 'crypto';
import express from 'express';
import {
  DEFAULT_SMS_TOPUP_PACKAGES,
  isMissingTableErr,
  probePaymentGatewayAuth,
  resolvePaymentGatewayCredentials,
  resolvePlatformSmsCredentials,
  type SmsTopUpPackageDef,
} from './gatewayConfigStore';
import { initiateGatewayPayment, verifyGatewayPayment } from './paymentProviders';
import {
  authenticateBearer,
  getSupabaseAdminClient,
  registerSupabaseRoutes,
  settleSchoolFeePaymentOnServer,
  verifySchoolAdminAccess,
  verifySchoolMemberAccess,
} from './supabaseRoutes';
import {
  checkArkeselSenderStatus,
  handleArkeselSenderWebhook,
  sanitizeSenderId,
  sanitizeSenderRepresents,
  syncAndAutoRegisterSchoolSenderId,
  validateArkeselSenderId,
  validateSenderAuthDocument,
  type SenderAuthDocumentInput,
} from './arkeselSenderService';

interface RawBodyRequest extends express.Request {
  rawBody?: Buffer;
}

export function createApiApp(): express.Express {
  const app = express();
  app.set('trust proxy', 1);
  const PORT = Number(process.env.PORT) || 3000;

const getAllowedOrigins = (): string[] =>
  (process.env.ALLOWED_ORIGIN || '')
    .split(',')
    .map((s) => s.trim().replace(/\/+$/, ''))
    .filter((s) => s && s !== '*');

app.use('/api', (req, res, next) => {
  const origin = typeof req.headers.origin === 'string' ? req.headers.origin.trim().replace(/\/+$/, '') : '';
  const allowedOrigins = getAllowedOrigins();
  if (origin && allowedOrigins.includes(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type, X-Requested-With');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
    if (req.method === 'OPTIONS') {
      return res.status(204).end();
    }
  } else if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }
  return next();
});

app.use(
  express.json({
    limit: '10mb',
    verify: (req, _res, buf) => {
      (req as RawBodyRequest).rawBody = buf;
    },
  })
);

// In-memory rate limiter for public/gateway endpoints
const rateBucket = new Map<string, { count: number; resetAt: number }>();
function checkRateLimit(key: string, maxRequests = 60, windowMs = 60000): boolean {
  const now = Date.now();
  const entry = rateBucket.get(key);
  if (!entry || entry.resetAt < now) {
    rateBucket.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  }
  if (entry.count >= maxRequests) return false;
  entry.count += 1;
  return true;
}

const SMS_AUTHORIZED_ROLES = new Set([
  'Platform Super Admin',
  'School Proprietor',
  'Headteacher/Principal',
  'School Administrator',
  'Assistant Administrator',
  'Accountant',
  'Bursar',
  'Financial Officer',
  'Account Officer',
]);

const FEE_FINANCE_ROLES = new Set([
  'Platform Super Admin',
  'School Proprietor',
  'Headteacher/Principal',
  'School Administrator',
  'Assistant Administrator',
  'Accountant',
  'Bursar',
  'Financial Officer',
  'Account Officer',
]);

function isSmsAuthorizedRole(role?: string): boolean {
  return Boolean(role && SMS_AUTHORIZED_ROLES.has(role));
}

function getSafeBaseOrigin(req: express.Request): string {
  const originHeader = typeof req.headers.origin === 'string' ? req.headers.origin.trim() : '';
  if (originHeader && /^https?:\/\/[a-zA-Z0-9.-]+(:\d+)?$/.test(originHeader)) {
    return originHeader;
  }
  const appUrl = (process.env.APP_URL || '').trim();
  if (appUrl && /^https?:\/\/[a-zA-Z0-9.-]+(:\d+)?/.test(appUrl) && appUrl !== 'MY_APP_URL') {
    return appUrl.replace(/\/+$/, '');
  }
  const host = typeof req.headers.host === 'string' ? req.headers.host : `localhost:${PORT}`;
  const proto = req.headers['x-forwarded-proto'] === 'https' ? 'https' : 'http';
  return `${proto}://${host}`;
}

function normalizeSmsPhone(raw: string): string {
  const cleaned = String(raw || '').replace(/[^0-9+]/g, '');
  if (!cleaned) return '';
  if (cleaned.startsWith('+2330') && cleaned.length === 14) return `+233${cleaned.slice(5)}`;
  if (cleaned.startsWith('+')) return cleaned;
  if (cleaned.startsWith('00') && cleaned.length > 10) return `+${cleaned.slice(2)}`;
  if (cleaned.startsWith('2330') && cleaned.length === 13) return `+233${cleaned.slice(4)}`;
  if (cleaned.startsWith('0') && cleaned.length === 10) return `+233${cleaned.slice(1)}`;
  if (cleaned.startsWith('233') && cleaned.length === 12) return `+${cleaned}`;
  return cleaned;
}

function parseSafeJson(rawText: string): Record<string, unknown> {
  if (!rawText) return {};
  try {
    return JSON.parse(rawText) as Record<string, unknown>;
  } catch {
    return { message: rawText.slice(0, 300) };
  }
}

async function fetchAuthoritativeSmsPackages(
  adminClient?: ReturnType<typeof getSupabaseAdminClient>['client']
): Promise<{ packages: SmsTopUpPackageDef[]; perSmsGhs: number }> {
  if (!adminClient) {
    return { packages: DEFAULT_SMS_TOPUP_PACKAGES, perSmsGhs: 0.08 };
  }
  try {
    const { data } = await adminClient
      .from('platform_config')
      .select('pricing_rules')
      .eq('id', 'global')
      .maybeSingle();
    const rules = (data?.pricing_rules || {}) as {
      smsCreditPriceGhs?: number;
      smsTopUpPackages?: SmsTopUpPackageDef[];
    };
    const pkgs =
      Array.isArray(rules.smsTopUpPackages) && rules.smsTopUpPackages.length > 0
        ? rules.smsTopUpPackages.filter(
            (p) => p && typeof p.id === 'string' && Number(p.credits) > 0 && Number(p.priceGhs) > 0
          )
        : DEFAULT_SMS_TOPUP_PACKAGES;
    return {
      packages: pkgs.length > 0 ? pkgs : DEFAULT_SMS_TOPUP_PACKAGES,
      perSmsGhs: Number(rules.smsCreditPriceGhs) > 0 ? Number(rules.smsCreditPriceGhs) : 0.08,
    };
  } catch {
    return { packages: DEFAULT_SMS_TOPUP_PACKAGES, perSmsGhs: 0.08 };
  }
}

// Health check (performs a real Supabase connectivity test before reporting connected)
app.get('/api/health', async (_req, res) => {
  const timestamp = new Date().toISOString();
  const adminRes = getSupabaseAdminClient();
  if (!adminRes.ok || !adminRes.client) {
    return res.status(503).json({
      status: 'degraded',
      ok: false,
      service: 'EDUGAP API',
      database: 'unconfigured',
      error: adminRes.error || 'SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required.',
      timestamp,
    });
  }
  try {
    const { error } = await adminRes.client
      .from('platform_config')
      .select('id')
      .limit(1);
    if (error) {
      return res.status(503).json({
        status: 'error',
        ok: false,
        service: 'EDUGAP API',
        database: 'error',
        error: error.message,
        timestamp,
      });
    }
    return res.json({
      status: 'ok',
      ok: true,
      service: 'EDUGAP API',
      database: 'connected',
      timestamp,
    });
  } catch (err) {
    return res.status(503).json({
      status: 'error',
      ok: false,
      service: 'EDUGAP API',
      database: 'error',
      error: err instanceof Error ? err.message : 'Unable to reach Supabase database.',
      timestamp,
    });
  }
});

registerSupabaseRoutes(app, checkRateLimit);

// Safe gateway configuration check (never exposes actual secrets)
app.get('/api/integrations/status', async (_req, res) => {
  const adminRes = getSupabaseAdminClient();
  const [smsCreds, billingCreds] = await Promise.all([
    resolvePlatformSmsCredentials(adminRes.client),
    resolvePaymentGatewayCredentials({
      context: 'platform_billing',
      adminClient: adminRes.client,
    }),
  ]);

  const paystackKey = billingCreds.paystackSecretKey;
  const paystackMode = !paystackKey
    ? 'unconfigured'
    : paystackKey.startsWith('sk_test_')
      ? 'sandbox'
      : paystackKey.startsWith('sk_live_')
        ? 'live'
        : 'configured';

  res.json({
    arkesel: Boolean(smsCreds.apiKey),
    paystack: Boolean(paystackKey),
    hubtel: Boolean(billingCreds.hubtelClientId && billingCreds.hubtelClientSecret),
    mtnMomo: Boolean(billingCreds.mtnMomoSubKey && billingCreds.mtnMomoApiUser && billingCreds.mtnMomoApiKey),
    gatewaySchemaReady: !smsCreds.schemaMissing,
    modes: {
      arkeselSandbox: smsCreds.sandbox,
      arkeselSource: smsCreds.source,
      arkeselDefaultSenderId: smsCreds.defaultSenderId,
      paystackMode,
      hubtelPosEnvConfigured: Boolean(billingCreds.hubtelPosId),
      mtnMomoEnvironment: billingCreds.mtnMomoEnvironment,
    },
  });
});

// Safe server-side credential authentication probe (no messages sent, no charges created)
app.post('/api/integrations/test', async (req, res) => {
  const ip = String(req.headers['cf-connecting-ip'] || req.ip || 'unknown');
  if (!checkRateLimit(`test:${ip}`, 15, 60000)) {
    return res.status(429).json({ error: 'Rate limit exceeded. Try again shortly.' });
  }

  const { gateway } = req.body as { gateway?: 'arkesel' | 'paystack' | 'hubtel' | 'mtnMomo' };
  const adminRes = getSupabaseAdminClient();

  if (gateway === 'arkesel') {
    const smsCreds = await resolvePlatformSmsCredentials(adminRes.client);
    const apiKey = smsCreds.apiKey;
    if (!apiKey) {
      return res.status(412).json({
        configured: false,
        ok: false,
        schemaReady: !smsCreds.schemaMissing,
        missingEnv: ['ARKESEL_API_KEY'],
        error: smsCreds.schemaMissing
          ? 'Arkesel API key is not configured yet: database table public.gateway_secrets has not been created in Supabase (run supabase/migrations/002_gateway_secrets_and_sms_topup.sql) and ARKESEL_API_KEY is not set in server environment variables.'
          : 'Platform Arkesel SMS API Key is not configured yet on this server.',
      });
    }
    try {
      const response = await fetch('https://sms.arkesel.com/api/v2/clients/balance-details', {
        headers: { 'api-key': apiKey },
      });
      const rawText = await response.text();
      const data = parseSafeJson(rawText);
      const isOk = response.ok && String(data.status || '').toLowerCase() !== 'error';
      const arkeselData = (data.data && typeof data.data === 'object' ? data.data : {}) as Record<string, unknown>;
      const balanceVal = arkeselData.sms_balance ?? arkeselData.main_balance;
      return res.status(isOk ? 200 : response.ok ? 422 : response.status).json({
        configured: true,
        ok: isOk,
        gateway: 'arkesel',
        sandbox: smsCreds.sandbox,
        source: smsCreds.source,
        error: isOk ? undefined : String(data.message || data.error || `Arkesel rejected API key (HTTP ${response.status}).`),
        details: isOk
          ? {
              status: data.status,
              data: data.data,
              message: `Arkesel authenticated via ${smsCreds.source === 'database' ? 'encrypted DB vault' : 'server env'} (${smsCreds.sandbox ? 'Sandbox' : 'Live'})${balanceVal !== undefined ? ` · Balance: ${String(balanceVal)}` : ''}.`,
            }
          : data,
      });
    } catch (err) {
      return res.status(502).json({ configured: true, ok: false, error: err instanceof Error ? err.message : 'Arkesel unreachable' });
    }
  }

  if (gateway === 'paystack' || gateway === 'hubtel' || gateway === 'mtnMomo') {
    const billingCreds = await resolvePaymentGatewayCredentials({
      context: 'platform_billing',
      adminClient: adminRes.client,
    });
    try {
      const result = await probePaymentGatewayAuth(gateway, billingCreds);
      return res.status(result.status).json({
        configured: result.configured,
        ok: result.ok,
        gateway,
        details: { message: result.message, data: result.details },
        error: result.ok ? undefined : result.message,
      });
    } catch (err) {
      return res.status(502).json({
        configured: true,
        ok: false,
        error: err instanceof Error ? err.message : `${gateway} unreachable`,
      });
    }
  }

  return res.status(400).json({ error: 'Specify gateway: arkesel | paystack | hubtel | mtnMomo' });
});

// Arkesel SMS Balance check (using single Super Admin / platform Arkesel key)
app.get('/api/sms/balance', async (_req, res) => {
  const adminRes = getSupabaseAdminClient();
  const smsCreds = await resolvePlatformSmsCredentials(adminRes.client);
  const apiKey = smsCreds.apiKey;
  if (!apiKey) {
    return res.status(412).json({
      configured: false,
      schemaReady: !smsCreds.schemaMissing,
      missingEnv: ['ARKESEL_API_KEY'],
      error: smsCreds.schemaMissing
        ? 'Platform Arkesel SMS API Key is not configured yet: run supabase/migrations/002_gateway_secrets_and_sms_topup.sql in Supabase and save the key in Super Admin → Gateways (or set ARKESEL_API_KEY on this server).'
        : 'Platform Arkesel SMS API Key is not configured by the CEO of EduGap yet.',
    });
  }
  try {
    const response = await fetch('https://sms.arkesel.com/api/v2/clients/balance-details', {
      headers: { 'api-key': apiKey },
    });
    const rawText = await response.text();
    const data = parseSafeJson(rawText);
    const isOk = response.ok && String(data.status || '').toLowerCase() !== 'error';
    return res.status(isOk ? 200 : response.ok ? 422 : response.status).json({
      configured: true,
      ok: isOk,
      sandbox: smsCreds.sandbox,
      source: smsCreds.source,
      balance: data.data || data,
      error: isOk ? undefined : String(data.message || 'Arkesel balance check failed.'),
    });
  } catch (err) {
    return res.status(502).json({
      configured: true,
      error: err instanceof Error ? err.message : 'Failed to fetch Arkesel balance',
    });
  }
});

const SMS_TOPUP_CREDIT_RATE = 0.85;
const SMS_TOPUP_CREDIT_RATE_PERCENT = 85;

function computeCreditedSmsUnits(purchasedUnits: number): {
  creditsPurchased: number;
  creditsCredited: number;
  platformRetainedUnits: number;
} {
  const creditsPurchased = Math.max(0, Math.floor(Number(purchasedUnits) || 0));
  const creditsCredited = Math.floor(creditsPurchased * SMS_TOPUP_CREDIT_RATE);
  return {
    creditsPurchased,
    creditsCredited,
    platformRetainedUnits: Math.max(0, creditsPurchased - creditsCredited),
  };
}

// Available SMS Top-Up Packages (configured by Super Admin) & Platform Billing gateway availability
app.get('/api/sms/topup/packages', async (_req, res) => {
  const adminRes = getSupabaseAdminClient();
  const [{ packages, perSmsGhs }, billingCreds] = await Promise.all([
    fetchAuthoritativeSmsPackages(adminRes.client),
    resolvePaymentGatewayCredentials({
      context: 'platform_billing',
      adminClient: adminRes.client,
    }),
  ]);
  return res.json({
    packages,
    perSmsGhs,
    creditRatePercent: SMS_TOPUP_CREDIT_RATE_PERCENT,
    gateways: {
      paystack: Boolean(billingCreds.paystackSecretKey),
      hubtel: Boolean(billingCreds.hubtelClientId && billingCreds.hubtelClientSecret && billingCreds.hubtelPosId),
      mtnMomo: Boolean(billingCreds.mtnMomoSubKey && billingCreds.mtnMomoApiUser && billingCreds.mtnMomoApiKey),
    },
  });
});

// Initiate SMS Package Top-Up (School pays amount set by Super Admin to Platform Owner's payment gateway)
app.post('/api/sms/topup/initiate', async (req, res) => {
  const ip = String(req.headers['cf-connecting-ip'] || req.ip || 'unknown');
  if (!checkRateLimit(`smstop:${ip}`, 20, 60000)) {
    return res.status(429).json({ error: 'Too many top-up requests. Try again shortly.' });
  }

  const ctx = await authenticateBearer(req, res);
  if (!ctx) return;

  const { schoolId, packageId, method, phone, email } = req.body as {
    schoolId?: string;
    packageId?: string;
    method?: string;
    phone?: string;
    email?: string;
  };

  if (!schoolId || !packageId || !method) {
    return res.status(400).json({ error: 'schoolId, packageId, and payment method are required.' });
  }

  const memberCheck = await verifySchoolMemberAccess(
    ctx.adminClient,
    schoolId,
    ctx.user.id,
    ctx.isPlatformAdmin
  );
  if (!memberCheck.allowed || !isSmsAuthorizedRole(memberCheck.role)) {
    return res.status(403).json({ error: 'Only School Administrators or Finance Officers may top up school SMS packages.' });
  }

  try {
    const { data: sch } = await ctx.adminClient
      .from('schools')
      .select('id, name, school_code, data')
      .eq('id', schoolId)
      .maybeSingle();
    if (!sch) return res.status(404).json({ error: 'School not found.' });

    const { packages } = await fetchAuthoritativeSmsPackages(ctx.adminClient);
    const chosenPkg = packages.find((p) => p.id === packageId);
    if (!chosenPkg) {
      return res.status(400).json({ error: 'Selected SMS top-up package does not exist.' });
    }

    const billingCreds = await resolvePaymentGatewayCredentials({
      context: 'platform_billing',
      adminClient: ctx.adminClient,
    });

    const reference = `SMSTOP-${Date.now().toString().slice(-7)}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
    const schData = (sch.data || {}) as Record<string, unknown>;
    const payerEmail =
      (email && email.includes('@') ? email : ctx.user.email || String(schData.email || '')) || 'billing@edugap.app';

    const initRes = await initiateGatewayPayment({
      creds: billingCreds,
      method,
      amount: Number(chosenPkg.priceGhs),
      currency: 'GHS',
      email: payerEmail,
      phone,
      reference,
      schoolCode: String(sch.school_code || 'EDUGAP'),
      description: `EDUGAP SMS Package: ${chosenPkg.name} (${String(sch.name)})`,
      baseOrigin: getSafeBaseOrigin(req),
      missingPrefix: 'CEO of EduGap SMS Top-Up billing gateway is not configured yet',
    });

    if (initRes.httpStatus !== 200) {
      return res.status(initRes.httpStatus).json(initRes.body);
    }

    const topupId = `smstop_${crypto.randomBytes(6).toString('hex')}`;
    const providerRef = String(initRes.body.providerReference || reference);
    const checkoutUrl = typeof initRes.body.checkoutUrl === 'string' ? initRes.body.checkoutUrl : '';

    const { error: insErr } = await ctx.adminClient.from('sms_topups').insert({
      id: topupId,
      school_id: schoolId,
      package_id: chosenPkg.id,
      package_name: chosenPkg.name,
      reference,
      provider_reference: providerRef,
      method,
      credits_purchased: chosenPkg.credits,
      amount_ghs: chosenPkg.priceGhs,
      status: 'pending',
      checkout_url: checkoutUrl || null,
      created_by_uid: ctx.user.id,
    });

    if (insErr) {
      if (isMissingTableErr(insErr)) {
        return res.status(503).json({
          code: 'SMS_TOPUP_SCHEMA_NOT_READY',
          error: 'Database table sms_topups is not initialized yet. Run supabase/migrations/002_gateway_secrets_and_sms_topup.sql in Supabase SQL Editor.',
        });
      }
      throw insErr;
    }

    const breakdown = computeCreditedSmsUnits(chosenPkg.credits);
    return res.json({
      topupId,
      package: chosenPkg,
      reference,
      providerReference: providerRef,
      checkoutUrl,
      sandboxMode: Boolean(initRes.body.sandboxMode),
      method,
      creditRatePercent: SMS_TOPUP_CREDIT_RATE_PERCENT,
      creditsPurchased: breakdown.creditsPurchased,
      creditsToCredit: breakdown.creditsCredited,
      platformRetainedUnits: breakdown.platformRetainedUnits,
    });
  } catch (err) {
    return res.status(500).json({ error: err instanceof Error ? err.message : 'Unable to initiate SMS package top-up.' });
  }
});

// Verify SMS Package Top-Up Payment & Idempotently Credit School SMS Balance
app.post('/api/sms/topup/verify', async (req, res) => {
  const ctx = await authenticateBearer(req, res);
  if (!ctx) return;

  const { schoolId, reference } = req.body as { schoolId?: string; reference?: string };
  if (!schoolId || !reference) {
    return res.status(400).json({ error: 'schoolId and reference are required.' });
  }

  const memberCheck = await verifySchoolMemberAccess(
    ctx.adminClient,
    schoolId,
    ctx.user.id,
    ctx.isPlatformAdmin
  );
  if (!memberCheck.allowed || !isSmsAuthorizedRole(memberCheck.role)) {
    return res.status(403).json({ error: 'Only School Administrators or Finance Officers may verify SMS top-ups.' });
  }

  try {
    const { data: topup, error: selErr } = await ctx.adminClient
      .from('sms_topups')
      .select('*')
      .eq('school_id', schoolId)
      .eq('reference', reference)
      .maybeSingle();

    if (selErr) {
      if (isMissingTableErr(selErr)) {
        return res.status(503).json({
          code: 'SMS_TOPUP_SCHEMA_NOT_READY',
          error: 'Run supabase/migrations/002_gateway_secrets_and_sms_topup.sql in Supabase SQL Editor.',
        });
      }
      throw selErr;
    }
    if (!topup) {
      return res.status(404).json({ error: 'SMS top-up order not found for this school.' });
    }

    if (topup.status === 'verified') {
      const { data: sch } = await ctx.adminClient.from('schools').select('data').eq('id', schoolId).maybeSingle();
      const schData = (sch?.data || {}) as Record<string, unknown>;
      const breakdown = computeCreditedSmsUnits(Number(topup.credits_purchased));
      return res.json({
        verified: true,
        alreadyCredited: true,
        transactionStatus: 'verified',
        creditsPurchased: breakdown.creditsPurchased,
        creditsAdded: breakdown.creditsCredited,
        platformRetainedUnits: breakdown.platformRetainedUnits,
        creditRatePercent: SMS_TOPUP_CREDIT_RATE_PERCENT,
        smsCredits: Number(schData.smsCredits ?? 0),
        smsLimit: Number(schData.smsLimit ?? 100),
      });
    }

    const billingCreds = await resolvePaymentGatewayCredentials({
      context: 'platform_billing',
      adminClient: ctx.adminClient,
    });

    const verifyRes = await verifyGatewayPayment({
      creds: billingCreds,
      method: String(topup.method),
      reference: String(topup.reference),
      providerReference: topup.provider_reference ? String(topup.provider_reference) : undefined,
    });

    if (verifyRes.httpStatus !== 200) {
      return res.status(verifyRes.httpStatus).json(verifyRes.body);
    }

    if (verifyRes.body.transactionStatus === 'failed') {
      await ctx.adminClient
        .from('sms_topups')
        .update({
          status: 'failed',
          gateway_message: verifyRes.body.gatewayMessage || 'Payment declined',
        })
        .eq('id', topup.id)
        .eq('status', 'pending');

      return res.json({
        verified: false,
        transactionStatus: 'failed',
        gatewayMessage: verifyRes.body.gatewayMessage || 'Payment failed.',
      });
    }

    if (!verifyRes.body.verified) {
      return res.json({
        verified: false,
        transactionStatus: 'pending',
        gatewayMessage: verifyRes.body.gatewayMessage || 'Awaiting payment confirmation.',
      });
    }

    // Verify amount settled matches package amount (for live/Paystack/Hubtel currency; MTN Sandbox uses EUR)
    const paidAmount = verifyRes.body.amountPaid;
    const paidCurr = String(verifyRes.body.currency || 'GHS').toUpperCase();
    if (
      typeof paidAmount === 'number' &&
      paidCurr === 'GHS' &&
      paidAmount + 0.05 < Number(topup.amount_ghs)
    ) {
      return res.status(400).json({
        verified: false,
        error: `Paid amount (${paidAmount} GHS) is below package price (${topup.amount_ghs} GHS).`,
      });
    }

    // Idempotent transition from pending -> verified so concurrent requests cannot double-credit
    const { data: claimedTopup } = await ctx.adminClient
      .from('sms_topups')
      .update({
        status: 'verified',
        gateway_message: verifyRes.body.gatewayMessage || 'Payment verified',
        verified_at: new Date().toISOString(),
      })
      .eq('id', topup.id)
      .eq('status', 'pending')
      .select('*')
      .maybeSingle();

    const { data: sch } = await ctx.adminClient
      .from('schools')
      .select('id, name, data')
      .eq('id', schoolId)
      .maybeSingle();
    const prevData = (sch?.data && typeof sch.data === 'object' ? sch.data : {}) as Record<string, unknown>;
    const currentCredits = Math.max(0, Number(prevData.smsCredits ?? 0));
    const currentLimit = Math.max(0, Number(prevData.smsLimit ?? 100));

    const breakdown = computeCreditedSmsUnits(Number(topup.credits_purchased));

    if (!claimedTopup) {
      return res.json({
        verified: true,
        alreadyCredited: true,
        transactionStatus: 'verified',
        creditsPurchased: breakdown.creditsPurchased,
        creditsAdded: breakdown.creditsCredited,
        platformRetainedUnits: breakdown.platformRetainedUnits,
        creditRatePercent: SMS_TOPUP_CREDIT_RATE_PERCENT,
        smsCredits: currentCredits,
        smsLimit: currentLimit,
      });
    }

    const creditsAdded = breakdown.creditsCredited;
    const newCredits = currentCredits + creditsAdded;
    const newLimit = currentLimit + creditsAdded;
    const totalPurchased = Math.max(0, Number(prevData.smsTotalPurchased ?? 0)) + breakdown.creditsPurchased;
    const nowIso = new Date().toISOString();

    await ctx.adminClient
      .from('schools')
      .update({
        data: {
          ...prevData,
          smsCredits: newCredits,
          smsLimit: newLimit,
          smsTotalPurchased: totalPurchased,
          smsEnabled: true,
          smsArkeselActive: true,
          smsDeactivatedReason: '',
          smsDeactivatedAt: '',
          updatedAt: nowIso,
        },
        updated_at: nowIso,
      })
      .eq('id', schoolId);

    const notifId = `not_${crypto.randomBytes(6).toString('hex')}`;
    await ctx.adminClient
      .from('notifications')
      .insert({
        id: notifId,
        school_id: schoolId,
        data: {
          id: notifId,
          schoolId,
          category: 'System',
          title: `SMS Top-Up Verified: +${creditsAdded.toLocaleString()} Credits Added`,
          body: `Your ${String(topup.package_name)} top-up (${breakdown.creditsPurchased.toLocaleString()} units, GHS ${topup.amount_ghs}) is verified. Under the ${SMS_TOPUP_CREDIT_RATE_PERCENT}% crediting policy, ${creditsAdded.toLocaleString()} SMS credits were added (${breakdown.platformRetainedUnits.toLocaleString()} units retained). Your Arkesel SMS link is active. New remaining SMS balance: ${newCredits.toLocaleString()} (limit: ${newLimit.toLocaleString()}).`,
          read: false,
          createdAt: nowIso,
        },
      })
      .then(() => null, () => null);

    await ctx.adminClient.from('platform_activities').insert({
      id: `act_${crypto.randomBytes(6).toString('hex')}`,
      actor_uid: ctx.user.id,
      actor_email: ctx.user.email || '',
      action: 'SCHOOL_SMS_TOPUP_VERIFIED',
      target_type: 'school',
      target_id: schoolId,
      summary: `${String(sch?.name || schoolId)} topped up ${breakdown.creditsPurchased} SMS units (${topup.package_name}, GHS ${topup.amount_ghs}); credited ${creditsAdded} units (${SMS_TOPUP_CREDIT_RATE_PERCENT}%) and retained ${breakdown.platformRetainedUnits} units (${100 - SMS_TOPUP_CREDIT_RATE_PERCENT}%). Arkesel link reactivated.`,
    });

    return res.json({
      verified: true,
      transactionStatus: 'verified',
      creditsPurchased: breakdown.creditsPurchased,
      creditsAdded,
      platformRetainedUnits: breakdown.platformRetainedUnits,
      creditRatePercent: SMS_TOPUP_CREDIT_RATE_PERCENT,
      smsCredits: newCredits,
      smsLimit: newLimit,
      smsEnabled: true,
      smsArkeselActive: true,
      gatewayMessage: `Verified! Credited ${creditsAdded.toLocaleString()} of ${breakdown.creditsPurchased.toLocaleString()} purchased SMS units (${SMS_TOPUP_CREDIT_RATE_PERCENT}%). Arkesel link is now active.`,
    });
  } catch (err) {
    return res.status(500).json({ error: err instanceof Error ? err.message : 'Unable to verify SMS top-up.' });
  }
});

// List school SMS top-up history
app.get('/api/sms/topup/history', async (req, res) => {
  const ctx = await authenticateBearer(req, res);
  if (!ctx) return;

  const schoolId = String(req.query.schoolId || '').trim();
  if (!schoolId) return res.status(400).json({ error: 'schoolId query parameter is required.' });

  const memberCheck = await verifySchoolMemberAccess(
    ctx.adminClient,
    schoolId,
    ctx.user.id,
    ctx.isPlatformAdmin
  );
  if (!memberCheck.allowed || !isSmsAuthorizedRole(memberCheck.role)) {
    return res.status(403).json({ error: 'Only School Administrators or Finance Officers may view SMS top-up history.' });
  }

  const { data, error } = await ctx.adminClient
    .from('sms_topups')
    .select('*')
    .eq('school_id', schoolId)
    .order('created_at', { ascending: false })
    .limit(25);

  if (error) {
    if (isMissingTableErr(error)) return res.json({ topups: [] });
    return res.status(500).json({ error: error.message });
  }

  return res.json({
    creditRatePercent: SMS_TOPUP_CREDIT_RATE_PERCENT,
    topups: (data || []).map((r) => {
      const breakdown = computeCreditedSmsUnits(Number(r.credits_purchased));
      return {
        id: r.id,
        schoolId: r.school_id,
        packageId: r.package_id,
        packageName: r.package_name,
        reference: r.reference,
        providerReference: r.provider_reference,
        method: r.method,
        creditsPurchased: breakdown.creditsPurchased,
        creditsCredited: breakdown.creditsCredited,
        platformRetainedUnits: breakdown.platformRetainedUnits,
        creditRatePercent: SMS_TOPUP_CREDIT_RATE_PERCENT,
        amountGhs: Number(r.amount_ghs),
        status: r.status,
        checkoutUrl: r.checkout_url,
        gatewayMessage: r.gateway_message,
        createdAt: r.created_at,
        verifiedAt: r.verified_at,
      };
    }),
  });
});

// Public Arkesel Webhook for Sender ID Approval / Rejection callbacks
app.post('/api/sms/sender-webhook', async (req, res) => {
  const ip = String(req.headers['cf-connecting-ip'] || req.ip || 'unknown');
  if (!checkRateLimit(`senderhook:${ip}`, 60, 60000)) {
    return res.status(429).json({ error: 'Rate limit exceeded.' });
  }
  const adminRes = getSupabaseAdminClient();
  if (!adminRes.ok || !adminRes.client) {
    return res.status(503).json({ error: 'Supabase admin client unavailable.' });
  }
  try {
    const payload = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const result = await handleArkeselSenderWebhook(adminRes.client, payload);
    return res.json({ received: true, ...result });
  } catch (err) {
    return res.status(500).json({ error: err instanceof Error ? err.message : 'Webhook processing failed.' });
  }
});

// Check Arkesel Sender ID registration & approval status
app.post('/api/sms/sender-status', async (req, res) => {
  const ctx = await authenticateBearer(req, res);
  if (!ctx) return;

  const { schoolId, senderId } = (req.body || {}) as { schoolId?: string; senderId?: string };
  if (!schoolId) {
    if (!ctx.isPlatformAdmin) {
      return res.status(403).json({ error: 'schoolId is required unless authenticated as CEO of EduGap.' });
    }
  } else {
    const memberRes = await verifySchoolMemberAccess(ctx.adminClient, schoolId, ctx.user.id, ctx.isPlatformAdmin);
    if (!memberRes.allowed || !isSmsAuthorizedRole(memberRes.role)) {
      return res.status(403).json({ error: 'School Administrator or Finance permissions required.' });
    }
  }

  const cleanSender = sanitizeSenderId(senderId);
  if (!cleanSender || cleanSender.replace(/\s+/g, '').length < 3) {
    return res.status(400).json({ error: 'Sender ID must be 3 to 11 alphanumeric characters.' });
  }

  const smsCreds = await resolvePlatformSmsCredentials(ctx.adminClient);
  if (!smsCreds.apiKey) {
    return res.status(412).json({
      configured: false,
      error: 'Platform Arkesel SMS API Key is not configured yet.',
    });
  }

  try {
    if (schoolId) {
      const syncRes = await syncAndAutoRegisterSchoolSenderId({
        adminClient: ctx.adminClient,
        schoolId,
        senderId: cleanSender,
        baseOrigin: getSafeBaseOrigin(req),
        autoRegister: false,
      });
      return res.json({
        configured: syncRes.configured,
        senderId: syncRes.senderId,
        registered: syncRes.registered,
        approved: syncRes.approved,
        newlyApproved: syncRes.newlyApproved,
        verificationStatus: syncRes.status,
        defaultSenderId: syncRes.defaultSenderId,
        message: syncRes.message,
      });
    }

    const st = await checkArkeselSenderStatus(smsCreds.apiKey, cleanSender);
    return res.status(st.httpStatus === 404 || st.ok ? 200 : st.httpStatus).json({
      configured: true,
      senderId: cleanSender,
      registered: st.registered,
      approved: st.approved,
      verificationStatus: st.verificationStatus,
      defaultSenderId: smsCreds.defaultSenderId,
      message: st.approved
        ? st.message
        : smsCreds.defaultSenderId
          ? `${st.message} SMS will automatically deliver via approved platform Sender ID "${smsCreds.defaultSenderId}" until "${cleanSender}" is approved.`
          : st.message,
    });
  } catch (err) {
    return res.status(502).json({
      configured: true,
      error: err instanceof Error ? err.message : 'Unable to check Arkesel Sender ID status.',
    });
  }
});

// Sync a school's Sender ID with Arkesel (auto-registers in background if missing, detects approval & notifies School Admin)
app.post('/api/sms/sender-sync', async (req, res) => {
  const ctx = await authenticateBearer(req, res);
  if (!ctx) return;

  const { schoolId, autoRegisterIfMissing } = (req.body || {}) as {
    schoolId?: string;
    autoRegisterIfMissing?: boolean;
  };
  if (!schoolId) {
    return res.status(400).json({ error: 'schoolId is required.' });
  }

  const memberRes = await verifySchoolMemberAccess(ctx.adminClient, schoolId, ctx.user.id, ctx.isPlatformAdmin);
  if (!memberRes.allowed || !isSmsAuthorizedRole(memberRes.role)) {
    return res.status(403).json({ error: 'School Administrator or Finance permissions required.' });
  }

  const syncRes = await syncAndAutoRegisterSchoolSenderId({
    adminClient: ctx.adminClient,
    schoolId,
    baseOrigin: getSafeBaseOrigin(req),
    autoRegister: autoRegisterIfMissing !== false,
  });
  return res.json(syncRes);
});

// Submit a school's custom Sender ID to Arkesel and queue on the CEO of EduGap Dashboard
app.post('/api/sms/sender-register', async (req, res) => {
  const ctx = await authenticateBearer(req, res);
  if (!ctx) return;

  const { schoolId, senderId, represents, authDocument } = (req.body || {}) as {
    schoolId?: string;
    senderId?: string;
    represents?: string;
    description?: string;
    authDocument?: SenderAuthDocumentInput;
  };
  if (!schoolId) {
    return res.status(400).json({ error: 'schoolId is required.' });
  }

  const allowed = await verifySchoolAdminAccess(ctx.adminClient, schoolId, ctx.user.id, ctx.isPlatformAdmin);
  if (!allowed) {
    return res.status(403).json({ error: 'Only School Administrators or the CEO of EduGap can register Sender IDs.' });
  }

  const validation = validateArkeselSenderId(senderId);
  if (!validation.valid) {
    return res.status(400).json({ error: validation.error || 'Sender ID must be 3 to 11 valid characters.' });
  }

  const docRes = validateSenderAuthDocument(authDocument);
  if (!docRes.ok) {
    return res.status(400).json({ error: docRes.error });
  }

  const representsLabel = sanitizeSenderRepresents(represents);

  const syncRes = await syncAndAutoRegisterSchoolSenderId({
    adminClient: ctx.adminClient,
    schoolId,
    senderId: validation.senderId,
    represents: representsLabel,
    authDoc: docRes.doc,
    requestedByEmail: ctx.user.email || '',
    isExplicitRequest: true,
    baseOrigin: getSafeBaseOrigin(req),
    autoRegister: true,
  });

  const queuedForCeo =
    syncRes.status === 'manual_required' || syncRes.status === 'pending' || syncRes.approved;

  return res.status(queuedForCeo ? 200 : 422).json({
    ok: queuedForCeo,
    queuedForCeo,
    ...syncRes,
  });
});

// Arkesel Bulk SMS dispatch endpoint (uses single Super Admin API key, enforces per-school SMS limit)
app.post('/api/sms/send', async (req, res) => {
  const ip = String(req.headers['cf-connecting-ip'] || req.ip || 'unknown');
  if (!checkRateLimit(`sms:${ip}`, 30, 60000)) {
    return res.status(429).json({ error: 'Rate limit exceeded. Try again shortly.' });
  }

  const { schoolId, senderId, recipients, message, messages, sandbox, applicationReference } = req.body as {
    schoolId?: string;
    senderId?: string;
    recipients?: string[];
    message?: string;
    messages?: { recipient: string; message: string }[];
    sandbox?: boolean;
    applicationReference?: string;
  };

  const adminRes = getSupabaseAdminClient();
  const smsCreds = await resolvePlatformSmsCredentials(adminRes.client);

  let effectiveSenderRaw = senderId || '';
  let schoolRowData: Record<string, unknown> | null = null;
  let schoolAdminCtx: Awaited<ReturnType<typeof authenticateBearer>> = null;

  if (schoolId) {
    schoolAdminCtx = await authenticateBearer(req, res);
    if (!schoolAdminCtx) return;

    const memberRes = await verifySchoolMemberAccess(
      schoolAdminCtx.adminClient,
      schoolId,
      schoolAdminCtx.user.id,
      schoolAdminCtx.isPlatformAdmin
    );
    if (!memberRes.allowed || !isSmsAuthorizedRole(memberRes.role)) {
      return res.status(403).json({ error: 'Only School Administrators or Finance Officers may dispatch school SMS.' });
    }

    const { data: sch } = await schoolAdminCtx.adminClient
      .from('schools')
      .select('id, data')
      .eq('id', schoolId)
      .maybeSingle();
    if (!sch) {
      return res.status(404).json({ error: 'School not found.' });
    }
    schoolRowData = (sch.data && typeof sch.data === 'object' ? sch.data : {}) as Record<string, unknown>;
    if (!effectiveSenderRaw && typeof schoolRowData.smsSenderId === 'string') {
      effectiveSenderRaw = schoolRowData.smsSenderId;
    }
  } else if (req.headers.authorization) {
    const ctx = await authenticateBearer(req, res);
    if (!ctx) return;
    if (!ctx.isPlatformAdmin) {
      return res.status(403).json({ error: 'Only the CEO of EduGap may send platform-level SMS without a schoolId.' });
    }
  } else {
    // Public onboarding receipt confirmation only when tied to a newly created school_applications reference
    const cleanRef = typeof applicationReference === 'string' ? applicationReference.trim().toUpperCase() : '';
    if (!cleanRef || !adminRes.ok || !adminRes.client || !Array.isArray(recipients) || recipients.length !== 1) {
      return res.status(401).json({ error: 'Authentication required to send SMS.' });
    }
    const { data: appRow } = await adminRes.client
      .from('school_applications')
      .select('id, created_at, data')
      .eq('reference_number', cleanRef)
      .maybeSingle();
    if (!appRow) {
      return res.status(403).json({ error: 'Valid application reference or authentication required.' });
    }
    const ageMs = Date.now() - new Date(String(appRow.created_at)).getTime();
    const appData = (appRow.data && typeof appRow.data === 'object' ? appRow.data : {}) as Record<string, unknown>;
    const allowedPhones = [String(appData.proposedAdminPhone || ''), String(appData.phone || '')]
      .map((p) => normalizeSmsPhone(p).slice(-9))
      .filter((p) => p.length >= 9);
    const targetSuffix = normalizeSmsPhone(String(recipients[0] || '')).slice(-9);
    if (!Number.isFinite(ageMs) || ageMs > 15 * 60 * 1000 || !allowedPhones.includes(targetSuffix)) {
      return res.status(403).json({ error: 'Application confirmation SMS window expired or recipient mismatch.' });
    }
  }

  const defaultEnvSender = smsCreds.defaultSenderId;
  const requestedSender =
    !effectiveSenderRaw || (effectiveSenderRaw.trim().toUpperCase() === 'EDUGAP' && defaultEnvSender)
      ? defaultEnvSender || effectiveSenderRaw || 'EDUGAP'
      : effectiveSenderRaw;
  const cleanSender = sanitizeSenderId(requestedSender);
  if (!cleanSender || cleanSender.length < 3) {
    return res.status(400).json({ error: 'Valid senderId is required (3 to 11 characters).' });
  }

  const dedupeKey = (phone: string) => {
    const digits = phone.replace(/[^0-9]/g, '');
    return digits.length > 9 ? digits.slice(-9) : digits;
  };

  const dispatchItems: { recipient: string; message: string }[] = [];
  if (Array.isArray(messages) && messages.length > 0) {
    const seen = new Set<string>();
    for (const item of messages) {
      const phone = normalizeSmsPhone(item.recipient);
      const text = String(item.message || '').trim().slice(0, 918);
      const key = dedupeKey(phone);
      if (phone.length >= 9 && phone.length <= 16 && text && key && !seen.has(key)) {
        seen.add(key);
        dispatchItems.push({ recipient: phone, message: text });
      }
    }
  } else if (Array.isArray(recipients) && recipients.length > 0 && message?.trim()) {
    const seen = new Set<string>();
    const cleanText = message.trim().slice(0, 918);
    for (const rawPhone of recipients) {
      const phone = normalizeSmsPhone(rawPhone);
      const key = dedupeKey(phone);
      if (phone.length >= 9 && phone.length <= 16 && key && !seen.has(key)) {
        seen.add(key);
        dispatchItems.push({ recipient: phone, message: cleanText });
      }
    }
  }

  if (dispatchItems.length === 0) {
    return res.status(400).json({ error: 'Valid phone recipients (e.g. 0244123456 or +233244123456) and message content are required.' });
  }

  const neededCredits = dispatchItems.reduce(
    (sum, item) => sum + Math.max(1, Math.ceil(item.message.length / 160)),
    0
  );

  // Enforce per-school SMS credit limit & Arkesel link activation before hitting Arkesel
  if (schoolId && schoolRowData && schoolAdminCtx) {
    const currentCredits = Math.max(0, Number(schoolRowData.smsCredits ?? 0));
    const currentLimit = Math.max(0, Number(schoolRowData.smsLimit ?? 100));
    const effectiveRemaining = Math.min(currentCredits, currentLimit);
    const linkDeactivated =
      schoolRowData.smsEnabled === false || schoolRowData.smsArkeselActive === false;

    if (effectiveRemaining <= 0) {
      if (!linkDeactivated) {
        const nowIso = new Date().toISOString();
        await schoolAdminCtx.adminClient
          .from('schools')
          .update({
            data: {
              ...schoolRowData,
              smsCredits: currentCredits,
              smsLimit: currentLimit,
              smsEnabled: false,
              smsArkeselActive: false,
              smsDeactivatedAt: nowIso,
              smsDeactivatedReason: 'SMS limit exhausted. Buy SMS credits to reactivate Arkesel.',
              updatedAt: nowIso,
            },
            updated_at: nowIso,
          })
          .eq('id', schoolId)
          .then(() => null, () => null);
      }
      return res.status(402).json({
        configured: Boolean(smsCreds.apiKey),
        code: 'SMS_LIMIT_REACHED',
        arkeselDeactivated: true,
        arkeselActive: false,
        smsEnabled: false,
        error:
          'Your SMS package limit is finished and your link to Arkesel has been deactivated. Please buy SMS credit to reactivate Arkesel and continue sending SMS.',
        remainingCredits: 0,
        neededCredits,
        smsLimit: currentLimit,
      });
    }

    if (linkDeactivated) {
      return res.status(402).json({
        configured: Boolean(smsCreds.apiKey),
        code: 'SMS_LIMIT_REACHED',
        arkeselDeactivated: true,
        arkeselActive: false,
        smsEnabled: false,
        error:
          'Your school link to Arkesel is currently deactivated. Please buy SMS credit or contact the CEO of EduGap to reactivate SMS sending.',
        remainingCredits: currentCredits,
        neededCredits,
        smsLimit: currentLimit,
      });
    }

    if (effectiveRemaining < neededCredits) {
      return res.status(402).json({
        configured: Boolean(smsCreds.apiKey),
        code: 'SMS_LIMIT_REACHED',
        arkeselDeactivated: false,
        arkeselActive: true,
        smsEnabled: true,
        error: `Insufficient SMS credits (${effectiveRemaining} remaining in your SMS limit, ${neededCredits} needed). Buy SMS credit before sending this campaign.`,
        remainingCredits: currentCredits,
        neededCredits,
        smsLimit: currentLimit,
      });
    }
  }

  const apiKey = smsCreds.apiKey;
  if (!apiKey) {
    return res.status(412).json({
      configured: false,
      missingEnv: ['ARKESEL_API_KEY'],
      error: 'Platform Arkesel SMS API Key is not configured yet. Ask the CEO of EduGap to configure it in Gateways.',
    });
  }

  const useSandbox = typeof sandbox === 'boolean' ? sandbox : smsCreds.sandbox;
  const fallbackSender = defaultEnvSender
    ? String(defaultEnvSender).replace(/[^a-zA-Z0-9 ]/g, '').trim().slice(0, 11)
    : '';

  const dispatchBatchToArkesel = async (senderToUse: string, msgText: string, phoneList: string[]) => {
    const bodyPayload: Record<string, unknown> = {
      sender: senderToUse,
      message: msgText,
      recipients: phoneList,
    };
    if (useSandbox) {
      bodyPayload.sandbox = true;
    }

    const response = await fetch('https://sms.arkesel.com/api/v2/sms/send', {
      method: 'POST',
      headers: {
        'api-key': apiKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(bodyPayload),
    });
    const rawText = await response.text();
    const data = parseSafeJson(rawText);
    const apiStatus = String(data.status || '').toLowerCase();
    return {
      ok: response.ok && apiStatus !== 'error' && apiStatus !== 'fail',
      httpStatus: response.status,
      data,
    };
  };

  try {
    const groupedByText = new Map<string, string[]>();
    for (const item of dispatchItems) {
      const list = groupedByText.get(item.message) || [];
      list.push(item.recipient);
      groupedByText.set(item.message, list);
    }

    let activeSender = cleanSender;
    let fallbackApplied = false;
    const gatewayResponses: unknown[] = [];

    for (const [msgText, phoneList] of groupedByText.entries()) {
      let attempt = await dispatchBatchToArkesel(activeSender, msgText, phoneList);

      if (!attempt.ok) {
        const baseErr = String(attempt.data.message || attempt.data.error || 'Arkesel API rejected SMS request.');
        const isSenderErr =
          baseErr.toLowerCase().includes('sender') ||
          baseErr.toLowerCase().includes('not registered') ||
          baseErr.toLowerCase().includes('unapproved');

        if (
          isSenderErr &&
          !fallbackApplied &&
          fallbackSender &&
          fallbackSender.replace(/\s+/g, '').length >= 3 &&
          activeSender.toUpperCase() !== fallbackSender.toUpperCase()
        ) {
          const retry = await dispatchBatchToArkesel(fallbackSender, msgText, phoneList);
          if (retry.ok) {
            activeSender = fallbackSender;
            fallbackApplied = true;
            attempt = retry;
          } else {
            attempt = retry;
          }
        }

        if (!attempt.ok) {
          const finalErr = String(attempt.data.message || attempt.data.error || baseErr);
          const senderHint = finalErr.toLowerCase().includes('sender')
            ? ` (Ensure "${activeSender}" is registered & approved in Arkesel under Sender IDs.)`
            : '';
          return res.status(attempt.httpStatus >= 400 ? attempt.httpStatus : 422).json({
            configured: true,
            error: `${finalErr}${senderHint}`,
            details: attempt.data,
          });
        }
      }

      gatewayResponses.push(attempt.data);
    }

    let remainingCredits: number | undefined;
    let smsLimit: number | undefined;
    let arkeselActive: boolean | undefined;

    if (schoolId && schoolRowData && schoolAdminCtx) {
      const currentCredits = Math.max(0, Number(schoolRowData.smsCredits ?? 0));
      const currentLimit = Math.max(0, Number(schoolRowData.smsLimit ?? 100));
      remainingCredits = Math.max(0, currentCredits - neededCredits);
      smsLimit = Math.max(0, currentLimit - neededCredits);
      const depleted = remainingCredits <= 0 || smsLimit <= 0;
      arkeselActive = !depleted;
      const nextUsed = Math.max(0, Number(schoolRowData.smsTotalUsed ?? 0)) + neededCredits;
      const nowIso = new Date().toISOString();
      const customApprovedNow =
        !useSandbox &&
        !fallbackApplied &&
        activeSender.toUpperCase() === cleanSender.toUpperCase() &&
        (!fallbackSender || activeSender.toUpperCase() !== fallbackSender.toUpperCase());

      await schoolAdminCtx.adminClient
        .from('schools')
        .update({
          data: {
            ...schoolRowData,
            smsCredits: remainingCredits,
            smsLimit,
            smsTotalUsed: nextUsed,
            smsEnabled: !depleted,
            smsArkeselActive: !depleted,
            ...(depleted
              ? {
                  smsDeactivatedAt: nowIso,
                  smsDeactivatedReason: 'SMS limit exhausted. Buy SMS credits to reactivate Arkesel.',
                }
              : {}),
            ...(customApprovedNow && schoolRowData.smsSenderStatus !== 'approved'
              ? {
                  smsSenderStatus: 'approved',
                  smsSenderApprovedName: activeSender,
                  smsSenderApprovedAt: nowIso,
                  smsSenderApprovalAck: false,
                  smsSenderMessage: `"${activeSender}" is approved and delivering live SMS on Arkesel.`,
                }
              : {}),
            updatedAt: nowIso,
          },
          updated_at: nowIso,
        })
        .eq('id', schoolId);

      if (customApprovedNow && schoolRowData.smsSenderStatus !== 'approved') {
        const approveNotifId = `not_${crypto.randomBytes(6).toString('hex')}`;
        await schoolAdminCtx.adminClient
          .from('notifications')
          .insert({
            id: approveNotifId,
            school_id: schoolId,
            data: {
              id: approveNotifId,
              schoolId,
              category: 'System',
              title: `SMS Sender ID Approved: ${activeSender}`,
              body: `Arkesel has approved "${activeSender}" on the platform account. Your school SMS messages are now being delivered under "${activeSender}".`,
              read: false,
              createdAt: nowIso,
            },
          })
          .then(() => null, () => null);
      }

      if (depleted) {
        const emptyNotifId = `not_${crypto.randomBytes(6).toString('hex')}`;
        await schoolAdminCtx.adminClient
          .from('notifications')
          .insert({
            id: emptyNotifId,
            school_id: schoolId,
            data: {
              id: emptyNotifId,
              schoolId,
              category: 'System',
              title: 'SMS Limit Finished — Arkesel Link Deactivated',
              body: `Your school has used all SMS credits and limit (0 remaining). Your link to Arkesel has been deactivated. Please buy SMS credit from the Bulk SMS or Settings page to reactivate SMS sending. Note: ${SMS_TOPUP_CREDIT_RATE_PERCENT}% of purchased units are credited to your account.`,
              read: false,
              createdAt: nowIso,
            },
          })
          .then(() => null, () => null);
      }
    }

    return res.json({
      configured: true,
      sandbox: useSandbox,
      status: 'delivered',
      dispatchedCount: dispatchItems.length,
      creditsUsed: neededCredits,
      remainingCredits,
      smsLimit,
      arkeselActive,
      smsEnabled: arkeselActive,
      requestedSenderId: cleanSender,
      senderIdUsed: activeSender,
      fallbackApplied,
      notice: fallbackApplied
        ? `Custom Sender ID "${cleanSender}" is not yet approved on Arkesel, so SMS was delivered using the platform's approved Sender ID "${activeSender}".`
        : arkeselActive === false
          ? 'This send used your remaining SMS balance. Your Arkesel link is now deactivated — buy SMS credit to send again.'
          : undefined,
      gatewayResponse: gatewayResponses,
    });
  } catch (err) {
    return res.status(502).json({
      configured: true,
      error: err instanceof Error ? err.message : 'Failed to reach Arkesel SMS gateway',
    });
  }
});

// Payment Gateway Initiation (School fee collection uses School Admin's keys; platform billing uses Super Admin's keys)
app.post('/api/payments/initiate', async (req, res) => {
  const ip = String(req.headers['cf-connecting-ip'] || req.ip || 'unknown');
  if (!checkRateLimit(`pay:${ip}`, 30, 60000)) {
    return res.status(429).json({ error: 'Too many payment requests.' });
  }

  const {
    schoolId,
    studentId,
    context,
    method,
    amount,
    currency,
    email,
    phone,
    reference,
    schoolCode,
    description,
    hubtelPosId,
  } = req.body as {
    schoolId?: string;
    studentId?: string;
    context?: 'school_fees' | 'platform_billing';
    method?: string;
    amount?: number;
    currency?: string;
    email?: string;
    phone?: string;
    reference?: string;
    schoolCode?: string;
    description?: string;
    hubtelPosId?: string;
  };

  if (!method || !amount || !Number.isFinite(Number(amount)) || Number(amount) <= 0 || !reference) {
    return res.status(400).json({ error: 'method, positive amount, and unique reference are required.' });
  }

  const effectiveContext: 'school_fees' | 'platform_billing' =
    context === 'platform_billing' ? 'platform_billing' : schoolId ? 'school_fees' : 'platform_billing';

  let adminClient: ReturnType<typeof getSupabaseAdminClient>['client'];
  if (effectiveContext === 'school_fees') {
    if (!schoolId) {
      return res.status(400).json({ error: 'schoolId is required for school fee payments.' });
    }
    const ctx = await authenticateBearer(req, res);
    if (!ctx) return;
    const memberCheck = await verifySchoolMemberAccess(
      ctx.adminClient,
      schoolId,
      ctx.user.id,
      ctx.isPlatformAdmin
    );
    if (!memberCheck.allowed) {
      return res.status(403).json({ error: 'Active school membership is required to initiate fee payments.' });
    }
    const roleStr = String(memberCheck.role || '');
    if (FEE_FINANCE_ROLES.has(roleStr)) {
      // School admins and finance officers can initiate fee collection for students in this school
    } else if (roleStr === 'Parent' || roleStr === 'Student') {
      const targetStudentId = typeof studentId === 'string' ? studentId.trim() : '';
      const linked = memberCheck.linkedStudentIds || [];
      if (!targetStudentId || !linked.includes(targetStudentId)) {
        return res.status(403).json({ error: 'Parents and Students may only initiate fee payments for their own linked student record.' });
      }
    } else {
      return res.status(403).json({ error: 'Only School Administrators, Finance staff, or linked fee payers may initiate school fee payments.' });
    }
    adminClient = ctx.adminClient;
  } else {
    adminClient = getSupabaseAdminClient().client;
  }

  const cleanRef = String(reference).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
  if (!cleanRef) {
    return res.status(400).json({ error: 'Valid alphanumeric transaction reference is required.' });
  }

  try {
    const creds = await resolvePaymentGatewayCredentials({
      context: effectiveContext,
      schoolId,
      adminClient,
      fallbackHubtelPosId: hubtelPosId,
    });

    const result = await initiateGatewayPayment({
      creds,
      method,
      amount: Number(amount),
      currency: currency || 'GHS',
      email,
      phone,
      reference: cleanRef,
      schoolCode,
      description: description || `School Fee Payment (${schoolCode || 'EDUGAP'})`,
      baseOrigin: getSafeBaseOrigin(req),
      missingPrefix:
        effectiveContext === 'school_fees'
          ? 'School Administrator must configure this payment gateway in Settings'
          : 'Platform payment gateway is not configured',
    });
    return res.status(result.httpStatus).json(result.body);
  } catch (err) {
    return res.status(502).json({ error: err instanceof Error ? err.message : 'Payment gateway unreachable' });
  }
});

// Server-side Payment Verification (Paystack, Hubtel, MTN Mobile Money)
app.post('/api/payments/verify', async (req, res) => {
  const ip = String(req.headers['cf-connecting-ip'] || req.ip || 'unknown');
  if (!checkRateLimit(`verify:${ip}`, 45, 60000)) {
    return res.status(429).json({ error: 'Too many verification requests.' });
  }

  const { schoolId, studentId, context, method, reference, providerReference, hubtelPosId } = req.body as {
    schoolId?: string;
    studentId?: string;
    context?: 'school_fees' | 'platform_billing';
    method?: string;
    reference?: string;
    providerReference?: string;
    hubtelPosId?: string;
  };

  if (!method || !reference) {
    return res.status(400).json({ error: 'method and reference are required.' });
  }

  const effectiveContext: 'school_fees' | 'platform_billing' =
    context === 'platform_billing' ? 'platform_billing' : schoolId ? 'school_fees' : 'platform_billing';

  let adminClient: ReturnType<typeof getSupabaseAdminClient>['client'];
  if (effectiveContext === 'school_fees') {
    if (!schoolId) {
      return res.status(400).json({ error: 'schoolId is required for school fee payment verification.' });
    }
    const ctx = await authenticateBearer(req, res);
    if (!ctx) return;
    const memberCheck = await verifySchoolMemberAccess(
      ctx.adminClient,
      schoolId,
      ctx.user.id,
      ctx.isPlatformAdmin
    );
    if (!memberCheck.allowed) {
      return res.status(403).json({ error: 'Active school membership is required to verify school fee payments.' });
    }
    const roleStr = String(memberCheck.role || '');
    if (FEE_FINANCE_ROLES.has(roleStr)) {
      // School admins and finance officers can verify fee transactions for this school
    } else if (roleStr === 'Parent' || roleStr === 'Student') {
      let targetStudentId = typeof studentId === 'string' ? studentId.trim() : '';
      if (!targetStudentId && ctx.adminClient) {
        const { data: payRow } = await ctx.adminClient
          .from('payments')
          .select('student_id')
          .eq('school_id', schoolId)
          .eq('reference', reference)
          .maybeSingle();
        if (payRow?.student_id) targetStudentId = String(payRow.student_id);
      }
      const linked = memberCheck.linkedStudentIds || [];
      if (!targetStudentId || !linked.includes(targetStudentId)) {
        return res.status(403).json({ error: 'Parents and Students may only verify fee payments for their own linked student record.' });
      }
    } else {
      return res.status(403).json({ error: 'Only School Administrators, Finance staff, or linked fee payers may verify school fee payments.' });
    }
    adminClient = ctx.adminClient;
  } else {
    adminClient = getSupabaseAdminClient().client;
  }

  try {
    const creds = await resolvePaymentGatewayCredentials({
      context: effectiveContext,
      schoolId,
      adminClient,
      fallbackHubtelPosId: hubtelPosId,
    });
    const result = await verifyGatewayPayment({
      creds,
      method,
      reference,
      providerReference,
    });
    if (
      effectiveContext === 'school_fees' &&
      schoolId &&
      adminClient &&
      (result.body.verified ||
        result.body.transactionStatus === 'verified' ||
        result.body.transactionStatus === 'failed')
    ) {
      const settlement = await settleSchoolFeePaymentOnServer({
        adminClient,
        schoolId,
        reference,
        providerReference,
        nextStatus:
          result.body.verified || result.body.transactionStatus === 'verified'
            ? 'verified'
            : 'failed',
        gatewayMessage: result.body.gatewayMessage,
      });
      return res.status(result.httpStatus).json({
        ...result.body,
        settledOnServer: settlement.settledNow,
        ...(settlement.payment ? { payment: settlement.payment } : {}),
        ...(settlement.invoice ? { invoice: settlement.invoice } : {}),
      });
    }
    return res.status(result.httpStatus).json(result.body);
  } catch (err) {
    return res.status(502).json({ error: err instanceof Error ? err.message : 'Payment verification failed' });
  }
});

// Paystack Webhook Signature Verification (supports optional ?schoolId=... for school-scoped fee webhooks)
app.post('/api/payments/webhook', async (req, res) => {
  const schoolId = typeof req.query.schoolId === 'string' ? req.query.schoolId.trim() : '';
  const adminRes = getSupabaseAdminClient();
  const creds = await resolvePaymentGatewayCredentials({
    context: schoolId ? 'school_fees' : 'platform_billing',
    schoolId: schoolId || undefined,
    adminClient: adminRes.client,
  });
  const secret = creds.paystackSecretKey;
  if (!secret) {
    return res.status(412).json({ error: 'Webhook secret not configured.' });
  }
  const signature = req.headers['x-paystack-signature'];
  const rawPayload = (req as RawBodyRequest).rawBody ?? JSON.stringify(req.body);
  const hash = crypto.createHmac('sha512', secret).update(rawPayload).digest('hex');
  if (typeof signature !== 'string') {
    return res.status(401).json({ error: 'Invalid webhook signature.' });
  }
  const sigBuf = Buffer.from(signature, 'utf8');
  const hashBuf = Buffer.from(hash, 'utf8');
  if (sigBuf.length !== hashBuf.length || !crypto.timingSafeEqual(sigBuf, hashBuf)) {
    return res.status(401).json({ error: 'Invalid webhook signature.' });
  }
  const event = typeof req.body?.event === 'string' ? req.body.event : 'unknown';
  const ref = typeof req.body?.data?.reference === 'string' ? req.body.data.reference : undefined;
  return res.json({ received: true, verifiedSignature: true, event, reference: ref });
});

// Hubtel Callback Webhook Receiver
app.post('/api/payments/hubtel-callback', (req, res) => {
  const clientRef = typeof req.body?.Data?.ClientReference === 'string'
    ? req.body.Data.ClientReference
    : typeof req.body?.data?.clientReference === 'string'
      ? req.body.data.clientReference
      : undefined;
  if (!clientRef) {
    return res.status(400).json({ error: 'Missing ClientReference in Hubtel callback payload.' });
  }
  return res.json({ received: true, reference: clientRef });
});

// MTN MoMo Async Callback Receiver
app.post('/api/payments/momo-callback', (req, res) => {
  const externalId = typeof req.body?.externalId === 'string' ? req.body.externalId : undefined;
  const status = typeof req.body?.status === 'string' ? req.body.status : undefined;
  return res.json({ received: true, externalId, status });
});

// Explicit JSON 404 & error handlers for /api/* so API callers never receive SPA HTML or empty responses
app.all(['/api', '/api/*'], (req, res) => {
  res.status(404).json({
    error: `API route not found: ${req.method} ${req.originalUrl}`,
    code: 'API_ROUTE_NOT_FOUND',
  });
});

app.use((err: unknown, req: express.Request, res: express.Response, next: express.NextFunction) => {
  if (!req.path.startsWith('/api')) {
    return next(err);
  }
  const status =
    err && typeof err === 'object' && 'status' in err && Number.isInteger((err as { status?: unknown }).status)
      ? Number((err as { status: number }).status)
      : 500;
  const message =
    err instanceof SyntaxError && status === 400
      ? 'Invalid JSON request payload.'
      : err instanceof Error
        ? err.message
        : 'Internal server error.';
  return res.status(status).json({ error: message });
});

  return app;
}
