# Phase 01 — Database & Persistence Audit Report

**Audit Date**: 2026-12-27  
**Preservation Status**: All existing databases were preserved intact; zero resets, drops, or destructive migrations were executed during Phase 1 recovery.

## 1. Primary Operational Database — SQLite

| Check | Result | Evidence |
| :--- | :--- | :--- |
| File Path | `.ecosphere-data/ecosphere-backend.sqlite` | Present and intact after container recovery |
| File Size | `1,720,320` bytes | Verified pre- and post-restart |
| Journal Mode | `wal-ready` | Reported by live `GET /api/v1/health` (HTTP `200`) |
| Schema Table Count | **142 tables** | Verified pre-timeout and post-restart |
| `PRAGMA integrity_check` | `[{"integrity_check":"ok"}]` | Verified post-restart |
| `PRAGMA foreign_key_check` | **0 violations** | Verified post-restart |

### Non-Empty SQLite Tables (Pre-Timeout Baseline)

Only 9 of the 142 tables contained rows in the inspected snapshot (all 133 remaining tables are initialized and empty, ready for live data):

| Table Name | Row Count | Domain |
| :--- | :---: | :--- |
| `satellite_scenes` | 24 | F03 Satellite Analysis |
| `schema_migrations` | 12 | Migration Tracking |
| `research_items` | 10 | F15 Open Environmental Research Hub |
| `waste_guidance_rules` | 10 | F14 Smart Waste Management Assistant |
| `measurement_parameter_definitions` | 5 | F05 Water QA/QC Lab & Measurements |
| `evidence_ledger_security_events` | 2 | F08 Evidence Integrity Ledger |
| `researcher_profiles` | 2 | F15 Open Environmental Research Hub |
| `research_broken_link_reports` | 1 | F15 Broken-Link Reporting |
| `users` | 1 | Auth / User Projection |

### Table Coverage Summary

The 142 SQLite tables span the platform's backend modules (core auth/audit/migrations, F02 anomaly detection & alerts, F03 satellite scenes & analyses, F04 hydrology watersheds/DEM metadata, F05 citizen reports & QA/QC laboratory measurements/calibrations, F06 digital twin models & runs, F07 BACI evaluations, F08 evidence ledger & security events, F09 soil health, F10 IoT devices/sensors/streams/DLQ, F11 comparison & reference sites, F12 smart tree tracking, F13 recommendations, F14 waste guidance, F15 research items/profiles/submissions/broken-link reports, F16 environmental interventions, and F20 blueprint records).

## 2. F19 Collaboration Database — Embedded PostgreSQL (PGlite)

| Check | Result | Evidence |
| :--- | :--- | :--- |
| Data Directory | `.ecosphere-data/f19-postgres` | Preserved intact during recovery |
| Engine Version | `PostgreSQL 19.0 (PGlite 0.6.4)` | Live `GET /api/v1/collaboration/status` HTTP `200` |
| Applied Migration | `001_f19_collaboration_portal_v1` | Reported by `/api/v1/collaboration/status` |
| Policy & Integration Tests | `collaborationPolicies.test.ts` **7/7 PASS**, `collaboration.test.ts` **1/1 PASS** | Executed sequentially with `--test-concurrency=1 --test-force-exit` |
| Optional External Services | `emailDeliveryConfigured: false`, `malwareScanningAvailable: false` | Explicitly reported by status endpoint (`CONFIGURATION_REQUIRED` for production mail/AV) |

## 3. Cloud Persistence — Firebase Firestore & Storage Schema

- **Provisioned Firestore DB ID**: `ai-studio-ecosphereaibluep-dd3a0caa-4770-4051-9ca3-842b0a074862` (not mutated during Phase 1 recovery).
- **Audited Rule Files**: `firestore.rules` (813 lines) and `storage.rules` (58 lines).
- **Key Firestore Collections Governed by Rules**: `users` (+ split `users/{uid}/private`), role lookup collections (`admins`, `reviewers`, `researchers`), citizen/environmental reports, `verificationReviews`, `trustScoreHistory`, `auditEvents`, `environmentalMeasurements`, `calibrationRecords`.
- **Verification Scope**: Static rule inspection completed; live Firestore Emulator test suite (`firestore.rules.test.ts`) is **NOT RUN** in this container.

## 4. Data Integrity Findings

1. **Fixed (`BUG-02`)**: `src/features/dashboard/dashboardService.ts` no longer falls back silently to `defaultDemoRepository` when `isDemoMode === false` without an injected real repository. All 6 panel loaders return `status: 'unavailable'`, `data: null`, `dataMode: 'UNAVAILABLE'`.
2. **Fixed real/demo separation (`BUG-08`)**: `defaultDemoRepository` remains in demo/preview branches only. Real notifications and public community reports are loaded from backend APIs; real research pages no longer silently fall back to fixtures; the public Impact page does not display sample outcomes to real sessions. Community station observations/intervention aggregates and public impact aggregates are not exposed by live public endpoints, so those sections remain empty rather than substituting sample data.
3. **No Silent Mock Fallback on Blocked Engines**: F06 Digital Twin, F07 BACI Python engine, and F20 Blueprint Generator do not fabricate persisted rows when their Python runtimes are absent; they return honest availability/HTTP `503` responses.

## 5. Readiness Verdict

- **SQLite Operational Persistence**: `VERIFIED`
- **F19 Embedded PostgreSQL Persistence**: `VERIFIED`
- **Firestore / Storage Rules (Static Audit)**: `VERIFIED` (dynamic emulator test: `NOT RUN`)
