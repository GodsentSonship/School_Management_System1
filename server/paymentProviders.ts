import crypto from 'crypto';
import type { resolvePaymentGatewayCredentials } from './gatewayConfigStore';

export type ResolvedGatewayCreds = Awaited<ReturnType<typeof resolvePaymentGatewayCredentials>>;

export function normalizeMomoMsisdn(raw: string): string {
  const digits = String(raw || '').replace(/[^0-9]/g, '');
  if (!digits) return '';
  if (digits.startsWith('00') && digits.length > 10) return digits.slice(2);
  if (digits.startsWith('0') && digits.length === 10) return `233${digits.slice(1)}`;
  return digits;
}

export async function fetchMtnMomoTokenForCreds(creds: ResolvedGatewayCreds): Promise<{
  ok: boolean;
  accessToken?: string;
  baseUrl: string;
  error?: string;
  statusCode?: number;
}> {
  const isSandbox = creds.mtnMomoEnvironment !== 'live';
  const baseUrl = isSandbox
    ? 'https://sandbox.momodeveloper.mtn.com'
    : 'https://proxy.momoapi.mtn.com';

  if (!creds.mtnMomoSubKey || !creds.mtnMomoApiUser || !creds.mtnMomoApiKey) {
    return {
      ok: false,
      baseUrl,
      statusCode: 412,
      error: 'MTN Mobile Money credentials (Subscription Key, API User, API Key) are not configured.',
    };
  }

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
  if (!res.ok || typeof data.access_token !== 'string') {
    return {
      ok: false,
      baseUrl,
      statusCode: res.status || 502,
      error: String(data.message || data.error || 'Failed to obtain MTN MoMo access token.'),
    };
  }
  return { ok: true, baseUrl, accessToken: data.access_token };
}

export async function initiateGatewayPayment(params: {
  creds: ResolvedGatewayCreds;
  method: string;
  amount: number;
  currency: string;
  email?: string;
  phone?: string;
  reference: string;
  description: string;
  baseOrigin: string;
  schoolCode?: string;
  missingPrefix?: string;
}): Promise<{
  httpStatus: number;
  body: Record<string, unknown>;
}> {
  const { creds, method, amount, currency, email, phone, reference, description, baseOrigin, schoolCode, missingPrefix } =
    params;
  const numericAmount = Number(amount);
  const cleanRef = String(reference).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
  const prefix = missingPrefix || 'Online checkout';

  if (method === 'Paystack' || method === 'Telecel Cash' || method === 'AT Money') {
    const secret = creds.paystackSecretKey;
    if (!secret) {
      return {
        httpStatus: 412,
        body: {
          configured: false,
          missingEnv: ['PAYSTACK_SECRET_KEY'],
          error: `${prefix}: Paystack Secret Key is not configured for ${method}.`,
        },
      };
    }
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
      return {
        httpStatus: response.ok ? 400 : response.status,
        body: {
          configured: true,
          gateway: method,
          error: payload.message || 'Paystack rejected payment initialization.',
          payload,
        },
      };
    }
    return {
      httpStatus: 200,
      body: {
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
      },
    };
  }

  if (method === 'Hubtel') {
    if (!creds.hubtelClientId || !creds.hubtelClientSecret) {
      return {
        httpStatus: 412,
        body: {
          configured: false,
          missingEnv: ['HUBTEL_CLIENT_ID', 'HUBTEL_CLIENT_SECRET'],
          error: `${prefix}: Hubtel Client ID and Client Secret are not configured.`,
        },
      };
    }
    if (!creds.hubtelPosId) {
      return {
        httpStatus: 400,
        body: {
          configured: true,
          gateway: 'Hubtel',
          error: `${prefix}: Hubtel Merchant POS Sales ID is required.`,
        },
      };
    }
    const basicAuth = Buffer.from(`${creds.hubtelClientId}:${creds.hubtelClientSecret}`).toString('base64');
    const hubtelPayload = {
      totalAmount: Number(numericAmount.toFixed(2)),
      description: description.slice(0, 140),
      callbackUrl: `${baseOrigin}/api/payments/hubtel-callback`,
      returnUrl: `${baseOrigin}/?payment_ref=${encodeURIComponent(cleanRef)}&gateway=Hubtel`,
      cancellationUrl: `${baseOrigin}/?payment_cancelled=${encodeURIComponent(cleanRef)}`,
      merchantAccountNumber: creds.hubtelPosId,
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
      return {
        httpStatus: response.ok ? 400 : response.status,
        body: {
          configured: true,
          gateway: 'Hubtel',
          error: data.message || 'Hubtel Checkout initiation failed.',
          details: data,
        },
      };
    }
    return {
      httpStatus: 200,
      body: {
        configured: true,
        gateway: 'Hubtel',
        provider: 'Hubtel',
        reference: cleanRef.slice(0, 32),
        providerReference: data.data?.checkoutId || cleanRef.slice(0, 32),
        checkoutUrl: data.data?.checkoutUrl || data.data?.checkoutDirectUrl || '',
        checkoutDirectUrl: data.data?.checkoutDirectUrl || '',
        status: 'pending_verification',
        payload: data,
      },
    };
  }

  if (method === 'MTN Mobile Money') {
    if (!creds.mtnMomoSubKey || !creds.mtnMomoApiUser || !creds.mtnMomoApiKey) {
      return {
        httpStatus: 412,
        body: {
          configured: false,
          missingEnv: ['MTN_MOMO_SUBSCRIPTION_KEY', 'MTN_MOMO_API_USER', 'MTN_MOMO_API_KEY'],
          error: `${prefix}: MTN Mobile Money credentials are not configured.`,
        },
      };
    }
    const payerMsisdn = normalizeMomoMsisdn(phone || '');
    if (payerMsisdn.length < 9 || payerMsisdn.length > 15) {
      return {
        httpStatus: 400,
        body: {
          configured: true,
          gateway: 'MTN Mobile Money',
          error: 'A valid payer mobile money phone number (MSISDN) is required to send an MTN MoMo prompt.',
        },
      };
    }
    const tokenRes = await fetchMtnMomoTokenForCreds(creds);
    if (!tokenRes.ok || !tokenRes.accessToken) {
      return {
        httpStatus: tokenRes.statusCode || 502,
        body: {
          configured: true,
          gateway: 'MTN Mobile Money',
          error: tokenRes.error || 'MTN MoMo authentication failed.',
        },
      };
    }
    const isSandbox = creds.mtnMomoEnvironment !== 'live';
    const momoReferenceId = crypto.randomUUID();
    const requestCurrency = isSandbox ? 'EUR' : (currency || 'GHS').toUpperCase();

    const rtpResponse = await fetch(`${tokenRes.baseUrl}/collection/v1_0/requesttopay`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${tokenRes.accessToken}`,
        'X-Reference-Id': momoReferenceId,
        'X-Target-Environment': creds.mtnMomoEnvironment,
        'Ocp-Apim-Subscription-Key': creds.mtnMomoSubKey,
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
        payerMessage: description.slice(0, 120),
        payeeNote: `EDUGAP Ref ${cleanRef}`.slice(0, 120),
      }),
    });

    if (rtpResponse.status !== 202 && !rtpResponse.ok) {
      const errBody = await rtpResponse.text();
      return {
        httpStatus: rtpResponse.status,
        body: {
          configured: true,
          gateway: 'MTN Mobile Money',
          error: `MTN MoMo Request-to-Pay rejected (${rtpResponse.status}): ${errBody || 'Unknown error'}`,
        },
      };
    }

    return {
      httpStatus: 200,
      body: {
        configured: true,
        gateway: 'MTN Mobile Money',
        provider: 'MTN MoMo',
        sandboxMode: isSandbox,
        environment: creds.mtnMomoEnvironment,
        currencyUsed: requestCurrency,
        reference: cleanRef,
        providerReference: momoReferenceId,
        status: 'pending_verification',
      },
    };
  }

  return {
    httpStatus: 400,
    body: { error: 'Unsupported gateway method for remote initiation.' },
  };
}

export async function verifyGatewayPayment(params: {
  creds: ResolvedGatewayCreds;
  method: string;
  reference: string;
  providerReference?: string;
}): Promise<{
  httpStatus: number;
  body: {
    configured?: boolean;
    gateway?: string;
    verified?: boolean;
    transactionStatus?: 'verified' | 'pending' | 'failed';
    reference?: string;
    providerReference?: string;
    amountPaid?: number;
    currency?: string;
    gatewayMessage?: string;
    gatewayData?: unknown;
    error?: string;
    missingEnv?: string[];
  };
}> {
  const { creds, method, reference, providerReference } = params;

  if (method === 'Paystack' || method === 'Telecel Cash' || method === 'AT Money') {
    const secret = creds.paystackSecretKey;
    if (!secret) {
      return {
        httpStatus: 412,
        body: {
          configured: false,
          missingEnv: ['PAYSTACK_SECRET_KEY'],
          error: 'Paystack Secret Key is not configured to verify transactions.',
        },
      };
    }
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
    const transactionStatus: 'verified' | 'pending' | 'failed' = verified
      ? 'verified'
      : rawState === 'failed' || rawState === 'reversed'
        ? 'failed'
        : 'pending';

    return {
      httpStatus: 200,
      body: {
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
      },
    };
  }

  if (method === 'Hubtel') {
    if (!creds.hubtelClientId || !creds.hubtelClientSecret) {
      return {
        httpStatus: 412,
        body: {
          configured: false,
          missingEnv: ['HUBTEL_CLIENT_ID', 'HUBTEL_CLIENT_SECRET'],
          error: 'Hubtel Client ID and Client Secret are not configured.',
        },
      };
    }
    if (!creds.hubtelPosId) {
      return {
        httpStatus: 400,
        body: {
          configured: true,
          error: 'Hubtel Merchant POS Sales ID is required to verify transactions.',
        },
      };
    }
    const basicAuth = Buffer.from(`${creds.hubtelClientId}:${creds.hubtelClientSecret}`).toString('base64');
    const url = `https://api-txnstatus.hubtel.com/transactions/${encodeURIComponent(creds.hubtelPosId)}/status?clientReference=${encodeURIComponent(reference.slice(0, 32))}`;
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
    const transactionStatus: 'verified' | 'pending' | 'failed' = verified
      ? 'verified'
      : rawStatus === 'failed' || rawStatus === 'cancelled' || rawStatus === 'refunded'
        ? 'failed'
        : 'pending';

    return {
      httpStatus: response.ok ? 200 : response.status,
      body: {
        configured: true,
        gateway: 'Hubtel',
        verified,
        transactionStatus,
        reference,
        amountPaid: payload.data?.amount,
        gatewayMessage: payload.data?.status || payload.message || 'Status queried',
        gatewayData: payload.data || payload,
      },
    };
  }

  if (method === 'MTN Mobile Money') {
    if (!creds.mtnMomoSubKey || !creds.mtnMomoApiUser || !creds.mtnMomoApiKey) {
      return {
        httpStatus: 412,
        body: {
          configured: false,
          missingEnv: ['MTN_MOMO_SUBSCRIPTION_KEY', 'MTN_MOMO_API_USER', 'MTN_MOMO_API_KEY'],
          error: 'MTN MoMo credentials are not configured.',
        },
      };
    }
    const momoRef = (providerReference || reference).trim();
    const tokenRes = await fetchMtnMomoTokenForCreds(creds);
    if (!tokenRes.ok || !tokenRes.accessToken) {
      return {
        httpStatus: tokenRes.statusCode || 502,
        body: {
          configured: true,
          error: tokenRes.error || 'Failed to obtain MTN MoMo access token.',
        },
      };
    }
    const response = await fetch(
      `${tokenRes.baseUrl}/collection/v1_0/requesttopay/${encodeURIComponent(momoRef)}`,
      {
        headers: {
          Authorization: `Bearer ${tokenRes.accessToken}`,
          'X-Target-Environment': creds.mtnMomoEnvironment,
          'Ocp-Apim-Subscription-Key': creds.mtnMomoSubKey,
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
      return {
        httpStatus: response.status,
        body: {
          configured: true,
          verified: false,
          transactionStatus: 'pending',
          error: data.message || `MTN MoMo status lookup returned ${response.status}.`,
          gatewayData: data,
        },
      };
    }
    const rawStatus = (data.status || '').toUpperCase();
    const verified = rawStatus === 'SUCCESSFUL';
    const transactionStatus: 'verified' | 'pending' | 'failed' = verified
      ? 'verified'
      : rawStatus === 'FAILED' || rawStatus === 'REJECTED' || rawStatus === 'TIMEOUT'
        ? 'failed'
        : 'pending';

    return {
      httpStatus: 200,
      body: {
        configured: true,
        gateway: 'MTN Mobile Money',
        verified,
        transactionStatus,
        reference,
        providerReference: momoRef,
        amountPaid: data.amount ? Number(data.amount) : undefined,
        currency: data.currency,
        gatewayMessage: data.reason || rawStatus || 'Pending customer approval',
        gatewayData: data,
      },
    };
  }

  return {
    httpStatus: 412,
    body: {
      configured: false,
      error: `Gateway credentials for ${method} are not configured.`,
    },
  };
}
