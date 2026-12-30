# EcoSphere AI — Feature 09 Acceptance Report

**Feature**: `09 — Soil Health Monitoring`  
**Verification Date**: December 23, 2026  
**Final Verdict**: **`IMPLEMENTED — MANUAL VERIFICATION BLOCKED`**

> **Why blocked for manual browser acceptance**: Interactive Firebase browser sign-in is not available in this headless container environment. Read-only UI rendering was verified visually in headless Chromium using the preview persona (`localStorage.setItem('ecosphere_demo_persona_v1', 'researcher')`), and **all three end-to-end acceptance cycles (Cycle 1 → Cycle 2 → Cycle 3)** were executed and passed against the real Express router, SQLite WAL database, F08 Evidence Ledger, and temporary restart cycle in `src/server/soil/soil.test.ts`. No fake users, mock field data, or bypassed auth sessions were committed.

---

## 1. Defects Found & Fixed During Verification

| # | Defect | Root Cause | Fix Applied | Re-Test Result |
| :---: | :--- | :--- | :--- | :--- |
| 1 | `soilRouter.ts` crashed on boot (`Route.get() requires a callback function`) | Used non-existent `auth.optionalAuthenticate` helper | Implemented local `optionalAuth` middleware delegating to `auth.authenticate` only when a `Bearer` header is present | Fixed; server starts & serves `/api/v1/monitoring/soil/*` |
| 2 | `soilService.ts` unresolved import | Imported `firebaseAuthClient` instead of `apiClient` | Switched to `getAuthTokenOrNull` from `src/services/apiClient.ts` | Fixed; build & `tsc --noEmit` exit `0` |
| 3 | `SoilSiteDetailPage.tsx` TS2353 error | Passed unsupported `sourceKind` property in `DataProvenanceContext` | Removed unsupported `sourceKind` property | Fixed; `tsc --noEmit` exit `0` |
| 4 | `soilRouter.ts` `500` error on append-only sample correction (`cannot start a transaction within a transaction`) | `POST /sites/:siteId/samples/:sampleId/correct` called `repo.updateSampleQuality(...)` inside an outer `db.runTransaction(...)` | Added optional `{ insideTransaction?: boolean }` flag to `SoilRepository.updateSampleQuality` and passed `{ insideTransaction: true }` from `soilRouter.ts` | Fixed; Cycle 3 correction & F08 ledger chain passed |
| 5 | `soil.test.ts` `404` on ledger verification call | Test called `POST /evidence/ledger/verify`, whereas `ledgerRouter.ts` exposes `GET /evidence/ledger/verify?mode=full` | Updated both test calls to `GET /evidence/ledger/verify?mode=full` | Fixed; `4/4` tests pass |

---

## 2. Three-Cycle Verification Matrix (Cycle 1 → Cycle 2 → Cycle 3)

### Cycle 1 — Primary Workflow & F08 Ledger Integration
- **Automated (`soil.test.ts`)**: **PASS**
  - Migration `008_f09_v1_soil_health` verified applied.
  - Empty site list returns exact blueprint string `"No soil monitoring sites yet."`.
  - Site creation, first pH sample returns `"Sample added to Terrace Plot B."`, quality defaults to `NOT_ASSESSED`.
  - Nutrient section hidden with `"Nutrient data not collected at this site"`.
  - Single-sample chart notice returns `"At least two samples are needed to show change."`.
  - Second pH sample enables trend series.
  - F08 Evidence Ledger records `soil_sample` events and `GET /evidence/ledger/verify?mode=full` returns `VERIFIED`.
- **Interactive Manual Browser (authenticated write flow)**: **BLOCKED** (interactive Firebase login unavailable in container).

### Cycle 2 — Reference Ranges, Mixed Methods, Lab CSV Import, Nutrients, Export & DB Restart
- **Automated (`soil.test.ts`)**: **PASS**
  - Admin configures pH range `5.5–6.5` (`FAO Guide`); latest pH `6.6` evaluates to `"Outside configured range"`.
  - Adding `VOLUMETRIC` and `GRAVIMETRIC` moisture samples sets `mixedMethodsWarning: true` and keeps **2 separate series** (never pooled).
  - Lab CSV import creates `2` valid nutrient rows (`nitrogen`, `organic_carbon` as `IMPORTED` with `Regional Soil Lab`) and rejects `1` invalid pH row (`19`).
  - Re-importing identical CSV deduplicates cleanly (`createdCount: 0`, `deduplicatedCount: 2`).
  - `hasNutrients` flips to `true` once nutrient records exist.
  - CSV export returns `X-Artifact-SHA256` header and neutralizes `=malicious()` to `'=malicious()`.
  - Closing and reopening the SQLite database preserves all `6` samples (`totalSamples: 6`).
- **Interactive Manual Browser**: **BLOCKED** (interactive Firebase login unavailable in container).

### Cycle 3 — Security, Validation, Privacy, Corrections, Attachments & Ledger Integrity
- **Automated (`soil.test.ts`)**: **PASS**
  - Unauthenticated `POST /sites` returns `401`.
  - `member` `POST /sites` returns `403`.
  - `researcher` `POST /ranges` returns `403`.
  - Out-of-bounds pH `15.2` returns `400` with exact blueprint message `"pH must be between 0 and 14."`.
  - `restricted_organization` site returns `403` to anonymous & `member` callers, `200` to `reviewer`.
  - Append-only sample correction creates replacement record and marks original `INVALID` with `SUPERSEDED_BY:<id>` atomically in one transaction.
  - Attachment upload strips path traversal (`../../evil.txt` → `evil.txt`) and downloads with `X-Content-Type-Options: nosniff`.
  - Final F08 ledger full verification returns `VERIFIED`.
- **Interactive Manual Browser**: **BLOCKED** (interactive Firebase login unavailable in container).

---

## 3. Build, Lint & Full Test Results

| Check | Result | Notes |
| :--- | :--- | :--- |
| `npx tsx --test src/server/soil/soil.test.ts` | **PASS (`4/4`)** | 3 pure unit tests + 1 full 3-cycle E2E API/DB/Ledger/restart test |
| `npm test` (full suite) | **`126/127` pass** | 1 transient timing race in pre-existing `src/server/satellite/satellite.test.ts` (all 6 subtests inside passed; async DB close error under parallel load) |
| `npx tsx --test src/server/satellite/satellite.test.ts` (standalone re-run) | **PASS (`6/6`)** | Confirmed pre-existing parallel load flake, zero regressions |
| `npm run lint` (`tsc --noEmit`) | **PASS (exit `0`)** | Zero TypeScript errors |
| `compile_applet` (Vite production build) | **PASS** | `Build succeeded - the applet is compiled` |

---

## 4. Live Server & SQLite Checks

- `GET /api/v1/monitoring/soil/meta` → `HTTP 200`
- `GET /api/v1/monitoring/soil/sites` → `HTTP 200` (`sites: []`, `emptyMessage: "No soil monitoring sites yet."`)
- `POST /api/v1/monitoring/soil/sites` (unauthenticated) → `HTTP 401 UNAUTHORIZED`
- `GET /api/v1/monitoring/soil/sites/nonexistent` → `HTTP 404 NOT_FOUND`
- `schema_migrations`: `007_f08_v1_evidence_ledger` and `008_f09_v1_soil_health` applied cleanly.
- Live row counts: `soil_sites = 0`, `soil_samples = 0`, `soil_import_batches = 0`, `soil_parameter_ranges = 0`.

---

## 5. Headless Chromium Visual & DOM Inspection

Inspected `http://localhost:3000/app/monitoring/soil` and `http://localhost:3000/app/monitoring/soil/nonexistent-site` using `playwright-cli` (read-only preview persona `researcher` — **not** a live Firebase login):
- **Desktop `1440×900` (`/app/monitoring/soil`)**: `h1Count = 1` (`"Soil Health Monitoring"`), `overflowX = false`, `hasEmptyCopy = true` (`"No soil monitoring sites yet."`), console errors = `0`, warnings = `0`. Write button (`Add soil site`) is correctly hidden when no authenticated Firebase session is present.
- **Mobile `390×844` (`/app/monitoring/soil`)**: `overflowX = false` (`scrollWidth = 390`, `innerWidth = 390`). KPI grid wraps cleanly 2×2; bottom navigation bar renders without clipping; button icons are inline.
- **Desktop `1440×900` (`/app/monitoring/soil/nonexistent-site`)**: `h1Count = 1`, `overflowX = false`, displays `"Soil monitoring site unavailable"` / `"Soil monitoring site not found."` with `"Back to Soil Health"` action. (Two expected HTTP `404` console entries from the parallel detail/samples fetch for the invalid ID.)
- Temporary `.playwright-cli/` session artifacts cleaned up after capture.
