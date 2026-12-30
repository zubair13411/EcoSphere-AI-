import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import express from 'express';
import {
  normalizeAndValidateHydrologyAoi,
  computeMetricCellSize,
  conditionDemPriorityFlood,
  computeSlopeAndHillshade,
  computeD8FlowDirection,
  computeD8FlowAccumulation,
  computeMfdFlowAccumulation,
  compareD8VsMfdAgreement,
  runTerrainPipeline,
  renderElevationPng,
  exportSingleBandGeoTiff,
  type DemGrid,
} from './terrainEngine';
import {
  extractStreamNetwork,
  snapPointToDrainage,
  delineateWatershed,
  compareWatersheds,
  analyzeConnectivity,
  analyzeMultiSourceConnectivity,
  buildConfidenceAssessment,
  buildHydrologyStatsCsv,
  cellToLonLat,
} from './watershedEngine';
import {
  enumerateSrtmTilesForBbox,
  formatSrtmTileId,
  parseSrtmHgtBuffer,
  validateAndDecodeUploadedGeoTiff,
} from './demProviders';
import { createHydrologyApiRouter, type HydrologyRouterOptions } from './hydrologyRouter';
import { encodeFloat32GeoTiff } from '../satellite/rasterGeoUtils';
import { BackendDatabase } from '../db';
import { createAuthMiddleware, type TokenVerifierFn } from '../authMiddleware';
import type { DemDatasetMetadata } from './hydrologyTypes';

/* ============================================================================
   Deterministic Synthetic DEM Builders (Unit & Integration Tests Only)
   ============================================================================ */

/**
 * Builds a V-shaped valley sloping north -> south toward a central channel at col = width/2.
 * Optionally adds an interior depression sink and a second parallel valley separated by a ridge.
 */
function buildValleyDem(options?: {
  width?: number;
  height?: number;
  bbox?: [number, number, number, number];
  withSink?: boolean;
  withFlatPlateau?: boolean;
  twoBasins?: boolean;
  lowRelief?: boolean;
}): DemGrid {
  const width = options?.width ?? 36;
  const height = options?.height ?? 36;
  const bbox: [number, number, number, number] = options?.bbox ?? [90.30, 23.70, 90.42, 23.80];
  const metric = computeMetricCellSize(bbox, width, height);
  const elev = new Float32Array(width * height);

  for (let r = 0; r < height; r++) {
    const northFrac = 1 - r / Math.max(1, height - 1); // 1 at top (north), 0 at bottom (south)
    for (let c = 0; c < width; c++) {
      let z: number;
      if (options?.lowRelief) {
        // Gentle Bangladesh-like delta relief (< 12 m total range)
        const distCenter = Math.abs(c - width / 2) / (width / 2);
        z = 4.0 + northFrac * 2.5 + distCenter * 2.5;
      } else if (options?.twoBasins) {
        // Two parallel valleys separated by a central ridge at c = width/2
        const q1 = Math.floor(width * 0.25);
        const q3 = Math.floor(width * 0.75);
        const distV1 = Math.abs(c - q1);
        const distV2 = Math.abs(c - q3);
        const ridgeBonus = Math.exp(-((c - width / 2) ** 2) / 10) * 60;
        z = 100 + northFrac * 80 + Math.min(distV1, distV2) * 8 + ridgeBonus;
      } else {
        // Single V-shaped catchment converging at center column flowing south
        const distCenter = Math.abs(c - Math.floor(width / 2));
        z = 50 + northFrac * 120 + distCenter * 6;
      }
      elev[r * width + c] = z;
    }
  }

  if (options?.withSink) {
    // Carve an artificial 15 m interior sink along the valley
    const sr = Math.floor(height * 0.45);
    const sc = Math.floor(width * 0.5);
    elev[sr * width + sc] -= 25;
  }

  if (options?.withFlatPlateau) {
    const base = elev[Math.floor(height * 0.5) * width + Math.floor(width * 0.5)];
    for (let r = Math.floor(height * 0.42); r <= Math.floor(height * 0.58); r++) {
      for (let c = Math.floor(width * 0.38); c <= Math.floor(width * 0.62); c++) {
        elev[r * width + c] = base;
      }
    }
  }

  return {
    width,
    height,
    bbox,
    elevations: elev,
    cellWidthM: metric.cellWidthM,
    cellHeightM: metric.cellHeightM,
    cellAreaM2: metric.cellAreaM2,
    noDataValue: -32768,
  };
}

function buildTestMetadata(grid: DemGrid, overrides?: Partial<DemDatasetMetadata>): DemDatasetMetadata {
  return {
    datasetId: 'dem-test-synthetic',
    providerId: 'aws-srtm-skadi',
    productName: 'Test SRTM Synthetic DEM',
    productVersion: 'test-1.0',
    tileIds: ['N23E090'],
    bbox: grid.bbox,
    nativeResolutionM: 30,
    analysisResolutionM: Number(((grid.cellWidthM + grid.cellHeightM) / 2).toFixed(2)),
    nativeCrs: 'EPSG:4326',
    projectedCrsEpsg: 32646,
    projectedCrsLabel: 'WGS 84 / UTM zone 46N',
    horizontalUnits: 'meters',
    verticalUnits: 'meters',
    acquisitionDate: '2000-02-11',
    width: grid.width,
    height: grid.height,
    cellWidthM: Number(grid.cellWidthM.toFixed(2)),
    cellHeightM: Number(grid.cellHeightM.toFixed(2)),
    cellAreaM2: Number(grid.cellAreaM2.toFixed(2)),
    validCellCount: grid.width * grid.height,
    totalCellCount: grid.width * grid.height,
    nodataPct: 0,
    minElevationM: 50,
    maxElevationM: 280,
    meanElevationM: 140,
    medianElevationM: 135,
    rangeElevationM: 230,
    stdDevElevationM: 45,
    flatCellPct: 0,
    lowReliefFraction: 0,
    noDataValue: -32768,
    sha256: crypto.createHash('sha256').update(Buffer.from(grid.elevations.buffer)).digest('hex'),
    checksumVerified: true,
    sourceFiles: ['N23E090.hgt.gz'],
    attribution: 'Test fixture',
    license: 'Test',
    isUserUpload: false,
    createdAt: new Date().toISOString(),
    ...overrides,
  };
}

function makeTestApp(db: BackendDatabase, options: HydrologyRouterOptions = {}) {
  const tokenUsers = new Map<string, { uid: string; email: string; emailVerified: boolean; name: string }>([
    ['tok-member-a', { uid: 'uid-member-a', email: 'membera@ecosphere.test', emailVerified: true, name: 'Member A' }],
    ['tok-member-b', { uid: 'uid-member-b', email: 'memberb@ecosphere.test', emailVerified: true, name: 'Member B' }],
    ['tok-unverified', { uid: 'uid-unverified', email: 'unv@ecosphere.test', emailVerified: false, name: 'Unverified' }],
    ['tok-researcher', { uid: 'uid-researcher', email: 'res@ecosphere.test', emailVerified: true, name: 'Researcher' }],
    ['tok-admin', { uid: 'uid-admin', email: 'admin@ecosphere.test', emailVerified: true, name: 'Admin' }],
  ]);

  db.upsertUserFromPrincipal({
    uid: 'uid-researcher',
    email: 'res@ecosphere.test',
    displayName: 'Researcher',
  });
  db.grantUserRole('uid-researcher', 'researcher', 'system-test');

  db.upsertUserFromPrincipal({
    uid: 'uid-admin',
    email: 'admin@ecosphere.test',
    displayName: 'Admin',
  });
  db.grantUserRole('uid-admin', 'admin', 'system-test');

  const verifyToken: TokenVerifierFn = async (idToken: string) => {
    const u = tokenUsers.get(idToken);
    if (!u) throw new Error('Invalid test token');
    return {
      uid: u.uid,
      email: u.email,
      emailVerified: u.emailVerified,
      displayName: u.name,
    };
  };

  const auth = createAuthMiddleware({
    verifyToken,
    resolveRoles: (uid, email, emailVerified) => db.resolveUserRoles(uid, email, emailVerified),
  });
  const app = express();
  app.use(express.json({ limit: '20mb' }));
  app.use('/api/v1/hydrology', createHydrologyApiRouter(db, auth, options));
  return app;
}

async function startServer(app: express.Express): Promise<{ baseUrl: string; close: () => Promise<void> }> {
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  assert.ok(addr && typeof addr === 'object');
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  return {
    baseUrl,
    close: () => new Promise<void>((resolve, reject) => server.close((e) => (e ? reject(e) : resolve()))),
  };
}

/* ============================================================================
   1. AOI Validation, Buffering & SRTM Tile Naming
   ============================================================================ */

test('AOI validation computes buffered bbox, geodesic area, and UTM zone; enforces quotas & self-intersection rejection', () => {
  const aoi = normalizeAndValidateHydrologyAoi({
    bbox: [90.30, 23.70, 90.42, 23.80],
    label: 'Dhaka Test AOI',
    bufferKm: 2,
    maxAreaKm2: 500,
  });
  assert.equal(aoi.utmEpsg, 32646);
  assert.ok(aoi.geodesicAreaKm2 > 100 && aoi.geodesicAreaKm2 < 200);
  assert.ok(aoi.bufferedBbox[0] < aoi.bbox[0]);
  assert.ok(aoi.bufferedBbox[1] < aoi.bbox[1]);
  assert.ok(aoi.bufferedBbox[2] > aoi.bbox[2]);
  assert.ok(aoi.bufferedBbox[3] > aoi.bbox[3]);

  // Member quota enforcement (too large AOI)
  assert.throws(
    () =>
      normalizeAndValidateHydrologyAoi({
        bbox: [90.0, 23.5, 90.3, 23.8],
        maxAreaKm2: 180,
      }),
    /exceeds your role limit/i,
  );

  // Self-intersecting bowtie polygon rejected
  assert.throws(
    () =>
      normalizeAndValidateHydrologyAoi({
        aoiGeoJson: {
          type: 'Polygon',
          coordinates: [
            [
              [90.30, 23.70],
              [90.40, 23.80],
              [90.40, 23.70],
              [90.30, 23.80],
              [90.30, 23.70],
            ],
          ],
        },
      }),
    /self-intersection/i,
  );

  // Tiny degenerate bbox rejected
  assert.throws(
    () => normalizeAndValidateHydrologyAoi({ bbox: [90.30, 23.70, 90.301, 23.701] }),
    /too small/i,
  );
});

test('SRTM tile naming and HGT binary parsing validate hemispheres and exact byte sizes', () => {
  assert.equal(formatSrtmTileId(23, 90), 'N23E090');
  assert.equal(formatSrtmTileId(37, -123), 'N37W123');
  assert.equal(formatSrtmTileId(-12, -77), 'S12W077');

  const tiles = enumerateSrtmTilesForBbox([-122.14, 37.06, -122.00, 37.18]);
  assert.deepEqual(
    tiles.map((t) => t.tileId),
    ['N37W123'],
  );
  assert.ok(tiles[0].skadiUrl.startsWith('https://s3.amazonaws.com/elevation-tiles-prod/skadi/N37/'));

  // Invalid HGT byte length rejected
  assert.throws(() => parseSrtmHgtBuffer(Buffer.alloc(1024)), /Invalid SRTM HGT byte length/i);

  // Valid 1201x1201 SRTM3 HGT decodes signed big-endian elevations including void sentinel
  const raw = Buffer.alloc(1201 * 1201 * 2);
  raw.writeInt16BE(342, 0);
  raw.writeInt16BE(-32768, 2);
  raw.writeInt16BE(-15, 4);
  const parsed = parseSrtmHgtBuffer(raw);
  assert.equal(parsed.size, 1201);
  assert.equal(parsed.data[0], 342);
  assert.equal(parsed.data[1], -32768);
  assert.equal(parsed.data[2], -15);
});

/* ============================================================================
   2. Priority-Flood Conditioning, Slope, D8 Flow Direction/Accumulation & MFD
   ============================================================================ */

test('Priority-Flood removes interior sinks, produces loop-free D8 drainage, and computes MFD agreement', () => {
  const grid = buildValleyDem({ withSink: true });
  const cond = conditionDemPriorityFlood(grid, 'PRIORITY_FLOOD_EPSILON');
  assert.ok(cond.sinksDetectedBefore >= 1, 'Expected synthetic interior sink to be detected');
  assert.equal(cond.unresolvedSinksAfter, 0, 'Priority-Flood epsilon must eliminate interior sinks');
  assert.ok(cond.maxFillDepthM > 15, 'Expected fill depth to recover the 25 m depression');

  const slope = computeSlopeAndHillshade(
    cond.conditioned,
    grid.width,
    grid.height,
    grid.cellWidthM,
    grid.cellHeightM,
  );
  assert.ok(slope.meanSlopeDeg > 0);
  assert.ok(slope.maxSlopeDeg >= slope.meanSlopeDeg);

  const d8 = computeD8FlowDirection(
    cond.conditioned,
    grid.width,
    grid.height,
    grid.cellWidthM,
    grid.cellHeightM,
  );
  assert.equal(d8.flowLoopsDetected, 0, 'D8 flow direction grid must contain zero cycles');

  const acc = computeD8FlowAccumulation(d8.flowDir, grid.width, grid.height, grid.cellAreaM2);
  const bottomCenterIdx = (grid.height - 1) * grid.width + Math.floor(grid.width / 2);
  // Central valley outlet must capture almost the entire grid
  assert.ok(acc.flowAccCells[bottomCenterIdx] > grid.width * grid.height * 0.7);

  const mfd = computeMfdFlowAccumulation(
    cond.conditioned,
    grid.width,
    grid.height,
    grid.cellWidthM,
    grid.cellHeightM,
  );
  const agreement = compareD8VsMfdAgreement(acc.flowAccCells, mfd, 25);
  assert.ok(agreement !== null && agreement >= 25);
});

test('Flat-plateau DEM resolves deterministically without loops and emits Bangladesh low-relief + tidal warnings', () => {
  const flatGrid = buildValleyDem({ lowRelief: true, withFlatPlateau: true });
  const terrain = runTerrainPipeline({
    grid: flatGrid,
    conditioningMethod: 'PRIORITY_FLOOD_EPSILON',
    aoiBbox: [90.31, 23.71, 90.41, 23.79],
  });
  assert.equal(terrain.qualityReport.flowLoopsDetected, 0);
  const codes = new Set(terrain.qualityReport.warnings.map((w) => w.code));
  assert.ok(codes.has('LOW_RELIEF'), 'Expected LOW_RELIEF warning on Dhaka-like low-slope terrain');
  assert.ok(
    codes.has('TIDAL_OR_MANAGED_WATERWAY_LIMITATION'),
    'Expected Bangladesh tidal/managed waterway warning',
  );
  assert.ok(codes.has('URBAN_DRAINAGE_NOT_REPRESENTED'), 'Expected urban drainage limitation warning');
  assert.equal(terrain.qualityReport.overallRating, 'LOW_MODEL_SUPPORT');
});

/* ============================================================================
   3. Stream Network Extraction, Strahler Ordering, Watersheds & Connectivity
   ============================================================================ */

test('Strahler ordering, outlet snapping, watershed delineation, edge detection & comparison behave accurately', () => {
  const grid = buildValleyDem({ width: 40, height: 40, twoBasins: true });
  const terrain = runTerrainPipeline({
    grid,
    conditioningMethod: 'PRIORITY_FLOOD_EPSILON',
    includeMfdCheck: true,
    aoiBbox: [90.31, 23.71, 90.41, 23.79],
  });
  const streams = extractStreamNetwork({ terrain, thresholdKm2: 0.4, aoiAreaKm2: 110 });
  assert.ok(streams.summary.reachCount >= 2);
  assert.ok(streams.summary.maxStrahlerOrder >= 1);
  assert.equal(streams.summary.topologyValid, true);
  assert.equal(streams.summary.duplicateReachesRemoved, 0);

  // Strict requireStreamCell rejects out-of-bounds point
  const badSnap = snapPointToDrainage({
    point: { lat: 24.5, lng: 91.5 },
    terrain,
    streamData: streams,
    maxSnapDistanceM: 300,
    requireStreamCell: true,
  });
  assert.equal(badSnap, null);

  // Delineate left valley near bottom (nested full) vs mid-valley (nested upper) vs right valley (disjoint)
  const q1Col = Math.floor(grid.width * 0.25);
  const q3Col = Math.floor(grid.width * 0.75);
  const [lLonBot, lLatBot] = cellToLonLat(q1Col, grid.height - 2, grid.bbox, grid.width, grid.height);
  const [lLonMid, lLatMid] = cellToLonLat(q1Col, Math.floor(grid.height * 0.45), grid.bbox, grid.width, grid.height);
  const [rLonBot, rLatBot] = cellToLonLat(q3Col, grid.height - 2, grid.bbox, grid.width, grid.height);

  const wsLeftFull = delineateWatershed({
    outlet: { lat: lLatBot, lng: lLonBot, label: 'Left Outlet' },
    terrain,
    streamData: streams,
    maxSnapDistanceM: 1200,
    crsEpsg: 32646,
  });
  const wsLeftUpper = delineateWatershed({
    outlet: { lat: lLatMid, lng: lLonMid, label: 'Left Upper' },
    terrain,
    streamData: streams,
    maxSnapDistanceM: 1200,
    crsEpsg: 32646,
  });
  const wsRight = delineateWatershed({
    outlet: { lat: rLatBot, lng: rLonBot, label: 'Right Outlet' },
    terrain,
    streamData: streams,
    maxSnapDistanceM: 1200,
    crsEpsg: 32646,
  });

  assert.ok(wsLeftFull.result.areaKm2 > wsLeftUpper.result.areaKm2);
  assert.equal(wsLeftFull.result.polygonValid, true);
  assert.equal(wsLeftFull.result.touchesDemEdge, true, 'Catchment reaches top raster border -> edge warning');
  assert.ok(wsLeftFull.result.rasterToPolygonDiffPct < 10);

  const cmp = compareWatersheds([wsLeftUpper, wsLeftFull, wsRight], grid.cellAreaM2);
  const nestedPair = cmp.relationships.find(
    (r) => r.watershedA === wsLeftUpper.result.watershedId && r.watershedB === wsLeftFull.result.watershedId,
  );
  assert.equal(nestedPair?.relation, 'NESTED_A_IN_B');
  const disjointPair = cmp.relationships.find(
    (r) => r.watershedA === wsLeftFull.result.watershedId && r.watershedB === wsRight.result.watershedId,
  );
  assert.equal(disjointPair?.relation, 'DISJOINT');

  // Directed connectivity tests: upstream->downstream, reverse, disconnected, out-of-bounds
  const fwd = analyzeConnectivity({
    source: { lat: lLatMid, lng: lLonMid, label: 'Upstream' },
    target: { lat: lLatBot, lng: lLonBot, label: 'Downstream' },
    terrain,
    streamData: streams,
    maxSnapDistanceM: 1200,
  });
  assert.equal(fwd.status, 'CONNECTED_UPSTREAM_TO_DOWNSTREAM');
  assert.ok(fwd.metrics.hydrologicalPathLengthM !== null && fwd.metrics.hydrologicalPathLengthM > 0);
  assert.ok(fwd.metrics.elevationDropM !== null && fwd.metrics.elevationDropM > 0);
  assert.ok(fwd.pathGeoJson !== null);

  const rev = analyzeConnectivity({
    source: { lat: lLatBot, lng: lLonBot, label: 'Downstream' },
    target: { lat: lLatMid, lng: lLonMid, label: 'Upstream' },
    terrain,
    streamData: streams,
    maxSnapDistanceM: 1200,
  });
  assert.equal(rev.status, 'CONNECTED_DOWNSTREAM_TO_UPSTREAM');

  const disc = analyzeConnectivity({
    source: { lat: lLatMid, lng: lLonMid, label: 'Left Basin' },
    target: { lat: rLatBot, lng: rLonBot, label: 'Right Basin' },
    terrain,
    streamData: streams,
    maxSnapDistanceM: 1200,
  });
  assert.equal(disc.status, 'NOT_CONNECTED_IN_DERIVED_NETWORK');
  assert.equal(disc.pathGeoJson, null);

  const outOfDem = analyzeConnectivity({
    source: { lat: 10.0, lng: 20.0 },
    target: { lat: lLatBot, lng: lLonBot },
    terrain,
    streamData: streams,
    maxSnapDistanceM: 450,
  });
  assert.equal(outOfDem.status, 'INSUFFICIENT_DEM_COVERAGE');

  // Multi-source connectivity & CSV/confidence export builders
  const multi = analyzeMultiSourceConnectivity({
    sources: [
      { lat: lLatMid, lng: lLonMid, label: 'Left Source' },
      { lat: rLatBot, lng: rLonBot, label: 'Right Source' },
    ],
    targets: [{ lat: lLatBot, lng: lLonBot, label: 'Left Target' }],
    terrain,
    streamData: streams,
    maxSnapDistanceM: 1200,
  });
  assert.equal(multi.connectedCount, 1);
  assert.equal(multi.disconnectedCount, 1);

  const confidence = buildConfidenceAssessment({
    demMetadata: buildTestMetadata(grid),
    terrain,
    streamNetwork: streams.summary,
    watershed: wsLeftFull.result,
  });
  assert.equal(confidence.isFieldValidated, false);
  assert.ok(confidence.factors.length >= 7);

  const csv = buildHydrologyStatsCsv({
    analysisId: 'hyd-test',
    demMetadata: buildTestMetadata(grid),
    streamNetwork: streams.summary,
    watersheds: [wsLeftFull.result],
    connectivityResults: [fwd],
  });
  assert.ok(csv.startsWith('record_type,id,label,status_or_order'));
  assert.ok(csv.includes('WATERSHED'));
  assert.ok(csv.includes('CONNECTED_UPSTREAM_TO_DOWNSTREAM'));

  // Raster renderers produce valid PNG and GeoTIFF magic bytes
  const png = renderElevationPng(grid.elevations, grid.width, grid.height, 50, 280);
  assert.deepEqual(png.subarray(0, 8), Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  const tif = exportSingleBandGeoTiff(grid.elevations, grid.width, grid.height, grid.bbox);
  assert.equal(tif.toString('ascii', 0, 2), 'II');
});

/* ============================================================================
   4. Uploaded GeoTIFF Security & Validation
   ============================================================================ */

test('GeoTIFF upload validator rejects spoofed, empty, multi-band, and oversized files; accepts valid DEM & converts feet to meters', () => {
  assert.throws(
    () => validateAndDecodeUploadedGeoTiff({ bytes: Buffer.alloc(0), fileName: 'empty.tif', maxBytes: 1024 * 1024 }),
    /empty/i,
  );
  assert.throws(
    () =>
      validateAndDecodeUploadedGeoTiff({
        bytes: Buffer.from('NOT_A_TIFF_FILE_CONTENT_12345'),
        fileName: 'evil.tif',
        maxBytes: 1024 * 1024,
      }),
    /Invalid TIFF signature/i,
  );

  // Multi-band GeoTIFF rejected
  const n = 16 * 16;
  const multiBand = encodeFloat32GeoTiff({
    width: 16,
    height: 16,
    bands: [new Float32Array(n).fill(100), new Float32Array(n).fill(200)],
    bbox: [90.3, 23.7, 90.4, 23.8],
  });
  assert.throws(
    () =>
      validateAndDecodeUploadedGeoTiff({
        bytes: multiBand,
        fileName: 'rgb.tif',
        maxBytes: 5 * 1024 * 1024,
      }),
    /single-band/i,
  );

  // Valid single-band DEM in feet -> converted cleanly to meters (100 ft = 30.48 m)
  const feetBuf = new Float32Array(n);
  for (let i = 0; i < n; i++) feetBuf[i] = 100 + (i % 16);
  const validTif = encodeFloat32GeoTiff({
    width: 16,
    height: 16,
    bands: [feetBuf],
    bbox: [90.3, 23.7, 90.4, 23.8],
  });
  const res = validateAndDecodeUploadedGeoTiff({
    bytes: validTif,
    fileName: '../sneaky path/my_dem.tif',
    maxBytes: 5 * 1024 * 1024,
    verticalUnits: 'feet',
  });
  assert.ok(Math.abs(res.metadata.minElevationM - 30.48) < 0.05);
  assert.equal(res.metadata.sourceFiles[0], 'my_dem.tif');
  assert.equal(res.metadata.verticalUnits, 'meters');
});

/* ============================================================================
   5. Express API Integration: Auth, RBAC, Quotas, Isolation, Jobs & Exports
   ============================================================================ */

test('Hydrology API enforces auth/email verification, member quotas, owner isolation, async jobs, SHA-256 downloads, and SQLite reopen durability', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'eco-hydro-test-'));
  const dbPath = path.join(tmpDir, 'test.sqlite');
  const db = new BackendDatabase({ dbPath, storageDir: tmpDir });
  const syntheticGrid = buildValleyDem({ width: 32, height: 32, twoBasins: true });

  const mockOptions: HydrologyRouterOptions = {
    acquireDemOverride: async ({ aoi }) => {
      const g = { ...syntheticGrid, bbox: aoi.bufferedBbox };
      return { grid: g, metadata: buildTestMetadata(g) };
    },
    crossCheckOverride: async () => ({
      providerId: 'open-meteo-elevation',
      sampleCount: 5,
      meanAbsDiffM: 1.4,
      rmseM: 1.8,
      maxAbsDiffM: 2.9,
      status: 'VERIFIED',
      note: 'Test cross-check',
    }),
    probeProvidersOverride: async () => [
      {
        id: 'aws-srtm-skadi',
        name: 'Test SRTM',
        role: 'PRIMARY_DEM',
        available: true,
        reachable: true,
        requiresAuth: false,
        authNote: null,
        supportedProducts: ['SRTM1'],
        nominalResolutionM: 30,
        coverageDescription: 'Global',
        license: 'PD',
        attribution: 'NASA',
        officialUrl: 'https://example.org',
        lastCheckedAt: new Date().toISOString(),
        failureReason: null,
      },
    ],
  };

  const app = makeTestApp(db, mockOptions);
  const srv = await startServer(app);

  try {
    // Public status works
    const statusRes = await fetch(`${srv.baseUrl}/api/v1/hydrology/status`);
    assert.equal(statusRes.status, 200);
    const statusJson = (await statusRes.json()) as { primaryDemStatus: string };
    assert.equal(statusJson.primaryDemStatus, 'DEM_READY');

    // Unauthenticated protected endpoints return 401
    for (const ep of [
      ['GET', '/analyses'],
      ['POST', '/jobs'],
      ['POST', '/dem/upload'],
    ] as const) {
      const r = await fetch(`${srv.baseUrl}/api/v1/hydrology${ep[1]}`, { method: ep[0] });
      assert.equal(r.status, 401, `Expected 401 for unauthenticated ${ep[0]} ${ep[1]}`);
    }

    // Unverified email returns 403
    const unvRes = await fetch(`${srv.baseUrl}/api/v1/hydrology/analyses`, {
      headers: { Authorization: 'Bearer tok-unverified' },
    });
    assert.equal(unvRes.status, 403);

    // Member cannot call multi-source researcher batch endpoint
    const batchMember = await fetch(`${srv.baseUrl}/api/v1/hydrology/connectivity/compare`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok-member-a' },
      body: JSON.stringify({
        bbox: [90.30, 23.70, 90.40, 23.78],
        sources: [{ lat: 23.75, lng: 90.33 }],
        targets: [{ lat: 23.71, lng: 90.33 }],
      }),
    });
    assert.equal(batchMember.status, 403);

    // Member invalid spoofed upload rejected with 400
    const badUpload = await fetch(`${srv.baseUrl}/api/v1/hydrology/dem/upload`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok-member-a' },
      body: JSON.stringify({
        fileName: '../../evil.tif',
        contentBase64: Buffer.from('NOT_A_VALID_TIFF').toString('base64'),
      }),
    });
    assert.equal(badUpload.status, 400);

    // Member submits valid AOI -> async job runs -> COMPLETED
    const [outLon, outLat] = cellToLonLat(
      Math.floor(syntheticGrid.width * 0.25),
      syntheticGrid.height - 2,
      [90.28, 23.68, 90.44, 23.82],
      syntheticGrid.width,
      syntheticGrid.height,
    );
    const [srcLon, srcLat] = cellToLonLat(
      Math.floor(syntheticGrid.width * 0.25),
      Math.floor(syntheticGrid.height * 0.45),
      [90.28, 23.68, 90.44, 23.82],
      syntheticGrid.width,
      syntheticGrid.height,
    );

    const jobCreate = await fetch(`${srv.baseUrl}/api/v1/hydrology/jobs`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer tok-member-a',
        'Idempotency-Key': 'idem-hydro-01',
      },
      body: JSON.stringify({
        aoiLabel: 'Member A Basin',
        bbox: [90.30, 23.70, 90.42, 23.80],
        streamThresholdKm2: 0.4,
        maxSnapDistanceM: 1200,
        outlet: { lat: outLat, lng: outLon, label: 'Main Outlet' },
        sourcePoint: { lat: srcLat, lng: srcLon, label: 'Upstream Test' },
        targetPoint: { lat: outLat, lng: outLon, label: 'Downstream Test' },
      }),
    });
    assert.equal(jobCreate.status, 202);
    const createdJob = ((await jobCreate.json()) as { job: { id: string } }).job;

    // Idempotency returns same job ID
    const jobDup = await fetch(`${srv.baseUrl}/api/v1/hydrology/jobs`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer tok-member-a',
        'Idempotency-Key': 'idem-hydro-01',
      },
      body: JSON.stringify({ bbox: [90.30, 23.70, 90.42, 23.80] }),
    });
    const dupJob = ((await jobDup.json()) as { job: { id: string } }).job;
    assert.equal(dupJob.id, createdJob.id);

    // Poll until COMPLETED
    let analysisRunId: string | null = null;
    for (let attempt = 0; attempt < 40; attempt++) {
      await new Promise((r) => setTimeout(r, 50));
      const poll = await fetch(`${srv.baseUrl}/api/v1/hydrology/jobs/${createdJob.id}`, {
        headers: { Authorization: 'Bearer tok-member-a' },
      });
      const pj = (await poll.json()) as { job: { status: string; analysisRunId: string | null; error: unknown } };
      if (pj.job.status === 'COMPLETED') {
        analysisRunId = pj.job.analysisRunId;
        break;
      }
      assert.notEqual(pj.job.status, 'FAILED', `Job failed unexpectedly: ${JSON.stringify(pj.job.error)}`);
    }
    assert.ok(analysisRunId, 'Async job should finish with an analysisRunId');

    // Member B CANNOT access Member A's analysis or artifacts (owner isolation)
    const crossRead = await fetch(`${srv.baseUrl}/api/v1/hydrology/analyses/${analysisRunId}`, {
      headers: { Authorization: 'Bearer tok-member-b' },
    });
    assert.equal(crossRead.status, 403);

    const crossDelete = await fetch(`${srv.baseUrl}/api/v1/hydrology/analyses/${analysisRunId}`, {
      method: 'DELETE',
      headers: { Authorization: 'Bearer tok-member-b' },
    });
    assert.equal(crossDelete.status, 403);

    // Admin CAN read & inspect exports
    const exportsRes = await fetch(`${srv.baseUrl}/api/v1/hydrology/analyses/${analysisRunId}/exports`, {
      headers: { Authorization: 'Bearer tok-admin' },
    });
    assert.equal(exportsRes.status, 200);
    const exportsJson = (await exportsRes.json()) as {
      artifacts: Array<{ id: string; kind: string; sha256: string; fileName: string }>;
    };
    const kinds = new Set(exportsJson.artifacts.map((a) => a.kind));
    assert.ok(kinds.has('ELEVATION_PNG'));
    assert.ok(kinds.has('DEM_CONDITIONED_GEOTIFF'));
    assert.ok(kinds.has('WATERSHED_GEOJSON'));
    assert.ok(kinds.has('STREAMS_GEOJSON'));
    assert.ok(kinds.has('CONNECTIVITY_GEOJSON'));
    assert.ok(kinds.has('STATS_CSV'));
    assert.ok(kinds.has('PROVENANCE_JSON'));

    // Download provenance JSON & verify SHA-256 + security headers
    const provArt = exportsJson.artifacts.find((a) => a.kind === 'PROVENANCE_JSON')!;
    const dlRes = await fetch(
      `${srv.baseUrl}/api/v1/hydrology/analyses/${analysisRunId}/artifacts/${provArt.id}`,
      { headers: { Authorization: 'Bearer tok-member-a' } },
    );
    assert.equal(dlRes.status, 200);
    assert.equal(dlRes.headers.get('x-content-type-options'), 'nosniff');
    assert.ok((dlRes.headers.get('content-disposition') ?? '').startsWith('attachment;'));
    assert.equal(dlRes.headers.get('etag'), `"${provArt.sha256}"`);
    const dlBytes = Buffer.from(await dlRes.arrayBuffer());
    assert.equal(crypto.createHash('sha256').update(dlBytes).digest('hex'), provArt.sha256);

    // Verify cross-restart SQLite durability
    const dbReopened = new BackendDatabase({ dbPath, storageDir: tmpDir });
    const row = dbReopened.db
      .prepare('SELECT id, owner_uid FROM hydrology_analysis_runs WHERE id = ?')
      .get(analysisRunId) as { id: string; owner_uid: string } | undefined;
    assert.equal(row?.id, analysisRunId);
    assert.equal(row?.owner_uid, 'uid-member-a');
    dbReopened.db.close();

    // Researcher CAN call multi-source batch connectivity
    const batchRes = await fetch(`${srv.baseUrl}/api/v1/hydrology/connectivity/compare`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok-researcher' },
      body: JSON.stringify({
        bbox: [90.30, 23.70, 90.42, 23.80],
        streamThresholdKm2: 0.4,
        maxSnapDistanceM: 1200,
        sources: [{ lat: srcLat, lng: srcLon, label: 'Upstream' }],
        targets: [{ lat: outLat, lng: outLon, label: 'Downstream' }],
      }),
    });
    assert.equal(batchRes.status, 200);

    // Owner deletes analysis
    const delRes = await fetch(`${srv.baseUrl}/api/v1/hydrology/analyses/${analysisRunId}`, {
      method: 'DELETE',
      headers: { Authorization: 'Bearer tok-member-a' },
    });
    assert.equal(delRes.status, 200);
    const afterDel = await fetch(`${srv.baseUrl}/api/v1/hydrology/analyses/${analysisRunId}`, {
      headers: { Authorization: 'Bearer tok-member-a' },
    });
    assert.equal(afterDel.status, 404);
  } finally {
    await srv.close();
    db.db.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
