# EcoSphere AI — Phase 9 / 9.5 Production Deployment & Operations Runbook

## 1. Architecture Overview
- **Single Runtime Entrypoint (`server.ts`)**: Express backend serving `/api/v1/*`, authenticated/origin-checked WebSocket telemetry stream (`/ws/telemetry`), OpenAPI 3.1 discovery (`/api/v1/openapi.json`), and Vite dev middleware (development) or built `dist/` static SPA (production) on port `3000`.
- **Relational Backend Persistence**: `node:sqlite` (`DatabaseSync` with `WAL` journaling, `synchronous = NORMAL`, `busy_timeout = 5000`, `foreign_keys = ON`) stored at `${ECOSPHERE_DATA_DIR}/ecosphere-backend.sqlite` (default `./.ecosphere-data/ecosphere-backend.sqlite`).
- **Cloud Auth, Profiles & Binary Evidence**: Firebase Authentication (`gen-lang-client-0672530356`), Cloud Firestore named database (`ai-studio-ecosphereaibluep-dd3a0caa-4770-4051-9ca3-842b0a074862`), and Firebase Storage bucket (`gen-lang-client-0672530356.firebasestorage.app`), paired with server-side magic-byte verification, SHA-256 checksums, and EXIF-stripped public derivative isolation (`${ECOSPHERE_DATA_DIR}/evidence-objects`).

## 2. Firebase Console Activation Checklist
1. **Authentication Providers**:
   - Open Firebase Console -> **Authentication** -> **Sign-in method**.
   - Confirm **Google** sign-in is enabled.
   - Enable **Email/Password** sign-in (and email verification templates) if Email/Password accounts are desired.
   - Verify **Authorized domains** include the active Cloud Run URL(s) and `localhost`.
2. **Deploy Security Rules**:
   - `firestore.rules` (enforces ownership, role escalation denial, reviewer self-review block, verified email requirements).
   - Deploy Firebase Storage rules (`storage.rules`) in Firebase Console -> Storage -> Rules, isolating `evidence-originals/{ownerUid}/{reportId}/{fileName}` from `evidence-public/{reportId}/{fileName}`.

## 3. Server Environment Variables
Configure runtime secrets without committing credentials (see `.env.example`):
- `PORT=3000`
- `NODE_ENV=production`
- `APP_URL=https://<deployed-host>` (used in CORS and WebSocket origin allowlists)
- `CORS_ORIGINS=https://ecosphereaii.netlify.app` *(Optional comma-separated allowlist for split frontend/backend deployments; applied to both HTTP CORS and WebSocket upgrades)*
- `ECOSPHERE_DATA_DIR=.ecosphere-data` (directory holding `ecosphere-backend.sqlite`, `-wal`, `-shm`, and `evidence-objects/`)
- `PYTHON_EXECUTABLE=/opt/ecosphere-py/bin/python` *(Optional; unified Python 3.11 runtime path for F06/F07/F20 scientific engines — also supports `ECOSPHERE_PYTHON_BIN` and `F20_PYTHON_BIN`)*
- `MQTT_BROKER_URL` *(Optional)* — when unset, MQTT worker reports `MQTT_PROVIDER_NOT_CONFIGURED`; when set (`mqtts://...`), subscribes to `ecosphere/devices/+/telemetry` (or `MQTT_TOPIC_PREFIX`).
- `MQTT_USERNAME`, `MQTT_PASSWORD`, `MQTT_TOPIC_PREFIX` *(Optional; default `ecosphere/devices/+/telemetry`)*
- `OPENAQ_API_KEY` *(Optional)* — enables OpenAQ v3 live reference querying; returns `CONFIGURATION_REQUIRED` when unset.
- `COPERNICUS_CLIENT_ID`, `COPERNICUS_CLIENT_SECRET` *(Optional)* — enables Copernicus Sentinel metadata harvesting; returns `CONFIGURATION_REQUIRED` when unset.

## 4. Database Backup, Restore & Rollback
Because the Node 22 container uses built-in `node:sqlite` without requiring a standalone `sqlite3` OS package, use the built-in Node backup & restore scripts:

### Hot Backup (WAL Checkpointed + VACUUM INTO + SHA-256 Manifest)
```bash
npm run db:backup -- .ecosphere-backups
```
### Verified Restore / Rollback
1. Stop the running single-writer Node process (`tsx server.ts`).
2. Restore the verified snapshot (verifies SHA-256 + `PRAGMA integrity_check` and clears stale `-wal`/`-shm` sidecars):
```bash
npm run db:restore -- .ecosphere-backups/snapshot-<timestamp> .ecosphere-data
```
3. Restart the service (`npm start`) and verify `GET /api/v1/health` returns `"ok": true`, `"sqlite": "wal-ready"`, and `"sqliteIntegrity": true`.
