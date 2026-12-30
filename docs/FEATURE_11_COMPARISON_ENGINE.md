# Feature 11 — Environmental Comparison & Reference-Site Data Intelligence Engine

**Status:** `IMPLEMENTED — MANUAL VERIFICATION BLOCKED`  
**Authoritative Roadmap Title & Reference:** `F11 Comparison Engine` (referenced in `src/server/impact/impactService.ts`, `src/features/impact/baciService.ts`, `src/features/impact/BaciEvaluationPage.tsx`, `docs/FEATURE_07_BACI_EVALUATION_FRAMEWORK.md`, and `docs/qa/FEATURE_07_ACCEPTANCE_REPORT.md` as the upstream comparison-data engine for Feature 07 BACI; note that Blueprint §12.11 assigns `Feature 11` label to Satellite Analysis, while in this codebase F03 implemented Satellite Intelligence and `F11` is officially designated as the Comparison & Reference-Site Data Engine feeding F07 BACI).  
**Frontend Route:** `/app/impact/comparison` (Navigation: `Act -> Comparison Data`, Module `11`)  
**Backend API Namespace:** `/api/v1/comparison/*`  
**Database Migration:** `010_f11_v1_comparison_engine`

---

## 1. Objective & Scope

Feature 11 provides the scientific comparison-data foundation required by EcoSphere AI modules — especially Feature 07 Before–After–Control–Impact (BACI) evaluation. Rather than storing decorative `CONTROL` labels, Feature 11 enforces evidence-backed site discovery, explainable 8-dimension comparability scoring, hard scientific disqualifiers, F05 parameter/unit harmonisation, reproducible comparison dataset assembly, reviewer/admin governance anchored into the F08 Evidence Ledger, and versioned handoff to Feature 07 BACI without duplicating canonical measurements.

### Preserved Boundaries & Zero Duplication
- **Reuses F05 canonical measurements (`environmental_measurements`, `measurement_qa_results`, `measurement_uncertainty`)**: never creates a competing measurement table or duplicates measurement rows during F07 handoff.
- **Reuses canonical site registries (`impact_sites`, `monitoring_stations`, `soil_sites`, `environmental_devices`)**: never creates a duplicate site registry.
- **Consumes F04 hydrological outputs (`hydrology_connectivity_results`, `hydrology_watersheds`)**: never duplicates DEM terrain conditioning or flow routing.
- **Provides prepared datasets to F07 (`impact_observation_datasets` via `F05_SNAPSHOT`)**: leaves causal BACI estimation in F07 Python engine (`ecosphere-baci-python`).
- **Anchors governance into F08 (`evidence_ledger`)**: records `COMPARISON_DATASET_APPROVED` and `COMPARISON_DATASET_REJECTED` with `source_type = 'comparison_dataset'`.

---

## 2. Database Schema (`010_f11_v1_comparison_engine`)

Defined in `src/server/db.ts`:

- **`comparison_groups`**: Study/comparison group definitions (`owner_uid`, `name`, `parameter_code`, `canonical_unit`, non-overlapping `before_start/before_end` and `after_start/after_end`, `intervention_id`, `f04_connectivity_id`, configurable `thresholds_json` and `weights_json`, `status`, `version`).
- **`comparison_group_sites`**: Links canonical sites (`impact_sites`, `monitoring_stations`, `environmental_devices`, `soil_sites`) as `TREATMENT`, `CANDIDATE_COMPARISON`, `APPROVED_COMPARISON`, or `REJECTED_COMPARISON`.
- **`comparison_assessments`**: Versioned, non-destructive history of server-computed comparability assessments (`assessment_version`, `scoring_model_version`, `aggregate_score`, `effective_weight_sum`, `eligibility_status`, `baseline_evidence_status`, `disqualifiers_json`, `dimensions_json`, `is_current`).
- **`comparison_datasets`**: Versioned (`UNIQUE(group_id, version)`), SHA-256 checksummed dataset manifests storing canonical measurement references (`included_refs_json`, `excluded_refs_json` with explicit reason codes), `coverage_summary_json`, `quality_status`, `provenance_json`, review status, and F07 handoff linkage (`f07_handoff_status`, `f07_dataset_id`, `f07_handed_off_at`).
- **`comparison_reviews`** & **`comparison_audit_events`**: Full governance and operational audit trail.

---

## 3. Explainable Comparability Methodology & Hard Disqualifiers

Implemented in `src/server/comparison/comparisonEngine.ts`:

1. **Geographic comparability (`w = 0.10`)**: Haversine great-circle distance (EPSG:4326) plus administrative region context. Missing coordinates set `INSUFFICIENT_DATA` without fabricating coordinates; proximity alone never proves comparability.
2. **Hydrological independence (`w = 0.20`)**: Evaluates linked F04 `hydrology_connectivity_results` and site `hydrologicalPosition`. Any downstream linkage from treatment to candidate triggers **`HYDROLOGICAL_SPILLOVER` (hard disqualifier)**. If neither F04 nor hydrological metadata exists, status is `UNAVAILABLE`.
3. **Temporal coverage (`w = 0.18`)**: Evaluates BEFORE and AFTER non-null observation counts against configurable minimums (`minBeforeObservations`, `minAfterObservations`).
4. **Parameter & unit compatibility (`w = 0.14`)**: Delegates canonical water parameters (`ph`, `do`, `ec`, `turbidity`, `water_temperature`) to F05 `src/server/science/unitEngine.ts` and enforces strict parameter-family conversion rules (e.g., `g/L` / `µg/L` -> `mg/L`, `µg/m3` <-> `mg/m3`). Incompatible parameters (`INCOMPATIBLE_PARAMETER`) or invalid units (`UNSUPPORTED_UNIT_CONVERSION`) trigger **hard disqualifiers**. Optical turbidity convention differences (`FNU`/`FTU` vs `NTU`) retain explicit warnings.
5. **Data quality & provenance (`w = 0.14`)**: Evaluates F05 QA/QC validation statuses, expired calibrations, measurement uncertainty availability, and source provenance completeness (`MISSING_PROVENANCE` hard disqualifier when wholly absent).
6. **Environmental similarity (`w = 0.08`)**: Jaccard token overlap on documented land-cover metadata plus category alignment; missing metadata lowers completeness rather than guessing similarity.
7. **Intervention exposure independence (`w = 0.10`)**: Screens linked F07 `interventions`, watershed overlap, and intervention zone proximity (`WITHIN_INTERVENTION_ZONE` / `< 250 m` triggers `INTERVENTION_EXPOSURE_CONFLICT`).
8. **Baseline trend comparability (`w = 0.06`)**: Evaluates descriptive mean, variance, standardized mean difference (SMD), pre-period OLS slope, and day-paired Pearson correlation when paired baseline coverage meets `minBaselineCorrelationPairs`; otherwise returns explicit **`INSUFFICIENT_BASELINE_EVIDENCE`**. Non-significant baseline differences never prove parallel trends.

### Scoring & Override Rules
Aggregate score:
$$S = \frac{\sum_i w_i s_i}{\sum_i w_i}$$
computed strictly over dimensions with non-null scores on the server. **Hard disqualifiers (`disqualifiers.length > 0`) always force `eligibilityStatus = 'INELIGIBLE'`** regardless of how high $S$ is, and block dataset approval (`409 DISQUALIFIED_SITE_PRESENT`). Eligibility outcomes distinguish `ELIGIBLE`, `PROVISIONALLY_ELIGIBLE`, `REQUIRES_REVIEW`, `INSUFFICIENT_DATA`, `INELIGIBLE`, and `ASSESSMENT_UNAVAILABLE`.

---

## 4. Dataset Assembly, Provenance & Exports

`assembleComparisonDataset()` processes canonical F05 measurements deterministically:
- Classifies records into `BEFORE`, `AFTER`, or `OUTSIDE_WINDOW`.
- Excludes simulated telemetry (`SIMULATED_DATA_EXCLUDED`) unless explicitly opted in, incompatible parameters, unsupported units, `MISSING_VALUE`, `QA_REJECTED`, `CALIBRATION_FAILED`, and exact `(site, parameter, timestamp, value)` `DUPLICATE_OBSERVATION` rows — always preserving original rows untouched in `environmental_measurements` and recording every exclusion reason.
- Computes canonical digest `sha256` and `ComparisonCoverageSummary` (discovered, included, excluded, before/after cell counts, QA/exclusion distributions, completeness ratio).
- Exports formula-injection-neutralized CSV (`'`) and structured JSON with `X-Content-Type-Options: nosniff` and `X-Artifact-SHA256` headers.

---

## 5. Backend API & RBAC (`/api/v1/comparison`)

- `GET /status` — Public metadata, scientific notice, default thresholds/weights, and dependency readiness.
- `GET /dashboard` — Authenticated summary counts and F04/F05/F07 dependency lists.
- `GET /sites` & `GET /sites/:siteId/measurements` — Canonical site discovery and measurement inspection (restricted-organization privacy respected).
- `GET|POST /groups`, `GET /groups/:groupId`, `POST /groups/:groupId/sites`, `DELETE /groups/:groupId/sites/:siteId` — Owner/Admin-guarded group builder; server forces initial `DRAFT` status and rejects removing sites from `APPROVED` groups (`409`).
- `POST /groups/:groupId/assess` — Rate-limited server-side 8-dimension comparability calculation (ignores client-supplied score/eligibility fields).
- `POST /groups/:groupId/datasets/assemble`, `GET /datasets/:datasetId` — Versioned dataset assembly and inspection.
- `POST /datasets/:datasetId/submit`, `POST /datasets/:datasetId/review` — Submit for review; only `reviewer` or `admin` can `APPROVE`, `REJECT`, or `REQUEST_CHANGES` (with required reason >= 4 chars), anchored to F08 Evidence Ledger (`comparison_dataset`).
- `POST /datasets/:datasetId/handoff-f07` — Idempotent handoff of approved dataset version into `impact_observation_datasets` (`F05_SNAPSHOT`) referencing canonical F05 IDs.
- `GET /datasets/:datasetId/export?format=csv|json` — Formula-safe CSV/JSON export with SHA-256 header.
- `GET /audit-events` — Reviewer/Admin audit log.

---

## 6. Testing & Verification Commands

- Feature 11 tests: `node --import tsx --test src/server/comparison/comparison.test.ts`
- Full regression suite: `npm test`
- Type check: `npm run lint` (`tsc --noEmit`)
- Production build: `npm run build`
