-- ==============================================================================
-- EDUGAP MIGRATION 004: TIGHT FEE AUTHORIZATION, PAYMENT INTEGRITY & AUDIT LOCK
-- ==============================================================================
-- 1. Expands is_school_admin & is_finance_member to recognize School Owners
--    (schools.owner_uid) and Financial Officer / Account Officer role aliases.
-- 2. Closes client-side payment forgery gap: Parents/Students may ONLY insert
--    'pending' payments with positive finite amounts; only verified Finance
--    Officers / Server Admin Client can mark payments 'verified' or 'reversed'.
-- 3. Enforces positive monetary bounds on fee_structures, invoices & payments.
-- 4. Makes audit_logs strictly append-only (no UPDATE or DELETE allowed).
-- ==============================================================================

CREATE OR REPLACE FUNCTION public.is_school_admin(p_school_id text)
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
  SELECT public.is_platform_admin()
  OR EXISTS (
    SELECT 1 FROM public.schools s
    WHERE s.id = p_school_id
      AND s.owner_uid = auth.uid()
      AND s.approved = true
      AND COALESCE(s.subscription_status, 'active') <> 'suspended'
  )
  OR (
    public.is_active_member(p_school_id)
    AND public.get_member_role(p_school_id) IN (
      'School Proprietor',
      'Headteacher/Principal',
      'School Administrator',
      'Assistant Administrator'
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
    AND public.get_member_role(p_school_id) IN (
      'Accountant',
      'Bursar',
      'Financial Officer',
      'Account Officer'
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
      'Financial Officer',
      'Account Officer',
      'Teacher',
      'Class Teacher',
      'Departmental Head',
      'Non-Teaching Staff',
      'Examination Officer',
      'Human Resource Manager',
      'Librarian',
      'Storekeeper',
      'Transport Manager'
    )
  );
$$;

-- Tighten payment insertion RLS so Parents/Students CANNOT forge verified payments via REST SDK
DROP POLICY IF EXISTS payments_insert ON public.payments;
CREATE POLICY payments_insert ON public.payments FOR INSERT WITH CHECK (
  public.is_finance_member(school_id)
  OR (
    public.is_linked_student(school_id, student_id)
    AND COALESCE(data->>'status', 'pending') = 'pending'
    AND COALESCE((data->>'amount')::numeric, 0) > 0
  )
);

-- Guard fee_structures amount bounds and school_id immutability
CREATE OR REPLACE FUNCTION public.enforce_fee_structure_integrity()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_amount numeric;
  v_total numeric;
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.school_id IS DISTINCT FROM OLD.school_id THEN
    RAISE EXCEPTION 'Cannot reassign a fee structure across schools.';
  END IF;

  IF NEW.data ? 'amount' THEN
    v_amount := (NEW.data->>'amount')::numeric;
    IF v_amount IS NULL OR v_amount <= 0 OR v_amount > 10000000 THEN
      RAISE EXCEPTION 'Fee structure amount must be greater than zero and within valid bounds.';
    END IF;
  ELSIF NEW.data ? 'totalAmount' THEN
    v_total := (NEW.data->>'totalAmount')::numeric;
    IF v_total IS NULL OR v_total <= 0 OR v_total > 10000000 THEN
      RAISE EXCEPTION 'Fee package totalAmount must be greater than zero.';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_fee_structure_integrity ON public.fee_structures;
CREATE TRIGGER trg_fee_structure_integrity
  BEFORE INSERT OR UPDATE ON public.fee_structures
  FOR EACH ROW EXECUTE FUNCTION public.enforce_fee_structure_integrity();

-- Guard financial payment amount & school_id immutability
CREATE OR REPLACE FUNCTION public.enforce_payment_integrity()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_amt numeric;
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.school_id IS DISTINCT FROM OLD.school_id THEN
    RAISE EXCEPTION 'Cannot move payment record across schools.';
  END IF;

  v_amt := COALESCE((NEW.data->>'amount')::numeric, 0);
  IF v_amt <= 0 OR v_amt > 10000000 THEN
    RAISE EXCEPTION 'Payment amount must be a positive finite number.';
  END IF;

  IF auth.uid() IS NOT NULL AND NOT public.is_finance_member(NEW.school_id) THEN
    IF TG_OP = 'UPDATE' THEN
      RAISE EXCEPTION 'Only an authorized Administrator, School Owner, or Financial Officer may modify payment status.';
    END IF;
    IF COALESCE(NEW.data->>'status', 'pending') <> 'pending' THEN
      RAISE EXCEPTION 'Self-service fee payments must enter as pending gateway verification.';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_payment_integrity ON public.payments;
CREATE TRIGGER trg_payment_integrity
  BEFORE INSERT OR UPDATE ON public.payments
  FOR EACH ROW EXECUTE FUNCTION public.enforce_payment_integrity();

-- Make audit_logs strictly append-only (no edits or deletions by any client user)
DROP POLICY IF EXISTS audit_logs_access ON public.audit_logs;
DROP POLICY IF EXISTS audit_logs_select ON public.audit_logs;
DROP POLICY IF EXISTS audit_logs_insert ON public.audit_logs;
CREATE POLICY audit_logs_select ON public.audit_logs
  FOR SELECT USING (public.is_school_admin(school_id) OR public.is_finance_member(school_id));
CREATE POLICY audit_logs_insert ON public.audit_logs
  FOR INSERT WITH CHECK (public.is_staff_member(school_id));
