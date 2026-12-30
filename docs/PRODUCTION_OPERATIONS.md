# EcoSphere AI — Production Operations & Maintenance Manual

## 1. Startup & Health Monitoring

The server starts via `npm start` (`tsx server.ts`), which performs:
- Environment validation (`validateStartupEnvironment()`).
- SQLite WAL health check (`db.checkHealth()`).
- MQTT background ingestion worker startup.
- Telemetry WebSocket server initialization on `/ws/telemetry`.

Health Check Endpoint: `GET /api/v1/health`  
Returns HTTP `200` with JSON status when healthy, or HTTP `503` if SQLite integrity fails.

---

## 2. Backup and Disaster Recovery

Using built-in Node 22 native sqlite backup capabilities:

### Create Hot Backup
```bash
npm run db:backup -- .ecosphere-backups
```
This command:
1. Checkpoints the WAL file (`PRAGMA wal_checkpoint(TRUNCATE)`).
2. Performs a live `VACUUM INTO` hot backup snapshot.
3. Archives local binary evidence (`evidence-objects/`) into a gzipped tarball.
4. Generates a `manifest.json` containing SHA-256 checksums and file sizes.

### Restore Snapshot
```bash
npm run db:restore -- .ecosphere-backups/snapshot-<timestamp> .ecosphere-data
```
This command:
1. Verifies the SHA-256 checksum against `manifest.json`.
2. Runs `PRAGMA integrity_check` on the backup SQLite database.
3. Clears stale WAL/SHM sidecars in the target directory and restores files.
4. Extracts evidence archives and validates restored database integrity.

---

## 3. Security & Access Control Maintenance

- **Bootstrap Administrator**: `hossainzubair000@gmail.com` (requires `email_verified: true`).
- **Device Credential Rotation**: Admin can rotate device tokens via `POST /api/v1/monitoring/devices/{deviceId}/rotate-token`.
- **Device Decommissioning**: Admin can disable devices via `POST /api/v1/monitoring/devices/{deviceId}/disable`, which immediately revokes active credentials and blocks incoming telemetry with HTTP `403`.
