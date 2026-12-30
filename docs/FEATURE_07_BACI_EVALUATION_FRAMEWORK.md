# EcoSphere AI — Feature 07: Before–After–Control–Impact (BACI) Evaluation Framework

**Module ID:** Feature 07 (`F07`)  
**Frontend Route:** `/app/impact/baci`  
**Backend API Namespace:** `/api/v1/impact/*`  
**Database Migration:** `f07_v1_baci_impact` (SQLite WAL, `src/server/db.ts`)  
**Statistical Engine:** Python `3.11.2` (`ecosphere-baci-python v1.0.0`, `/opt/ecosphere-py/bin/python`)

---

## 1. Architecture & Dependency Audit

| Upstream Feature / Component | Observed Status | Integration Mode |
| --- | --- | --- |
| **F05 Scientific Measurements (`environmental_measurements`)** | Present | Reused as the canonical measurement registry (zero duplicate registry created). Joins `measurement_qa_results` and `measurement_uncertainty`; strictly excludes `REJECTED`/`INVALID`/`FAILED`/`QUARANTINED` records. |
| **F04 Hydrology (`hydrology_watersheds`, `hydrology_connectivity_results`)** | Present | Linked for watershed assignment and SUTVA downstream spillover screening. Flags control sites downstream of treatment or sharing a watershed. |
| **F03 Satellite Intelligence (`satellite_analysis_runs`)** | Present | Exposed for supplementary intervention context linking. |
| **F11 Comparison Engine** | **Not Implemented** | Explicitly disclosed in `/api/v1/impact/status` and UI. Direct RFC 4180 CSV ingestion (with explicit `isSyntheticTestData` provenance flags) supports comparison datasets. |
| **Python Runtime Packages** | `numpy 1.24.2`, `scipy 1.10.1`, `pandas 1.5.3` | **`statsmodels` is not installed** in `/opt/ecosphere-py/bin/python`. All estimators are implemented with exact linear algebra in NumPy/SciPy (OLS-HC3, CR1 cluster-robust, Woodbury REML random-intercept LMM, Freedman–Lane permutation, stratified bootstrap). |

---

## 2. Database Schema (`f07_v1_baci_impact`)

All tables live in the existing SQLite WAL database (`src/server/db.ts`) with foreign keys and indexes:

- `interventions` & `intervention_evidence` — draft/planned/implemented/monitoring environmental interventions and attached evidence metadata.
- `impact_sites` & `impact_site_assignments` — Treatment/Control monitoring site registry with CRS (`EPSG:4326`), watershed linkage, hydrological position (`UPSTREAM`, `DOWNSTREAM`, `PAIRED_TRIBUTARY`, `INDEPENDENT_WATERSHED`, `WITHIN_INTERVENTION_ZONE`), and computed spillover risk.
- `impact_observation_datasets` — imported CSV / manual / labeled synthetic datasets with SHA-256 checksums.
- `impact_study_periods` — non-overlapping `BEFORE`, `AFTER`, and excluded `TRANSITION` windows.
- `impact_evaluations` — immutable evaluation configuration, `input_snapshot_sha256`, `input_snapshot_json`, `random_seed`, and version pointer.
- `impact_observation_selections` — per-record `INCLUDED` / `EXCLUDED` screening provenance with exact exclusion reason codes (`TRANSITION_PERIOD`, `QA_REJECTED`, `CALIBRATION_FAILED`, `DUPLICATE_OBSERVATION`, `UNIT_ERROR`, `MISSING_VALUE`, `PHYSICAL_IMPOSSIBILITY`, `OUTLIER_IQR`, etc.).
- `impact_evaluation_results` & `impact_statistical_models` — versioned BACI results, cell summaries, diagnostics, time-series buckets (preserving missing intervals as explicit gaps), warnings, limitations, and per-model outputs.
- `impact_assumption_assessments` — parallel-trends pre-intervention slope test, F04 SUTVA spillover check, cell completeness/balance, lag-1 autocorrelation, confounders, and data-origin validity notice.
- `impact_sensitivity_runs` — model specification variants, IQR outlier exclusion, transition retention, leave-one-control-site-out, and custom windows.
- `impact_evaluation_history`, `impact_report_artifacts`, and `impact_audit_events` — immutable version log, SHA-256 artifact registry (`CSV`, `JSON`, `PDF`), and audit trail.

---

## 3. Statistical & Scientific Methodology

1. **Exact BACI Estimator** (`src/server/impact/python/baci_core.py`):
   $$\hat{\beta}_{\text{BACI}} = (\bar{T}_{\text{after}} - \bar{T}_{\text{before}}) - (\bar{C}_{\text{after}} - \bar{C}_{\text{before}})$$
2. **Parameter-Specific Ecological Directionality**:
   - `HIGHER_IS_BETTER`: `do` (dissolved oxygen).
   - `LOWER_IS_BETTER`: `bod`, `cod`, `tss`, `turbidity`, `nitrate`, `phosphate`, `tn`, `tp`, `ammonia`, `ecoli`, `pm25`, `pm10`, `tds`.
   - `OPTIMAL_RANGE`: `ph` (evaluated against neutral buffered range `6.5–8.5`, never treated as monotonically better).
   - `CONTEXT_DEPENDENT`: `temperature`, `ec`.
3. **Multi-Model Suite** (`src/server/impact/python/statistical_models.py`):
   - `BACI_FOUR_CELL_WELCH`: Independent 4-cell Welch–Satterthwaite Student-t interval.
   - `OLS_DID_HC3`: OLS Difference-in-Differences with White/MacKinnon HC3 heteroskedasticity-robust SEs.
   - `CLUSTER_ROBUST_DID`: Liang–Zeger / CGM CR1 cluster-robust SEs by monitoring site ($G \ge 3$; warns when $G < 10$).
   - `LMM_RANDOM_INTERCEPT`: Exact profiled REML linear mixed-effects model with random site intercepts via Woodbury GLS and `scipy.optimize.minimize_scalar` (reports ICC and variance components).
   - `NONPARAMETRIC_RESAMPLING`: Freedman–Lane interaction permutation test + stratified bootstrap percentile CI with deterministic `random_seed` + within-group Mann–Whitney U context.
4. **Assumption Diagnostics** (`src/server/impact/python/assumptions.py`):
   - Pre-intervention differential linear slope test (HC3 SE) + midpoint placebo DiD. Explicitly states that non-significance (`p >= 0.05`) **never proves** parallel trends.
   - F04 hydrological connectivity / downstream spillover flag (`CONFIRMED_DOWNSTREAM_SPILLOVER` downgrades causal qualification to `OBSERVATIONAL_WITH_MAJOR_ASSUMPTION_CONCERNS`).
   - Residual Shapiro–Wilk normality, Levene variance homogeneity, Durbin–Watson, and within-site lag-1 autocorrelation.
   - Non-finite floating-point guard (`_sanitize_json` + `allow_nan=False`) ensures zero `NaN`/`Infinity` JSON leaks on identical-spread edge cases.
5. **Security & Governance**:
   - All mutating and private endpoints enforce Firebase JWT auth (`auth.authenticate`) and verified email (`auth.requireVerifiedEmail`).
   - Owner-scoped RBAC with IDOR `403` isolation on interventions, sites, datasets, evaluations, recalculations, and report downloads. Reviewers can read across evaluations and audit logs but cannot mutate or recalculate others' evaluations.
   - Parameterized SQLite queries everywhere; CSV formula-injection neutralization (`'`, `"`); artifact path confinement (`path.resolve` boundary check); `X-Content-Type-Options: nosniff` and `X-Artifact-Sha256` headers.
   - No `dangerouslySetInnerHTML`, no hardcoded secrets, and explicit `SYNTHETIC_TEST_DATA` labeling throughout UI, API, and PDF/JSON/CSV exports.

---

## 4. API Endpoints (`/api/v1/impact`)

- `GET /status` — Engine availability, Python packages (`statsmodels: false` disclosed), dependency readiness.
- `GET /dashboard` — Authenticated workspace KPIs.
- `GET /dependencies` — Available F04 watersheds/connectivity runs, F03 satellite runs, F05 summary counts.
- `GET|POST /interventions`, `GET /interventions/:id`, `POST /interventions/:id/evidence`.
- `GET|POST /sites`.
- `GET /datasets`, `POST /datasets/import-csv`.
- `POST /baci/evaluate`, `GET /evaluations`, `GET /evaluations/:id`, `GET /evaluations/:id/results`, `GET /evaluations/:id/assumptions`, `GET /evaluations/:id/sensitivity`.
- `POST /evaluations/:id/recalculate` — Deterministic snapshot recalculation creating a new immutable version.
- `POST /evaluations/:id/report`, `GET /artifacts/:artifactId/download`.
- `GET /audit-events` (`reviewer` / `admin` only).
