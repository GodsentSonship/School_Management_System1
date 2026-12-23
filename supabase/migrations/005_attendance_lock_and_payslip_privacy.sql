-- ==============================================================================
-- MIGRATION 005: Immutable Submitted Attendance & Strict Self-Only Payslip Privacy
-- ==============================================================================

-- 1. Prevent teachers (or non-admin members) from updating or deleting submitted/locked student attendance rows.
DROP POLICY IF EXISTS attendance_write ON public.attendance;

CREATE POLICY attendance_select_v2 ON public.attendance FOR SELECT USING (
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

CREATE POLICY attendance_insert_v2 ON public.attendance FOR INSERT WITH CHECK (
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

CREATE POLICY attendance_update_v2 ON public.attendance FOR UPDATE USING (
  public.is_platform_admin()
  OR (
    public.is_school_admin(school_id)
    AND coalesce((data ->> 'locked')::boolean, false) = false
  )
  OR (
    attendance_type = 'student'
    AND coalesce((data ->> 'locked')::boolean, false) = false
    AND coalesce((data ->> 'submitted')::boolean, false) = false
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
    AND public.is_hr_member(school_id)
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
    AND public.is_hr_member(school_id)
  )
);

CREATE POLICY attendance_delete_v2 ON public.attendance FOR DELETE USING (
  public.is_platform_admin()
  OR (
    attendance_type = 'student'
    AND coalesce((data ->> 'locked')::boolean, false) = false
    AND coalesce((data ->> 'submitted')::boolean, false) = false
    AND public.is_school_admin(school_id)
  )
  OR (
    attendance_type = 'staff'
    AND public.is_hr_member(school_id)
  )
);

-- Drop old duplicate select policy if it exists
DROP POLICY IF EXISTS attendance_select ON public.attendance;

-- 2. Restrict direct messages in public.chat_messages so private DMs cannot be read by unrelated staff.
DROP POLICY IF EXISTS chat_messages_select ON public.chat_messages;
CREATE POLICY chat_messages_select ON public.chat_messages FOR SELECT USING (
  public.is_platform_admin()
  OR (
    public.is_staff_member(school_id)
    AND (
      coalesce(data ->> 'channelType', 'group') <> 'direct'
      OR sender_uid = auth.uid()
      OR (data ->> 'senderParticipantId') = public.get_member_employee_id(school_id)
      OR (data ->> 'recipientParticipantId') = public.get_member_employee_id(school_id)
      OR (data ->> 'senderParticipantId') = ('member:' || auth.uid()::text)
      OR (data ->> 'recipientParticipantId') = ('member:' || auth.uid()::text)
      OR (data ->> 'senderParticipantId') = ('admin:' || auth.uid()::text)
      OR (data ->> 'recipientParticipantId') = ('admin:' || auth.uid()::text)
    )
  )
);
