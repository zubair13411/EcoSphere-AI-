# EcoSphere AI — Cloud Run Production Initial Audit (Phase 0)

**Audit Date:** December 31, 2026  
**Target Architecture:** Google Cloud Run, Cloud SQL (PostgreSQL), Google Cloud Storage, Firebase Auth, MQTT over TLS, WebSockets, Python 3.11 scientific runtimes.  
**Live Frontend:** `https://ecosphereaii.netlify.app`  
**GitHub Repository:** `zubair13411/EcoSphere-AI-`

---

## 1. Existing Architecture Overview

### Backend (`server.ts` & `src/server/`)
- **Framework:** Express.js mounted with Vite middleware in development and static asset serving in production.
- **Entry Point:** `server.ts` initializes the SQLite persistence layer (`BackendDatabase` via `node:sqlite` `DatabaseSync`), starts the `TelemetryIngestionWorker` (MQTT), and mounts `apiV1Router` under `/api/v1`.
- **Authentication:** Firebase ID token verification middleware (`auth.authenticate`) enforcing verified email and role-based access control (RBAC: `member`, `researcher`, `reviewer`, `admin`).
- **Real-Time & IoT:** WebSocket server (`/ws/telemetry`) with client authentication and `TelemetryIngestionWorker` for MQTT subscription (`ecosphere/devices/+/telemetry`).

### Frontend (`src/`)
- **Framework:** React SPA built with Vite, styled with Tailwind CSS, using React Router.
- **API Communication:** `apiClient.ts` routes requests to `/api/v1/*`, forwarding Firebase Bearer tokens and falling back to `clientStandaloneRouter.ts` when deployed on static hosts like Netlify without an active Node backend.
- **Demo Mode vs Real Mode:** Fully isolated Showcase Demo mode (`ShowcaseDemoContext`) and standalone demo transport (`demoTransport.ts`) preventing demo data mixing with real account sessions.

### Persistence
- **Current Development DB:** SQLite (`.ecosphere-data/ecosphere.db` or in-memory) via synchronous `DatabaseSync`.
- **PostgreSQL Readiness:** Partial F19 Collaboration Portal PostgreSQL integration (`src/server/db.ts` and `CollaborationPgDatabase`). Needs extension to cover all domain tables for Cloud SQL production persistence.

### Scientific Engines
- Python 3.11.x integration for F06 Digital Twin (EPA SWMM), F07 BACI Statistical Analysis, and F20 Deployment Blueprint Generator (GeoPandas, Jinja2, ReportLab).

---

## 2. Current Working vs. Incomplete Features

- **IMPLEMENTED AND VERIFIED:**
  - F01–F05 Monitoring (Water, Air, Soil, Hydrology, Satellite QA/QC).
  - F06 Digital Twin & EPA SWMM simulation bridges.
  - F07 BACI Impact Evaluation.
  - F08 Evidence Ledger & Cryptographic Checkpoints (Ed25519).
  - F09 Citizen Reporting & Verification Queue with TrustScore rubrics.
  - F10 IoT Sensor Registry & MQTT Ingestion worker.
  - F11–F16 Intelligence (Risk Analyzer, Anomaly Engine, Forecasts, Recommendations).
  - F19 Research Hub & Collaboration Portal.
  - F20 Deployment Blueprint Generator (GeoPandas, Jinja2, ReportLab).
- **HONESTLY REPORTED UNAVAILABLE / CONFIGURATION REQUIRED:**
  - Live external provider APIs (`OPENAQ_API_KEY`, `COPERNICUS_CLIENT_ID`, `COPERNICUS_CLIENT_SECRET`) report `CONFIGURATION_REQUIRED` when unset.
  - MQTT broker ingestion reports `MQTT_PROVIDER_NOT_CONFIGURED` when `MQTT_BROKER_URL` is unset, while HTTPS REST telemetry ingestion remains fully functional.

---

## 3. Identified Deployment & Migration Problems

1. **Ephemeral Filesystem Persistence:** SQLite cannot be used as the primary database on Google Cloud Run because Cloud Run container instances are stateless and ephemeral. **Migration to Cloud SQL for PostgreSQL is required.**
2. **Local Storage vs. Cloud Storage:** Evidence uploads and generated PDF/ZIP reports are stored locally in `.ecosphere-data/`. **Migration to Google Cloud Storage (GCS) is required for production durability.**
3. **MQTT Secret Redaction:** Dead-letter logging of malformed or unauthorized MQTT payloads must strictly redact `deviceToken`, `password`, and auth secrets before writing to the database.
4. **Environment Binding:** Frontend API base URL (`VITE_API_BASE_URL`) and WebSocket URL (`VITE_WS_URL`) must be explicitly bound to the deployed Cloud Run service URL in Netlify environment variables.

---

## 4. Proposed Production Remediation Plan

- **Phase 1:** Dockerfile multi-stage production container with Node.js 22, Python 3.11, geospatial libraries, and Express runtime.
- **Phase 2:** Cloud SQL PostgreSQL persistence layer extending the database abstraction to support Cloud Run IAM / connection pooling.
- **Phase 3:** Google Cloud Storage adapter for evidence files and generated artifacts.
- **Phase 4:** Cloud Run configuration notes, resource sizing, and IAM least-privilege service accounts.
- **Phase 5:** Netlify frontend connection update (`VITE_API_BASE_URL`) with strict real/demo separation.
- **Phase 6 & 7:** WebSocket and MQTT over TLS broker integration with secret redaction and dead-letter sanitization.
- **Phase 8–12:** Security hardening, automated test suites (`backend.test.ts`, `dashboardLogic.test.ts`), and complete production documentation suite.
