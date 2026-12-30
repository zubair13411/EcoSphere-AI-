import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import { DatabaseSync } from 'node:sqlite';
import { BackendDatabase } from '../db';
import { createApiV1Router } from '../apiV1Router';
import type { TelemetryIngestionWorker } from '../mqttWorker';
import {
  assertNoSecretsInObject,
  canonicalizeJson,
  normalizeCanonicalTimestamp,
} from './canonicalJson';
import {
  buildCheckpointSigningMessage,
  computeCurrentHash,
  computePayloadHash,
  signCheckpointPayload,
  verifyCheckpointSignature,
  verifyLedgerChain,
} from './hashChain';
import { LedgerRepository } from './ledgerRepository';
import { LedgerService } from './ledgerService';
import { GENESIS_PREVIOUS_HASH, type CheckpointRecord } from './ledgerTypes';

function createTempDir(prefix: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function makeMockMqttWorker(): TelemetryIngestionWorker {
  return {
    getStatus: () => ({
      configured: false,
      connected: false,
      status: 'MQTT_PROVIDER_NOT_CONFIGURED',
      topicPrefix: 'ecosphere/telemetry/#',
      messagesIngested: 0,
      messagesRejected: 0,
      lastMessageAt: null,
      lastError: null,
    }),
  } as unknown as TelemetryIngestionWorker;
}

const TEST_TOKENS: Record<
  string,
  { uid: string; email: string; emailVerified: boolean; displayName: string }
> = {
  'tok-member': { uid: 'uid-member-1', email: 'member@ecosphere.test', emailVerified: true, displayName: 'Maya Member' },
  'tok-member-2': { uid: 'uid-member-2', email: 'other@ecosphere.test', emailVerified: true, displayName: 'Omar Other' },
  'tok-researcher': { uid: 'uid-researcher-1', email: 'researcher@ecosphere.test', emailVerified: true, displayName: 'Rina Researcher' },
  'tok-reviewer': { uid: 'uid-reviewer-1', email: 'reviewer@ecosphere.test', emailVerified: true, displayName: 'Ravi Reviewer' },
  'tok-admin': { uid: 'uid-admin-1', email: 'admin@ecosphere.test', emailVerified: true, displayName: 'Ada Admin' },
  'tok-unverified': { uid: 'uid-unver-1', email: 'unver@ecosphere.test', emailVerified: false, displayName: 'Umar Unverified' },
};

function startTestServer(db: BackendDatabase): Promise<{ url: string; close: () => Promise<void> }> {
  const now = new Date().toISOString();
  for (const u of Object.values(TEST_TOKENS)) {
    db.upsertUserFromPrincipal({ uid: u.uid, email: u.email, displayName: u.displayName });
  }
  db.grantUserRole('uid-researcher-1', 'researcher', 'system', now);
  db.grantUserRole('uid-reviewer-1', 'reviewer', 'system', now);
  db.grantUserRole('uid-admin-1', 'admin', 'system', now);

  const app = express();
  app.use(express.json({ limit: '5mb' }));
  app.use(
    '/api/v1',
    createApiV1Router({
      db,
      mqttWorker: makeMockMqttWorker(),
      verifyToken: async (token) => {
        const claims = TEST_TOKENS[token];
        if (!claims) throw new Error('Invalid test token');
        return claims;
      },
      rateLimitMaxPerWindow: 1000,
    }),
  );

  return new Promise((resolve) => {
    const server = app.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      resolve({
        url: `http://127.0.0.1:${port}/api/v1`,
        close: () => new Promise<void>((res) => server.close(() => res())),
      });
    });
  });
}

async function apiJson(
  baseUrl: string,
  pathStr: string,
  options?: { method?: string; token?: string; body?: unknown },
) {
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (options?.token) headers.Authorization = `Bearer ${options.token}`;
  if (options?.body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${baseUrl}${pathStr}`, {
    method: options?.method ?? 'GET',
    headers,
    body: options?.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const text = await res.text();
  let json: Record<string, unknown> = {};
  try {
    json = JSON.parse(text) as Record<string, unknown>;
  } catch {
    json = { raw: text };
  }
  return { status: res.status, headers: res.headers, json, text };
}

test('Canonicalization determinism, Unicode NFC, timestamp normalization, and secret rejection', () => {
  const a = canonicalizeJson({ z: 1, a: 'cafe\u0301', nested: { b: null, a: -0, c: true } });
  const b = canonicalizeJson({ nested: { c: true, a: 0, b: null }, a: 'caf\u00e9', z: 1 });
  assert.equal(a, b);
  assert.equal(computePayloadHash(a), computePayloadHash(b));
  assert.equal(normalizeCanonicalTimestamp('2026-05-01T12:30:00+02:00'), '2026-05-01T10:30:00.000Z');
  assert.throws(() => normalizeCanonicalTimestamp('not-a-date'));
  assert.throws(() => canonicalizeJson({ bad: Number.NaN }));
  assert.throws(() => canonicalizeJson({ bad: Number.POSITIVE_INFINITY }));
  assert.throws(() => canonicalizeJson({ arr: [1, undefined] }));
  assert.throws(() => assertNoSecretsInObject({ apiKey: 'should-reject' }));
  assert.throws(() => assertNoSecretsInObject({ password: 'secret' }));
  const circ: Record<string, unknown> = {};
  circ.self = circ;
  assert.throws(() => canonicalizeJson(circ));
  // Meaningful modification yields distinct hash
  assert.notEqual(
    computePayloadHash(canonicalizeJson({ value: 7.2 })),
    computePayloadHash(canonicalizeJson({ value: 7.21 })),
  );
});

test('Ed25519 checkpoint signing and verification (plus honest unsigned fallback)', () => {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  const privPem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
  const pubPem = publicKey.export({ type: 'spki', format: 'pem' }).toString();

  const cpBase = {
    id: 'cp-test-1',
    ledgerId: 'ecosphere-primary-evidence-ledger',
    highestSequenceNumber: 5,
    latestEventId: 'evl-5',
    latestEventHash: 'a'.repeat(64),
    eventCount: 5,
    checkpointSchemaVersion: '1.0.0',
    verificationStatus: 'VERIFIED' as const,
    createdAt: '2026-12-23T00:00:00.000Z',
  };
  const msg = buildCheckpointSigningMessage(cpBase);
  const sig = signCheckpointPayload(msg, {
    configured: true,
    algorithm: 'Ed25519',
    privateKeyPem: privPem,
    publicKeyPem: pubPem,
    publicKeyFingerprint: 'fp-test',
  });
  assert.equal(sig.signatureStatus, 'SIGNED');

  const cp: CheckpointRecord = { ...cpBase, ...sig, storageFile: null, createdByUid: 'uid-admin-1' };
  assert.equal(verifyCheckpointSignature(cp, pubPem).valid, true);
  // Altered hash invalidates signature
  assert.equal(verifyCheckpointSignature({ ...cp, latestEventHash: 'b'.repeat(64) }, pubPem).valid, false);
  // Unsigned checkpoint is honestly reported
  const unsigned = signCheckpointPayload(msg, {
    configured: false,
    algorithm: null,
    privateKeyPem: null,
    publicKeyPem: null,
    publicKeyFingerprint: null,
  });
  assert.equal(unsigned.signatureStatus, 'UNSIGNED');
});

test('Chain verification detects payload tamper, sequence gap, duplicate seq, broken link, tail deletion, and unsupported schema', () => {
  const db = new BackendDatabase({ dbPath: ':memory:' });
  const repo = new LedgerRepository(db);
  const e1 = repo.appendEvent({
    eventType: 'CITIZEN_REPORT_CREATED',
    sourceType: 'citizen_report',
    sourceRecordId: 'rep-1',
    actorId: 'u1',
    actorRole: 'member',
    payload: { status: 'DRAFT', n: 1 },
  }).record;
  const e2 = repo.appendEvent({
    eventType: 'CITIZEN_REPORT_SUBMITTED',
    sourceType: 'citizen_report',
    sourceRecordId: 'rep-1',
    actorId: 'u1',
    actorRole: 'member',
    payload: { status: 'SUBMITTED', n: 2 },
  }).record;
  const e3 = repo.appendEvent({
    eventType: 'VERIFICATION_DECISION_RECORDED',
    sourceType: 'verification_decision',
    sourceRecordId: 'rev-1',
    actorId: 'v1',
    actorRole: 'reviewer',
    payload: { decision: 'VERIFIED' },
  }).record;

  assert.equal(e1.previousHash, GENESIS_PREVIOUS_HASH);
  assert.equal(e2.previousHash, e1.currentHash);
  assert.equal(e3.previousHash, e2.currentHash);
  assert.equal(verifyLedgerChain({ mode: 'full', events: [e1, e2, e3] }).status, 'VERIFIED');

  // Modified payload
  const tamperedPayload = { ...e2, canonicalPayload: '{"n":999,"status":"SUBMITTED"}' };
  const rPayload = verifyLedgerChain({ mode: 'full', events: [e1, tamperedPayload, e3] });
  assert.equal(rPayload.status, 'TAMPER_DETECTED');
  assert.equal(rPayload.firstInvalidSequence, 2);
  assert.equal(rPayload.failureCategory, 'PAYLOAD_HASH_MISMATCH');

  // Deleted middle event
  const rMid = verifyLedgerChain({ mode: 'full', events: [e1, e3] });
  assert.equal(rMid.status, 'TAMPER_DETECTED');
  assert.equal(rMid.firstInvalidSequence, 3);
  assert.equal(rMid.failureCategory, 'SEQUENCE_GAP_OR_ORDER');

  // Deleted last event vs checkpoint
  const cp: CheckpointRecord = {
    id: 'cp-tail',
    ledgerId: 'ecosphere-primary-evidence-ledger',
    highestSequenceNumber: 3,
    latestEventId: e3.id,
    latestEventHash: e3.currentHash,
    eventCount: 3,
    checkpointSchemaVersion: '1.0.0',
    verificationStatus: 'VERIFIED',
    signatureStatus: 'UNSIGNED',
    signatureAlgorithm: null,
    signatureB64: null,
    publicKeyFingerprint: null,
    storageFile: null,
    createdByUid: 'u1',
    createdAt: new Date().toISOString(),
  };
  const rTail = verifyLedgerChain({ mode: 'checkpoint', events: [e1, e2], checkpoint: cp });
  assert.equal(rTail.status, 'TAMPER_DETECTED');
  assert.equal(rTail.failureCategory, 'MISSING_TAIL_VS_CHECKPOINT');

  // Reordered events
  assert.equal(verifyLedgerChain({ mode: 'full', events: [e2, e1, e3] }).status, 'TAMPER_DETECTED');

  // Duplicate sequence
  assert.equal(verifyLedgerChain({ mode: 'full', events: [e1, e1, e2] }).failureCategory, 'DUPLICATE_EVENT_ID');
  const dupSeq = { ...e2, id: 'evl-other', sequenceNumber: 1 };
  assert.equal(verifyLedgerChain({ mode: 'full', events: [e1, dupSeq] }).failureCategory, 'DUPLICATE_SEQUENCE');

  // Unsupported schema version
  const badSchema = { ...e1, schemaVersion: '9.9.9' };
  const rSchema = verifyLedgerChain({ mode: 'full', events: [badSchema] });
  assert.equal(rSchema.status, 'UNSUPPORTED_SCHEMA');
  assert.equal(rSchema.unsupportedCount, 1);

  db.close();
});

test('SQLite migration 007 & append-only triggers reject UPDATE/DELETE directly', () => {
  const dir = createTempDir('f08-trigger-');
  const db = new BackendDatabase({ storageDir: dir });
  try {
    const mig = db.db
      .prepare("SELECT version FROM schema_migrations WHERE version = '007_f08_v1_evidence_ledger'")
      .get() as { version?: string } | undefined;
    assert.equal(mig?.version, '007_f08_v1_evidence_ledger');

    const repo = new LedgerRepository(db);
    const ev = repo.appendEvent({
      eventType: 'CITIZEN_REPORT_CREATED',
      sourceType: 'citizen_report',
      sourceRecordId: 'rep-trig-1',
      actorId: 'u1',
      actorRole: 'member',
      payload: { ok: true },
    }).record;

    assert.throws(() => {
      db.db.prepare("UPDATE evidence_ledger SET actor_role = 'admin' WHERE id = ?").run(ev.id);
    }, /append-only/i);

    assert.throws(() => {
      db.db.prepare('DELETE FROM evidence_ledger WHERE id = ?').run(ev.id);
    }, /append-only/i);
  } finally {
    db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Three independent acceptance cycles: Cycle 1 (Report + Python Verifier), Cycle 2 (Multi-category + Restart + Checkpoint), Cycle 3 (Security + Tamper + Restore)', async () => {
  const dir = createTempDir('f08-cycles-');
  let db = new BackendDatabase({ storageDir: dir });
  let srv = await startTestServer(db);

  try {
    // ========================================================================
    // CYCLE 1 — BASIC END-TO-END OPERATION
    // ========================================================================
    const statusRes = await apiJson(srv.url, '/evidence/ledger/status');
    assert.equal(statusRes.status, 200);
    assert.equal(statusRes.json.hashAlgorithm, 'SHA-256');

    const repRes = await apiJson(srv.url, '/reports', {
      method: 'POST',
      token: 'tok-member',
      body: {
        category: 'water',
        title: 'Cycle 1 Turbidity Observation',
        description: 'Visible sediment plume observed near river bend after heavy rain.',
        publicLat: 23.72,
        publicLng: 90.41,
        publicLocationLabel: 'River Bend Zone A',
      },
    });
    assert.equal(repRes.status, 201);
    const reportId = (repRes.json.report as { id: string }).id;

    const srcHist1 = await apiJson(srv.url, `/evidence/ledger/sources/citizen_report/${reportId}`, {
      token: 'tok-member',
    });
    assert.equal(srcHist1.status, 200);
    const c1Events = srcHist1.json.events as Array<{
      id: string;
      sequenceNumber: number;
      canonicalPayload: string;
      payloadHash: string;
      previousHash: string;
      currentHash: string;
    }>;
    assert.equal(c1Events.length, 1);
    assert.equal(c1Events[0].previousHash, GENESIS_PREVIOUS_HASH);
    assert.equal(c1Events[0].payloadHash, computePayloadHash(c1Events[0].canonicalPayload));

    const verify1 = await apiJson(srv.url, '/evidence/ledger/verify?mode=full', { token: 'tok-member' });
    assert.equal(verify1.status, 200);
    assert.equal((verify1.json.verification as { status: string }).status, 'VERIFIED');

    const exp1 = await apiJson(srv.url, '/evidence/ledger/export', {
      method: 'POST',
      token: 'tok-member',
      body: { format: 'JSON' },
    });
    assert.equal(exp1.status, 201);
    const exp1Art = exp1.json.artifact as { id: string; isCompleteLedger: boolean; sha256: string };
    assert.equal(exp1Art.isCompleteLedger, true);

    const dl1 = await fetch(`${srv.url}/evidence/ledger/exports/${exp1Art.id}/download`, {
      headers: { Authorization: 'Bearer tok-member' },
    });
    assert.equal(dl1.status, 200);
    assert.equal(dl1.headers.get('x-content-type-options'), 'nosniff');
    const pkg1Bytes = await dl1.text();
    const pkg1Path = path.join(dir, 'cycle1-package.json');
    fs.writeFileSync(pkg1Path, pkg1Bytes, 'utf8');

    const pyOut1 = execFileSync('python3', ['scripts/verify_evidence_package.py', pkg1Path, '--json'], {
      cwd: process.cwd(),
      encoding: 'utf8',
    });
    const pyJson1 = JSON.parse(pyOut1) as { status: string; valid: boolean; valid_count: number };
    assert.equal(pyJson1.valid, true);
    assert.equal(pyJson1.status, 'VERIFIED');
    assert.equal(pyJson1.valid_count, 1);

    // ========================================================================
    // CYCLE 2 — MULTI-CATEGORY WORKFLOW, CHECKPOINT & RESTART PERSISTENCE
    // ========================================================================
    await srv.close();
    db.close();
    db = new BackendDatabase({ storageDir: dir });
    srv = await startTestServer(db);

    // Verification decision on Cycle 1 report
    const revRes = await apiJson(srv.url, `/verification/cases/${reportId}/reviews`, {
      method: 'POST',
      token: 'tok-reviewer',
      body: {
        decision: 'VERIFIED',
        explanation: 'Independent cross-check confirmed turbidity event near gauge station.',
      },
    });
    assert.equal(revRes.status, 201);

    // F05 scientific measurement + correction
    const measRes = await apiJson(srv.url, '/science/measurements/records', {
      method: 'POST',
      token: 'tok-researcher',
      body: {
        parameter: 'PH',
        value: 7.4,
        unit: 'pH',
        measuredAt: '2026-12-20T10:00:00Z',
        siteId: 'SITE-C2',
        lat: 23.72,
        lng: 90.41,
        isSyntheticTestData: true,
      },
    });
    assert.equal(measRes.status, 201);
    const measId = (measRes.json.record as { id: string }).id;

    const measPatch = await apiJson(srv.url, `/science/measurements/records/${measId}`, {
      method: 'PATCH',
      token: 'tok-reviewer',
      body: { reviewDecision: 'VALIDATED', reviewNotes: 'QA/QC verified synthetic fixture.' },
    });
    assert.equal(measPatch.status, 200);

    // F07 intervention creation + status transition
    const ivRes = await apiJson(srv.url, '/impact/interventions', {
      method: 'POST',
      token: 'tok-researcher',
      body: {
        title: 'Cycle 2 Riparian Buffer Installation',
        interventionType: 'RIPARIAN_BUFFER',
        status: 'DRAFT',
      },
    });
    assert.equal(ivRes.status, 201);
    const ivId = (ivRes.json.intervention as { id: string }).id;

    const ivStatus = await apiJson(srv.url, `/impact/interventions/${ivId}/status`, {
      method: 'PATCH',
      token: 'tok-researcher',
      body: { status: 'PLANNED' },
    });
    assert.equal(ivStatus.status, 200);

    // Reconciliation shows 0 missing canonical records across all categories
    const reconRes = await apiJson(srv.url, '/evidence/ledger/reconciliation', { token: 'tok-reviewer' });
    assert.equal(reconRes.status, 200);
    const rec = reconRes.json.reconciliation as {
      reports: { missingIds: string[] };
      verificationReviews: { missingIds: string[] };
      scientificMeasurements: { missingIds: string[] };
      interventions: { missingIds: string[] };
    };
    assert.equal(rec.reports.missingIds.length, 0);
    assert.equal(rec.verificationReviews.missingIds.length, 0);
    assert.equal(rec.scientificMeasurements.missingIds.length, 0);
    assert.equal(rec.interventions.missingIds.length, 0);

    // Filter & pagination
    const listPage1 = await apiJson(srv.url, '/evidence/ledger/events?limit=3&offset=0&order=asc', {
      token: 'tok-member',
    });
    assert.equal(listPage1.status, 200);
    assert.equal((listPage1.json.events as unknown[]).length, 3);
    assert.equal((listPage1.json.pagination as { total: number }).total, 6);

    // Checkpoint creation (honest UNSIGNED when env key absent)
    const cpRes = await apiJson(srv.url, '/evidence/ledger/checkpoints', {
      method: 'POST',
      token: 'tok-reviewer',
    });
    assert.equal(cpRes.status, 201);
    const cpId = (cpRes.json.checkpoint as { id: string; signatureStatus: string }).id;
    assert.equal((cpRes.json.checkpoint as { signatureStatus: string }).signatureStatus, 'UNSIGNED');

    const cpVerRes = await apiJson(srv.url, `/evidence/ledger/checkpoints/${cpId}/verify`, {
      method: 'POST',
      token: 'tok-member',
    });
    assert.equal(cpVerRes.status, 200);
    assert.equal(cpVerRes.json.overallStatus, 'UNSIGNED_CHECKPOINT');

    // Restart backend again & verify persistence + Python verifier
    await srv.close();
    db.close();
    db = new BackendDatabase({ storageDir: dir });
    srv = await startTestServer(db);

    const verify2 = await apiJson(srv.url, '/evidence/ledger/verify?mode=full', { token: 'tok-admin' });
    assert.equal((verify2.json.verification as { status: string }).status, 'VERIFIED');
    assert.equal((verify2.json.verification as { totalExamined: number }).totalExamined, 6);

    const exp2 = await apiJson(srv.url, '/evidence/ledger/export', {
      method: 'POST',
      token: 'tok-admin',
      body: { format: 'JSON' },
    });
    const exp2Id = (exp2.json.artifact as { id: string }).id;
    const dl2 = await fetch(`${srv.url}/evidence/ledger/exports/${exp2Id}/download`, {
      headers: { Authorization: 'Bearer tok-admin' },
    });
    const pkg2Path = path.join(dir, 'cycle2-package.json');
    fs.writeFileSync(pkg2Path, await dl2.text(), 'utf8');
    const pyOut2 = execFileSync('python3', ['scripts/verify_evidence_package.py', pkg2Path, '--json'], {
      cwd: process.cwd(),
      encoding: 'utf8',
    });
    assert.equal((JSON.parse(pyOut2) as { valid: boolean }).valid, true);

    // ========================================================================
    // CYCLE 3 — SECURITY, TAMPER DETECTION & BACKUP/RESTORE RECOVERY
    // ========================================================================
    // Unauthenticated rejected
    assert.equal((await apiJson(srv.url, '/evidence/ledger/events')).status, 401);
    assert.equal((await apiJson(srv.url, '/evidence/ledger/dashboard', { token: 'tok-unverified' })).status, 403);

    // Unauthorized checkpoint & backup creation rejected
    assert.equal(
      (await apiJson(srv.url, '/evidence/ledger/checkpoints', { method: 'POST', token: 'tok-member' })).status,
      403,
    );
    assert.equal(
      (await apiJson(srv.url, '/evidence/ledger/backups', { method: 'POST', token: 'tok-reviewer' })).status,
      403,
    );

    // Client-supplied hash/actor override rejected
    const forged = await apiJson(srv.url, '/evidence/ledger/events', {
      method: 'POST',
      token: 'tok-admin',
      body: {
        eventType: 'CITIZEN_REPORT_UPDATED',
        sourceType: 'citizen_report',
        sourceRecordId: reportId,
        currentHash: 'f'.repeat(64),
        payload: { note: 'forge attempt' },
      },
    });
    assert.equal(forged.status, 400);

    // Cross-user actor filter rejected for member
    assert.equal(
      (await apiJson(srv.url, '/evidence/ledger/events?actorId=uid-admin-1', { token: 'tok-member' })).status,
      403,
    );

    // HTTP PUT/PATCH/DELETE rejected with 405
    assert.equal((await apiJson(srv.url, `/evidence/ledger/events/${c1Events[0].id}`, { method: 'PATCH', token: 'tok-admin' })).status, 405);
    assert.equal((await apiJson(srv.url, `/evidence/ledger/events/${c1Events[0].id}`, { method: 'DELETE', token: 'tok-admin' })).status, 405);

    // Security events logged
    const secEv = await apiJson(srv.url, '/evidence/ledger/security-events', { token: 'tok-admin' });
    assert.equal(secEv.status, 200);
    assert.ok((secEv.json.events as unknown[]).length >= 3);

    // Create verified hot backup before isolated tamper simulation
    const bkpRes = await apiJson(srv.url, '/evidence/ledger/backups', {
      method: 'POST',
      token: 'tok-admin',
    });
    assert.equal(bkpRes.status, 201);
    const backup = bkpRes.json.backup as { id: string; sqlitePath: string };

    // Copy disposable DB for insider tamper simulation (never touch live backup)
    const tamperDir = createTempDir('f08-tamper-');
    const tamperDbPath = path.join(tamperDir, 'ecosphere-backend.sqlite');
    fs.copyFileSync(backup.sqlitePath, tamperDbPath);
    const rawConn = new DatabaseSync(tamperDbPath);
    // Drop trigger strictly inside disposable temp copy to simulate direct DB disk tampering
    rawConn.exec('DROP TRIGGER trg_evidence_ledger_no_update;');
    rawConn.prepare('UPDATE evidence_ledger SET canonical_payload = ? WHERE sequence_number = 2').run('{"tampered":true}');
    rawConn.close();

    const tamperDb = new BackendDatabase({ storageDir: tamperDir, dbPath: tamperDbPath });
    const tamperVer = new LedgerService(tamperDb).verify({
      mode: 'full',
      triggeredByUid: 'uid-admin-1',
    });
    assert.equal(tamperVer.status, 'TAMPER_DETECTED');
    assert.equal(tamperVer.firstInvalidSequence, 2);
    tamperDb.close();

    // Tampered exported JSON must make independent Python verifier exit non-zero
    const tamperedPkg = JSON.parse(fs.readFileSync(pkg2Path, 'utf8')) as {
      events: Array<{ canonical_payload: string }>;
    };
    tamperedPkg.events[1].canonical_payload = '{"tampered":true}';
    const tamperedPkgPath = path.join(tamperDir, 'tampered.json');
    fs.writeFileSync(tamperedPkgPath, JSON.stringify(tamperedPkg), 'utf8');
    let pyFailed = false;
    try {
      execFileSync('python3', ['scripts/verify_evidence_package.py', tamperedPkgPath], {
        cwd: process.cwd(),
        stdio: 'pipe',
      });
    } catch {
      pyFailed = true;
    }
    assert.equal(pyFailed, true, 'Independent Python verifier must fail on tampered export');

    // Verify clean backup & restore into fresh directory
    const bkpVer = await apiJson(srv.url, `/evidence/ledger/backups/${backup.id}/verify`, {
      method: 'POST',
      token: 'tok-admin',
    });
    assert.equal(bkpVer.status, 200);
    assert.equal(bkpVer.json.sha256Matches, true);
    assert.equal(bkpVer.json.sqliteIntegrityOk, true);

    const restoreDir = createTempDir('f08-restore-');
    fs.copyFileSync(backup.sqlitePath, path.join(restoreDir, 'ecosphere-backend.sqlite'));
    const restoredDb = new BackendDatabase({ storageDir: restoreDir });
    const postRestoreVer = new LedgerService(restoredDb).verify({
      mode: 'post_restore',
      triggeredByUid: 'uid-admin-1',
    });
    assert.equal(postRestoreVer.status, 'VERIFIED');
    assert.equal(postRestoreVer.totalExamined, 6);
    restoredDb.close();

    fs.rmSync(tamperDir, { recursive: true, force: true });
    fs.rmSync(restoreDir, { recursive: true, force: true });
  } finally {
    await srv.close();
    db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
