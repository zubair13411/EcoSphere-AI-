# Feature 10 — IoT Multi-Sensor Integration

**Status:** `IMPLEMENTED — MANUAL VERIFICATION BLOCKED`  
**Official Feature Name:** IoT Multi-Sensor Integration  
**Authoritative Spec:** `public/assets/aistudio/ECOSPHERE_AI_UI_UX_MASTER_BLUEPRINT_5e4bf064.md` (§12.10, lines 1356–1397)  
**Database Migration:** `009_f10_v1_iot_stations_history`  

---

## 1. Overview & Objectives

Feature 10 delivers the complete IoT Multi-Sensor Integration workflow inside EcoSphere AI, enabling organizations, researchers, and administrators to:

- Register physical and simulated environmental monitoring devices through a 5-step guided wizard (`/app/monitoring/sensors/new`).
- Organize devices under a dedicated Monitoring Stations registry (`/app/admin/stations`).
- Track fleet health honestly across separate counts: **Physical Connected**, **Physical Not Connected**, **Simulated**, and **Disabled/Retired / Stations**.
- Inspect individual device telemetry, discrete time-series charts, redacted dead-letter ingestion diagnostics, configuration mappings, credentials/integration actions, and immutable lifecycle/calibration/maintenance history across 6 tabs (`/app/monitoring/sensors/:deviceId`).
- Operate a browser-only **Sensor Simulator** inside the monitoring registry to test dashboards and charts without ever polluting physical device counts or `REAL_SENSOR_DATA` origins.
- Anchor device lifecycle records (`sensor_device`) into the Feature 08 Tamper-Evident Environmental Evidence Ledger.
- Export device measurements in CSV or JSON with `X-Artifact-SHA256` integrity headers.

---

## 2. Non-Negotiable Honesty & Isolation Guarantees

- **Strict mode isolation:**
  - `mode = 'PHYSICAL'` devices report operational connection states (`ONLINE`, `DELAYED`, `OFFLINE`, `PENDING`, `DISABLED`) and accept `REAL_SENSOR_DATA`.
  - `mode = 'SIMULATED'` devices can **never** display `"ONLINE"` — they display `"SIMULATING"`, are skipped by the communication watchdog, and persist **only** `SIMULATED_DATA` origin.
- **Separate fleet counts:** `FleetSummaryCounts` reports `physicalConnected`, `physicalNotConnected`, `simulatedCount`, `disabledOrRetired`, `totalDevices`, and `totalStations` independently so simulated streams never inflate physical device metrics.
- **No fabricated data or credentials:**
  - Fresh databases contain zero devices, stations, or measurements.
  - Device credentials are generated server-side, displayed once upon registration or rotation, and never returned in list/detail views, exports, or client source code.
  - Dead-letter payload samples are redacted server-side to strip tokens, passwords, and secrets before display.
- **Canonical §12.10 UI Copy (`IOT_COPY` in `src/server/iot/iotTypes.ts`):**
  - Empty fleet: `"No devices registered."`
  - Never connected: `"No message received yet."`
  - Post-registration state: `"Waiting for first message"`
  - Disconnected live stream notice: `"Live ingestion is not connected in this prototype."`
  - Config save confirmation: `"Configuration saved. Applies from the next message."`
  - Simulator banner: `"SIMULATOR — values are generated, not measured."`
  - Credential indicator: `"Credential configured on server"`

---

## 3. Platform Integration & Dependency Audit

| Feature | Integration Status | Notes |
| --- | --- | --- |
| **F03 — Satellite Intelligence** | Implemented / verified (`CONFIGURATION_REQUIRED` without Copernicus credentials) | Independent; preserved unchanged |
| **F04 — Hydrological Watershed Connectivity** | Operational | Independent; preserved unchanged |
| **F05 — Scientific QA/QC & Calibration** | Operational | Measurements preserve explicit nulls as `UNAVAILABLE` and retain QA/QC validation flags |
| **F07 — BACI Evaluation Framework** | Operational | Independent; preserved unchanged |
| **F08 — Tamper-Evident Evidence Ledger** | Operational & integrated | Added `'sensor_device'` to `LedgerSourceType` / `ALLOWED_SOURCE_TYPES`; device registration, config updates, token rotation, disable, retire, and maintenance events append ledger entries |
| **F09 — Soil Health Monitoring** | Implemented & automated tests pass (manual browser verification blocked) | Soil site views link cleanly to `/app/monitoring/sensors` |

---

## 4. Database Schema (`009_f10_v1_iot_stations_history`)

Defined in `src/server/db.ts` and persisted via SQLite migrations:

- **`monitoring_stations` table:** Stores `id`, `name`, `code` (unique), `region`, `lat`, `lng`, `precision_m`, `privacy_mode` (`public_exact` | `public_approximate` | `restricted_organization`), `organization`, `description`, `status` (`ACTIVE` | `MAINTENANCE` | `RETIRED`), `created_by_uid`, `created_at`, `updated_at`.
- **`device_lifecycle_events` table:** Append-only lifecycle log linked by `device_id` with `event_type` (`REGISTERED`, `CONFIG_UPDATED`, `MAINTENANCE`, `CALIBRATION`, `TOKEN_ROTATED`, `DISABLED`, `RETIRED`, `STATION_LINKED`), `actor_uid`, `actor_display`, `summary`, `details`, `occurred_at`, `created_at`.
- **`environmental_devices` column additions (`ensureColumn`):**
  - `mode` (`'PHYSICAL' | 'SIMULATED'`)
  - `station_id` (nullable reference to `monitoring_stations.id`)
  - `retired_at` (nullable ISO timestamp; soft-retire preserves all historical measurements)

`db.listDeadLettersForDevice(deviceId, limit)` returns dead-letter payloads per device for redacted ingestion diagnostics.

---

## 5. Backend API Endpoints (`/api/v1/monitoring`)

Implemented in `src/server/iot/iotRouter.ts` (mounted at `/monitoring` inside `src/server/apiV1Router.ts`) and documented in `src/server/openapi.ts`:

| Method | Path | Auth / Role | Purpose |
| --- | --- | --- | --- |
| `GET` | `/summary` | Optional auth | Separate `FleetSummaryCounts` + canonical `IOT_COPY` |
| `GET` | `/stations` | Optional auth (restricted hidden unless `admin`/`researcher`) | List stations with optional `region` and `status` filters |
| `POST` | `/stations` | Verified + `admin` | Create monitoring station (unique `code`, writes audit event) |
| `PATCH` | `/stations/:stationId` | Verified + `admin` | Update station metadata, status, or privacy mode |
| `PATCH` | `/devices/:deviceId` | Verified + `admin` | Update station assignment, parameter/unit mappings, QoS, or multipliers; logs `CONFIG_UPDATED` lifecycle & audit event |
| `DELETE` | `/devices/:deviceId` | Verified + `admin` | Soft-retire device, revoke credential, set `retiredAt`, preserve historical measurements, log `RETIRED` lifecycle & audit event |
| `GET` | `/devices/:deviceId/ingestion` | Optional auth (enforces `restricted_organization`) | Returns `displayStatus`, `offlineMessage`, accepted/rejected counts, rejection reasons, latest accepted sample, and redacted dead-letter samples |
| `GET` | `/devices/:deviceId/history` | Optional auth (enforces `restricted_organization`) | Returns lifecycle events and calibration records |
| `POST` | `/devices/:deviceId/maintenance` | Verified + `admin` or `researcher` | Record maintenance event (minimum 4-char summary, optional `workType`, `firmwareAfter`, `notes`, `occurredAt`) |
| `GET` | `/devices/:deviceId/export?format=csv\|json` | Optional auth (enforces `restricted_organization`) | Download measurements CSV or `ecosphere.iot.telemetry.v1` JSON with `X-Artifact-SHA256` header |

Existing `/devices` registration, `/rotate-token`, `/disable`, and `/dead-letters` endpoints were enhanced to persist `mode`/`stationId`, record lifecycle & F08 ledger entries, and redact secrets from dead-letter payloads.

---

## 6. Frontend Routes & Components

- **`/app/monitoring/sensors` (`src/features/monitoring/SensorsRegistryPage.tsx`)**: 4-card fleet summary strip with separate physical/simulated/station counts, 6-column responsive filter grid (`Search devices` spans 2 cols on desktop), desktop `DataTable` + mobile cards, canonical empty-state copy, and `Try the simulator` toggle.
- **`SensorSimulatorPanel` (`src/features/monitoring/SensorSimulatorPanel.tsx`)**: Browser-only simulation tool with Start/Stop controls, profile/interval/noise/dropout options, persistent `"SIMULATOR — values are generated, not measured."` banner, and strict `SIMULATED_DATA` origin labeling.
- **`/app/monitoring/sensors/new` (`src/features/monitoring/DeviceRegisterPage.tsx`)**: 5-step registration wizard (**Identity → Type & Parameters → Station & Location → Protocol → Review**), device `mode` selector, station picker, `"Waiting for first message"` post-create confirmation, and one-time credential token view.
- **`/app/monitoring/sensors/:deviceId` (`src/features/monitoring/DeviceDetailPage.tsx`)**: 6-tab detail workspace (**Overview · Measurements · Ingestion · Configuration · Integration · History**) with mobile select switcher, discrete SVG chart, redacted dead-letter payload viewer, `PATCH` config form, `"Credential configured on server"` panel with Rotate/Disable/Retire `ConfirmDialog`s, calibration & maintenance forms, and CSV/JSON export links.
- **`/app/admin/stations` (`src/features/admin/AdminStationsPage.tsx`)**: Admin monitoring stations registry wired via `app-admin-stations` in `src/app/AppRouter.tsx`.

---

## 7. Security & Access Control

- **Authentication & RBAC:** All mutating endpoints (`POST /stations`, `PATCH /stations/:stationId`, `PATCH /devices/:deviceId`, `DELETE /devices/:deviceId`, `POST /devices/:deviceId/maintenance`) require authenticated Firebase Bearer tokens with verified email and explicit role checks (`admin`, or `admin`/`researcher` for maintenance).
- **Privacy enforcement:** `restricted_organization` devices and stations are filtered/rejected with `403 RESTRICTED_DEVICE` for unauthorized viewers.
- **Secret redaction:** Credentials are never returned in read endpoints or exports, and dead-letter payloads redact tokens, passwords, and secrets before leaving the server.
- **Soft-retire integrity:** `DELETE /devices/:deviceId` revokes device credentials and stamps `retiredAt` without deleting historical measurements or ledger records.

---

## 8. Key Source Files

- Backend: `src/server/iot/iotTypes.ts`, `src/server/iot/iotEngine.ts`, `src/server/iot/iotRepository.ts`, `src/server/iot/iotRouter.ts`, `src/server/iot/iot.test.ts`, `src/server/telemetryEngine.ts`, `src/server/db.ts`, `src/server/types.ts`, `src/server/apiV1Router.ts`, `src/server/openapi.ts`
- Ledger integration: `src/server/ledger/ledgerTypes.ts`, `src/server/ledger/ledgerRepository.ts`, `src/features/ledger/ledgerService.ts`, `src/features/ledger/LedgerVerificationPanel.tsx`, `src/features/ledger/EvidenceLedgerPage.tsx`
- Frontend: `src/features/monitoring/monitoringTypes.ts`, `src/features/monitoring/index.ts`, `src/features/monitoring/SensorSimulatorPanel.tsx`, `src/features/monitoring/SensorsRegistryPage.tsx`, `src/features/monitoring/DeviceRegisterPage.tsx`, `src/features/monitoring/DeviceDetailPage.tsx`, `src/features/admin/AdminStationsPage.tsx`, `src/features/admin/index.ts`, `src/app/AppRouter.tsx`

---

## 9. Known Limitations

- **Live hardware ingestion:** Physical field devices are not connected in this deployment environment (`"Live ingestion is not connected in this prototype."`).
- **Interactive authenticated browser testing:** Headless container QA verified unauthenticated/read-only preview rendering and the browser-only simulator, while interactive end-to-end Firebase browser sign-in flows require manual operator verification in an environment with live Firebase authentication.
