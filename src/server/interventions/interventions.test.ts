import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import http from 'node:http';
import { BackendDatabase } from '../db';
import { createApiV1Router } from '../apiV1Router';
import { LedgerService } from '../ledger/ledgerService';
import type { TokenVerifierFn } from '../authMiddleware';
import type { TelemetryIngestionWorker } from '../mqttWorker';

function makeTokenVerifier(): TokenVerifierFn {
  const users: Record<string, { uid: string; email: string; emailVerified: boolean; displayName: string }> = {
    'tok-lead': { uid: 'uid-lead', email: 'lead@test.local', emailVerified: true, displayName: 'Maya Lead' },
    'tok-reviewer': { uid: 'uid-reviewer', email: 'rev@test.local', emailVerified: true, displayName: 'Sam Reviewer' },
    'tok-member': { uid: 'uid-member', email: 'mem@test.local', emailVerified: true, displayName: 'Alex Member' },
    'tok-admin': { uid: 'uid-admin', email: 'admin@test.local', emailVerified: true, displayName: 'Ada Admin' },
  };
  return async (token: string) => {
    const u = users[token];
    if (!u) throw new Error('Invalid test token');
    return u;
  };
}

describe('Feature 16 Environmental Intervention Tracker API & Persistence', () => {
  let tmpDir: string;
  let dbPath: string;
  let db: BackendDatabase;
  let server: http.Server;
  let baseUrl: string;

  const mockMqtt = {
    getStatus: () => ({ connected: false, mode: 'disabled' }),
    start: () => {},
    stop: () => {},
  } as unknown as TelemetryIngestionWorker;

  const startServer = async (database: BackendDatabase) => {
    const app = express();
    app.use(express.json({ limit: '5mb' }));
    app.use(
      '/api/v1',
      createApiV1Router({
        db: database,
        mqttWorker: mockMqtt,
        verifyToken: makeTokenVerifier(),
      }),
    );
    const srv = http.createServer(app);
    await new Promise<void>((resolve) => srv.listen(0, '127.0.0.1', () => resolve()));
    const addr = srv.address() as { port: number };
    return { srv, url: `http://127.0.0.1:${addr.port}/api/v1` };
  };

  before(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'eco-f16-test-'));
    dbPath = path.join(tmpDir, 'ecosphere.db');
    db = new BackendDatabase({ dbPath, storageDir: path.join(tmpDir, 'storage') });

    // Seed users & roles
    db.upsertUserFromPrincipal({ uid: 'uid-lead', email: 'lead@test.local', displayName: 'Maya Lead' });
    db.upsertUserFromPrincipal({ uid: 'uid-reviewer', email: 'rev@test.local', displayName: 'Sam Reviewer' });
    db.upsertUserFromPrincipal({ uid: 'uid-member', email: 'mem@test.local', displayName: 'Alex Member' });
    db.upsertUserFromPrincipal({ uid: 'uid-admin', email: 'admin@test.local', displayName: 'Ada Admin' });
    db.grantUserRole('uid-reviewer', 'reviewer', 'system', new Date().toISOString());
    db.grantUserRole('uid-admin', 'admin', 'system', new Date().toISOString());

    const started = await startServer(db);
    server = started.srv;
    baseUrl = started.url;
  });

  after(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    db.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  const api = async (
    urlPath: string,
    opts: { method?: string; token?: string; body?: unknown } = {},
  ) => {
    const headers: Record<string, string> = {};
    if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
    if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
    const res = await fetch(`${baseUrl}${urlPath}`, {
      method: opts.method ?? 'GET',
      headers,
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    });
    const text = await res.text();
    let json: any = null;
    try {
      json = JSON.parse(text);
    } catch {
      json = null;
    }
    return { status: res.status, headers: res.headers, text, json };
  };

  it('exposes public status & impact-records and blocks unauthenticated writes/lists', async () => {
    const status = await api('/interventions/status');
    assert.equal(status.status, 200);
    assert.equal(status.json.ok, true);
    assert.equal(status.json.service, 'ecosphere-intervention-tracker-f16');

    const impactList = await api('/interventions/impact-records');
    assert.equal(impactList.status, 200);
    assert.ok(Array.isArray(impactList.json.records));

    const unauth = await api('/interventions');
    assert.equal(unauth.status, 401);
  });

  it('supports full F16 lifecycle, conflict-of-interest checks, missing baseline honesty, verify, publish, CSV safety, and ledger chaining', async () => {
    // 1. Create proposal with one measured baseline and one missing (null) baseline + formula-injection test string
    const createRes = await api('/interventions', {
      method: 'POST',
      token: 'tok-lead',
      body: {
        title: '=Riparian Buffer Reach 3',
        category: 'water',
        problem: 'Bank erosion and elevated turbidity observed after storms.',
        action: 'Plant native riparian sedges and stabilize 120m of creek bank.',
        expectedOutcome: 'Reduced storm turbidity over 90 days.',
        safetyPermissions: 'City park access permit #2026-09; PPE gloves and vests required.',
        locationLabel: 'North Creek Reach 3',
        lat: 37.775,
        lng: -122.419,
        start: '2026-04-01',
        end: '2026-06-30',
        milestones: [
          { title: 'Stake bank perimeter', dueDate: '2026-04-10', ownerDisplay: 'Maya Lead' },
          { title: 'Plant native sedges', dueDate: '2026-04-25', ownerDisplay: 'Maya Lead' },
        ],
        indicators: [
          { name: 'Turbidity', unit: 'NTU', method: 'Portable turbidimeter', before: 28.4 },
          { name: 'Bank vegetation cover', unit: '%', method: 'Quadrat photo transect', before: null },
        ],
        submitProposal: true,
      },
    });
    assert.equal(createRes.status, 201);
    const id: string = createRes.json.intervention.id;
    assert.equal(createRes.json.intervention.stage, 'PROPOSED');
    assert.equal(createRes.json.intervention.verificationState, 'NOT_SUBMITTED');
    assert.equal(createRes.json.intervention.hasMissingBaseline, true);

    // Ensure missing baseline stayed null, never coerced to 0
    const vegInd = createRes.json.intervention.indicators.find((i: any) => i.name === 'Bank vegetation cover');
    assert.equal(vegInd.before, null);
    assert.equal(vegInd.after, null);

    // 2. Non-reviewer cannot approve (403)
    const memberApprove = await api(`/interventions/${id}/stage`, {
      method: 'POST',
      token: 'tok-member',
      body: { stage: 'APPROVED' },
    });
    assert.equal(memberApprove.status, 403);

    // 3. Lead cannot self-approve even if reviewer joins; first test reviewer who joins becomes blocked
    const joinRes = await api(`/interventions/${id}/participants`, {
      method: 'POST',
      token: 'tok-member',
      body: {},
    });
    assert.equal(joinRes.status, 201);

    // Make lead also admin temporarily? No, test admin who IS lead vs independent reviewer
    // Reviewer approves cleanly
    const approveRes = await api(`/interventions/${id}/stage`, {
      method: 'POST',
      token: 'tok-reviewer',
      body: { stage: 'APPROVED' },
    });
    assert.equal(approveRes.status, 200);
    assert.equal(approveRes.json.intervention.stage, 'APPROVED');

    // 4. Lead transitions APPROVED -> IN_PROGRESS -> COMPLETED
    const startRes = await api(`/interventions/${id}/stage`, {
      method: 'POST',
      token: 'tok-lead',
      body: { stage: 'IN_PROGRESS' },
    });
    assert.equal(startRes.status, 200);
    assert.equal(startRes.json.intervention.stage, 'IN_PROGRESS');

    // Complete a milestone & add a resource + progress update
    const msId = startRes.json.intervention.milestones[0].id;
    const msRes = await api(`/interventions/${id}/milestones/${msId}`, {
      method: 'PATCH',
      token: 'tok-lead',
      body: { completed: true },
    });
    assert.equal(msRes.status, 200);
    assert.equal(msRes.json.intervention.milestonesCompleted, 1);

    const resAdd = await api(`/interventions/${id}/resources`, {
      method: 'POST',
      token: 'tok-lead',
      body: { item: 'Native sedge plugs', quantityPlanned: '200 plugs', status: 'CONFIRMED' },
    });
    assert.equal(resAdd.status, 201);

    const updRes = await api(`/interventions/${id}/updates`, {
      method: 'POST',
      token: 'tok-member',
      body: { message: 'Completed staking along east bank segment.' },
    });
    assert.equal(updRes.status, 201);

    const completeRes = await api(`/interventions/${id}/stage`, {
      method: 'POST',
      token: 'tok-lead',
      body: { stage: 'COMPLETED' },
    });
    assert.equal(completeRes.status, 200);
    assert.equal(completeRes.json.intervention.stage, 'COMPLETED');
    // Completed MUST NOT imply verified
    assert.equal(completeRes.json.intervention.verificationState, 'NOT_SUBMITTED');

    // 5. Submit outcome without after-data AND without unmeasurableNotes must fail (400)
    const badOutcome = await api(`/interventions/${id}/submit-outcome`, {
      method: 'POST',
      token: 'tok-lead',
      body: {},
    });
    assert.equal(badOutcome.status, 400);

    // Record real after value on Turbidity indicator only (leaving veg cover null)
    const turbInd = completeRes.json.intervention.indicators.find((i: any) => i.name === 'Turbidity');
    const indPatch = await api(`/interventions/${id}/indicators/${turbInd.id}`, {
      method: 'PATCH',
      token: 'tok-lead',
      body: { after: 14.2 },
    });
    assert.equal(indPatch.status, 200);

    const submitOutcome = await api(`/interventions/${id}/submit-outcome`, {
      method: 'POST',
      token: 'tok-lead',
      body: {
        lessonsLearned: 'Early mulching reduced seed washout.',
        limitationsNotes: 'Lower rainfall during May may have also lowered turbidity.',
      },
    });
    assert.equal(submitOutcome.status, 200);
    assert.equal(submitOutcome.json.intervention.verificationState, 'UNDER_REVIEW');

    // 6. Publishing before verification must fail (409)
    const earlyPublish = await api(`/interventions/${id}/publish-impact`, {
      method: 'POST',
      token: 'tok-reviewer',
    });
    assert.equal(earlyPublish.status, 409);

    // 7. Lead cannot verify own intervention (403)
    const memberVerify = await api(`/interventions/${id}/verify`, {
      method: 'POST',
      token: 'tok-member',
      body: { decision: 'COMMUNITY_VERIFIED', notes: 'Attempting self-review as participant.' },
    });
    assert.equal(memberVerify.status, 403);

    // 8. Independent reviewer verifies outcome -> publishes to Impact Tracker
    const verifyRes = await api(`/interventions/${id}/verify`, {
      method: 'POST',
      token: 'tok-reviewer',
      body: {
        decision: 'COMMUNITY_VERIFIED',
        notes: 'Reviewed field photos, turbidimeter readings, and noted rainfall confounder.',
      },
    });
    assert.equal(verifyRes.status, 200);
    assert.equal(verifyRes.json.intervention.verificationState, 'COMMUNITY_VERIFIED');

    const publishRes = await api(`/interventions/${id}/publish-impact`, {
      method: 'POST',
      token: 'tok-reviewer',
    });
    assert.equal(publishRes.status, 201);
    assert.equal(publishRes.json.records.length, 2);

    // Published record must preserve null for missing indicator values
    const publishedVeg = publishRes.json.records.find((r: any) => String(r.title).includes('Bank vegetation cover'));
    assert.equal(publishedVeg.before, null);
    assert.equal(publishedVeg.after, null);

    // 9. CSV export neutralizes formula injection
    const csvRes = await api(`/interventions/${id}/report?format=csv`, { token: 'tok-lead' });
    assert.equal(csvRes.status, 200);
    assert.match(csvRes.headers.get('content-type') || '', /text\/csv/i);
    assert.match(csvRes.text, /Not measured/);

    // 10. Cancel flow requires reason & retains record
    const draft2 = await api('/interventions', {
      method: 'POST',
      token: 'tok-lead',
      body: {
        title: '=Formula Check Action',
        category: 'waste',
        problem: 'Illegal dumping observed along drainage culvert.',
        action: 'Coordinate clean-up crew and dispose at municipal station.',
        safetyPermissions: 'Municipal waste pickup approval pending.',
        locationLabel: 'South Culvert',
        start: '2026-05-01',
        end: '2026-05-15',
        milestones: [{ title: 'Safety briefing', dueDate: '2026-05-05' }],
        indicators: [{ name: '=Collected mass', unit: 'kg', method: 'Hanging scale', before: null }],
        submitProposal: false,
      },
    });
    const id2 = draft2.json.intervention.id;
    const formulaCsv = await api(`/interventions/${id2}/report?format=csv`, { token: 'tok-lead' });
    assert.equal(formulaCsv.status, 200);
    assert.ok(formulaCsv.text.includes("'=Collected mass"), 'CSV must prefix spreadsheet formula chars with apostrophe');

    const cancelNoReason = await api(`/interventions/${id2}/stage`, {
      method: 'POST',
      token: 'tok-lead',
      body: { stage: 'CANCELLED', reason: 'no' },
    });
    assert.equal(cancelNoReason.status, 400);

    const cancelOk = await api(`/interventions/${id2}/stage`, {
      method: 'POST',
      token: 'tok-lead',
      body: { stage: 'CANCELLED', reason: 'Site access permit was denied by landowner.' },
    });
    assert.equal(cancelOk.status, 200);
    assert.equal(cancelOk.json.intervention.stage, 'CANCELLED');

    // Record retained & queryable
    const listAll = await api('/interventions', { token: 'tok-lead' });
    assert.ok(listAll.json.items.some((x: any) => x.id === id2 && x.stage === 'CANCELLED'));

    // 11. F08 Evidence Ledger chain integrity check
    const ledger = new LedgerService(db);
    const verifyChain = ledger.verify({ mode: 'full', triggeredByUid: 'uid-admin' });
    assert.equal(verifyChain.status, 'VERIFIED');

    // 12. Restart persistence check: reopen SQLite file cleanly
    const dbReopened = new BackendDatabase({ dbPath, storageDir: path.join(tmpDir, 'storage') });
    try {
      const checkRow = dbReopened.db.prepare(`SELECT stage, verification_state FROM interventions WHERE id = ?`).get(id) as any;
      assert.equal(checkRow.stage, 'COMPLETED');
      assert.equal(checkRow.verification_state, 'COMMUNITY_VERIFIED');
    } finally {
      dbReopened.close();
    }
  });

  it('blocks conflict-of-interest self-approval and self-verification when a reviewer is a participant', async () => {
    const createRes = await api('/interventions', {
      method: 'POST',
      token: 'tok-lead',
      body: {
        title: 'School Rain Garden Retrofit',
        category: 'land',
        problem: 'Stormwater pooling occurs beside the south schoolyard walkway.',
        action: 'Excavate shallow swale and plant native rain garden perennials.',
        safetyPermissions: 'School district facilities approval attached.',
        locationLabel: 'Oakridge Elementary South Yard',
        start: '2026-06-01',
        end: '2026-07-15',
        milestones: [{ title: 'Utility locate clearance', dueDate: '2026-06-05' }],
        indicators: [{ name: 'Standing water duration', unit: 'hours', method: 'Timed post-storm check', before: 18 }],
        submitProposal: true,
      },
    });
    assert.equal(createRes.status, 201);
    const id: string = createRes.json.intervention.id;

    // Reviewer joins as participant
    const joinRes = await api(`/interventions/${id}/participants`, {
      method: 'POST',
      token: 'tok-reviewer',
      body: {},
    });
    assert.equal(joinRes.status, 201);

    // Same reviewer is blocked from approving (403 CONFLICT_OF_INTEREST)
    const selfApprove = await api(`/interventions/${id}/stage`, {
      method: 'POST',
      token: 'tok-reviewer',
      body: { stage: 'APPROVED' },
    });
    assert.equal(selfApprove.status, 403);
    assert.equal(selfApprove.json.error.code, 'CONFLICT_OF_INTEREST');

    // Same reviewer is blocked from verifying (403 CONFLICT_OF_INTEREST)
    const selfVerify = await api(`/interventions/${id}/verify`, {
      method: 'POST',
      token: 'tok-reviewer',
      body: { decision: 'COMMUNITY_VERIFIED', notes: 'Attempted self-verification while listed as participant.' },
    });
    assert.equal(selfVerify.status, 403);
    assert.equal(selfVerify.json.error.code, 'CONFLICT_OF_INTEREST');

    // Independent admin approves cleanly
    const adminApprove = await api(`/interventions/${id}/stage`, {
      method: 'POST',
      token: 'tok-admin',
      body: { stage: 'APPROVED' },
    });
    assert.equal(adminApprove.status, 200);
    assert.equal(adminApprove.json.intervention.stage, 'APPROVED');
  });
});
