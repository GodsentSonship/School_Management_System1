import crypto from 'crypto';
import dotenv from 'dotenv';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { registerSupabaseRoutes } from './server/supabaseRoutes';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = Number(process.env.PORT) || 3000;

interface RawBodyRequest extends express.Request {
  rawBody?: Buffer;
}

app.use(
  express.json({
    limit: '2mb',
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
  if (cleaned.startsWith('+')) return cleaned;
  if (cleaned.startsWith('00') && cleaned.length > 10) return `+${cleaned.slice(2)}`;
  // Normalize Ghana 10-digit local format (e.g. 0244123456 -> +233244123456)
  if (cleaned.startsWith('0') && cleaned.length === 10) return `+233${cleaned.slice(1)}`;
  if (cleaned.startsWith('233') && cleaned.length === 12) return `+${cleaned}`;
  return cleaned;
}

function normalizeMomoMsisdn(raw: string): string {
  const digits = String(raw || '').replace(/[^0-9]/g, '');
  if (!digits) return '';
  if (digits.startsWith('00') && digits.length > 10) return digits.slice(2);
  if (digits.startsWith('0') && digits.length === 10) return `233${digits.slice(1)}`;
  return digits;
}

function getMtnMomoConfig() {
  const subKey = process.env.MTN_MOMO_SUBSCRIPTION_KEY || '';
  const apiUser = process.env.MTN_MOMO_API_USER || '';
  const apiKey = process.env.MTN_MOMO_API_KEY || '';
  const environment = (process.env.MTN_MOMO_ENVIRONMENT || 'sandbox').trim() || 'sandbox';
  const isSandbox = environment === 'sandbox';
  const baseUrl = isSandbox
    ? 'https://sandbox.momodeveloper.mtn.com'
    : 'https://proxy.momoapi.mtn.com';
  return { subKey, apiUser, apiKey, environment, isSandbox, baseUrl };
}

async function fetchMtnMomoAccessToken(): Promise<{
  ok: boolean;
  accessToken?: string;
  error?: string;
  statusCode?: number;
}> {
  const { subKey, apiUser, apiKey, baseUrl } = getMtnMomoConfig();
  if (!subKey || !apiUser || !apiKey) {
    return {
      ok: false,
      statusCode: 412,
      error: 'MTN Mobile Money requires MTN_MOMO_SUBSCRIPTION_KEY, MTN_MOMO_API_USER, and MTN_MOMO_API_KEY.',
    };
  }
  const basicAuth = Buffer.from(`${apiUser}:${apiKey}`).toString('base64');
  const res = await fetch(`${baseUrl}/collection/token/`, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${basicAuth}`,
      'Ocp-Apim-Subscription-Key': subKey,
    },
  });
  const text = await res.text();
  let data: Record<string, unknown> = {};
  try {
    data = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  } catch {
    data = { raw: text };
  }
  if (!res.ok || typeof data.access_token !== 'string') {
    return {
      ok: false,
      statusCode: res.status || 502,
      error: String(data.message || data.error || 'Failed to obtain MTN MoMo access token.'),
    };
  }
  return { ok: true, accessToken: data.access_token };
}

// Health check
app.get('/api/health', (_req, res) => {
  res.json({ ok: true, service: 'edugap-api', timestamp: new Date().toISOString() });
});

registerSupabaseRoutes(app, checkRateLimit);

// Safe gateway configuration check (never exposes actual secrets)
app.get('/api/integrations/status', (_req, res) => {
  const paystackKey = process.env.PAYSTACK_SECRET_KEY || '';
  const paystackMode = !paystackKey
    ? 'unconfigured'
    : paystackKey.startsWith('sk_test_')
      ? 'sandbox'
      : paystackKey.startsWith('sk_live_')
        ? 'live'
        : 'configured';
  const momo = getMtnMomoConfig();

  res.json({
    arkesel: Boolean(process.env.ARKESEL_API_KEY),
    paystack: Boolean(paystackKey),
    hubtel: Boolean(process.env.HUBTEL_CLIENT_ID && process.env.HUBTEL_CLIENT_SECRET),
    mtnMomo: Boolean(momo.subKey && momo.apiUser && momo.apiKey),
    modes: {
      arkeselSandbox: process.env.ARKESEL_SANDBOX === 'true',
      paystackMode,
      hubtelPosEnvConfigured: Boolean(process.env.HUBTEL_POS_SALES_ID),
      mtnMomoEnvironment: momo.environment,
    },
  });
});

// Safe server-side credential authentication probe (no messages sent, no charges created)
app.post('/api/integrations/test', async (req, res) => {
  const ip = req.ip || 'unknown';
  if (!checkRateLimit(`test:${ip}`, 15, 60000)) {
    return res.status(429).json({ error: 'Rate limit exceeded. Try again shortly.' });
  }

  const { gateway } = req.body as { gateway?: 'arkesel' | 'paystack' | 'hubtel' | 'mtnMomo' };

  if (gateway === 'arkesel') {
    const apiKey = process.env.ARKESEL_API_KEY;
    if (!apiKey) {
      return res.status(412).json({
        configured: false,
        ok: false,
        missingEnv: ['ARKESEL_API_KEY'],
        error: 'ARKESEL_API_KEY is not configured in server environment variables.',
      });
    }
    try {
      const response = await fetch('https://sms.arkesel.com/api/v2/clients/balance-details', {
        headers: { 'api-key': apiKey },
      });
      const data = (await response.json()) as Record<string, unknown>;
      return res.status(response.ok ? 200 : response.status).json({
        configured: true,
        ok: response.ok,
        gateway: 'arkesel',
        sandbox: process.env.ARKESEL_SANDBOX === 'true',
        details: response.ok ? { status: data.status, data: data.data } : data,
      });
    } catch (err) {
      return res.status(502).json({ configured: true, ok: false, error: err instanceof Error ? err.message : 'Arkesel unreachable' });
    }
  }

  if (gateway === 'paystack') {
    const secret = process.env.PAYSTACK_SECRET_KEY;
    if (!secret) {
      return res.status(412).json({
        configured: false,
        ok: false,
        missingEnv: ['PAYSTACK_SECRET_KEY'],
        error: 'PAYSTACK_SECRET_KEY is not configured in server environment variables.',
      });
    }
    try {
      const response = await fetch('https://api.paystack.co/transaction/totals', {
        headers: { Authorization: `Bearer ${secret}` },
      });
      const data = (await response.json()) as Record<string, unknown>;
      return res.status(response.ok ? 200 : response.status).json({
        configured: true,
        ok: response.ok && Boolean(data.status),
        gateway: 'paystack',
        mode: secret.startsWith('sk_test_') ? 'sandbox' : 'live',
        details: { status: data.status, message: data.message },
      });
    } catch (err) {
      return res.status(502).json({ configured: true, ok: false, error: err instanceof Error ? err.message : 'Paystack unreachable' });
    }
  }

  if (gateway === 'hubtel') {
    const clientId = process.env.HUBTEL_CLIENT_ID;
    const clientSecret = process.env.HUBTEL_CLIENT_SECRET;
    if (!clientId || !clientSecret) {
      return res.status(412).json({
        configured: false,
        ok: false,
        missingEnv: ['HUBTEL_CLIENT_ID', 'HUBTEL_CLIENT_SECRET'],
        error: 'HUBTEL_CLIENT_ID and HUBTEL_CLIENT_SECRET are required.',
      });
    }
    return res.json({
      configured: true,
      ok: true,
      gateway: 'hubtel',
      details: {
        message: 'Hubtel credentials present. Note: Hubtel live API requires whitelisted server IP and a valid Merchant POS Sales ID.',
        posSalesIdEnvSet: Boolean(process.env.HUBTEL_POS_SALES_ID),
      },
    });
  }

  if (gateway === 'mtnMomo') {
    const momo = getMtnMomoConfig();
    if (!momo.subKey || !momo.apiUser || !momo.apiKey) {
      return res.status(412).json({
        configured: false,
        ok: false,
        missingEnv: ['MTN_MOMO_SUBSCRIPTION_KEY', 'MTN_MOMO_API_USER', 'MTN_MOMO_API_KEY'],
        error: 'MTN MoMo Collection credentials are not configured.',
      });
    }
    try {
      const tokenRes = await fetchMtnMomoAccessToken();
      return res.status(tokenRes.ok ? 200 : tokenRes.statusCode || 502).json({
        configured: true,
        ok: tokenRes.ok,
        gateway: 'mtnMomo',
        environment: momo.environment,
        details: tokenRes.ok ? { message: 'OAuth Collection token retrieved successfully.' } : { error: tokenRes.error },
      });
    } catch (err) {
      return res.status(502).json({ configured: true, ok: false, error: err instanceof Error ? err.message : 'MTN MoMo unreachable' });
    }
  }

  return res.status(400).json({ error: 'Specify gateway: arkesel | paystack | hubtel | mtnMomo' });
});

// Arkesel SMS Balance check
app.get('/api/sms/balance', async (_req, res) => {
  const apiKey = process.env.ARKESEL_API_KEY;
  if (!apiKey) {
    return res.status(412).json({
      configured: false,
      missingEnv: ['ARKESEL_API_KEY'],
      error: 'Arkesel SMS gateway requires ARKESEL_API_KEY in server environment secrets.',
    });
  }
  try {
    const response = await fetch('https://sms.arkesel.com/api/v2/clients/balance-details', {
      headers: { 'api-key': apiKey },
    });
    const data = (await response.json()) as Record<string, unknown>;
    return res.status(response.ok ? 200 : response.status).json({
      configured: true,
      sandbox: process.env.ARKESEL_SANDBOX === 'true',
      balance: data.data || data,
    });
  } catch (err) {
    return res.status(502).json({
      configured: true,
      error: err instanceof Error ? err.message : 'Failed to fetch Arkesel balance',
    });
  }
});

// Arkesel Bulk SMS dispatch endpoint (supports uniform or personalized deduplicated messages + free sandbox mode)
app.post('/api/sms/send', async (req, res) => {
  const ip = req.ip || 'unknown';
  if (!checkRateLimit(`sms:${ip}`, 30, 60000)) {
    return res.status(429).json({ error: 'Rate limit exceeded. Try again shortly.' });
  }

  const { senderId, recipients, message, messages, sandbox } = req.body as {
    senderId?: string;
    recipients?: string[];
    message?: string;
    messages?: { recipient: string; message: string }[];
    sandbox?: boolean;
  };

  const cleanSender = String(senderId || '').replace(/[^a-zA-Z0-9 ]/g, '').trim().slice(0, 11);
  if (!cleanSender) {
    return res.status(400).json({ error: 'Valid senderId is required (max 11 alphanumeric characters).' });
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
    return res.status(400).json({ error: 'Valid phone recipients and message content are required.' });
  }

  const apiKey = process.env.ARKESEL_API_KEY;
  if (!apiKey) {
    return res.status(412).json({
      configured: false,
      missingEnv: ['ARKESEL_API_KEY'],
      error: 'Arkesel SMS gateway requires ARKESEL_API_KEY in server environment secrets.',
    });
  }

  const useSandbox = typeof sandbox === 'boolean' ? sandbox : process.env.ARKESEL_SANDBOX === 'true';

  try {
    // Group identical messages into single Arkesel API calls while preserving unique per-parent texts
    const groupedByText = new Map<string, string[]>();
    for (const item of dispatchItems) {
      const list = groupedByText.get(item.message) || [];
      list.push(item.recipient);
      groupedByText.set(item.message, list);
    }

    const gatewayResponses: unknown[] = [];
    for (const [msgText, phoneList] of groupedByText.entries()) {
      const bodyPayload: Record<string, unknown> = {
        sender: cleanSender,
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
      const data = (await response.json()) as Record<string, unknown>;
      if (!response.ok) {
        return res.status(response.status).json({
          configured: true,
          error: String(data.message || 'Arkesel API rejected request'),
          details: data,
        });
      }
      gatewayResponses.push(data);
    }

    return res.json({
      configured: true,
      sandbox: useSandbox,
      status: 'delivered',
      dispatchedCount: dispatchItems.length,
      gatewayResponse: gatewayResponses,
    });
  } catch (err) {
    return res.status(502).json({
      configured: true,
      error: err instanceof Error ? err.message : 'Failed to reach Arkesel SMS gateway',
    });
  }
});

// Payment Gateway Initiation (Paystack / Hubtel / MTN Mobile Money)
app.post('/api/payments/initiate', async (req, res) => {
  const ip = req.ip || 'unknown';
  if (!checkRateLimit(`pay:${ip}`, 30, 60000)) {
    return res.status(429).json({ error: 'Too many payment requests.' });
  }

  const {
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

  const numericAmount = Number(amount);
  const cleanRef = String(reference).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
  if (!cleanRef) {
    return res.status(400).json({ error: 'Valid alphanumeric transaction reference is required.' });
  }
  const baseOrigin = getSafeBaseOrigin(req);

  // Paystack (supports Card + Mobile Money networks including MTN, Telecel Cash, AT Money via hosted checkout)
  if (method === 'Paystack' || method === 'Telecel Cash' || method === 'AT Money') {
    const secret = process.env.PAYSTACK_SECRET_KEY;
    if (!secret) {
      return res.status(412).json({
        configured: false,
        missingEnv: ['PAYSTACK_SECRET_KEY'],
        error: `${method} online checkout requires PAYSTACK_SECRET_KEY in server environment secrets.`,
      });
    }
    try {
      const channels =
        method === 'Telecel Cash' || method === 'AT Money'
          ? ['mobile_money']
          : ['card', 'mobile_money', 'bank', 'bank_transfer'];

      const response = await fetch('https://api.paystack.co/transaction/initialize', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${secret}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          email: email && email.includes('@') ? email : 'billing@edugap.app',
          amount: Math.round(numericAmount * 100),
          currency: (currency || 'GHS').toUpperCase(),
          reference: cleanRef,
          channels,
          callback_url: `${baseOrigin}/?payment_ref=${encodeURIComponent(cleanRef)}&gateway=Paystack`,
          metadata: {
            schoolCode,
            phone,
            selectedMethod: method,
          },
        }),
      });
      const payload = (await response.json()) as {
        status?: boolean;
        message?: string;
        data?: { authorization_url?: string; access_code?: string; reference?: string };
      };
      if (!response.ok || !payload.status) {
        return res.status(response.ok ? 400 : response.status).json({
          configured: true,
          gateway: method,
          error: payload.message || 'Paystack rejected payment initialization.',
          payload,
        });
      }
      return res.status(200).json({
        configured: true,
        gateway: method,
        provider: 'Paystack',
        sandboxMode: secret.startsWith('sk_test_'),
        reference: payload.data?.reference || cleanRef,
        providerReference: payload.data?.reference || cleanRef,
        authorizationUrl: payload.data?.authorization_url || '',
        checkoutUrl: payload.data?.authorization_url || '',
        accessCode: payload.data?.access_code || '',
        status: 'pending_verification',
        payload,
      });
    } catch (err) {
      return res.status(502).json({ error: err instanceof Error ? err.message : 'Paystack gateway unreachable' });
    }
  }

  // Hubtel Online Checkout API
  if (method === 'Hubtel') {
    const clientId = process.env.HUBTEL_CLIENT_ID;
    const clientSecret = process.env.HUBTEL_CLIENT_SECRET;
    if (!clientId || !clientSecret) {
      return res.status(412).json({
        configured: false,
        missingEnv: ['HUBTEL_CLIENT_ID', 'HUBTEL_CLIENT_SECRET'],
        error: 'Hubtel requires HUBTEL_CLIENT_ID and HUBTEL_CLIENT_SECRET in server environment secrets.',
      });
    }
    const merchantAccount = (hubtelPosId || process.env.HUBTEL_POS_SALES_ID || '').trim();
    if (!merchantAccount) {
      return res.status(400).json({
        configured: true,
        gateway: 'Hubtel',
        error: 'Hubtel Merchant POS Sales ID is required. Configure it in School Settings (Hubtel POS Sales ID) or HUBTEL_POS_SALES_ID.',
      });
    }
    try {
      const basicAuth = Buffer.from(`${clientId}:${clientSecret}`).toString('base64');
      const hubtelPayload = {
        totalAmount: Number(numericAmount.toFixed(2)),
        description: (description || `School Fee Payment (${schoolCode || 'EDUGAP'})`).slice(0, 140),
        callbackUrl: `${baseOrigin}/api/payments/hubtel-callback`,
        returnUrl: `${baseOrigin}/?payment_ref=${encodeURIComponent(cleanRef)}&gateway=Hubtel`,
        cancellationUrl: `${baseOrigin}/?payment_cancelled=${encodeURIComponent(cleanRef)}`,
        merchantAccountNumber: merchantAccount,
        clientReference: cleanRef.slice(0, 32),
      };
      const response = await fetch('https://payproxyapi.hubtel.com/items/initiate', {
        method: 'POST',
        headers: {
          Authorization: `Basic ${basicAuth}`,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify(hubtelPayload),
      });
      const data = (await response.json()) as {
        responseCode?: string;
        status?: string;
        message?: string;
        data?: { checkoutUrl?: string; checkoutDirectUrl?: string; checkoutId?: string; clientReference?: string };
      };
      if (!response.ok || (data.responseCode && data.responseCode !== '0000')) {
        return res.status(response.ok ? 400 : response.status).json({
          configured: true,
          gateway: 'Hubtel',
          error: data.message || 'Hubtel Checkout initiation failed.',
          details: data,
        });
      }
      return res.status(200).json({
        configured: true,
        gateway: 'Hubtel',
        provider: 'Hubtel',
        reference: cleanRef.slice(0, 32),
        providerReference: data.data?.checkoutId || cleanRef.slice(0, 32),
        checkoutUrl: data.data?.checkoutUrl || data.data?.checkoutDirectUrl || '',
        checkoutDirectUrl: data.data?.checkoutDirectUrl || '',
        status: 'pending_verification',
        payload: data,
      });
    } catch (err) {
      return res.status(502).json({ error: err instanceof Error ? err.message : 'Hubtel gateway unreachable' });
    }
  }

  // MTN Mobile Money Collections API v1.0 (Request-to-Pay)
  if (method === 'MTN Mobile Money') {
    const momo = getMtnMomoConfig();
    if (!momo.subKey || !momo.apiUser || !momo.apiKey) {
      return res.status(412).json({
        configured: false,
        missingEnv: ['MTN_MOMO_SUBSCRIPTION_KEY', 'MTN_MOMO_API_USER', 'MTN_MOMO_API_KEY'],
        error: 'MTN Mobile Money API requires MTN_MOMO_SUBSCRIPTION_KEY, MTN_MOMO_API_USER, and MTN_MOMO_API_KEY in server environment secrets.',
      });
    }

    const payerMsisdn = normalizeMomoMsisdn(phone || '');
    if (payerMsisdn.length < 9 || payerMsisdn.length > 15) {
      return res.status(400).json({
        configured: true,
        gateway: 'MTN Mobile Money',
        error: 'A valid payer mobile money phone number (MSISDN) is required to send an MTN MoMo prompt.',
      });
    }

    try {
      const tokenRes = await fetchMtnMomoAccessToken();
      if (!tokenRes.ok || !tokenRes.accessToken) {
        return res.status(tokenRes.statusCode || 502).json({
          configured: true,
          gateway: 'MTN Mobile Money',
          error: tokenRes.error || 'MTN MoMo authentication failed.',
        });
      }

      const momoReferenceId = crypto.randomUUID();
      // MTN MoMo official Sandbox mandates EUR currency; Production uses local currency (e.g., GHS)
      const requestCurrency = momo.isSandbox ? 'EUR' : (currency || 'GHS').toUpperCase();

      const rtpResponse = await fetch(`${momo.baseUrl}/collection/v1_0/requesttopay`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${tokenRes.accessToken}`,
          'X-Reference-Id': momoReferenceId,
          'X-Target-Environment': momo.environment,
          'Ocp-Apim-Subscription-Key': momo.subKey,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          amount: numericAmount.toFixed(2),
          currency: requestCurrency,
          externalId: cleanRef,
          payer: {
            partyIdType: 'MSISDN',
            partyId: payerMsisdn,
          },
          payerMessage: (description || `School Fees ${schoolCode || 'EDUGAP'}`).slice(0, 120),
          payeeNote: `EDUGAP Ref ${cleanRef}`.slice(0, 120),
        }),
      });

      if (rtpResponse.status !== 202 && !rtpResponse.ok) {
        const errBody = await rtpResponse.text();
        return res.status(rtpResponse.status).json({
          configured: true,
          gateway: 'MTN Mobile Money',
          error: `MTN MoMo Request-to-Pay rejected (${rtpResponse.status}): ${errBody || 'Unknown error'}`,
        });
      }

      return res.status(200).json({
        configured: true,
        gateway: 'MTN Mobile Money',
        provider: 'MTN MoMo',
        sandboxMode: momo.isSandbox,
        environment: momo.environment,
        currencyUsed: requestCurrency,
        reference: cleanRef,
        providerReference: momoReferenceId,
        status: 'pending_verification',
      });
    } catch (err) {
      return res.status(502).json({ error: err instanceof Error ? err.message : 'MTN MoMo gateway unreachable' });
    }
  }

  return res.status(400).json({ error: 'Unsupported gateway method for remote initiation.' });
});

// Server-side Payment Verification (Paystack, Hubtel, MTN Mobile Money — never trust client alone)
app.post('/api/payments/verify', async (req, res) => {
  const ip = req.ip || 'unknown';
  if (!checkRateLimit(`verify:${ip}`, 45, 60000)) {
    return res.status(429).json({ error: 'Too many verification requests.' });
  }

  const { method, reference, providerReference, hubtelPosId } = req.body as {
    method?: string;
    reference?: string;
    providerReference?: string;
    hubtelPosId?: string;
  };

  if (!method || !reference) {
    return res.status(400).json({ error: 'method and reference are required.' });
  }

  // Paystack (and Paystack-routed Mobile Money wallets)
  if (method === 'Paystack' || method === 'Telecel Cash' || method === 'AT Money') {
    const secret = process.env.PAYSTACK_SECRET_KEY;
    if (!secret) {
      return res.status(412).json({
        configured: false,
        missingEnv: ['PAYSTACK_SECRET_KEY'],
        error: 'PAYSTACK_SECRET_KEY is required on the server to verify Paystack references.',
      });
    }
    try {
      const targetRef = providerReference || reference;
      const response = await fetch(`https://api.paystack.co/transaction/verify/${encodeURIComponent(targetRef)}`, {
        headers: { Authorization: `Bearer ${secret}` },
      });
      const payload = (await response.json()) as {
        status?: boolean;
        message?: string;
        data?: {
          status?: string;
          amount?: number;
          currency?: string;
          channel?: string;
          paid_at?: string;
          gateway_response?: string;
        };
      };
      const rawState = (payload.data?.status || '').toLowerCase();
      const verified = Boolean(payload.status && rawState === 'success');
      const transactionStatus = verified
        ? 'verified'
        : rawState === 'failed' || rawState === 'reversed'
          ? 'failed'
          : 'pending';

      return res.json({
        configured: true,
        gateway: method,
        verified,
        transactionStatus,
        reference,
        providerReference: targetRef,
        amountPaid: payload.data?.amount ? Number((payload.data.amount / 100).toFixed(2)) : undefined,
        currency: payload.data?.currency,
        gatewayMessage: payload.data?.gateway_response || payload.message || rawState,
        gatewayData: payload.data || null,
      });
    } catch (err) {
      return res.status(502).json({ error: err instanceof Error ? err.message : 'Paystack verification failed' });
    }
  }

  // Hubtel Transaction Status Check
  if (method === 'Hubtel') {
    const clientId = process.env.HUBTEL_CLIENT_ID;
    const clientSecret = process.env.HUBTEL_CLIENT_SECRET;
    if (!clientId || !clientSecret) {
      return res.status(412).json({
        configured: false,
        missingEnv: ['HUBTEL_CLIENT_ID', 'HUBTEL_CLIENT_SECRET'],
        error: 'HUBTEL_CLIENT_ID and HUBTEL_CLIENT_SECRET are required to verify Hubtel transactions.',
      });
    }
    const merchantAccount = (hubtelPosId || process.env.HUBTEL_POS_SALES_ID || '').trim();
    if (!merchantAccount) {
      return res.status(400).json({
        configured: true,
        error: 'Hubtel Merchant POS Sales ID is required in School Settings or HUBTEL_POS_SALES_ID to check status.',
      });
    }
    try {
      const basicAuth = Buffer.from(`${clientId}:${clientSecret}`).toString('base64');
      const url = `https://api-txnstatus.hubtel.com/transactions/${encodeURIComponent(merchantAccount)}/status?clientReference=${encodeURIComponent(reference.slice(0, 32))}`;
      const response = await fetch(url, {
        headers: {
          Authorization: `Basic ${basicAuth}`,
          Accept: 'application/json',
        },
      });
      const payload = (await response.json()) as {
        responseCode?: string;
        message?: string;
        data?: { status?: string; amount?: number; externalTransactionId?: string };
      };
      const rawStatus = (payload.data?.status || '').toLowerCase();
      const verified = rawStatus === 'paid' || rawStatus === 'success';
      const transactionStatus = verified
        ? 'verified'
        : rawStatus === 'failed' || rawStatus === 'cancelled' || rawStatus === 'refunded'
          ? 'failed'
          : 'pending';

      return res.status(response.ok ? 200 : response.status).json({
        configured: true,
        gateway: 'Hubtel',
        verified,
        transactionStatus,
        reference,
        amountPaid: payload.data?.amount,
        gatewayMessage: payload.data?.status || payload.message || 'Status queried',
        gatewayData: payload.data || payload,
      });
    } catch (err) {
      return res.status(502).json({ error: err instanceof Error ? err.message : 'Hubtel verification failed' });
    }
  }

  // MTN Mobile Money Collections Transaction Status Check
  if (method === 'MTN Mobile Money') {
    const momo = getMtnMomoConfig();
    if (!momo.subKey || !momo.apiUser || !momo.apiKey) {
      return res.status(412).json({
        configured: false,
        missingEnv: ['MTN_MOMO_SUBSCRIPTION_KEY', 'MTN_MOMO_API_USER', 'MTN_MOMO_API_KEY'],
        error: 'MTN MoMo credentials are required on the server to verify MoMo transactions.',
      });
    }

    const momoRef = (providerReference || reference).trim();
    try {
      const tokenRes = await fetchMtnMomoAccessToken();
      if (!tokenRes.ok || !tokenRes.accessToken) {
        return res.status(tokenRes.statusCode || 502).json({
          configured: true,
          error: tokenRes.error || 'Failed to obtain MTN MoMo access token.',
        });
      }

      const response = await fetch(
        `${momo.baseUrl}/collection/v1_0/requesttopay/${encodeURIComponent(momoRef)}`,
        {
          headers: {
            Authorization: `Bearer ${tokenRes.accessToken}`,
            'X-Target-Environment': momo.environment,
            'Ocp-Apim-Subscription-Key': momo.subKey,
          },
        }
      );
      const data = (await response.json()) as {
        status?: string;
        amount?: string;
        currency?: string;
        financialTransactionId?: string;
        reason?: string;
        message?: string;
      };
      if (!response.ok) {
        return res.status(response.status).json({
          configured: true,
          verified: false,
          transactionStatus: 'pending',
          error: data.message || `MTN MoMo status lookup returned ${response.status}. Ensure UUID X-Reference-Id is passed.`,
          gatewayData: data,
        });
      }

      const rawStatus = (data.status || '').toUpperCase();
      const verified = rawStatus === 'SUCCESSFUL';
      const transactionStatus = verified
        ? 'verified'
        : rawStatus === 'FAILED' || rawStatus === 'REJECTED' || rawStatus === 'TIMEOUT'
          ? 'failed'
          : 'pending';

      return res.json({
        configured: true,
        gateway: 'MTN Mobile Money',
        environment: momo.environment,
        verified,
        transactionStatus,
        reference,
        providerReference: momoRef,
        amountPaid: data.amount ? Number(data.amount) : undefined,
        currency: data.currency,
        financialTransactionId: data.financialTransactionId,
        gatewayMessage: data.reason || rawStatus || 'Pending customer approval',
        gatewayData: data,
      });
    } catch (err) {
      return res.status(502).json({ error: err instanceof Error ? err.message : 'MTN MoMo verification failed' });
    }
  }

  return res.status(412).json({
    configured: false,
    error: `Server-side gateway credentials for ${method} are not configured.`,
  });
});

// Paystack Webhook Signature Verification
app.post('/api/payments/webhook', (req, res) => {
  const secret = process.env.PAYSTACK_SECRET_KEY;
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
  if (!process.env.HUBTEL_CLIENT_ID || !process.env.HUBTEL_CLIENT_SECRET) {
    return res.status(412).json({ error: 'Hubtel credentials not configured.' });
  }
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
  if (!process.env.MTN_MOMO_SUBSCRIPTION_KEY) {
    return res.status(412).json({ error: 'MTN MoMo subscription key not configured.' });
  }
  const externalId = typeof req.body?.externalId === 'string' ? req.body.externalId : undefined;
  const status = typeof req.body?.status === 'string' ? req.body.status : undefined;
  return res.json({ received: true, externalId, status });
});

async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false },
      appType: 'spa',
      plugins: [
        {
          name: 'disable-vite-client-ws',
          enforce: 'post',
          transform(code, id) {
            if (
              id.endsWith('vite/dist/client/client.mjs') ||
              id.endsWith('vite\\dist\\client\\client.mjs')
            ) {
              const target = 'const createWebSocketModuleRunnerTransport = (options) => {';
              if (code.includes(target)) {
                return {
                  code: code.replace(
                    target,
                    `${target}\n  return { async connect() {}, disconnect() {}, send() {} };`
                  ),
                  map: null,
                };
              }
            }
          },
        },
      ],
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`EDUGAP server listening on http://0.0.0.0:${PORT}`);
  });
}

if (!process.env.VERCEL) {
  startServer();
}

export { app };
export default app;
