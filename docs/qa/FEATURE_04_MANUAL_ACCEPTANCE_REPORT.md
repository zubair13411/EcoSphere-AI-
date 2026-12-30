# Feature 04 — Manual & Automated Acceptance Report

**Feature:** Hydrological Watershed & Upstream Pollution Connectivity Intelligence Engine (F04)  
**Route:** `/app/monitoring/hydrology`  
**Date:** 2026-12-22  

## Summary of Verification Status

- **TypeScript (`tsc --noEmit`) & Production Build (`vite build`)**: PASS (`compile_applet` + `lint_applet`)
- **Automated Unit & Express API Integration Tests (`src/server/hydrology/hydrology.test.ts`)**: `7/7` PASS
- **Real Live AWS SRTM `.hgt.gz` Processing (3 Distinct Basins via Node verifier)**: REAL DATA PROCESSED (all 3 basins acquired real SRTM tiles, ran Priority-Flood + D8 + MFD + Strahler + watershed + connectivity + Open-Meteo GLO-90 cross-check + binary PNG/GeoTIFF/GeoJSON/CSV exports)
- **Live Server Endpoint & Auth Checks (`http://localhost:3000`)**: LIVE VERIFIED (`200` on health/status/search, `401` on protected endpoints)
- **Real Headless Browser Verification (`playwright-cli`)**: BROWSER VERIFIED (unauthenticated preview mode at `1440×900` and `390×844`: live `DEM_READY`, live `CMR Verified` tile search returning `N23E090.SRTMGL1.hgt`, all 5 tabs unclipped, single-row map toolbar, zero horizontal overflow on mobile, `0` console errors)
- **Authenticated Browser Click-Through (`F04-MANUAL-01`, `F04-MANUAL-02`, `F04-MANUAL-03`)**: **BLOCKED** — headless Chromium has no real Firebase ID token for the user's verified account, so authenticated job execution/download buttons remain properly gated in preview mode. No auth bypass or fake token was introduced.

## Live Provider Probes (`http://localhost:3000/api/v1/hydrology/status`)

- `aws-srtm-skadi`: `available: true`
- `nasa-cmr-srtmgl1`: `available: true`
- `copernicus-dem-glo30`: `available: true`
- `open-meteo-elevation`: `available: true`
- `hydrosheds`: `available: true`
- `osm-overpass-hydrography`: `available: true` (note: individual Overpass `interpreter` queries returned HTTP 502 / timeout intermittently during bulk script testing)
- `user-upload-geotiff`: `available: true`

## Real AWS SRTM Processing Metrics (3 Independent Basins)

### 1. Buriganga–Turag Basin, Dhaka (`dhaka-turag-buriganga`) — Cycle 01 Data Verification
- **SRTM Tile(s):** `N23E090` (`sha256: 28ebb4ffb1335c3b…`, `cmrReachable: true`)
- **CRS / Grid:** `EPSG:32646` (UTM 46N), `180×170`, `101.58 m` cell size, `0%` NoData
- **Elevation / Slope:** `-25.26` to `37.18 m` (mean `9.44 m`), mean slope `0.6°`, max `5.52°`
- **Conditioning:** `2,677` interior sinks detected (`9,665` raised cells) → `0` unresolved, `0` flow loops
- **D8 vs MFD Agreement:** `69.7%`
- **Open-Meteo GLO-90 Cross-Check:** `VERIFIED` — RMSE `3.39 m`, mean abs diff `2.73 m`, max `6.91 m` (`n=6`)
- **Warnings Fired:** `SURFACE_DEM_NOT_BARE_EARTH`, `NO_FIELD_VALIDATION`, `LOW_RELIEF`, `TIDAL_OR_MANAGED_WATERWAY_LIMITATION`, `URBAN_DRAINAGE_NOT_REPRESENTED`, `DEM_RESOLUTION_LIMITATION`
- **Confidence Category:** `LOW_MODEL_SUPPORT` (honest low-relief + edge flag)
- **Stream Network:** `113` reaches, `47` confluences, max Strahler order `4`, `188.118 km`, `topologyValid: true`
- **Watershed:** `129.2713 km²` (`12,927.13 ha`), perimeter `86.412 km`, relief `26.91 m`, `polygonValid: true`, raster-to-polygon diff `0.19%`, `touchesDemEdge: true`
- **Connectivity:** Forward `CONNECTED_UPSTREAM_TO_DOWNSTREAM` (`0.779 km` path vs `0.6121 km` direct, `0.43 m` drop, `0.055%` slope); Reverse `CONNECTED_DOWNSTREAM_TO_UPSTREAM`; Disconnected `NOT_CONNECTED_IN_DERIVED_NETWORK` (`16.0818 km` direct)
- **Binary Exports:** Elevation PNG `44,015 B` (`89504e47`), Conditioned DEM GeoTIFF `122,686 B` (`II:42`, sha `12b362340d88eaa8…`), Watershed GeoJSON `11,057 B` (sha `77f1d3121dd94c28…`), Stats CSV `971 B` (sha `f31f8de08dec5e4b…`)

### 2. Sitakunda–Chittagong Hill Range (`chittagong-rangamati-hills`) — Cycle 02 Data Verification
- **SRTM Tile(s):** `N22E091` (`sha256: 3b0c51588b896972…`, `cmrReachable: true`)
- **CRS / Grid:** `EPSG:32646`, `180×169`, `102.21 m`, `0%` NoData
- **Elevation / Slope:** `-1.00` to `313.41 m` (mean `40.94 m`), mean slope `3.07°`, max `38.32°`
- **Conditioning:** `2,157` sinks detected (`6,122` raised) → `0` unresolved, `0` flow loops
- **D8 vs MFD Agreement:** `70.8%`
- **Open-Meteo GLO-90 Cross-Check:** `VERIFIED` — RMSE `18.84 m`, mean abs diff `12.74 m`, max `39.76 m` (`n=6`)
- **Stream Network:** `198` reaches, `87` confluences, max Strahler order `4`, `282.651 km`, `topologyValid: true`
- **Watershed:** `120.2581 km²` (`12,025.81 ha`), perimeter `69.971 km`, relief `274.55 m`, `polygonValid: true`, diff `0.19%`, `touchesDemEdge: true`
- **Connectivity:** Forward `CONNECTED_UPSTREAM_TO_DOWNSTREAM` (`1.0295 km` path vs `0.9639 km` direct, `0.02 m` drop); Reverse `CONNECTED_DOWNSTREAM_TO_UPSTREAM`; Disconnected `NOT_CONNECTED_IN_DERIVED_NETWORK` (`20.1492 km` direct)
- **Binary Exports:** Elevation PNG `38,383 B`, Conditioned DEM GeoTIFF `121,966 B` (sha `b36bb72c6f79fde8…`), Watershed GeoJSON `8,256 B`, Stats CSV `967 B`

### 3. Santa Cruz Mountains / San Lorenzo, US (`santa-cruz-mountains-us`) — Cycle 03 Data Verification
- **SRTM Multi-Tile Mosaic:** `N37W123` + `N37W122` (`sha256: fb1b461ddff17ce6…`, `cmrReachable: true`)
- **CRS / Grid:** `EPSG:32610` (UTM 10N), `171×180`, `96.15 m`, `0%` NoData
- **Elevation / Slope:** `71.72` to `807.42 m` (mean `344.28 m`), mean slope `13.01°`, max `35.11°`
- **Conditioning:** `660` sinks detected (`1,207` raised) → `0` unresolved, `0` flow loops
- **D8 vs MFD Agreement:** `86.2%`
- **Open-Meteo GLO-90 Cross-Check:** `VERIFIED` — RMSE `38.36 m`, mean abs diff `35.33 m`, max `52.93 m` (`n=6`)
- **Stream Network:** `163` reaches, `73` confluences, max Strahler order `4`, `212.707 km`, `topologyValid: true`
- **Watershed:** `214.6157 km²` (`21,461.57 ha`), perimeter `77.109 km`, relief `732.63 m`, mean slope `13.91°`, `polygonValid: true`, diff `0%`, `touchesDemEdge: true`
- **Connectivity:** Forward `CONNECTED_UPSTREAM_TO_DOWNSTREAM` (`0.8496 km` path vs `0.6093 km` direct, `5.22 m` drop, `0.614%` slope); Reverse `CONNECTED_DOWNSTREAM_TO_UPSTREAM`; Disconnected `NOT_CONNECTED_IN_DERIVED_NETWORK` (`18.4991 km` direct)
- **Binary Exports:** Elevation PNG `50,044 B`, Conditioned DEM GeoTIFF `123,406 B` (sha `069726f2021bc011…`), Watershed GeoJSON `9,141 B`, Stats CSV `982 B`

## Visual Defects Found & Fixed During Browser Critique

1. **Defect:** At `1440×900`, the 5th workbench tab (`Exports`) slightly clipped past the right edge of the 6-column panel, and `Target B` wrapped onto a second row in the map toolbar.
   - **Fix:** Shortened map tool labels (`Pan`, `Box`, `Outlet`, `Source`, `Target`) and tab labels (`DEM`, `Terrain`, `Watersheds`, `Connectivity`, `Exports`).
   - **Re-verification:** Confirmed via `playwright-cli` DOM measurement (`scrollW: 496, clientW: 496, clipped: false`) and fresh screenshot `.playwright-cli/f04-hydrology-desktop-polished.png`.

## Screenshots Captured

- `.playwright-cli/f04-desktop-overview.png` (auth gate redirect check)
- `.playwright-cli/f04-hydrology-desktop.png` (initial 1440×900 workbench)
- `.playwright-cli/f04-hydrology-srtm-live.png` (live NASA CMR `N23E090.SRTMGL1.hgt` search)
- `.playwright-cli/f04-hydrology-connectivity-tab.png` (Connectivity tab)
- `.playwright-cli/f04-hydrology-mobile.png` (`390×844`, zero horizontal overflow)
- `.playwright-cli/f04-hydrology-desktop-polished.png` (post-fix unclipped tabs + single-row toolbar + live Dhaka Leaflet map)

## Defect Found & Fixed During Automated Integration Testing

- **Bug:** `HydrologyRepository.saveAnalysisRun()` previously used `INSERT OR REPLACE INTO hydrology_analysis_runs`. With SQLite `PRAGMA foreign_keys = ON` and `ON DELETE CASCADE` on child tables, updating an analysis record after storing artifacts cascade-deleted all `hydrology_artifacts` rows.
- **Fix:** Replaced with `INSERT ... ON CONFLICT(id) DO UPDATE SET ...` and passed `analysisRunId` atomically in the job completion update. Verified via `src/server/hydrology/hydrology.test.ts` (`7/7` pass).

## Remaining External Blockers

- Authenticated browser cycles `F04-MANUAL-01`, `F04-MANUAL-02`, and `F04-MANUAL-03` require interactive sign-in with a verified Firebase account inside the user's browser session (headless Chromium has no Firebase ID token).
- Public Overpass API (`overpass-api.de`) experiences intermittent HTTP 502 / timeout responses under burst load; OSM overlays are optional reference layers and degrade gracefully without affecting DEM-based hydrology.
