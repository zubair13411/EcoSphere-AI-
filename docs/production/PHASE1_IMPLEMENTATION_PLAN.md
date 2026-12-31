# EcoSphere AI — Phase 1 Implementation Plan

**Source Audit:** `docs/production/SECOND_PHASE_VERIFICATION_REPORT.md`  
**Target Branch Name (for local Git sync):** `fix/phase1-production-foundation`  
**Workspace Git Status Notice:** The container workspace (`/app/applet`) does not contain a `.git` directory (`git` metadata is absent). Changes are implemented directly in the workspace tree; creating branch `fix/phase1-production-foundation` and committing must be performed in the operator's local Git clone when syncing back to `https://github.com/zubair13411/EcoSphere-AI-`.

---

## 1. Verified Defects Being Fixed in Phase 1

1. **MQTT Dead-Letter Secret Exposure & Weak Topic/Device Validation (`src/server/mqttWorker.ts`, `src/server/iot/iotEngine.ts`, `src/server/telemetryEngine.ts`)**
   - `mqttWorker.ts` persisted raw JSON payloads (including `deviceToken`) into `telemetry_dead_letters` on malformed JSON and auth failure.
   - `telemetryEngine.ts` persisted `JSON.stringify(payload ?? {})` into `telemetry_dead_letters` without redaction.
   - `mqttWorker.ts` accepted arbitrary topic shapes with >= 3 segments and silently preferred `parsed.deviceId` over `topicDeviceId` on mismatch.
   - `mqttWorker.ts` did not explicitly reject disabled, retired, non-MQTT, or non-PHYSICAL devices before credential verification/ingestion.
   - `mqttWorker.ts` lacked a double-start guard in `start()`.
   - `.env.example` and `docs/DEPLOYMENT_RUNBOOK.md` referenced `ecosphere/telemetry/#` instead of `ecosphere/devices/+/telemetry`.

2. **Dockerfile Missing Python Scientific Runtime (`Dockerfile`, `requirements-scientific.txt`, Python bridges)**
   - Current `Dockerfile` uses `node:22-alpine` with no Python 3.11 interpreter, no native GIS libraries (`GEOS`/`PROJ`/`GDAL`), and no virtualenv.
   - Scientific engines require:
     - **F06 Digital Twin (`src/server/digitalTwin/python/`)**: `numpy`, `pandas`, `scipy`, `pyswmm`, `swmm-toolkit`, `shapely`, `pyproj`
     - **F07 Impact / BACI (`src/server/impact/python/`)**: `numpy`, `pandas`, `scipy` (optional `statsmodels`)
     - **F20 Blueprints (`scripts/f20_engine/`)**: `jinja2`, `geopandas`, `shapely`, `pyproj`, `pyogrio`, `reportlab`, `pydantic`, `pytest`
   - Python binary resolution across the three bridges checked slightly different env vars and lacked `PYTHON_EXECUTABLE`.

3. **Netlify API, WebSocket & Multi-Origin CORS Integration (`src/services/runtimeConfig.ts`, `src/services/apiClient.ts`, `src/services/demoTransport.ts`, `src/server/security.ts`)**
   - Frontend had no `VITE_API_BASE_URL` or `VITE_WS_URL` support.
   - `demoTransport.ts` and `apiClient.ts` unconditionally intercepted/fell back to `clientStandaloneRouter.ts` on `*.netlify.app` and on HTTP 404/502 or network errors, risking silent substitution of simulated data for failed real API calls.
   - `createTelemetryWebSocket()` hard-coded `window.location.host` and simulated telemetry on static hosts regardless of whether a real backend was configured.
   - `isOriginAllowed()` in `src/server/security.ts` only checked a single `APP_URL`, lacking comma-separated `CORS_ORIGINS` support for HTTP CORS and WebSocket upgrades.

4. **Phase 9.5 Test Failure (`src/server/phase95.test.ts:638`)**
   - `POST /api/v1/monitoring/satellite/analyze` is intentionally protected by `auth.authenticate` and `auth.requireVerifiedEmail` in `src/server/apiV1Router.ts:1996`, but the test called it without an `Authorization` header (`401 !== 200`).

---

## 2. Explicit Scope Boundaries (Phase 1 vs. Later Phases)

### In Scope (Phase 1)
- Recursive case-insensitive secret redaction prior to dead-letter persistence (MQTT + `telemetryEngine`).
- Strict MQTT topic parsing, topic/payload `deviceId` match, device state/protocol/mode checks, double-start guard, injectable fake broker hook for automated tests.
- Production `Dockerfile` on `node:22-bookworm-slim` with Python 3.11 venv (`/opt/ecosphere-py`), non-root user, `requirements-scientific.txt`, and unified `PYTHON_EXECUTABLE` lookup across F06/F07/F20 bridges.
- Centralized `VITE_API_BASE_URL`, `VITE_WS_URL`, explicit demo mode routing (zero silent demo fallback when real backend is configured or on error), and `CORS_ORIGINS` allowlist on HTTP + WS.
- Fixing `phase95.test.ts:638` without weakening authentication.
- Adding automated tests: `src/server/mqttSecurity.test.ts` and `src/services/apiClient.test.ts`.
- Updating `.env.example`, `docs/DEPLOYMENT_RUNBOOK.md`, and writing all five Phase 1 verification/implementation docs.

### Out of Scope (Deferred to Phase 2+)
- Migrating the 142 SQLite tables in `src/server/db.ts` (and domain modules) to Google Cloud SQL PostgreSQL.
- Implementing the Google Cloud Storage adapter for binary evidence objects.
- Provisioning live GCP resources (Cloud Run, Cloud SQL, GCS, Secret Manager, Artifact Registry).
- Connecting to a live external MQTT broker or modifying the live Netlify deployment.
- Rewriting or redesigning UI components.

---

## 3. Known Environment Constraints
- **Docker CLI**: Not installed in this container — Docker image build cannot be executed locally here and will be reported honestly as blocked.
- **Python Packages**: `/usr/bin/python3` is Python `3.11.2`, but third-party scientific packages (`numpy`, `scipy`, `pandas`, `pyswmm`, `geopandas`, `shapely`, `pyproj`, `reportlab`, etc.) are not installed in this container and no venv exists.
- **Git Repository**: No `.git` directory in `/app/applet`.
- **External Credentials**: No live MQTT broker credentials, OpenAQ API key, Copernicus OAuth credentials, or Cloud Run URL are present in this container.
