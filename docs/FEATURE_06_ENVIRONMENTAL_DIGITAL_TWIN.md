# Feature 06 — Environmental Digital Twin & Pollution Scenario Simulator

**Module:** Module 06 (`Understand` navigation group)  
**Frontend Route:** `/app/modeling/digital-twin`  
**Backend API Base:** `/api/v1/models`  
**Simulation Engine:** Python 3.11 + EPA SWMM 5.2.4 (`pyswmm 2.2.0` / `swmm.toolkit 0.17.0`) + `scipy` / `shapely` / `pyproj`

---

## 1. Scientific Purpose & System Boundaries

Feature 06 provides a reproducible watershed rainfall-runoff, urban drainage hydraulics, and pollutant mass-loading digital twin inside EcoSphere AI. It allows researchers and reviewers to:

1. Construct watershed digital twins from study templates (`buriganga-turag`, `hatirjheel-detention`) or custom GeoJSON boundaries, or link delineated watersheds from **F04 Hydrology** (`DEM_DERIVED_DRAINAGE_NETWORK`) and impervious/land-cover runs from **F03 Satellite**.
2. Validate spatial CRS/geometry (WGS84 `EPSG:4326` + automatic local UTM projection via `pyproj`) and drainage graph acyclicity (DAG cycle detection, orphan node rejection, and subcatchment outlet checks via `spatial_validator.py`).
3. Import, unit-normalize (`mm/15min`, `mm/hr`, `in/hr`), and completeness-audit rainfall time series (`rainfall_processor.py`), plus import F05 Water QA/QC Lab non-rejected pollutant concentrations (`mg/L`, `ug/L`, `g/L`).
4. Execute deterministic **EPA SWMM 5.2.4** simulations (`swmm_runner.py`), inspect surface runoff, routing continuity, and pollutant mass-balance checks (`mass_balance.py` + `pollutant_engine.py`), and save native `.inp` / `.rpt` engine artifacts.
5. Clone and run **Alternative** and **Intervention** scenarios (`DETENTION_STORAGE`, `IMPERVIOUS_REDUCTION`, `PERMEABLE_PAVEMENT`, `VEGETATED_BUFFER`, `DRAINAGE_CONDUIT_UPGRADE`, `POLLUTANT_SOURCE_REDUCTION`) and compare volume, peak outfall discharge, time-to-peak, flooding volume, and pollutant load deltas.
6. Run bounded parameter calibration (`scipy.optimize.minimize` Powell solver) and enforce strictly disjoint-period independent validation (`calibration_engine.py`).
7. Export reproducible **CSV**, **JSON**, **GeoJSON**, and **PDF** artifacts verified by **SHA-256** checksums.

### Scientific Guardrails & Honest Limitations

- **No Silent Gap Filling:** Rainfall time series with missing intervals cannot execute SWMM unless the user explicitly enables linear interpolation (tagged `INTERPOLATED`) or supplies complete data.
- **No Unscientific Pollutant Substitution:** Field sensor metrics such as `PH`, `DO`, `EC`, and `TEMPERATURE` are rejected if submitted as mass-loading pollutant concentrations. Missing pollutant concentrations emit `pollutantEvaluated: false` with an explicit explanation rather than synthesizing numbers.
- **Uncalibrated vs. Validated Distinction:** Simulation outputs from uncalibrated twins are permanently labeled `COMPLETED_UNCALIBRATED` / `UNCALIBRATED_SIMULATION`. Calibration updates status to `CALIBRATED` only; `INDEPENDENTLY_VALIDATED` requires passing metrics over a time window strictly disjoint from the calibration window (`isDisjointFromCalibration === true`).

---

## 2. Architecture & File Inventory

### Python Simulation & Scientific Engine (`src/server/digitalTwin/python/`)
- `cli.py` — Stdin/stdout JSON RPC entry point dispatched by Node (`pythonBridge.ts`).
- `spatial_validator.py` — GeoJSON polygon/CRS validation (`EPSG:4326` + UTM projection via `pyproj`) and drainage DAG cycle/orphan validation.
- `rainfall_processor.py` — Rainfall unit normalization (`mm/15min` -> `mm/hr`, etc.), regularity/gap detection, explicit interpolation flagging, and hypothetical storm generation.
- `swmm_runner.py` — EPA SWMM `.inp` builder and `pyswmm` execution loop supporting `CURVE_NUMBER`, `HORTON`, `GREEN_AMPT`, `KINWAVE`, `DYNWAVE`, `STEADY`, physical interventions, and SWMM quality routing.
- `mass_balance.py` — Parses SWMM `.rpt` continuity tables (`10^6 ltr * 1000 -> m³`) and verifies Surface Runoff, Flow Routing, and Pollutant Mass Balance against `massBalanceTolerancePct`.
- `pollutant_engine.py` — Dimensional flow × concentration integration (`mg/L * m³/s -> kg`), first-order decay, and refusal of missing/unsuitable concentration data.
- `calibration_engine.py` — Bounded Powell calibration (`curveNumberDelta`, `imperviousPctDelta`, `conduitRoughnessMultiplier`) and disjoint-window independent validation (`RMSE`, `MAE`, `NSE`, `R²`, `PBIAS`, peak & timing error).
- `test_twin_engine.py` — 7 unit tests exercising health check, spatial CRS, DAG cycles, rainfall gaps, dimensional pollutant loading, deterministic SWMM runs, and calibration/validation.

### Backend TypeScript Layer (`src/server/digitalTwin/` & `src/server/db.ts`)
- `src/server/db.ts` — 14 SQLite WAL tables (`watershed_models`, `subcatchments`, `drainage_nodes`, `drainage_conduits`, `drainage_networks`, `model_input_datasets`, `rainfall_records`, `model_scenarios`, `model_runs`, `model_run_events`, `model_calibrations`, `model_validations`, `model_comparisons`, `model_output_artifacts`, `model_audit_events`).
- `digitalTwinTypes.ts` — Shared contracts, provenance classifications, and disclaimers.
- `pythonBridge.ts` — Subprocess wrapper invoking `/opt/ecosphere-py/bin/python` with `PROJ_DATA=/usr/share/proj`.
- `digitalTwinRepository.ts` — Transactional SQLite persistence & SHA-256 verified artifact storage.
- `digitalTwinService.ts` — Domain orchestration, preset definitions, F03/F04/F05 integrations, scenario diffing, CSV/JSON/GeoJSON/PDF exports, and archival protection (`DELETE` archives models with existing runs).
- `digitalTwinRouter.ts` — Express router mounted at `/api/v1/models` with Firebase token verification, verified-email enforcement, owner/admin/reviewer RBAC, and `X-Content-Type-Options: nosniff` downloads.
- `digitalTwin.test.ts` — Full API + SQLite + Python SWMM integration and 3-cycle acceptance suite.

### Frontend Workspace (`src/features/digitalTwin/` & `src/app/`)
- `digitalTwinService.ts` — Authenticated API client and binary artifact downloader.
- `DigitalTwinPage.tsx` — Module 06 shell, live engine readiness bar, workspace tabs, and plain-English scientific guide.
- `DigitalTwinDashboardPanel.tsx` — Workspace KPI summary, F03/F04/F05 live database audit cards, and model registry.
- `ModelCreationWizard.tsx` — 8-step guided digital twin builder.
- `DigitalTwinMapPanel.tsx` — Interactive GeoJSON AOI, drainage conduit, node, and subcatchment visualizer.
- `ScenarioAndRunWorkspace.tsx` — Scenario editor/cloner, EPA SWMM runner, dual-axis hyetograph/hydrograph SVG charts, continuity audit tables, data CSV importers, side-by-side comparison table, and SHA-256 export panel.
- `CalibrationAndValidationPanel.tsx` — Observed series importer, bounded calibration runner, and disjoint validation verifier.

---

## 3. Verification Status Summary

- **Python Physics & Calibration Suite:** Verified (`7/7` tests passing via `unittest`).
- **Node / API / 3-Cycle Acceptance Suite:** Verified (`digitalTwin.test.ts` + full `npm test` `116/116` tests passing).
- **TypeScript & Vite Production Build:** Verified (`tsc --noEmit` and `vite build` clean).
- **Live Browser Render Check:** Verified in headless Chromium at `1440×900` and `390×844` with zero console errors or horizontal overflow; verified Firebase login is required for persisted cloud model creation and execution (`BLOCKED` in unauthenticated headless preview, verified via authenticated Express API acceptance cycles).
