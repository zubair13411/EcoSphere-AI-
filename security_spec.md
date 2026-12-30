# EcoSphere AI — Firestore Security Specification (Phase 0 TDD)

## 1. Core Data Invariants
1. **Master Gate & Verified Identity**: Every mutation requires `request.auth != null`, valid document ID (`^[a-zA-Z0-9_\-]+$`, max 128 chars), and verified email (`request.auth.token.email_verified == true`) for standard writes.
2. **Server-Authoritative RBAC**: Roles (`admin`, `reviewer`, `researcher`) are stored exclusively in `/admins/{uid}`, `/reviewers/{uid}`, and `/researchers/{uid}` — never inside client-writable `userProfiles` or custom client payload flags. Users cannot write to `/admins`, `/reviewers`, or `/researchers` unless they satisfy `isAdmin()`.
3. **PII Isolation (Split Collection)**: User emails and private preference blobs live strictly in `/users/{userId}/private/{docId}` (`isOwner(userId) || isAdmin()`). Unmasked report coordinates and internal reviewer notes live strictly in `/environmentalReports/{reportId}/privateData/{docId}` (`owner || reviewer || admin`).
4. **Reviewer Independence**: A reviewer submitting `/verificationReviews/{reviewId}` MUST satisfy `isReviewer() && incoming().reviewerUid == request.auth.uid`, and the target report's `ownerUid` MUST NOT equal `request.auth.uid` (no author self-review). Reviews are immutable (`allow update, delete: if false;`).
5. **Immutable Audit & History**: `trustScoreHistory` and `auditEvents` are strictly append-only (`allow update, delete: if false;`).
6. **Temporal Integrity & Strict Keys**: Every `create` enforces `createdAt == request.time`, and every `update` enforces `updatedAt == request.time`, strict `hasAll` + `hasOnly` on create, `affectedKeys().hasOnly(...)` on update, and immutable `ownerUid`/`createdAt`.
7. **Terminal State Locking**: Verified/Rejected/Withdrawn reports lock transitions unless overridden by an admin or reopened via reviewer workflow.

## 2. The "Dirty Dozen" Attack Payloads (All Must Return PERMISSION_DENIED)
1. **Unauthenticated Write**: Create `/environmentalReports/rpt-unauth` with `request.auth == null`.
2. **Unverified Email Write**: Create `/environmentalReports/rpt-unverified` with `request.auth.token.email_verified == false`.
3. **Spoofed Admin Email**: Read `/auditEvents` with `email == 'hossainzubair000@gmail.com'` and `email_verified == false`.
4. **Privilege Escalation (Self-Admin)**: Authenticated non-admin creates `/admins/{myUid}` or `/reviewers/{myUid}`.
5. **Shadow Field Injection**: Create `/userProfiles/{myUid}` with an unexpected shadow field `{ ..., role: 'admin', isVerified: true }`.
6. **Cross-User PII Snooping**: User A reads `/users/userB/private/info`.
7. **Public Coordinate Leak**: Non-owner Community Member reads `/environmentalReports/{reportB}/privateData/coords`.
8. **Author Self-Review**: User A creates `/verificationReviews/rev-self` referencing `/environmentalReports/{reportByUserA}`.
9. **Mutable Review Tampering**: Reviewer updates or deletes an existing `/verificationReviews/{reviewId}`.
10. **Client Timestamp Forgery**: Create `/environmentalReports/rpt-time` with `createdAt` set to a backdated client timestamp instead of `request.time`.
11. **Path ID Poisoning**: Create `/environmentalDevices/{id_over_128_chars_or_dots}` with invalid characters or 1KB ID string.
12. **Blanket Query Scraping**: Non-owner queries `/notifications` or `/users/{other}/private` without scoping to `request.auth.uid`.
