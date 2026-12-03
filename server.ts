import crypto from 'crypto';
import dotenv from 'dotenv';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = Number(process.env.PORT) || 3000;

app.use(express.json({ limit: '2mb' }));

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

// Health check
app.get('/api/health', (_req, res) => {
  res.json({ ok: true, service: 'edugap-api', timestamp: new Date().toISOString() });
});

// Safe gateway configuration check (never exposes actual secrets)
app.get('/api/integrations/status', (_req, res) => {
  res.json({
    arkesel: Boolean(process.env.ARKESEL_API_KEY),
    paystack: Boolean(process.env.PAYSTACK_SECRET_KEY),
    hubtel: Boolean(process.env.HUBTEL_CLIENT_ID && process.env.HUBTEL_CLIENT_SECRET),
    mtnMomo: Boolean(
      process.env.MTN_MOMO_SUBSCRIPTION_KEY &&
        process.env.MTN_MOMO_API_USER &&
        process.env.MTN_MOMO_API_KEY
    ),
  });
});

// Arkesel Bulk SMS dispatch endpoint (supports uniform or personalized deduplicated messages)
app.post('/api/sms/send', async (req, res) => {
  const ip = req.ip || 'unknown';
  if (!checkRateLimit(`sms:${ip}`, 30, 60000)) {
    return res.status(429).json({ error: 'Rate limit exceeded. Try again shortly.' });
  }

  const { senderId, recipients, message, messages } = req.body as {
    senderId?: string;
    recipients?: string[];
    message?: string;
    messages?: { recipient: string; message: string }[];
  };

  const cleanSender = String(senderId || '').replace(/[^a-zA-Z0-9 ]/g, '').trim().slice(0, 11);
  if (!cleanSender) {
    return res.status(400).json({ error: 'Valid senderId is required.' });
  }

  // Normalize either personalized messages[] or uniform recipients[] + message
  const normalizePhone = (raw: string) => String(raw || '').replace(/[^0-9+]/g, '');
  const dedupeKey = (phone: string) => {
    const digits = phone.replace(/[^0-9]/g, '');
    return digits.length > 9 ? digits.slice(-9) : digits;
  };

  let dispatchItems: { recipient: string; message: string }[] = [];
  if (Array.isArray(messages) && messages.length > 0) {
    const seen = new Set<string>();
    for (const item of messages) {
      const phone = normalizePhone(item.recipient);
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
      const phone = normalizePhone(rawPhone);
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
      const response = await fetch('https://sms.arkesel.com/api/v2/sms/send', {
        method: 'POST',
        headers: {
          'api-key': apiKey,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          sender: cleanSender,
          message: msgText,
          recipients: phoneList,
        }),
      });
      const data = (await response.json()) as Record<string, unknown>;
      if (!response.ok) {
        return res.status(response.status).json({ configured: true, error: 'Arkesel API rejected request', details: data });
      }
      gatewayResponses.push(data);
    }

    return res.json({
      configured: true,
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

// Payment Gateway Initiation (Paystack / Hubtel / Mobile Money)
app.post('/api/payments/initiate', async (req, res) => {
  const ip = req.ip || 'unknown';
  if (!checkRateLimit(`pay:${ip}`, 30, 60000)) {
    return res.status(429).json({ error: 'Too many payment requests.' });
  }

  const { method, amount, currency, email, phone, reference, schoolCode } = req.body as {
    method?: string;
    amount?: number;
    currency?: string;
    email?: string;
    phone?: string;
    reference?: string;
    schoolCode?: string;
  };

  if (!method || !amount || amount <= 0 || !reference) {
    return res.status(400).json({ error: 'method, positive amount, and unique reference are required.' });
  }

  if (method === 'Paystack') {
    const secret = process.env.PAYSTACK_SECRET_KEY;
    if (!secret) {
      return res.status(412).json({
        configured: false,
        missingEnv: ['PAYSTACK_SECRET_KEY'],
        error: 'Paystack requires PAYSTACK_SECRET_KEY in server environment secrets.',
      });
    }
    try {
      const response = await fetch('https://api.paystack.co/transaction/initialize', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${secret}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          email: email || 'billing@edugap.app',
          amount: Math.round(amount * 100),
          currency: currency || 'GHS',
          reference,
          metadata: { schoolCode, phone },
        }),
      });
      const payload = (await response.json()) as Record<string, unknown>;
      return res.status(response.ok ? 200 : response.status).json({ configured: true, gateway: 'Paystack', payload });
    } catch (err) {
      return res.status(502).json({ error: err instanceof Error ? err.message : 'Paystack gateway unreachable' });
    }
  }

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
    return res.status(200).json({
      configured: true,
      gateway: 'Hubtel',
      reference,
      status: 'pending_verification',
    });
  }

  if (method === 'MTN Mobile Money' || method === 'Telecel Cash' || method === 'AT Money') {
    const subKey = process.env.MTN_MOMO_SUBSCRIPTION_KEY;
    const apiUser = process.env.MTN_MOMO_API_USER;
    const apiKey = process.env.MTN_MOMO_API_KEY;
    if (!subKey || !apiUser || !apiKey) {
      return res.status(412).json({
        configured: false,
        missingEnv: ['MTN_MOMO_SUBSCRIPTION_KEY', 'MTN_MOMO_API_USER', 'MTN_MOMO_API_KEY'],
        error: `${method} API requires mobile money merchant credentials in server environment secrets.`,
      });
    }
    return res.status(200).json({
      configured: true,
      gateway: method,
      reference,
      status: 'pending_verification',
    });
  }

  return res.status(400).json({ error: 'Unsupported gateway method for remote initiation.' });
});

// Server-side Payment Verification (never trust client alone)
app.post('/api/payments/verify', async (req, res) => {
  const { method, reference } = req.body as { method?: string; reference?: string };
  if (!method || !reference) {
    return res.status(400).json({ error: 'method and reference are required.' });
  }

  if (method === 'Paystack') {
    const secret = process.env.PAYSTACK_SECRET_KEY;
    if (!secret) {
      return res.status(412).json({
        configured: false,
        missingEnv: ['PAYSTACK_SECRET_KEY'],
        error: 'PAYSTACK_SECRET_KEY is required on the server to verify Paystack references.',
      });
    }
    try {
      const response = await fetch(`https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`, {
        headers: { Authorization: `Bearer ${secret}` },
      });
      const payload = (await response.json()) as { status?: boolean; data?: { status?: string; amount?: number } };
      const verified = Boolean(payload.status && payload.data?.status === 'success');
      return res.json({ configured: true, verified, reference, gatewayData: payload.data || null });
    } catch (err) {
      return res.status(502).json({ error: err instanceof Error ? err.message : 'Verification failed' });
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
  const hash = crypto.createHmac('sha512', secret).update(JSON.stringify(req.body)).digest('hex');
  if (typeof signature !== 'string') {
    return res.status(401).json({ error: 'Invalid webhook signature.' });
  }
  const sigBuf = Buffer.from(signature, 'utf8');
  const hashBuf = Buffer.from(hash, 'utf8');
  if (sigBuf.length !== hashBuf.length || !crypto.timingSafeEqual(sigBuf, hashBuf)) {
    return res.status(401).json({ error: 'Invalid webhook signature.' });
  }
  return res.json({ received: true });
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
