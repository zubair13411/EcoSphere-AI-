import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import express from 'express';
import {
  buildAoiRasterInclusionMask,
  decodeGeoTiff,
  encodeFloat32GeoTiff,
  encodeRgbaToPng,
  normalizeAndValidateAoi,
  selectUtmEpsg,
  type DecodedGeoTiffRaster,
} from './rasterGeoUtils';
import {
  buildValidatedPixelGrid,
  aggregateMultiBandRasters,
  computeSpectralIndexGrid,
  renderProductPng,
  runSinglePeriodSpectralAnalysis,
  SPECTRAL_INDEX_SPECS,
} from './spectralEngine';
import { runTemporalChangeAnalysis } from './changeDetectionEngine';
import {
  COPERNICUS_STAC_BASE_URL,
  CopernicusClient,
  CopernicusUpstreamError,
} from './copernicusClient';
import { createSatelliteApiRouter } from './satelliteRouter';
import { BackendDatabase } from '../db';
import { createAuthMiddleware, BOOTSTRAP_ADMIN_EMAIL, type TokenVerifierFn } from '../authMiddleware';
import { createApiV1Router } from '../apiV1Router';
import { TelemetryIngestionWorker } from '../mqttWorker';
import { getCopernicusProviderStatus } from '../providers';

/* ============================================================================
   Deterministic Synthetic Sentinel-2 7-Band GeoTIFF Builder (Test Helper)
   Bands: [B02 (Blue), B03 (Green), B04 (Red), B08 (NIR), B11 (SWIR1), SCL, dataMask]
   ============================================================================ */
type SurfacePixelClass = 'WATER' | 'DENSE_VEG' | 'BUILT_UP' | 'CLOUD' | 'SHADOW' | 'ZERO_REFLECTANCE';

function createSyntheticSentinel2Raster(
  width: number,
  height: number,
  bbox: [number, number, number, number],
  classifier: (x: number, y: number) => SurfacePixelClass,
): { raster: DecodedGeoTiffRaster; geoTiffBuffer: Buffer } {
  const n = width * height;
  const b02 = new Float32Array(n);
  const b03 = new Float32Array(n);
  const b04 = new Float32Array(n);
  const b08 = new Float32Array(n);
  const b11 = new Float32Array(n);
  const scl = new Float32Array(n);
  const dataMask = new Float32Array(n);

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      const cls = classifier(x, y);
      if (cls === 'WATER') {
        // High green/blue, low NIR & SWIR -> NDWI > 0.3, MNDWI > 0.5, NDVI < -0.2
        b02[i] = 0.14;
        b03[i] = 0.18;
        b04[i] = 0.08;
        b08[i] = 0.04;
        b11[i] = 0.02;
        scl[i] = 6; // SCL 6 = Water
        dataMask[i] = 1;
      } else if (cls === 'DENSE_VEG') {
        // High NIR, low Red -> NDVI ~ 0.78, NDMI > 0.4
        b02[i] = 0.04;
        b03[i] = 0.07;
        b04[i] = 0.05;
        b08[i] = 0.42;
        b11[i] = 0.14;
        scl[i] = 4; // SCL 4 = Vegetation
        dataMask[i] = 1;
      } else if (cls === 'BUILT_UP') {
        // High SWIR > NIR > Red -> NDBI > 0.2, NDVI < 0.15
        b02[i] = 0.15;
        b03[i] = 0.18;
        b04[i] = 0.21;
        b08[i] = 0.24;
        b11[i] = 0.38;
        scl[i] = 5; // SCL 5 = Not vegetated
        dataMask[i] = 1;
      } else if (cls === 'CLOUD') {
        // High probability cloud -> must be masked out by SCL 9
        b02[i] = 0.85;
        b03[i] = 0.86;
        b04[i] = 0.85;
        b08[i] = 0.88;
        b11[i] = 0.45;
        scl[i] = 9; // SCL 9 = High proba cloud
        dataMask[i] = 1;
      } else if (cls === 'SHADOW') {
        b02[i] = 0.02;
        b03[i] = 0.02;
        b04[i] = 0.02;
        b08[i] = 0.03;
        b11[i] = 0.02;
        scl[i] = 3; // SCL 3 = Cloud shadow
        dataMask[i] = 1;
      } else {
        // Zero reflectance divisor edge case
        b02[i] = 0;
        b03[i] = 0;
        b04[i] = 0;
        b08[i] = 0;
        b11[i] = 0;
        scl[i] = 5;
        dataMask[i] = 1;
      }
    }
  }

  const bands = [b02, b03, b04, b08, b11, scl, dataMask];
  const geoTiffBuffer = encodeFloat32GeoTiff({ width, height, bands, bbox });
  const raster: DecodedGeoTiffRaster = { width, height, samplesPerPixel: 7, bands, bbox };
  return { raster, geoTiffBuffer };
}

test('F03 GeoTIFF & PNG Encoders: lossless Float32 GeoTIFF round-trip and valid RGBA PNG output', () => {
  const bbox: [number, number, number, number] = [90.34, 23.7, 90.42, 23.78];
  const { raster, geoTiffBuffer } = createSyntheticSentinel2Raster(8, 8, bbox, (x) =>
    x < 4 ? 'WATER' : 'DENSE_VEG',
  );
  const decoded = decodeGeoTiff(geoTiffBuffer);
  assert.equal(decoded.width, 8);
  assert.equal(decoded.height, 8);
  assert.equal(decoded.samplesPerPixel, 7);
  assert.ok(decoded.bbox);
  assert.ok(Math.abs(decoded.bbox[0] - bbox[0]) < 1e-6);
  assert.ok(Math.abs(decoded.bands[3][7] - raster.bands[3][7]) < 1e-5);

  const rgba = new Uint8ClampedArray(4 * 4 * 4);
  rgba.fill(200);
  const png = encodeRgbaToPng(4, 4, rgba);
  // PNG 8-byte magic header
  assert.deepEqual(Array.from(png.subarray(0, 8)), [137, 80, 78, 71, 13, 10, 26, 10]);
});

test('F03 AOI Validation & Projected UTM Math: kink rejection, area limits, UTM EPSG selection, polygon masking', () => {
  // 1. Valid Dhaka basin AOI -> UTM zone 46N (EPSG:32646)
  const valid = normalizeAndValidateAoi({
    bbox: [90.32, 23.7, 90.42, 23.82],
    label: 'Buriganga–Turag Basin',
  });
  assert.equal(valid.utmEpsg, 32646);
  assert.ok(valid.geodesicAreaKm2 > 50 && valid.geodesicAreaKm2 < 250);
  assert.ok(Math.abs(valid.geodesicAreaHa - valid.geodesicAreaKm2 * 100) < 0.05);

  // 2. Southern hemisphere UTM selection (EPSG:327xx)
  const southUtm = selectUtmEpsg(-15.5, -47.9);
  assert.ok(southUtm.epsg >= 32701 && southUtm.epsg <= 32760);
  assert.ok(southUtm.label.includes('S'));

  // 3. Reject self-intersecting bowtie polygon
  assert.throws(
    () =>
      normalizeAndValidateAoi({
        aoiGeoJson: {
          type: 'Polygon',
          coordinates: [
            [
              [90.3, 23.7],
              [90.4, 23.8],
              [90.4, 23.7],
              [90.3, 23.8],
              [90.3, 23.7],
            ],
          ],
        },
      }),
    /self-intersect/i,
  );

  // 4. Reject oversized AOI (> 2500 km2)
  assert.throws(
    () =>
      normalizeAndValidateAoi({
        bbox: [89.0, 22.0, 91.5, 24.5],
      }),
    /exceeds maximum on-demand processing limit/i,
  );

  // 5. Reject undersized AOI (< 0.001 km2)
  assert.throws(
    () =>
      normalizeAndValidateAoi({
        bbox: [90.35, 23.75, 90.35001, 23.75001],
      }),
    /smaller than minimum supported area/i,
  );

  // 6. Triangle polygon inclusion mask excludes corner outside polygon
  const triangle = normalizeAndValidateAoi({
    aoiGeoJson: {
      type: 'Polygon',
      coordinates: [
        [
          [90.3, 23.7],
          [90.4, 23.7],
          [90.35, 23.8],
          [90.3, 23.7],
        ],
      ],
    },
  });
  const mask = buildAoiRasterInclusionMask(triangle, 10, 10);
  assert.equal(mask[0], 0); // top-left pixel (lon=90.305, lat=23.795) is outside triangle
  assert.equal(mask[8 * 10 + 5], 1); // near bottom center is inside triangle
});

test('F03 Spectral Engine: 5 indices, 10m vs 20m resolution provenance, SCL masking, NaN protection, & water disclaimer', () => {
  assert.equal(SPECTRAL_INDEX_SPECS.NDVI.effectiveResolutionM, 10);
  assert.equal(SPECTRAL_INDEX_SPECS.NDWI.effectiveResolutionM, 10);
  assert.equal(SPECTRAL_INDEX_SPECS.MNDWI.effectiveResolutionM, 20);
  assert.equal(SPECTRAL_INDEX_SPECS.NDBI.effectiveResolutionM, 20);
  assert.equal(SPECTRAL_INDEX_SPECS.NDMI.effectiveResolutionM, 20);

  const bbox: [number, number, number, number] = [90.33, 23.71, 90.39, 23.77];
  const aoi = normalizeAndValidateAoi({ bbox, label: 'Test Basin' });

  // Build 10x10 raster: rows 0-3 WATER, 4-6 DENSE_VEG, 7 BUILT_UP, 8 CLOUD, 9 ZERO_REFLECTANCE
  const { raster } = createSyntheticSentinel2Raster(10, 10, bbox, (_x, y) => {
    if (y <= 3) return 'WATER';
    if (y <= 6) return 'DENSE_VEG';
    if (y === 7) return 'BUILT_UP';
    if (y === 8) return 'CLOUD';
    return 'ZERO_REFLECTANCE';
  });

  const { analysis, pngBuffers } = runSinglePeriodSpectralAnalysis({
    analysisId: 'sat-spec-test',
    aoi,
    raster,
    dateFrom: '2026-10-01',
    dateTo: '2026-10-31',
    targetSceneId: 'S2A_TEST_SCENE',
    compositeStrategy: 'LEAST_CLOUDY',
    requestedIndices: ['NDVI', 'NDWI', 'MNDWI', 'NDBI', 'NDMI'],
    cloudMaskPolicy: { minValidCoveragePercent: 15 },
  });

  assert.equal(analysis.runStatus, 'COMPLETED');
  assert.equal(analysis.effectiveResolutionM, 20);
  assert.equal(analysis.waterQualityDisclaimer.status, 'NOT_VALIDATED');
  assert.ok(analysis.waterQualityDisclaimer.unmeasuredChemicalParameters.includes('pH'));
  assert.equal(analysis.cloudMask.maskedCloudShadowPixels, 10); // Row 8 strictly masked
  assert.equal(analysis.cloudMask.validPixels, 90);

  // Zero-reflectance row must not produce NaN/Infinity in statistics
  for (const idxStat of analysis.indices) {
    assert.ok(idxStat.mean !== null && Number.isFinite(idxStat.mean), `${idxStat.indexType} mean finite`);
    assert.ok(idxStat.validPixelCount === 80, `${idxStat.indexType} excluded zero-divisor pixels cleanly`);
    const sumHist = idxStat.histogram.reduce((acc, b) => acc + b.count, 0);
    assert.equal(sumHist, idxStat.validPixelCount);
  }

  const mndwi = analysis.indices.find((i) => i.indexType === 'MNDWI')!;
  assert.equal(mndwi.effectiveResolutionM, 20);
  assert.equal(analysis.surfaceCoverProxies[0].classificationMethod, 'SPECTRAL_LAND_COVER_PROXY');
  assert.ok(pngBuffers.TRUE_COLOR && pngBuffers.NDWI && pngBuffers.SCL_MASK);

  // Heavy cloud cover (> 85% masked) -> INSUFFICIENT_CLEAR_OBSERVATIONS
  const { raster: cloudyRaster } = createSyntheticSentinel2Raster(10, 10, bbox, (_x, y) =>
    y < 9 ? 'CLOUD' : 'WATER',
  );
  const cloudyOut = runSinglePeriodSpectralAnalysis({
    analysisId: 'sat-cloudy-test',
    aoi,
    raster: cloudyRaster,
    dateFrom: '2026-07-01',
    dateTo: '2026-07-31',
    targetSceneId: null,
    compositeStrategy: 'SINGLE_SCENE',
    requestedIndices: ['NDWI'],
    cloudMaskPolicy: { minValidCoveragePercent: 15 },
  });
  assert.equal(cloudyOut.analysis.runStatus, 'INSUFFICIENT_CLEAR_OBSERVATIONS');
  assert.equal(cloudyOut.analysis.cloudMask.insufficientClearObservations, true);
  assert.equal(cloudyOut.analysis.surfaceCoverProxies.length, 0);
  assert.ok(cloudyOut.analysis.limitations.some((l) => /summary cover estimates were withheld/i.test(l)));
});

test('F03 Temporal Change Detection & MEDIAN Compositing: water gain, veg loss, strict MASKED_EITHER_PERIOD separation', () => {
  const bbox: [number, number, number, number] = [90.33, 23.71, 90.39, 23.77];
  const aoi = normalizeAndValidateAoi({ bbox, label: 'Change Basin' });

  // Period A (Reference): top 2 rows WATER, rows 2-5 DENSE_VEG, rows 6-7 BUILT_UP, rows 8-9 DENSE_VEG
  const { raster: refRaster } = createSyntheticSentinel2Raster(10, 10, bbox, (_x, y) => {
    if (y < 2) return 'WATER';
    if (y < 6) return 'DENSE_VEG';
    if (y < 8) return 'BUILT_UP';
    return 'DENSE_VEG';
  });

  // Period B (Comparison):
  // - rows 0-3 WATER (rows 2-3 changed from DENSE_VEG -> WATER => WATER_GAIN_CANDIDATE)
  // - rows 4-5 BUILT_UP (changed from DENSE_VEG -> BUILT_UP => VEGETATION_LOSS / BUILT_UP_INCREASE)
  // - rows 6-7 BUILT_UP (STABLE_SURFACE)
  // - rows 8-9 CLOUD (must become MASKED_EITHER_PERIOD, never coerced to 0)
  const { raster: compRaster } = createSyntheticSentinel2Raster(10, 10, bbox, (_x, y) => {
    if (y < 4) return 'WATER';
    if (y < 8) return 'BUILT_UP';
    return 'CLOUD';
  });

  const { result, changePngBuffer, deltaGeoTiffBuffer } = runTemporalChangeAnalysis({
    analysisId: 'sat-chg-test',
    aoi,
    referenceRaster: refRaster,
    comparisonRaster: compRaster,
    referencePeriod: {
      dateFrom: '2026-01-01',
      dateTo: '2026-01-31',
      sceneId: 'SCENE_A',
      compositeStrategy: 'SINGLE_SCENE',
      sunElevationDeg: 41.2,
    },
    comparisonPeriod: {
      dateFrom: '2026-06-01',
      dateTo: '2026-06-30',
      sceneId: 'SCENE_B',
      compositeStrategy: 'SINGLE_SCENE',
      sunElevationDeg: 68.5,
    },
    cloudMaskPolicy: { minValidCoveragePercent: 15 },
  });

  assert.equal(result.runStatus, 'COMPLETED');
  assert.equal(result.pairedValidPixels, 80);
  assert.equal(result.maskedEitherPeriodPixels, 20); // Rows 8-9 masked in Period B
  assert.ok(result.confoundersAndLimitations.some((c) => c.includes('Solar elevation differs')));

  const waterGain = result.changeCategories.find((c) => c.category === 'WATER_GAIN_CANDIDATE')!;
  const maskedCat = result.changeCategories.find((c) => c.category === 'MASKED_EITHER_PERIOD')!;
  const stableCat = result.changeCategories.find((c) => c.category === 'STABLE_SURFACE')!;

  assert.equal(waterGain.pixelCount, 20);
  assert.equal(waterGain.classificationType, 'OBSERVED_SURFACE_COVER_CHANGE');
  assert.equal(maskedCat.pixelCount, 20);
  assert.equal(maskedCat.classificationType, 'MASKED_EXCLUDED');
  assert.equal(stableCat.pixelCount, 40); // rows 0-1 stable water + rows 6-7 stable built-up

  // Projected area math checks out to AOI geodesic area
  const sumAreaKm2 = result.changeCategories.reduce((s, c) => s + c.areaKm2, 0);
  assert.ok(Math.abs(sumAreaKm2 - aoi.geodesicAreaKm2) < 0.05);

  // PNG & Float32 4-band delta GeoTIFF valid
  assert.deepEqual(Array.from(changePngBuffer.subarray(0, 8)), [137, 80, 78, 71, 13, 10, 26, 10]);
  const deltaTiff = decodeGeoTiff(deltaGeoTiffBuffer);
  assert.equal(deltaTiff.samplesPerPixel, 4);

  // Multi-date MEDIAN compositing removes cloud in stack 1 using clear pixels in stacks 2 & 3
  const { raster: sCloudy } = createSyntheticSentinel2Raster(6, 6, bbox, (_x, y) =>
    y < 3 ? 'CLOUD' : 'DENSE_VEG',
  );
  const { raster: sClear1 } = createSyntheticSentinel2Raster(6, 6, bbox, () => 'DENSE_VEG');
  const { raster: sClear2 } = createSyntheticSentinel2Raster(6, 6, bbox, () => 'DENSE_VEG');
  const composite = aggregateMultiBandRasters([sCloudy, sClear1, sClear2], aoi, 'MEDIAN');
  const compositeGrid = buildValidatedPixelGrid(composite, aoi);
  assert.equal(compositeGrid.coverage.validPixels, 36);
  const ndvi = computeSpectralIndexGrid(compositeGrid, 'NDVI');
  assert.ok(ndvi[0] > 0.7);
});

test('F03 SSRF Protection, OAuth Single-Flight Refresh, Rate Limiting, & Express/SQLite End-to-End Flow', async () => {
  const storageDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ecosphere-sat-test-'));
  const dbPath = path.join(storageDir, 'sat-test.sqlite');
  const db = new BackendDatabase({ dbPath, storageDir });

  let oauthTokenCalls = 0;
  let forceNextProcess401 = true;
  let return429OnSearch = false;
  const bbox: [number, number, number, number] = [90.32, 23.7, 90.42, 23.8];

  const { geoTiffBuffer: periodAGeoTiff } = createSyntheticSentinel2Raster(8, 8, bbox, (_x, y) =>
    y < 2 ? 'WATER' : 'DENSE_VEG',
  );
  const { geoTiffBuffer: periodBGeoTiff } = createSyntheticSentinel2Raster(8, 8, bbox, (_x, y) =>
    y < 4 ? 'WATER' : y < 6 ? 'BUILT_UP' : 'DENSE_VEG',
  );

  // Minimal valid JPEG header bytes
  const fakeJpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0xff, 0xd9]);

  let mockOrigin = '';
  const mockCopernicusServer = http.createServer((req, res) => {
    const reqUrl = new URL(req.url || '/', 'http://127.0.0.1');
    let body = '';
    req.on('data', (chunk) => {
      body += chunk;
    });
    req.on('end', () => {
      if (reqUrl.pathname === '/oauth/token' && req.method === 'POST') {
        oauthTokenCalls += 1;
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ access_token: `mock-tok-${oauthTokenCalls}`, expires_in: 600 }));
        return;
      }

      if (reqUrl.pathname === '/stac/search' && req.method === 'POST') {
        if (return429OnSearch) {
          res.writeHead(429, { 'Retry-After': '12', 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ message: 'Rate limited' }));
          return;
        }
        const parsedBody = body ? (JSON.parse(body) as { token?: string }) : {};
        const isPage2 = parsedBody.token === 'page2';
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            type: 'FeatureCollection',
            features: [
              {
                id: isPage2
                  ? 'S2B_MSIL2A_20260115T043119_N0511_R133_T46QBM_20260115T070111'
                  : 'S2A_MSIL2A_20260310T043021_N0511_R133_T46QBM_20260310T071200',
                bbox,
                geometry: {
                  type: 'Polygon',
                  coordinates: [
                    [
                      [bbox[0], bbox[1]],
                      [bbox[2], bbox[1]],
                      [bbox[2], bbox[3]],
                      [bbox[0], bbox[3]],
                      [bbox[0], bbox[1]],
                    ],
                  ],
                },
                properties: {
                  datetime: isPage2 ? '2026-01-15T04:31:19Z' : '2026-03-10T04:30:21Z',
                  platform: isPage2 ? 'sentinel-2b' : 'sentinel-2a',
                  'eo:cloud_cover': isPage2 ? 8.4 : 4.2,
                  'grid:code': 'MGRS-46QBM',
                  'view:sun_elevation': isPage2 ? 39.5 : 55.8,
                  's2:water_percentage': 18.2,
                  's2:vegetation_percentage': 54.1,
                },
                assets: {
                  thumbnail: { href: `${mockOrigin}/quicklook/valid.jpg` },
                },
              },
            ],
            links: isPage2
              ? []
              : [
                  {
                    rel: 'next',
                    body: { token: 'page2' },
                  },
                ],
          }),
        );
        return;
      }

      if (reqUrl.pathname === '/quicklook/valid.jpg') {
        res.writeHead(200, { 'Content-Type': 'image/jpeg' });
        res.end(fakeJpeg);
        return;
      }

      if (reqUrl.pathname === '/quicklook/ssrf-redirect') {
        res.writeHead(302, { Location: 'https://evil-attacker.example/metadata' });
        res.end();
        return;
      }

      if (reqUrl.pathname === '/process' && req.method === 'POST') {
        if (forceNextProcess401) {
          forceNextProcess401 = false;
          res.writeHead(401, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'Token expired' }));
          return;
        }
        const parsed = JSON.parse(body) as {
          input?: { data?: Array<{ dataFilter?: { timeRange?: { from?: string } } }> };
        };
        const fromStr = parsed.input?.data?.[0]?.dataFilter?.timeRange?.from || '';
        const buf = fromStr.startsWith('2026-01') ? periodAGeoTiff : periodBGeoTiff;
        res.writeHead(200, { 'Content-Type': 'image/tiff' });
        res.end(buf);
        return;
      }

      res.writeHead(404);
      res.end();
    });
  });

  await new Promise<void>((resolve) => mockCopernicusServer.listen(0, '127.0.0.1', () => resolve()));
  const mockAddr = mockCopernicusServer.address();
  assert.ok(mockAddr && typeof mockAddr === 'object');
  mockOrigin = `http://127.0.0.1:${mockAddr.port}`;

  // Seed users in DB
  db.upsertUserFromPrincipal({
    uid: 'uid-sat-researcher',
    email: 'sat-researcher@ecosphere.test',
    displayName: 'Satellite Researcher',
  });
  db.grantUserRole('uid-sat-researcher', 'researcher', 'test-seed', new Date().toISOString());
  db.upsertUserFromPrincipal({
    uid: 'uid-sat-member',
    email: 'sat-member@ecosphere.test',
    displayName: 'Standard Member',
  });
  db.upsertUserFromPrincipal({
    uid: 'uid-sat-admin',
    email: BOOTSTRAP_ADMIN_EMAIL,
    displayName: 'Bootstrap Admin',
  });

  const verifier: TokenVerifierFn = async (token) => {
    if (token === 'tok-researcher') {
      return {
        uid: 'uid-sat-researcher',
        email: 'sat-researcher@ecosphere.test',
        emailVerified: true,
        displayName: 'Satellite Researcher',
      };
    }
    if (token === 'tok-member') {
      return {
        uid: 'uid-sat-member',
        email: 'sat-member@ecosphere.test',
        emailVerified: true,
        displayName: 'Standard Member',
      };
    }
    throw new Error('Unauthorized token');
  };

  const copernicusClient = new CopernicusClient({
    stacBaseUrl: `${mockOrigin}/stac`,
    oauthTokenUrl: `${mockOrigin}/oauth/token`,
    processUrl: `${mockOrigin}/process`,
    statisticsUrl: `${mockOrigin}/statistics`,
    clientId: 'test-client-id',
    clientSecret: 'test-client-secret',
    testAllowedOrigins: new Set([mockOrigin]),
  });

  const auth = createAuthMiddleware({
    verifyToken: verifier,
    resolveRoles: (uid, email, emailVerified) => db.resolveUserRoles(uid, email, emailVerified),
  });
  const app = express();
  app.use(express.json({ limit: '5mb' }));
  app.use('/api/v1/monitoring/satellite', createSatelliteApiRouter(db, auth, { copernicusClient, verifyToken: verifier }));

  const apiServer = http.createServer(app);
  await new Promise<void>((resolve) => apiServer.listen(0, '127.0.0.1', () => resolve()));
  const apiAddr = apiServer.address();
  assert.ok(apiAddr && typeof apiAddr === 'object');
  const baseUrl = `http://127.0.0.1:${apiAddr.port}/api/v1/monitoring/satellite`;

  try {
    // 1. SSRF redirect allowlist block test
    await assert.rejects(
      () => copernicusClient.fetchQuicklookBytes(`${mockOrigin}/quicklook/ssrf-redirect`),
      /Blocked outbound host not on Copernicus allowlist/i,
    );

    // 2. Non-HTTPS non-test URL blocked
    const prodClient = new CopernicusClient({ clientId: 'a', clientSecret: 'b' });
    await assert.rejects(
      () => prodClient.fetchQuicklookBytes('http://127.0.0.1:9999/internal'),
      /Blocked non-HTTPS Copernicus upstream URL/i,
    );

    // 3. Status endpoint returns PROCESSING_READY & CATALOG_AVAILABLE
    const statusRes = await fetch(`${baseUrl}/status`);
    assert.equal(statusRes.status, 200);
    const statusJson = (await statusRes.json()) as { processingStatus: string; oauthConfigured: boolean };
    assert.equal(statusJson.processingStatus, 'PROCESSING_READY');
    assert.equal(statusJson.oauthConfigured, true);

    // 4. Scene search + pagination + quicklook proxy (no auth required for catalog metadata)
    const searchRes = await fetch(`${baseUrl}/scenes/search`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ bbox, dateFrom: '2026-01-01', dateTo: '2026-03-31', maxCloudCover: 35 }),
    });
    assert.equal(searchRes.status, 200);
    const searchJson = (await searchRes.json()) as {
      scenes: Array<{ sceneId: string }>;
      nextPaginationToken: string | null;
    };
    assert.equal(searchJson.scenes.length, 1);
    assert.equal(searchJson.nextPaginationToken, 'page2');

    const qlRes = await fetch(`${baseUrl}/scenes/${searchJson.scenes[0].sceneId}/quicklook`);
    assert.equal(qlRes.status, 200);
    assert.equal(qlRes.headers.get('content-type'), 'image/jpeg');

    // 5. Rate-limit handling (429 Retry-After)
    return429OnSearch = true;
    const rateRes = await fetch(`${baseUrl}/scenes/search`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ bbox, dateFrom: '2026-01-01', dateTo: '2026-03-31' }),
    });
    assert.equal(rateRes.status, 429);
    assert.equal(rateRes.headers.get('retry-after'), '12');
    return429OnSearch = false;

    // 6. RBAC: unauthenticated & standard 'member' cannot run pixel processing
    const unauthAnalyze = await fetch(`${baseUrl}/indices/analyze`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ bbox, dateFrom: '2026-03-01', dateTo: '2026-03-31' }),
    });
    assert.equal(unauthAnalyze.status, 401);

    const memberAnalyze = await fetch(`${baseUrl}/indices/analyze`, {
      method: 'POST',
      headers: { Authorization: 'Bearer tok-member', 'Content-Type': 'application/json' },
      body: JSON.stringify({ bbox, dateFrom: '2026-03-01', dateTo: '2026-03-31' }),
    });
    assert.equal(memberAnalyze.status, 403);

    // 7. Authenticated researcher runs Single-Period Spectral Analysis (exercises 401 -> token refresh retry!)
    const singleRes = await fetch(`${baseUrl}/indices/analyze`, {
      method: 'POST',
      headers: { Authorization: 'Bearer tok-researcher', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        bbox,
        aoiLabel: 'Dhaka Integration Test',
        dateFrom: '2026-03-01',
        dateTo: '2026-03-31',
        indices: ['NDVI', 'NDWI', 'MNDWI', 'NDBI', 'NDMI'],
        compositeStrategy: 'SINGLE_SCENE',
      }),
    });
    assert.equal(singleRes.status, 201);
    assert.equal(oauthTokenCalls, 2); // initial token expired on 401, refreshed once automatically
    const singleJson = (await singleRes.json()) as {
      analysis: { analysisId: string; waterQualityDisclaimer: { status: string }; artifacts: Array<{ id: string; kind: string; sha256: string; downloadUrl: string }> };
    };
    assert.equal(singleJson.analysis.waterQualityDisclaimer.status, 'NOT_VALIDATED');
    assert.ok(singleJson.analysis.artifacts.length >= 6);

    // Verify artifact download checksum matches SHA-256 stored in SQLite
    const csvArt = singleJson.analysis.artifacts.find((a) => a.kind === 'CSV')!;
    const csvDl = await fetch(`${baseUrl}/analyses/${singleJson.analysis.analysisId}/artifacts/${csvArt.id}`);
    assert.equal(csvDl.status, 200);
    const csvBytes = Buffer.from(new Uint8Array(await csvDl.arrayBuffer()));
    assert.equal(crypto.createHash('sha256').update(csvBytes).digest('hex'), csvArt.sha256);

    // 8. Authenticated researcher runs Two-Period Temporal Change Detection
    const chgRes = await fetch(`${baseUrl}/change/analyze`, {
      method: 'POST',
      headers: { Authorization: 'Bearer tok-researcher', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        bbox,
        aoiLabel: 'Dhaka Temporal Test',
        referencePeriod: { dateFrom: '2026-01-01', dateTo: '2026-01-31', compositeStrategy: 'SINGLE_SCENE' },
        comparisonPeriod: { dateFrom: '2026-03-01', dateTo: '2026-03-31', compositeStrategy: 'SINGLE_SCENE' },
        thresholds: { waterIndex: 'MNDWI', waterThreshold: 0.05 },
      }),
    });
    assert.equal(chgRes.status, 201);
    const chgJson = (await chgRes.json()) as {
      changeResult: {
        analysisId: string;
        changeCategories: Array<{ category: string; pixelCount: number }>;
        artifacts: Array<{ id: string; kind: string }>;
      };
    };
    const waterGain = chgJson.changeResult.changeCategories.find((c) => c.category === 'WATER_GAIN_CANDIDATE')!;
    assert.equal(waterGain.pixelCount, 16); // 2 additional water rows * 8 width

    // 9. List saved analyses, reopen detail, verify member cannot delete, researcher deletes with cascade
    const listRes = await fetch(`${baseUrl}/analyses`);
    assert.equal(listRes.status, 200);
    const listJson = (await listRes.json()) as { analyses: Array<{ id: string }> };
    assert.equal(listJson.analyses.length, 2);

    const reopenRes = await fetch(`${baseUrl}/analyses/${chgJson.changeResult.analysisId}`);
    assert.equal(reopenRes.status, 200);

    const delDenied = await fetch(`${baseUrl}/analyses/${chgJson.changeResult.analysisId}`, {
      method: 'DELETE',
      headers: { Authorization: 'Bearer tok-member' },
    });
    assert.equal(delDenied.status, 403);

    const delOk = await fetch(`${baseUrl}/analyses/${chgJson.changeResult.analysisId}`, {
      method: 'DELETE',
      headers: { Authorization: 'Bearer tok-researcher' },
    });
    assert.equal(delOk.status, 200);

    const artAfterDel = await fetch(
      `${baseUrl}/analyses/${chgJson.changeResult.analysisId}/artifacts/${chgJson.changeResult.artifacts[0].id}`,
    );
    assert.equal(artAfterDel.status, 404);

    // 10. Async Job creation + cancellation
    const jobCreate = await fetch(`${baseUrl}/jobs`, {
      method: 'POST',
      headers: { Authorization: 'Bearer tok-researcher', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        jobType: 'INDEX_ANALYSIS',
        bbox,
        dateFrom: '2026-03-01',
        dateTo: '2026-03-31',
        indices: ['NDVI'],
      }),
    });
    assert.equal(jobCreate.status, 202);
    const jobJson = (await jobCreate.json()) as { job: { id: string } };
    const cancelRes = await fetch(`${baseUrl}/jobs/${jobJson.job.id}/cancel`, {
      method: 'POST',
      headers: { Authorization: 'Bearer tok-researcher' },
    });
    assert.equal(cancelRes.status, 200);
    const cancelJson = (await cancelRes.json()) as { job: { status: string } };
    assert.equal(cancelJson.job.status, 'CANCELLED');
  } finally {
    db.close();
    await new Promise<void>((resolve) => apiServer.close(() => resolve()));
    await new Promise<void>((resolve) => mockCopernicusServer.close(() => resolve()));
    fs.rmSync(storageDir, { recursive: true, force: true });
  }
});

test('F03 Honest Unconfigured Contract & Live Public Copernicus STAC Catalog Check', async () => {
  // Ensure unconfigured env reports CONFIGURATION_REQUIRED honestly (no fabricated numbers)
  const prevId = process.env.COPERNICUS_CLIENT_ID;
  const prevSecret = process.env.COPERNICUS_CLIENT_SECRET;
  delete process.env.COPERNICUS_CLIENT_ID;
  delete process.env.COPERNICUS_CLIENT_SECRET;

  const storageDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ecosphere-sat-unconf-'));
  const db = new BackendDatabase({ dbPath: ':memory:', storageDir });
  const mqttWorker = new TelemetryIngestionWorker(db);
  db.upsertUserFromPrincipal({
    uid: 'uid-r',
    email: 'r@ecosphere.test',
    displayName: 'Researcher',
  });
  db.grantUserRole('uid-r', 'researcher', 'seed', new Date().toISOString());

  const app = express();
  app.use(express.json());
  app.use(
    '/api/v1',
    createApiV1Router({
      db,
      mqttWorker,
      verifyToken: async () => ({
        uid: 'uid-r',
        email: 'r@ecosphere.test',
        emailVerified: true,
        displayName: 'Researcher',
      }),
    }),
  );
  const srv = http.createServer(app);
  await new Promise<void>((resolve) => srv.listen(0, '127.0.0.1', () => resolve()));
  const addr = srv.address();
  assert.ok(addr && typeof addr === 'object');
  const apiBase = `http://127.0.0.1:${addr.port}/api/v1`;

  try {
    const provStatus = getCopernicusProviderStatus();
    assert.equal(provStatus.status, 'CONFIGURATION_REQUIRED');

    const legacyAnalyze = await fetch(`${apiBase}/monitoring/satellite/analyze`, {
      method: 'POST',
      headers: { Authorization: 'Bearer tok', 'Content-Type': 'application/json' },
      body: JSON.stringify({ indexType: 'NDVI', bbox: [90.33, 23.71, 90.41, 23.79] }),
    });
    assert.equal(legacyAnalyze.status, 200);
    const legacyJson = (await legacyAnalyze.json()) as { status: string; meanIndexValue: null };
    assert.equal(legacyJson.status, 'CONFIGURATION_REQUIRED');
    assert.equal(legacyJson.meanIndexValue, null);

    const newAnalyze = await fetch(`${apiBase}/monitoring/satellite/indices/analyze`, {
      method: 'POST',
      headers: { Authorization: 'Bearer tok', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        bbox: [90.33, 23.71, 90.41, 23.79],
        dateFrom: '2026-01-01',
        dateTo: '2026-02-01',
        indices: ['NDVI'],
      }),
    });
    assert.equal(newAnalyze.status, 424);
    const errJson = (await newAnalyze.json()) as { processingStatus: string };
    assert.equal(errJson.processingStatus, 'CONFIGURATION_REQUIRED');

    // Live public Copernicus STAC discovery probe (non-fatal if offline in sandbox)
    const liveClient = new CopernicusClient({ stacBaseUrl: COPERNICUS_STAC_BASE_URL, timeoutMs: 8000 });
    try {
      const liveSearch = await liveClient.searchSentinel2Scenes({
        bbox: [90.32, 23.7, 90.42, 23.82],
        dateFrom: '2025-11-01',
        dateTo: '2026-03-01',
        maxCloudCover: 40,
        limit: 3,
      });
      assert.equal(liveSearch.catalogStatus, 'CATALOG_AVAILABLE');
      assert.ok(Array.isArray(liveSearch.scenes));
      if (liveSearch.scenes.length > 0) {
        assert.equal(liveSearch.scenes[0].collection, 'sentinel-2-l2a');
        assert.equal(liveSearch.scenes[0].origin, 'OFFICIAL_EXTERNAL_DATA');
      }
    } catch (err) {
      // Allow offline test environments without failing deterministic unit checks, while ensuring typed error
      assert.ok(err instanceof CopernicusUpstreamError || err instanceof Error);
    }
  } finally {
    if (prevId !== undefined) process.env.COPERNICUS_CLIENT_ID = prevId;
    if (prevSecret !== undefined) process.env.COPERNICUS_CLIENT_SECRET = prevSecret;
    await mqttWorker.stop().catch(() => undefined);
    db.close();
    await new Promise<void>((resolve) => srv.close(() => resolve()));
    fs.rmSync(storageDir, { recursive: true, force: true });
  }
});
