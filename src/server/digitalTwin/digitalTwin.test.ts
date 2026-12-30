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
import { createDigitalTwinRouter } from './digitalTwinRouter';
import type {
  ModelCalibrationRecord,
  ModelRunRecord,
  ModelScenarioRecord,
  ModelValidationRecord,
  ScenarioComparisonResult,
  WatershedModelRecord,
} from './digitalTwinTypes';

function makeDigitalTwinTestApp(db: BackendDatabase) {
  const tokenUsers = new Map<string, { uid: string; email: string; emailVerified: boolean; name: string }>([
    ['tok-unverified', { uid: 'uid-unver', email: 'unver@ecosphere.test', emailVerified: false, name: 'Unverified' }],
    ['tok-user-a', { uid: 'uid-user-a', email: 'usera@ecosphere.test', emailVerified: true, name: 'Researcher A' }],
    ['tok-user-b', { uid: 'uid-user-b', email: 'userb@ecosphere.test', emailVerified: true, name: 'Researcher B' }],
    ['tok-reviewer', { uid: 'uid-reviewer', email: 'rev@ecosphere.test', emailVerified: true, name: 'Reviewer' }],
    ['tok-admin', { uid: 'uid-admin', email: 'admin@ecosphere.test', emailVerified: true, name: 'Admin' }],
  ]);

  db.upsertUserFromPrincipal({ uid: 'uid-user-a', email: 'usera@ecosphere.test', displayName: 'Researcher A' });
  db.grantUserRole('uid-user-a', 'researcher', 'system-test');
  db.upsertUserFromPrincipal({ uid: 'uid-user-b', email: 'userb@ecosphere.test', displayName: 'Researcher B' });
  db.grantUserRole('uid-user-b', 'researcher', 'system-test');
  db.upsertUserFromPrincipal({ uid: 'uid-reviewer', email: 'rev@ecosphere.test', displayName: 'Reviewer' });
  db.grantUserRole('uid-reviewer', 'reviewer', 'system-test');
  db.upsertUserFromPrincipal({ uid: 'uid-admin', email: 'admin@ecosphere.test', displayName: 'Admin' });
  db.grantUserRole('uid-admin', 'admin', 'system-test');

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
  app.use(express.json({ limit: '10mb' }));
  app.use('/api/v1/models', createDigitalTwinRouter(db, auth));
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

function seedF04AndF03Records(db: BackendDatabase) {
  db.db
    .prepare(
      `INSERT INTO hydrology_analysis_runs
        (id, owner_uid, owner_display, title, aoi_label, bbox_json, crs_epsg, area_km2, provider_id, status, confidence_category, payload_json, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      'f04-run-test-1',
      'uid-user-a',
      'Researcher A',
      'Turag F04 Basin',
      'Buriganga–Turag Upper',
      JSON.stringify([90.34, 23.715, 90.385, 23.76]),
      4326,
      12.4,
      'aws-srtm-skadi',
      'COMPLETED',
      'HIGH_MODEL_SUPPORT',
      JSON.stringify({
        streamNetwork: {
          reaches: [
            {
              fromNodeId: 'N1',
              toNodeId: 'N2',
              lengthM: 1100,
              isOutlet: false,
              coordinates: [
                [23.752, 90.354],
                [23.738, 90.364],
              ],
            },
            {
              fromNodeId: 'N2',
              toNodeId: 'OUT1',
              lengthM: 1200,
              isOutlet: true,
              coordinates: [
                [23.738, 90.364],
                [23.722, 90.375],
              ],
            },
          ],
        },
      }),
      '2026-12-20T00:00:00.000Z',
      '2026-12-20T00:00:00.000Z',
    );

  db.db
    .prepare(
      `INSERT INTO hydrology_watersheds (watershed_id, analysis_run_id, owner_uid, label, area_km2, payload_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      'ws-f04-turag-1',
      'f04-run-test-1',
      'uid-user-a',
      'Buriganga–Turag Sub-basin F04',
      12.4,
      JSON.stringify({
        geometryGeoJson: {
          type: 'Feature',
          properties: { name: 'Buriganga–Turag Sub-basin F04' },
          geometry: {
            type: 'Polygon',
            coordinates: [
              [
                [90.34, 23.715],
                [90.385, 23.715],
                [90.385, 23.76],
                [90.34, 23.76],
                [90.34, 23.715],
              ],
            ],
          },
        },
      }),
      '2026-12-20T00:00:00.000Z',
    );

  db.db
    .prepare(
      `INSERT INTO satellite_analysis_runs
        (id, owner_uid, owner_display, analysis_type, title, aoi_label, aoi_geojson_json, bbox_json, crs_epsg, area_km2, status, availability_status, scene_ids_json, parameters_json, summary_json, limitations_json, is_saved, is_restricted, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      'f03-run-test-1',
      'uid-user-a',
      'Researcher A',
      'LAND_COVER_CHANGE',
      'Turag Impervious Cover Change',
      'Turag Corridor',
      '{}',
      JSON.stringify([90.34, 23.715, 90.385, 23.76]),
      4326,
      12.4,
      'COMPLETED',
      'AVAILABLE',
      '[]',
      '{}',
      '{}',
      '[]',
      1,
      0,
      '2026-12-20T00:00:00.000Z',
      '2026-12-20T00:00:00.000Z',
    );
}

test('F06 Environmental Digital Twin enforces auth/IDOR security, refusal guards, and completes 3 end-to-end EPA SWMM acceptance cycles', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'eco-f06-api-'));
  const dbPath = path.join(tmpDir, 'f06.sqlite');
  const db = new BackendDatabase({ dbPath, storageDir: tmpDir });
  seedF04AndF03Records(db);
  const app = makeDigitalTwinTestApp(db);
  const srv = await startServer(app);

  try {
    // ------------------------------------------------------------------------
    // Security & Dependency Readiness Checks
    // ------------------------------------------------------------------------
    const statusRes = await fetch(`${srv.baseUrl}/api/v1/models/status`);
    assert.equal(statusRes.status, 200);
    const statusJson = (await statusRes.json()) as {
      ok: boolean;
      dependencies: {
        f03: { savedRunsCount: number };
        f04: { watershedsCount: number };
        pythonEngine: { available: boolean; swmmAvailable: boolean };
      };
    };
    assert.equal(statusJson.ok, true);
    assert.equal(statusJson.dependencies.pythonEngine.available, true);
    assert.equal(statusJson.dependencies.pythonEngine.swmmAvailable, true);
    assert.equal(statusJson.dependencies.f04.watershedsCount, 1);
    assert.equal(statusJson.dependencies.f03.savedRunsCount, 1);

    // 401 unauthenticated & 403 unverified email
    const unauth = await fetch(`${srv.baseUrl}/api/v1/models`);
    assert.equal(unauth.status, 401);

    const unver = await fetch(`${srv.baseUrl}/api/v1/models`, {
      headers: { Authorization: 'Bearer tok-unverified' },
    });
    assert.equal(unver.status, 403);

    // ------------------------------------------------------------------------
    // ACCEPTANCE CYCLE 1: Buriganga–Turag Urban Sub-Basin Baseline + F04 Link
    // ------------------------------------------------------------------------
    const createRes = await fetch(`${srv.baseUrl}/api/v1/models`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok-user-a' },
      body: JSON.stringify({
        name: 'Buriganga–Turag Urban Digital Twin',
        studyArea: 'Buriganga–Turag Confluence Urban Sub-Basin',
        presetId: 'buriganga-turag',
        f04WatershedId: 'ws-f04-turag-1',
        f03AnalysisRunId: 'f03-run-test-1',
      }),
    });
    assert.equal(createRes.status, 201);
    const createdJson = (await createRes.json()) as {
      model: WatershedModelRecord;
      scenarios: ModelScenarioRecord[];
    };
    const modelId = createdJson.model.id;
    const baselineScenarioId = createdJson.scenarios[0].id;
    assert.equal(createdJson.model.status, 'INPUT_VALIDATED');
    assert.equal(createdJson.model.calibrationStatus, 'UNCALIBRATED');
    assert.equal(createdJson.model.validationStatus, 'NOT_VALIDATED');
    assert.equal(createdJson.model.f04WatershedId, 'ws-f04-turag-1');
    assert.equal(createdJson.model.f03AnalysisRunId, 'f03-run-test-1');

    // IDOR: User B cannot read or mutate User A's model
    const idorRead = await fetch(`${srv.baseUrl}/api/v1/models/${modelId}`, {
      headers: { Authorization: 'Bearer tok-user-b' },
    });
    assert.equal(idorRead.status, 403);

    // Reviewer can inspect (read) User A's model, cannot mutate
    const revRead = await fetch(`${srv.baseUrl}/api/v1/models/${modelId}`, {
      headers: { Authorization: 'Bearer tok-reviewer' },
    });
    assert.equal(revRead.status, 200);
    const revMutate = await fetch(`${srv.baseUrl}/api/v1/models/${modelId}/scenarios`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok-reviewer' },
      body: JSON.stringify({ name: 'Unauthorized Reviewer Edit' }),
    });
    assert.equal(revMutate.status, 403);

    // Refusal check 1: drainage cycle validation returns 422
    const cycleValRes = await fetch(`${srv.baseUrl}/api/v1/models/${modelId}/drainage/validate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok-user-a' },
      body: JSON.stringify({
        nodes: [
          { nodeCode: 'A', nodeType: 'JUNCTION', lat: 23.74, lng: 90.35, invertElevM: 5, maxDepthM: 3, provenanceLabel: 'USER_PROVIDED_DATA' },
          { nodeCode: 'B', nodeType: 'JUNCTION', lat: 23.73, lng: 90.36, invertElevM: 4, maxDepthM: 3, provenanceLabel: 'USER_PROVIDED_DATA' },
          { nodeCode: 'OUT', nodeType: 'OUTFALL', lat: 23.72, lng: 90.37, invertElevM: 2, maxDepthM: 3, provenanceLabel: 'USER_PROVIDED_DATA' },
        ],
        conduits: [
          { conduitCode: 'C1', fromNodeCode: 'A', toNodeCode: 'B', lengthM: 300, shape: 'CIRCULAR', geom1M: 1, roughness: 0.015, provenanceLabel: 'USER_PROVIDED_DATA' },
          { conduitCode: 'C2', fromNodeCode: 'B', toNodeCode: 'A', lengthM: 300, shape: 'CIRCULAR', geom1M: 1, roughness: 0.015, provenanceLabel: 'USER_PROVIDED_DATA' },
        ],
        subcatchments: [
          { subcatchmentCode: 'S1', outletNodeCode: 'A', areaHa: 50, imperviousPct: 60, widthM: 300, slopePct: 0.5, curveNumber: 82, landCoverSource: 'ASSUMED_MODEL_PARAMETER', soilSource: 'ASSUMED_MODEL_PARAMETER' },
        ],
      }),
    });
    assert.equal(cycleValRes.status, 200);
    const cycleValJson = (await cycleValRes.json()) as { validation: { valid: boolean; hasCycles: boolean } };
    assert.equal(cycleValJson.validation.valid, false);
    assert.equal(cycleValJson.validation.hasCycles, true);

    // Refusal check 2: incomplete rainfall without explicit interpolation rejected for simulation
    const gappedRainCsv = [
      'timestamp,intensity_mm_hr',
      '2026-06-01T00:00:00Z,10',
      '2026-06-01T00:15:00Z,25',
      // Missing 00:30:00Z
      '2026-06-01T00:45:00Z,45',
      '2026-06-01T01:00:00Z,20',
    ].join('\n');
    const badRainRes = await fetch(`${srv.baseUrl}/api/v1/models/${modelId}/rainfall/import`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok-user-a' },
      body: JSON.stringify({
        name: 'Gapped Storm',
        dataOriginLabel: 'SYNTHETIC_TEST_DATA',
        sourceDescription: 'Incomplete storm test',
        unit: 'mm/hr',
        allowInterpolation: false,
        csvText: gappedRainCsv,
      }),
    });
    assert.equal(badRainRes.status, 201);
    const badRainDs = ((await badRainRes.json()) as { dataset: { id: string; qualitySummary: { validForSimulation: boolean } } }).dataset;
    assert.equal(badRainDs.qualitySummary.validForSimulation, false);

    // Assigning incomplete rainfall scenario fails cleanly on run
    await fetch(`${srv.baseUrl}/api/v1/models/${modelId}/scenarios/${baselineScenarioId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok-user-a' },
      body: JSON.stringify({ rainfallDatasetId: badRainDs.id }),
    });
    const refusedRun = await fetch(`${srv.baseUrl}/api/v1/models/digital-twin/run`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok-user-a' },
      body: JSON.stringify({ modelId, scenarioId: baselineScenarioId }),
    });
    assert.equal(refusedRun.status, 400);

    // Import complete synthetic monsoon storm CSV (15-min intervals over 2.5 hrs)
    const completeRainCsv = [
      'timestamp,intensity_mm_hr',
      '2026-06-01T00:00:00Z,6.0',
      '2026-06-01T00:15:00Z,18.0',
      '2026-06-01T00:30:00Z,44.0',
      '2026-06-01T00:45:00Z,68.0',
      '2026-06-01T01:00:00Z,52.0',
      '2026-06-01T01:15:00Z,30.0',
      '2026-06-01T01:30:00Z,16.0',
      '2026-06-01T01:45:00Z,8.0',
      '2026-06-01T02:00:00Z,4.0',
      '2026-06-01T02:15:00Z,2.0',
      '2026-06-01T02:30:00Z,0.0',
    ].join('\n');
    const goodRainRes = await fetch(`${srv.baseUrl}/api/v1/models/${modelId}/rainfall/import`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok-user-a' },
      body: JSON.stringify({
        name: 'SYNTHETIC Buriganga Monsoon Design Storm',
        dataOriginLabel: 'SYNTHETIC_TEST_DATA',
        sourceDescription: 'Synthetic 15-minute hyetograph for baseline verification',
        unit: 'mm/hr',
        allowInterpolation: false,
        csvText: completeRainCsv,
      }),
    });
    assert.equal(goodRainRes.status, 201);
    const goodRainDsId = ((await goodRainRes.json()) as { dataset: { id: string } }).dataset.id;

    // Update Baseline scenario with validated rainfall & run EPA SWMM 5.2.4
    const patchBase = await fetch(`${srv.baseUrl}/api/v1/models/${modelId}/scenarios/${baselineScenarioId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok-user-a' },
      body: JSON.stringify({
        name: 'Baseline Scenario',
        rainfallDatasetId: goodRainDsId,
        pollutantConfig: null,
      }),
    });
    assert.equal(patchBase.status, 200);

    const baseRunRes = await fetch(`${srv.baseUrl}/api/v1/models/digital-twin/run`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok-user-a' },
      body: JSON.stringify({ modelId, scenarioId: baselineScenarioId }),
    });
    assert.equal(baseRunRes.status, 201);
    const baseRun = ((await baseRunRes.json()) as { run: ModelRunRecord }).run;
    assert.equal(baseRun.status, 'COMPLETED_UNCALIBRATED');
    assert.equal(baseRun.provenance.resultClassification, 'UNCALIBRATED_SIMULATION');
    assert.ok(baseRun.results);
    assert.ok(baseRun.results.summary.totalRunoffVolumeM3 > 50_000);
    assert.ok(baseRun.results.summary.peakOutfallDischargeCms > 1.0);
    assert.equal(baseRun.results.massBalance.overallVerified, true);
    assert.equal(baseRun.results.summary.pollutantEvaluated, false);

    // Verify run logs & native .inp/.rpt artifacts saved
    const runDetailRes = await fetch(`${srv.baseUrl}/api/v1/models/runs/${baseRun.id}`, {
      headers: { Authorization: 'Bearer tok-user-a' },
    });
    assert.equal(runDetailRes.status, 200);
    const runDetailJson = (await runDetailRes.json()) as {
      events: unknown[];
      artifacts: Array<{ id: string; format: string; sha256: string }>;
    };
    assert.ok(runDetailJson.events.length >= 3);
    assert.ok(runDetailJson.artifacts.some((a) => a.format === 'INP'));
    assert.ok(runDetailJson.artifacts.some((a) => a.format === 'RPT'));

    // ------------------------------------------------------------------------
    // ACCEPTANCE CYCLE 2: Alternative Urbanization & Mitigation Intervention Comparison
    // ------------------------------------------------------------------------
    const cloneAltRes = await fetch(`${srv.baseUrl}/api/v1/models/${modelId}/scenarios/${baselineScenarioId}/clone`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok-user-a' },
      body: JSON.stringify({ name: 'Alternative Heavy Monsoon & Urbanization' }),
    });
    assert.equal(cloneAltRes.status, 201);
    const altScenId = ((await cloneAltRes.json()) as { scenario: ModelScenarioRecord }).scenario.id;

    await fetch(`${srv.baseUrl}/api/v1/models/${modelId}/scenarios/${altScenId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok-user-a' },
      body: JSON.stringify({
        scenarioType: 'ALTERNATIVE',
        parameterOverrides: {
          rainfallMultiplier: 1.25,
          curveNumberDelta: 6,
          imperviousPctDelta: 12,
        },
      }),
    });

    const altRunRes = await fetch(`${srv.baseUrl}/api/v1/models/digital-twin/run`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok-user-a' },
      body: JSON.stringify({ modelId, scenarioId: altScenId }),
    });
    assert.equal(altRunRes.status, 201);
    const altRun = ((await altRunRes.json()) as { run: ModelRunRecord }).run;
    assert.ok(altRun.results!.summary.totalRunoffVolumeM3 > baseRun.results!.summary.totalRunoffVolumeM3);
    assert.ok(altRun.results!.summary.peakOutfallDischargeCms >= baseRun.results!.summary.peakOutfallDischargeCms);

    // Clone Alternative -> Intervention with Detention Storage + Impervious Reduction
    const cloneIntRes = await fetch(`${srv.baseUrl}/api/v1/models/${modelId}/scenarios/${altScenId}/clone`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok-user-a' },
      body: JSON.stringify({ name: 'Intervention Detention + Green Retrofit' }),
    });
    assert.equal(cloneIntRes.status, 201);
    const intScenId = ((await cloneIntRes.json()) as { scenario: ModelScenarioRecord }).scenario.id;

    await fetch(`${srv.baseUrl}/api/v1/models/${modelId}/scenarios/${intScenId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok-user-a' },
      body: JSON.stringify({
        scenarioType: 'INTERVENTION',
        parameterOverrides: {
          rainfallMultiplier: 1.25,
          curveNumberDelta: 6,
          imperviousPctDelta: 12,
        },
        interventions: [
          {
            id: 'iv-det-test-1',
            interventionType: 'DETENTION_STORAGE',
            label: 'Inline Detention Basin',
            targetId: 'J_MID',
            isSimulatedIntervention: true,
            isPhysicallyImplemented: false,
            parameters: { storageAreaM2: 6500, depthM: 3.5 },
            assumptions: 'Modeled rectangular stormwater detention storage.',
            expectedMechanism: 'Peak attenuation.',
            limitations: 'Requires maintenance.',
          },
          {
            id: 'iv-imp-test-1',
            interventionType: 'IMPERVIOUS_REDUCTION',
            label: 'Green Permeable Retrofit (-25% imp)',
            targetId: 'ALL_SUBCATCHMENTS',
            isSimulatedIntervention: true,
            isPhysicallyImplemented: false,
            parameters: { reductionPctPoints: 25 },
            assumptions: 'Permeable pavement + vegetated swales.',
            expectedMechanism: 'Runoff volume reduction.',
            limitations: 'Subject to clogging.',
          },
        ],
      }),
    });

    const intRunRes = await fetch(`${srv.baseUrl}/api/v1/models/digital-twin/run`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok-user-a' },
      body: JSON.stringify({ modelId, scenarioId: intScenId }),
    });
    assert.equal(intRunRes.status, 201);
    const intRun = ((await intRunRes.json()) as { run: ModelRunRecord }).run;
    assert.equal(intRun.results!.massBalance.overallVerified, true);
    assert.ok(intRun.results!.summary.totalRunoffVolumeM3 < altRun.results!.summary.totalRunoffVolumeM3);
    assert.ok(intRun.results!.summary.peakOutfallDischargeCms < altRun.results!.summary.peakOutfallDischargeCms);

    // Side-by-side Scenario Comparison
    const cmpRes = await fetch(`${srv.baseUrl}/api/v1/models/compare`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok-user-a' },
      body: JSON.stringify({
        modelId,
        title: 'Buriganga–Turag Cycle 2 Comparison',
        baselineRunId: baseRun.id,
        compareRunIds: [altRun.id, intRun.id],
      }),
    });
    assert.equal(cmpRes.status, 201);
    const cmpJson = (await cmpRes.json()) as { comparison: ScenarioComparisonResult };
    assert.equal(cmpJson.comparison.rows.length, 3);
    const altRow = cmpJson.comparison.rows.find((r) => r.runId === altRun.id)!;
    assert.ok((altRow.runoffVolumeDeltaPct ?? 0) > 10);

    // ------------------------------------------------------------------------
    // ACCEPTANCE CYCLE 3: Pollutant Loading, Reproducibility, Calibration/Validation, SHA-256 Exports & Restart Persistence
    // ------------------------------------------------------------------------
    // Refusal guard: field pH/DO must NOT be imported as mass-loading pollutant concentration
    const phRefusal = await fetch(`${srv.baseUrl}/api/v1/models/${modelId}/observations/import`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok-user-a' },
      body: JSON.stringify({
        kind: 'POLLUTANT_CONCENTRATION',
        name: 'Mislabelled pH Series',
        dataOriginLabel: 'USER_PROVIDED_DATA',
        sourceDescription: 'Should be rejected',
        parameterCode: 'PH',
        unit: 'dimensionless',
        csvText: 'timestamp,value\n2026-06-01T00:00:00Z,7.1',
      }),
    });
    assert.equal(phRefusal.status, 400);

    // Valid TSS concentration series import
    const tssImport = await fetch(`${srv.baseUrl}/api/v1/models/${modelId}/observations/import`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok-user-a' },
      body: JSON.stringify({
        kind: 'POLLUTANT_CONCENTRATION',
        name: 'Turag TSS Boundary Series',
        dataOriginLabel: 'SYNTHETIC_TEST_DATA',
        sourceDescription: 'Synthetic TSS concentration series',
        parameterCode: 'TSS',
        unit: 'mg/L',
        csvText: [
          'timestamp,concentration_mg_l',
          '2026-06-01T00:00:00Z,90',
          '2026-06-01T00:45:00Z,150',
          '2026-06-01T01:30:00Z,110',
          '2026-06-01T02:30:00Z,80',
        ].join('\n'),
      }),
    });
    assert.equal(tssImport.status, 201);
    const tssDsId = ((await tssImport.json()) as { dataset: { id: string } }).dataset.id;

    // Create pollutant scenario & verify deterministic reproducibility across two runs
    const pollScenRes = await fetch(`${srv.baseUrl}/api/v1/models/${modelId}/scenarios`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok-user-a' },
      body: JSON.stringify({
        name: 'TSS Pollutant Loading Scenario',
        scenarioType: 'ALTERNATIVE',
        rainfallDatasetId: goodRainDsId,
        pollutantDatasetId: tssDsId,
        pollutantConfig: {
          pollutantCode: 'TSS',
          pollutantName: 'TSS',
          concentrationDatasetId: tssDsId,
          concentrationSource: 'SYNTHETIC_TEST_DATA',
          firstOrderDecayPerDay: 0.1,
          useSwmmQualityRouting: true,
        },
      }),
    });
    assert.equal(pollScenRes.status, 201);
    const pollScenId = ((await pollScenRes.json()) as { scenario: ModelScenarioRecord }).scenario.id;

    const repro1 = ((await (
      await fetch(`${srv.baseUrl}/api/v1/models/digital-twin/run`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok-user-a' },
        body: JSON.stringify({ modelId, scenarioId: pollScenId, randomSeed: 42 }),
      })
    ).json()) as { run: ModelRunRecord }).run;

    const repro2 = ((await (
      await fetch(`${srv.baseUrl}/api/v1/models/digital-twin/run`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok-user-a' },
        body: JSON.stringify({ modelId, scenarioId: pollScenId, randomSeed: 42 }),
      })
    ).json()) as { run: ModelRunRecord }).run;

    assert.equal(repro1.inputChecksum, repro2.inputChecksum);
    assert.equal(repro1.results!.summary.totalRunoffVolumeM3, repro2.results!.summary.totalRunoffVolumeM3);
    assert.equal(repro1.results!.summary.peakOutfallDischargeCms, repro2.results!.summary.peakOutfallDischargeCms);
    assert.equal(repro1.results!.summary.pollutantEvaluated, true);
    assert.ok((repro1.results!.summary.totalPollutantLoadKg ?? 0) > 500);
    assert.equal(repro1.results!.summary.totalPollutantLoadKg, repro2.results!.summary.totalPollutantLoadKg);
    assert.equal(repro1.results!.massBalance.pollutantMassBalance?.passed, true);

    // Calibration + Disjoint Independent Validation Workflow
    const obsFlowCsv = [
      'timestamp,observed_flow_cms',
      '2026-06-01T00:15:00Z,0.2',
      '2026-06-01T00:30:00Z,1.8',
      '2026-06-01T00:45:00Z,6.4',
      '2026-06-01T01:00:00Z,14.2',
      '2026-06-01T01:15:00Z,19.1',
      '2026-06-01T01:30:00Z,18.5',
      '2026-06-01T01:45:00Z,13.4',
      '2026-06-01T02:00:00Z,7.6',
      '2026-06-01T02:15:00Z,3.8',
      '2026-06-01T02:30:00Z,1.9',
    ].join('\n');
    const obsImport = await fetch(`${srv.baseUrl}/api/v1/models/${modelId}/observations/import`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok-user-a' },
      body: JSON.stringify({
        kind: 'OBSERVED_FLOW',
        name: 'Synthetic Gauge Verification Series',
        dataOriginLabel: 'SYNTHETIC_TEST_DATA',
        sourceDescription: 'Synthetic calibration/validation check',
        parameterCode: 'FLOW',
        unit: 'm3/s',
        csvText: obsFlowCsv,
      }),
    });
    assert.equal(obsImport.status, 201);
    const obsDsId = ((await obsImport.json()) as { dataset: { id: string } }).dataset.id;

    const calRes = await fetch(`${srv.baseUrl}/api/v1/models/${modelId}/calibration`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok-user-a' },
      body: JSON.stringify({
        scenarioId: baselineScenarioId,
        observationDatasetId: obsDsId,
        targetVariable: 'OUTFALL_FLOW_CMS',
        calibrateParameters: ['curveNumberDelta', 'conduitRoughnessMultiplier'],
        calibrationPeriod: { startIso: '2026-06-01T00:15:00Z', endIso: '2026-06-01T01:15:00Z' },
      }),
    });
    assert.equal(calRes.status, 201);
    const calJson = (await calRes.json()) as { calibration: ModelCalibrationRecord };
    assert.equal(calJson.calibration.status, 'COMPLETED');
    assert.ok(calJson.calibration.metrics.rmse !== null);

    // Overlapping validation period must be refused as INSUFFICIENT_OR_OVERLAPPING_DATA
    const overlapValRes = await fetch(`${srv.baseUrl}/api/v1/models/${modelId}/validation`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok-user-a' },
      body: JSON.stringify({
        scenarioId: baselineScenarioId,
        calibrationRunId: calJson.calibration.id,
        observationDatasetId: obsDsId,
        targetVariable: 'OUTFALL_FLOW_CMS',
        validationPeriod: { startIso: '2026-06-01T00:30:00Z', endIso: '2026-06-01T02:00:00Z' },
      }),
    });
    assert.equal(overlapValRes.status, 201);
    const overlapJson = (await overlapValRes.json()) as { validation: ModelValidationRecord };
    assert.equal(overlapJson.validation.isDisjointFromCalibration, false);
    assert.equal(overlapJson.validation.status, 'INSUFFICIENT_OR_OVERLAPPING_DATA');

    // Disjoint validation window passes
    const disjointValRes = await fetch(`${srv.baseUrl}/api/v1/models/${modelId}/validation`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok-user-a' },
      body: JSON.stringify({
        scenarioId: baselineScenarioId,
        calibrationRunId: calJson.calibration.id,
        observationDatasetId: obsDsId,
        targetVariable: 'OUTFALL_FLOW_CMS',
        validationPeriod: { startIso: '2026-06-01T01:30:00Z', endIso: '2026-06-01T02:30:00Z' },
      }),
    });
    assert.equal(disjointValRes.status, 201);
    const disjointJson = (await disjointValRes.json()) as { validation: ModelValidationRecord };
    assert.equal(disjointJson.validation.isDisjointFromCalibration, true);
    assert.equal(disjointJson.validation.status, 'INDEPENDENTLY_VALIDATED');

    // Exports (CSV, JSON, GEOJSON, PDF) + IDOR Check + SHA-256 Verification
    for (const fmt of ['CSV', 'JSON', 'GEOJSON', 'PDF'] as const) {
      const expRes = await fetch(`${srv.baseUrl}/api/v1/models/runs/${repro1.id}/export`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok-user-a' },
        body: JSON.stringify({ format: fmt }),
      });
      assert.equal(expRes.status, 201);
      const expJson = (await expRes.json()) as { artifact: { id: string; sha256: string } };

      // User B blocked from downloading User A's artifact
      const idorDl = await fetch(`${srv.baseUrl}/api/v1/models/exports/${expJson.artifact.id}`, {
        headers: { Authorization: 'Bearer tok-user-b' },
      });
      assert.equal(idorDl.status, 403);

      const dl = await fetch(`${srv.baseUrl}/api/v1/models/exports/${expJson.artifact.id}`, {
        headers: { Authorization: 'Bearer tok-user-a' },
      });
      assert.equal(dl.status, 200);
      assert.equal(dl.headers.get('x-content-type-options'), 'nosniff');
      const buf = Buffer.from(await dl.arrayBuffer());
      assert.equal(crypto.createHash('sha256').update(buf).digest('hex'), expJson.artifact.sha256);

      if (fmt === 'PDF') {
        assert.equal(buf.subarray(0, 8).toString('ascii'), '%PDF-1.4');
      } else if (fmt === 'GEOJSON') {
        const gj = JSON.parse(buf.toString('utf8')) as { type: string; features: unknown[] };
        assert.equal(gj.type, 'FeatureCollection');
        assert.ok(gj.features.length >= 4);
      } else if (fmt === 'CSV') {
        assert.ok(buf.toString('utf8').includes('pollutant_load_kg_step'));
      }
    }

    // Archival protection: deleting model with historical runs archives instead of destroying audit trail
    const archRes = await fetch(`${srv.baseUrl}/api/v1/models/${modelId}`, {
      method: 'DELETE',
      headers: { Authorization: 'Bearer tok-user-a' },
    });
    assert.equal(archRes.status, 200);
    const archJson = (await archRes.json()) as { archived?: boolean };
    assert.equal(archJson.archived, true);

    // Cross-restart SQLite persistence check
    const reopened = new BackendDatabase({ dbPath, storageDir: tmpDir });
    const row = reopened.db
      .prepare('SELECT id, status, calibration_status, validation_status, is_archived FROM watershed_models WHERE id = ?')
      .get(modelId) as { id: string; status: string; calibration_status: string; validation_status: string; is_archived: number } | undefined;
    assert.equal(row?.id, modelId);
    assert.equal(row?.calibration_status, 'CALIBRATED');
    assert.equal(row?.validation_status, 'INDEPENDENTLY_VALIDATED');
    assert.equal(row?.is_archived, 1);

    const runCountRow = reopened.db
      .prepare('SELECT COUNT(*) as c FROM model_runs WHERE model_id = ?')
      .get(modelId) as { c: number };
    assert.ok(runCountRow.c >= 5);
    reopened.db.close();
  } finally {
    await srv.close();
    db.db.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
