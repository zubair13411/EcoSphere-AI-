# Phase 01 — External API & Integration Report (Updated — Final Remediation)

**Audit Date**: 2026-12-27

| Integration / Provider | Auth Required | Allowlist / Guard | Retry / Backoff / 429 | Phase 1 Status | Notes |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Open-Meteo Air Quality (CAMS)** | No | `https://air-quality-api.open-meteo.com` | **YES** (max 2 retries, exponential backoff, `Retry-After` capped at 10 s, 15 s timeout) | `VERIFIED` | `phase95.test.ts` (**6/6 PASS**), `phase01.test.ts` (**6/6 PASS**). Preserves `null` as `UNAVAILABLE_DATA`. |
| **USGS Water Services (NWIS)** | No | `https://waterservices.usgs.gov` | **YES** (same `safeFetchJson` policy) | `VERIFIED` | `phase95.test.ts` (**6/6 PASS**). Sentinel values `<= -99999` mapped honestly to `null` / `UNAVAILABLE_DATA`. |
| **OpenAQ v3** | Yes (`OPENAQ_API_KEY`) | `https://api.openaq.org` | **YES** (same `safeFetchJson` policy) | `CONFIGURATION_REQUIRED` | Env var confirmed unset (no secret logged). Returns `CONFIGURATION_REQUIRED` (`OPENAQ_API_KEY_MISSING`) cleanly without mock fallback. |
| **Copernicus Data Space (Sentinel-2 L2A)** | OAuth2 (`COPERNICUS_CLIENT_ID` / `COPERNICUS_CLIENT_SECRET`) for raster processing; STAC catalog public | `https://catalogue.dataspace.copernicus.eu` + SSRF checks in `satellite/` | Yes (single-flight OAuth refresh + rate limiting in `satellite/`) | `CONFIGURATION_REQUIRED` | Env vars confirmed unset (no secret logged). STAC search & SSRF tests pass (`satellite.test.ts` **6/6 PASS**); pixel processing remains `CONFIGURATION_REQUIRED`. |
| **NASA SRTM / AWS Open Data / Open-Meteo Elevation / OSM Overpass** | No (Earthdata optional for CMR direct download) | Native TS Hydrology engine (`F04`) | Configured per provider | `VERIFIED` | Live `GET /api/v1/hydrology/status` HTTP `200` (`DEM_READY`). |
| **MQTT Broker Worker (`src/server/mqttWorker.ts`)** | Yes (`MQTT_BROKER_URL`, optional user/pass) | Redacts URL credentials in `/status`, scrypt device token verification, dead-letter queue for bad JSON/auth | Reconnect period `5000 ms` | `CONFIGURATION_REQUIRED` | Env var confirmed unset. Live `/api/v1/health` reports `mqtt.status: "MQTT_PROVIDER_NOT_CONFIGURED"`. |
| **Firebase Auth / Firestore / Storage** | Project configured (`firebase-applet-config.json`) | Verified JWT on backend + `firestore.rules` / `storage.rules` | Firebase SDK managed | `PARTIAL` | Backend JWT verification and rules audited statically; live authenticated Firebase sign-in flow and `firestore.rules.test.ts` emulator suite remain `UNVERIFIED` / `NOT RUN`. |
| **Embedded PostgreSQL (`PGlite 0.6.4`, F19)** | Internal (`.ecosphere-data/f19-postgres`) | Argon2id open-source auth + optional Firebase identity bridge | Embedded local WASM DB | `VERIFIED` | Live `/api/v1/collaboration/status` HTTP `200` (`postgresConnected: true`); `collaboration.test.ts` **1/1 PASS**. Optional SMTP & ClamAV unconfigured. |
| **Python Engines (F06 SWMM, F07 BACI, F20 Blueprints)** | Local venv `/opt/ecosphere-py/bin/python` (Python `3.11.2`) | Subprocess JSON IPC isolation, no shell execution, timeouts & size caps | N/A | `VERIFIED` | All 3 live endpoints HTTP `200` (`F06 pythonEngine.available: true / swmmAvailable: true`, `F07 engine.available: true`, `F20 engine.ok: true`). All 3 Python test suites (`21/21`) and all 3 TS integration suites (`3/3`) PASS. Damaged `.ecosphere-data/f20-venv` preserved untouched; `src/server/blueprints/pythonBridge.ts` falls back cleanly to `/opt/ecosphere-py/bin/python`. |

## Live Credential Environment Check (Values Never Logged)

| Environment Variable | Status |
| :--- | :--- |
| `OPENAQ_API_KEY` | `CONFIGURATION_REQUIRED` |
| `COPERNICUS_CLIENT_ID` | `CONFIGURATION_REQUIRED` |
| `COPERNICUS_CLIENT_SECRET` | `CONFIGURATION_REQUIRED` |
| `MQTT_BROKER_URL` | `CONFIGURATION_REQUIRED` |

## Phase 1 Reliability Hardening Summary (`src/server/providers.ts`)
- Exported `safeFetchJson` and `parseRetryAfterMs` with injectable `fetchImpl` / `sleepImpl` for deterministic testing.
- Enforces HTTPS + exact hostname allowlist before any network call (`BLOCKED_HOST`, 0 retries).
- Retries only transient statuses (`429`, `502`, `503`, `504`) and network/timeout errors. Never retries `400`/`401`/`403`/`404`.
- Hard-caps retries at `MAX_RETRY_CAP = 3`, backoff at `8_000 ms`, and `Retry-After` at `10_000 ms`.
- Propagates explicit `RATE_LIMITED` / `TIMEOUT` / `UPSTREAM_UNAVAILABLE` status codes to API consumers.
