# EcoSphere AI — Feature 09: Soil Health Monitoring

**Official Feature Number**: `09`  
**Official Feature Name**: **Soil Health Monitoring**  
**Primary Authoritative Specification**: `/public/assets/aistudio/ECOSPHERE_AI_UI_UX_MASTER_BLUEPRINT_5e4bf064.md`, Section **12.9** (`### 12.9 Feature 09 — Soil Health Monitoring`)  
**Status**: `IMPLEMENTED — MANUAL VERIFICATION BLOCKED` (headless verification environment cannot perform interactive Firebase browser login; automated unit, SQLite, API, ledger-integration, security, and restart cycles all passed).

---

## 1. Feature Discovery & Audit Discrepancy

Across the repository's source-of-truth files, Feature 09 is consistently identified as **Soil Health Monitoring**:
- **Blueprint (§12.9)**: `Feature 09 — Soil Health Monitoring` (`/app/monitoring/soil`, `/app/monitoring/soil/:siteId`).
- **Role Registry** (`src/app/roles.ts:128`): `id: 'soil'`, `moduleNumber: '09'`, `/app/monitoring/soil`.
- **Route Catalog** (`src/app/routeCatalog.ts:333-359`): `app-soil` (`/app/monitoring/soil`) and `app-soil-site` (`/app/monitoring/soil/:siteId`), both `moduleNumber: '09'`.
- **Master Completion Record** (`docs/MASTER_COMPLETION_RECORD.md:33`): Module `9` — `Soil Health Monitoring`.

**Audit Discrepancy Found**: Although `docs/MASTER_COMPLETION_RECORD.md` marked Module 9 `COMPLETE`, prior to this implementation the codebase only had a generic `MonitoringStreamsPage` stub at `/app/monitoring/soil`, **no route handler** for `/app/monitoring/soil/:siteId` (fell through to `AppPlaceholderPage`), **no SQLite soil tables**, **no backend API**, **no depth/method/moisture-basis validation**, **no lab CSV import/export**, **no attachment storage**, and **no Feature 08 ledger linkage**.

---

## 2. Scientific & UX Rules Enforced (§12.9)

- **No Composite Soil Health Score in v1**: Each parameter is evaluated individually against configured reference ranges (`Within configured range`, `Outside configured range`, `No range configured`, `No data`).
- **Moisture Basis Separation**: Volumetric (`% v/v`) and gravimetric (`% w/w`) moisture values are strictly required on `moisture` records and are **never pooled** into a single series.
- **Method & Unit Separation**: Discrete time-series charts group strictly by `(parameter, unit, moistureBasis, method, dataOrigin)` and surface a warning when multiple methods/bases are present.
- **Conditional Nutrients**: Nitrogen (`N`), Phosphorus (`P`), Potassium (`K`), and Organic Carbon (`SOC`) are rendered **only when records exist** for the site; otherwise the UI explicitly displays `"Nutrient data not collected at this site"`.
- **Exact Blueprint Copy**:
  - Empty site list: `"No soil monitoring sites yet."`
  - Single-sample trend notice: `"At least two samples are needed to show change."`
  - Out-of-bounds pH error: `"pH must be between 0 and 14."`
  - Creation toast/message: `"Sample added to {site}."`
  - Default quality state: `"Not assessed"` (`NOT_ASSESSED`)

---

## 3. Database Schema & Migration (`008_f09_v1_soil_health`)

Added in `src/server/db.ts` (alongside file storage directory `.ecosphere-data/soil-artifacts/`):
- `soil_sites` — site metadata, coordinates, precision, land use, soil texture, `privacy_mode` (`public_exact`, `public_approximate`, `restricted_organization`), demo flag.
- `soil_import_batches` — auditable CSV import batch records with `provider_name`, file hash/name, created/deduplicated/error counts.
- `soil_samples` — depth-indexed discrete observations with DB-level checks:
  - `depth_cm` in `0..500`
  - `parameter` in `moisture | ph | temperature | ec | nitrogen | phosphorus | potassium | organic_carbon`
  - `moisture_basis` in `VOLUMETRIC | GRAVIMETRIC | NULL`
  - `idempotency_key UNIQUE` for deduplicated lab CSV re-imports
  - `supersedes_sample_id` for append-only corrections
  - optional sanitized attachment metadata (`attachment_name`, `attachment_mime`, `attachment_size_bytes`, `attachment_sha256`, `attachment_storage_name`)
- `soil_parameter_ranges` — admin-configured reference ranges (`CHECK (max_value >= min_value)`), optional site-specific and depth-specific overrides.

**Live database verification**: `schema_migrations` includes `008_f09_v1_soil_health` (`2026-12-23T12:48:27.137Z`). All four tables remain cleanly at **`0` rows** (no fabricated field data pre-seeded).

---

## 4. Parameters, Units & Physical Bounds

| Parameter | Key | Default Unit | Physical Bounds | Special Rule |
| :--- | :--- | :--- | :--- | :--- |
| Soil moisture | `moisture` | `%` | `0`–`100` | Requires `moistureBasis` (`VOLUMETRIC` or `GRAVIMETRIC`) |
| Soil pH | `ph` | `pH` | `0`–`14` | Error: `"pH must be between 0 and 14."` |
| Soil temperature | `temperature` | `°C` | `-50`–`80` | Depth-sensitive |
| Electrical conductivity | `ec` | `dS/m` | `0`–`200` | Extract method required |
| Nitrogen (N) | `nitrogen` | `mg/kg` (`%`) | `>= 0` | Nutrient (conditional display) |
| Phosphorus (P) | `phosphorus` | `mg/kg` (`%`) | `>= 0` | Nutrient (conditional display) |
| Potassium (K) | `potassium` | `mg/kg` (`%`) | `>= 0` | Nutrient (conditional display) |
| Organic carbon (SOC) | `organic_carbon` | `%` (`mg/kg`) | `>= 0` (`<= 100` if `%`) | Nutrient (conditional display) |

Every `IMPORTED` record requires a non-empty `providerName`. Every sample requires a non-empty `method`.

---

## 5. Backend API (`/api/v1/monitoring/soil`)

Implemented in `src/server/soil/soilTypes.ts`, `soilEngine.ts`, `soilRepository.ts`, and `soilRouter.ts`, mounted in `src/server/apiV1Router.ts`, and documented in `src/server/openapi.ts`:

| Method | Path | Auth / RBAC | Purpose |
| :--- | :--- | :--- | :--- |
| `GET` | `/meta` | Public | Parameter definitions, bounds, methods, blueprint copy, attachment limits |
| `GET` | `/sites` | Optional auth | List sites (filters restricted sites for unauthorized viewers) |
| `POST` | `/sites` | `researcher`, `admin` | Create soil monitoring site |
| `PATCH` | `/sites/:siteId` | `researcher`, `admin` | Update site metadata |
| `GET` | `/sites/:siteId` | Optional auth | Site detail, condition overview, discrete chart series, methods/quality |
| `GET` | `/sites/:siteId/samples` | Optional auth | Paginated/filtered sample records |
| `POST` | `/sites/:siteId/samples` | `researcher`, `admin` | Add sample + atomic F08 ledger event |
| `POST` | `/sites/:siteId/samples/:sampleId/quality` | `reviewer`, `researcher`, `admin` | QA status/flags update + atomic F08 ledger event |
| `POST` | `/sites/:siteId/samples/:sampleId/correct` | `researcher`, `admin` | Append-only correction superseding original sample in one SQLite transaction |
| `POST` | `/sites/:siteId/samples/:sampleId/attachment` | `researcher`, `admin` | Upload lab report/photo (base64 JSON, MIME/size check, sanitized filename) |
| `GET` | `/sites/:siteId/samples/:sampleId/attachment` | Optional auth | Download attachment with `X-Content-Type-Options: nosniff` |
| `POST` | `/sites/:siteId/import-csv` | `researcher`, `admin` | RFC 4180 CSV batch import (`IMPORTED` + provider, per-row validation, dedup) |
| `GET` | `/sites/:siteId/imports` | Optional auth | Import batch history |
| `GET` | `/sites/:siteId/export?format=csv\|json` | Optional auth | Export with formula-injection neutralization and `X-Artifact-SHA256` header |
| `GET` | `/ranges` | Optional auth | List configured reference ranges |
| `POST` | `/ranges` | `admin` | Upsert reference range |
| `DELETE` | `/ranges/:rangeId` | `admin` | Delete reference range |

**Error & Transaction Safety**:
- Unauthenticated write attempts return `401 UNAUTHORIZED`.
- Unauthorized roles return `403 FORBIDDEN`.
- Invalid sample payloads return `400 VALIDATION_ERROR` with exact plain-language error messages.
- Append-only corrections run inside a single outer SQLite transaction (`updateSampleQuality` supports `{ insideTransaction: true }` to avoid nested transaction errors).

---

## 6. Frontend Pages & Platform Integrations

Implemented under `src/features/soil/` and wired in `src/app/AppRouter.tsx`:
- `SoilHealthPage.tsx` (`/app/monitoring/soil`): KPI strip, `EnvironmentalMap` with square soil markers, region/search filters, exact `"No soil monitoring sites yet."` empty state, role-gated `Add soil site` dialog, F10 linked soil devices list (`GET /monitoring/devices`), citizen soil report shortcut (`/app/reports/new?category=soil`), and links to F03 Satellite and F04 Hydrology context.
- `SoilSiteDetailPage.tsx` (`/app/monitoring/soil/:siteId`): `ContextBar` filters (depth, method, moisture basis, date range), site map + condition overview (no composite score), conditional nutrient section, `ChartFrame` discrete trend view with mixed-method warning & single-sample notice, methods & quality summary, sample records table with QA modal, append-only correction modal, attachment upload/download, CSV/JSON export, and `Lab Import & Ranges` tab.
- `SoilSiteFormDialog.tsx`, `SoilSampleFormDialog.tsx`, `SoilLabImportAndRangesPanel.tsx`, `soilService.ts`.

**Feature 08 Tamper-Evident Evidence Ledger Integration**:
- Added `'soil_sample'` to `LedgerSourceType` / `ALLOWED_SOURCE_TYPES` (`src/server/ledger/ledgerTypes.ts`) and `sourceRecordExists` (`src/server/ledger/ledgerRepository.ts`).
- Every sample creation, QA review, and correction atomically appends a hash-chained ledger event inside the same SQLite transaction.
- Updated `src/features/ledger/ledgerService.ts`, `EvidenceLedgerPage.tsx`, and `LedgerVerificationPanel.tsx` with `soil_sample` filters and links to `/app/monitoring/soil`.

---

## 7. Security, Privacy & Known Limitations

- **Privacy Modes**: `restricted_organization` sites return `403` to anonymous users and standard `member` accounts; permitted for `reviewer`, `researcher`, and `admin`.
- **CSV Formula Injection Protection**: Exports neutralize leading `=`, `+`, `-`, `@`, tab, and CR characters via single-quote prefixing in `escapeCsvCell`.
- **Attachment Safety**: Validates allowlisted MIME types (`application/pdf`, `image/png`, `image/jpeg`, `text/csv`, `text/plain`), enforces `5 MB` cap, strips path traversal (`path.basename` + regex sanitization), and serves with `X-Content-Type-Options: nosniff`.
- **Known Limitations**:
  - Interactive authenticated browser mutation testing requires a live Firebase browser sign-in session, which cannot be completed in this headless verification container.
  - No physical field samples or third-party lab feeds are pre-seeded; operators record real observations or import real lab CSV files after authentication.

---

## 8. Commands & Troubleshooting

- Run Feature 09 tests: `npx tsx --test src/server/soil/soil.test.ts`
- Run full test suite: `npm test`
- Type-check: `npm run lint` (`tsc --noEmit`)
- Production build: `npm run build`
- If `/api/v1/monitoring/soil/sites` returns `404` or missing-table errors after pulling changes, restart the server so `BackendDatabase` runs pending migration `008_f09_v1_soil_health`.
