-- ==============================================================================
-- EDUGAP MULTI-SCHOOL SAAS — SUPABASE POSTGRESQL SCHEMA & ROW LEVEL SECURITY
-- Safe, idempotent migration script for existing or fresh Supabase projects.
-- Never drops existing tables. Designed for Supabase Free Plan (0 paid add-ons).
-- ==============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ------------------------------------------------------------------------------
-- 1. CORE IDENTITY, GOVERNANCE & MULTI-TENANT TABLES
-- ------------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.platform_config (
  id text PRIMARY KEY,
  plans jsonb NOT NULL DEFAULT '[]'::jsonb,
  pricing_rules jsonb NOT NULL DEFAULT '{}'::jsonb,
  announcements jsonb NOT NULL DEFAULT '[]'::jsonb,
  default_trial_days integer NOT NULL DEFAULT 14,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.platform_admins (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email text UNIQUE NOT NULL,
  display_name text NOT NULL DEFAULT 'Platform Super Admin',
  role text NOT NULL DEFAULT 'Platform Super Admin',
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.users_profile (
  uid uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email text UNIQUE NOT NULL,
  display_name text NOT NULL DEFAULT '',
  role text NOT NULL DEFAULT 'Unassigned',
  school_id text NOT NULL DEFAULT '',
  linked_student_ids text[] NOT NULL DEFAULT '{}',
  employee_id text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'pending', 'suspended')),
  mfa_enabled boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.schools (
  id text PRIMARY KEY,
  school_code text UNIQUE NOT NULL,
  name text NOT NULL,
  school_type text NOT NULL,
  owner_uid uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  approved boolean NOT NULL DEFAULT false,
  subscription_plan text NOT NULL DEFAULT 'STANDARD',
  subscription_status text NOT NULL DEFAULT 'trial' CHECK (subscription_status IN ('trial', 'active', 'grace', 'suspended')),
  status_reason text,
  custom_subscription_price_ghs numeric,
  approval_application_id text,
  admin_activation_completed boolean DEFAULT false,
  data jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.school_members (
  id text PRIMARY KEY,
  school_id text NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  uid uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  email text NOT NULL,
  display_name text NOT NULL DEFAULT '',
  phone text,
  role text NOT NULL,
  linked_student_ids text[] NOT NULL DEFAULT '{}',
  employee_id text,
  invite_id text,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'invited', 'pending_approval', 'suspended')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, uid)
);

CREATE INDEX IF NOT EXISTS idx_school_members_uid ON public.school_members(uid);
CREATE INDEX IF NOT EXISTS idx_school_members_school ON public.school_members(school_id);

CREATE TABLE IF NOT EXISTS public.school_applications (
  id text PRIMARY KEY,
  reference_number text UNIQUE NOT NULL,
  school_name text NOT NULL,
  official_email text NOT NULL,
  proposed_admin_email text NOT NULL,
  status text NOT NULL DEFAULT 'Pending Review',
  approved_school_id text,
  activation_invite_id text,
  data jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.application_statuses (
  id text PRIMARY KEY,
  reference_number text UNIQUE NOT NULL,
  school_name text NOT NULL,
  status text NOT NULL DEFAULT 'Pending Review',
  review_notes text,
  rejection_reason text,
  submitted_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.portal_invites (
  id text PRIMARY KEY,
  invite_code text NOT NULL,
  school_id text NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  role text NOT NULL,
  invite_type text NOT NULL DEFAULT 'direct',
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'claimed', 'revoked')),
  target_name text NOT NULL,
  target_phone text,
  target_email text,
  linked_student_ids text[] NOT NULL DEFAULT '{}',
  employee_id text,
  expires_at timestamptz,
  max_uses integer,
  usage_count integer NOT NULL DEFAULT 0,
  required_fields text[] NOT NULL DEFAULT '{}',
  activation_code text,
  registered_emails text[] NOT NULL DEFAULT '{}',
  claimed_by_uid uuid,
  claimed_by_email text,
  claimed_at timestamptz,
  created_by_uid uuid,
  data jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_portal_invites_school ON public.portal_invites(school_id);
CREATE INDEX IF NOT EXISTS idx_portal_invites_code ON public.portal_invites(invite_code);

CREATE TABLE IF NOT EXISTS public.public_invite_meta (
  id text PRIMARY KEY,
  invite_code text NOT NULL,
  school_id text NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  school_name text NOT NULL,
  school_code text NOT NULL,
  logo_url text,
  invite_type text NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'claimed', 'revoked')),
  expires_at timestamptz,
  max_uses integer,
  usage_count integer NOT NULL DEFAULT 0,
  required_fields text[] NOT NULL DEFAULT '{}',
  default_role_hint text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.staff_applications (
  id text PRIMARY KEY,
  school_id text NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  invite_id text NOT NULL,
  applicant_uid uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  email text NOT NULL,
  full_name text NOT NULL,
  phone text NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  assigned_role text,
  rejection_reason text,
  data jsonb NOT NULL DEFAULT '{}'::jsonb,
  reviewed_by_uid uuid,
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_staff_applications_school ON public.staff_applications(school_id);

CREATE TABLE IF NOT EXISTS public.platform_activities (
  id text PRIMARY KEY,
  actor_uid text NOT NULL,
  actor_email text NOT NULL,
  action text NOT NULL,
  target_type text NOT NULL,
  target_id text NOT NULL,
  summary text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.patronage_leads (
  id text PRIMARY KEY,
  school_name text NOT NULL,
  email text NOT NULL,
  status text NOT NULL DEFAULT 'new',
  data jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.support_tickets (
  id text PRIMARY KEY,
  school_id text NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  created_by_uid uuid NOT NULL,
  status text NOT NULL DEFAULT 'open',
  data jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- ------------------------------------------------------------------------------
-- 2. MULTI-TENANT SCHOOL OPERATIONAL TABLES (STRICT SCHOOL_ID FOREIGN KEY)
-- ------------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.academic_years (
  id text PRIMARY KEY,
  school_id text NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  data jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.terms (
  id text PRIMARY KEY,
  school_id text NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  data jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.classes (
  id text PRIMARY KEY,
  school_id text NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  data jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.subjects (
  id text PRIMARY KEY,
  school_id text NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  data jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.timetables (
  id text PRIMARY KEY,
  school_id text NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  data jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.students (
  id text PRIMARY KEY,
  school_id text NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  student_id_code text,
  data jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.guardians (
  id text PRIMARY KEY,
  school_id text NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  phone text,
  email text,
  data jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.employees (
  id text PRIMARY KEY,
  school_id text NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  email text,
  data jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.exams (
  id text PRIMARY KEY,
  school_id text NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  data jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.marks (
  id text PRIMARY KEY,
  school_id text NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  student_id text,
  data jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.fee_structures (
  id text PRIMARY KEY,
  school_id text NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  data jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.invoices (
  id text PRIMARY KEY,
  school_id text NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  student_id text,
  data jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.payments (
  id text PRIMARY KEY,
  school_id text NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  student_id text,
  reference text,
  data jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.chart_of_accounts (
  id text PRIMARY KEY,
  school_id text NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  data jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.journal_entries (
  id text PRIMARY KEY,
  school_id text NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  data jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.expenses (
  id text PRIMARY KEY,
  school_id text NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  data jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.payroll_runs (
  id text PRIMARY KEY,
  school_id text NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  data jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.attendance (
  id text PRIMARY KEY,
  school_id text NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  target_id text,
  attendance_type text,
  data jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.sms_logs (
  id text PRIMARY KEY,
  school_id text NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  data jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.library_books (
  id text PRIMARY KEY,
  school_id text NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  data jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.book_issues (
  id text PRIMARY KEY,
  school_id text NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  data jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.inventory (
  id text PRIMARY KEY,
  school_id text NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  data jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.vehicles (
  id text PRIMARY KEY,
  school_id text NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  data jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.boarding_houses (
  id text PRIMARY KEY,
  school_id text NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  data jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.learning_materials (
  id text PRIMARY KEY,
  school_id text NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  data jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.welfare_records (
  id text PRIMARY KEY,
  school_id text NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  data jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.notifications (
  id text PRIMARY KEY,
  school_id text NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  data jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.audit_logs (
  id text PRIMARY KEY,
  school_id text NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  data jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.role_permissions (
  id text PRIMARY KEY,
  school_id text NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  data jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.complaints (
  id text PRIMARY KEY,
  school_id text NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  submitted_by_uid uuid,
  data jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.chat_messages (
  id text PRIMARY KEY,
  school_id text NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  sender_uid uuid,
  data jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Tenant performance indexes
CREATE INDEX IF NOT EXISTS idx_students_school ON public.students(school_id);
CREATE INDEX IF NOT EXISTS idx_guardians_school ON public.guardians(school_id);
CREATE INDEX IF NOT EXISTS idx_employees_school ON public.employees(school_id);
CREATE INDEX IF NOT EXISTS idx_marks_school_student ON public.marks(school_id, student_id);
CREATE INDEX IF NOT EXISTS idx_invoices_school_student ON public.invoices(school_id, student_id);
CREATE INDEX IF NOT EXISTS idx_payments_school_student ON public.payments(school_id, student_id);
CREATE INDEX IF NOT EXISTS idx_attendance_school_target ON public.attendance(school_id, target_id);
CREATE INDEX IF NOT EXISTS idx_complaints_school_user ON public.complaints(school_id, submitted_by_uid);
CREATE INDEX IF NOT EXISTS idx_chat_messages_school ON public.chat_messages(school_id);

-- ------------------------------------------------------------------------------
-- 3. SECURITY DEFINER RLS HELPER FUNCTIONS (NO RECURSION)
-- ------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.is_platform_admin()
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
  SELECT
    auth.uid() IS NOT NULL AND (
      lower(coalesce(auth.jwt() ->> 'email', '')) = 'godsentbuz@gmail.com'
      OR EXISTS (
        SELECT 1 FROM public.platform_admins
        WHERE user_id = auth.uid() AND status = 'active'
      )
    );
$$;

CREATE OR REPLACE FUNCTION public.is_school_approved_and_active(p_school_id text)
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.schools
    WHERE id = p_school_id
      AND approved = true
      AND subscription_status <> 'suspended'
  );
$$;

CREATE OR REPLACE FUNCTION public.is_school_member(p_school_id text)
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
  SELECT auth.uid() IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.school_members
    WHERE school_id = p_school_id AND uid = auth.uid()
  );
$$;

CREATE OR REPLACE FUNCTION public.is_active_member(p_school_id text)
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
  SELECT auth.uid() IS NOT NULL
    AND public.is_school_approved_and_active(p_school_id)
    AND EXISTS (
      SELECT 1 FROM public.school_members
      WHERE school_id = p_school_id
        AND uid = auth.uid()
        AND status = 'active'
    );
$$;

CREATE OR REPLACE FUNCTION public.get_member_role(p_school_id text)
RETURNS text
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
  SELECT role FROM public.school_members
  WHERE school_id = p_school_id AND uid = auth.uid()
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.is_school_admin(p_school_id text)
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
  SELECT public.is_platform_admin() OR (
    public.is_active_member(p_school_id)
    AND public.get_member_role(p_school_id) IN (
      'School Proprietor',
      'Headteacher/Principal',
      'School Administrator',
      'Assistant Administrator'
    )
  );
$$;

CREATE OR REPLACE FUNCTION public.is_staff_member(p_school_id text)
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
  SELECT public.is_school_admin(p_school_id) OR (
    public.is_active_member(p_school_id)
    AND public.get_member_role(p_school_id) IN (
      'Accountant',
      'Bursar',
      'Teacher',
      'Class Teacher',
      'Non-Teaching Staff',
      'Examination Officer',
      'Human Resource Manager',
      'Librarian',
      'Storekeeper',
      'Transport Manager'
    )
  );
$$;

CREATE OR REPLACE FUNCTION public.is_finance_member(p_school_id text)
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
  SELECT public.is_school_admin(p_school_id) OR (
    public.is_active_member(p_school_id)
    AND public.get_member_role(p_school_id) IN ('Accountant', 'Bursar')
  );
$$;

CREATE OR REPLACE FUNCTION public.is_academic_member(p_school_id text)
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
  SELECT public.is_school_admin(p_school_id) OR (
    public.is_active_member(p_school_id)
    AND public.get_member_role(p_school_id) IN ('Teacher', 'Class Teacher', 'Examination Officer')
  );
$$;

CREATE OR REPLACE FUNCTION public.is_linked_student(p_school_id text, p_student_id text)
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
  SELECT public.is_active_member(p_school_id) AND EXISTS (
    SELECT 1 FROM public.school_members
    WHERE school_id = p_school_id
      AND uid = auth.uid()
      AND p_student_id = ANY(linked_student_ids)
  );
$$;

-- ------------------------------------------------------------------------------
-- 4. ANTI-ESCALATION & IMMUTABILITY TRIGGERS (PREVENT ROLE / SCHOOL_ID TAMPERING)
-- ------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.prevent_user_profile_escalation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NOT NULL AND NOT public.is_platform_admin() THEN
    IF NEW.uid IS DISTINCT FROM OLD.uid
      OR NEW.email IS DISTINCT FROM OLD.email
      OR NEW.role IS DISTINCT FROM OLD.role
      OR NEW.school_id IS DISTINCT FROM OLD.school_id
      OR NEW.status IS DISTINCT FROM OLD.status
      OR NEW.linked_student_ids IS DISTINCT FROM OLD.linked_student_ids
      OR NEW.employee_id IS DISTINCT FROM OLD.employee_id THEN
      RAISE EXCEPTION 'Unauthorized modification of user role, status, or school assignment.';
    END IF;
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_users_profile_immutable ON public.users_profile;
CREATE TRIGGER trg_users_profile_immutable
  BEFORE UPDATE ON public.users_profile
  FOR EACH ROW EXECUTE FUNCTION public.prevent_user_profile_escalation();

CREATE OR REPLACE FUNCTION public.prevent_member_self_escalation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.role = 'Platform Super Admin' THEN
    RAISE EXCEPTION 'Platform Super Admin role cannot be assigned at school level.';
  END IF;
  IF auth.uid() IS NOT NULL AND NOT public.is_school_admin(OLD.school_id) THEN
    IF NEW.school_id IS DISTINCT FROM OLD.school_id
      OR NEW.uid IS DISTINCT FROM OLD.uid
      OR NEW.role IS DISTINCT FROM OLD.role
      OR NEW.status IS DISTINCT FROM OLD.status
      OR NEW.linked_student_ids IS DISTINCT FROM OLD.linked_student_ids
      OR NEW.employee_id IS DISTINCT FROM OLD.employee_id THEN
      RAISE EXCEPTION 'Only an authorized School Administrator may alter membership roles or status.';
    END IF;
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_school_members_immutable ON public.school_members;
CREATE TRIGGER trg_school_members_immutable
  BEFORE UPDATE ON public.school_members
  FOR EACH ROW EXECUTE FUNCTION public.prevent_member_self_escalation();

CREATE OR REPLACE FUNCTION public.prevent_school_governance_tamper()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NOT NULL AND NOT public.is_platform_admin() THEN
    IF NEW.owner_uid IS DISTINCT FROM OLD.owner_uid
      OR NEW.approved IS DISTINCT FROM OLD.approved
      OR NEW.subscription_plan IS DISTINCT FROM OLD.subscription_plan
      OR NEW.subscription_status IS DISTINCT FROM OLD.subscription_status
      OR NEW.custom_subscription_price_ghs IS DISTINCT FROM OLD.custom_subscription_price_ghs
      OR NEW.approval_application_id IS DISTINCT FROM OLD.approval_application_id
      OR NEW.status_reason IS DISTINCT FROM OLD.status_reason THEN
      RAISE EXCEPTION 'Only the Platform Owner may alter school approval, subscription status, or billing tier.';
    END IF;
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_schools_governance_immutable ON public.schools;
CREATE TRIGGER trg_schools_governance_immutable
  BEFORE UPDATE ON public.schools
  FOR EACH ROW EXECUTE FUNCTION public.prevent_school_governance_tamper();

-- ------------------------------------------------------------------------------
-- 5. ENABLE ROW LEVEL SECURITY ACROSS ALL TABLES
-- ------------------------------------------------------------------------------

ALTER TABLE public.platform_config ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.platform_admins ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.users_profile ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.schools ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.school_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.school_applications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.application_statuses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.portal_invites ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.public_invite_meta ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.staff_applications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.platform_activities ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.patronage_leads ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.support_tickets ENABLE ROW LEVEL SECURITY;

-- Enable RLS on all operational tenant tables
ALTER TABLE public.academic_years ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.terms ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.classes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subjects ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.timetables ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.students ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.guardians ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.employees ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.exams ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.marks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fee_structures ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chart_of_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.journal_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.expenses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payroll_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attendance ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sms_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.library_books ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.book_issues ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inventory ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vehicles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.boarding_houses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.learning_materials ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.welfare_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.role_permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.complaints ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chat_messages ENABLE ROW LEVEL SECURITY;

-- ------------------------------------------------------------------------------
-- 6. RLS POLICIES — CORE PLATFORM & GOVERNANCE
-- ------------------------------------------------------------------------------

DROP POLICY IF EXISTS platform_config_select ON public.platform_config;
CREATE POLICY platform_config_select ON public.platform_config FOR SELECT USING (true);
DROP POLICY IF EXISTS platform_config_write ON public.platform_config;
CREATE POLICY platform_config_write ON public.platform_config FOR ALL USING (public.is_platform_admin()) WITH CHECK (public.is_platform_admin());

DROP POLICY IF EXISTS platform_admins_select ON public.platform_admins;
CREATE POLICY platform_admins_select ON public.platform_admins FOR SELECT USING (auth.uid() = user_id OR public.is_platform_admin());
DROP POLICY IF EXISTS platform_admins_write ON public.platform_admins;
CREATE POLICY platform_admins_write ON public.platform_admins FOR ALL USING (public.is_platform_admin()) WITH CHECK (public.is_platform_admin());

DROP POLICY IF EXISTS users_profile_select ON public.users_profile;
CREATE POLICY users_profile_select ON public.users_profile FOR SELECT USING (auth.uid() = uid OR public.is_platform_admin());
DROP POLICY IF EXISTS users_profile_insert ON public.users_profile;
CREATE POLICY users_profile_insert ON public.users_profile FOR INSERT WITH CHECK (
  auth.uid() = uid AND (role <> 'Platform Super Admin' OR public.is_platform_admin())
);
DROP POLICY IF EXISTS users_profile_update ON public.users_profile;
CREATE POLICY users_profile_update ON public.users_profile FOR UPDATE USING (auth.uid() = uid OR public.is_platform_admin()) WITH CHECK (auth.uid() = uid OR public.is_platform_admin());
DROP POLICY IF EXISTS users_profile_delete ON public.users_profile;
CREATE POLICY users_profile_delete ON public.users_profile FOR DELETE USING (public.is_platform_admin());

DROP POLICY IF EXISTS schools_select ON public.schools;
CREATE POLICY schools_select ON public.schools FOR SELECT USING (
  public.is_platform_admin() OR owner_uid = auth.uid() OR public.is_school_member(id)
);
DROP POLICY IF EXISTS schools_insert ON public.schools;
CREATE POLICY schools_insert ON public.schools FOR INSERT WITH CHECK (
  auth.uid() IS NOT NULL AND (public.is_platform_admin() OR (owner_uid = auth.uid() AND approved = false))
);
DROP POLICY IF EXISTS schools_update ON public.schools;
CREATE POLICY schools_update ON public.schools FOR UPDATE USING (
  public.is_platform_admin() OR public.is_school_admin(id)
) WITH CHECK (public.is_platform_admin() OR public.is_school_admin(id));
DROP POLICY IF EXISTS schools_delete ON public.schools;
CREATE POLICY schools_delete ON public.schools FOR DELETE USING (public.is_platform_admin());

DROP POLICY IF EXISTS school_members_select ON public.school_members;
CREATE POLICY school_members_select ON public.school_members FOR SELECT USING (
  public.is_platform_admin() OR uid = auth.uid() OR public.is_staff_member(school_id)
);
DROP POLICY IF EXISTS school_members_insert ON public.school_members;
CREATE POLICY school_members_insert ON public.school_members FOR INSERT WITH CHECK (
  public.is_platform_admin() OR public.is_school_admin(school_id)
);
DROP POLICY IF EXISTS school_members_update ON public.school_members;
CREATE POLICY school_members_update ON public.school_members FOR UPDATE USING (
  public.is_platform_admin() OR public.is_school_admin(school_id)
) WITH CHECK (public.is_platform_admin() OR public.is_school_admin(school_id));
DROP POLICY IF EXISTS school_members_delete ON public.school_members;
CREATE POLICY school_members_delete ON public.school_members FOR DELETE USING (
  public.is_platform_admin() OR (public.is_school_admin(school_id) AND uid <> auth.uid())
);

DROP POLICY IF EXISTS school_applications_select ON public.school_applications;
CREATE POLICY school_applications_select ON public.school_applications FOR SELECT USING (public.is_platform_admin());
DROP POLICY IF EXISTS school_applications_insert ON public.school_applications;
CREATE POLICY school_applications_insert ON public.school_applications FOR INSERT WITH CHECK (status = 'Pending Review');
DROP POLICY IF EXISTS school_applications_update ON public.school_applications;
CREATE POLICY school_applications_update ON public.school_applications FOR UPDATE USING (public.is_platform_admin()) WITH CHECK (public.is_platform_admin());
DROP POLICY IF EXISTS school_applications_delete ON public.school_applications;
CREATE POLICY school_applications_delete ON public.school_applications FOR DELETE USING (public.is_platform_admin());

DROP POLICY IF EXISTS application_statuses_select ON public.application_statuses;
CREATE POLICY application_statuses_select ON public.application_statuses FOR SELECT USING (true);
DROP POLICY IF EXISTS application_statuses_insert ON public.application_statuses;
CREATE POLICY application_statuses_insert ON public.application_statuses FOR INSERT WITH CHECK (status = 'Pending Review');
DROP POLICY IF EXISTS application_statuses_update ON public.application_statuses;
CREATE POLICY application_statuses_update ON public.application_statuses FOR UPDATE USING (public.is_platform_admin()) WITH CHECK (public.is_platform_admin());

DROP POLICY IF EXISTS portal_invites_select ON public.portal_invites;
CREATE POLICY portal_invites_select ON public.portal_invites FOR SELECT USING (
  public.is_platform_admin() OR public.is_school_admin(school_id) OR public.is_staff_member(school_id) OR claimed_by_uid = auth.uid()
);
DROP POLICY IF EXISTS portal_invites_insert ON public.portal_invites;
CREATE POLICY portal_invites_insert ON public.portal_invites FOR INSERT WITH CHECK (
  public.is_platform_admin() OR public.is_school_admin(school_id) OR (public.is_staff_member(school_id) AND role = 'Parent')
);
DROP POLICY IF EXISTS portal_invites_update ON public.portal_invites;
CREATE POLICY portal_invites_update ON public.portal_invites FOR UPDATE USING (
  public.is_platform_admin() OR public.is_school_admin(school_id) OR (public.is_staff_member(school_id) AND role = 'Parent')
) WITH CHECK (
  public.is_platform_admin() OR public.is_school_admin(school_id) OR (public.is_staff_member(school_id) AND role = 'Parent')
);
DROP POLICY IF EXISTS portal_invites_delete ON public.portal_invites;
CREATE POLICY portal_invites_delete ON public.portal_invites FOR DELETE USING (
  public.is_platform_admin() OR public.is_school_admin(school_id)
);

DROP POLICY IF EXISTS public_invite_meta_select ON public.public_invite_meta;
CREATE POLICY public_invite_meta_select ON public.public_invite_meta FOR SELECT USING (true);
DROP POLICY IF EXISTS public_invite_meta_write ON public.public_invite_meta;
CREATE POLICY public_invite_meta_write ON public.public_invite_meta FOR ALL USING (
  public.is_platform_admin() OR public.is_school_admin(school_id)
) WITH CHECK (public.is_platform_admin() OR public.is_school_admin(school_id));

DROP POLICY IF EXISTS staff_applications_select ON public.staff_applications;
CREATE POLICY staff_applications_select ON public.staff_applications FOR SELECT USING (
  public.is_platform_admin() OR public.is_school_admin(school_id) OR applicant_uid = auth.uid()
);
DROP POLICY IF EXISTS staff_applications_insert ON public.staff_applications;
CREATE POLICY staff_applications_insert ON public.staff_applications FOR INSERT WITH CHECK (applicant_uid = auth.uid());
DROP POLICY IF EXISTS staff_applications_update ON public.staff_applications;
CREATE POLICY staff_applications_update ON public.staff_applications FOR UPDATE USING (
  public.is_platform_admin() OR public.is_school_admin(school_id)
) WITH CHECK (public.is_platform_admin() OR public.is_school_admin(school_id));
DROP POLICY IF EXISTS staff_applications_delete ON public.staff_applications;
CREATE POLICY staff_applications_delete ON public.staff_applications FOR DELETE USING (
  public.is_platform_admin() OR public.is_school_admin(school_id)
);

DROP POLICY IF EXISTS platform_activities_select ON public.platform_activities;
CREATE POLICY platform_activities_select ON public.platform_activities FOR SELECT USING (public.is_platform_admin());
DROP POLICY IF EXISTS platform_activities_insert ON public.platform_activities;
CREATE POLICY platform_activities_insert ON public.platform_activities FOR INSERT WITH CHECK (
  public.is_platform_admin() OR auth.uid() IS NOT NULL OR action = 'SCHOOL_APPLICATION_SUBMITTED'
);

DROP POLICY IF EXISTS patronage_leads_select ON public.patronage_leads;
CREATE POLICY patronage_leads_select ON public.patronage_leads FOR SELECT USING (public.is_platform_admin());
DROP POLICY IF EXISTS patronage_leads_insert ON public.patronage_leads;
CREATE POLICY patronage_leads_insert ON public.patronage_leads FOR INSERT WITH CHECK (status = 'new');
DROP POLICY IF EXISTS patronage_leads_update ON public.patronage_leads;
CREATE POLICY patronage_leads_update ON public.patronage_leads FOR UPDATE USING (public.is_platform_admin()) WITH CHECK (public.is_platform_admin());
DROP POLICY IF EXISTS patronage_leads_delete ON public.patronage_leads;
CREATE POLICY patronage_leads_delete ON public.patronage_leads FOR DELETE USING (public.is_platform_admin());

DROP POLICY IF EXISTS support_tickets_select ON public.support_tickets;
CREATE POLICY support_tickets_select ON public.support_tickets FOR SELECT USING (
  public.is_platform_admin() OR created_by_uid = auth.uid() OR public.is_school_admin(school_id)
);
DROP POLICY IF EXISTS support_tickets_insert ON public.support_tickets;
CREATE POLICY support_tickets_insert ON public.support_tickets FOR INSERT WITH CHECK (auth.uid() = created_by_uid);
DROP POLICY IF EXISTS support_tickets_update ON public.support_tickets;
CREATE POLICY support_tickets_update ON public.support_tickets FOR UPDATE USING (public.is_platform_admin()) WITH CHECK (public.is_platform_admin());

-- ------------------------------------------------------------------------------
-- 7. RLS POLICIES — MULTI-TENANT SCHOOL TABLES
-- ------------------------------------------------------------------------------

-- Admin-managed structural tables
DROP POLICY IF EXISTS academic_years_select ON public.academic_years;
CREATE POLICY academic_years_select ON public.academic_years FOR SELECT USING (public.is_platform_admin() OR public.is_active_member(school_id));
DROP POLICY IF EXISTS academic_years_write ON public.academic_years;
CREATE POLICY academic_years_write ON public.academic_years FOR ALL USING (public.is_school_admin(school_id)) WITH CHECK (public.is_school_admin(school_id));

DROP POLICY IF EXISTS terms_select ON public.terms;
CREATE POLICY terms_select ON public.terms FOR SELECT USING (public.is_platform_admin() OR public.is_active_member(school_id));
DROP POLICY IF EXISTS terms_write ON public.terms;
CREATE POLICY terms_write ON public.terms FOR ALL USING (public.is_school_admin(school_id)) WITH CHECK (public.is_school_admin(school_id));

DROP POLICY IF EXISTS classes_select ON public.classes;
CREATE POLICY classes_select ON public.classes FOR SELECT USING (public.is_platform_admin() OR public.is_active_member(school_id));
DROP POLICY IF EXISTS classes_write ON public.classes;
CREATE POLICY classes_write ON public.classes FOR ALL USING (public.is_school_admin(school_id)) WITH CHECK (public.is_school_admin(school_id));

DROP POLICY IF EXISTS subjects_select ON public.subjects;
CREATE POLICY subjects_select ON public.subjects FOR SELECT USING (public.is_platform_admin() OR public.is_active_member(school_id));
DROP POLICY IF EXISTS subjects_write ON public.subjects;
CREATE POLICY subjects_write ON public.subjects FOR ALL USING (public.is_school_admin(school_id)) WITH CHECK (public.is_school_admin(school_id));

DROP POLICY IF EXISTS timetables_select ON public.timetables;
CREATE POLICY timetables_select ON public.timetables FOR SELECT USING (public.is_platform_admin() OR public.is_active_member(school_id));
DROP POLICY IF EXISTS timetables_write ON public.timetables;
CREATE POLICY timetables_write ON public.timetables FOR ALL USING (public.is_academic_member(school_id)) WITH CHECK (public.is_academic_member(school_id));

-- Students, Guardians & Staff (Parent/Student isolation via is_linked_student)
DROP POLICY IF EXISTS students_select ON public.students;
CREATE POLICY students_select ON public.students FOR SELECT USING (
  public.is_platform_admin() OR public.is_staff_member(school_id) OR public.is_linked_student(school_id, id)
);
DROP POLICY IF EXISTS students_write ON public.students;
CREATE POLICY students_write ON public.students FOR ALL USING (public.is_staff_member(school_id)) WITH CHECK (public.is_staff_member(school_id));

DROP POLICY IF EXISTS guardians_select ON public.guardians;
CREATE POLICY guardians_select ON public.guardians FOR SELECT USING (public.is_platform_admin() OR public.is_staff_member(school_id));
DROP POLICY IF EXISTS guardians_write ON public.guardians;
CREATE POLICY guardians_write ON public.guardians FOR ALL USING (public.is_staff_member(school_id)) WITH CHECK (public.is_staff_member(school_id));

DROP POLICY IF EXISTS employees_select ON public.employees;
CREATE POLICY employees_select ON public.employees FOR SELECT USING (public.is_platform_admin() OR public.is_staff_member(school_id));
DROP POLICY IF EXISTS employees_write ON public.employees;
CREATE POLICY employees_write ON public.employees FOR ALL USING (public.is_school_admin(school_id)) WITH CHECK (public.is_school_admin(school_id));

-- Exams & Marks
DROP POLICY IF EXISTS exams_select ON public.exams;
CREATE POLICY exams_select ON public.exams FOR SELECT USING (public.is_platform_admin() OR public.is_active_member(school_id));
DROP POLICY IF EXISTS exams_write ON public.exams;
CREATE POLICY exams_write ON public.exams FOR ALL USING (public.is_academic_member(school_id)) WITH CHECK (public.is_academic_member(school_id));

DROP POLICY IF EXISTS marks_select ON public.marks;
CREATE POLICY marks_select ON public.marks FOR SELECT USING (
  public.is_platform_admin() OR public.is_staff_member(school_id) OR public.is_linked_student(school_id, student_id)
);
DROP POLICY IF EXISTS marks_write ON public.marks;
CREATE POLICY marks_write ON public.marks FOR ALL USING (public.is_academic_member(school_id)) WITH CHECK (public.is_academic_member(school_id));

-- Finance & Accounting
DROP POLICY IF EXISTS fee_structures_select ON public.fee_structures;
CREATE POLICY fee_structures_select ON public.fee_structures FOR SELECT USING (public.is_platform_admin() OR public.is_active_member(school_id));
DROP POLICY IF EXISTS fee_structures_write ON public.fee_structures;
CREATE POLICY fee_structures_write ON public.fee_structures FOR ALL USING (public.is_finance_member(school_id)) WITH CHECK (public.is_finance_member(school_id));

DROP POLICY IF EXISTS invoices_select ON public.invoices;
CREATE POLICY invoices_select ON public.invoices FOR SELECT USING (
  public.is_platform_admin() OR public.is_staff_member(school_id) OR public.is_linked_student(school_id, student_id)
);
DROP POLICY IF EXISTS invoices_write ON public.invoices;
CREATE POLICY invoices_write ON public.invoices FOR ALL USING (public.is_finance_member(school_id)) WITH CHECK (public.is_finance_member(school_id));

DROP POLICY IF EXISTS payments_select ON public.payments;
CREATE POLICY payments_select ON public.payments FOR SELECT USING (
  public.is_platform_admin() OR public.is_staff_member(school_id) OR public.is_linked_student(school_id, student_id)
);
DROP POLICY IF EXISTS payments_insert ON public.payments;
CREATE POLICY payments_insert ON public.payments FOR INSERT WITH CHECK (
  public.is_finance_member(school_id) OR public.is_linked_student(school_id, student_id)
);
DROP POLICY IF EXISTS payments_update_delete ON public.payments;
CREATE POLICY payments_update_delete ON public.payments FOR UPDATE USING (public.is_finance_member(school_id)) WITH CHECK (public.is_finance_member(school_id));
DROP POLICY IF EXISTS payments_delete ON public.payments;
CREATE POLICY payments_delete ON public.payments FOR DELETE USING (public.is_finance_member(school_id));

DROP POLICY IF EXISTS chart_of_accounts_access ON public.chart_of_accounts;
CREATE POLICY chart_of_accounts_access ON public.chart_of_accounts FOR ALL USING (public.is_finance_member(school_id)) WITH CHECK (public.is_finance_member(school_id));

DROP POLICY IF EXISTS journal_entries_access ON public.journal_entries;
CREATE POLICY journal_entries_access ON public.journal_entries FOR ALL USING (public.is_finance_member(school_id)) WITH CHECK (public.is_finance_member(school_id));

DROP POLICY IF EXISTS expenses_access ON public.expenses;
CREATE POLICY expenses_access ON public.expenses FOR ALL USING (public.is_finance_member(school_id)) WITH CHECK (public.is_finance_member(school_id));

DROP POLICY IF EXISTS payroll_runs_access ON public.payroll_runs;
CREATE POLICY payroll_runs_access ON public.payroll_runs FOR ALL USING (public.is_finance_member(school_id)) WITH CHECK (public.is_finance_member(school_id));

-- Attendance, SMS & Campus Operations
DROP POLICY IF EXISTS attendance_select ON public.attendance;
CREATE POLICY attendance_select ON public.attendance FOR SELECT USING (
  public.is_platform_admin() OR public.is_staff_member(school_id) OR (attendance_type = 'student' AND public.is_linked_student(school_id, target_id))
);
DROP POLICY IF EXISTS attendance_write ON public.attendance;
CREATE POLICY attendance_write ON public.attendance FOR ALL USING (public.is_academic_member(school_id)) WITH CHECK (public.is_academic_member(school_id));

DROP POLICY IF EXISTS sms_logs_access ON public.sms_logs;
CREATE POLICY sms_logs_access ON public.sms_logs FOR ALL USING (public.is_staff_member(school_id)) WITH CHECK (public.is_staff_member(school_id));

DROP POLICY IF EXISTS library_books_select ON public.library_books;
CREATE POLICY library_books_select ON public.library_books FOR SELECT USING (public.is_active_member(school_id));
DROP POLICY IF EXISTS library_books_write ON public.library_books;
CREATE POLICY library_books_write ON public.library_books FOR ALL USING (public.is_staff_member(school_id)) WITH CHECK (public.is_staff_member(school_id));

DROP POLICY IF EXISTS book_issues_select ON public.book_issues;
CREATE POLICY book_issues_select ON public.book_issues FOR SELECT USING (public.is_active_member(school_id));
DROP POLICY IF EXISTS book_issues_write ON public.book_issues;
CREATE POLICY book_issues_write ON public.book_issues FOR ALL USING (public.is_staff_member(school_id)) WITH CHECK (public.is_staff_member(school_id));

DROP POLICY IF EXISTS inventory_access ON public.inventory;
CREATE POLICY inventory_access ON public.inventory FOR ALL USING (public.is_staff_member(school_id)) WITH CHECK (public.is_staff_member(school_id));

DROP POLICY IF EXISTS vehicles_select ON public.vehicles;
CREATE POLICY vehicles_select ON public.vehicles FOR SELECT USING (public.is_active_member(school_id));
DROP POLICY IF EXISTS vehicles_write ON public.vehicles;
CREATE POLICY vehicles_write ON public.vehicles FOR ALL USING (public.is_staff_member(school_id)) WITH CHECK (public.is_staff_member(school_id));

DROP POLICY IF EXISTS boarding_houses_select ON public.boarding_houses;
CREATE POLICY boarding_houses_select ON public.boarding_houses FOR SELECT USING (public.is_active_member(school_id));
DROP POLICY IF EXISTS boarding_houses_write ON public.boarding_houses;
CREATE POLICY boarding_houses_write ON public.boarding_houses FOR ALL USING (public.is_staff_member(school_id)) WITH CHECK (public.is_staff_member(school_id));

DROP POLICY IF EXISTS learning_materials_select ON public.learning_materials;
CREATE POLICY learning_materials_select ON public.learning_materials FOR SELECT USING (public.is_active_member(school_id));
DROP POLICY IF EXISTS learning_materials_write ON public.learning_materials;
CREATE POLICY learning_materials_write ON public.learning_materials FOR ALL USING (public.is_academic_member(school_id)) WITH CHECK (public.is_academic_member(school_id));

DROP POLICY IF EXISTS welfare_records_access ON public.welfare_records;
CREATE POLICY welfare_records_access ON public.welfare_records FOR ALL USING (public.is_staff_member(school_id)) WITH CHECK (public.is_staff_member(school_id));

DROP POLICY IF EXISTS notifications_select_update ON public.notifications;
CREATE POLICY notifications_select_update ON public.notifications FOR SELECT USING (public.is_active_member(school_id));
DROP POLICY IF EXISTS notifications_update ON public.notifications;
CREATE POLICY notifications_update ON public.notifications FOR UPDATE USING (public.is_active_member(school_id)) WITH CHECK (public.is_active_member(school_id));
DROP POLICY IF EXISTS notifications_insert_delete ON public.notifications;
CREATE POLICY notifications_insert_delete ON public.notifications FOR INSERT WITH CHECK (public.is_staff_member(school_id));
DROP POLICY IF EXISTS notifications_delete ON public.notifications;
CREATE POLICY notifications_delete ON public.notifications FOR DELETE USING (public.is_staff_member(school_id));

DROP POLICY IF EXISTS audit_logs_select ON public.audit_logs;
CREATE POLICY audit_logs_select ON public.audit_logs FOR SELECT USING (public.is_school_admin(school_id));
DROP POLICY IF EXISTS audit_logs_insert ON public.audit_logs;
CREATE POLICY audit_logs_insert ON public.audit_logs FOR INSERT WITH CHECK (public.is_active_member(school_id));

DROP POLICY IF EXISTS role_permissions_access ON public.role_permissions;
CREATE POLICY role_permissions_access ON public.role_permissions FOR ALL USING (public.is_school_admin(school_id)) WITH CHECK (public.is_school_admin(school_id));

DROP POLICY IF EXISTS complaints_select ON public.complaints;
CREATE POLICY complaints_select ON public.complaints FOR SELECT USING (
  public.is_platform_admin() OR public.is_school_admin(school_id) OR submitted_by_uid = auth.uid()
);
DROP POLICY IF EXISTS complaints_insert ON public.complaints;
CREATE POLICY complaints_insert ON public.complaints FOR INSERT WITH CHECK (
  public.is_active_member(school_id) AND submitted_by_uid = auth.uid()
);
DROP POLICY IF EXISTS complaints_update ON public.complaints;
CREATE POLICY complaints_update ON public.complaints FOR UPDATE USING (public.is_school_admin(school_id)) WITH CHECK (public.is_school_admin(school_id));

DROP POLICY IF EXISTS chat_messages_select ON public.chat_messages;
CREATE POLICY chat_messages_select ON public.chat_messages FOR SELECT USING (public.is_staff_member(school_id));
DROP POLICY IF EXISTS chat_messages_insert ON public.chat_messages;
CREATE POLICY chat_messages_insert ON public.chat_messages FOR INSERT WITH CHECK (
  public.is_staff_member(school_id) AND sender_uid = auth.uid()
);
DROP POLICY IF EXISTS chat_messages_delete ON public.chat_messages;
CREATE POLICY chat_messages_delete ON public.chat_messages FOR DELETE USING (
  public.is_school_admin(school_id) OR sender_uid = auth.uid()
);

-- ------------------------------------------------------------------------------
-- 8. REALTIME SUBSCRIPTIONS PUBLICATION (IDEMPOTENT)
-- ------------------------------------------------------------------------------

DO $$
DECLARE
  tbl text;
  tbls text[] := ARRAY[
    'schools', 'school_members', 'staff_applications', 'academic_years', 'terms',
    'classes', 'subjects', 'timetables', 'students', 'guardians', 'employees',
    'exams', 'marks', 'fee_structures', 'invoices', 'payments',
    'chart_of_accounts', 'journal_entries', 'expenses', 'payroll_runs',
    'attendance', 'sms_logs', 'library_books', 'book_issues', 'inventory',
    'vehicles', 'boarding_houses', 'learning_materials', 'welfare_records',
    'notifications', 'audit_logs', 'role_permissions', 'complaints', 'chat_messages'
  ];
BEGIN
  FOREACH tbl IN ARRAY tbls LOOP
    BEGIN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', tbl);
    EXCEPTION
      WHEN duplicate_object THEN NULL;
      WHEN undefined_object THEN NULL;
    END;
  END LOOP;
END;
$$;
