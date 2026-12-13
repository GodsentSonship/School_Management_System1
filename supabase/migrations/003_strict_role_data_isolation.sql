-- ==============================================================================
-- EDUGAP STRICT PER-ROLE DATA ISOLATION & ROW LEVEL SECURITY (MIGRATION 003)
-- Run in Supabase SQL Editor after 001_edugap_schema_and_rls.sql and 002_*.sql.
-- Enforces strict least-privilege isolation across Parent, Student, Teacher,
-- HR Manager, Accountant, Examination Officer, Librarian, Storekeeper,
-- Transport Manager, Non-Teaching Staff, and School Administrator accounts.
-- Safe & idempotent.
-- ==============================================================================

-- ------------------------------------------------------------------------------
-- 1. ROLE & OWNERSHIP HELPER FUNCTIONS (SECURITY DEFINER, NO RECURSION)
-- ------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.is_hr_member(p_school_id text)
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
  SELECT public.is_school_admin(p_school_id) OR (
    public.is_active_member(p_school_id)
    AND public.get_member_role(p_school_id) = 'Human Resource Manager'
  );
$$;

CREATE OR REPLACE FUNCTION public.is_exam_officer(p_school_id text)
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
  SELECT public.is_active_member(p_school_id)
    AND public.get_member_role(p_school_id) = 'Examination Officer';
$$;

CREATE OR REPLACE FUNCTION public.is_library_member(p_school_id text)
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
  SELECT public.is_school_admin(p_school_id) OR (
    public.is_active_member(p_school_id)
    AND public.get_member_role(p_school_id) = 'Librarian'
  );
$$;

CREATE OR REPLACE FUNCTION public.is_inventory_member(p_school_id text)
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
  SELECT public.is_school_admin(p_school_id) OR (
    public.is_active_member(p_school_id)
    AND public.get_member_role(p_school_id) = 'Storekeeper'
  );
$$;

CREATE OR REPLACE FUNCTION public.is_transport_member(p_school_id text)
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
  SELECT public.is_school_admin(p_school_id) OR (
    public.is_active_member(p_school_id)
    AND public.get_member_role(p_school_id) = 'Transport Manager'
  );
$$;

CREATE OR REPLACE FUNCTION public.is_teacher_role(p_school_id text)
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
  SELECT public.is_active_member(p_school_id)
    AND public.get_member_role(p_school_id) IN ('Teacher', 'Class Teacher');
$$;

CREATE OR REPLACE FUNCTION public.get_member_employee_id(p_school_id text)
RETURNS text
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
  SELECT COALESCE(
    (
      SELECT nullif(trim(sm.employee_id), '')
      FROM public.school_members sm
      WHERE sm.school_id = p_school_id
        AND sm.uid = auth.uid()
        AND sm.status = 'active'
      LIMIT 1
    ),
    (
      SELECT e.id
      FROM public.employees e
      WHERE e.school_id = p_school_id
        AND lower(coalesce(e.email, '')) = lower(coalesce(auth.jwt() ->> 'email', ''))
      LIMIT 1
    )
  );
$$;

CREATE OR REPLACE FUNCTION public.is_teacher_assigned_class(p_school_id text, p_class_id text)
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
  SELECT
    p_class_id IS NOT NULL
    AND trim(p_class_id) <> ''
    AND public.is_teacher_role(p_school_id)
    AND public.get_member_employee_id(p_school_id) IS NOT NULL
    AND (
      EXISTS (
        SELECT 1 FROM public.classes c
        WHERE c.school_id = p_school_id
          AND c.id = p_class_id
          AND (
            c.data ->> 'classTeacherId' = public.get_member_employee_id(p_school_id)
            OR (
              jsonb_typeof(c.data -> 'classTeacherIds') = 'array'
              AND (c.data -> 'classTeacherIds') ? public.get_member_employee_id(p_school_id)
            )
          )
      )
      OR EXISTS (
        SELECT 1 FROM public.employees e
        WHERE e.school_id = p_school_id
          AND e.id = public.get_member_employee_id(p_school_id)
          AND jsonb_typeof(e.data -> 'assignedClassIds') = 'array'
          AND (e.data -> 'assignedClassIds') ? p_class_id
      )
      OR EXISTS (
        SELECT 1 FROM public.timetables t
        WHERE t.school_id = p_school_id
          AND t.data ->> 'classId' = p_class_id
          AND t.data ->> 'teacherId' = public.get_member_employee_id(p_school_id)
      )
      OR EXISTS (
        SELECT 1 FROM public.subjects s
        WHERE s.school_id = p_school_id
          AND (
            s.data ->> 'teacherId' = public.get_member_employee_id(p_school_id)
            OR (
              jsonb_typeof(s.data -> 'teacherIds') = 'array'
              AND (s.data -> 'teacherIds') ? public.get_member_employee_id(p_school_id)
            )
          )
          AND jsonb_typeof(s.data -> 'classIds') = 'array'
          AND (s.data -> 'classIds') ? p_class_id
      )
    );
$$;

CREATE OR REPLACE FUNCTION public.is_teacher_assigned_student(p_school_id text, p_student_id text)
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.students st
    WHERE st.school_id = p_school_id
      AND st.id = p_student_id
      AND public.is_teacher_assigned_class(p_school_id, st.data ->> 'classId')
  );
$$;

CREATE OR REPLACE FUNCTION public.is_linked_ward_class(p_school_id text, p_class_id text)
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
  SELECT public.is_active_member(p_school_id)
    AND p_class_id IS NOT NULL
    AND EXISTS (
      SELECT 1 FROM public.students st
      WHERE st.school_id = p_school_id
        AND st.data ->> 'classId' = p_class_id
        AND public.is_linked_student(p_school_id, st.id)
    );
$$;

-- Safe non-sensitive colleague directory for Staff Chat & Timetable selectors
-- Never returns salary, allowance, bank account, or SSNIT numbers.
CREATE OR REPLACE FUNCTION public.list_staff_directory_public(p_school_id text)
RETURNS TABLE (
  id text,
  school_id text,
  full_name text,
  role_title text,
  category text,
  email text,
  status text
)
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
  SELECT
    e.id,
    e.school_id,
    coalesce(e.data ->> 'fullName', '') AS full_name,
    coalesce(e.data ->> 'roleTitle', '') AS role_title,
    coalesce(e.data ->> 'category', 'Teaching') AS category,
    coalesce(e.email, e.data ->> 'email', '') AS email,
    coalesce(e.data ->> 'status', 'active') AS status
  FROM public.employees e
  WHERE e.school_id = p_school_id
    AND public.is_staff_member(p_school_id);
$$;

GRANT EXECUTE ON FUNCTION public.list_staff_directory_public(text) TO authenticated;

-- ------------------------------------------------------------------------------
-- 2. TIGHTENED ROW LEVEL SECURITY POLICIES
-- ------------------------------------------------------------------------------

-- School Memberships: own row, HR Manager, School Admins, or Platform Owner
DROP POLICY IF EXISTS school_members_select ON public.school_members;
CREATE POLICY school_members_select ON public.school_members FOR SELECT USING (
  public.is_platform_admin() OR uid = auth.uid() OR public.is_hr_member(school_id)
);

-- Portal Invites: School Admins / Platform Owner (and user's own claimed invite)
DROP POLICY IF EXISTS portal_invites_select ON public.portal_invites;
CREATE POLICY portal_invites_select ON public.portal_invites FOR SELECT USING (
  public.is_platform_admin() OR public.is_school_admin(school_id) OR claimed_by_uid = auth.uid()
);
DROP POLICY IF EXISTS portal_invites_insert ON public.portal_invites;
CREATE POLICY portal_invites_insert ON public.portal_invites FOR INSERT WITH CHECK (
  public.is_platform_admin() OR public.is_school_admin(school_id)
);
DROP POLICY IF EXISTS portal_invites_update ON public.portal_invites;
CREATE POLICY portal_invites_update ON public.portal_invites FOR UPDATE USING (
  public.is_platform_admin() OR public.is_school_admin(school_id)
) WITH CHECK (
  public.is_platform_admin() OR public.is_school_admin(school_id)
);

-- Students: STRICT role & class/ward scoping; only School Admins mutate student records
DROP POLICY IF EXISTS students_select ON public.students;
CREATE POLICY students_select ON public.students FOR SELECT USING (
  public.is_platform_admin()
  OR public.is_school_admin(school_id)
  OR public.is_finance_member(school_id)
  OR public.is_library_member(school_id)
  OR public.is_exam_officer(school_id)
  OR (public.is_teacher_role(school_id) AND public.is_teacher_assigned_class(school_id, data ->> 'classId'))
  OR public.is_linked_student(school_id, id)
);
DROP POLICY IF EXISTS students_write ON public.students;
CREATE POLICY students_write ON public.students FOR ALL USING (
  public.is_platform_admin() OR public.is_school_admin(school_id)
) WITH CHECK (
  public.is_platform_admin() OR public.is_school_admin(school_id)
);

-- Guardians: School Admins & Platform Owner ONLY
DROP POLICY IF EXISTS guardians_select ON public.guardians;
CREATE POLICY guardians_select ON public.guardians FOR SELECT USING (
  public.is_platform_admin() OR public.is_school_admin(school_id)
);
DROP POLICY IF EXISTS guardians_write ON public.guardians;
CREATE POLICY guardians_write ON public.guardians FOR ALL USING (
  public.is_platform_admin() OR public.is_school_admin(school_id)
) WITH CHECK (
  public.is_platform_admin() OR public.is_school_admin(school_id)
);

-- Employees: Compensation & full rows strictly limited to HR Manager, School Admins, or self;
-- colleague directory lookups use list_staff_directory_public()
DROP POLICY IF EXISTS employees_select ON public.employees;
CREATE POLICY employees_select ON public.employees FOR SELECT USING (
  public.is_platform_admin()
  OR public.is_hr_member(school_id)
  OR (
    public.is_staff_member(school_id)
    AND (
      id = public.get_member_employee_id(school_id)
      OR lower(coalesce(email, '')) = lower(coalesce(auth.jwt() ->> 'email', ''))
    )
  )
);
DROP POLICY IF EXISTS employees_write ON public.employees;
CREATE POLICY employees_write ON public.employees FOR ALL USING (
  public.is_platform_admin() OR public.is_hr_member(school_id)
) WITH CHECK (
  public.is_platform_admin() OR public.is_hr_member(school_id)
);

-- Exams & Marks: Parents/Students ONLY see published/locked exams & own marks;
-- Teachers ONLY read/write marks for their explicitly assigned students
DROP POLICY IF EXISTS exams_select ON public.exams;
CREATE POLICY exams_select ON public.exams FOR SELECT USING (
  public.is_platform_admin()
  OR public.is_academic_member(school_id)
  OR (
    public.is_active_member(school_id)
    AND coalesce(data ->> 'status', '') IN ('published', 'locked')
  )
);
DROP POLICY IF EXISTS exams_write ON public.exams;
CREATE POLICY exams_write ON public.exams FOR ALL USING (
  public.is_platform_admin() OR public.is_school_admin(school_id) OR public.is_exam_officer(school_id)
) WITH CHECK (
  public.is_platform_admin() OR public.is_school_admin(school_id) OR public.is_exam_officer(school_id)
);

DROP POLICY IF EXISTS marks_select ON public.marks;
CREATE POLICY marks_select ON public.marks FOR SELECT USING (
  public.is_platform_admin()
  OR public.is_school_admin(school_id)
  OR public.is_exam_officer(school_id)
  OR (public.is_teacher_role(school_id) AND public.is_teacher_assigned_student(school_id, student_id))
  OR (
    public.is_linked_student(school_id, student_id)
    AND EXISTS (
      SELECT 1 FROM public.exams ex
      WHERE ex.school_id = marks.school_id
        AND ex.id = (marks.data ->> 'examId')
        AND coalesce(ex.data ->> 'status', '') IN ('published', 'locked')
    )
  )
);
DROP POLICY IF EXISTS marks_write ON public.marks;
CREATE POLICY marks_write ON public.marks FOR ALL USING (
  public.is_platform_admin()
  OR public.is_school_admin(school_id)
  OR public.is_exam_officer(school_id)
  OR (public.is_teacher_role(school_id) AND public.is_teacher_assigned_student(school_id, student_id))
) WITH CHECK (
  public.is_platform_admin()
  OR public.is_school_admin(school_id)
  OR public.is_exam_officer(school_id)
  OR (public.is_teacher_role(school_id) AND public.is_teacher_assigned_student(school_id, student_id))
);

-- Timetables & Learning Materials: scoped to academic staff + linked ward classes
DROP POLICY IF EXISTS timetables_select ON public.timetables;
CREATE POLICY timetables_select ON public.timetables FOR SELECT USING (
  public.is_platform_admin()
  OR public.is_academic_member(school_id)
  OR public.is_linked_ward_class(school_id, data ->> 'classId')
);
DROP POLICY IF EXISTS timetables_write ON public.timetables;
CREATE POLICY timetables_write ON public.timetables FOR ALL USING (
  public.is_platform_admin() OR public.is_school_admin(school_id) OR public.is_exam_officer(school_id)
) WITH CHECK (
  public.is_platform_admin() OR public.is_school_admin(school_id) OR public.is_exam_officer(school_id)
);

DROP POLICY IF EXISTS learning_materials_select ON public.learning_materials;
CREATE POLICY learning_materials_select ON public.learning_materials FOR SELECT USING (
  public.is_platform_admin()
  OR public.is_school_admin(school_id)
  OR public.is_exam_officer(school_id)
  OR (
    public.is_teacher_role(school_id)
    AND (
      coalesce(data ->> 'classId', '') = ''
      OR public.is_teacher_assigned_class(school_id, data ->> 'classId')
    )
  )
  OR (
    public.is_active_member(school_id)
    AND public.get_member_role(school_id) IN ('Parent', 'Student')
    AND (
      coalesce(data ->> 'classId', '') = ''
      OR public.is_linked_ward_class(school_id, data ->> 'classId')
    )
  )
);
DROP POLICY IF EXISTS learning_materials_write ON public.learning_materials;
CREATE POLICY learning_materials_write ON public.learning_materials FOR ALL USING (
  public.is_platform_admin()
  OR public.is_school_admin(school_id)
  OR public.is_exam_officer(school_id)
  OR (
    public.is_teacher_role(school_id)
    AND (
      coalesce(data ->> 'classId', '') = ''
      OR public.is_teacher_assigned_class(school_id, data ->> 'classId')
    )
  )
) WITH CHECK (
  public.is_platform_admin()
  OR public.is_school_admin(school_id)
  OR public.is_exam_officer(school_id)
  OR (
    public.is_teacher_role(school_id)
    AND (
      coalesce(data ->> 'classId', '') = ''
      OR public.is_teacher_assigned_class(school_id, data ->> 'classId')
    )
  )
);

-- Invoices, Payments & Payroll Runs
DROP POLICY IF EXISTS invoices_select ON public.invoices;
CREATE POLICY invoices_select ON public.invoices FOR SELECT USING (
  public.is_platform_admin() OR public.is_finance_member(school_id) OR public.is_linked_student(school_id, student_id)
);

DROP POLICY IF EXISTS payments_select ON public.payments;
CREATE POLICY payments_select ON public.payments FOR SELECT USING (
  public.is_platform_admin() OR public.is_finance_member(school_id) OR public.is_linked_student(school_id, student_id)
);

DROP POLICY IF EXISTS payroll_runs_access ON public.payroll_runs;
CREATE POLICY payroll_runs_access ON public.payroll_runs FOR ALL USING (
  public.is_platform_admin() OR public.is_finance_member(school_id) OR public.is_hr_member(school_id)
) WITH CHECK (
  public.is_platform_admin() OR public.is_finance_member(school_id) OR public.is_hr_member(school_id)
);

-- Attendance: Student attendance scoped to assigned classes/linked wards; Staff attendance scoped to HR/Admin/self
DROP POLICY IF EXISTS attendance_select ON public.attendance;
CREATE POLICY attendance_select ON public.attendance FOR SELECT USING (
  public.is_platform_admin()
  OR public.is_school_admin(school_id)
  OR (
    attendance_type = 'student'
    AND (
      public.is_exam_officer(school_id)
      OR (
        public.is_teacher_role(school_id)
        AND (
          public.is_teacher_assigned_class(school_id, data ->> 'classId')
          OR public.is_teacher_assigned_student(school_id, target_id)
        )
      )
      OR public.is_linked_student(school_id, target_id)
    )
  )
  OR (
    attendance_type = 'staff'
    AND (
      public.is_hr_member(school_id)
      OR (public.is_staff_member(school_id) AND target_id = public.get_member_employee_id(school_id))
    )
  )
);
DROP POLICY IF EXISTS attendance_write ON public.attendance;
CREATE POLICY attendance_write ON public.attendance FOR ALL USING (
  public.is_platform_admin()
  OR public.is_school_admin(school_id)
  OR (
    attendance_type = 'student'
    AND (
      public.is_exam_officer(school_id)
      OR (
        public.is_teacher_role(school_id)
        AND (
          public.is_teacher_assigned_class(school_id, data ->> 'classId')
          OR public.is_teacher_assigned_student(school_id, target_id)
        )
      )
    )
  )
  OR (
    attendance_type = 'staff'
    AND (
      public.is_hr_member(school_id)
      OR (public.is_staff_member(school_id) AND target_id = public.get_member_employee_id(school_id))
    )
  )
) WITH CHECK (
  public.is_platform_admin()
  OR public.is_school_admin(school_id)
  OR (
    attendance_type = 'student'
    AND (
      public.is_exam_officer(school_id)
      OR (
        public.is_teacher_role(school_id)
        AND (
          public.is_teacher_assigned_class(school_id, data ->> 'classId')
          OR public.is_teacher_assigned_student(school_id, target_id)
        )
      )
    )
  )
  OR (
    attendance_type = 'staff'
    AND (
      public.is_hr_member(school_id)
      OR (public.is_staff_member(school_id) AND target_id = public.get_member_employee_id(school_id))
    )
  )
);

-- SMS Logs & SMS Top-Ups: School Admins + Finance Officers only
DROP POLICY IF EXISTS sms_logs_access ON public.sms_logs;
CREATE POLICY sms_logs_access ON public.sms_logs FOR ALL USING (
  public.is_platform_admin() OR public.is_finance_member(school_id)
) WITH CHECK (
  public.is_platform_admin() OR public.is_finance_member(school_id)
);

DO $$
BEGIN
  IF to_regclass('public.sms_topups') IS NOT NULL THEN
    DROP POLICY IF EXISTS sms_topups_select ON public.sms_topups;
    CREATE POLICY sms_topups_select ON public.sms_topups FOR SELECT USING (
      public.is_platform_admin() OR public.is_finance_member(school_id)
    );
  END IF;
END;
$$;

-- Departmental Operations Isolation: Library, Inventory, Transport, Boarding, Welfare
DROP POLICY IF EXISTS library_books_select ON public.library_books;
CREATE POLICY library_books_select ON public.library_books FOR SELECT USING (
  public.is_platform_admin() OR public.is_library_member(school_id)
);
DROP POLICY IF EXISTS library_books_write ON public.library_books;
CREATE POLICY library_books_write ON public.library_books FOR ALL USING (
  public.is_platform_admin() OR public.is_library_member(school_id)
) WITH CHECK (
  public.is_platform_admin() OR public.is_library_member(school_id)
);

DROP POLICY IF EXISTS book_issues_select ON public.book_issues;
CREATE POLICY book_issues_select ON public.book_issues FOR SELECT USING (
  public.is_platform_admin() OR public.is_library_member(school_id)
);
DROP POLICY IF EXISTS book_issues_write ON public.book_issues;
CREATE POLICY book_issues_write ON public.book_issues FOR ALL USING (
  public.is_platform_admin() OR public.is_library_member(school_id)
) WITH CHECK (
  public.is_platform_admin() OR public.is_library_member(school_id)
);

DROP POLICY IF EXISTS inventory_access ON public.inventory;
CREATE POLICY inventory_access ON public.inventory FOR ALL USING (
  public.is_platform_admin() OR public.is_inventory_member(school_id)
) WITH CHECK (
  public.is_platform_admin() OR public.is_inventory_member(school_id)
);

DROP POLICY IF EXISTS vehicles_select ON public.vehicles;
CREATE POLICY vehicles_select ON public.vehicles FOR SELECT USING (
  public.is_platform_admin() OR public.is_transport_member(school_id)
);
DROP POLICY IF EXISTS vehicles_write ON public.vehicles;
CREATE POLICY vehicles_write ON public.vehicles FOR ALL USING (
  public.is_platform_admin() OR public.is_transport_member(school_id)
) WITH CHECK (
  public.is_platform_admin() OR public.is_transport_member(school_id)
);

DROP POLICY IF EXISTS boarding_houses_select ON public.boarding_houses;
CREATE POLICY boarding_houses_select ON public.boarding_houses FOR SELECT USING (
  public.is_platform_admin() OR public.is_school_admin(school_id)
);
DROP POLICY IF EXISTS boarding_houses_write ON public.boarding_houses;
CREATE POLICY boarding_houses_write ON public.boarding_houses FOR ALL USING (
  public.is_platform_admin() OR public.is_school_admin(school_id)
) WITH CHECK (
  public.is_platform_admin() OR public.is_school_admin(school_id)
);

DROP POLICY IF EXISTS welfare_records_access ON public.welfare_records;
CREATE POLICY welfare_records_access ON public.welfare_records FOR ALL USING (
  public.is_platform_admin() OR public.is_school_admin(school_id)
) WITH CHECK (
  public.is_platform_admin() OR public.is_school_admin(school_id)
);

-- Notifications: Role-targeted filtering on SELECT & UPDATE; Admin/Platform Admin writes
DROP POLICY IF EXISTS notifications_select_update ON public.notifications;
CREATE POLICY notifications_select_update ON public.notifications FOR SELECT USING (
  public.is_platform_admin()
  OR public.is_school_admin(school_id)
  OR (
    public.is_active_member(school_id)
    AND (
      coalesce(data ->> 'targetRole', '') IN ('', 'All', public.get_member_role(school_id))
      OR (
        public.get_member_role(school_id) IN (
          'Teacher', 'Class Teacher', 'Examination Officer', 'Accountant', 'Bursar',
          'Human Resource Manager', 'Librarian', 'Storekeeper', 'Transport Manager', 'Non-Teaching Staff'
        )
        AND coalesce(data ->> 'targetRole', '') = 'Staff'
      )
      OR (
        public.get_member_role(school_id) IN ('Teacher', 'Class Teacher')
        AND coalesce(data ->> 'targetRole', '') = 'Teacher'
      )
      OR (
        public.get_member_role(school_id) IN ('Parent', 'Student')
        AND coalesce(data ->> 'targetRole', '') IN ('Parents', 'Students', 'Parents & Students', 'All')
      )
    )
  )
);
DROP POLICY IF EXISTS notifications_update ON public.notifications;
CREATE POLICY notifications_update ON public.notifications FOR UPDATE USING (
  public.is_platform_admin()
  OR public.is_school_admin(school_id)
  OR (
    public.is_active_member(school_id)
    AND (
      coalesce(data ->> 'targetRole', '') IN ('', 'All', public.get_member_role(school_id))
      OR (
        public.get_member_role(school_id) IN (
          'Teacher', 'Class Teacher', 'Examination Officer', 'Accountant', 'Bursar',
          'Human Resource Manager', 'Librarian', 'Storekeeper', 'Transport Manager', 'Non-Teaching Staff'
        )
        AND coalesce(data ->> 'targetRole', '') = 'Staff'
      )
      OR (
        public.get_member_role(school_id) IN ('Teacher', 'Class Teacher')
        AND coalesce(data ->> 'targetRole', '') = 'Teacher'
      )
      OR (
        public.get_member_role(school_id) IN ('Parent', 'Student')
        AND coalesce(data ->> 'targetRole', '') IN ('Parents', 'Students', 'Parents & Students', 'All')
      )
    )
  )
) WITH CHECK (
  public.is_platform_admin() OR public.is_school_admin(school_id) OR public.is_active_member(school_id)
);
DROP POLICY IF EXISTS notifications_insert_delete ON public.notifications;
CREATE POLICY notifications_insert_delete ON public.notifications FOR INSERT WITH CHECK (
  public.is_platform_admin() OR public.is_school_admin(school_id)
);
DROP POLICY IF EXISTS notifications_delete ON public.notifications;
CREATE POLICY notifications_delete ON public.notifications FOR DELETE USING (
  public.is_platform_admin() OR public.is_school_admin(school_id)
);

-- Complaints / Parent-Teacher & Parent-Admin Messages
DROP POLICY IF EXISTS complaints_select ON public.complaints;
CREATE POLICY complaints_select ON public.complaints FOR SELECT USING (
  public.is_platform_admin()
  OR public.is_school_admin(school_id)
  OR submitted_by_uid = auth.uid()
  OR (
    public.is_teacher_role(school_id)
    AND coalesce(data ->> 'recipientType', 'admin') = 'teacher'
    AND (
      coalesce(data ->> 'targetTeacherId', '') = coalesce(public.get_member_employee_id(school_id), '')
      OR (
        coalesce(data ->> 'targetTeacherId', '') = ''
        AND public.is_teacher_assigned_student(school_id, coalesce(data ->> 'studentId', ''))
      )
    )
  )
);
DROP POLICY IF EXISTS complaints_update ON public.complaints;
CREATE POLICY complaints_update ON public.complaints FOR UPDATE USING (
  public.is_platform_admin()
  OR public.is_school_admin(school_id)
  OR (
    public.is_teacher_role(school_id)
    AND coalesce(data ->> 'recipientType', 'admin') = 'teacher'
    AND (
      coalesce(data ->> 'targetTeacherId', '') = coalesce(public.get_member_employee_id(school_id), '')
      OR (
        coalesce(data ->> 'targetTeacherId', '') = ''
        AND public.is_teacher_assigned_student(school_id, coalesce(data ->> 'studentId', ''))
      )
    )
  )
) WITH CHECK (
  public.is_platform_admin()
  OR public.is_school_admin(school_id)
  OR public.is_teacher_role(school_id)
);

