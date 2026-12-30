# Feature 10 — Acceptance & QA Report

**Feature:** F10 — IoT Multi-Sensor Integration  
**Final Verdict:** **`IMPLEMENTED — MANUAL VERIFICATION BLOCKED`**  
**Blocking Reason:** Interactive Firebase browser sign-in is unavailable in the headless verification container; therefore, live authenticated UI click-through cycles could not be executed in a browser session. All backend, database, security, ledger integration, build, lint, unit/E2E API tests, unauthenticated live endpoint checks, read-only desktop/mobile Chromium rendering checks, and interactive browser-only `SensorSimulator` checks passed.

---

## 1. Defects Discovered & Fixed

| # | Defect | Root Cause | Resolution | Verification |
| --- | --- | --- | --- | --- |
| 1 | `TypeError: this.db.db.prepare is not a function` in `iotRepository.ts:57` | Passed `new LedgerRepository(db)` instead of `BackendDatabase` to `new LedgerService(...)` | Changed constructor call to `new LedgerService(db)` | `iot.test.ts` (`4/4` PASS) & `npm test` (`130/130` PASS) |
| 2 | `TS2305: Module '"../types"' has no exported member 'DeadLetterTelemetryRecord'` in `iotEngine.ts` | Imported type from wrong module | Imported `DeadLetterTelemetryRecord` from `../db` | `lint_applet` (`tsc --noEmit`) exit `0` |
| 3 | `TS2305: Module '"../authMiddleware"' has no exported member 'AuthMiddlewareBundle'` in `iotRouter.ts` | Used non-existent exported type name | Replaced with `ReturnType<typeof createAuthMiddleware>` | `lint_applet` (`tsc --noEmit`) exit `0` |
| 4 | `TS2345` on `origin: 'SIMULATED_DATA'` in `SensorSimulatorPanel.tsx` | Literal widened to `string` | Added `as const` | `lint_applet` (`tsc --noEmit`) exit `0` & Vite build PASS |
| 5 | `Search devices` placeholder `"Name, ID, statio"` slightly clipped at `1440px` desktop width | Filter grid used 5 equal columns | Updated filter grid to `lg:grid-cols-6` with `SearchField` spanning `lg:col-span-2` | Rebuilt, restarted dev server, re-captured desktop screenshot (`"Name, ID, station..."` fully unclipped) |

---

## 2. Three-Cycle Acceptance Matrix (Cycle 1 → Cycle 2 → Cycle 3)

Automated 3-cycle E2E API/DB/Ledger/Security/Restart coverage ran inside `src/server/iot/iot.test.ts`, paired with live server checks and headless Chromium QA:

| Cycle | Scope | Automated API / DB / Restart Verification | Interactive Authenticated Browser UI |
| --- | --- | --- | --- |
| **Cycle 1** | Station creation, 5-step device registration (`PHYSICAL` & `SIMULATED`), fleet summary separation, `Waiting for first message`, one-time credential handling | **PASS** (`src/server/iot/iot.test.ts`) | **BLOCKED** (interactive Firebase login unavailable in container); read-only render of `/app/monitoring/sensors`, `/app/monitoring/sensors/new`, `/app/admin/stations` verified |
| **Cycle 2** | Telemetry ingestion, simulated isolation (`SIMULATING` / `SIMULATED_DATA` only — never `ONLINE`), dead-letter secret redaction, device config `PATCH`, maintenance log, F08 `sensor_device` ledger linking | **PASS** (`src/server/iot/iot.test.ts`) | **BLOCKED** (interactive Firebase login unavailable in container); browser-only `SensorSimulator` verified generating `2` `SIMULATED` rows (`6.81 pH`, `7.39 pH`) with persistent simulator banner |
| **Cycle 3** | Token rotation, soft-retire (`DELETE /devices/:deviceId`) preserving historical measurements, CSV/JSON export with `X-Artifact-SHA256`, unauthorized `401`/restricted `403` enforcement, persistence across DB reopen/restart | **PASS** (`src/server/iot/iot.test.ts`) | **BLOCKED** (interactive Firebase login unavailable in container) |

---

## 3. Automated Test, Build & Lint Results

- **`src/server/iot/iot.test.ts`:** `4/4` PASS (3 unit tests + 1 comprehensive 3-cycle E2E API/DB/F08 ledger/security/restart test)
- **Full regression suite (`npm test`):** **`130/130` tests PASS**, `0` fail, `0` skipped, `0` cancelled (10 suites, ~32.5s)
- **Production build (`compile_applet` / Vite):** **PASS** (`Build succeeded - the applet is compiled`)
- **Type check (`lint_applet` / `tsc --noEmit`):** **PASS** (exit `0`)

---

## 4. Live Server & Database Verification

Dev server restarted cleanly via `restart_dev_server` after the final layout polish:

- **HTTP Checks:**
  - `GET /api/v1/monitoring/summary` → `HTTP 200` (all counts `0`, canonical copy returned)
  - `GET /api/v1/monitoring/stations` → `HTTP 200` (`stations: []`)
  - `POST /api/v1/monitoring/stations` (unauthenticated) → `HTTP 401`
  - `DELETE /api/v1/monitoring/devices/dev-x` (unauthenticated) → `HTTP 401`
- **Migrations (`schema_migrations`):**
  - `007_f08_v1_evidence_ledger` applied
  - `008_f09_v1_soil_health` applied
  - `009_f10_v1_iot_stations_history` applied (`2026-12-23T12:57:48.522Z`)
- **Live DB Row Counts (honest clean state — no fabricated records):**
  - `monitoring_stations = 0`
  - `device_lifecycle_events = 0`
  - `environmental_devices = 0`
  - `environmental_measurements = 0`

---

## 5. Headless Chromium Visual & Interactive QA (`playwright-cli`)

Executed using the read-only `admin` preview persona; browser closed cleanly and `.playwright-cli/` artifacts removed afterward:

| Viewport | Route | Checks Performed | Result |
| --- | --- | --- | --- |
| Desktop `1440×900` | `/app/monitoring/sensors` | `h1Count = 1`, `overflowX = false`, `"No devices registered."` visible, separate Physical/Simulated/Stations counts visible, Search placeholder `"Name, ID, station..."` unclipped after fix, `0` console errors/warnings | **PASS** |
| Desktop `1440×900` | `/app/monitoring/sensors` (Simulator) | Clicked `Try the simulator` → confirmed `"SIMULATOR — values are generated, not measured."` banner → clicked `Start` → emitted `2` `SIMULATED` rows (`6.81 pH`, `7.39 pH`) → clicked `Stop` → `0` console errors/warnings | **PASS** |
| Desktop `1440×900` | `/app/monitoring/sensors/new` | `h1Count = 1`, `overflowX = false`, wizard steps `1. Identity` through `5. Review` rendered cleanly, `0` console errors | **PASS** |
| Desktop `1440×900` | `/app/admin/stations` | `h1Count = 1`, `overflowX = false`, `"No monitoring stations yet."` empty state rendered cleanly, `0` console errors | **PASS** |
| Mobile `390×844` | `/app/monitoring/sensors` | `overflowX = false` (`scrollWidth = 390`, `innerWidth = 390`), `0` console errors | **PASS** |

---

## 6. Operator Action Required to Clear Manual Block

To transition from `IMPLEMENTED — MANUAL VERIFICATION BLOCKED` to full manual sign-off, an operator with a verified Firebase account (`admin` role) should sign in at the live app URL and manually step through:

1. Creating a station on `/app/admin/stations`.
2. Registering one `PHYSICAL` and one `SIMULATED` device on `/app/monitoring/sensors/new`, confirming one-time token display and `"Waiting for first message"`.
3. Verifying separate counts on `/app/monitoring/sensors` and opening all 6 tabs on `/app/monitoring/sensors/:deviceId` (saving config, logging maintenance, rotating credential, soft-retiring with history preserved, exporting CSV/JSON).
4. Checking the linked `sensor_device` entries on `/app/evidence/ledger`.
