# Phase 01 — Codebase Inventory

**Audit Date**: 2026-12-27  
**Repository State**: Non-git workspace directory (no `.git` directory present).  
**Runtime**: Node.js `v22.24.0`, Express + Vite SPA (`server.ts`, port `3000`), Python `3.11.2` (`/usr/bin/python3`), embedded PostgreSQL 19.0 (`PGlite 0.6.4`), SQLite (`node:sqlite`, WAL mode).

## 1. Root Files & Configuration
- `package.json`, `bun.lock`, `tsconfig.json`, `vite.config.ts`, `eslint.config.mjs`, `index.html`, `metadata.json`
- `server.ts` — Express server entry point with security headers, CORS allowlist, `/api/v1` API router, `/ws/telemetry` WebSocket server, MQTT worker, and Vite dev middleware (or static `dist/` serving in production)
- `Dockerfile`, `docker-compose.yml`, `.env.example`, `.gitignore`
- `firebase-applet-config.json`, `firebase-blueprint.json`, `firestore.rules`, `firestore.indexes.json`, `firestore.rules.test.ts`, `storage.rules`
- `security_spec.md`, `walkthrough.md`

## 2. Frontend Feature Directories (`src/features/`) — 29 Directories
`account`, `admin`, `auth`, `blueprints`, `collaboration`, `comparison`, `dashboard`, `digitalTwin`, `hydrology`, `impact`, `intelligence`, `interventions`, `ledger`, `migration`, `monitoring`, `onboarding`, `placeholders`, `preview`, `public`, `recommendations`, `reports`, `research`, `satellite`, `science`, `soil`, `spatial`, `trees`, `verification`, `waste`.

## 3. Backend Modules (`src/server/`)
- **Core files**: `apiV1Router.ts`, `authMiddleware.ts`, `db.ts`, `mqttWorker.ts`, `openapi.ts`, `providers.ts`, `rateLimit.ts`, `satelliteEngine.ts`, `security.ts`, `telemetryEngine.ts`, `types.ts`
- **Mounted sub-routers in `apiV1Router.ts`**:
  - `/api/v1/spatial` (`spatial/`)
  - `/api/v1/monitoring/anomalies` (`anomaly/`)
  - `/api/v1/monitoring/satellite` (`satellite/`)
  - `/api/v1/hydrology` (`hydrology/`)
  - `/api/v1/science/measurements` (`science/`)
  - `/api/v1/models` (`digitalTwin/`)
  - `/api/v1/impact` (`impact/`)
  - `/api/v1/evidence/ledger` (`ledger/`)
  - `/api/v1/monitoring/soil` (`soil/`)
  - `/api/v1/monitoring` (`iot/`)
  - `/api/v1/comparison` (`comparison/`)
  - `/api/v1/trees` (`trees/`)
  - `/api/v1/recommendations` (`recommendations/`)
  - `/api/v1/waste` (`waste/`)
  - `/api/v1/research` (`research/`)
  - `/api/v1/interventions` (`interventions/`)
  - `/api/v1/collaboration` (`collaboration/`)
  - `/api/v1/blueprints` (`blueprints/`)

## 4. Route Catalog (`src/app/routeCatalog.ts` vs `src/app/AppRouter.tsx`)
- **Total routes defined**: `88`
- **Initially handled (before Phase 1 repairs)**: `76`
- **Placeholder fallbacks identified & repaired in Phase 1**: `12`
  - Public (3): `pub-privacy` (`/privacy`), `pub-terms` (`/terms`), `pub-accessibility` (`/accessibility`)
  - Application (9): `app-water-station`, `app-air-station`, `app-risk`, `app-risk-detail`, `app-forecasts`, `app-impact`, `app-impact-detail`, `app-admin-configuration`, `app-admin-content`
- **After Phase 1 repairs**: `88/88` routes explicitly mapped to implemented components (`0` placeholder fallbacks).

## 5. Scripts & Documentation
- `scripts/`: `backup-db.ts`, `restore-db.ts`, `verify_evidence_package.py`, `f20_engine/` (Python GeoPandas/Jinja2/ReportLab engine + tests)
- `docs/`: 28 Markdown files (`FEATURE_02`..`FEATURE_20`, `MASTER_COMPLETION_RECORD.md`, `PHASE_9_5_*`, `PHASE_10A_*`, `DATABASE_PRODUCTION_ARCHITECTURE.md`, `DEPLOYMENT_RUNBOOK.md`, `PRODUCTION_OPERATIONS.md`, etc.) plus `docs/qa/`

## 6. Modules Audited as Absent
- **F17 / Feature 17**: `0` matches across `src/` and `docs/` (`NOT_IMPLEMENTED`).
- **F18 / Feature 18**: `0` matches across `src/` and `docs/` (`NOT_IMPLEMENTED`).

## 7. Files Created or Modified During Phase 1 Recovery & Resumption
- **Modified**:
  - `src/server/providers.ts` (bounded exponential backoff retry, HTTP 429 `Retry-After` parsing, structured error codes)
  - `src/server/apiV1Router.ts` (added RBAC-protected `GET /api/v1/admin/configuration` returning canonical `TRUST_SCORE_WEIGHTS`, non-secret integration flags, and SQLite health)
  - `src/features/dashboard/dashboardService.ts` (added `resolveDashboardRepository`, disabled silent `defaultDemoRepository` substitution when `isDemoMode === false`)
  - `src/features/dashboard/DashboardPage.tsx` (explicitly passes `isDemoMode` to all 6 panel loaders)
  - `src/app/AppRouter.tsx` (wired all 12 formerly placeholder routes)
  - `src/features/public/index.ts`, `src/features/monitoring/index.ts`, `src/features/admin/index.ts` (barrel exports)
- **Created**:
  - `src/features/public/LegalPages.tsx`
  - `src/features/monitoring/StationDetailPage.tsx`
  - `src/features/admin/AdminConfigurationPage.tsx`
  - `src/features/admin/AdminContentModerationPage.tsx`
  - `src/features/intelligence/RiskAnalyzerPage.tsx`
  - `src/features/intelligence/ForecastsPage.tsx`
  - `src/features/impact/ImpactTrackerPage.tsx`
  - `src/server/phase01.test.ts`
