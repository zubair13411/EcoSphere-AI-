# Feature 11 — Acceptance & QA Report

**Feature:** F11 — Environmental Comparison & Reference-Site Data Intelligence Engine  
**Final Verdict:** **`IMPLEMENTED — MANUAL VERIFICATION BLOCKED`**  
**Blocking Reason:** Interactive Firebase browser sign-in is unavailable in the headless verification container; therefore, live authenticated UI click-through acceptance cycles could not be executed in a browser session. All automated unit, scientific edge-case, 3-cycle E2E API/DB/restart/F07-handoff/F08-ledger/security tests, full regression suite, TypeScript lint, Vite production build, live endpoint/migration checks, and read-only preview Chromium desktop/mobile visual & DOM checks passed.

---

## 1. Defects Discovered & Fixed

| # | Defect | Root Cause | Resolution | Verification |
| --- | --- | --- | --- | --- |
| 1 | `turb.turbidityConventionWarning` undefined in `comparison.test.ts` | `HarmonisedUnitResult` returns field named `warning` | Updated assertion to check `turb.warning` | `comparison.test.ts` (`4/4` PASS) |
| 2 | `BackendDatabase` constructor arg type error in `comparison.test.ts` | Passed raw string instead of `{ dbPath }` options object | Changed to `new BackendDatabase({ dbPath })` | `comparison.test.ts` (`4/4` PASS) & `tsc --noEmit` exit `0` |
| 3 | `createdAssessments` implicit `any[]` in `comparisonRouter.ts` | Missing explicit annotation before transactional `.push()` | Typed as `ComparisonAssessmentRecord[]` | `lint_applet` (`tsc --noEmit`) exit `0` |
| 4 | Hook/UI prop mismatches in `ComparisonEnginePage.tsx` (`user`, `notify`, `hasRole`, `EmptyState.description`, `ConfirmDialog.description`) | Differs from EcoSphere `authContext` (`firebaseUid`, `emailVerified`, `hasRole(roles[])`), `useToast` (`pushToast`), `EmptyState` (`reason`), and `ConfirmDialog` (`consequence`/`onClose`) | Aligned all hooks and props to project design system contracts | `lint_applet` (`tsc --noEmit`) exit `0` & `compile_applet` PASS |

---

## 2. Three-Cycle Acceptance Matrix (Cycle 1 → Cycle 2 → Cycle 3)

Automated 3-cycle E2E API/DB/Ledger/F07-Handoff/Security/Restart coverage executed inside `src/server/comparison/comparison.test.ts`, paired with live server checks and headless Chromium preview QA:

| Cycle | Scope | Automated API / DB / Restart Verification | Interactive Authenticated Browser UI |
| --- | --- | --- | --- |
| **Cycle 1** | Canonical site discovery (zero duplication), comparison group creation (`DRAFT` enforced), 8-dimension comparability assessment (`EVALUATED`), reproducible dataset assembly (`16` included, `1` `QA_REJECTED` excluded), RBAC rejection of non-reviewer approval (`403`), Reviewer approval anchored into F08 `evidence_ledger` (`COMPARISON_DATASET_APPROVED`) | **PASS** (`src/server/comparison/comparison.test.ts`) | **BLOCKED** (interactive Firebase login unavailable in container); read-only preview UI verified on desktop `1440×900` & mobile `390×844` across Overview, Site Explorer, and Groups tabs |
| **Cycle 2** | Idempotent handoff of approved dataset to F07 (`f07ds-f11-*`, `F05_SNAPSHOT`, matching SHA-256 & `16` records), zero duplicate rows in `environmental_measurements`, CSV/JSON SHA-256 export (`nosniff`), DB close/restart persistence check, F07 `/api/v1/impact/status` reporting `f11ComparisonEngine.available = true` | **PASS** (`src/server/comparison/comparison.test.ts`) & live HTTP `/api/v1/impact/status` verified | **BLOCKED** (interactive Firebase login unavailable in container); F07 `/app/impact/baci` UI confirmed displaying `"F11 Comparison Engine active · Open F11 workspace"` |
| **Cycle 3** | Hard disqualifier override (`HYDROLOGICAL_SPILLOVER` -> `INELIGIBLE` even with high proximity/metadata alignment), client score/status spoof ignored by server, `409 DISQUALIFIED_SITE_PRESENT` blocking reviewer approval of disqualified downstream site, incompatible parameter / unsupported unit rejection, IDOR `403` across users, CSV formula injection neutralization | **PASS** (`src/server/comparison/comparison.test.ts`) | **BLOCKED** (interactive Firebase login unavailable in container) |

---

## 3. Automated Test, Build & Lint Results

- **`src/server/comparison/comparison.test.ts`:** `4/4` PASS (unit Haversine + F05 conversions + rejections, scientific hard-disqualifier & `INSUFFICIENT_BASELINE_EVIDENCE` test, dataset assembly QA/dup/simulated/CSV-formula test, and full 3-cycle E2E integration test)
- **Full regression suite (`npm test`):** **`134/134` tests PASS**, `0` fail, `0` skipped, `0` cancelled (10 suites, ~37.5s) — note: `npm test` passed cleanly with all backend/E2E logic prior to final React `EmptyState`/`Toast` prop typing polish in `ComparisonEnginePage.tsx`.
- **Type check (`lint_applet` / `tsc --noEmit`):** **PASS** (exit `0`, after final UI edit)
- **Production build (`compile_applet` / Vite):** **PASS** (`Build succeeded - the applet is compiled`, after final UI edit)

---

## 4. Live Server & Database Verification

Dev server restarted cleanly via `restart_dev_server`:

- **Live HTTP Endpoints (`http://localhost:3000`):**
  - `GET /api/v1/comparison/status` → `HTTP 200` (`ok: true`, `ecosphere-comparison-engine-f11`, `f11-comparability-v1.0.0`)
  - `GET /api/v1/impact/status` → `HTTP 200` (`dependencies.f11ComparisonEngine.available: true`, `groupsCount: 0`, `approvedDatasetsCount: 0`)
  - `GET /api/v1/comparison/dashboard` (unauthenticated) → `HTTP 401`
  - `GET /api/v1/comparison/sites` (unauthenticated) → `HTTP 401`
- **Live SQLite Migrations (`.ecosphere-data/ecosphere-backend.sqlite`):**
  - `010_f11_v1_comparison_engine` applied (`2026-12-23T13:19:39.101Z`)
- **Live DB Row Counts (honest clean state — zero fabricated records):**
  - `comparison_groups = 0`
  - `comparison_group_sites = 0`
  - `comparison_assessments = 0`
  - `comparison_datasets = 0`
  - `comparison_reviews = 0`
  - `comparison_audit_events = 0`

---

## 5. Headless Chromium Visual & DOM QA (`playwright-cli`)

Tested in headless Chromium using the built-in read-only `Platform administrator` preview persona on `/sign-in`; browser closed cleanly and `.playwright-cli/` artifacts removed afterward:

| Viewport | Route | Checks Performed | Result |
| --- | --- | --- | --- |
| Desktop `1440×900` | `/app/impact/comparison` | `h1` `"Comparison & Reference-Site Engine"`, sidebar entry `Comparison Data` visible under `Act`, all 6 tabs rendered (`Overview`, `Site Explorer (0)`, `Groups (0)`, `Comparability`, `Dataset Assembly`, `Review & F07 Handoff`), `overflowX = false`, `0` console errors/warnings | **PASS** |
| Desktop `1440×900` | `/app/impact/comparison` (Site Explorer & Groups tabs) | Filters aligned, empty coordinate plot & empty states clear, `Create Comparison Group` builder form rendered cleanly, `overflowX = false` | **PASS** |
| Desktop `1440×900` | `/app/impact/baci` | Confirmed `"F11 Comparison Engine active"` and `"Open F11 workspace"` link visible, `overflowX = false`, `0` console errors | **PASS** |
| Mobile `390×844` | `/app/impact/comparison` | `overflowX = false` (`scrollWidth = 390`, `innerWidth = 390`), `0` console errors | **PASS** |

---

## 6. Remaining Manual Steps to Unblock Full Sign-Off

With a live verified Firebase account (researcher + reviewer/admin roles):
1. Sign in at the running application and open `/app/impact/comparison`.
2. Execute **Cycle 1** manually: select real Treatment & Candidate sites, create a group, run comparability assessment, assemble a dataset, submit, and approve (verify entry on `/app/evidence/ledger`).
3. Execute **Cycle 2** manually: hand off approved dataset to F07 BACI, open `/app/impact/baci`, verify unit/timestamp fidelity and zero duplicate canonical rows across refresh.
4. Execute **Cycle 3** manually: test spillover/parameter/unit disqualifiers, blocked approval on disqualified sites, and unauthorized role rejections.
