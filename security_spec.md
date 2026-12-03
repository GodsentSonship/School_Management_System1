# EDUGAP Security Specification (Phase 0 TDD)

## 1. Data Invariants
1. Every school-owned document in `/schools/{schoolId}/{subcollection}/{recordId}` MUST have `schoolId == path.schoolId` and can ONLY be read or written by a verified member of that `schoolId` or the Platform Super Admin.
2. Users CANNOT self-assign `Platform Super Admin` in `/users/{uid}` or escalate their own role in `/schools/{schoolId}/members/{memberUid}`.
3. Financial `payments` and `journalEntries` and `auditLogs` CANNOT be deleted by school users (`allow delete: if false` for non-Super-Admin, and payments use reversal status rather than silent deletion).
4. Document IDs must conform to `^[a-zA-Z0-9_-]{1,128}$` to block resource-poisoning IDs.
5. All `createdAt` and `updatedAt` timestamps in Firestore rules must match `request.time`.

## 2. Dirty Dozen Payloads (Must All Return PERMISSION_DENIED)
1. Unauthenticated read on `/schools/school_a/students/stu_1`.
2. Unverified email (`email_verified: false`) attempting write on `/schools/school_a/students/stu_1`.
3. Cross-tenant read: Member of `school_b` querying `/schools/school_a/students`.
4. Cross-tenant write: Member of `school_b` writing `/schools/school_a/invoices/inv_1` with `schoolId: "school_b"`.
5. Privilege escalation: Normal user creating `/users/{uid}` with `role: "Platform Super Admin"`.
6. Shadow field injection: Writing `{ ..., isVerifiedAdmin: true }` to `/users/{uid}`.
7. ID poisoning: Creating `/schools/aaa...2000_chars` exceeding 128 chars.
8. Silent payment deletion: Bursar issuing `deleteDoc` on `/schools/school_a/payments/pay_1`.
9. Locked exam mutation: Teacher modifying `/schools/school_a/exams/exam_1` after `status == "locked"`.
10. Restricted clinic leak: Student reading `/schools/school_a/welfareRecords/rec_1`.
11. Audit log tampering: School admin updating or deleting `/schools/school_a/auditLogs/log_1`.
12. Fake timestamp spoofing: Creating `/schools/school_a/students/stu_1` with backdated `createdAt` not equal to `request.time`.
