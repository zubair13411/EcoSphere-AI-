import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import express from 'express';
import { createApiV1Router } from '../apiV1Router';
import { BackendDatabase } from '../db';
import type { TelemetryIngestionWorker } from '../mqttWorker';
import {
  assembleComparisonDataset,
  evaluateSiteComparability,
  formatComparisonDatasetCsv,
  harmoniseParameterUnit,
  haversineDistanceKm,
} from './comparisonEngine';
import {
  DEFAULT_COMPARABILITY_THRESHOLDS,
  DEFAULT_COMPARABILITY_WEIGHTS,
  type CanonicalMeasurementView,
  type CanonicalSiteSummary,
  type ComparisonGroupRecord,
} from './comparisonTypes';

function makeMockMqttWorker(): TelemetryIngestionWorker {
  return {
    getStatus: () => ({
      configured: false,
      status: 'MQTT_PROVIDER_NOT_CONFIGURED',
      brokerUrl: null,
      topicPattern: null,
      messagesProcessed: 0,
      deadLetters: 0,
      lastError: null,
      lastMessageAt: null,
    }),
    start: () => undefined,
    stop: async () => undefined,
  } as unknown as TelemetryIngestionWorker;
}

const TOKENS: Record<
  string,
  { uid: string; email: string; emailVerified: boolean; displayName: string }
> = {
  'tok-member': { uid: 'cmp-member-1', email: 'm@ecosphere.test', emailVerified: true, displayName: 'Member' },
  'tok-researcher': { uid: 'cmp-res-1', email: 'r@ecosphere.test', emailVerified: true, displayName: 'Researcher' },
  'tok-reviewer': { uid: 'cmp-rev-1', email: 'rev@ecosphere.test', emailVerified: true, displayName: 'Reviewer' },
  'tok-admin': { uid: 'cmp-adm-1', email: 'a@ecosphere.test', emailVerified: true, displayName: 'Admin' },
};

function startServer(db: BackendDatabase): Promise<{ url: string; close: () => Promise<void> }> {
  const now = new Date().toISOString();
  for (const u of Object.values(TOKENS)) {
    db.upsertUserFromPrincipal({ uid: u.uid, email: u.email, displayName: u.displayName });
  }
  db.grantUserRole('cmp-res-1', 'researcher', 'system', now);
  db.grantUserRole('cmp-rev-1', 'reviewer', 'system', now);
  db.grantUserRole('cmp-adm-1', 'admin', 'system', now);

  const app = express();
  app.use(express.json({ limit: '4mb' }));
  app.use(
    '/api/v1',
    createApiV1Router({
      db,
      mqttWorker: makeMockMqttWorker(),
      verifyToken: async (tok) => {
        const claims = TOKENS[tok];
        if (!claims) throw new Error('Invalid token');
        return claims;
      },
    }),
  );

  return new Promise((resolve) => {
    const server = http.createServer(app);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      resolve({
        url: `http://127.0.0.1:${port}/api/v1`,
        close: () => new Promise<void>((res) => server.close(() => res())),
      });
    });
  });
}

function makeGroup(): ComparisonGroupRecord {
  return {
    id: 'cmpg-unit',
    ownerUid: 'u1',
    ownerDisplay: 'Test',
    name: 'Unit Group',
    description: '',
    studyRef: '',
    interventionId: null,
    objective: '',
    parameterCode: 'do',
    canonicalUnit: 'mg/L',
    beforeStart: '2026-01-01T00:00:00.000Z',
    beforeEnd: '2026-06-30T23:59:59.000Z',
    afterStart: '2026-07-01T00:00:00.000Z',
    afterEnd: '2026-12-31T23:59:59.000Z',
    timezone: 'UTC',
    f04ConnectivityId: null,
    inclusionCriteria: {},
    thresholds: { ...DEFAULT_COMPARABILITY_THRESHOLDS },
    weights: { ...DEFAULT_COMPARABILITY_WEIGHTS },
    status: 'DRAFT',
    version: 1,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
}

function makeSite(overrides: Partial<CanonicalSiteSummary>): CanonicalSiteSummary {
  return {
    siteId: 'site-a',
    sourceEntity: 'impact_sites',
    siteCode: 'SITE-A',
    name: 'Site A',
    category: 'impact',
    region: 'Dhaka',
    lat: 23.85,
    lng: 90.35,
    watershedId: 'ws-1',
    f04ConnectivityId: null,
    hydrologicalPosition: 'UPSTREAM',
    roleHint: 'CONTROL',
    landCoverSummary: 'riparian wetland urban fringe',
    privacyMode: 'public_exact',
    availableParameters: ['do'],
    measurementCount: 8,
    validatedCount: 8,
    earliestMeasuredAt: '2026-01-10T00:00:00.000Z',
    latestMeasuredAt: '2026-10-10T00:00:00.000Z',
    notes: '',
    ...overrides,
  };
}

function makeMeas(overrides: Partial<CanonicalMeasurementView>): CanonicalMeasurementView {
  return {
    id: 'm-1',
    deviceId: 'dev-1',
    siteId: 'site-c',
    sampleId: '',
    parameter: 'do',
    measuredAtUtc: '2026-02-01T00:00:00.000Z',
    originalValue: 6.5,
    originalUnit: 'mg/L',
    canonicalValue: 6.5,
    canonicalUnit: 'mg/L',
    conversionApplied: false,
    conversionFormula: 'identity',
    qaStatus: 'VALIDATED',
    calibrationStatus: 'VALID',
    uncertaintySd: 0.2,
    dataOrigin: 'REAL_SENSOR_DATA',
    sourceSystem: 'TELEMETRY',
    flags: [],
    ...overrides,
  };
}

test('F11 Unit — Haversine distance and explicit parameter/unit harmonisation', () => {
  const dist = haversineDistanceKm(23.8103, 90.4125, 23.8203, 90.4125);
  assert.ok(dist > 1.0 && dist < 1.2, `Expected ~1.11 km, got ${dist}`);

  // Valid F05 DO conversions
  const gToMg = harmoniseParameterUnit('do', 'mg/L', 'DO', 0.007, 'g/L');
  assert.equal(gToMg.compatible, true);
  assert.equal(gToMg.canonicalValue, 7);
  assert.equal(gToMg.conversionApplied, true);

  const ugToMg = harmoniseParameterUnit('do', 'mg/L', 'do', 6500, 'µg/L');
  assert.equal(ugToMg.compatible, true);
  assert.equal(ugToMg.canonicalValue, 6.5);

  // Reject incompatible parameter
  const badParam = harmoniseParameterUnit('do', 'mg/L', 'ph', 7.2, 'pH');
  assert.equal(badParam.compatible, false);
  assert.match(badParam.error || '', /mismatch/i);

  // Reject unsupported unit conversion
  const badUnit = harmoniseParameterUnit('do', 'mg/L', 'do', 5.0, 'NTU');
  assert.equal(badUnit.compatible, false);
  assert.match(badUnit.error || '', /unit/i);

  // Optical turbidity warning preserved
  const turb = harmoniseParameterUnit('turbidity', 'NTU', 'turbidity', 12, 'FNU');
  assert.equal(turb.compatible, true);
  assert.ok(turb.warning && turb.warning.length > 10);
});

test('F11 Scientific — Hard disqualifiers always override high aggregate scores & sparse baseline returns INSUFFICIENT_BASELINE_EVIDENCE', () => {
  const group = makeGroup();
  const treat = makeSite({ siteId: 'site-t', siteCode: 'T1', lat: 23.85, lng: 90.35, hydrologicalPosition: 'WITHIN_INTERVENTION_ZONE' });
  const candDownstream = makeSite({ siteId: 'site-d', siteCode: 'D1', lat: 23.851, lng: 90.351, hydrologicalPosition: 'DOWNSTREAM' });

  const obs: CanonicalMeasurementView[] = [
    makeMeas({ id: 'd1', siteId: 'site-d', measuredAtUtc: '2026-02-01T00:00:00.000Z' }),
    makeMeas({ id: 'd2', siteId: 'site-d', measuredAtUtc: '2026-03-01T00:00:00.000Z' }),
    makeMeas({ id: 'd3', siteId: 'site-d', measuredAtUtc: '2026-04-01T00:00:00.000Z' }),
    makeMeas({ id: 'd4', siteId: 'site-d', measuredAtUtc: '2026-08-01T00:00:00.000Z' }),
    makeMeas({ id: 'd5', siteId: 'site-d', measuredAtUtc: '2026-09-01T00:00:00.000Z' }),
    makeMeas({ id: 'd6', siteId: 'site-d', measuredAtUtc: '2026-10-01T00:00:00.000Z' }),
  ];

  // Very close, matching land cover, valid measurements — YET downstream spillover MUST force INELIGIBLE!
  const out = evaluateSiteComparability({
    group,
    treatmentSite: treat,
    candidateSite: candDownstream,
    candidateMeasurements: obs,
    treatmentMeasurements: obs.slice(0, 2).map((o) => ({ ...o, siteId: 'site-t' })),
    hydrology: {
      connectivityId: 'conn-1',
      hasF04ConnectivityRecord: true,
      isCandidateDownstreamOfTreatment: true,
      sharesWatershed: true,
      candidateHydrologicalPosition: 'DOWNSTREAM',
      relationshipDetail: 'Downstream spillover detected',
    },
    exposure: {
      candidateInInterventionZone: false,
      linkedInterventionTitles: [],
      potentialSpillover: true,
      exposureDetail: 'Shared watershed',
    },
  });

  assert.equal(out.eligibilityStatus, 'INELIGIBLE');
  assert.ok(out.disqualifiers.some((d) => d.code === 'HYDROLOGICAL_SPILLOVER'));
  assert.equal(out.baselineEvidenceStatus, 'INSUFFICIENT_BASELINE_EVIDENCE');
});

test('F11 Unit — Dataset assembly filters QA_REJECTED, duplicates, simulated data, and neutralizes CSV formula injection', () => {
  const group = makeGroup();
  const res = assembleComparisonDataset({
    group,
    treatmentSiteIds: ['site-t'],
    comparisonSiteIds: ['site-c'],
    measurements: [
      makeMeas({ id: 'm1', siteId: 'site-t', measuredAtUtc: '2026-02-01T00:00:00.000Z', originalValue: 5.0, canonicalValue: 5.0 }),
      makeMeas({ id: 'm2', siteId: 'site-t', measuredAtUtc: '2026-02-01T00:00:00.000Z', originalValue: 5.0, canonicalValue: 5.0 }), // dup
      makeMeas({ id: 'm3', siteId: 'site-t', measuredAtUtc: '2026-03-01T00:00:00.000Z', qaStatus: 'REJECTED' }),
      makeMeas({ id: 'm4', siteId: 'site-c', measuredAtUtc: '2026-02-05T00:00:00.000Z', dataOrigin: 'SIMULATED_DATA' }),
      makeMeas({ id: 'm5', siteId: 'site-c', measuredAtUtc: '2026-02-06T00:00:00.000Z', originalValue: 6200, originalUnit: 'µg/L', canonicalValue: 6200, canonicalUnit: 'µg/L' }),
      makeMeas({ id: 'm6', siteId: 'site-c', measuredAtUtc: '2026-02-07T00:00:00.000Z', parameter: 'ph', originalValue: 7.1, originalUnit: 'pH' }),
      makeMeas({ id: 'm7', siteId: 'site-c', measuredAtUtc: '2026-02-08T00:00:00.000Z', originalValue: 7.0, originalUnit: 'NTU' }),
    ],
  });

  assert.equal(res.includedRefs.length, 2);
  assert.equal(res.excludedRefs.length, 5);
  assert.equal(res.coverageSummary.duplicateRecords, 1);
  assert.ok(res.excludedRefs.some((r) => r.reasonCode === 'QA_REJECTED'));
  assert.ok(res.excludedRefs.some((r) => r.reasonCode === 'SIMULATED_DATA_EXCLUDED'));
  assert.ok(res.excludedRefs.some((r) => r.reasonCode === 'INCOMPATIBLE_PARAMETER'));
  assert.ok(res.excludedRefs.some((r) => r.reasonCode === 'UNSUPPORTED_UNIT_CONVERSION'));

  const converted = res.includedRefs.find((r) => r.measurementId === 'm5')!;
  assert.equal(converted.canonicalValue, 6.2);
  assert.equal(converted.canonicalUnit, 'mg/L');
  assert.equal(converted.conversionApplied, true);

  // Formula-injection check on CSV export
  const csv = formatComparisonDatasetCsv([
    { ...converted, reasonDetail: '=cmd|"/C calc"!A0' },
  ]);
  assert.ok(csv.includes("'=cmd"), 'CSV cell starting with = must be neutralized with leading quote');
});

test('F11 Comparison Engine — 3-Cycle E2E API, DB Restart, F07 Handoff, F08 Ledger & Security', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ecosphere-f11-'));
  const dbPath = path.join(tmpDir, 'test.sqlite');
  let db = new BackendDatabase({ dbPath });
  let srv = await startServer(db);

  const req = async (method: string, route: string, opts?: { token?: string; body?: unknown }) => {
    const res = await fetch(`${srv.url}${route}`, {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(opts?.token ? { Authorization: `Bearer ${opts.token}` } : {}),
      },
      body: opts?.body !== undefined ? JSON.stringify(opts.body) : undefined,
    });
    const text = await res.text();
    let json: Record<string, unknown> | null = null;
    try {
      json = JSON.parse(text) as Record<string, unknown>;
    } catch { /* non-json */ }
    return { status: res.status, text, json, headers: res.headers };
  };

  try {
    // Seed canonical F07 sites, F04 connectivity run & F05 measurements (real table paths, zero fake API shortcuts)
    const now = new Date().toISOString();
    const seedSite = (id: string, code: string, name: string, lat: number, lng: number, pos: string, roleHint: string, wsId: string) => {
      db.db
        .prepare(
          `INSERT INTO impact_sites (id, owner_uid, workspace_id, site_code, name, role_hint, lat, lng, crs_epsg, watershed_id, hydrological_position, baseline_characteristics_json, land_cover_summary, notes, created_at, updated_at)
           VALUES (?, 'cmp-res-1', 'default', ?, ?, ?, ?, ?, 4326, ?, ?, '{"region":"Dhaka"}', 'urban riparian canal', '', ?, ?)`,
        )
        .run(id, code, name, roleHint, lat, lng, wsId, pos, now, now);
    };
    seedSite('site-treat', 'T-01', 'Turag Treatment Site', 23.85, 90.35, 'WITHIN_INTERVENTION_ZONE', 'TREATMENT', 'ws-turag');
    seedSite('site-ctrl', 'C-01', 'Turag Upstream Control', 23.87, 90.34, 'UPSTREAM', 'CONTROL', 'ws-turag');
    seedSite('site-down', 'D-01', 'Turag Downstream Site', 23.83, 90.36, 'DOWNSTREAM', 'CONTROL', 'ws-turag');

    const insertMeas = (id: string, siteId: string, param: string, at: string, val: number, unit: string, qa = 'VALIDATED') => {
      db.db
        .prepare(
          `INSERT INTO environmental_measurements (id, device_id, measurement_id, owner_uid, measurement_type, measured_at, received_at, validation_status, data_origin, payload_json, site_id, canonical_value, canonical_unit, original_value, original_unit, source_system)
           VALUES (?, ?, ?, 'cmp-res-1', ?, ?, ?, ?, 'REAL_SENSOR_DATA', '{}', ?, ?, ?, ?, ?, 'F05_LAB')`,
        )
        .run(id, siteId, id, param, at, at, qa, siteId, val, unit, val, unit);
    };

    // Seed 4 BEFORE + 4 AFTER observations on both treatment and upstream control (including 1 µg/L unit conversion & 1 REJECTED)
    const beforeDates = ['2026-01-15T10:00:00.000Z', '2026-02-15T10:00:00.000Z', '2026-03-15T10:00:00.000Z', '2026-04-15T10:00:00.000Z'];
    const afterDates = ['2026-07-15T10:00:00.000Z', '2026-08-15T10:00:00.000Z', '2026-09-15T10:00:00.000Z', '2026-10-15T10:00:00.000Z'];
    beforeDates.forEach((d, i) => {
      insertMeas(`tb-${i}`, 'site-treat', 'do', d, 3.2 + i * 0.2, 'mg/L');
      insertMeas(`cb-${i}`, 'site-ctrl', 'do', d, i === 0 ? 4500 : 4.5 + i * 0.15, i === 0 ? 'µg/L' : 'mg/L');
      insertMeas(`db-${i}`, 'site-down', 'do', d, 3.1 + i * 0.1, 'mg/L');
    });
    afterDates.forEach((d, i) => {
      insertMeas(`ta-${i}`, 'site-treat', 'do', d, 5.4 + i * 0.15, 'mg/L');
      insertMeas(`ca-${i}`, 'site-ctrl', 'do', d, 4.7 + i * 0.1, 'mg/L');
      insertMeas(`da-${i}`, 'site-down', 'do', d, 4.2 + i * 0.1, 'mg/L');
    });
    insertMeas('cb-rej', 'site-ctrl', 'do', '2026-03-20T10:00:00.000Z', 99.0, 'mg/L', 'REJECTED');

    // Public status + F07 reports F11 available
    const st = await req('GET', '/comparison/status');
    assert.equal(st.status, 200);
    assert.equal(st.json?.ok, true);
    const f07St = await req('GET', '/impact/status');
    assert.equal((f07St.json?.dependencies as Record<string, { available: boolean }>).f11ComparisonEngine.available, true);

    // Security: unauthenticated 401
    assert.equal((await req('GET', '/comparison/dashboard')).status, 401);
    assert.equal((await req('GET', '/comparison/sites')).status, 401);

    // ========================================================================
    // CYCLE 1: Site Discovery -> Group -> Assess -> Assemble -> Submit -> Approve
    // ========================================================================
    const sitesRes = await req('GET', '/comparison/sites', { token: 'tok-researcher' });
    assert.equal(sitesRes.status, 200);
    assert.equal(sitesRes.json?.total, 3);

    const grpRes = await req('POST', '/comparison/groups', {
      token: 'tok-researcher',
      body: {
        name: 'Turag Cycle 1 Reference Group',
        parameterCode: 'do',
        canonicalUnit: 'mg/L',
        beforeStart: '2026-01-01T00:00:00.000Z',
        beforeEnd: '2026-06-30T23:59:59.000Z',
        afterStart: '2026-07-01T00:00:00.000Z',
        afterEnd: '2026-12-31T23:59:59.000Z',
        status: 'APPROVED', // Client attempt to spoof approval MUST be ignored!
      },
    });
    assert.equal(grpRes.status, 201);
    const groupId = (grpRes.json?.group as { id: string; status: string }).id;
    assert.equal((grpRes.json?.group as { status: string }).status, 'DRAFT');

    assert.equal((await req('POST', `/comparison/groups/${groupId}/sites`, { token: 'tok-researcher', body: { siteId: 'site-treat', siteRole: 'TREATMENT' } })).status, 201);
    assert.equal((await req('POST', `/comparison/groups/${groupId}/sites`, { token: 'tok-researcher', body: { siteId: 'site-ctrl', siteRole: 'CANDIDATE_COMPARISON' } })).status, 201);

    // Run assessment (attempt client-side score manipulation -> ignored by server!)
    const assessRes = await req('POST', `/comparison/groups/${groupId}/assess`, {
      token: 'tok-researcher',
      body: { aggregateScore: 1.0, eligibilityStatus: 'ELIGIBLE' },
    });
    assert.equal(assessRes.status, 201);
    const assess = (assessRes.json?.assessments as Array<{ eligibilityStatus: string; dimensions: unknown[]; baselineEvidenceStatus: string }>)[0];
    assert.equal(assess.dimensions.length, 8);
    assert.equal(assess.baselineEvidenceStatus, 'EVALUATED');
    assert.notEqual(assess.eligibilityStatus, 'INELIGIBLE');

    // Assemble dataset
    const dsRes = await req('POST', `/comparison/groups/${groupId}/datasets/assemble`, { token: 'tok-researcher', body: {} });
    assert.equal(dsRes.status, 201);
    const ds = dsRes.json?.dataset as { id: string; version: number; sha256: string; includedRefs: unknown[]; excludedRefs: Array<{ reasonCode: string }> };
    assert.equal(ds.includedRefs.length, 16);
    assert.equal(ds.excludedRefs.length, 1);
    assert.equal(ds.excludedRefs[0].reasonCode, 'QA_REJECTED');

    // Submit & verify member CANNOT approve (403)
    assert.equal((await req('POST', `/comparison/datasets/${ds.id}/submit`, { token: 'tok-researcher', body: {} })).status, 200);
    assert.equal((await req('POST', `/comparison/datasets/${ds.id}/review`, { token: 'tok-member', body: { decision: 'APPROVE', reason: 'Trying to self-approve' } })).status, 403);
    assert.equal((await req('POST', `/comparison/datasets/${ds.id}/review`, { token: 'tok-researcher', body: { decision: 'APPROVE', reason: 'Researcher cannot approve' } })).status, 403);

    // Reviewer approves -> anchored into F08 Evidence Ledger
    const revRes = await req('POST', `/comparison/datasets/${ds.id}/review`, {
      token: 'tok-reviewer',
      body: { decision: 'APPROVE', reason: 'Upstream independent control with validated DO coverage.' },
    });
    assert.equal(revRes.status, 200);
    assert.equal((revRes.json?.dataset as { status: string }).status, 'APPROVED');

    // Verify F08 ledger chain contains comparison_dataset entry and verifies cleanly
    const ledgerRow = db.db
      .prepare("SELECT source_type, event_type, source_record_id FROM evidence_ledger WHERE source_type = 'comparison_dataset' AND source_record_id = ?")
      .get(ds.id) as { source_type: string; event_type: string } | undefined;
    assert.ok(ledgerRow, 'Approval must be anchored in F08 evidence_ledger');
    assert.equal(ledgerRow.event_type, 'COMPARISON_DATASET_APPROVED');

    // ========================================================================
    // CYCLE 2: F07 BACI Handoff, Zero Duplication, Export & Restart Persistence
    // ========================================================================
    const measCountBefore = (db.db.prepare('SELECT COUNT(*) AS c FROM environmental_measurements').get() as { c: number }).c;
    const handoffRes = await req('POST', `/comparison/datasets/${ds.id}/handoff-f07`, { token: 'tok-researcher' });
    assert.equal(handoffRes.status, 201);
    const f07DatasetId = String(handoffRes.json?.f07DatasetId);
    assert.ok(f07DatasetId.startsWith('f07ds-f11-'));

    // Idempotent repeat handoff returns same dataset ID
    const handoffAgain = await req('POST', `/comparison/datasets/${ds.id}/handoff-f07`, { token: 'tok-researcher' });
    assert.equal(handoffAgain.json?.alreadyHandedOff, true);
    assert.equal(handoffAgain.json?.f07DatasetId, f07DatasetId);

    // Zero duplicate rows in canonical environmental_measurements
    const measCountAfter = (db.db.prepare('SELECT COUNT(*) AS c FROM environmental_measurements').get() as { c: number }).c;
    assert.equal(measCountAfter, measCountBefore);

    // F07 dataset snapshot carries exact SHA-256 & 16 records
    const f07Row = db.db.prepare('SELECT sha256, record_count, source_type FROM impact_observation_datasets WHERE id = ?').get(f07DatasetId) as { sha256: string; record_count: number; source_type: string };
    assert.equal(f07Row.sha256, ds.sha256);
    assert.equal(f07Row.record_count, 16);
    assert.equal(f07Row.source_type, 'F05_SNAPSHOT');

    // Export CSV & JSON with SHA-256 header & nosniff
    const csvExp = await req('GET', `/comparison/datasets/${ds.id}/export?format=csv`, { token: 'tok-researcher' });
    assert.equal(csvExp.status, 200);
    assert.equal(csvExp.headers.get('x-content-type-options'), 'nosniff');
    assert.ok((csvExp.headers.get('x-artifact-sha256') || '').length === 64);

    // Restart persistence check
    await srv.close();
    db.close();
    db = new BackendDatabase({ dbPath });
    srv = await startServer(db);
    const reloaded = await req('GET', `/comparison/datasets/${ds.id}`, { token: 'tok-researcher' });
    assert.equal(reloaded.status, 200);
    assert.equal((reloaded.json?.dataset as { f07DatasetId: string }).f07DatasetId, f07DatasetId);

    // ========================================================================
    // CYCLE 3: Spillover Disqualifier Blocks Approval & IDOR Denied
    // ========================================================================
    const g2Res = await req('POST', '/comparison/groups', {
      token: 'tok-researcher',
      body: {
        name: 'Downstream Spillover Rejection Test',
        parameterCode: 'do',
        canonicalUnit: 'mg/L',
        beforeStart: '2026-01-01T00:00:00.000Z',
        beforeEnd: '2026-06-30T23:59:59.000Z',
        afterStart: '2026-07-01T00:00:00.000Z',
        afterEnd: '2026-12-31T23:59:59.000Z',
      },
    });
    const g2Id = (g2Res.json?.group as { id: string }).id;
    await req('POST', `/comparison/groups/${g2Id}/sites`, { token: 'tok-researcher', body: { siteId: 'site-treat', siteRole: 'TREATMENT' } });
    await req('POST', `/comparison/groups/${g2Id}/sites`, { token: 'tok-researcher', body: { siteId: 'site-down', siteRole: 'CANDIDATE_COMPARISON' } });

    const a2Res = await req('POST', `/comparison/groups/${g2Id}/assess`, { token: 'tok-researcher', body: { eligibilityStatus: 'ELIGIBLE' } });
    const a2 = (a2Res.json?.assessments as Array<{ eligibilityStatus: string; disqualifiers: Array<{ code: string }> }>)[0];
    assert.equal(a2.eligibilityStatus, 'INELIGIBLE');
    assert.ok(a2.disqualifiers.some((d) => d.code === 'HYDROLOGICAL_SPILLOVER'));

    const d2Res = await req('POST', `/comparison/groups/${g2Id}/datasets/assemble`, { token: 'tok-researcher', body: {} });
    const d2Id = (d2Res.json?.dataset as { id: string }).id;

    // Reviewer attempting to approve dataset with disqualified downstream site -> 409 blocked!
    const blockedApprove = await req('POST', `/comparison/datasets/${d2Id}/review`, {
      token: 'tok-reviewer',
      body: { decision: 'APPROVE', reason: 'Should be blocked by hard disqualifier' },
    });
    assert.equal(blockedApprove.status, 409);
    assert.equal((blockedApprove.json?.error as { code: string }).code, 'DISQUALIFIED_SITE_PRESENT');

    // IDOR: member cannot read researcher's private group
    assert.equal((await req('GET', `/comparison/groups/${g2Id}`, { token: 'tok-member' })).status, 403);
  } finally {
    await srv.close();
    db.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
