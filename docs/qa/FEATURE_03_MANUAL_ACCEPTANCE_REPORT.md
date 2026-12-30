# Feature 03 — Manual & Automated Acceptance Report (`F03`)

**Feature:** Satellite Water Quality Intelligence & Land-Cover Change Detection Engine  
**Mission / Data Product:** Copernicus Sentinel-2 Level-2A (`sentinel-2-l2a`)  
**Workspace Route:** `/app/monitoring/satellite`  
**Backend Prefix:** `/api/v1/monitoring/satellite`

---

## Summary Status Flags

- **`FINAL_ACCEPTANCE_DECISION`**: **IMPLEMENTATION COMPLETE BUT LIVE VERIFICATION PARTIALLY BLOCKED**
- **`AUTOMATED_TEST_STATUS`**: **PASSED (`101/101` tests, `0` failures across 10 test suites; `tsc --noEmit` 0 errors; `npm run build` succeeded; `firestore.rules` ESLint 0 errors + `2/2` rules tests)**
- **`MANUAL_UI_TEST_STATUS`**: **PASSED (3/3 headless Chromium cycles + final desktop `1440x900` & mobile `390x844` re-verification; `0` console errors, `0` 5xx responses)**
- **`LIVE_COPERNICUS_STATUS`**: **PARTIALLY LIVE VERIFIED (`CATALOG_AVAILABLE` STAC discovery + Quicklook JPEG proxy + real OAuth2 `client_credentials` token exchange -> `PROCESSING_READY` verified live; authenticated Sentinel Hub pixel-processing GeoTIFF/index/change execution NOT executed from container because no verified Firebase ID token is available to the agent)**

---

## 1. Automated Verification Summary

1. **TypeScript Static Check (`npm run check` / `lint_applet`)**: `tsc --noEmit` exits `0` with zero errors.
2. **Production Build (`npm run build` / `compile_applet`)**: Vite client bundle compiles cleanly with zero errors.
3. **Full Test Suite (`npm test`)**: `101/101` passed (`0` failures across 10 test suites).
   - **Feature 03 Suite (`src/server/satellite/satellite.test.ts`)**:
     - `Float32` GeoTIFF packing/parsing round-trip and PNG raster generation.
     - GeoJSON AOI self-intersection (`kinks`) rejection, size guard (`0.001 km²`–`2,500 km²`), WGS84 geodesic area computation, and UTM zone EPSG detection (`EPSG:326xx`/`EPSG:327xx`).
     - Spectral index calculations (`NDVI`, `NDWI`, `MNDWI`, `NDBI`, `NDMI`) with accurate `10 m` vs `20 m` effective spatial resolutions and divide-by-zero / non-finite `NaN` guards.
     - ESA Sen2Cor SCL cloud/shadow/snow exclusion, `INSUFFICIENT_CLEAR_OBSERVATIONS` gating below minimum clear coverage, and `waterQualityDisclaimer.status === 'NOT_VALIDATED'` scientific honesty guard.
     - Two-period aligned `MEDIAN` temporal compositing and change detection separating `MASKED_EITHER_PERIOD` from valid deltas.
     - Mock Copernicus HTTP server coverage: OAuth2 client-credentials token caching + `401` forced refresh retry, `429 Retry-After` backoff handling, manual 3-hop redirect validation + SSRF IP/host blocking, RBAC `401`/`403` enforcement, SQLite cascade artifact deletion with SHA-256 checksums, async job cancel flow, and live CDSE STAC discovery test.
   - **TIFF Predictor 3 & SQLite Durability Verification**:
     - Verified DEFLATE + TIFF Predictor 3 (floating-point byte-shuffle) decoding in `decodeGeoTiff()`.
     - Verified `PRAGMA synchronous = FULL` (`2`) + `flushDurably()` passive checkpoint preserves `users` rows across DB close/reopen.
   - **Firestore Rules**: `npx eslint firestore.rules` clean, `firestore.rules.test.ts` `2/2` passed.

---

## 2. Final Master Execution — Verified Findings (2026-12-22)

### Authentication & SQLite Durability Resolution
- **Temporary diagnostic evidence (removed after resolution)**:
  - `2026-12-22T20:41:11.041Z`: `GET /api/v1/auth/me` -> `httpStatus: 200`, `outcome: "completed"` (59 ms).
  - `2026-12-22T20:47:05.711Z`: `GET /api/v1/auth/me` -> `httpStatus: 200`, `outcome: "completed"` (50 ms).
  - `2026-12-22T20:49:04.861Z`: `GET /api/v1/auth/me` -> `httpStatus: 401`, `errorCode: "UNAUTHORIZED"`, `usersCountAfter: 0`.
  - `2026-12-22T20:49:30.041Z`: `GET /api/v1/auth/me` -> `exactPathMatch: true`, `httpStatus: 200`, `errorCode: null`, `outcome: "completed"`, `contentType: "application/json"`, `responseOk: true`, `hasPrincipal: true`, `hasProfile: true`, `principalEmailVerified: true`, `hasAdminRole: true`, `usersCountAfter: 1` (67 ms).
- **Root cause of `usersCountAfter: 1` reverting to `0`**: The container runs on `overlayfs`. Previously SQLite used `PRAGMA synchronous = NORMAL` without passive checkpoints on auth/RBAC/audit/satellite writes; un-checkpointed WAL frames were lost across container restarts while `auth-me-diag.log` (using `fs.appendFileSync`) persisted.
- **Fix applied**: Switched `src/server/db.ts` to `PRAGMA synchronous = FULL`, added `flushDurably()` (`PRAGMA wal_checkpoint(PASSIVE)`), and invoked it after `users`, `user_roles`, `audit_events`, and `SatelliteRepository` writes. Removed temporary diagnostic middleware from `server.ts` and deleted `.ecosphere-data/auth-me-diag.log`. Retained user-friendly error toast in `src/app/authContext.tsx`.

### Live Copernicus Readiness & Scene Discovery Re-Verification
- `GET /api/v1/monitoring/satellite/status`: `HTTP 200`, `catalogStatus: "CATALOG_AVAILABLE"`, `processingStatus: "PROCESSING_READY"`, `oauthConfigured: true`.
- `POST /api/v1/monitoring/satellite/scenes/search` (Buriganga–Turag Basin `[90.30, 23.68, 90.44, 23.80]`):
  - Period A (`2026-10-01`..`2026-11-15`, max cloud `30%`): 5 scenes including `S2A_MSIL2A_20261113T043221_N0513_R133_T46QBM_20261113T090508` (`2026-11-13`, `0.04%` cloud).
  - Period B (`2026-11-16`..`2026-12-22`, max cloud `30%`): 5 scenes including `S2C_MSIL2A_20261221T043211_N0513_R133_T46QBM_20261221T074107` (`2026-12-21`, `7.41%` cloud) and `S2B_MSIL2A_20261216T043159_N0513_R133_T46QBM_20261216T062859` (`2026-12-16`, `0.0%` cloud).
- `GET /api/v1/monitoring/satellite/scenes/S2A_MSIL2A_20261113T043221_N0513_R133_T46QBM_20261113T090508/quicklook`: `HTTP 200`, `Content-Type: image/jpeg`, `Content-Length: 22206`, `X-Content-Type-Options: nosniff`.
- Unauthenticated processing guard: `POST /indices/analyze` -> `401`, `POST /change/analyze` -> `401`.

### Remaining External Blocker for Live Pixel Processing
- Live authenticated execution of `POST /api/v1/monitoring/satellite/preview`, `/indices/analyze`, and `/change/analyze` requires a verified Firebase ID token from a signed-in session. The container's headless Chromium (`playwright-cli`) does not share the user's Google AI Studio Preview browser session/credentials, and no service-account IAM or test-user credentials are configured. Therefore, real upstream Copernicus `FLOAT32` GeoTIFF pixel processing, live two-period raster change execution, and live-generated artifact downloads remain **NOT VERIFIED / BLOCKED** from this environment and must be executed from the signed-in Preview pane (with full RBAC and auth intact).

---

## 3. Manual Browser Verification Cycles (Headless Chromium via `playwright-cli`)

### Cycle 1 — `F03-MANUAL-01`: Live Copernicus STAC Discovery, Quicklooks & Provider Readiness
- **Viewport:** `1440x900`
- **Result:** Verified `CATALOG_AVAILABLE` + `PROCESSING_READY` live status badges, 12 genuine Sentinel-2 Level-2A acquisitions (`S2C_MSIL2A_20261221T043211_...`, `S2B_MSIL2A_20261216T043159_...`, `S2C_MSIL2A_20261211T043151_...`, etc.), tile metadata, cloud %, solar elevation, and quicklook proxy (`HTTP 200`, `image/jpeg`).

### Cycle 2 — `F03-MANUAL-02`: AOI Tools, Custom GeoJSON Import, Tabs & Client Secret Audit
- **Viewport:** `1440x900`
- **Result:** Verified preset switching, GeoJSON Polygon import with dynamic geodesic area & UTM EPSG calculation, zero client secret inputs in DOM, and disabled processing controls when no verified Firebase session is present. Fixed minor tab-strip clipping (`Saved & Exports`) by tightening tab labels (`Scenes`, `Indices & Cover`, `Temporal Change`, `Saved & Exports`).

### Cycle 3 — `F03-MANUAL-03`: Temporal Layout Re-Check, Cross-Module Links, Public Pages & Mobile Responsive Check
- **Viewports:** `1440x900` (Desktop) and `390x844` (Mobile)
- **Result:** Verified clean stacking on mobile (`390x844`), bottom nav accessibility, Help drawer documentation, cross-module links, and **0 console errors / 0 HTTP 5xx responses**.
