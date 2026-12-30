# Feature 05 — Manual & Automated Acceptance Report

**Feature:** Scientific Water Quality QA/QC, Calibration, Uncertainty & Spatial Watershed Linkage Engine (F05)  
**Route:** `/app/science/measurements`  
**API Prefix:** `/api/v1/science/measurements`  
**Date:** 2026-12-23  

## Summary of Verification Status

- **TypeScript (`tsc --noEmit`) & Production Build (`vite build`)**: PASS (`compile_applet` + `lint_applet`)
- **Automated Unit & Express API Integration Tests (`src/server/science/science.test.ts`)**: `7/7` PASS (`115/115` total suite pass across F01–F05)
- **Live Server Endpoint Check (`http://localhost:3000/api/v1/science/measurements/status`)**: LIVE VERIFIED (`200 OK`, 5 canonical parameters returned, protected endpoints enforce `401`/`403`)
- **Real Headless Browser Verification (`playwright-cli`)**: BROWSER VERIFIED at `1440×900` and `390×844` across all 6 workspace tabs (`Registry`, `New Measurement`, `QA/QC Lab`, `Instruments & Calibrations`, `Import & Exports`, `Parameters & Audit`), zero console errors, zero mobile horizontal overflow.
- **Authenticated Interactive Browser Sign-In (`F05-MANUAL-01..03`)**: **BLOCKED** — headless Chromium has no live Firebase ID token for the verified account (`hossainzubair000@gmail.com`), so write controls (`Submit & Run QA/QC`, `Register Instrument`, `Record Immutable Calibration`, `Save Threshold Version`, CSV import/export actions) remain properly gated in unverified preview mode. All authenticated backend workflows, RBAC, IDOR isolation, calibration immutability, GUM uncertainty propagation, F04 polygon intersection, transactional CSV import/idempotency, and SHA-256 export downloads were verified in `science.test.ts` against Express + SQLite.

## Verified Scientific & Security Invariants

1. **Canonical Normalization & Preservation**: Converts `DO` (`g/L`, `µg/L`, `ppm` -> `mg/L`), `EC` (`mS/cm`, `dS/m`, `S/m` -> `µS/cm`), `WATER_TEMPERATURE` (`°F`, `K` -> `°C`), and `TURBIDITY` (`FNU`/`FTU`/`FAU` -> `NTU` with optical convention warning) while preserving `originalValue` and `originalUnit` verbatim.
2. **ISO 8601 & Timezone Rigor**: Supports explicit offsets (including `+06:00` BST) and two-pass DST-aware IANA conversion; rejects impossible calendar dates (e.g., `2026-02-30`); flags missing timezones (`timezoneKnown = false`) without silent shifting.
3. **F04 Hydrological Linkage**: Uses Turf `booleanPointInPolygon` against `hydrology_watersheds` (`CONFIRMED_INTERSECTION`) vs `hydrology_analysis_runs` bounding boxes (`APPROXIMATE_BBOX`) vs `NONE`.
4. **Calibration Traceability**: Evaluates historical `measuredAt` against immutable `calibration_records` (`VALID`, `EXPIRING_SOON`, `EXPIRED`, `OUT_OF_TOLERANCE`, `NOT_CALIBRATED`).
5. **GUM Uncertainty & Replicate Statistics**: Computes `u_c` and `U = k * u_c` (supporting covariance cross-terms), refuses to fabricate missing components (`UNCERTAINTY_MISSING`), distinguishes sample SD (`n-1`) vs population SD (`n`), computes 95% Student's `t` CI, and scientifically omits CV% on logarithmic `PH` and interval `°C` scales.
6. **Transactional CSV Import & SHA-256 Exports**: Enforces RFC 4180 parsing, idempotent SQLite transaction commits, formula-injection CSV guarding, valid `%PDF-1.4` lab report generation, GeoJSON/JSON/CSV outputs, and SHA-256 digests verified on download.
