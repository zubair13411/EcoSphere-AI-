# EcoSphere AI — Project Engineering Rules (AGENTS.md)

These rules govern all engineering work in this repository.

## 1. Code First, Documentation Second
- Never consider a task complete because a Markdown document, plan, checklist, or schema summary was written.
- Every functional requirement must be implemented in source code, wired into real application entry points, executed through a real code path, and verified with automated tests.
- Documentation is a supporting deliverable written after implementation and verification.

## 2. Zero Fabricated Completion
- Never claim a database is migrated when only SQL files exist; execute migrations and verify row counts.
- Never claim GCS storage is live when only local filesystem storage was tested.
- Never claim MQTT is live without a real broker connection.
- Never claim Netlify or Cloud Run is deployed/configured without executing against the live platform.
- Never silently return demo/mock data when a real production API call fails.
- Distinguish clearly between local/embedded verification (e.g., PGlite, fake MQTT client) and live external infrastructure verification (Cloud SQL, GCS, external TLS broker, Cloud Run, Netlify).

## 3. Security Non-Negotiables
- Never commit or log secrets, tokens, private keys, or database credentials.
- Preserve recursive secret redaction before persisting MQTT or HTTP dead-letter rows.
- Preserve strict MQTT topic parsing (`ecosphere/devices/{deviceId}/telemetry`), topic/payload device ID matching, active/physical/MQTT device checks, and scrypt device-token verification.
- Preserve Firebase ID token verification, server-authoritative RBAC, strict `CORS_ORIGINS`/`APP_URL` allowlists (no wildcards), and private-by-default object storage with checksum validation.
- Use parameterized SQL queries exclusively; never interpolate untrusted inputs into SQL or shell commands.

## 4. Repository Conventions
- Check actual lockfiles (`bun.lock` is present; `package-lock.json` is not) before editing Dockerfiles or CI pipelines.
- Keep local SQLite development support intact alongside the production PostgreSQL adapter and F19 Collaboration PostgreSQL database.
- Preserve existing UI design, routes, feature modules, and scientific algorithms (F06 SWMM, F07 BACI, F20 Blueprints).
