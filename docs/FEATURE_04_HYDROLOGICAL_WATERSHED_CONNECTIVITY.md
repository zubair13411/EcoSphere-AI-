# Feature 04 — Hydrological Watershed & Upstream Pollution Connectivity Intelligence Engine

## Overview

EcoSphere AI Feature 04 (F04) adds a production-oriented, pure-TypeScript hydrological terrain analysis workspace at **`/app/monitoring/hydrology`** backed by real open elevation datasets, deterministic terrain routing, watershed delineation, directed upstream–downstream connectivity analysis, persisted async jobs, and SHA-256-verified scientific exports.

No external GIS binaries (GDAL, GRASS, WhiteboxTools, Docker) are required; all numerical raster operations run identically in development and production on Node.js (`v22.x`).

## Architecture & Modules

| Module | Purpose |
| --- | --- |
| `src/server/hydrology/hydrologyTypes.ts` | Canonical F04 TypeScript contracts, enums, role quotas, study presets, and scientific disclaimers |
| `src/server/hydrology/terrainEngine.ts` | AOI validation/buffering/UTM selection, Priority-Flood depression filling + epsilon flat resolution, Horn 3×3 slope/hillshade, D8 flow direction/accumulation (Kahn topological sort), Freeman MFD sensitivity comparison, Bangladesh low-relief/tidal warning logic, PNG & Float32 GeoTIFF renderers |
| `src/server/hydrology/watershedEngine.ts` | Stream network extraction with Strahler ordering & topology checks, strict pour-point outlet snapping, reverse-flow BFS watershed delineation, boundary polygon vectorization (`@turf/turf` kinks validation), sub-watershed comparison, directed upstream–downstream & multi-source connectivity, explainable qualitative confidence rubric, CSV export builder |
| `src/server/hydrology/demProviders.ts` | SSRF-hardened HTTPS client (`ALLOWED_HOSTS` + manual 3-hop redirect guard), AWS SRTM 1-Arc-Sec `.hgt.gz` acquisition/caching/multi-tile bilinear mosaic, NASA CMR SRTMGL1 catalog search, Copernicus DEM GLO-30 probe, Open-Meteo Elevation (GLO-90) RMSE cross-check, HydroSHEDS honest probe, optional OSM Overpass waterways overlay (`ODbL`), and strict binary GeoTIFF upload validator |
| `src/server/hydrology/hydrologyRepository.ts` | SQLite persistence for 11 `hydrology_*` tables with path-confined blob storage, SHA-256 checksums, `ON CONFLICT` upserts (preserving foreign-key cascade safety), and durable WAL flushes |
| `src/server/hydrology/hydrologyRouter.ts` | Express v1 API mounted at `/api/v1/hydrology` with rate limiting, verified Firebase Auth middleware, role quotas, owner isolation, async persisted jobs, cancellation, exports, provenance, and canonical device/report site integration |
| `src/features/hydrology/hydrologyService.ts` | Typed frontend API client, authenticated blob downloader, and base64 file helper |
| `src/features/hydrology/HydrologyIntelligencePage.tsx` | Responsive 5-tab workbench (`DEM`, `Terrain`, `Watersheds`, `Connectivity`, `Exports`), interactive Leaflet map, raster overlay opacity control, Strahler-weighted streams, OSM reference toggle, 7-step guided workflow strip, and honest preview-mode auth guard |

## Data Providers & Transparency

1. **NASA SRTM 1-Arc-Second Global (AWS Open Data Skadi)** — Primary DEM (~30 m, anonymous HTTPS `.hgt.gz`, cached locally).
2. **NASA Earthdata CMR (`SRTMGL1 V003`)** — Metadata catalog verification (public search; LPCLOUD direct download requires Earthdata Login).
3. **Copernicus DEM GLO-30 (AWS Open Data COG)** — Secondary 30 m global DSM readiness probe.
4. **Open-Meteo Elevation API** — Independent point-elevation cross-check backed by Copernicus DEM GLO-90 (~90 m).
5. **HydroSHEDS v1 Regional Archives** — Probed honestly as continental archive reference (not on-demand 30 m tiles).
6. **OpenStreetMap Waterways (Overpass API, `ODbL`)** — Optional dashed visual reference overlay; never merged into DEM pixels.
7. **User-Uploaded GeoTIFF DEM** — Authenticated single-band binary TIFF upload with signature, dimension, band-count, CRS/extent, size-quota, and optional feet→meters conversion checks.

## Database Schema

Auto-migrated in `src/server/db.ts` (`PRAGMA foreign_keys = ON`, `journal_mode = WAL`, `synchronous = FULL`):
- `hydrology_dem_sources`
- `hydrology_dem_artifacts`
- `hydrology_analysis_runs`
- `hydrology_terrain_products`
- `hydrology_stream_networks`
- `hydrology_watersheds`
- `hydrology_connectivity_results`
- `hydrology_jobs`
- `hydrology_job_events`
- `hydrology_artifacts`
- `hydrology_analysis_audit`

## Security & Role Quotas

- Protected endpoints enforce verified Firebase ID tokens (`authenticate` + `requireVerifiedEmail`).
- Unauthenticated protected requests return HTTP `401`; unverified emails return HTTP `403`.
- Cross-user reads/deletes are blocked with HTTP `403` (owner or `admin`/`reviewer` read; owner or `admin` delete).
- `member`: up to `180 km²` AOI, `4 km` buffer, `180 px` max dim, `8 MB` upload, `2` active jobs (no multi-source batch / MFD).
- `researcher`: up to `900 km²` AOI, `8 km` buffer, `320 px` max dim, `24 MB` upload, `4` active jobs (multi-source batch + MFD enabled).
- `reviewer`: up to `400 km²` AOI, `6 km` buffer, `240 px` max dim, `12 MB` upload, `2` active jobs (multi-source batch + MFD enabled).
- `admin`: up to `1,600 km²` AOI, `12 km` buffer, `360 px` max dim, `32 MB` upload, `6` active jobs.
- Artifact downloads set `X-Content-Type-Options: nosniff`, `Content-Disposition: attachment`, `ETag: "<sha256>"`, and `Cache-Control: private, max-age=300`.
- Outbound provider calls enforce HTTPS, explicit host allowlists, manual 3-hop redirect checks, and private/loopback IP blocking.

## Scientific Limitations & Disclaimers

- **Topographic connectivity only**: outputs represent DEM-derived surface routing, not field-validated hydraulic simulations, real-time discharge forecasts, chemical transport models, or confirmed pollution source attributions.
- **Bangladesh low-relief/tidal caveats**: flat deltaic basins automatically emit `LOW_RELIEF`, `TIDAL_OR_MANAGED_WATERWAY_LIMITATION`, and `URBAN_DRAINAGE_NOT_REPRESENTED` warnings.
- **Surface DEM limitation**: SRTM/Copernicus DSM elevations include canopy and dense urban roofs rather than bare-earth channel beds.
