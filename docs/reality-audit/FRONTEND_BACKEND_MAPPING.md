# Frontend-Backend Mapping — EcoSphere AI
**Audit Date**: December 27, 2026

## Architecture Summary
EcoSphere AI operates as a unified full-stack application combining a React 19 + TypeScript + Tailwind CSS client (`src/`) with an Express 4 backend (`server.ts` / `src/server/`) mounted alongside Vite middleware in development. Persistence is dual-backed by local SQLite (`.ecosphere-data/ecosphere-backend.sqlite`), PGlite PostgreSQL (`.ecosphere-data/f19-postgres`), and Firebase Firestore for authenticated cloud users.

## API Route & Service Mapping

| Frontend Feature Directory | Service Module (`src/features/*/`) | Backend Router (`src/server/*/`) | HTTP Methods & Endpoints | Persistence / Engine Backends |
| :--- | :--- | :--- | :--- | :--- |
| **F01 Spatial** | `spatialService.ts` | `src/server/spatial/` | `GET /api/v1/spatial/layers`, `POST /api/v1/spatial/query` | SQLite spatial indexes, Turf.js |
| **F02 Trees** | `treesService.ts` | `src/server/trees/` | `GET/POST /api/v1/trees`, `GET/PATCH /api/v1/trees/:id` | SQLite + Firebase Firestore |
| **F03 Waste** | `wasteService.ts` | `src/server/waste/` | `GET/POST /api/v1/waste/reports`, `GET /api/v1/waste/insights` | SQLite + Firebase Firestore |
| **F05 Reports** | `reportService.ts` | `src/server/science/` | `GET/POST /api/v1/reports`, `POST /api/v1/verification/review` | SQLite + IndexedDB + Firestore |
| **F06 Digital Twin** | `digitalTwinService.ts` | `src/server/digitalTwin/` | `POST /api/v1/twin/simulate`, `GET /api/v1/models/status` | Python subprocess + EPA SWMM engine |
| **F07 BACI Impact** | `baciService.ts` | `src/server/impact/` | `POST /api/v1/impact/evaluate`, `GET /api/v1/impact/status` | Python NumPy/SciPy exact OLS-HC3 |
| **F08 Interventions** | `interventionsService.ts` | `src/server/interventions/` | `GET/POST /api/v1/interventions` | SQLite relational tables |
| **F11 IoT / MQTT** | `iotService.ts` | `src/server/iot/` | `GET /api/v1/iot/devices`, `POST /api/v1/iot/telemetry` | SQLite telemetry + MQTT broker bridge |
| **F12 Ledger** | `ledgerService.ts` | `src/server/ledger/` | `GET /api/v1/ledger/events`, `POST /api/v1/ledger/checkpoint` | Cryptographic hash ledger |
| **F14 Research** | `researchService.ts` | `src/server/research/` | `GET /api/v1/research/papers` | SQLite research repository |
| **F19 Collaboration** | `collaborationService.ts` | `src/server/collaboration/` | `POST /collaboration/auth/register`, `POST /collaboration/projects` | PGlite PostgreSQL (`f19-postgres`) |
| **F20 Blueprints** | `blueprintService.ts` | `src/server/blueprints/` | `GET /api/v1/blueprints/health`, `POST /api/v1/blueprints/pilots` | Python GeoPandas, Jinja2, ReportLab |
