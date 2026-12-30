import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import express from 'express';
import { createApiV1Router } from '../apiV1Router';
import { BackendDatabase } from '../db';
import { TelemetryIngestionWorker } from '../mqttWorker';
import type { TokenVerifierFn } from '../authMiddleware';

interface TestUser {
  uid: string;
  email: string;
  name: string;
  emailVerified: boolean;
}

const USERS: Record<string, TestUser> = {
  'tok-researcher-a': {
    uid: 'uid-res-a',
    email: 'researcher.a@ecosphere.test',
    name: 'Researcher A',
    emailVerified: true,
  },
  'tok-researcher-b': {
    uid: 'uid-res-b',
    email: 'researcher.b@ecosphere.test',
    name: 'Researcher B',
    emailVerified: true,
  },
  'tok-reviewer': {
    uid: 'uid-rev',
    email: 'reviewer@ecosphere.test',
    name: 'Data Reviewer',
    emailVerified: true,
  },
  'tok-unverified': {
    uid: 'uid-unv',
    email: 'unverified@ecosphere.test',
    name: 'Unverified User',
    emailVerified: false,
  },
};

function makeHarness(tmpDir: string) {
  const dbPath = path.join(tmpDir, 'ecosphere-f07-test.sqlite');
  const db = new BackendDatabase({ dbPath, storageDir: tmpDir });
  db.grantUserRole('uid-res-a', 'researcher', 'system-test');
  db.grantUserRole('uid-res-b', 'researcher', 'system-test');
  db.grantUserRole('uid-rev', 'reviewer', 'system-test');

  const verifyToken: TokenVerifierFn = async (idToken: string) => {
    const u = USERS[idToken];
    if (!u) throw new Error('Invalid test token');
    return {
      uid: u.uid,
      email: u.email,
      displayName: u.name,
      emailVerified: u.emailVerified,
    };
  };

  const mqttWorker = new TelemetryIngestionWorker(db);
  const app = express();
  app.use(express.json({ limit: '4mb' }));
  app.use('/api/v1', createApiV1Router({ db, mqttWorker, verifyToken }));

  const server = app.listen(0);
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  const baseUrl = `http://127.0.0.1:${port}/api/v1`;

  async function req(method: string, urlPath: string, opts?: { token?: string; body?: unknown }) {
    const headers: Record<string, string> = {};
    if (opts?.token) headers.Authorization = `Bearer ${opts.token}`;
    if (opts?.body !== undefined) headers['Content-Type'] = 'application/json';
    const res = await fetch(`${baseUrl}${urlPath}`, {
      method,
      headers,
      body: opts?.body !== undefined ? JSON.stringify(opts.body) : undefined,
    });
    const text = await res.text();
    let json: Record<string, unknown> | null = null;
    try {
      json = JSON.parse(text) as Record<string, unknown>;
    } catch {
      json = null;
    }
    return { status: res.status, headers: res.headers, text, json };
  }

  return {
    db,
    dbPath,
    baseUrl,
    req,
    close: async () => {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      db.close();
    },
  };
}

test('F07 BACI Evaluation Framework — Auth, RBAC, F05 Integration & 3 Independent Acceptance Cycles', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ecosphere-f07-'));
  const h = makeHarness(tmpDir);

  try {
    // ------------------------------------------------------------------------
    // 0. Public status & honest engine reporting
    // ------------------------------------------------------------------------
    const st = await h.req('GET', '/impact/status');
    assert.equal(st.status, 200);
    assert.equal(st.json?.ok, true);
    const engine = st.json?.engine as Record<string, unknown>;
    assert.equal(engine.available, true);
    assert.equal((st.json?.dependencies as Record<string, { available: boolean }>).f11ComparisonEngine.available, true);

    // ------------------------------------------------------------------------
    // 1. Auth & Unverified Email Guards
    // ------------------------------------------------------------------------
    assert.equal((await h.req('GET', '/impact/dashboard')).status, 401);
    assert.equal((await h.req('GET', '/impact/interventions', { token: 'tok-unverified' })).status, 403);
    assert.equal((await h.req('GET', '/impact/audit-events', { token: 'tok-researcher-a' })).status, 403);

    // ------------------------------------------------------------------------
    // CYCLE 1: Single-site Bangladesh canal BOD treatment (Synthetic Test Data)
    // ------------------------------------------------------------------------
    const iv1Res = await h.req('POST', '/impact/interventions', {
      token: 'tok-researcher-a',
      body: {
        title: 'Turag Canal Decentralized Biofilter (Synthetic Cycle 1)',
        interventionType: 'WASTEWATER_TREATMENT',
        status: 'IMPLEMENTED',
        locationLabel: 'Dhaka Canal Reach A',
        targetParameters: ['bod'],
      },
    });
    assert.equal(iv1Res.status, 201);
    const iv1Id = (iv1Res.json?.intervention as { id: string }).id;

    const t1Res = await h.req('POST', '/impact/sites', {
      token: 'tok-researcher-a',
      body: { siteCode: 'C1-T1', name: 'Canal Treatment Reach', roleHint: 'TREATMENT', hydrologicalPosition: 'WITHIN_INTERVENTION_ZONE' },
    });
    const c1Res = await h.req('POST', '/impact/sites', {
      token: 'tok-researcher-a',
      body: { siteCode: 'C1-C1', name: 'Independent Upstream Control', roleHint: 'CONTROL', hydrologicalPosition: 'UPSTREAM' },
    });
    assert.equal(t1Res.status, 201);
    assert.equal(c1Res.status, 201);
    const t1Id = (t1Res.json?.site as { id: string }).id;
    const c1Id = (c1Res.json?.site as { id: string }).id;

    // Seed F05 canonical measurements including one REJECTED record that MUST be excluded
    const now = new Date().toISOString();
    h.db.insertMeasurement({
      id: 'f05-valid-1',
      deviceId: 'dev-c1',
      measurementId: 'm-1',
      ownerUid: 'uid-res-a',
      measurementType: 'bod',
      value: 30.0,
      unit: 'mg/L',
      measuredAt: '2025-01-10T06:00:00Z',
      receivedAt: now,
      validationStatus: 'VALIDATED',
      dataOrigin: 'FIELD_DEVICE',
      location: { lat: 23.81, lng: 90.41, precisionM: 20, label: 'C1-T1' },
      metadata: { isSyntheticTestData: true },
    } as never);
    h.db.db.prepare('UPDATE environmental_measurements SET site_id = ?, canonical_value = ?, canonical_unit = ? WHERE id = ?').run('C1-T1', 30.0, 'mg/L', 'f05-valid-1');
    h.db.insertMeasurement({
      id: 'f05-rej-1',
      deviceId: 'dev-c1',
      measurementId: 'm-2',
      ownerUid: 'uid-res-a',
      measurementType: 'bod',
      value: 999.0,
      unit: 'mg/L',
      measuredAt: '2025-01-11T06:00:00Z',
      receivedAt: now,
      validationStatus: 'REJECTED',
      dataOrigin: 'FIELD_DEVICE',
      location: { lat: 23.81, lng: 90.41, precisionM: 20, label: 'C1-T1' },
      metadata: { isSyntheticTestData: true },
    } as never);
    h.db.db.prepare('UPDATE environmental_measurements SET site_id = ?, canonical_value = ?, canonical_unit = ? WHERE id = ?').run('C1-T1', 999.0, 'mg/L', 'f05-rej-1');

    const cycle1Csv = [
      'id,site_id,measured_at,value,unit,qa_status,calibration_status,uncertainty_sd',
      'b1,C1-T1,2025-01-05T06:00:00Z,29.0,mg/L,VALIDATED,VALID,0.5',
      'b2,C1-T1,2025-01-12T06:00:00Z,31.0,mg/L,VALIDATED,VALID,0.5',
      'b3,C1-T1,2025-01-19T06:00:00Z,30.0,mg/L,VALIDATED,VALID,0.5',
      'b4,C1-T1,2025-01-26T06:00:00Z,30.0,mg/L,VALIDATED,VALID,0.5',
      'b5,C1-T1,2025-03-05T06:00:00Z,17.5,mg/L,VALIDATED,VALID,0.5',
      'b6,C1-T1,2025-03-12T06:00:00Z,18.5,mg/L,VALIDATED,VALID,0.5',
      'b7,C1-T1,2025-03-19T06:00:00Z,18.0,mg/L,VALIDATED,VALID,0.5',
      'b8,C1-T1,2025-03-26T06:00:00Z,18.0,mg/L,VALIDATED,VALID,0.5',
      'b9,C1-C1,2025-01-05T06:00:00Z,27.5,mg/L,VALIDATED,VALID,0.5',
      'b10,C1-C1,2025-01-12T06:00:00Z,28.5,mg/L,VALIDATED,VALID,0.5',
      'b11,C1-C1,2025-01-19T06:00:00Z,28.0,mg/L,VALIDATED,VALID,0.5',
      'b12,C1-C1,2025-01-26T06:00:00Z,28.0,mg/L,VALIDATED,VALID,0.5',
      'b13,C1-C1,2025-03-05T06:00:00Z,25.5,mg/L,VALIDATED,VALID,0.5',
      'b14,C1-C1,2025-03-12T06:00:00Z,26.5,mg/L,VALIDATED,VALID,0.5',
      'b15,C1-C1,2025-03-19T06:00:00Z,26.0,mg/L,VALIDATED,VALID,0.5',
      'b16,C1-C1,2025-03-26T06:00:00Z,26.0,mg/L,VALIDATED,VALID,0.5',
      // Transition, duplicate, unit error, missing value
      'ex1,C1-T1,2025-02-15T06:00:00Z,40.0,mg/L,VALIDATED,VALID,0.5',
      'ex2,C1-T1,2025-01-12T06:00:00Z,31.0,mg/L,VALIDATED,VALID,0.5',
      'ex3,C1-T1,2025-01-20T06:00:00Z,10.0,NTU,VALIDATED,VALID,0.5',
      'ex4,C1-T1,2025-01-22T06:00:00Z,,mg/L,VALIDATED,VALID,0.5',
    ].join('\n');

    const ds1Res = await h.req('POST', '/impact/datasets/import-csv', {
      token: 'tok-researcher-a',
      body: {
        name: 'Cycle 1 Canal BOD Synthetic Fixture',
        parameterCode: 'bod',
        originalUnit: 'mg/L',
        csvText: cycle1Csv,
        isSyntheticTestData: true,
      },
    });
    assert.equal(ds1Res.status, 201);
    const ds1Id = (ds1Res.json?.dataset as { id: string }).id;

    const ev1Res = await h.req('POST', '/impact/baci/evaluate', {
      token: 'tok-researcher-a',
      body: {
        interventionId: iv1Id,
        title: 'Cycle 1 — Canal BOD BACI',
        parameterCode: 'bod',
        canonicalUnit: 'mg/L',
        studyPeriods: {
          beforeStart: '2025-01-01T00:00:00Z',
          beforeEnd: '2025-01-31T23:59:59Z',
          afterStart: '2025-03-01T00:00:00Z',
          afterEnd: '2025-03-31T23:59:59Z',
          transitionPeriods: [{ startAt: '2025-02-01T00:00:00Z', endAt: '2025-02-28T23:59:59Z', label: 'Biofilter commissioning' }],
        },
        siteAssignments: [
          { siteId: t1Id, siteGroup: 'TREATMENT' },
          { siteId: c1Id, siteGroup: 'CONTROL' },
        ],
        datasetIds: [ds1Id],
        includeF05Canonical: true,
        randomSeed: 101,
      },
    });
    assert.equal(ev1Res.status, 201);
    const ev1Id = (ev1Res.json?.evaluation as { id: string }).id;
    const r1 = ev1Res.json?.result as {
      baciEstimate: number;
      interpretationCategory: string;
      causalQualification: string;
    };
    // Included 16 CSV + 1 valid F05 (value=30.0 matches mean 30.0 exactly!) -> BACI = -10.0
    assert.ok(Math.abs(r1.baciEstimate - -10.0) < 1e-6, `Expected -10.0, got ${r1.baciEstimate}`);
    assert.equal(r1.interpretationCategory, 'ASSOCIATED_IMPROVEMENT');
    assert.equal(r1.causalQualification, 'QUASI_EXPERIMENTAL_ASSOCIATION_NOT_PROOF');
    const c1Counts = ev1Res.json?.selectionCounts as { included: number; excluded: number };
    assert.equal(c1Counts.included, 17);
    assert.equal(c1Counts.excluded, 5); // 4 CSV exclusions + 1 REJECTED F05 record!

    // ------------------------------------------------------------------------
    // CYCLE 2: Multi-site DO wetland restoration with F04 downstream spillover
    // ------------------------------------------------------------------------
    const iv2Res = await h.req('POST', '/impact/interventions', {
      token: 'tok-researcher-a',
      body: {
        title: 'Multi-Site Wetland Restoration (Synthetic Cycle 2)',
        interventionType: 'WETLAND_RESTORATION',
        status: 'MONITORING',
        targetParameters: ['do'],
      },
    });
    const iv2Id = (iv2Res.json?.intervention as { id: string }).id;
    const c2SiteIds: Array<{ id: string; code: string; group: 'TREATMENT' | 'CONTROL' }> = [];
    for (const code of ['C2-T1', 'C2-T2', 'C2-T3', 'C2-C1', 'C2-C2', 'C2-C3']) {
      const grp = code.includes('-T') ? 'TREATMENT' : 'CONTROL';
      const sr = await h.req('POST', '/impact/sites', {
        token: 'tok-researcher-a',
        body: {
          siteCode: code,
          name: `Wetland Site ${code}`,
          roleHint: grp,
          hydrologicalPosition: code === 'C2-C2' ? 'DOWNSTREAM' : 'INDEPENDENT_WATERSHED',
        },
      });
      assert.equal(sr.status, 201);
      c2SiteIds.push({ id: (sr.json?.site as { id: string }).id, code, group: grp });
    }

    const c2Lines = ['id,site_id,measured_at,value,unit,qa_status,calibration_status'];
    const datesPre = ['2025-01-04T06:00:00Z', '2025-01-11T06:00:00Z', '2025-01-18T06:00:00Z', '2025-01-25T06:00:00Z'];
    const datesPost = ['2025-04-04T06:00:00Z', '2025-04-11T06:00:00Z', '2025-04-18T06:00:00Z', '2025-04-25T06:00:00Z'];
    c2SiteIds.forEach((s, si) => {
      datesPre.forEach((dt, di) => {
        const v = 4.2 + 0.3 * si + 0.08 * di + (di % 2 === 0 ? 0.05 : -0.05);
        c2Lines.push(`${s.code}-pre-${di},${s.code},${dt},${v.toFixed(3)},mg/L,VALIDATED,VALID`);
      });
      datesPost.forEach((dt, di) => {
        const v = 4.2 + 0.3 * si + 0.3 + 0.08 * di + (s.group === 'TREATMENT' ? 1.8 : 0.0) + (di % 2 === 0 ? 0.05 : -0.05);
        c2Lines.push(`${s.code}-post-${di},${s.code},${dt},${v.toFixed(3)},mg/L,VALIDATED,VALID`);
      });
    });

    const ds2Res = await h.req('POST', '/impact/datasets/import-csv', {
      token: 'tok-researcher-a',
      body: {
        name: 'Cycle 2 Multi-Site DO Synthetic Fixture',
        parameterCode: 'do',
        originalUnit: 'mg/L',
        csvText: c2Lines.join('\n'),
        isSyntheticTestData: true,
      },
    });
    const ds2Id = (ds2Res.json?.dataset as { id: string }).id;

    const ev2Res = await h.req('POST', '/impact/baci/evaluate', {
      token: 'tok-researcher-a',
      body: {
        interventionId: iv2Id,
        title: 'Cycle 2 — Multi-Site DO LMM & Spillover',
        parameterCode: 'do',
        canonicalUnit: 'mg/L',
        studyPeriods: {
          beforeStart: '2025-01-01T00:00:00Z',
          beforeEnd: '2025-01-31T23:59:59Z',
          afterStart: '2025-04-01T00:00:00Z',
          afterEnd: '2025-04-30T23:59:59Z',
        },
        siteAssignments: c2SiteIds.map((s) => ({ siteId: s.id, siteGroup: s.group })),
        datasetIds: [ds2Id],
        includeF05Canonical: false,
        preferredModel: 'LMM_RANDOM_INTERCEPT',
        confounders: [{ category: 'SEASONAL', note: 'Early monsoon discharge shift between January and April' }],
        randomSeed: 2025,
      },
    });
    assert.equal(ev2Res.status, 201);
    const r2 = ev2Res.json?.result as {
      primaryModelType: string;
      baciEstimate: number;
      causalQualification: string;
      timeSeries: { gapCount: number };
    };
    assert.equal(r2.primaryModelType, 'LMM_RANDOM_INTERCEPT');
    assert.ok(Math.abs(r2.baciEstimate - 1.8) < 0.05);
    assert.equal(r2.causalQualification, 'OBSERVATIONAL_WITH_MAJOR_ASSUMPTION_CONCERNS');
    assert.ok(r2.timeSeries.gapCount >= 1, 'Expected missing Feb/Mar intervals to remain explicit gaps');
    const c2Sens = ev2Res.json?.sensitivityRuns as unknown[];
    assert.ok(c2Sens.length >= 6, `Expected >= 6 sensitivity variants, got ${c2Sens.length}`);

    // ------------------------------------------------------------------------
    // CYCLE 3: Independent pH evaluation, deterministic recalc v2, SHA-256 exports & IDOR
    // ------------------------------------------------------------------------
    const iv3Res = await h.req('POST', '/impact/interventions', {
      token: 'tok-researcher-a',
      body: {
        title: 'Industrial Acid Discharge Neutralization (Synthetic Cycle 3)',
        interventionType: 'INDUSTRIAL_DISCHARGE_CONTROL',
        status: 'IMPLEMENTED',
        targetParameters: ['ph'],
      },
    });
    const iv3Id = (iv3Res.json?.intervention as { id: string }).id;
    const c3Csv = [
      'id,site_id,measured_at,value,unit,qa_status,calibration_status',
      'p1,C1-T1,2025-01-05T06:00:00Z,5.4,pH,VALIDATED,VALID',
      'p2,C1-T1,2025-01-12T06:00:00Z,5.5,pH,VALIDATED,VALID',
      'p3,C1-T1,2025-03-05T06:00:00Z,7.0,pH,VALIDATED,VALID',
      'p4,C1-T1,2025-03-12T06:00:00Z,7.1,pH,VALIDATED,VALID',
      'p5,C1-C1,2025-01-05T06:00:00Z,7.0,pH,VALIDATED,VALID',
      'p6,C1-C1,2025-01-12T06:00:00Z,7.1,pH,VALIDATED,VALID',
      'p7,C1-C1,2025-03-05T06:00:00Z,7.0,pH,VALIDATED,VALID',
      'p8,C1-C1,2025-03-12T06:00:00Z,7.1,pH,VALIDATED,VALID',
    ].join('\n');
    const ds3Res = await h.req('POST', '/impact/datasets/import-csv', {
      token: 'tok-researcher-a',
      body: { name: 'Cycle 3 pH Synthetic Fixture', parameterCode: 'ph', originalUnit: 'pH', csvText: c3Csv, isSyntheticTestData: true },
    });
    const ev3Res = await h.req('POST', '/impact/baci/evaluate', {
      token: 'tok-researcher-a',
      body: {
        interventionId: iv3Id,
        title: 'Cycle 3 — Neutralization pH BACI',
        parameterCode: 'ph',
        canonicalUnit: 'pH',
        studyPeriods: {
          beforeStart: '2025-01-01T00:00:00Z',
          beforeEnd: '2025-01-31T23:59:59Z',
          afterStart: '2025-03-01T00:00:00Z',
          afterEnd: '2025-03-31T23:59:59Z',
        },
        siteAssignments: [
          { siteId: t1Id, siteGroup: 'TREATMENT' },
          { siteId: c1Id, siteGroup: 'CONTROL' },
        ],
        datasetIds: [(ds3Res.json?.dataset as { id: string }).id],
        includeF05Canonical: false,
        randomSeed: 303,
      },
    });
    assert.equal(ev3Res.status, 201, `ev3 failed: ${JSON.stringify(ev3Res.json)}`);
    const ev3Id = (ev3Res.json?.evaluation as { id: string }).id;
    const ev3V1 = ev3Res.json?.result as { baciEstimate: number; inputSnapshotSha256: string; interpretationCategory: string };
    assert.equal(ev3V1.interpretationCategory, 'STATISTICALLY_SUPPORTED_MOVEMENT_TOWARD_OPTIMAL_RANGE');

    // Deterministic recalculation from immutable snapshot -> v2 with identical SHA-256 & estimate
    const recalcRes = await h.req('POST', `/impact/evaluations/${ev3Id}/recalculate`, { token: 'tok-researcher-a' });
    assert.equal(recalcRes.status, 200);
    const ev3V2 = recalcRes.json?.result as { version: number; baciEstimate: number; inputSnapshotSha256: string };
    assert.equal(ev3V2.version, 2);
    assert.equal(ev3V2.inputSnapshotSha256, ev3V1.inputSnapshotSha256);
    assert.equal(ev3V2.baciEstimate, ev3V1.baciEstimate);

    // Distinct evaluation IDs across all 3 cycles
    const ev2Id = (ev2Res.json?.evaluation as { id: string }).id;
    assert.equal(new Set([ev1Id, ev2Id, ev3Id]).size, 3);

    // Export CSV, JSON, PDF & verify SHA-256 + nosniff
    for (const fmt of ['CSV', 'JSON', 'PDF'] as const) {
      const repRes = await h.req('POST', `/impact/evaluations/${ev3Id}/report`, {
        token: 'tok-researcher-a',
        body: { format: fmt },
      });
      assert.equal(repRes.status, 201);
      const art = repRes.json?.artifact as { id: string; sha256: string };
      const dl = await fetch(`${h.baseUrl}/impact/artifacts/${art.id}/download`, {
        headers: { Authorization: `Bearer tok-researcher-a` },
      });
      assert.equal(dl.status, 200);
      assert.equal(dl.headers.get('x-content-type-options'), 'nosniff');
      const buf = Buffer.from(await dl.arrayBuffer());
      const actualHash = crypto.createHash('sha256').update(buf).digest('hex');
      assert.equal(actualHash, art.sha256);
      if (fmt === 'PDF') assert.equal(buf.subarray(0, 5).toString('utf8'), '%PDF-');

      // IDOR isolation: Researcher B must get 403 downloading Researcher A's artifact
      const idorDl = await h.req('GET', `/impact/artifacts/${art.id}/download`, { token: 'tok-researcher-b' });
      assert.equal(idorDl.status, 403);
    }

    // IDOR isolation on evaluation read & recalculate; Reviewer can read but NOT mutate
    assert.equal((await h.req('GET', `/impact/evaluations/${ev1Id}`, { token: 'tok-researcher-b' })).status, 403);
    assert.equal((await h.req('POST', `/impact/evaluations/${ev3Id}/recalculate`, { token: 'tok-researcher-b' })).status, 403);
    assert.equal((await h.req('GET', `/impact/evaluations/${ev1Id}`, { token: 'tok-reviewer' })).status, 200);
    assert.equal((await h.req('POST', `/impact/evaluations/${ev3Id}/recalculate`, { token: 'tok-reviewer' })).status, 403);

    // Audit events visible to reviewer/admin
    const audRes = await h.req('GET', '/impact/audit-events', { token: 'tok-reviewer' });
    assert.equal(audRes.status, 200);
    assert.ok((audRes.json?.auditEvents as unknown[]).length >= 8);
  } finally {
    await h.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
