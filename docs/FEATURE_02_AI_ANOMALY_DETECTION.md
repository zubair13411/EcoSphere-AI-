# Feature 02 — AI Environmental Anomaly Detection & Early Warning Engine (`F02`)

## Overview

Feature 02 adds an in-process, deterministic statistical and unsupervised machine learning anomaly detection and early-warning engine to EcoSphere AI. It evaluates live and historical environmental telemetry without relying on external AI APIs or fabricated baselines, distinguishes environmental events from sensor hardware failures, and prevents alert storms via cryptographic fingerprint deduplication.

---

## Core Scientific Principles & Baseline Gating

1. **Eligibility Gating**: Readings with `null` values (`UNAVAILABLE`) or `INVALID` QA/QC physical bounds are excluded from baseline modeling and numerical scoring.
2. **Minimum Baseline Requirement**:
   - Fewer than `5` validated readings: profile status is `COLLECTING_HISTORY`.
   - `5`–`14` validated readings: profile status is `INSUFFICIENT_DATA`.
   - `>= 15` validated readings: profile status becomes `READY` and statistical anomaly evaluation runs.
   - `>= 30` validated readings: in-process 4-feature Isolation Forest is additionally enabled.
   - `>= 20` synchronized multi-parameter samples (`>= 2` parameters): multivariate correlation evaluation is enabled.
3. **Zero-Division Protection**: Robust scale falls back from `MAD` to `IQR / 1.349` and a numeric floor (`1e-4` in modified Z-score calculation) so constant readings never yield `NaN` or `Infinity`.

---

## Detection Architecture & Algorithms

All algorithms live under `src/server/anomaly/`:

- **`robustStatistics.ts`**: Computes median, quartiles (`Q1`, `Q3`, `IQR`), Median Absolute Deviation (`MAD`), and Modified Z-Score (`M_i = 0.6745 * (x_i - median) / scale`).
- **`ewmaDetector.ts`**: Exponentially Weighted Moving Average (`lambda = 0.2`) with time-varying control limits (`UCL / LCL`).
- **`cusumDetector.ts`**: Two-sided Cumulative Sum (`C+` and `C-`, minimum 10 baseline samples) to detect persistent moderate mean shifts.
- **`isolationForest.ts`**: Deterministic seeded LCG PRNG `IsolationForestModel` with node envelope bounds (`minVal`/`maxVal`) and 4-feature extraction (`extractAnomalyFeatures`).
- **`multivariateDetector.ts`**: `evaluateMultivariateAnomaly` normalizes synchronized parameters by independent robust medians/scales and scores cross-parameter combinations via an Isolation Forest.
- **`sensorHealthEngine.ts`**: Detects hardware degradation signatures cleanly separated from environmental crises:
  - `SENSOR_STUCK`: `>= 8` consecutive identical values.
  - `SENSOR_DRIFT`: monotonic directional steps (`>= 6` steps) with `>= 2.5 * scale` shift or significant half-window drift.
  - `SENSOR_SPIKE`: isolated single-point spike returning immediately to baseline.
  - `SENSOR_NOISE`: short-term variance exceeding `4x` baseline variance.
- **`anomalyDetectionEngine.ts`**: Orchestrates ingest evaluation (`evaluateIncomingMeasurement`), hooked directly into `ingestTelemetry` (`src/server/telemetryEngine.ts`).
- **`anomalyRepository.ts`**: Persists profiles, runs, events, and review feedback in SQLite and computes SHA-256 deduplication fingerprints (`sha256(deviceId:measurementType:anomalyType)`). If an `OPEN` event matches an active fingerprint, the existing event is updated in place without issuing duplicate `environmental_alerts` or notifications.

---

## SQLite Tables

Initialized automatically by `AnomalyRepository`:

- `anomaly_model_profiles` — Per `(device_id, measurement_type)` baseline status, sample count, median, MAD, and analysis window.
- `anomaly_analysis_runs` — Audit record of batch historical runs (`HISTORICAL_BATCH` / `REAL_TIME`), eligible vs. excluded counts, and execution status.
- `environmental_anomaly_events` — Candidate/reviewed anomalies with fingerprint, primary method, Modified Z-score, Isolation Forest score, linked alert ID, and status (`OPEN`, `ACKNOWLEDGED`, `RESOLVED`).
- `anomaly_feedback` — Human review trail (`LIKELY_ENVIRONMENTAL_SIGNAL`, `LIKELY_SENSOR_ISSUE`, `FALSE_POSITIVE`, `UNDER_REVIEW`, `INSUFFICIENT_EVIDENCE`, `RESOLVED`).

---

## REST API (`/api/v1/monitoring/anomalies`)

Mounted in `src/server/apiV1Router.ts` via `createAnomalyApiRouter`:

- `GET /status` — Engine status, thresholds, and supported algorithms.
- `GET /summary` — Active candidate counts, high-priority alerts, sensor issues, ready vs. gathering baselines, and last run timestamp.
- `GET /events` — Filterable by `deviceId`, `measurementType`, `anomalyType`, `eventStatus`, `reviewPriority`, `from`, `to`, `limit`.
- `GET /events/:eventId` — Full event payload, feedback history, model profile, and linked alert.
- `POST /events/:eventId/feedback` — Privileged RBAC (`admin`, `researcher`, `reviewer`). Records adjudication decision and writes an audit event.
- `PATCH /events/:eventId/status` — Privileged RBAC (`admin`, `researcher`, `reviewer`). Updates lifecycle status (`OPEN`, `ACKNOWLEDGED`, `RESOLVED`) and records audit event.
- `POST /analyze` — Privileged RBAC. Executes chronological batch evaluation across stored validated readings for `(deviceId, measurementType)` and logs an `anomaly_analysis_runs` record.
- `GET /runs` — Lists historical analysis runs.
- `GET /baselines` — Lists all `(deviceId, measurementType)` baseline profiles.
- `POST /baselines/rebuild` — Privileged RBAC. Recomputes baseline profiles across all registered devices and supported measurements.

---

## Frontend Workspace (`/app/intelligence/anomalies`)

Implemented in `src/features/intelligence/AnomalyIntelligencePage.tsx` and linked in the `Understand` navigation group as **Anomaly Engine**:

- **Candidate Anomalies**: Filterable event queue with Modified Z-score, baseline deviation, priority, interpretation status, and deep-link `?eventId=...` modal review support.
- **Time-Series Baseline Inspector**: Device/parameter selector synced with device capabilities, `ChartFrame` time-series plot with robust baseline median & dispersion bands, on-demand batch analysis trigger, and measurement audit log.
- **Sensor Diagnostics**: Dedicated hardware health anomaly breakdown (`SENSOR_STUCK`, `SENSOR_DRIFT`, `SENSOR_SPIKE`, `SENSOR_NOISE`).
- **Model Baselines & Readiness**: Baseline sample sufficiency matrix (`READY`, `INSUFFICIENT_DATA`, `COLLECTING_HISTORY`) and recent analysis run log.
- **Mathematical Models**: Transparent reference equations for Modified Z-Score/MAD, EWMA, CUSUM, and Isolation Forest.
