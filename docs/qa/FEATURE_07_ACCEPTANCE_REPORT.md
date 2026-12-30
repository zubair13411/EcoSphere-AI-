# EcoSphere AI — Feature 07 (BACI Evaluation Framework) Acceptance Report

**Date:** 2026-12-23  
**Feature:** Feature 07 — Before–After–Control–Impact (BACI) Evaluation Framework  
**Routes:** `/app/impact/baci`, `/api/v1/impact/*`

---

## 1. Status Matrix

| Verification Domain | Status | Evidence |
| --- | --- | --- |
| Schema, Backend API & Frontend Workspace | `IMPLEMENTED` | Migration `f07_v1_baci_impact`, Python engine (`src/server/impact/python/`), Express router (`src/server/impact/impactRouter.ts`), React workspace (`src/features/impact/*`), OpenAPI docs, nav/route wiring. |
| Real Field Observations Processed | `BLOCKED` | No live real-world Treatment/Control intervention dataset is present in the local dev SQLite DB; zero observations were fabricated. |
| Synthetic Verification Data Processed | `SYNTHETIC TEST DATA PROCESSED` | All 3 end-to-end acceptance cycles ran explicitly labeled `isSyntheticTestData: true` datasets. |
| Core BACI Math & Unit Conversion | `BACI CALCULATION VERIFIED` | Hand-verified `-10.0 mg/L` BOD (Cycle 1), `ug/L → mg/L` nitrate conversion, `pH` optimal-range directionality (Cycle 3), overlapping-window refusal, missing-cell `INSUFFICIENT_DATA` guard (never zero-filled). |
| Multi-Model Statistical Inference | `STATISTICAL ANALYSIS VERIFIED` | `BACI_FOUR_CELL_WELCH`, `OLS_DID_HC3`, `CLUSTER_ROBUST_DID` (CR1), `LMM_RANDOM_INTERCEPT` (exact Woodbury REML via NumPy/SciPy), and `NONPARAMETRIC_RESAMPLING` (Freedman–Lane permutation + stratified bootstrap) verified. Note: `statsmodels` is not installed in `/opt/ecosphere-py/bin/python`. |
| Uncertainty & Resampling Propagation | `UNCERTAINTY VERIFIED` | Standard errors, 95% CIs, propagated measurement uncertainty SEs, and deterministic `randomSeed` reproducibility verified across Python and API tests. |
| Causal & Methodological Assumptions | `ASSUMPTIONS ASSESSED` | Parallel-trends differential slope test + midpoint placebo DiD, F04 downstream spillover check (`OBSERVATIONAL_WITH_MAJOR_ASSUMPTION_CONCERNS`), missingness/balance, lag-1 autocorrelation/DW, confounders, and synthetic-data warning verified. |
| Automated Test Suite & Regression | `AUTOMATED TESTED` | Python `unittest`: **7/7 pass** (`0.633s`, 0 warnings). F07 API/DB/Security/3-cycle test (`src/server/impact/impact.test.ts`): **1/1 pass** (`6.77s`). Full repo `npm test`: **117/117 pass** (`0` fail). `compile_applet` & `lint_applet`: **pass**. |
| Headless Chromium UI Verification | `BROWSER VERIFIED` | `playwright-cli` verified `/app/impact/baci` in read-only researcher preview mode at `1440×900` (`overflow: false`, `h1Count: 1`, `Python 3.11.2 Ready`, **0 console errors**) and `390×844` mobile (`mobileOverflow: false`, `scrollW: 390`). Caught and fixed a real `/api/v1/api/v1/impact/status` double-prefix bug during browser inspection! |
| Authenticated Interactive Browser Session | `NOT VERIFIED` | No live Firebase user session/token was available in the headless container; authenticated write/recalculate/download paths were verified strictly via automated Express/SQLite tests with injected `TokenVerifierFn`. |
| Auth, RBAC, IDOR & File Security | `SECURITY VERIFIED` | Verified `401` unauthenticated, `403` unverified email, `403` non-reviewer audit access, `403` cross-user IDOR on evaluations/recalculate/downloads, reviewer read-only enforcement, CSV formula-injection neutralization, `path.resolve` confinement, `nosniff`, and SHA-256 verification. |

---

## 2. Three Independent End-to-End Acceptance Cycles (`src/server/impact/impact.test.ts`)

| Cycle | Intervention & Parameter | Data Origin | Key Verified Outcomes |
| --- | --- | --- | --- |
| **Cycle 1** | Turag Canal Decentralized Biofilter — `bod` (`mg/L`) | Synthetic CSV + canonical F05 records (`f05-valid-1` included, `f05-rej-1` `REJECTED` excluded) | `17` included, `5` excluded (`TRANSITION_PERIOD`, `DUPLICATE_OBSERVATION`, `UNIT_ERROR`, `MISSING_VALUE`, `QA_REJECTED`). Exact BACI estimate **`-10.000 mg/L`**, `ASSOCIATED_IMPROVEMENT`, `QUASI_EXPERIMENTAL_ASSOCIATION_NOT_PROOF`. |
| **Cycle 2** | Multi-Site Wetland Restoration — `do` (`mg/L`, 3T + 3C sites) | Synthetic repeated-measures CSV with missing Feb–Mar interval | Primary model `LMM_RANDOM_INTERCEPT` (`~+1.8 mg/L` DO), explicit gap buckets (`gapCount >= 1`, never zero-filled), `C2-C2` flagged `DOWNSTREAM` → `OBSERVATIONAL_WITH_MAJOR_ASSUMPTION_CONCERNS`, `>= 6` sensitivity variants including leave-one-control-out. |
| **Cycle 3** | Industrial Acid Neutralization — `ph` (`pH`, optimal range `6.5–8.5`) | Synthetic CSV | Classified as `STATISTICALLY_SUPPORTED_MOVEMENT_TOWARD_OPTIMAL_RANGE` (non-monotonic). Deterministic snapshot recalculation produced **`v2`** with identical `inputSnapshotSha256` and estimate. Generated & downloaded **CSV, JSON, and PDF (`%PDF-`)** with matching `X-Artifact-Sha256` + `nosniff`. Distinct evaluation IDs across all 3 cycles (`Set.size === 3`), IDOR `403` blocked cross-user downloads/mutations, reviewer read-only verified, `>= 8` audit events logged. |

---

## 3. Defects Discovered & Fixed During Verification

1. **Double `/api/v1` prefix in `baciService.ts`** — Caught by headless Chromium network/console error (`404 /api/v1/api/v1/impact/status`). Fixed all `apiRequest` calls to pass `/impact/*` while preserving raw `fetch('/api/v1/impact/artifacts/.../download')`. Re-verified `Python 3.11.2 Ready` with **0 console errors**.
2. **Non-finite `NaN` from `scipy.stats.levene` on identical-spread cells (Cycle 3)** — Caught by automated Cycle 3 test (`Invalid JSON ... "leveneStat": NaN`). Fixed via `math.isfinite` checks in `statistical_models.py` and recursive `_sanitize_json` + `json.dumps(..., allow_nan=False)` in `cli.py`.
3. **Duplicate `<h1>` on `/app/impact/baci`** — Caught by Playwright snapshot audit. Removed redundant inner heading under `AppShell`'s editorial serif `<h1>` so `h1Count === 1`.
4. **Pandas timezone `UserWarning` on `to_period`** — Fixed by converting UTC timestamps to tz-naive after UTC normalization in `baci_core.py`; Python suite now runs cleanly with 0 warnings.
5. **EcoSphere UI component prop mismatches (`BadgeTone`, `Alert`, `ButtonVariant`)** — Caught by `tsc --noEmit`; updated to `success`/`warning`/`error`, `Alert` `message`, and `Button` `tertiary`.

---

## 4. Known Blockers & Honest Limitations

- **`statsmodels` unavailable** in `/opt/ecosphere-py/bin/python`; exact NumPy/SciPy implementations are used and transparently reported in `/api/v1/impact/status`.
- **Feature 11 comparison engine** is not yet implemented in this repository; CSV/manual observation datasets serve as the active comparison ingestion path.
- **Real-world field data & manual authenticated browser QA** require real verified Firebase login and real field observations outside this automated container.
