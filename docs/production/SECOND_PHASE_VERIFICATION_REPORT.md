# EcoSphere AI — Post-Implementation Deep Verification & Staging Readiness Audit

**Audit Date:** 2026-12-31  
**Audit Type:** Independent Second-Phase Source, Runtime & Test Verification  
**Target Repository:** `https://github.com/zubair13411/EcoSphere-AI-`  
**Live Frontend:** `https://ecosphereaii.netlify.app/`  
**Workspace Examined:** `/app/applet` (`git status`: `fatal: not a git repository (or any of the parent directories): .git` — branch `feat/cloud-run-production` does not exist in this container)  
**Runtime Versions Measured:** Node `v22.24.0`, Python `3.11.2` (`/usr/bin/python3`), Docker: **not installed** in this container.

---

## 1. Executive Summary

This independent audit directly inspected the actual source files, configuration, scripts, database schemas, and test outputs. **Several major claims from the earlier `docs/production/*` documentation are NOT implemented in the codebase.**

Specifically:
- `migrations/postgres/` **does not exist**. All **142** core backend tables still run on synchronous `node:sqlite` (`DatabaseSync`). Only F19 Collaboration (`25` tables) uses PostgreSQL/PGlite.
- `@google-cloud/storage` **is not installed**, and no GCS adapter exists. All durable file writes go to the local filesystem (`ECOSPHERE_DATA_DIR` / `.ecosphere-data/*`).
- `Dockerfile` is still `node:22-alpine` with **no Python 3.11**, no scientific/geospatial packages, no `PROJ_DATA`, and no non-root user.
- `VITE_API_BASE_URL` and `VITE_WS_URL` **do not exist** anywhere in `src/`, `netlify.toml`, or `.env.example`. `demoTransport.ts` still unconditionally intercepts `*.netlify.app` hosts into `clientStandaloneRouter.ts`.
- `src/server/mqttWorker.ts` **stores raw unredacted payloads (including `deviceToken`) in `telemetry_dead_letters`** on write; redaction only happens on read. It also accepts topic/payload `deviceId` mismatches without rejecting them.
- F06, F07, and F20 test suites **all FAIL** in this environment due to missing Python scientific packages (`numpy`, etc.).
- `.github/workflows/` **does not exist**.

### Final Staging Decision

> **C. NOT READY FOR STAGING DEPLOYMENT**

The codebase compiles cleanly (`tsc --noEmit`), Vite builds (`dist/`), and existing SQLite/mock/policy unit tests pass. However, it is **not** ready for Cloud Run + Cloud SQL + GCS + Netlify production-connected staging because PostgreSQL migration, GCS storage, Python Docker containerization, `VITE_API_BASE_URL`/`VITE_WS_URL` frontend routing, dead-letter write-time redaction, and CI/CD workflows are not yet implemented in code.

---

## 2. Repository & Files Examined

| Area | Files Examined | Finding Status |
|---|---|---|
| Container & Deploy | `Dockerfile`, `docker-compose.yml`, `netlify.toml`, `.env.example`, `.github/workflows/` | PARTIALLY IMPLEMENTED |
| Backend Core | `server.ts`, `package.json`, `src/server/db.ts`, `src/server/apiV1Router.ts`, `src/server/security.ts`, `src/server/authMiddleware.ts`, `src/server/telemetryEngine.ts`, `src/server/mqttWorker.ts` | PARTIALLY IMPLEMENTED |
| Collaboration PG | `src/server/collaboration/pgDatabase.ts`, `src/server/collaboration/collaborationService.ts`, `src/server/collaboration/collaborationRouter.ts` | IMPLEMENTED BUT NOT RUNTIME VERIFIED (F19 only) |
| Frontend Transport | `src/services/apiClient.ts`, `src/services/demoTransport.ts`, `src/services/clientStandaloneRouter.ts` | PARTIALLY IMPLEMENTED |
| Live Dashboard Adapter | `src/data/api/apiRepository.ts`, `src/features/dashboard/DashboardPage.tsx`, `src/features/dashboard/dashboardLogic.ts` | VERIFIED WORKING |
| MQTT UI Formatter | `src/features/monitoring/monitoringTypes.ts`, `src/features/monitoring/LiveProvidersAndStreamsPanel.tsx`, `src/features/monitoring/SensorsRegistryPage.tsx` | VERIFIED WORKING |
| Scientific Bridges | `src/server/digitalTwin/pythonBridge.ts`, `src/server/digitalTwin/python/cli.py`, `src/server/impact/python/cli.py`, `scripts/f20_engine/requirements.txt` | FAILED (Python deps missing) |
| Prior Docs | `docs/production/*.md` | Contained overclaims vs actual code |

---

## 3. PostgreSQL Migration Audit

### Answers to Mandatory Questions
1. **Does production genuinely use PostgreSQL?** **NO.** `server.ts:24` unconditionally instantiates `new BackendDatabase()` (`node:sqlite` `DatabaseSync`), and `server.ts:168` calls `db.checkpointWal('TRUNCATE')`.
2. **Does any production repository still directly depend on `node:sqlite`?** **YES — all of them** except F19 (`CollaborationPgDatabase`).
3. **Are all existing SQLite tables represented in PostgreSQL?** **NO.** `migrations/postgres/` does not exist.
4. **Are indexes, foreign keys, constraints, and transactions preserved in PG?** **Only for F19 (`25` tables)** in `src/server/collaboration/pgDatabase.ts`. Zero coverage for the other **142** tables.
5. **Are all domain services using the PostgreSQL adapter?** **NO.**
6. **Can existing records be migrated while preserving IDs and relationships?** **NOT IMPLEMENTED.** (`scripts/backup-db.ts` and `scripts/restore-db.ts` handle SQLite hot backup/restore only.)
7. **Is there a working PostgreSQL migration command?** **NOT IMPLEMENTED.**
8. **Is the migration idempotent?** **NOT IMPLEMENTED** for the 142 SQLite tables. (`f19_schema_migrations` exists for F19 only.)
9. **Is there a backup and recovery procedure?** **PARTIALLY IMPLEMENTED** — SQLite backup/restore verified (`phase95.test.ts` disk-backed WAL test passed); Cloud SQL backup commands are documented only.
10. **Can records survive a Cloud Run container restart?** **NO** for the 142 SQLite tables on ephemeral Cloud Run disk. Only F19 supports `F19_PG_CONNECTION_STRING` / `PGHOST`.

### Existing Database Inventory

| Domain / Source File | Table Count | Tables | PostgreSQL Migration | Status |
|---|---|---|---|---|
| `src/server/db.ts` (Core, Users, Roles, Audit) | 5 | `users`, `user_roles`, `role_access_requests`, `audit_events`, `notifications` | None | NOT IMPLEMENTED |
| `src/server/db.ts` (Reports & Verification) | 7 | `reports`, `evidence_metadata`, `verification_cases`, `verification_reviews`, `trust_scores`, `trust_score_history`, `disputes`, `appeals` (8 total) | None | NOT IMPLEMENTED |
| `src/server/db.ts` (Monitoring & IoT) | 7 | `monitoring_stations`, `environmental_devices`, `device_lifecycle_events`, `environmental_measurements`, `calibration_records`, `environmental_alerts`, `telemetry_dead_letters` | None | NOT IMPLEMENTED |
| `src/server/db.ts` (Migration, Research, Recs, Waste, Trees, Soil) | 17 | `migration_batches`, `research_items`, `researcher_profiles`, `research_broken_link_reports`, `user_saved_research_items`, `user_saved_research_searches`, `recommendation_requests`, `recommendations`, `recommendation_feedback`, `waste_guidance_rules`, `waste_collection_requests`, `waste_reduction_logs`, `tree_records`, `tree_observations`, `tree_maintenance`, `tree_audit_events`, `soil_sites`, `soil_import_batches`, `soil_samples`, `soil_parameter_ranges` (20 total) | None | NOT IMPLEMENTED |
| `src/server/db.ts` (Interventions, Comparison, Satellite, Hydrology) | 28 | `interventions`, `intervention_evidence`, `intervention_indicators`, `intervention_milestones`, `intervention_participants`, `intervention_resources`, `intervention_updates`, `intervention_verifications`, `comparison_assessments`, `comparison_audit_events`, `comparison_datasets`, `comparison_groups`, `comparison_group_sites`, `comparison_reviews`, `satellite_analysis_runs`, `satellite_artifacts`, `satellite_change_results`, `satellite_jobs`, `satellite_scenes`, `hydrology_analysis_audit`, `hydrology_analysis_runs`, `hydrology_artifacts`, `hydrology_connectivity_results`, `hydrology_dem_artifacts`, `hydrology_dem_sources`, `hydrology_job_events`, `hydrology_jobs`, `hydrology_stream_networks`, `hydrology_terrain_products`, `hydrology_watersheds` (30 total) | None | NOT IMPLEMENTED |
| `src/server/db.ts` (F06 Digital Twin, F07 Impact/BACI, F08 Ledger, Science QA/QC, Schema) | 49 | `watershed_models`, `drainage_networks`, `drainage_nodes`, `drainage_conduits`, `model_subcatchments`, `model_input_datasets`, `model_scenarios`, `model_runs`, `model_run_events`, `model_output_artifacts`, `model_calibration_runs`, `model_validation_results`, `model_comparisons`, `model_audit_events`, `impact_records`, `impact_sites`, `impact_site_assignments`, `impact_study_periods`, `impact_observation_datasets`, `impact_observation_selections`, `impact_exclusions`, `impact_evaluations`, `impact_evaluation_history`, `impact_evaluation_results`, `impact_statistical_models`, `impact_assumption_assessments`, `impact_sensitivity_runs`, `impact_report_artifacts`, `impact_audit_events`, `evidence_ledger`, `evidence_ledger_backups`, `evidence_ledger_checkpoints`, `evidence_ledger_exports`, `evidence_ledger_outbox`, `evidence_ledger_security_events`, `evidence_ledger_verifications`, `measurement_instruments`, `measurement_parameter_definitions`, `measurement_import_batches`, `measurement_import_rows`, `measurement_qa_results`, `measurement_replicates`, `measurement_uncertainty`, `measurement_validation_history`, `measurement_duplicate_reviews`, `measurement_exports`, `measurement_audit_events`, `schema_migrations` (49 total — exact distinct count across `db.ts`: **119 tables**) | None | NOT IMPLEMENTED |
| `src/server/anomaly/anomalyRepository.ts` | 4 | `anomaly_model_profiles`, `anomaly_analysis_runs`, `environmental_anomaly_events`, `anomaly_feedback` | None | NOT IMPLEMENTED |
| `src/server/spatial/spatialRepository.ts` | 4 | `spatial_entity_index`, `spatial_features`, `spatial_analysis_runs`, `spatial_import_batches` | None | NOT IMPLEMENTED |
| `src/server/blueprints/blueprintRepository.ts` | 15 | `f20_pilot_projects`, `f20_pilot_sites`, `f20_env_observations`, `f20_source_references`, `f20_monitoring_locations`, `f20_monitoring_requirements`, `f20_infrastructure_inventory`, `f20_budget_profiles`, `f20_budget_items`, `f20_blueprints`, `f20_blueprint_versions`, `f20_generation_jobs`, `f20_replication_projects`, `f20_document_exports`, `f20_audit_events` | None | NOT IMPLEMENTED |
| `src/server/collaboration/pgDatabase.ts` (F19) | 25 | `f19_schema_migrations`, `collab_users`, `collab_sessions`, `collab_password_reset_tokens`, `organizations`, `organization_memberships`, `workspaces`, `workspace_memberships`, `projects`, `project_memberships`, `invitations`, `tasks`, `task_assignments`, `task_dependencies`, `milestones`, `milestone_dependencies`, `evidence_items`, `evidence_versions`, `evidence_access_grants`, `evidence_permission_events`, `project_comments`, `collaboration_activity`, `collab_audit_events`, `collab_notifications`, `source_module_references` | Inline DDL in `pgDatabase.ts` | IMPLEMENTED BUT NOT RUNTIME VERIFIED (against Cloud SQL) |

**Totals:** `119 + 4 + 4 + 15 = 142` SQLite tables **NOT migrated**; `25` F19 Collaboration tables implemented for PostgreSQL/PGlite.

---

## 4. Google Cloud Storage Audit

**Status: NOT IMPLEMENTED**

- `@google-cloud/storage` is **absent** from `package.json`.
- Zero GCS client or signed-URL adapter code exists in `src/`.
- All durable artifact paths write directly to local disk (`ECOSPHERE_DATA_DIR`, defaulting to `.ecosphere-data`):
  - Evidence originals & public derivatives: `src/server/apiV1Router.ts:905-909`
  - F19 collaboration evidence files: `src/server/collaboration/collaborationService.ts:2162-2167, 2285-2290`
  - Science artifacts: `src/server/science/scienceRepository.ts:848-849`
  - Impact / BACI artifacts: `src/server/impact/impactService.ts:728-729`
  - Soil artifacts: `src/server/soil/soilRouter.ts:620-626`
  - Satellite artifacts: `src/server/satellite/satelliteRepository.ts:93-95`
  - Digital Twin exports: `src/server/digitalTwin/digitalTwinRepository.ts:1156-1162`
  - Hydrology artifacts & DEM cache: `src/server/hydrology/hydrologyRepository.ts:72-73, 156-157`, `src/server/hydrology/demProviders.ts:398, 423`
  - Ledger checkpoints & artifacts: `src/server/ledger/ledgerService.ts:291, 314, 397, 425, 777, 782`
  - Blueprint PDF/ZIP exports: `src/server/blueprints/blueprintRepository.ts:407, 1400-1401`
  - Demo session directory: `src/server/demo/demoSession.ts:148`
- Local evidence integrity validation (magic-byte checks, original/public separation, redaction) **is** verified working in `backend.test.ts` and `phase95.test.ts`.

---

## 5. Docker & Python Scientific Runtime Audit

**Docker Status: PARTIALLY IMPLEMENTED / NOT RUNTIME VERIFIED**  
- `docker` binary is **not installed** in this container (`which docker` empty), so image build and in-container execution could not be performed.
- Actual `Dockerfile` (`32` lines) uses `node:22-alpine` (`builder` + `runner`).
- Missing from `Dockerfile`:
  - Debian-based image (`node:22-bookworm-slim`) for geospatial native libraries.
  - Python 3.11.x installation and virtual environment (`/opt/ecosphere-py`).
  - Python packages from `scripts/f20_engine/requirements.txt` (`jinja2`, `geopandas`, `shapely`, `pyproj`, `pyogrio`, `reportlab`, `pydantic`) plus `numpy`, `scipy`, `pandas`, `pyswmm`, `swmm-toolkit`, `rasterio`.
  - `PROJ_DATA=/usr/share/proj` (after verifying path inside Debian image).
  - Non-root runtime user (`USER node`).
  - `start` script uses `tsx server.ts` (OK with `tsx` in `dependencies`), though compiled JS output is not used.

**Python Packages in Current Container (`/usr/bin/python3`, `Python 3.11.2`):**
- `numpy`: **MISSING** (`ModuleNotFoundError`)
- `scipy`: **MISSING**
- `pandas`: **MISSING**
- `pyswmm`: **MISSING**
- `swmm`: **MISSING**
- `geopandas`: **MISSING**
- `shapely`: **MISSING**
- `pyproj`: **MISSING**
- `rasterio`: **MISSING**
- `jinja2`: **MISSING**
- `reportlab`: **MISSING**
- No venv found at `.ecosphere-data/f20-venv` or `/opt/ecosphere-py`.

**Scientific Engine Results:**
- **F06 Digital Twin / SWMM** (`src/server/digitalTwin/digitalTwin.test.ts`): **FAILED** (`0/1` pass; `cli.py` crashes with `ModuleNotFoundError: No module named 'numpy'`).
- **F07 BACI Statistical Analysis** (`src/server/impact/impact.test.ts`): **FAILED** (`0/1` pass; `cli.py` crashes with `ModuleNotFoundError: No module named 'numpy'`).
- **F20 Deployment Blueprint Generator** (`src/server/blueprints/blueprints.test.ts`): **FAILED** (`0/1` pass; `503 !== 200`, Python engine dependencies unavailable).

---

## 6. Netlify Frontend Integration Audit

**Status: PARTIALLY IMPLEMENTED (Source Code Does NOT Yet Support Cloud Run URL Env Vars)**

- **A. Source code supports `VITE_API_BASE_URL` / `VITE_WS_URL`?** **NO.** `grep` across `src/`, `netlify.toml`, and `.env.example` returned **zero matches** for both variables.
- `src/services/apiClient.ts:64` sends relative paths (`/api/v1/...`).
- `src/services/demoTransport.ts:91` checks `if (isApiV1 && isStandaloneHost())` and **unconditionally** routes `*.netlify.app` requests to `clientStandaloneRouter.ts` — there is no priority check for a configured production backend URL.
- `src/services/apiClient.ts:207` builds the WebSocket URL from `window.location.host` (`${proto}//${window.location.host}/ws/telemetry`), which points at Netlify instead of Cloud Run.
- **B. Netlify dashboard has `VITE_API_BASE_URL` / `VITE_WS_URL` configured?** **BLOCKED BY CLOUD INFRASTRUCTURE** (not verifiable from this container).
- **C. New Netlify production build uses them?** **NO** (not yet implemented in code or deployed).
- **What IS verified working:** `netlify.toml` SPA fallback (`/* -> /index.html 200`), standalone Demo session default `false` (so `/sign-up` and `/sign-in` work), live `ApiEcoSphereRepository` for real-account Overview dashboard panels (`src/data/api/apiRepository.ts`), and global `ErrorBoundary`.

---

## 7. WebSocket Integration Audit

**Status: VERIFIED WORKING (Backend Single-Instance Only) / NOT IMPLEMENTED (Frontend `VITE_WS_URL`)**

- `src/server/security.ts:228-421` (`attachTelemetryWebSocketServer`):
  - Enforces origin allowlist (`isOriginAllowed`) on HTTP upgrade.
  - Enforces `{ type: 'ws:auth', token }` or `Authorization: Bearer` handshake with `4000 ms` timeout (`4401` close code on failure).
  - Verifies Firebase ID token and resolves DB roles.
  - Enforces `restricted_organization` device privacy filter on broadcasts.
  - Implements `30_000 ms` ping/pong heartbeat and graceful shutdown (`1001`).
  - Verified by `phase95.test.ts` (`Restricted device privacy, token rotation, device disable, and authenticated WebSocket isolation`).
- **Missing / Limitations:**
  - Frontend uses `window.location.host` instead of `VITE_WS_URL`.
  - No shared event distribution (Redis Pub/Sub or PostgreSQL `LISTEN/NOTIFY`) exists — strictly single-instance Cloud Run only.
  - `src/services/apiClient.ts` reconnects every 5 s on close, which helps with Cloud Run's 60-minute max WebSocket timeout, though token refresh is handled via `user.getIdToken()`.

---

## 8. MQTT Broker Integration Audit

**Status: PARTIALLY IMPLEMENTED (Security & Validation Defects Found) / BLOCKED BY CREDENTIALS**

- Verified in `src/server/mqttWorker.ts`:
  - Uses `mqtt` (`5.17.0`), connects when `MQTT_BROKER_URL` is set, reports `MQTT_PROVIDER_NOT_CONFIGURED` honestly when unset, redacts broker URL credentials in `getStatus()`, verifies scrypt device token via `verifyDeviceCredential()`, and calls `ingestTelemetry()`.
- **Critical Defects Identified:**
  1. **Raw `deviceToken` stored in dead-letter DB rows (`src/server/mqttWorker.ts:123 & 146`):** Writes `rawPayload.slice(0, 2048)` directly to `telemetry_dead_letters` without calling `redactSecretsFromJson()`. Redaction only runs on read (`iotEngine.ts:146`, `apiV1Router.ts:1900`).
  2. **Topic/payload `deviceId` mismatch NOT rejected (`src/server/mqttWorker.ts:132-135`):** If `parsed.deviceId` differs from `topicDeviceId` (3rd topic segment), it silently uses `parsed.deviceId` instead of rejecting with a mismatch error.
  3. **`.env.example:19` topic mismatch:** Lists `MQTT_TOPIC_PREFIX=ecosphere/telemetry/#` instead of `ecosphere/devices/+/telemetry` (the actual default in `mqttWorker.ts:32`).
  4. **No explicit `device.protocol === 'MQTT'` or `device.mode === 'PHYSICAL'` check inside `mqttWorker.ts`.**
  5. **No distributed worker lease / PostgreSQL advisory lock** to prevent duplicate MQTT consumers during overlapping Cloud Run revisions.
  6. **No automated MQTT broker integration test** (live or local embedded broker) verifying TLS connect, topic mismatch, invalid token, and dead-letter write-time redaction.

---

## 9. Firebase & Application Security Audit

**Status: VERIFIED WORKING (Auth/RBAC/Headers) / PARTIALLY IMPLEMENTED (CORS Multi-Origin)**

- `src/server/authMiddleware.ts`: Cryptographically verifies Firebase RS256 ID tokens against Google's x509 public certs (`aud`, `iss`, `sub`, `exp`, `iat`, signature) — zero IAM / Admin SDK dependency. (Note: token revocation checks are not available without Admin SDK.)
- RBAC (`requireVerifiedEmail`, `requireRoles`), anti-self-escalation, admin-only device provisioning, scrypt device tokens (`eco_dev_...`), IDOR protections, and `helmet`-equivalent security headers all verified by `backend.test.ts` and `phase95.test.ts`.
- **CORS gap (`src/server/security.ts:92-128`):** `isOriginAllowed` only allows `localhost:3000`, `127.0.0.1:3000`, `hostHeader`, and a single `process.env.APP_URL`. `https://ecosphereaii.netlify.app` is **not** in the default allowlist unless `APP_URL` is set to it, and multiple allowed origins are not supported.
- No hardcoded secrets or service account JSON keys found.

---

## 10. Health Check & Deployment Command Audit

- **`GET /api/v1/health` (`src/server/apiV1Router.ts:183-195`):** Checks SQLite health/WAL/integrity and returns `mqtt` worker status. Does **not** report PostgreSQL connectivity, migration version, Python runtime availability, F06/F07/F20 readiness, or GCS storage availability.
- **Deployment commands in prior `docs/production/GOOGLE_CLOUD_RUN_DEPLOYMENT.md`:**
  - Flagged as **incomplete / inaccurate**: passing `--add-cloudsql-instances` and `PGHOST=/cloudsql/...` does **not** switch the 142 SQLite tables to PostgreSQL; `--set-secrets` references `ecosphere-db-password`, `ecosphere-mqtt-url`, `ecosphere-openaq-key` without specifying `gcloud secrets create` or IAM `roles/secretmanager.secretAccessor`; omits API enablement (`run`, `sqladmin`, `artifactregistry`, `secretmanager`, `storage`); omits `APP_URL=https://ecosphereaii.netlify.app` for CORS; sets `--max-instances=3` even though WebSocket broadcasts and MQTT ingestion have no multi-instance coordination (`--max-instances=1` is required initially).

---

## 11. Exact Test Command Outputs

| Command | Tests | Pass | Fail | Skipped | Notes |
|---|---|---|---|---|---|
| `npm run lint` (`tsc --noEmit`) | — | PASS | 0 | 0 | Exited 0 |
| `npm run build` (`vite build`) | — | PASS | 0 | 0 | Built in `2.57s` (`dist/assets/index-KBgjDA_m.js` `5,091.85 kB`) |
| `npx tsx --test src/server/backend.test.ts` | 5 | 5 | 0 | 0 | PASS |
| `npx tsx --test src/server/iot/iot.test.ts` | 4 | 4 | 0 | 0 | PASS |
| `npx tsx --test src/server/phase01.test.ts` | 6 | 6 | 0 | 0 | PASS (includes demo separation assertion) |
| `npx tsx --test src/features/dashboard/dashboardLogic.test.ts` | 11 | 11 | 0 | 0 | PASS |
| `npx tsx --test src/server/demo/demo.test.ts` | 3 | 3 | 0 | 0 | PASS |
| `npx tsx --test src/server/collaboration/collaborationPolicies.test.ts` | 7 | 7 | 0 | 0 | PASS |
| `npx tsx --test src/server/phase95.test.ts` | 6 | 5 | 1 | 0 | FAIL line `638`: `Satellite analysis endpoint returns CONFIGURATION_REQUIRED when unconfigured` (`401 !== 200`) |
| `npx tsx --test src/server/digitalTwin/digitalTwin.test.ts` (F06) | 1 | 0 | 1 | 0 | FAIL (`false !== true`; `ModuleNotFoundError: No module named 'numpy'`) |
| `npx tsx --test src/server/impact/impact.test.ts` (F07) | 1 | 0 | 1 | 0 | FAIL (`false !== true`; `ModuleNotFoundError: No module named 'numpy'`) |
| `npx tsx --test src/server/blueprints/blueprints.test.ts` (F20) | 1 | 0 | 1 | 0 | FAIL (`503 !== 200`; Python venv/deps missing) |
| **Combined run total** | **45** | **41** | **4** | **0** | `duration_ms: 26029` |

---

## 12. Critical Defects & Safe Recommended Fixes (Prioritized)

1. **[P0 — Security] MQTT dead-letter write-time secret leak (`src/server/mqttWorker.ts:123,146`):** Wrap `rawPayload` with `redactSecretsFromJson()` **before** calling `this.db.recordDeadLetter(...)`.
2. **[P0 — Security] MQTT topic/payload `deviceId` mismatch (`src/server/mqttWorker.ts:130-136`):** Reject any message where `parsed.deviceId` is present and `!== topicDeviceId`, plus verify `device.protocol === 'MQTT'` and `device.mode === 'PHYSICAL'` before accepting as `REAL_SENSOR_DATA`.
3. **[P0 — Architecture] No PostgreSQL migration for 142 SQLite tables:** Build `migrations/postgres/` + async PostgreSQL repositories + SQLite→PG data migration CLI with dry-run & verification counts before deploying to Cloud Run.
4. **[P0 — Architecture] No GCS storage adapter:** Add `@google-cloud/storage` + storage abstraction preserving local disk fallback for dev/tests and keeping private evidence non-public.
5. **[P0 — Deployment] `Dockerfile` lacks Python 3.11 scientific stack:** Rebuild on `node:22-bookworm-slim`, install Python 3.11 + venv (`/opt/ecosphere-py`) with F06/F07/F20 dependencies, verify `PROJ_DATA`, add non-root user, and build/test with Docker in a Docker-capable CI runner.
6. **[P1 — Integration] Missing `VITE_API_BASE_URL` & `VITE_WS_URL` in `apiClient.ts` / `demoTransport.ts`:** Add explicit env-driven URL resolution with strict priority (configured backend → explicit Showcase Demo → local dev → clear error state; never silent demo fallback on production).
7. **[P1 — Security] Multi-origin CORS allowlist (`src/server/security.ts`):** Support comma-separated `CORS_ALLOWED_ORIGINS` (including `https://ecosphereaii.netlify.app`).
8. **[P1 — Config] `.env.example` topic mismatch:** Change `MQTT_TOPIC_PREFIX` from `ecosphere/telemetry/#` to `ecosphere/devices/+/telemetry`.
9. **[P1 — Test] Fix `phase95.test.ts:638` satellite auth assertion (`401 !== 200`).**
10. **[P2 — Ops] Add `.github/workflows/` CI/CD pipeline**, enhance `/api/v1/health` with PG/GCS/Python readiness checks, and add a PostgreSQL advisory lock for the single MQTT worker.

---

## 13. Exact Remaining Manual Actions

- Create/checkout branch `feat/cloud-run-production` in your local GitHub clone (container has no `.git`).
- Enable GCP APIs (`run`, `sqladmin`, `artifactregistry`, `secretmanager`, `storage`).
- Provision Cloud SQL PostgreSQL instance, database, user, and Secret Manager entries with least-privilege IAM service account.
- Provision GCS bucket (`uniform-bucket-level-access`, private by default).
- Provision external TLS MQTT broker (e.g., HiveMQ Cloud / EMQX Cloud) and store `MQTT_BROKER_URL`, `MQTT_USERNAME`, `MQTT_PASSWORD` in Secret Manager.
- Verify the rebuilt Docker image in CI/CD (with F06/F07/F20 tests passing **inside the container**).
- Configure `VITE_API_BASE_URL` and `VITE_WS_URL` in Netlify environment settings and trigger a fresh production build only after Cloud Run staging passes smoke checks.

---

## 14. Verdict

**C. NOT READY FOR STAGING DEPLOYMENT**

The existing React/Express application works well in local/preview SQLite mode (41/45 tested assertions pass, including live dashboard real-account API repository, auth/RBAC, WebSocket isolation, IoT device tokens, and demo/live separation). However, the previous documentation prematurely marked Cloud SQL, GCS, Docker+Python, Netlify `VITE_API_BASE_URL`/`VITE_WS_URL`, and MQTT write-time redaction as complete when they are **not yet implemented in code**. Moving to Cloud Run staging safely requires completing items P0–P1 above and re-verifying inside an actual Docker container against a staging PostgreSQL database and GCS bucket.
