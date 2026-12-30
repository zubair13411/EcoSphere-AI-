# EcoSphere AI — Feature 08: Tamper-Evident Environmental Evidence Ledger

## 1. Overview & Security Boundary

Feature 08 adds an append-only, cryptographically verifiable environmental evidence ledger to EcoSphere AI at:

- **Frontend route**: `/app/evidence/ledger` (sidebar under **Act → Evidence Ledger**, Module 08)
- **Backend API namespace**: `/api/v1/evidence/ledger/*`
- **Database migration**: `007_f08_v1_evidence_ledger` (SQLite WAL)
- **Offline verifier**: `scripts/verify_evidence_package.py` (Python 3 standard library only)

### Honest Security Boundary (Tamper-Evident, Not Tamper-Proof)

This ledger is **tamper-evident**, not a decentralized blockchain and not absolutely tamper-proof:

- Unauthorized edits, deletions, reordered rows, sequence gaps, broken chain links, duplicate sequences, tail truncations (when checked against a checkpoint), and schema mismatches are cryptographically detectable during verification.
- SQLite `BEFORE UPDATE` and `BEFORE DELETE` triggers block ordinary row modifications and deletions on `evidence_ledger` and `evidence_ledger_checkpoints`, and the API rejects `PUT`, `PATCH`, and `DELETE` requests with `405 Method Not Allowed`.
- An attacker with unrestricted host, SQLite file, and signing-key control can rewrite the entire database from genesis. **Exporting signed checkpoints off-host is required to detect full-chain rewrites.**
- When `LEDGER_SIGNING_PRIVATE_KEY_PEM` is not configured server-side, checkpoints are created and explicitly labeled `UNSIGNED`. The system never fabricates signed status.

---

## 2. Cryptographic Specification

| Property | Value |
| --- | --- |
| Ledger ID | `ecosphere-primary-evidence-ledger` |
| Schema version | `1.0.0` |
| Canonicalization spec | `ecosphere-jcs-v1` (RFC-8785-inspired deterministic JSON) |
| Hash chain spec | `ecosphere-ledger-chain-v1` |
| Hash algorithm | `SHA-256` (lowercase 64-char hex) |
| Genesis `previous_hash` | `0000000000000000000000000000000000000000000000000000000000000000` (64 zeros) |
| Checkpoint signature | Optional `Ed25519` (`SIGNED` if key configured, `UNSIGNED` otherwise) |

### Canonicalization (`ecosphere-jcs-v1`)

Implemented identically in `src/server/ledger/canonicalJson.ts` and `scripts/verify_evidence_package.py`:

- UTF-8 encoding with zero insignificant whitespace.
- Unicode NFC normalization on object keys and string values.
- Object keys sorted deterministically by UTF-16 code units.
- `-0` normalized to `0`; non-finite numbers (`NaN`, `Infinity`), circular references, and `undefined` inside arrays are rejected.
- Integer-valued floats formatted consistently across Node.js and Python.
- Rejects sensitive credential field names/patterns before hashing.

### Binary Hash-Chain Envelope (`ecosphere-ledger-chain-v1`)

1. `payload_hash = SHA256(UTF8(canonical_payload))`
2. `current_hash` is computed over the domain separator `ECOSPHERE-LEDGER-V1\0` followed by length-prefixed (`uint32be` byte length + UTF-8 bytes) fields:
   - `ledgerId`, `schemaVersion`, `canonicalizationVersion`, `hashChainVersion`
   - `sequenceNumber` (decimal string), `eventId`, `eventType`, `sourceType`, `sourceRecordId`
   - `actorId`, `actorRole`, `occurredAt`, `recordedAt`
   - `previousHash`, `payloadHash`, `supersedesEventId`, `metadataCanonical`

Because every field is length-prefixed, boundary concatenation collisions are prevented.

---

## 3. Database Schema (`007_f08_v1_evidence_ledger`)

Defined in `src/server/db.ts` and recorded sequentially in `schema_migrations`:

- `evidence_ledger`: Append-only event rows with unique `sequence_number`, `idempotency_key`, `previous_hash`, `payload_hash`, `current_hash`, `canonical_payload`, `metadata_json`, and `trg_evidence_ledger_no_update` / `trg_evidence_ledger_no_delete` triggers.
- `evidence_ledger_outbox`: Transactional retry queue ensuring source-record mutations do not silently lose ledger auditability if a ledger append fails transiently.
- `evidence_ledger_checkpoints`: Append-only checkpoints with `highest_sequence_number`, `latest_event_hash`, `signature_status` (`SIGNED`/`UNSIGNED`), optional Ed25519 signature & public key fingerprint, plus `UPDATE`/`DELETE` prevention triggers.
- `evidence_ledger_verifications`: Persisted history of every verification run (`full`, `single`, `range`, `source`, `checkpoint`, `post_restore`).
- `evidence_ledger_backups`: Hot SQLite `VACUUM INTO` snapshot records with file SHA-256 and ledger integrity check results.
- `evidence_ledger_security_events`: Audit trail of rejected mutation attempts, privileged admin operations, and tamper alerts.
- `evidence_ledger_exports`: Manifest and SHA-256 checksums for generated JSON, CSV, and TXT export packages.

External local artifacts are stored under `.ecosphere-data/ledger-artifacts/` and `.ecosphere-data/ledger-checkpoints/`.

---

## 4. Event Taxonomy & Automatic Cross-Feature Integrations

| Source Type | Event Types | Wired Module |
| --- | --- | --- |
| `citizen_report` | `CITIZEN_REPORT_CREATED`, `CITIZEN_REPORT_SUBMITTED`, `CITIZEN_REPORT_UPDATED`, `CITIZEN_REPORT_WITHDRAWN`, `REPORT_EVIDENCE_UPLOADED` | `src/server/apiV1Router.ts` |
| `scientific_measurement` | `MEASUREMENT_RECORDED`, `MEASUREMENT_REVIEWED`, `MEASUREMENT_VALIDATED`, `MEASUREMENT_FLAGGED`, `MEASUREMENT_REJECTED`, `MEASUREMENT_CORRECTED`, `MEASUREMENT_SUPERSEDED` | `src/server/science/scienceRouter.ts` |
| `verification_decision` | `VERIFICATION_DECISION_RECORDED`, `VERIFICATION_DISPUTE_OPENED`, `VERIFICATION_APPEAL_SUBMITTED` | `src/server/apiV1Router.ts` |
| `intervention` | `INTERVENTION_CREATED`, `INTERVENTION_APPROVED`, `INTERVENTION_STARTED`, `INTERVENTION_UPDATED`, `INTERVENTION_COMPLETED`, `INTERVENTION_EVALUATED`, `INTERVENTION_CANCELLED`, `INTERVENTION_SUPERSEDED` | `src/server/impact/impactRouter.ts`, `src/server/impact/impactService.ts` |
| `hydrology_analysis` | `HYDROLOGY_ANALYSIS_RECORDED` | Supported taxonomy |
| `satellite_analysis` | `SATELLITE_ANALYSIS_RECORDED` | Supported taxonomy |
| `evidence_ledger_correction` | `LEDGER_EVENT_CORRECTED` | Append-only superseding corrections |

Corrections never mutate existing rows; they append a new event referencing `supersedesEventId`.

---

## 5. API Contracts & RBAC Matrix

Base path: `/api/v1/evidence/ledger`

| Method & Path | Access | Notes |
| --- | --- | --- |
| `GET /status` | Public | Readiness metadata, versions, signing config, summary counts (no sensitive payloads). |
| `GET /dashboard` | Verified user | Aggregate counts, latest chain head, latest verification, latest checkpoint. |
| `GET /events` | Verified user | Paginated timeline with `sourceType`, `eventType`, `search`, `fromIso`, `toIso`, `order` filters. |
| `GET /events/:id` | Verified user | Event envelope, canonical payload, single-event verification, related source events, `sourceExists`. |
| `POST /events` | `researcher`, `reviewer`, `admin` | Appends eligible correction/event; rejects server-controlled fields (`sequenceNumber`, `currentHash`, `previousHash`, `payloadHash`). Rate-limited. |
| `PUT/PATCH/DELETE /events/:id` | Any | Always returns `405 Method Not Allowed` and logs a security event. |
| `POST /verify` | Verified user | Modes: `full`, `single`, `range`, `source`, `checkpoint`, `post_restore`. Rate-limited. |
| `GET /verifications` | Verified user | Persisted verification run history. |
| `GET /reconciliation` | `researcher`, `reviewer`, `admin` | Compares canonical source tables against ledgered entries. |
| `GET /checkpoints` | Verified user | Lists append-only checkpoints and signing config. |
| `POST /checkpoints` | `reviewer`, `admin` | Runs full verification and writes DB row + external JSON under `ledger-checkpoints/`. |
| `POST /checkpoints/:id/verify` | Verified user | Verifies checkpoint hash against DB chain and Ed25519 signature (if signed). |
| `GET /backups` / `POST /backups` / `POST /backups/:id/verify` | `admin` | Hot SQLite `VACUUM INTO` backups and SHA-256 + integrity verification. |
| `GET /outbox` / `POST /outbox/retry` | `admin` | Inspects and retries pending/failed integration outbox entries. |
| `GET /security-events` | `admin` | Lists rejected edits, tamper alerts, and privileged ledger actions. |
| `GET /exports` / `POST /exports` / `GET /exports/:id/download` | Verified user | Generates and serves `JSON`, formula-safe RFC 4180 `CSV`, or `REPORT_TXT` with `X-Content-Type-Options: nosniff` and `X-Artifact-Sha256`. |

---

## 6. Independent Offline Verification (Python)

Any exported JSON verification package can be verified offline without Node.js or EcoSphere AI credentials:

```bash
python3 scripts/verify_evidence_package.py path/to/evidence-ledger-export.json
```

The verifier:
- Ignores server-supplied verification status claims.
- Re-canonicalizes each payload using `ecosphere-jcs-v1`.
- Recomputes `payload_hash` and the length-prefixed binary envelope `current_hash`.
- Checks sequence continuity, duplicate sequences, genesis linkage (for complete ledger exports), and schema versions.
- Explicitly checks `isCompleteLedger` and clearly distinguishes partial subset exports from complete chains.
- Exits `0` only if all integrity checks pass; exits non-zero on any tampering or schema failure.

---

## 7. Configuration & Environment Variables

Defined in `.env.example` (leave empty if unused):

```env
LEDGER_SIGNING_PRIVATE_KEY_PEM=
LEDGER_SIGNING_PUBLIC_KEY_PEM=
```

When omitted, the ledger operates in honest `UNSIGNED_ONLY` checkpoint mode.

---

## 8. Test & Verification Commands

```bash
# Run Feature 08 unit tests + 3 automated acceptance cycles (including live Python verifier parity)
npx tsx --test src/server/ledger/ledger.test.ts

# Run full regression test suite across EcoSphere AI
npm test

# Type-check and compile production bundle
npm run lint
npm run build
```

---

## 9. Troubleshooting

- **`401 Unauthorized` on `/events` or `/verify`**: Verify the client holds a valid verified Firebase ID token. Preview/demo persona mode intentionally shows public readiness metadata only.
- **`UNSIGNED` checkpoints warning**: Expected unless `LEDGER_SIGNING_PRIVATE_KEY_PEM` and `LEDGER_SIGNING_PUBLIC_KEY_PEM` (Ed25519 PEM pair) are provisioned in server env.
- **`TAMPER_DETECTED` after DB restore or inspection**: Open the **Verification** tab or run `POST /api/v1/evidence/ledger/verify` with `{ "mode": "full" }` to inspect `firstInvalidSequence`, `failureCategory`, `expectedHash`, and `actualHash`.
- **Pending outbox items**: An admin can open **Checkpoints & Backups → Integration Outbox & Retry Queue** and trigger **Retry pending**.
