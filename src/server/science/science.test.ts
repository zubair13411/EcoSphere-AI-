import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import { createAuthMiddleware, type TokenVerifierFn } from '../authMiddleware';
import { BackendDatabase } from '../db';
import { computeCalibrationErrorMetrics, deriveCalibrationStatus } from './calibrationEngine';
import { buildMeasurementsCsv, buildSimpleLabPdfBuffer, parseCsvText } from './csvImportExportEngine';
import { detectMeasurementDuplicate, evaluateMeasurementQaQc } from './qaqcEngine';
import { createScienceMeasurementsRouter } from './scienceRouter';
import type {
  ScienceCalibrationRecord,
  ScienceInstrumentRecord,
  ScienceMeasurementRecord,
} from './scienceTypes';
import {
  normalizeScientificTimestamp,
  resolveWatershedAssociationForPoint,
  validateSpatialMetadata,
} from './timestampSpatialEngine';
import {
  calculateMeasurementUncertainty,
  computeReplicateGroupStatistics,
} from './uncertaintyStatisticsEngine';
import { convertToCanonicalUnit, DEFAULT_PARAMETER_DEFINITIONS } from './unitEngine';

function makeBaseMeasurement(overrides: Partial<ScienceMeasurementRecord> = {}): ScienceMeasurementRecord {
  return {
    id: 'meas-test-1',
    parameter: 'PH',
    value: 7.12,
    originalValue: 7.12,
    originalUnit: 'dimensionless',
    canonicalValue: 7.12,
    canonicalUnit: 'dimensionless',
    measuredAt: '2026-12-20T06:00:00.000Z',
    originalTimestamp: '2026-12-20T12:00:00+06:00',
    originalTimezone: '+06:00 (BST)',
    timezoneKnown: true,
    sampleCollectedAt: '2026-12-20T06:00:00.000Z',
    sampleId: 'SMP-01',
    campaignId: 'CMP-01',
    siteId: 'turag-site-1',
    siteLabel: 'Turag Station 1',
    lat: 23.8055,
    lng: 90.3485,
    crs: 'EPSG:4326',
    horizontalUncertaintyM: 5,
    coordinatePrecisionDecimals: 4,
    instrumentId: 'inst-1',
    instrumentModel: 'Hach HQ40d',
    calibrationRef: 'cal-1',
    observerId: 'analyst-1',
    dataSource: 'FIELD_MANUAL',
    samplingMethod: 'Grab surface 0.3 m',
    measurementMethod: 'APHA 4500-H+',
    designation: 'FIELD',
    replicateNumber: 1,
    ownerUid: 'uid-researcher',
    dataEntryAt: '2026-12-20T06:05:00.000Z',
    validationStatus: 'PENDING',
    qualityFlags: [],
    metadata: { isSyntheticTestData: true },
    provenance: {
      source: 'FIELD_MANUAL',
      operatorUid: 'uid-researcher',
      operatorDisplay: 'Researcher',
      transformationHistory: [],
      recordVersion: 1,
    },
    createdAt: '2026-12-20T06:05:00.000Z',
    updatedAt: '2026-12-20T06:05:00.000Z',
    ...overrides,
  };
}

function makeInstrument(overrides: Partial<ScienceInstrumentRecord> = {}): ScienceInstrumentRecord {
  return {
    id: 'inst-1',
    name: 'Hach HQ40d Multiparameter',
    manufacturer: 'Hach',
    model: 'HQ40d',
    serialNumber: 'HQ40D-001',
    supportedParameters: ['PH', 'DO', 'EC', 'WATER_TEMPERATURE'],
    measurementRangeByParam: {
      PH: { min: 0, max: 14, unit: 'dimensionless' },
      DO: { min: 0, max: 20, unit: 'mg/L' },
    },
    accuracySpec: '±0.02 pH',
    resolution: '0.01',
    calibrationIntervalDays: 90,
    currentCalibrationStatus: 'VALID',
    lastCalibrationAt: '2026-12-01T00:00:00.000Z',
    nextCalibrationDueAt: '2027-03-01T00:00:00.000Z',
    responsibleOrganization: 'EcoSphere Lab',
    documentationRef: 'SOP-WQ-01',
    ownerUid: 'uid-researcher',
    isActive: true,
    notes: '',
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    ...overrides,
  };
}

function makeCalibration(overrides: Partial<ScienceCalibrationRecord> = {}): ScienceCalibrationRecord {
  return {
    id: 'cal-1',
    instrumentId: 'inst-1',
    parameter: 'PH',
    calibrationDate: '2026-12-01T00:00:00.000Z',
    expirationDate: '2027-03-01T00:00:00.000Z',
    calibrationMethod: '2-point NIST buffer',
    referenceStandard: 'NIST pH 7.00',
    referenceValue: 7.0,
    observedValue: 7.01,
    calibrationErrorAbs: 0.01,
    calibrationErrorPct: 0.1429,
    acceptanceTolerancePct: 2.0,
    outcome: 'PASS',
    technician: 'Lab Tech',
    documentRef: 'CERT-1',
    ownerUid: 'uid-researcher',
    auditHistory: [],
    createdAt: '2026-12-01T00:00:00.000Z',
    ...overrides,
  };
}

/* ============================================================================
   1. Unit Normalization & Conversion Engine
   ============================================================================ */
test('unitEngine performs deterministic SI conversions and rejects incompatible units', () => {
  const doGrams = convertToCanonicalUnit('DO', 0.0072, 'g/L');
  assert.equal(doGrams.canonicalValue, 7.2);
  assert.equal(doGrams.canonicalUnit, 'mg/L');

  const doUg = convertToCanonicalUnit('DO', 6500, 'µg/L');
  assert.equal(doUg.canonicalValue, 6.5);

  const ecMs = convertToCanonicalUnit('EC', 0.45, 'mS/cm');
  assert.equal(ecMs.canonicalValue, 450);
  assert.equal(ecMs.canonicalUnit, 'µS/cm');

  const ecSm = convertToCanonicalUnit('EC', 0.12, 'S/m');
  assert.equal(ecSm.canonicalValue, 1200);

  const tempF = convertToCanonicalUnit('WATER_TEMPERATURE', 77, '°F');
  assert.equal(tempF.canonicalValue, 25);
  assert.equal(tempF.canonicalUnit, '°C');

  const tempK = convertToCanonicalUnit('WATER_TEMPERATURE', 298.15, 'K');
  assert.equal(tempK.canonicalValue, 25);

  const fnu = convertToCanonicalUnit('TURBIDITY', 18.5, 'FNU');
  assert.equal(fnu.canonicalValue, 18.5);
  assert.equal(fnu.canonicalUnit, 'NTU');
  assert.ok(fnu.turbidityConventionWarning && fnu.turbidityConventionWarning.includes('FNU'));

  assert.throws(() => convertToCanonicalUnit('PH', 7.0, 'mg/L'), /Incompatible or unsupported unit/i);
  assert.throws(() => convertToCanonicalUnit('DO', Number.NaN, 'mg/L'), /Non-finite/i);
});

/* ============================================================================
   2. Timestamp Normalization, Spatial Validation & F04 Watershed Intersection
   ============================================================================ */
test('timestampSpatialEngine validates ISO 8601 + BST + IANA DST, rejects invalid dates, and resolves F04 polygon intersection', () => {
  // Explicit +06:00 BST
  const bst = normalizeScientificTimestamp('2026-12-20T14:30:00+06:00');
  assert.equal(bst.valid, true);
  assert.equal(bst.normalizedUtcIso, '2026-12-20T08:30:00.000Z');
  assert.equal(bst.timezoneKnown, true);

  // Two-pass DST-aware IANA timezone (July PDT = -07:00)
  const dstSummer = normalizeScientificTimestamp('2026-07-15T12:00:00', 'America/Los_Angeles');
  assert.equal(dstSummer.valid, true);
  assert.equal(dstSummer.normalizedUtcIso, '2026-07-15T19:00:00.000Z');

  // Impossible calendar date rejected
  const feb30 = normalizeScientificTimestamp('2026-02-30T10:00:00Z');
  assert.equal(feb30.valid, false);
  assert.match(feb30.error || '', /Invalid calendar date/i);

  // Missing timezone flagged honestly without silent shift
  const noTz = normalizeScientificTimestamp('2026-12-20T10:00:00');
  assert.equal(noTz.valid, true);
  assert.equal(noTz.timezoneKnown, false);
  assert.equal(noTz.originalTimezone, 'UNSPECIFIED');

  // Spatial bounds & Null Island warning
  const invalidSpatial = validateSpatialMetadata({ lat: 95, lng: 90.3 });
  assert.equal(invalidSpatial.validCoordinates, false);
  const nullIsland = validateSpatialMetadata({ lat: 0, lng: 0, horizontalUncertaintyM: 10 });
  assert.ok(nullIsland.warnings.some((w) => w.includes('Null Island')));

  // F04 Watershed Polygon Intersection vs Approx BBOX
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'eco-sci-ws-'));
  const db = new BackendDatabase({ dbPath: path.join(tmpDir, 'ws.sqlite'), storageDir: tmpDir });
  try {
    db.db
      .prepare(
        `INSERT INTO hydrology_analysis_runs
          (id, owner_uid, owner_display, title, aoi_label, bbox_json, crs_epsg, area_km2, provider_id, status, confidence_category, payload_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        'run-f04-1',
        'uid-researcher',
        'Researcher',
        'Turag Catchment Study',
        'Turag Catchment Study',
        JSON.stringify([90.30, 23.75, 90.45, 23.90]),
        32646,
        120.5,
        'aws-srtm-skadi',
        'COMPLETED',
        'HIGH_MODEL_SUPPORT',
        '{}',
        '2026-12-15T00:00:00.000Z',
        '2026-12-15T00:00:00.000Z',
      );
    db.db
      .prepare(
        `INSERT INTO hydrology_watersheds (watershed_id, analysis_run_id, owner_uid, label, area_km2, payload_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        'ws-turag-upper',
        'run-f04-1',
        'uid-researcher',
        'Upper Turag Sub-basin',
        18.4,
        JSON.stringify({
          polygonGeoJson: {
            type: 'Polygon',
            coordinates: [
              [
                [90.32, 23.78],
                [90.38, 23.78],
                [90.38, 23.84],
                [90.32, 23.84],
                [90.32, 23.78],
              ],
            ],
          },
        }),
        '2026-12-15T00:00:00.000Z',
      );

    const insidePoly = resolveWatershedAssociationForPoint(db, 23.81, 90.35);
    assert.equal(insidePoly.status, 'CONFIRMED_INTERSECTION');
    assert.equal(insidePoly.watershedId, 'ws-turag-upper');

    const insideBboxOnly = resolveWatershedAssociationForPoint(db, 23.88, 90.42);
    assert.equal(insideBboxOnly.status, 'APPROXIMATE_BBOX');

    const outsideAll = resolveWatershedAssociationForPoint(db, 24.5, 91.5);
    assert.equal(outsideAll.status, 'NONE');
  } finally {
    db.db.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

/* ============================================================================
   3. Calibration Traceability & Historical Timestamp Evaluation
   ============================================================================ */
test('calibrationEngine distinguishes historical valid, expired, out-of-tolerance, and uncalibrated instruments', () => {
  const inst = makeInstrument();
  const validCal = makeCalibration({
    calibrationDate: '2026-12-01T00:00:00.000Z',
    expirationDate: '2027-01-15T00:00:00.000Z',
  });

  // Historical measurement while calibration was active -> VALID
  const beforeExp = deriveCalibrationStatus(inst, [validCal], 'PH', '2026-12-10T12:00:00.000Z');
  assert.equal(beforeExp.status, 'VALID');

  // Within 14 days of expiration -> EXPIRING_SOON
  const soonExp = deriveCalibrationStatus(inst, [validCal], 'PH', '2027-01-10T12:00:00.000Z');
  assert.equal(soonExp.status, 'EXPIRING_SOON');

  // Measurement after calibration expiration -> EXPIRED
  const afterExp = deriveCalibrationStatus(inst, [validCal], 'PH', '2027-01-20T12:00:00.000Z');
  assert.equal(afterExp.status, 'EXPIRED');

  // Out of tolerance calibration -> OUT_OF_TOLERANCE
  const metrics = computeCalibrationErrorMetrics(7.0, 7.5);
  assert.ok(metrics.errorPct > 7);
  const failedCal = makeCalibration({
    observedValue: 7.5,
    calibrationErrorPct: metrics.errorPct,
    acceptanceTolerancePct: 2.0,
    outcome: 'FAIL',
  });
  const oot = deriveCalibrationStatus(inst, [failedCal], 'PH', '2026-12-10T12:00:00.000Z');
  assert.equal(oot.status, 'OUT_OF_TOLERANCE');

  // Wrong parameter not calibrated -> NOT_CALIBRATED
  const uncal = deriveCalibrationStatus(inst, [validCal], 'DO', '2026-12-10T12:00:00.000Z');
  assert.equal(uncal.status, 'NOT_CALIBRATED');
});

/* ============================================================================
   4. GUM Uncertainty & Replicate Statistics Engine
   ============================================================================ */
test('uncertaintyStatisticsEngine computes GUM u_c/U with covariance, refuses missing fabrication, and omits CV% on pH/°C', () => {
  // Valid GUM budget + positive covariance term
  const unc = calculateMeasurementUncertainty('meas-1', {
    instrumentUncertainty: 0.03,
    calibrationUncertainty: 0.04,
    repeatabilityUncertainty: 0.0,
    covariancePairs: [
      { componentA: 'instrumentUncertainty', componentB: 'calibrationUncertainty', correlationRho: 0.5 },
    ],
  });
  // sqrt(0.03^2 + 0.04^2 + 2*0.5*0.03*0.04) = sqrt(0.0009 + 0.0016 + 0.0012) = sqrt(0.0037)
  const expectedUc = Math.sqrt(0.0037);
  assert.ok(Math.abs((unc.combinedStandardUncertainty ?? 0) - expectedUc) < 1e-5);
  assert.ok(Math.abs((unc.expandedUncertainty ?? 0) - 2 * expectedUc) < 1e-5);

  // Missing components never fabricated
  const missing = calculateMeasurementUncertainty('meas-2', {});
  assert.equal(missing.combinedStandardUncertainty, null);
  assert.equal(missing.isComplete, false);

  // Replicate stats for DO (ratio scale -> CV meaningful, Student's t 95% CI, n-1 vs n)
  const doReps = [
    makeBaseMeasurement({ id: 'r1', parameter: 'DO', canonicalUnit: 'mg/L', canonicalValue: 7.0, replicateNumber: 1 }),
    makeBaseMeasurement({ id: 'r2', parameter: 'DO', canonicalUnit: 'mg/L', canonicalValue: 7.2, replicateNumber: 2 }),
    makeBaseMeasurement({ id: 'r3', parameter: 'DO', canonicalUnit: 'mg/L', canonicalValue: 7.4, replicateNumber: 3 }),
    makeBaseMeasurement({ id: 'r4', parameter: 'DO', canonicalUnit: 'mg/L', canonicalValue: 99.0, replicateNumber: 4, validationStatus: 'REJECTED' }),
  ];
  const doStats = computeReplicateGroupStatistics('SMP-01', 'DO', 'mg/L', doReps);
  assert.equal(doStats.validCount, 3);
  assert.equal(doStats.excludedCount, 1);
  assert.equal(doStats.mean, 7.2);
  assert.ok(Math.abs((doStats.sampleStdDev ?? 0) - 0.2) < 1e-5);
  assert.ok(Math.abs((doStats.populationStdDev ?? 0) - Math.sqrt(0.08 / 3)) < 1e-5);
  assert.equal(doStats.cvMeaningful, true);
  assert.ok(doStats.confidenceInterval95 && doStats.confidenceInterval95.tCritical === 4.3027);

  // pH omits CV% due to logarithmic scale
  const phReps = [
    makeBaseMeasurement({ id: 'p1', canonicalValue: 7.1, replicateNumber: 1 }),
    makeBaseMeasurement({ id: 'p2', canonicalValue: 7.2, replicateNumber: 2 }),
  ];
  const phStats = computeReplicateGroupStatistics('SMP-01', 'PH', 'dimensionless', phReps);
  assert.equal(phStats.cvMeaningful, false);
  assert.equal(phStats.coefficientOfVariationPct, null);
  assert.match(phStats.cvNote, /logarithmic/i);

  // n < 2 reports insufficient data instead of fabricating CI
  const singleStats = computeReplicateGroupStatistics('SMP-ONE', 'DO', 'mg/L', [doReps[0]]);
  assert.equal(singleStats.confidenceInterval95, null);
  assert.equal(singleStats.replicateConsistencyStatus, 'INSUFFICIENT_DATA');
});

/* ============================================================================
   5. QA/QC Rule Engine & Deduplication
   ============================================================================ */
test('qaqcEngine detects range violations, calibration expiry, missing uncertainty, duplicates vs replicates, and passes clean records', () => {
  const inst = makeInstrument();
  const cal = makeCalibration();
  const unc = calculateMeasurementUncertainty('meas-clean', {
    instrumentUncertainty: 0.02,
    calibrationUncertainty: 0.015,
  });

  // Clean record -> PASS
  const clean = makeBaseMeasurement({ id: 'meas-clean' });
  const passEval = evaluateMeasurementQaQc({
    measurement: clean,
    parameterDef: DEFAULT_PARAMETER_DEFINITIONS.PH,
    instrument: inst,
    calibrationRecords: [cal],
    uncertainty: unc,
    existingMeasurements: [],
    timestampValid: true,
    spatialWarnings: [],
    spatialErrors: [],
    nowIso: '2026-12-20T07:00:00.000Z',
  });
  assert.equal(passEval.qaResult.overallStatus, 'PASS');
  assert.ok(passEval.qaResult.flags.some((f) => f.code === 'QC_PASS'));

  // Physically impossible pH -> REJECTED + OUT_OF_RANGE
  const impossible = makeBaseMeasurement({ id: 'meas-bad', canonicalValue: 16.5, originalValue: 16.5 });
  const failEval = evaluateMeasurementQaQc({
    measurement: impossible,
    parameterDef: DEFAULT_PARAMETER_DEFINITIONS.PH,
    instrument: inst,
    calibrationRecords: [cal],
    uncertainty: unc,
    existingMeasurements: [],
    timestampValid: true,
    spatialWarnings: [],
    spatialErrors: [],
    nowIso: '2026-12-20T07:00:00.000Z',
  });
  assert.equal(failEval.qaResult.overallStatus, 'REJECTED');
  assert.ok(failEval.qaResult.flags.some((f) => f.code === 'OUT_OF_RANGE'));

  // Exact duplicate vs legitimate replicate
  const dupMatch = detectMeasurementDuplicate(
    makeBaseMeasurement({ id: 'meas-dup', replicateNumber: 1 }),
    [clean],
  );
  assert.equal(dupMatch?.classification, 'EXACT_DUPLICATE');

  const repMatch = detectMeasurementDuplicate(
    makeBaseMeasurement({ id: 'meas-rep2', replicateNumber: 2, canonicalValue: 7.15 }),
    [clean],
  );
  assert.equal(repMatch?.classification, 'LEGITIMATE_REPLICATE');
});

/* ============================================================================
   6. CSV Formula Guard & PDF Generator
   ============================================================================ */
test('csvImportExportEngine parses RFC 4180 CSV, neutralizes spreadsheet formula injection, and emits valid PDF magic bytes', () => {
  const parsed = parseCsvText('site,note\ns1,"Turag, Mirpur"\n');
  assert.deepEqual(parsed.headers, ['site', 'note']);
  assert.equal(parsed.rows[0].note, 'Turag, Mirpur');

  const csvOut = buildMeasurementsCsv(
    [makeBaseMeasurement({ siteLabel: '=CMD("calc")' })],
    new Map(),
    new Map(),
  );
  assert.ok(csvOut.includes("'=CMD"));

  const pdf = buildSimpleLabPdfBuffer('EcoSphere Test PDF', ['Line 1', 'Line 2']);
  assert.equal(pdf.subarray(0, 8).toString('ascii'), '%PDF-1.4');
  assert.ok(pdf.toString('ascii').includes('%%EOF'));
});

/* ============================================================================
   7. Express API Integration: RBAC, IDOR, Calibration Immutability, CSV Import, SHA-256 Exports
   ============================================================================ */
function makeScienceTestApp(db: BackendDatabase) {
  const tokenUsers = new Map<string, { uid: string; email: string; emailVerified: boolean; name: string }>([
    ['tok-member', { uid: 'uid-member', email: 'member@ecosphere.test', emailVerified: true, name: 'Member' }],
    ['tok-researcher-a', { uid: 'uid-res-a', email: 'resa@ecosphere.test', emailVerified: true, name: 'Researcher A' }],
    ['tok-researcher-b', { uid: 'uid-res-b', email: 'resb@ecosphere.test', emailVerified: true, name: 'Researcher B' }],
    ['tok-reviewer', { uid: 'uid-reviewer', email: 'rev@ecosphere.test', emailVerified: true, name: 'Reviewer' }],
    ['tok-admin', { uid: 'uid-admin', email: 'admin@ecosphere.test', emailVerified: true, name: 'Admin' }],
  ]);

  for (const [uid, email, role, name] of [
    ['uid-res-a', 'resa@ecosphere.test', 'researcher', 'Researcher A'],
    ['uid-res-b', 'resb@ecosphere.test', 'researcher', 'Researcher B'],
    ['uid-reviewer', 'rev@ecosphere.test', 'reviewer', 'Reviewer'],
    ['uid-admin', 'admin@ecosphere.test', 'admin', 'Admin'],
  ] as const) {
    db.upsertUserFromPrincipal({ uid, email, displayName: name });
    db.grantUserRole(uid, role, 'system-test');
  }

  const verifyToken: TokenVerifierFn = async (idToken) => {
    const u = tokenUsers.get(idToken);
    if (!u) throw new Error('Invalid token');
    return { uid: u.uid, email: u.email, emailVerified: u.emailVerified, displayName: u.name };
  };

  const auth = createAuthMiddleware({
    verifyToken,
    resolveRoles: (uid, email, emailVerified) => db.resolveUserRoles(uid, email, emailVerified),
  });

  const app = express();
  app.use(express.json({ limit: '5mb' }));
  app.use('/api/v1/science/measurements', createScienceMeasurementsRouter(db, auth));
  return app;
}

async function startServer(app: express.Express): Promise<{ baseUrl: string; close: () => Promise<void> }> {
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address() as { port: number };
  return {
    baseUrl: `http://127.0.0.1:${addr.port}`,
    close: () => new Promise<void>((resolve, reject) => server.close((e) => (e ? reject(e) : resolve()))),
  };
}

test('F05 Science API enforces RBAC, owner isolation, calibration immutability, transactional CSV import, SHA-256 exports, and SQLite durability', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'eco-sci-api-'));
  const dbPath = path.join(tmpDir, 'sci.sqlite');
  const db = new BackendDatabase({ dbPath, storageDir: tmpDir });
  const app = makeScienceTestApp(db);
  const srv = await startServer(app);

  try {
    // Public status works
    const st = await fetch(`${srv.baseUrl}/api/v1/science/measurements/status`);
    assert.equal(st.status, 200);

    // Unauthenticated records access blocked with 401
    const unauth = await fetch(`${srv.baseUrl}/api/v1/science/measurements/records`);
    assert.equal(unauth.status, 401);

    // Member cannot register instrument or mutate parameter definitions
    const memInst = await fetch(`${srv.baseUrl}/api/v1/science/measurements/instruments`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok-member' },
      body: JSON.stringify({ name: 'Meter', manufacturer: 'Hach', model: 'X', serialNumber: 'S1' }),
    });
    assert.equal(memInst.status, 403);

    const resParam = await fetch(`${srv.baseUrl}/api/v1/science/measurements/parameters/PH`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok-researcher-a' },
      body: JSON.stringify({ minValid: 0, maxValid: 14, warnMin: 6.2, warnMax: 8.4 }),
    });
    assert.equal(resParam.status, 403);

    // Admin can update versioned parameter thresholds
    const admParam = await fetch(`${srv.baseUrl}/api/v1/science/measurements/parameters/PH`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok-admin' },
      body: JSON.stringify({ minValid: 0, maxValid: 14, warnMin: 6.2, warnMax: 8.4 }),
    });
    assert.equal(admParam.status, 200);
    const admParamJson = (await admParam.json()) as { parameter: { version: number; warnMin: number } };
    assert.equal(admParamJson.parameter.version, 2);
    assert.equal(admParamJson.parameter.warnMin, 6.2);

    // Researcher A registers instrument & immutable calibration
    const instRes = await fetch(`${srv.baseUrl}/api/v1/science/measurements/instruments`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok-researcher-a' },
      body: JSON.stringify({
        name: 'YSI ProDSS',
        manufacturer: 'YSI',
        model: 'ProDSS',
        serialNumber: 'YSI-8841',
        supportedParameters: ['PH', 'DO', 'EC', 'TURBIDITY', 'WATER_TEMPERATURE'],
      }),
    });
    assert.equal(instRes.status, 201);
    const instId = ((await instRes.json()) as { instrument: { id: string } }).instrument.id;

    // Researcher B cannot edit Researcher A's instrument or log calibration on it (IDOR protection)
    const idorCal = await fetch(`${srv.baseUrl}/api/v1/science/measurements/calibrations`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok-researcher-b' },
      body: JSON.stringify({
        instrumentId: instId,
        parameter: 'DO',
        calibrationDate: '2026-12-01T00:00:00Z',
        expirationDate: '2027-03-01T00:00:00Z',
        referenceStandard: 'Water-saturated air',
        referenceValue: 8.26,
        observedValue: 8.25,
        acceptanceTolerancePct: 2.0,
      }),
    });
    assert.equal(idorCal.status, 403);

    // Researcher A logs two calibrations immutably (both preserved)
    for (const obs of [8.25, 8.24]) {
      const calRes = await fetch(`${srv.baseUrl}/api/v1/science/measurements/calibrations`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok-researcher-a' },
        body: JSON.stringify({
          instrumentId: instId,
          parameter: 'DO',
          calibrationDate: '2026-12-01T00:00:00Z',
          expirationDate: '2027-03-01T00:00:00Z',
          referenceStandard: 'Water-saturated air',
          referenceValue: 8.26,
          observedValue: obs,
          acceptanceTolerancePct: 2.0,
        }),
      });
      assert.equal(calRes.status, 201);
    }
    const calList = (await (
      await fetch(`${srv.baseUrl}/api/v1/science/measurements/calibrations?instrumentId=${instId}`, {
        headers: { Authorization: 'Bearer tok-researcher-a' },
      })
    ).json()) as { calibrations: unknown[] };
    assert.equal(calList.calibrations.length, 2);

    // Create measurement in g/L with companion metadata & GUM uncertainty -> VALIDATED + normalized to mg/L
    const measCreate = await fetch(`${srv.baseUrl}/api/v1/science/measurements/records`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok-researcher-a' },
      body: JSON.stringify({
        parameter: 'DO',
        value: 0.0074,
        unit: 'g/L',
        measuredAt: '2026-12-10T10:30:00+06:00',
        sampleId: 'SYN-API-01',
        siteId: 'turag-01',
        lat: 23.8055,
        lng: 90.3485,
        horizontalUncertaintyM: 4,
        instrumentId: instId,
        observerId: 'uid-res-a',
        samplingMethod: 'Grab 0.3m',
        measurementMethod: 'Optical luminescence',
        temperatureC: 25.0,
        uncertainty: { instrumentUncertainty: 0.05, calibrationUncertainty: 0.04 },
        isSyntheticTestData: true,
      }),
    });
    assert.equal(measCreate.status, 201);
    const createdMeas = (await measCreate.json()) as {
      record: ScienceMeasurementRecord;
      uncertainty: { combinedStandardUncertainty: number | null };
    };
    assert.equal(createdMeas.record.canonicalValue, 7.4);
    assert.equal(createdMeas.record.canonicalUnit, 'mg/L');
    assert.equal(createdMeas.record.originalValue, 0.0074);
    assert.equal(createdMeas.record.originalUnit, 'g/L');
    assert.equal(createdMeas.record.validationStatus, 'VALIDATED');
    assert.ok(createdMeas.uncertainty.combinedStandardUncertainty !== null);

    // Reviewer can record review decision, Researcher cannot overwrite reviewer decision
    const nonReviewer = await fetch(`${srv.baseUrl}/api/v1/science/measurements/records/${createdMeas.record.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok-researcher-a' },
      body: JSON.stringify({ reviewDecision: 'REJECTED', reviewNotes: 'Unauthorized' }),
    });
    assert.equal(nonReviewer.status, 403);

    const reviewerOk = await fetch(`${srv.baseUrl}/api/v1/science/measurements/records/${createdMeas.record.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok-reviewer' },
      body: JSON.stringify({ reviewDecision: 'VALIDATED', reviewNotes: 'Verified against SOP' }),
    });
    assert.equal(reviewerOk.status, 200);

    // CSV preview + idempotent commit (1 valid row, 1 invalid date row rejected)
    const csvPayload = [
      'parameter,value,unit,measuredAt,sampleId,siteId,observerId,samplingMethod,measurementMethod,isSyntheticTestData',
      'EC,0.52,mS/cm,2026-12-10T11:00:00+06:00,SYN-CSV-01,turag-01,uid-res-a,Grab,APHA 2510-B,true',
      'PH,7.0,dimensionless,2026-02-30T11:00:00Z,SYN-CSV-02,turag-01,uid-res-a,Grab,APHA 4500-H+,true',
    ].join('\n');

    const prevRes = await fetch(`${srv.baseUrl}/api/v1/science/measurements/imports/preview`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok-researcher-a' },
      body: JSON.stringify({ csvText: csvPayload, filename: 'batch.csv', isSyntheticTestData: true }),
    });
    assert.equal(prevRes.status, 200);
    const prevJson = (await prevRes.json()) as { batch: { id: string; validRows: number; rejectedRows: number } };
    assert.equal(prevJson.batch.validRows, 1);
    assert.equal(prevJson.batch.rejectedRows, 1);

    const commit1 = await fetch(`${srv.baseUrl}/api/v1/science/measurements/imports/commit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok-researcher-a' },
      body: JSON.stringify({ batchId: prevJson.batch.id, idempotencyKey: 'idem-batch-1' }),
    });
    assert.equal(commit1.status, 201);
    const commit1Json = (await commit1.json()) as { committedCount: number };
    assert.equal(commit1Json.committedCount, 1);

    // Replaying commit with same idempotencyKey is idempotent (no duplicate inserts)
    const commit2 = await fetch(`${srv.baseUrl}/api/v1/science/measurements/imports/commit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok-researcher-a' },
      body: JSON.stringify({ batchId: prevJson.batch.id, idempotencyKey: 'idem-batch-1' }),
    });
    assert.equal(commit2.status, 200);

    // Exports (CSV + PDF) with SHA-256 verification
    for (const exportType of ['MEASUREMENTS_CSV', 'LAB_PDF_REPORT'] as const) {
      const expRes = await fetch(`${srv.baseUrl}/api/v1/science/measurements/exports`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok-researcher-a' },
        body: JSON.stringify({ exportType }),
      });
      assert.equal(expRes.status, 201);
      const expJson = (await expRes.json()) as { exportRecord: { id: string; sha256: string } };
      const dl = await fetch(`${srv.baseUrl}/api/v1/science/measurements/exports/${expJson.exportRecord.id}`, {
        headers: { Authorization: 'Bearer tok-researcher-a' },
      });
      assert.equal(dl.status, 200);
      assert.equal(dl.headers.get('x-content-type-options'), 'nosniff');
      const buf = Buffer.from(await dl.arrayBuffer());
      assert.equal(crypto.createHash('sha256').update(buf).digest('hex'), expJson.exportRecord.sha256);
      if (exportType === 'LAB_PDF_REPORT') {
        assert.equal(buf.subarray(0, 8).toString('ascii'), '%PDF-1.4');
      }
    }

    // Cross-restart SQLite durability
    const reopened = new BackendDatabase({ dbPath, storageDir: tmpDir });
    const row = reopened.db
      .prepare('SELECT id, canonical_value, canonical_unit FROM environmental_measurements WHERE id = ?')
      .get(createdMeas.record.id) as { id: string; canonical_value: number; canonical_unit: string } | undefined;
    assert.equal(row?.id, createdMeas.record.id);
    assert.equal(row?.canonical_value, 7.4);
    assert.equal(row?.canonical_unit, 'mg/L');
    reopened.db.close();
  } finally {
    await srv.close();
    db.db.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
