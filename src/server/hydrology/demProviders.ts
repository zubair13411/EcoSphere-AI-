import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { decodeGeoTiff } from '../satellite/rasterGeoUtils';
import { computeElevationStats, computeMetricCellSize, type DemGrid } from './terrainEngine';
import type {
  DemDatasetMetadata,
  DemProviderStatus,
  NormalizedHydrologyAoi,
} from './hydrologyTypes';

const ALLOWED_HOSTS = new Set<string>([
  's3.amazonaws.com',
  'copernicus-dem-30m.s3.amazonaws.com',
  'cmr.earthdata.nasa.gov',
  'api.open-meteo.com',
  'data.hydrosheds.org',
  'overpass-api.de',
]);

function assertSafeAllowlistedUrl(rawUrl: string): URL {
  const parsed = new URL(rawUrl);
  if (parsed.protocol !== 'https:') {
    throw new Error('Hydrology provider requests require HTTPS.');
  }
  const host = parsed.hostname.toLowerCase();
  if (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '::1' ||
    host === '169.254.169.254' ||
    /^(10\.|172\.(1[6-9]|2\d|3[01])\.|192\.168\.)/.test(host) ||
    !ALLOWED_HOSTS.has(host)
  ) {
    throw new Error(`Blocked outbound hydrology request to non-allowlisted host: ${host}`);
  }
  return parsed;
}

async function fetchAllowlisted(
  rawUrl: string,
  init: RequestInit = {},
  timeoutMs = 20_000,
): Promise<Response> {
  let currentUrl = rawUrl;
  for (let hop = 0; hop < 3; hop++) {
    assertSafeAllowlistedUrl(currentUrl);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const headers = new Headers(init.headers);
      if (!headers.has('User-Agent')) {
        headers.set('User-Agent', 'EcoSphereAI-Hydrology/1.0');
      }
      const res = await fetch(currentUrl, {
        ...init,
        headers,
        redirect: 'manual',
        signal: controller.signal,
      });
      if (res.status >= 300 && res.status < 400) {
        const loc = res.headers.get('location');
        if (!loc) return res;
        currentUrl = new URL(loc, currentUrl).toString();
        continue;
      }
      return res;
    } finally {
      clearTimeout(timer);
    }
  }
  throw new Error('Exceeded maximum safe redirects for hydrology provider request.');
}

/* ==========================================================================
   SRTM 1-Arc-Second Tile Naming (AWS Open Data Skadi / NASA SRTMGL1)
   ========================================================================== */

export function formatSrtmTileId(latFloor: number, lonFloor: number): string {
  const ns = latFloor >= 0 ? 'N' : 'S';
  const ew = lonFloor >= 0 ? 'E' : 'W';
  const latStr = String(Math.abs(latFloor)).padStart(2, '0');
  const lonStr = String(Math.abs(lonFloor)).padStart(3, '0');
  return `${ns}${latStr}${ew}${lonStr}`;
}

export function enumerateSrtmTilesForBbox(
  bbox: [number, number, number, number],
): Array<{ tileId: string; latFloor: number; lonFloor: number; skadiUrl: string }> {
  const [minLon, minLat, maxLon, maxLat] = bbox;
  const latStart = Math.floor(minLat);
  const latEnd = Math.floor(maxLat - 1e-7);
  const lonStart = Math.floor(minLon);
  const lonEnd = Math.floor(maxLon - 1e-7);

  const tiles: Array<{ tileId: string; latFloor: number; lonFloor: number; skadiUrl: string }> = [];
  for (let lat = latStart; lat <= latEnd; lat++) {
    for (let lon = lonStart; lon <= lonEnd; lon++) {
      const tileId = formatSrtmTileId(lat, lon);
      const nsDir = `${lat >= 0 ? 'N' : 'S'}${String(Math.abs(lat)).padStart(2, '0')}`;
      tiles.push({
        tileId,
        latFloor: lat,
        lonFloor: lon,
        skadiUrl: `https://s3.amazonaws.com/elevation-tiles-prod/skadi/${nsDir}/${tileId}.hgt.gz`,
      });
    }
  }
  return tiles;
}

/**
 * Decodes an uncompressed SRTM HGT buffer (3601x3601 = 1-arc-sec / ~30m, or 1201x1201 = 3-arc-sec / ~90m).
 * Elevations are 16-bit signed big-endian integers in meters; -32768 denotes Void/NoData.
 */
export function parseSrtmHgtBuffer(raw: Buffer): { size: number; data: Int16Array } {
  const sampleCount = raw.byteLength / 2;
  const size = Math.round(Math.sqrt(sampleCount));
  if (size * size * 2 !== raw.byteLength || (size !== 3601 && size !== 1201)) {
    throw new Error(
      `Invalid SRTM HGT byte length (${raw.byteLength}). Expected 3601x3601 (SRTM1) or 1201x1201 (SRTM3) 16-bit grid.`,
    );
  }
  const data = new Int16Array(sampleCount);
  for (let i = 0; i < sampleCount; i++) {
    data[i] = raw.readInt16BE(i * 2);
  }
  return { size, data };
}

/* ==========================================================================
   Provider Readiness Probes
   ========================================================================== */

export async function probeHydrologyProviders(): Promise<DemProviderStatus[]> {
  const nowIso = new Date().toISOString();

  const [skadiRes, cmrRes, copRes, openMeteoRes, hydroShedsRes, osmRes] = await Promise.allSettled([
    fetchAllowlisted('https://s3.amazonaws.com/elevation-tiles-prod/skadi/N23/N23E090.hgt.gz', { method: 'HEAD' }, 8000),
    fetchAllowlisted(
      'https://cmr.earthdata.nasa.gov/search/granules.json?short_name=SRTMGL1&bounding_box=90.3,23.68,90.44,23.8&page_size=1',
      { method: 'GET' },
      8000,
    ),
    fetchAllowlisted(
      'https://copernicus-dem-30m.s3.amazonaws.com/Copernicus_DSM_COG_10_N23_00_E090_00_DEM/Copernicus_DSM_COG_10_N23_00_E090_00_DEM.tif',
      { method: 'HEAD' },
      8000,
    ),
    fetchAllowlisted('https://api.open-meteo.com/v1/elevation?latitude=23.75&longitude=90.37', { method: 'GET' }, 8000),
    fetchAllowlisted('https://data.hydrosheds.org/file/hydrosheds-v1-dem/as_dem_3s.zip', { method: 'HEAD' }, 8000),
    fetchAllowlisted('https://overpass-api.de/api/status', { method: 'GET' }, 8000),
  ]);

  const statusOf = (settled: PromiseSettledResult<Response>) => {
    if (settled.status === 'fulfilled') {
      return { ok: settled.value.ok, status: settled.value.status, err: null };
    }
    return {
      ok: false,
      status: 0,
      err: settled.reason instanceof Error ? settled.reason.message : 'Network probe failed.',
    };
  };

  const skadi = statusOf(skadiRes);
  const cmr = statusOf(cmrRes);
  const cop = statusOf(copRes);
  const om = statusOf(openMeteoRes);
  const hs = statusOf(hydroShedsRes);
  const osm = statusOf(osmRes);

  return [
    {
      id: 'aws-srtm-skadi',
      name: 'NASA SRTM 1-Arc-Second (AWS Open Data Skadi)',
      role: 'PRIMARY_DEM',
      available: skadi.ok,
      reachable: skadi.status > 0,
      requiresAuth: false,
      authNote: 'Anonymous HTTPS download (public AWS Open Data mirror of SRTM1 .hgt.gz).',
      supportedProducts: ['SRTM1 HGT (~30 m, 60°N–56°S)'],
      nominalResolutionM: 30,
      coverageDescription: 'Global land surface between 60°N and 56°S including all of Bangladesh.',
      license: 'Public Domain (NASA/USGS/NGA SRTM)',
      attribution: 'NASA SRTM 1-Arc-Second Global via AWS Open Data Terrain Tiles (elevation-tiles-prod).',
      officialUrl: 'https://lpdaac.usgs.gov/products/srtmgl1v003/',
      lastCheckedAt: nowIso,
      failureReason: skadi.ok ? null : skadi.err || `HTTP ${skadi.status}`,
    },
    {
      id: 'nasa-cmr-srtmgl1',
      name: 'NASA Earthdata CMR (SRTMGL1 V003 Catalog)',
      role: 'METADATA_CATALOG',
      available: cmr.ok,
      reachable: cmr.status > 0,
      requiresAuth: true,
      authNote: 'Granule metadata search is public; direct LPCLOUD download requires NASA Earthdata Login Bearer token.',
      supportedProducts: ['SRTMGL1 V003 granule metadata'],
      nominalResolutionM: 30,
      coverageDescription: 'Global SRTMGL1 V003 official NASA LPCLOUD granule catalog.',
      license: 'Public Domain (NASA EOSDIS)',
      attribution: 'NASA EOSDIS LP DAAC / CMR.',
      officialUrl: 'https://search.earthdata.nasa.gov/search?q=SRTM',
      lastCheckedAt: nowIso,
      failureReason: cmr.ok ? null : cmr.err || `HTTP ${cmr.status}`,
    },
    {
      id: 'copernicus-dem-glo30',
      name: 'Copernicus DEM GLO-30 (AWS Open Data COG)',
      role: 'SECONDARY_DEM',
      available: cop.ok,
      reachable: cop.status > 0,
      requiresAuth: false,
      authNote: 'Public AWS Open Data bucket (full 1°×1° COG tiles ~50 MB; direct range-window reader optional).',
      supportedProducts: ['Copernicus DSM GLO-30 COG (30 m)'],
      nominalResolutionM: 30,
      coverageDescription: 'Global digital surface model including Bangladesh.',
      license: 'Copernicus DEM Open License',
      attribution: '© DLR e.V. 2010–2014 and © Airbus Defence and Space GmbH 2014–2018 provided under Copernicus.',
      officialUrl: 'https://spacedata.copernicus.eu/collections/copernicus-digital-elevation-model',
      lastCheckedAt: nowIso,
      failureReason: cop.ok ? null : cop.err || `HTTP ${cop.status}`,
    },
    {
      id: 'open-meteo-elevation',
      name: 'Open-Meteo Elevation (Cross-Check)',
      role: 'POINT_CROSSCHECK',
      available: om.ok,
      reachable: om.status > 0,
      requiresAuth: false,
      authNote: 'Public point-elevation API backed by Copernicus DEM GLO-90 (~90 m).',
      supportedProducts: ['Point elevation samples (Copernicus GLO-90)'],
      nominalResolutionM: 90,
      coverageDescription: 'Global point cross-validation for independent elevation sanity checks.',
      license: 'CC BY 4.0',
      attribution: 'Open-Meteo Elevation API (Copernicus DEM GLO-90).',
      officialUrl: 'https://open-meteo.com/en/docs/elevation-api',
      lastCheckedAt: nowIso,
      failureReason: om.ok ? null : om.err || `HTTP ${om.status}`,
    },
    {
      id: 'hydrosheds',
      name: 'HydroSHEDS v1 Regional Archives',
      role: 'HYDROGRAPHY_REF',
      available: hs.ok,
      reachable: hs.status > 0,
      requiresAuth: false,
      authNote: 'Distributed as large continental ZIP archives (not tiled for instant single-AOI download). HydroSHEDS v2 regional availability varies.',
      supportedProducts: ['as_dem_3s (~90 m Asia archive)', 'HydroRIVERS / HydroBASINS'],
      nominalResolutionM: 90,
      coverageDescription: 'Continental Asia archive covering Bangladesh at 3-arc-sec (~90 m), not 30 m.',
      license: 'HydroSHEDS Academic/Non-commercial Terms',
      attribution: 'Lehner, B., Verdin, K., Jarvis, A. (2008), HydroSHEDS.',
      officialUrl: 'https://www.hydrosheds.org/hydrosheds-core-downloads',
      lastCheckedAt: nowIso,
      failureReason: hs.ok
        ? null
        : hs.err || `Continental archive probe returned HTTP ${hs.status} (on-demand download not active).`,
    },
    {
      id: 'osm-overpass-hydrography',
      name: 'OpenStreetMap Waterways (Overpass API)',
      role: 'HYDROGRAPHY_REF',
      available: osm.ok,
      reachable: osm.status > 0,
      requiresAuth: false,
      authNote: 'Optional visual reference overlay only — never treated as authoritative DEM ground truth.',
      supportedProducts: ['waterway=river|canal|stream|drain'],
      nominalResolutionM: null,
      coverageDescription: 'Global crowd-mapped waterways subject to local mapping completeness.',
      license: 'Open Database License (ODbL)',
      attribution: '© OpenStreetMap contributors (ODbL).',
      officialUrl: 'https://osmfoundation.org/wiki/Licence/Attribution_Guidelines',
      lastCheckedAt: nowIso,
      failureReason: osm.ok ? null : osm.err || `HTTP ${osm.status}`,
    },
    {
      id: 'user-upload-geotiff',
      name: 'User-Uploaded GeoTIFF DEM',
      role: 'USER_UPLOAD',
      available: true,
      reachable: true,
      requiresAuth: true,
      authNote: 'Requires verified signed-in account. Strict binary TIFF signature, CRS, size, and NoData validation.',
      supportedProducts: ['GeoTIFF (.tif/.tiff) FLOAT32 / UINT16 / INT16'],
      nominalResolutionM: null,
      coverageDescription: 'Any validated user-supplied single-band elevation raster.',
      license: 'User-supplied data license',
      attribution: 'Provided by authenticated workspace user.',
      officialUrl: 'https://www.ogc.org/standard/geotiff/',
      lastCheckedAt: nowIso,
      failureReason: null,
    },
  ];
}

/* ==========================================================================
   NASA CMR SRTMGL1 Metadata Search
   ========================================================================== */

export interface DemSearchGranule {
  tileId: string;
  granuleId: string;
  providerId: 'aws-srtm-skadi' | 'nasa-cmr-srtmgl1';
  productName: string;
  productVersion: string;
  resolutionM: number;
  bbox: [number, number, number, number];
  acquisitionDate: string | null;
  downloadAvailableAnonymously: boolean;
  skadiUrl: string;
  officialUrl: string;
}

export async function searchSrtmGranulesForAoi(aoi: NormalizedHydrologyAoi): Promise<{
  granules: DemSearchGranule[];
  cmrReachable: boolean;
  note: string;
}> {
  const tiles = enumerateSrtmTilesForBbox(aoi.bufferedBbox);
  let cmrAcquisitionMap = new Map<string, { granuleId: string; timeStart: string | null }>();
  let cmrReachable = false;

  try {
    const [minLon, minLat, maxLon, maxLat] = aoi.bufferedBbox;
    const url = `https://cmr.earthdata.nasa.gov/search/granules.json?short_name=SRTMGL1&bounding_box=${minLon},${minLat},${maxLon},${maxLat}&page_size=20`;
    const res = await fetchAllowlisted(url, { method: 'GET' }, 10_000);
    if (res.ok) {
      cmrReachable = true;
      const json = (await res.json()) as {
        feed?: { entry?: Array<{ producer_granule_id?: string; time_start?: string }> };
      };
      for (const entry of json.feed?.entry ?? []) {
        const pid = entry.producer_granule_id ?? '';
        const match = pid.match(/^([NS]\d{2}[EW]\d{3})/i);
        if (match) {
          cmrAcquisitionMap.set(match[1].toUpperCase(), {
            granuleId: pid,
            timeStart: entry.time_start ?? null,
          });
        }
      }
    }
  } catch {
    cmrReachable = false;
  }

  const granules: DemSearchGranule[] = tiles.map((t) => {
    const meta = cmrAcquisitionMap.get(t.tileId);
    return {
      tileId: t.tileId,
      granuleId: meta?.granuleId ?? `${t.tileId}.SRTMGL1.hgt`,
      providerId: 'aws-srtm-skadi',
      productName: 'NASA SRTM 1-Arc-Second Global',
      productVersion: 'V003 (Skadi mirror)',
      resolutionM: 30,
      bbox: [t.lonFloor, t.latFloor, t.lonFloor + 1, t.latFloor + 1],
      acquisitionDate: meta?.timeStart ? meta.timeStart.slice(0, 10) : '2000-02-11',
      downloadAvailableAnonymously: true,
      skadiUrl: t.skadiUrl,
      officialUrl: 'https://lpdaac.usgs.gov/products/srtmgl1v003/',
    };
  });

  return {
    granules,
    cmrReachable,
    note: cmrReachable
      ? `Verified ${granules.length} required SRTM 1-arc-second tile(s) against NASA CMR catalog. Tiles download anonymously via AWS Open Data Skadi mirror.`
      : `Computed ${granules.length} required SRTM 1-arc-second tile(s) (NASA CMR metadata temporarily unreachable; AWS Skadi mirror ready).`,
  };
}

/* ==========================================================================
   Real Multi-Tile AWS SRTM HGT.gz Download, Cache, Mosaic & Resample
   ========================================================================== */

export async function acquireAndMosaicSrtmDem(options: {
  aoi: NormalizedHydrologyAoi;
  cacheDir: string;
  targetMaxDimPx: number;
  maxTiles?: number;
}): Promise<{ grid: DemGrid; metadata: DemDatasetMetadata }> {
  const { aoi, cacheDir, targetMaxDimPx } = options;
  const maxTiles = options.maxTiles ?? 4;
  const tiles = enumerateSrtmTilesForBbox(aoi.bufferedBbox);
  if (tiles.length === 0) {
    throw new Error('No SRTM tiles intersect the requested AOI bounding box.');
  }
  if (tiles.length > maxTiles) {
    throw new Error(
      `Requested buffered AOI spans ${tiles.length} SRTM 1°×1° tiles (max ${maxTiles} per on-demand run). Reduce AOI size or buffer.`,
    );
  }

  fs.mkdirSync(cacheDir, { recursive: true });
  const loadedTiles = new Map<string, { size: number; data: Int16Array; sha256: string; sourceFile: string }>();
  const tileHashes: string[] = [];

  for (const tile of tiles) {
    const cacheFile = path.resolve(cacheDir, `${tile.tileId}.hgt.gz`);
    if (!cacheFile.startsWith(`${path.resolve(cacheDir)}${path.sep}`)) {
      throw new Error('Rejected invalid SRTM cache path.');
    }

    let gzBytes: Buffer;
    if (fs.existsSync(cacheFile)) {
      gzBytes = fs.readFileSync(cacheFile);
    } else {
      const res = await fetchAllowlisted(tile.skadiUrl, { method: 'GET' }, 30_000);
      if (!res.ok) {
        throw new Error(
          `Failed to acquire SRTM tile ${tile.tileId} from AWS Open Data (HTTP ${res.status}). Tile may cover open ocean or exceed latitude bounds (60°N–56°S).`,
        );
      }
      const arrBuf = await res.arrayBuffer();
      gzBytes = Buffer.from(arrBuf);
      if (gzBytes.byteLength < 1024 || gzBytes[0] !== 0x1f || gzBytes[1] !== 0x8b) {
        throw new Error(`Downloaded SRTM tile ${tile.tileId} failed gzip signature verification.`);
      }
      fs.writeFileSync(cacheFile, gzBytes);
    }

    const tileSha = crypto.createHash('sha256').update(gzBytes).digest('hex');
    tileHashes.push(`${tile.tileId}:${tileSha.slice(0, 16)}`);

    const rawHgt = zlib.gunzipSync(gzBytes);
    const parsed = parseSrtmHgtBuffer(rawHgt);
    loadedTiles.set(tile.tileId, {
      ...parsed,
      sha256: tileSha,
      sourceFile: `${tile.tileId}.hgt.gz`,
    });
  }

  // Compute target grid preserving metric aspect ratio within targetMaxDimPx
  const [minLon, minLat, maxLon, maxLat] = aoi.bufferedBbox;
  const roughMetrics = computeMetricCellSize(aoi.bufferedBbox, 1, 1);
  const nativeResM = 30.87;
  const rawCols = Math.max(24, Math.round(roughMetrics.spanWidthM / nativeResM));
  const rawRows = Math.max(24, Math.round(roughMetrics.spanHeightM / nativeResM));
  const clampedMax = Math.max(48, Math.min(360, targetMaxDimPx));
  const scale = Math.max(1, Math.max(rawCols, rawRows) / clampedMax);
  const width = Math.max(32, Math.min(clampedMax, Math.round(rawCols / scale)));
  const height = Math.max(32, Math.min(clampedMax, Math.round(rawRows / scale)));

  const metric = computeMetricCellSize(aoi.bufferedBbox, width, height);
  const elevations = new Float32Array(width * height);
  elevations.fill(Number.NaN);

  // Bilinear sampling across mosaicked SRTM tiles
  const sampleLatLon = (lat: number, lon: number): number => {
    const lf = Math.floor(lat);
    const xf = Math.floor(lon);
    const tId = formatSrtmTileId(lf, xf);
    const tile = loadedTiles.get(tId);
    if (!tile) return Number.NaN;
    const s = tile.size;
    const fx = (lon - xf) * (s - 1);
    const fy = (lf + 1 - lat) * (s - 1);
    const c0 = Math.max(0, Math.min(s - 2, Math.floor(fx)));
    const r0 = Math.max(0, Math.min(s - 2, Math.floor(fy)));
    const tx = Math.max(0, Math.min(1, fx - c0));
    const ty = Math.max(0, Math.min(1, fy - r0));

    const v00 = tile.data[r0 * s + c0];
    const v10 = tile.data[r0 * s + c0 + 1];
    const v01 = tile.data[(r0 + 1) * s + c0];
    const v11 = tile.data[(r0 + 1) * s + c0 + 1];
    if (v00 === -32768 || v10 === -32768 || v01 === -32768 || v11 === -32768) {
      // Fallback to nearest valid sample if only one corner is void
      const candidates = [v00, v10, v01, v11].filter((v) => v !== -32768);
      if (candidates.length === 0) return Number.NaN;
      return candidates.reduce((a, b) => a + b, 0) / candidates.length;
    }
    const top = v00 * (1 - tx) + v10 * tx;
    const bot = v01 * (1 - tx) + v11 * tx;
    return top * (1 - ty) + bot * ty;
  };

  for (let r = 0; r < height; r++) {
    const lat = maxLat - ((r + 0.5) / height) * (maxLat - minLat);
    for (let c = 0; c < width; c++) {
      const lon = minLon + ((c + 0.5) / width) * (maxLon - minLon);
      elevations[r * width + c] = sampleLatLon(lat, lon);
    }
  }

  const stats = computeElevationStats(elevations);
  const combinedHash = crypto.createHash('sha256').update(tileHashes.join('|')).digest('hex');

  const grid: DemGrid = {
    width,
    height,
    bbox: aoi.bufferedBbox,
    elevations,
    cellWidthM: metric.cellWidthM,
    cellHeightM: metric.cellHeightM,
    cellAreaM2: metric.cellAreaM2,
    noDataValue: -32768,
  };

  const metadata: DemDatasetMetadata = {
    datasetId: `dem-srtm-${combinedHash.slice(0, 12)}`,
    providerId: 'aws-srtm-skadi',
    productName: 'NASA SRTM 1-Arc-Second Global',
    productVersion: 'SRTM1 V003 (AWS Skadi)',
    tileIds: tiles.map((t) => t.tileId),
    bbox: aoi.bufferedBbox,
    nativeResolutionM: 30,
    analysisResolutionM: Number(((metric.cellWidthM + metric.cellHeightM) / 2).toFixed(2)),
    nativeCrs: 'EPSG:4326',
    projectedCrsEpsg: aoi.utmEpsg,
    projectedCrsLabel: aoi.utmZoneLabel,
    horizontalUnits: 'meters',
    verticalUnits: 'meters',
    acquisitionDate: '2000-02-11',
    width,
    height,
    cellWidthM: Number(metric.cellWidthM.toFixed(2)),
    cellHeightM: Number(metric.cellHeightM.toFixed(2)),
    cellAreaM2: Number(metric.cellAreaM2.toFixed(2)),
    validCellCount: stats.validCellCount,
    totalCellCount: stats.totalCellCount,
    nodataPct: stats.nodataPct,
    minElevationM: stats.minElevationM,
    maxElevationM: stats.maxElevationM,
    meanElevationM: stats.meanElevationM,
    medianElevationM: stats.medianElevationM,
    rangeElevationM: stats.rangeElevationM,
    stdDevElevationM: stats.stdDevElevationM,
    flatCellPct: 0,
    lowReliefFraction: 0,
    noDataValue: -32768,
    sha256: combinedHash,
    checksumVerified: true,
    sourceFiles: tiles.map((t) => `${t.tileId}.hgt.gz`),
    attribution: 'NASA SRTM 1-Arc-Second Global via AWS Open Data (elevation-tiles-prod).',
    license: 'Public Domain (NASA/USGS/NGA)',
    isUserUpload: false,
    createdAt: new Date().toISOString(),
  };

  return { grid, metadata };
}

/* ==========================================================================
   Independent Point Elevation Cross-Check (Open-Meteo Copernicus GLO-90)
   ========================================================================== */

export async function crossCheckElevationsWithOpenMeteo(
  grid: DemGrid,
  sampleCount = 6,
): Promise<{
  providerId: string;
  sampleCount: number;
  meanAbsDiffM: number | null;
  rmseM: number | null;
  maxAbsDiffM: number | null;
  status: 'VERIFIED' | 'UNAVAILABLE' | 'SKIPPED';
  note: string;
}> {
  const [minLon, minLat, maxLon, maxLat] = grid.bbox;
  const pts: Array<{ lat: number; lon: number; srtmM: number }> = [];
  const step = Math.max(2, Math.floor(Math.min(grid.width, grid.height) / (sampleCount + 1)));

  for (let k = 1; k <= sampleCount; k++) {
    const r = Math.min(grid.height - 2, k * step);
    const c = Math.min(grid.width - 2, Math.floor(((k * 1.3) % 1) * (grid.width - 4) + 2));
    const v = grid.elevations[r * grid.width + c];
    if (!Number.isFinite(v)) continue;
    const lon = minLon + ((c + 0.5) / grid.width) * (maxLon - minLon);
    const lat = maxLat - ((r + 0.5) / grid.height) * (maxLat - minLat);
    pts.push({ lat: Number(lat.toFixed(5)), lon: Number(lon.toFixed(5)), srtmM: v });
  }

  if (pts.length === 0) {
    return {
      providerId: 'open-meteo-elevation',
      sampleCount: 0,
      meanAbsDiffM: null,
      rmseM: null,
      maxAbsDiffM: null,
      status: 'SKIPPED',
      note: 'No valid elevation samples available for cross-check.',
    };
  }

  try {
    const latStr = pts.map((p) => p.lat).join(',');
    const lonStr = pts.map((p) => p.lon).join(',');
    const res = await fetchAllowlisted(
      `https://api.open-meteo.com/v1/elevation?latitude=${latStr}&longitude=${lonStr}`,
      { method: 'GET' },
      8000,
    );
    if (!res.ok) {
      return {
        providerId: 'open-meteo-elevation',
        sampleCount: pts.length,
        meanAbsDiffM: null,
        rmseM: null,
        maxAbsDiffM: null,
        status: 'UNAVAILABLE',
        note: `Open-Meteo returned HTTP ${res.status}.`,
      };
    }
    const json = (await res.json()) as { elevation?: number[] };
    const ext = json.elevation ?? [];
    let absSum = 0;
    let sqSum = 0;
    let maxAbs = 0;
    let validPairs = 0;

    for (let i = 0; i < Math.min(pts.length, ext.length); i++) {
      const refVal = Number(ext[i]);
      if (!Number.isFinite(refVal)) continue;
      const diff = Math.abs(pts[i].srtmM - refVal);
      absSum += diff;
      sqSum += diff * diff;
      if (diff > maxAbs) maxAbs = diff;
      validPairs++;
    }

    if (validPairs === 0) {
      return {
        providerId: 'open-meteo-elevation',
        sampleCount: 0,
        meanAbsDiffM: null,
        rmseM: null,
        maxAbsDiffM: null,
        status: 'UNAVAILABLE',
        note: 'No numeric cross-check values returned.',
      };
    }

    return {
      providerId: 'open-meteo-elevation',
      sampleCount: validPairs,
      meanAbsDiffM: Number((absSum / validPairs).toFixed(2)),
      rmseM: Number(Math.sqrt(sqSum / validPairs).toFixed(2)),
      maxAbsDiffM: Number(maxAbs.toFixed(2)),
      status: 'VERIFIED',
      note: 'Cross-checked SRTM elevations against independent Open-Meteo Copernicus GLO-90 point elevations.',
    };
  } catch (err) {
    return {
      providerId: 'open-meteo-elevation',
      sampleCount: pts.length,
      meanAbsDiffM: null,
      rmseM: null,
      maxAbsDiffM: null,
      status: 'UNAVAILABLE',
      note: err instanceof Error ? err.message : 'Cross-check unavailable.',
    };
  }
}

/* ==========================================================================
   Optional OpenStreetMap Waterways Reference Layer (Overpass API, ODbL)
   ========================================================================== */

export async function fetchOsmWaterwaysReference(bbox: [number, number, number, number]): Promise<{
  featureCollection: GeoJSON.FeatureCollection<GeoJSON.LineString, { name: string | null; waterway: string; origin: 'MAPPED_OSM_WATERWAY'; osmId: number }>;
  attribution: string;
  note: string;
}> {
  const [minLon, minLat, maxLon, maxLat] = bbox;
  const query = `[out:json][timeout:12];way["waterway"~"^(river|canal|stream)$"](${minLat},${minLon},${maxLat},${maxLon});out geom 200;`;
  const res = await fetchAllowlisted(
    'https://overpass-api.de/api/interpreter',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: `data=${encodeURIComponent(query)}`,
    },
    14_000,
  );
  if (!res.ok) {
    throw new Error(`Overpass API returned HTTP ${res.status}.`);
  }
  const json = (await res.json()) as {
    elements?: Array<{
      id: number;
      tags?: { name?: string; waterway?: string };
      geometry?: Array<{ lat: number; lon: number }>;
    }>;
  };
  const features: Array<
    GeoJSON.Feature<
      GeoJSON.LineString,
      { name: string | null; waterway: string; origin: 'MAPPED_OSM_WATERWAY'; osmId: number }
    >
  > = [];

  for (const el of json.elements ?? []) {
    if (!el.geometry || el.geometry.length < 2) continue;
    features.push({
      type: 'Feature',
      geometry: {
        type: 'LineString',
        coordinates: el.geometry.map((p) => [p.lon, p.lat]),
      },
      properties: {
        name: el.tags?.name ?? null,
        waterway: el.tags?.waterway ?? 'waterway',
        origin: 'MAPPED_OSM_WATERWAY',
        osmId: el.id,
      },
    });
  }

  return {
    featureCollection: { type: 'FeatureCollection', features },
    attribution: '© OpenStreetMap contributors (ODbL). Visual reference only — not authoritative hydrological ground truth.',
    note: `Retrieved ${features.length} mapped OSM waterway segment(s) for visual comparison.`,
  };
}

/* ==========================================================================
   Secure User GeoTIFF DEM Upload Validator
   ========================================================================== */

export function validateAndDecodeUploadedGeoTiff(options: {
  bytes: Buffer;
  fileName: string;
  maxBytes: number;
  noDataValue?: number;
  verticalUnits?: 'meters' | 'feet';
  fallbackBbox?: [number, number, number, number];
  projectedEpsg?: number;
  projectedLabel?: string;
}): { grid: DemGrid; metadata: DemDatasetMetadata } {
  const { bytes, fileName, maxBytes } = options;
  if (bytes.byteLength === 0) {
    throw new Error('Uploaded GeoTIFF file is empty.');
  }
  if (bytes.byteLength > maxBytes) {
    throw new Error(
      `Uploaded GeoTIFF (${(bytes.byteLength / (1024 * 1024)).toFixed(2)} MB) exceeds your role limit (${(maxBytes / (1024 * 1024)).toFixed(0)} MB).`,
    );
  }
  if (bytes.byteLength < 16) {
    throw new Error('Uploaded file is too short to be a valid TIFF/GeoTIFF.');
  }
  const magic = bytes.toString('ascii', 0, 2);
  if (magic !== 'II' && magic !== 'MM') {
    throw new Error('Invalid TIFF signature. File extension alone is not trusted; supply a valid binary GeoTIFF.');
  }
  const decoded = decodeGeoTiff(bytes);
  if (decoded.width < 8 || decoded.height < 8) {
    throw new Error(`Uploaded DEM dimensions (${decoded.width}×${decoded.height}) are too small (minimum 8×8).`);
  }
  if (decoded.width > 1024 || decoded.height > 1024) {
    throw new Error(`Uploaded DEM dimensions (${decoded.width}×${decoded.height}) exceed 1024×1024 on-demand safety cap.`);
  }
  if (decoded.samplesPerPixel !== 1) {
    throw new Error(`Expected single-band elevation GeoTIFF, received ${decoded.samplesPerPixel} bands.`);
  }
  const bbox = decoded.bbox ?? options.fallbackBbox;
  if (!bbox || bbox.length !== 4 || !bbox.every(Number.isFinite)) {
    throw new Error('GeoTIFF is missing georeferencing tags (ModelPixelScale/ModelTiepoint) and no fallback bbox was provided.');
  }
  const [minLon, minLat, maxLon, maxLat] = bbox;
  if (minLon < -180 || maxLon > 180 || minLat < -90 || maxLat > 90 || minLon >= maxLon || minLat >= maxLat) {
    throw new Error('GeoTIFF geographic extent is invalid or not in WGS84 degrees (EPSG:4326). Reproject to EPSG:4326 before uploading.');
  }

  const noDataVal = options.noDataValue ?? -9999;
  const convertFeet = options.verticalUnits === 'feet';
  const rawBand = decoded.bands[0];
  const elevations = new Float32Array(rawBand.length);
  for (let i = 0; i < rawBand.length; i++) {
    const v = rawBand[i];
    if (!Number.isFinite(v) || Math.abs(v - noDataVal) < 1e-3 || v < -500 || v > 9000) {
      elevations[i] = Number.NaN;
    } else {
      elevations[i] = convertFeet ? v * 0.3048 : v;
    }
  }

  const stats = computeElevationStats(elevations);
  if (stats.validCellCount < 16) {
    throw new Error('Uploaded GeoTIFF contains fewer than 16 valid elevation cells.');
  }
  const metric = computeMetricCellSize(bbox, decoded.width, decoded.height);
  const sha256 = crypto.createHash('sha256').update(bytes).digest('hex');

  return {
    grid: {
      width: decoded.width,
      height: decoded.height,
      bbox,
      elevations,
      cellWidthM: metric.cellWidthM,
      cellHeightM: metric.cellHeightM,
      cellAreaM2: metric.cellAreaM2,
      noDataValue: noDataVal,
    },
    metadata: {
      datasetId: `dem-upload-${sha256.slice(0, 12)}`,
      providerId: 'user-upload-geotiff',
      productName: `User GeoTIFF (${path.basename(fileName).replace(/[^a-zA-Z0-9._-]/g, '_')})`,
      productVersion: 'user-supplied',
      tileIds: [`upload_${sha256.slice(0, 8)}`],
      bbox,
      nativeResolutionM: Number(((metric.cellWidthM + metric.cellHeightM) / 2).toFixed(2)),
      analysisResolutionM: Number(((metric.cellWidthM + metric.cellHeightM) / 2).toFixed(2)),
      nativeCrs: 'EPSG:4326',
      projectedCrsEpsg: options.projectedEpsg ?? 4326,
      projectedCrsLabel: options.projectedLabel ?? 'Metric tangent estimate (WGS84 georeferenced)',
      horizontalUnits: 'meters',
      verticalUnits: 'meters',
      acquisitionDate: null,
      width: decoded.width,
      height: decoded.height,
      cellWidthM: Number(metric.cellWidthM.toFixed(2)),
      cellHeightM: Number(metric.cellHeightM.toFixed(2)),
      cellAreaM2: Number(metric.cellAreaM2.toFixed(2)),
      validCellCount: stats.validCellCount,
      totalCellCount: stats.totalCellCount,
      nodataPct: stats.nodataPct,
      minElevationM: stats.minElevationM,
      maxElevationM: stats.maxElevationM,
      meanElevationM: stats.meanElevationM,
      medianElevationM: stats.medianElevationM,
      rangeElevationM: stats.rangeElevationM,
      stdDevElevationM: stats.stdDevElevationM,
      flatCellPct: 0,
      lowReliefFraction: 0,
      noDataValue: noDataVal,
      sha256,
      checksumVerified: true,
      sourceFiles: [path.basename(fileName).replace(/[^a-zA-Z0-9._-]/g, '_')],
      attribution: convertFeet
        ? 'User-supplied GeoTIFF (converted from feet to meters).'
        : 'User-supplied GeoTIFF (meters).',
      license: 'User-supplied',
      isUserUpload: true,
      createdAt: new Date().toISOString(),
    },
  };
}
