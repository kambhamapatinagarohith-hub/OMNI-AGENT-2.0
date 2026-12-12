# OMNI AGENT 2.0 — Firestore Security Specification (Phase 0 TDD)

## 1. Data Invariants & Master Source of Truth

1. **Master Identity Source (`/users/{uid}`):** Every authenticated application user must have a single profile document keyed strictly by their Firebase Authentication UID (`request.auth.uid`). `uid`, `userId`, `email`, `authProvider`, and `createdAt` are immutable after creation.
2. **Zero-Claim Role Integrity (`/admins/{uid}` + verified owner bootstrap):** Client auth tokens never grant roles via custom claims. Admin privileges require either `exists(/databases/$(database)/documents/admins/$(request.auth.uid))` OR verified owner email (`request.auth.token.email_verified == true && request.auth.token.email.lower() == 'kambhamapatinagarohith@gmail.com'`). Standard self-registration is locked to `role == 'operator'` and `status == 'active'`.
3. **PII Isolation:** `/users/{uid}` stores `email` and optional `address`. `get` is strictly restricted to `isOwner(uid) || isAdmin()`. `list` is strictly restricted to `isAdmin()`. Blanket `isSignedIn()` reads are forbidden.
4. **Master Gate Subcollections (`/users/{uid}/conversations/{conversationId}` and `message_chunks/{chunkId}`):** A conversation cannot be created or updated unless the parent `/users/{uid}` document exists, is `active`, and belongs to the verified caller (`request.auth.uid == uid`), and `incoming().ownerId == uid`. Message chunks under `/users/{uid}/conversations/{conversationId}/message_chunks/{chunkId}` additionally require the parent conversation doc to exist with matching `ownerId`, and enforce `1 <= messages.size() <= 60` and `0 <= chunkIndex <= 2000`.
5. **Append-Only Sanitized Telemetry (`/registration_events/{eventId}`):** Verified users may only append (`create`) events with `actorUid == request.auth.uid`. Updating or deleting telemetry events is forbidden (`false`). Reading/listing telemetry events is strictly restricted to `isAdmin()`.
6. **Temporal Integrity:** All `createdAt` fields must equal `request.time` on create; all `updatedAt` and `lastLoginAt` writes must equal `request.time`.
7. **Default Deny:** Unmatched paths (including `/test/connection` health probes which expect a fast server response without exposing data) default to `allow read, write: if false;`.

## 2. The "Dirty Dozen" Adversarial Payloads (Must All Be Denied)

| # | Attack Vector | Target Path | Adversarial Payload / Context | Expected |
|---|---|---|---|---|
| 1 | **Unauthenticated Read** | `/users/uid_alice` | `request.auth == null`, `GET` | `PERMISSION_DENIED` |
| 2 | **Self-Assigned Admin Escalation** | `/users/uid_attacker` | `CREATE` with `role: "admin"` as non-owner verified user | `PERMISSION_DENIED` |
| 3 | **Unverified Email Spoofing** | `/users/uid_spoof` | `email: "kambhamapatinagarohith@gmail.com"`, `email_verified: false` | `PERMISSION_DENIED` |
| 4 | **Cross-User PII Read** | `/users/uid_alice` | `GET` as verified `uid_bob` (non-admin) | `PERMISSION_DENIED` |
| 5 | **Blanket User List Scraping** | `/users` | `LIST` as verified `uid_bob` (non-admin) | `PERMISSION_DENIED` |
| 6 | **Shadow / Ghost Field Injection** | `/users/uid_alice` | `CREATE` or `UPDATE` adding `isSuperAdmin: true` or `passwordHash: "x"` | `PERMISSION_DENIED` |
| 7 | **Role Escalation via Update-Gap** | `/users/uid_alice` | `UPDATE` modifying `role: "admin"` or `status: "active"` while suspended | `PERMISSION_DENIED` |
| 8 | **Immutable Field Tampering** | `/users/uid_alice` | `UPDATE` changing `userId`, `email`, `uid`, or `createdAt` | `PERMISSION_DENIED` |
| 9 | **Client Timestamp Backdating** | `/users/uid_alice` | `CREATE` with `createdAt` != `request.time` | `PERMISSION_DENIED` |
| 10 | **ID Poisoning / Resource Exhaustion** | `/users/../../evil` or 500-char ID | `CREATE` with non-`^[a-zA-Z0-9_\-]+$` or `>128`-char doc ID | `PERMISSION_DENIED` |
| 11 | **Orphaned / Cross-Owner Conversation** | `/users/uid_alice/conversations/c1` | `CREATE` as `uid_bob` or when parent `/users/uid_alice` is absent, or `messages.size() > 200` | `PERMISSION_DENIED` |
| 12 | **Telemetry Log Tampering / Read** | `/registration_events/evt_1` | Non-admin `GET`/`LIST`, forged `actorUid`, or any `UPDATE`/`DELETE` | `PERMISSION_DENIED` |
| 13 | **Orphaned / Oversized Message Chunk** | `/users/uid_alice/conversations/c1/message_chunks/chunk_0000` | `CREATE` with missing parent conversation, wrong `ownerId`/`conversationId`, `messages.size() > 60`, or `chunkIndex` update tampering | `PERMISSION_DENIED` |
