# School Management ERP — Security Specification (Phase 0 TDD)

## 1. Data Invariants
1. **Authentication Gate**: No unauthenticated client may read or write any document under `/users`, `/workspaces`, or `/admins`. Only `/test/connection` allows authenticated connectivity checks (read-only).
2. **Email Verification for Writes**: Every client write operation requires `request.auth.token.email_verified == true`.
3. **Strict Workspace Ownership**: Every `/workspaces/{workspaceId}` document has an immutable `ownerId` matching `request.auth.uid` on creation. Subcollections (`students`, `staff`, `records`) verify parent ownership via `get(/databases/$(database)/documents/workspaces/$(workspaceId)).data.ownerId == request.auth.uid || isAdmin()`.
4. **PII Isolation**: User emails are stored strictly inside `/users/{userId}/private/info` — never inside public `/users/{userId}` profile docs. Only the owner (`request.auth.uid == userId`) or verified admin may read `/users/{userId}/private/info`.
5. **No Self-Assigned Privileges**: Creating `/users/{userId}` forbids setting `role` to `'principal'` unless the user is the bootstrapped verified admin; normal profile updates cannot alter `role` or `ownerId`. `/admins/{adminUid}` is read-only to self/admin and cannot be written from clients.
6. **Strict Schema & No Shadow Fields**: Every `create` verifies `hasAll([...]) && hasOnly([...])` and every `update` uses `affectedKeys().hasOnly([...])` wrapped inside `isValid[Entity](incoming())`.
7. **Temporal Integrity**: `createdAt` is immutable and equals `request.time` on create; `updatedAt` equals `request.time` on create and update.
8. **Path ID Hardening**: Single-document operations validate `isValidId(id)` (`^[a-zA-Z0-9_\-]+$`, max 128 chars).

## 2. The "Dirty Dozen" Attack Payloads (Expected: `PERMISSION_DENIED`)
1. Unauthenticated read of `/workspaces/ws_main/students/ST-2041`.
2. Unauthenticated write to `/workspaces/ws_main`.
3. Spoofed admin email with `email_verified: false` writing to `/workspaces/ws_main`.
4. Creating `/workspaces/ws_evil` with `ownerId` set to another user's UID.
5. Reading another user's PII doc `/users/other_uid/private/info`.
6. Self-escalation: creating `/users/attacker` with `role: "principal"`.
7. Writing to `/admins/attacker` from client SDK.
8. Shadow field injection on workspace create: `{ ownerId, schoolName, academicYearLabel, createdAt, updatedAt, isHacked: true }`.
9. Updating workspace `ownerId` to transfer ownership.
10. Injecting forged client timestamp `updatedAt: "2020-01-01T00:00:00Z"` instead of `request.time`.
11. Poisoned document ID `/workspaces/bad$id%20with!chars` (fails `isValidId`).
12. Value poisoning: updating `schoolName` to a 2000-char string (exceeds `maxLength: 200`).
