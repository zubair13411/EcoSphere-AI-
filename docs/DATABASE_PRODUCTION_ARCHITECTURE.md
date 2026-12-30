# EcoSphere AI — Database Production Architecture & Persistence Boundary

## 1. Dual-Store Persistence Topology

EcoSphere AI employs a decoupled, production-grade dual persistence architecture optimized for multi-user cloud synchronization and high-throughput edge telemetry ingestion:

1. **Cloud Document Database (Firebase Firestore)**:
   - Stores user profiles, authentication metadata, community reports, evidence metadata, verification reviews, TrustScore history, and community disputes.
   - Enforces strict multi-role access control (RBAC), data ownership isolation, and payload validation via `firestore.rules`.
2. **Relational / Edge Server Database (`node:sqlite`)**:
   - Stores authoritative backend state, device registries, high-frequency sensor telemetry, calibration records, alert tracking, dead-letter queues, and administrative audit logs.
   - Uses Node 22 native `node:sqlite` (`DatabaseSync`) in `WAL` (Write-Ahead Logging) mode.

---

## 2. SQLite WAL Configuration & Concurrency Controls

The backend database (`BackendDatabase`) is initialized with strict production pragmas:
- `PRAGMA journal_mode = WAL;` (Concurrent readers while writing; crash-safe recovery).
- `PRAGMA synchronous = NORMAL;` (High write performance with guaranteed durability).
- `PRAGMA busy_timeout = 5000;` (Gracefully retries concurrent transactions up to 5 seconds before locking).
- `PRAGMA foreign_keys = ON;` (Enforces referential integrity across relational tables).

---

## 3. Collection Ownership & Data Synchronization Matrix

| Domain / Entity | Primary Persistence Layer | Sync / Migration Strategy |
| :--- | :--- | :--- |
| **User Accounts & Preferences** | Firestore (`/users/{uid}`) & SQLite | Synced on login; preferences editable via `PUT /users/me/preferences`. |
| **Community Reports & Evidence** | Firestore & SQLite | Created locally in DEMO/offline mode, migrated securely via `POST /migration/execute` (excluding DEMO fixtures). |
| **Environmental Devices & Tokens** | SQLite (Server Authoritative) | Securely provisioned by Admins; authenticated via hashed `X-Device-Token` (scrypt). |
| **Sensor Telemetry & Measurements** | SQLite (High-Frequency Ingestion) | Processed via MQTT worker and HTTP ingestion; broadcasted to authenticated WebSockets. |
| **Verification Reviews & TrustScore** | Firestore & SQLite | Immutable records maintained by independent reviewers and system consensus engine. |
