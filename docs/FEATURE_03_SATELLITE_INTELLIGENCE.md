# Feature 03 — Satellite Water Quality Intelligence & Land-Cover Change Detection Engine (`F03`)

## Overview

Feature 03 integrates Copernicus Sentinel-2 Level-2A Earth observation capabilities directly into EcoSphere AI (`/app/monitoring/satellite` and `/api/v1/monitoring/satellite`). It separates public, unauthenticated Copernicus STAC metadata & quicklook discovery from OAuth2-authenticated Copernicus Sentinel Hub Processing & Statistical computations, maintains strict scientific honesty around optical remote sensing limits, and persists reproducible analyses and exportable products in SQLite.

---

## Core Architecture & Operational Modes

1. **Separated Provider Readiness**:
   - **Public Scene Discovery (`CATALOG_AVAILABLE`)**: Queries `https://stac.dataspace.copernicus.eu/v1` (`collection: sentinel-2-l2a`) with `cql2-json` bounding boxes, acquisition dates, cloud-cover thresholds, and pagination tokens. No API credentials are required to search scenes or stream official quicklook previews.
   - **Authenticated Raster Processing (`PROCESSING_READY` vs `CONFIGURATION_REQUIRED`)**: Multi-band Sentinel-2 L2A `FLOAT32` GeoTIFF retrieval (`https://sh.dataspace.copernicus.eu/api/v1/process`) and interval aggregation (`https://sh.dataspace.copernicus.eu/api/v1/statistics`) require server-side OAuth2 Client Credentials (`COPERNICUS_CLIENT_ID`, `COPERNICUS_CLIENT_SECRET`). When absent, processing endpoints explicitly return `CONFIGURATION_REQUIRED` (`HTTP 424` on F03 processing endpoints, `HTTP 200` status envelope on legacy `/monitoring/satellite/analyze`) and never fabricate indices, cloud percentages, or imagery.

2. **Server-Side Security & SSRF Controls** (`src/server/satellite/copernicusClient.ts`):
   - Strictly enforces HTTPS (`https:`) and a host allowlist (`stac.dataspace.copernicus.eu`, `catalogue.dataspace.copernicus.eu`, `identity.dataspace.copernicus.eu`, `sh.dataspace.copernicus.eu`, `datahub.creodias.eu`, `zipper.creodias.eu`, `zipper.dataspace.copernicus.eu`).
   - Uses `redirect: 'manual'` across at most 3 hops, re-validating every redirect `Location` URL against the allowlist and rejecting loopback/private metadata IP ranges.
   - Verifies JPEG (`FF D8 FF`) and PNG (`89 50 4E 47`) magic bytes on quicklook downloads.
   - Never exposes `COPERNICUS_CLIENT_ID` or `COPERNICUS_CLIENT_SECRET` to clients and provides no browser secret input fields.

---

## Scientific Methodology, Indices & Honest Limitations

All spectral math lives in `src/server/satellite/spectralEngine.ts` and `src/server/satellite/changeDetectionEngine.ts`:

### 1. ESA Sen2Cor SCL Cloud & Quality Masking (`buildValidatedPixelGrid`)
- Evaluates Sentinel-2 L2A **Scene Classification Layer (`SCL`)** alongside Sentinel Hub `dataMask` and exact AOI polygon inclusion (`@turf/turf`):
  - **Excluded by default**: `0` (No Data), `1` (Saturated/Defective), `3` (Cloud Shadow), `8` (Medium Probability Cloud), `9` (High Probability Cloud), `10` (Thin Cirrus), `11` (Snow/Ice).
  - **Optional user mask toggles**: `2` (Dark Area / Cast Shadow) and `7` (Unclassified).
- **Minimum Valid Coverage Gate**: Analyses below the configurable minimum valid clear pixel coverage threshold (default `15%`) halt with `INSUFFICIENT_CLEAR_OBSERVATIONS` instead of reporting distorted averages.
- **Temporal Pairing Rule**: In two-period comparisons, any pixel masked in *either* reference or comparison period is placed in `MASKED_EITHER_PERIOD` (`classificationType: 'MASKED_EXCLUDED'`) and is never coerced to `0`.

### 2. Spectral Indices & Effective Spatial Resolutions
| Index | Formula (Sentinel-2 L2A) | Reference | Bands Used | Effective Resolution | Purpose |
|---|---|---|---|---|---|
| **NDVI** | `(B08 - B04) / (B08 + B04)` | Rouse et al. (1974) | `B08 (10m)`, `B04 (10m)` | **10 m** | Vegetation greenness & canopy vigor |
| **NDWI** | `(B03 - B08) / (B03 + B08)` | McFeeters (1996) | `B03 (10m)`, `B08 (10m)` | **10 m** | Open surface-water extent indicator |
| **MNDWI** | `(B03 - B11) / (B03 + B11)` | Xu (2006) | `B03 (10m)`, `B11 (20m)` | **20 m** | Surface water with suppressed urban/soil noise |
| **NDBI** | `(B11 - B08) / (B11 + B08)` | Zha et al. (2003) | `B11 (20m)`, `B08 (10m)` | **20 m** | Impervious built-up / dry bare surface proxy |
| **NDMI** | `(B08 - B11) / (B08 + B11)` | Gao (1996) | `B08 (10m)`, `B11 (20m)` | **20 m** | Canopy moisture & drought stress proxy |

- Divide-by-zero (`|den| < 1e-6`) and non-finite inputs safely yield `NaN` exclusion without propagating into means, quantiles, or histograms.

### 3. Surface-Water Chemistry Boundary (`NOT_VALIDATED`)
- Every single-period spectral analysis explicitly attaches `waterQualityDisclaimer.status = 'NOT_VALIDATED'`.
- Optical multispectral bands (`B02`–`B11`) indicate optical surface-water extent and turbidity/chlorophyll/suspended-matter proxies; **they cannot directly measure dissolved chemical parameters (`pH`, dissolved oxygen, `BOD`/`COD`, heavy metals, toxic organics, or microbial pathogens)** without in-situ laboratory or sonde validation.

### 4. Geodesic & UTM Projected Area Calculations (`rasterGeoUtils.ts`)
- AOIs are validated for self-intersection (`@turf/turf` kinks check) and bounded between `0.001 km²` and `2,500 km²`.
- Geodesic areas are computed on WGS84 ellipsoids (`m²`, `ha`, `km²`) alongside automatic UTM zone EPSG detection (`32601`–`32660` North / `32701`–`32760` South). Degree-squared areas are never used.

---

## SQLite Tables (`src/server/db.ts` & `satelliteRepository.ts`)

1. `satellite_scenes` — Cached Sentinel-2 L2A STAC scene metadata, MGRS tiles, SCL stats, and quicklook links.
2. `satellite_analysis_runs` — Persisted single-index and temporal change analyses with AOI GeoJSON, UTM EPSG, geodesic area, provenance, and limitation notes.
3. `satellite_change_results` — Temporal category pixel counts, geodesic areas (`m²`, `ha`, `km²`), valid-pair shares, and mean index deltas.
4. `satellite_artifacts` — Path-confined, SHA-256 checksummed exports (`PNG` overlays, `Float32 GeoTIFF` index/delta stacks, `CSV` summaries, `GeoJSON`, and `JSON` provenance reports).
5. `satellite_jobs` — Async processing job queue (`QUEUED`, `RUNNING`, `COMPLETED`, `FAILED`, `CANCELLED`).

---

## REST API (`/api/v1/monitoring/satellite`)

- `GET /status` — Catalog/processing status, OAuth readiness, supported indices, and AOI constraints.
- `POST /scenes/search` — Real Copernicus STAC scene search (`cql2-json`) with cursor pagination.
- `GET /scenes/:sceneId` — Full scene metadata and Sen2Cor SCL breakdown.
- `GET /scenes/:sceneId/quicklook` — Magic-byte verified, SSRF-allowlisted official preview proxy.
- `POST /preview` — Privileged RBAC (`researcher`, `reviewer`, `admin`). Renders `TRUE_COLOR`, `FALSE_COLOR`, index colormaps, or `SCL_MASK` PNG overlays.
- `POST /indices/analyze` — Privileged RBAC. Multi-date compositing (`SINGLE_SCENE`, `MEDIAN`, `LEAST_CLOUDY`), SCL masking, 5 spectral indices, `SPECTRAL_LAND_COVER_PROXY` table, and artifact export generation.
- `POST /change/analyze` — Privileged RBAC. Aligned Period A vs Period B delta analysis (`WATER_GAIN_CANDIDATE`, `WATER_LOSS_CANDIDATE`, `VEGETATION_GAIN_CANDIDATE`, `VEGETATION_LOSS_CANDIDATE`, `BUILT_UP_INCREASE_CANDIDATE`, `STABLE_SURFACE`, `MASKED_EITHER_PERIOD`).
- `POST /jobs`, `GET /jobs/:jobId`, `POST /jobs/:jobId/cancel` — Async job submission, polling, and cancellation.
- `GET /analyses`, `GET /analyses/:analysisId`, `DELETE /analyses/:analysisId`, `GET /analyses/:analysisId/artifacts/:artifactId` — Saved workspace listing, reopening, owner/admin deletion (with artifact cascade), and checksummed file downloads.

---

## Frontend Workspace (`/app/monitoring/satellite`)

Implemented in `src/features/satellite/SatelliteIntelligencePage.tsx` and linked from **Monitor -> Satellite**, Dashboard, and Water/Soil Monitoring pages:

- **Interactive Map**: Preset watershed selector, `Draw Box`, interactive `Polygon` vertex drawing, `Paste / Upload GeoJSON`, live Bounding Box editor, geodesic area & UTM zone telemetry, and opacity-controlled `ImageOverlay` raster previews.
- **Scene Discovery**: Cloud cover filter, date window, STAC cursor pagination (`Load more acquisitions`), full Sen2Cor SCL breakdown, and live official Quicklook viewer.
- **Spectral Indices & Cover**: Index selection (`NDVI`, `NDWI`, `MNDWI`, `NDBI`, `NDMI`), composite strategy, SCL mask controls, SVG distribution histograms, land-cover proxy breakdown, and `NOT_VALIDATED` water chemistry boundary notice.
- **Temporal Change**: Two-period date & scene selector, water index preference (`MNDWI` vs `NDWI`), change category area breakdown, solar elevation confounder warnings, and raster overlay switch (`CHANGE_MAP`, `PERIOD_A_TRUE_COLOR`, `PERIOD_B_TRUE_COLOR`).
- **Saved & Exports**: Reopen persisted runs, download `PNG`, `GeoTIFF`, `CSV`, `GeoJSON`, and `JSON` artifacts, or delete owned analyses.
