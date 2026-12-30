# Phase 01 — Security & Access Control Audit Report

**Audit Date**: 2026-12-27  
**Scope**: Static review of Express security middleware, rate limiting, auth/RBAC enforcement, WebSocket/MQTT guards, `firestore.rules`, `storage.rules`, plus live unauthenticated/RBAC route probes and secret-redaction tests.

## 1. HTTP Server & Express Hardening (`server.ts`, `security.ts`, `rateLimit.ts`)

| Control | Implementation | Status |
| :--- | :--- | :--- |
| Server Fingerprinting | `app.disable('x-powered-by')` | `VERIFIED` |
| Reverse Proxy Trust | `trust proxy` set to `1` | `VERIFIED` |
| Body Size Limit | `10 MB` JSON request body limit | `VERIFIED` |
| Security Headers | `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`, `Cross-Origin-Opener-Policy`, `X-Permitted-Cross-Domain-Policies`, HSTS in production/HTTPS | `VERIFIED` |
| CORS Policy | Strict origin allowlist | `VERIFIED` |
| Rate Limiting | Sliding-window `240 req / 60 s` limiter on `/api/v1` | `VERIFIED` |
| External Provider SSRF Protection | Host allowlist in `src/server/providers.ts` rejects unauthorized hosts with `BLOCKED_HOST` before sending HTTP requests (0 fetch attempts verified in `phase01.test.ts`) | `VERIFIED` |

## 2. Authentication, RBAC & Secret Redaction

- **New Admin Endpoint (`GET /api/v1/admin/configuration`)**:
  - Protected by `auth.authenticate`, `auth.requireVerifiedEmail`, and `auth.requireRoles(['admin'])`.
  - Live probe (unauthenticated): HTTP `401`.
  - `phase01.test.ts` verified: unauthenticated `401`, non-admin `403`, verified admin `200`, non-secret integration flags only (secrets redacted), exact `TRUST_SCORE_WEIGHTS` sum equals `1.0`.
- **Protected Domain Endpoints**:
  - Live probe `GET /api/v1/interventions` (unauthenticated): HTTP `401`.
  - Fixed `BUG-09` in `ImpactTrackerPage.tsx` so Demo preview / unverified sessions do not fire unauthenticated requests against `/api/v1/interventions`.
  - `src/server/research/researchRouter.ts` admin routes (`research/admin/submissions`) enforce `auth.authenticate`, `auth.requireVerifiedEmail`, and inline `roles.includes('admin')` check.
- **Public Broken-Link Reporting Note**:
  - `POST /api/v1/research/items/:id/report-link` in `researchRouter.ts` intentionally omits `auth.authenticate` to allow public broken-link reports; verify rate limiting / abuse throttling remains sufficient in Phase 2.
- **Live Firebase Auth E2E**:
  - `UNVERIFIED` in headless CLI sweep (protected routes correctly redirected unauthenticated requests to `Sign in — EcoSphere AI`; full real-token interactive E2E requires verified credentials/emulator).

## 3. Real-Time WebSocket & MQTT Security (`mqttWorker.ts`)

- **WebSocket Controls**: Origin check enforced, `4000 ms` authentication timeout, and restricted-device access gating.
- **MQTT Controls**: Broker URL secret redaction, `scrypt`-hashed device token verification, and dead-letter queue (DLQ) handling for rejected/malformed payloads.
- **Current Environment Status**: `mqtt: MQTT_PROVIDER_NOT_CONFIGURED` (`CONFIGURATION_REQUIRED` for live broker ingestion).

## 4. Firebase Security Rules (`firestore.rules` & `storage.rules`)

### `firestore.rules` (813 lines)
- Default-deny catch-all at top of ruleset.
- Implements strict schema/ID validation (`isValidId()` and Eight Pillars checks).
- Splits private PII into `users/{uid}/private`.
- Blocks author self-review on `verificationReviews`.
- Enforces immutable append-only collections: `verificationReviews`, `trustScoreHistory`, `auditEvents`, `environmentalMeasurements`, `calibrationRecords`.
- Restricts writes on role lookup collections (`admins`, `reviewers`, `researchers`) to verified admins.
- **Note for Phase 2 Hardening**: Hardcoded bootstrap admin email (`hossainzubair000@gmail.com`) is present inside `isAdmin()` (still requires `email_verified == true`). Consider migrating exclusively to custom claims / `admins` collection before external multi-tenant rollout.

### `storage.rules` (58 lines)
- Default-deny catch-all at top of ruleset.
- Private `evidence-originals/{ownerUid}/{reportId}/{fileName}` restricted to verified owner or bootstrap admin.
- Public `evidence-public/` requires `exifStripped == 'true'` metadata before serving/writing.
- Enforces `5 MB` file size cap, MIME allowlist (`image/jpeg`, `image/png`, `image/webp`, `application/pdf`), and safe filename regex.

## 5. Summary of Security Verification Status

| Area | Status | Notes |
| :--- | :--- | :--- |
| Express headers, CORS, body limit, rate limit | `VERIFIED` | Inspected in code |
| Provider SSRF host allowlist & bounded retry | `VERIFIED` | Automated test in `phase01.test.ts` (6/6 PASS) |
| `/api/v1/admin/configuration` RBAC & redaction | `VERIFIED` | `401` live + `401`/`403`/`200` in `phase01.test.ts` |
| Static `firestore.rules` & `storage.rules` audit | `VERIFIED` | Emulator runtime suite (`firestore.rules.test.ts`) is `NOT RUN` |
| WebSocket/MQTT auth design | `VERIFIED` | Live broker `CONFIGURATION_REQUIRED` |
| Interactive authenticated browser E2E | `UNVERIFIED` | Headless CLI verified unauthenticated redirects only |
