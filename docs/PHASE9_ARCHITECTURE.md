# EcoSphere AI — Phase 9 Production Backend Architecture

## 1. System Topology
- **Frontend SPA**: React 19 + TypeScript + Vite served via Express (`server.ts`) on port `3000` (`vite.middlewares` in development, static `dist/` in production).
- **Authentication & Identity**: Firebase Authentication (`firebase/auth`) with Google Sign-In and optional Email/Password sign-in. Browser sessions obtain short-lived Firebase ID Tokens (`await user.getIdToken()`), verified cryptographically on the backend via Google's official `RS256` x509 public keys (`securetoken.google.com`).
- **Cloud Database & Storage**:
  - **Cloud Firestore** (`projectId: gen-lang-client-0672530356`, database `ai-studio-ecosphereaibluep-dd3a0caa-4770-4051-9ca3-842b0a074862`) stores user profiles, RBAC grants (`/admins`, `/reviewers`, `/researchers`), reports + private coordinate subcollections, evidence metadata, verification cases, immutable reviews, TrustScore & version history, disputes, appeals, audit events, registered devices, measurements, calibration records, alerts, and notifications under hardened Eight-Pillar `firestore.rules`.
  - **Firebase Cloud Storage** (`storage.rules`) separates private original evidence (`evidence-originals/{ownerUid}/{reportId}/{fileName}`) from EXIF-stripped public derivatives (`evidence-public/{reportId}/{fileName}`).
- **Production Backend (`/api/v1/*` + WebSocket `/ws/telemetry`)**:
  - Express HTTP + `ws` WebSocket server handles REST endpoints, Firebase token verification, per-device HMAC/SHA-256 credential authentication, rate limiting, idempotent telemetry ingestion, calibration validation, environmental alert evaluation, real external provider adapters, and OpenAPI `/api/v1/openapi.json`.
  - **Durable Server Store (`node:sqlite` WAL)**: Persists server-authoritative RBAC assignments, per-device hashed credentials, telemetry records (`UNIQUE(device_id, measurement_id)`), dead-letter queue, calibration records, alerts, audit trail, and verified report/case/TrustScore records when machine-to-machine device telemetry arrives without a browser OAuth token (necessary on Google-hosted Firebase Starter Tier where backend IAM for `firebase-admin` Firestore writes is restricted).
- **MQTT & Background Worker (`src/server/mqttWorker.ts`)**:
  - Connects via `mqtt` exclusively when `MQTT_BROKER_URL` is configured. Otherwise exposes `MQTT_PROVIDER_NOT_CONFIGURED` honestly and executes dead-letter retry + offline device watchdog checks with graceful `SIGTERM`/`SIGINT` cleanup.

## 2. Provenance & Data Isolation
Every API and dashboard record preserves exact provenance categories:
- `REAL_SENSOR_DATA` (authenticated physical hardware telemetry)
- `OFFICIAL_EXTERNAL_DATA` (live validated USGS NWIS / Open-Meteo APIs)
- `COMMUNITY_REPORTED_DATA` (authenticated citizen observations)
- `MANUAL_OBSERVATION` (authenticated field entries)
- `CALCULATED_DATA` / `SIMULATED_DATA` / `DEMO_DATA` / `UNAVAILABLE_DATA`

Simulated and DEMO fixtures are never mixed into authoritative real aggregates without explicit separation, and missing values remain `null` (never coerced to `0`).
