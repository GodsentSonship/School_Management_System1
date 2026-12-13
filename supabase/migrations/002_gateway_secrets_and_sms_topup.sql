-- ==============================================================================
-- EDUGAP MULTI-TENANT GATEWAY SECRETS, PER-SCHOOL SMS LIMITS & TOP-UPS
-- Run this migration in Supabase SQL Editor after 001_edugap_schema_and_rls.sql.
-- Safe & idempotent.
-- ==============================================================================

-- 1. Encrypted server-only API key & payment credential vault
--    Locked down with RLS ENABLED and ZERO client policies:
--    accessible ONLY via backend Express service_role client.
CREATE TABLE IF NOT EXISTS public.gateway_secrets (
  scope_id text PRIMARY KEY, -- 'platform' for Super Admin keys, or <school_id> for school fee-collection keys
  secrets_enc text NOT NULL,
  updated_by text,
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.gateway_secrets ENABLE ROW LEVEL SECURITY;

-- Explicitly revoke direct client table privileges as defense-in-depth
REVOKE ALL ON TABLE public.gateway_secrets FROM anon, authenticated;

-- 2. School SMS Top-Up Transactions (paid to Platform Owner, idempotently verified)
CREATE TABLE IF NOT EXISTS public.sms_topups (
  id text PRIMARY KEY,
  school_id text NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  package_id text NOT NULL,
  package_name text NOT NULL,
  reference text UNIQUE NOT NULL,
  provider_reference text,
  method text NOT NULL,
  credits_purchased integer NOT NULL CHECK (credits_purchased > 0),
  amount_ghs numeric NOT NULL CHECK (amount_ghs > 0),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'verified', 'failed')),
  checkout_url text,
  gateway_message text,
  created_by_uid uuid,
  verified_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_sms_topups_school ON public.sms_topups(school_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_sms_topups_ref ON public.sms_topups(reference);

ALTER TABLE public.sms_topups ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS sms_topups_select ON public.sms_topups;
CREATE POLICY sms_topups_select ON public.sms_topups FOR SELECT USING (
  public.is_platform_admin() OR public.is_staff_member(school_id)
);

-- Writes to sms_topups happen strictly on the backend via service_role after server-side payment verification.
REVOKE INSERT, UPDATE, DELETE ON TABLE public.sms_topups FROM anon, authenticated;
