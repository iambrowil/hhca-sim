# HHCA Virtual Campus Security Specification (Phase 0 TDD)

## 1. Data Invariants
1. **Default Deny**: Any unmatched path must immediately return `PERMISSION_DENIED`.
2. **Email Verification Gate**: All authenticated reads/writes require `request.auth.token.email_verified == true`.
3. **PII Isolation**: Emails and sensitive metadata in `/users/{userId}/private/{docId}` can only be read or written by the owning UID or a verified Admin.
4. **No Self-Assigned Roles**: Students cannot write to `/admins/{adminId}` or modify another user's profile or coin/XP stats arbitrarily.
5. **Terminal State Locking**: Once a textbook listing reaches `status: 'sold'`, only an Admin can reopen or modify it.
6. **Strict Timestamp & Boundary Integrity**: All `createdAt` / `updatedAt` fields must equal `request.time` and all strings must enforce `maxLength` bounds.

## 2. The "Dirty Dozen" Payloads
1. Unauthenticated read of `/users/student1`.
2. Unverified email user creating `/clubs/club1`.
3. Student injecting `"role": "admin"` (shadow key) into `/users/{uid}`.
4. Student A updating Student B's `/users/{studentB}` coins.
5. Student reading `/users/{studentB}/private/info` PII document.
6. Student creating `/admins/{uid}` to escalate privileges.
7. Oversized 2000-char string in `ClubRecord.name` (limit 60).
8. Invalid hex string in `ClubRecord.crestColor`.
9. Spoofed client timestamp `createdAt` not matching `request.time`.
10. Re-editing a `sold` textbook listing back to `open` as a regular student.
11. Unscoped `list` query on `/users` with `visibility == 'private'`.
12. Invalid path variable ID containing special characters (`../bad/id`).
