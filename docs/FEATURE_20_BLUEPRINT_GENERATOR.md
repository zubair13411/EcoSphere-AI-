# Feature 20 — Self-Replicating Environmental Pilot & Deployment Blueprint Generator

## 1. Purpose & Scope
Feature 20 (`F20`) generates localized, structured, versioned environmental implementation blueprints, operational monitoring protocols, infrastructure gap plans, multi-currency budgets, risk registers, and independent cross-site replication packages inside **EcoSphere AI**.

Generated blueprints are **planning documents only**. They are never automatically marked approved, funded, legally permitted, or physically deployed without explicit human action.

## 2. Open-Source Architecture (Zero Paid APIs)
- **Python Generation Engine (`scripts/f20_engine/`)**: Executed safely via `execFile` stdin/stdout JSON bridge (`src/server/blueprints/pythonBridge.ts`) using `.ecosphere-data/f20-venv/bin/python` (configurable via `F20_PYTHON_BIN`).
- **Templating**: **Jinja2** (`StrictUndefined`, controlled template root `scripts/f20_engine/templates/`).
- **Geospatial Processing**: **GeoPandas**, **Shapely**, **pyproj**, **pyogrio** supporting `.geojson`/`.json`, `.zip` (Shapefile with zip-slip guard), `.gpkg` (GeoPackage), and WGS84 coordinates.
- **Document Export**: **Markdown** (15-section blueprint, 20-section monitoring protocol, replication comparison & checklist) and pure-Python **ReportLab** PDF with projected vector GIS map rendering and SHA-256 checksums.
- **Persistence**: Existing EcoSphere **SQLite WAL** database (`f20_*` tables created non-destructively via `CREATE TABLE IF NOT EXISTS`).
- **Frontend**: EcoSphere Field Atlas React portal at `/app/deployment-blueprints` (`src/features/blueprints/`).

## 3. EcoSphere Read-Only Data Bridge
`src/server/blueprints/ecosphereDataBridge.ts` reads authorized records from canonical EcoSphere SQLite tables (`reports`, `satellite_analysis_runs`, `hydrology_analysis_runs`, `environmental_measurements`, `impact_evaluations`, `evidence_ledger`, `soil_sites`, `comparison_groups`, `interventions`, `research_items`) without mutating source modules. Missing tables are explicitly reported `UNAVAILABLE`.

## 4. Scientific, Budget & Security Guarantees
- **No fabricated environmental values**: Missing baseline measurements are explicitly rendered as `DATA NOT AVAILABLE`.
- **Three separate confidence dimensions**: Environmental Condition, Implementation Feasibility, and Budget Reliability — each with exposed weighted formulas.
- **Multi-currency & incomplete budgets**: Missing unit prices are flagged `INCOMPLETE_ESTIMATE` (never treated as zero). Unconverted currencies are kept separate.
- **Non-mutating replication**: Cloning a blueprint creates an independent target pilot and recalculates site/GIS/budget/monitoring deltas without modifying the source blueprint.
- **Safe GIS uploads & downloads**: Size caps (`F20_MAX_GIS_BYTES`), extension allowlist, zip-slip protection, path-confined export storage (`<ECOSPHERE_DATA_DIR>/f20-exports`), ownership/RBAC enforcement, `X-Content-Type-Options: nosniff`, `Content-Disposition: attachment`, and SHA-256 checksum headers.

## 5. Environment Variables
```env
F20_PYTHON_BIN=
F20_MAX_GIS_BYTES=10485760
```

## 6. Key API Endpoints (`/api/v1/blueprints`)
- `GET /health` — Python engine library versions and availability.
- `GET /overview` — User-scoped counts, engine status, and EcoSphere module bridge status.
- `GET /ecosphere-sources` — Authorized read-only F01–F15 records.
- `GET|POST /pilots`, `GET|PATCH /pilots/:pilotId` — Pilot lifecycle.
- `PUT /pilots/:pilotId/site` — GeoPandas GIS validation & site profile save.
- `POST|DELETE /pilots/:pilotId/{observations,locations,monitoring-requirements,infrastructure,budget-items}` — Persistent wizard data.
- `POST /pilots/:pilotId/source-references` — Link EcoSphere provenance records.
- `PUT /pilots/:pilotId/budget-profile` — Currency, cap, contingency, tax, exchange rates.
- `POST /pilots/:pilotId/generate` — Idempotent persistent generation job creating immutable version + Markdown/Protocol exports.
- `GET /blueprints`, `GET /blueprints/:blueprintId`, `POST /blueprints/:blueprintId/status` — Library & explicit planning approval.
- `POST /blueprints/:blueprintId/export/pdf` — Real ReportLab PDF export with SHA-256 checksum.
- `GET /exports`, `GET /exports/:exportId/download` — Authenticated safe downloads.
- `POST /blueprints/:blueprintId/replicate`, `GET /replications`, `PATCH /replications/:replicationId/checklist/:itemId` — Independent cross-site replication.

## 7. Running Tests
```bash
.ecosphere-data/f20-venv/bin/pytest scripts/f20_engine/tests/test_f20_engine.py
npx --yes tsx --test src/server/blueprints/blueprints.test.ts
```
