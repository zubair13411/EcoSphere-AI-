import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import express from 'express';
import { createApiV1Router } from './apiV1Router';
import { BOOTSTRAP_ADMIN_EMAIL, createAuthMiddleware, FirebaseAuthProviderUnavailableError, type TokenVerifierFn } from './authMiddleware';
import { BackendDatabase } from './db';
import { TelemetryIngestionWorker } from './mqttWorker';

interface TestHarness {
  baseUrl: string;
  db: BackendDatabase;
  mqttWorker: TelemetryIngestionWorker;
  close: () => Promise<void>;
}

const TEST_TOKENS: Record<string, Awaited<ReturnType<TokenVerifierFn>>> = {
  'tok-admin': {
    uid: 'uid-admin-1',
    email: BOOTSTRAP_ADMIN_EMAIL,
    emailVerified: true,
    displayName: 'Bootstrap Platform Admin',
  },
  'tok-reviewer': {
    uid: 'uid-reviewer-1',
    email: 'reviewer@ecosphere.test',
    emailVerified: true,
    displayName: 'Lead Data Reviewer',
  },
  'tok-researcher': {
    uid: 'uid-researcher-1',
    email: 'researcher@ecosphere.test',
    emailVerified: true,
    displayName: 'Field Researcher',
  },
  'tok-member1': {
    uid: 'uid-member-1',
    email: 'member1@ecosphere.test',
    emailVerified: true,
    displayName: 'Citizen Observer One',
  },
  'tok-member2': {
    uid: 'uid-member-2',
    email: 'member2@ecosphere.test',
    emailVerified: true,
    displayName: 'Citizen Observer Two',
  },
  'tok-unverified': {
    uid: 'uid-unverified-1',
    email: BOOTSTRAP_ADMIN_EMAIL,
    emailVerified: false,
    displayName: 'Unverified Account',
  },
};

async function startHarness(options?: {
  rateLimitMaxPerWindow?: number;
  rateLimitWindowMs?: number;
}): Promise<TestHarness> {
  const storageDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ecosphere-test-'));
  const db = new BackendDatabase({ dbPath: ':memory:', storageDir });
  const mqttWorker = new TelemetryIngestionWorker(db);

  // Seed non-bootstrap user roles in DB for reviewer & researcher
  const nowIso = new Date().toISOString();
  db.upsertUserFromPrincipal({
    uid: 'uid-reviewer-1',
    email: 'reviewer@ecosphere.test',
    displayName: 'Lead Data Reviewer',
  });
  db.grantUserRole('uid-reviewer-1', 'reviewer', 'test-seed', nowIso);

  db.upsertUserFromPrincipal({
    uid: 'uid-researcher-1',
    email: 'researcher@ecosphere.test',
    displayName: 'Field Researcher',
  });
  db.grantUserRole('uid-researcher-1', 'researcher', 'test-seed', nowIso);

  const app = express();
  app.use(express.json({ limit: '10mb' }));
  app.use(
    '/api/v1',
    createApiV1Router({
      db,
      mqttWorker,
      rateLimitMaxPerWindow: options?.rateLimitMaxPerWindow ?? 500,
      rateLimitWindowMs: options?.rateLimitWindowMs ?? 60_000,
      verifyToken: async (token: string) => {
        const claims = TEST_TOKENS[token];
        if (!claims) throw new Error('Invalid test token');
        return claims;
      },
    }),
  );

  const server = http.createServer(app);
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve());
  });
  const addr = server.address();
  assert.ok(addr && typeof addr === 'object');
  const baseUrl = `http://127.0.0.1:${addr.port}/api/v1`;

  return {
    baseUrl,
    db,
    mqttWorker,
    close: async () => {
      await mqttWorker.stop();
      db.close();
      await new Promise<void>((resolve) => server.close(() => resolve()));
      fs.rmSync(storageDir, { recursive: true, force: true });
    },
  };
}

async function apiJson<T = Record<string, unknown>>(
  baseUrl: string,
  route: string,
  opts: {
    method?: string;
    token?: string;
    deviceToken?: string;
    body?: unknown;
  } = {},
): Promise<{ status: number; headers: Headers; data: T }> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
  if (opts.deviceToken) headers['X-Device-Token'] = opts.deviceToken;
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';

  const res = await fetch(`${baseUrl}${route}`, {
    method: opts.method ?? 'GET',
    headers,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  const data = (await res.json()) as T;
  return { status: res.status, headers: res.headers, data };
}

// Valid minimal 1x1 PNG buffer
const VALID_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

test('account profile hydration failures return a retryable 503 without masking the verified Firebase token', async () => {
  const h = await startHarness();
  const originalUpsert = h.db.upsertUserFromPrincipal.bind(h.db);
  try {
    h.db.upsertUserFromPrincipal = (() => {
      throw new Error('simulated profile storage outage');
    }) as typeof h.db.upsertUserFromPrincipal;

    const response = await apiJson<{ error: { code: string; message: string } }>(
      h.baseUrl,
      '/auth/me',
      { token: 'tok-member1' },
    );
    assert.equal(response.status, 503);
    assert.equal(response.data.error.code, 'AUTH_PROFILE_UNAVAILABLE');
    assert.ok(response.data.error.message.includes('temporarily unavailable'));
  } finally {
    h.db.upsertUserFromPrincipal = originalUpsert;
    await h.close();
  }
});

test('Firebase signing-key service outages are retryable 503s, while invalid tokens remain 401s', async () => {
  const app = express();
  const providerUnavailableAuth = createAuthMiddleware({
    verifyToken: async () => {
      throw new FirebaseAuthProviderUnavailableError();
    },
    resolveRoles: () => ['member'],
  });
  const invalidTokenAuth = createAuthMiddleware({
    verifyToken: async () => {
      throw new Error('Invalid token signature');
    },
    resolveRoles: () => ['member'],
  });
  app.get('/provider-down', providerUnavailableAuth.authenticate, (_req, res) => res.json({ ok: true }));
  app.get('/invalid-token', invalidTokenAuth.authenticate, (_req, res) => res.json({ ok: true }));

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const baseUrl = `http://127.0.0.1:${address.port}`;

  try {
    const unavailable = await fetch(`${baseUrl}/provider-down`, {
      headers: { Authorization: 'Bearer test-firebase-token' },
    });
    assert.equal(unavailable.status, 503);
    const unavailableJson = await unavailable.json() as { error: { code: string } };
    assert.equal(unavailableJson.error.code, 'AUTH_PROVIDER_UNAVAILABLE');

    const invalid = await fetch(`${baseUrl}/invalid-token`, {
      headers: { Authorization: 'Bearer invalid-token' },
    });
    assert.equal(invalid.status, 401);
    const invalidJson = await invalid.json() as { error: { code: string } };
    assert.equal(invalidJson.error.code, 'INVALID_TOKEN');
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('API health, OpenAPI discovery, and unconfigured MQTT honest status', async () => {
  const h = await startHarness();
  try {
    const health = await apiJson<{ ok: boolean; sqlite: string; mqtt: { status: string; configured: boolean } }>(
      h.baseUrl,
      '/health',
    );
    assert.equal(health.status, 200);
    assert.equal(health.data.ok, true);
    assert.equal(health.data.sqlite, 'wal-ready');
    assert.equal(health.data.mqtt.configured, false);
    assert.equal(health.data.mqtt.status, 'MQTT_PROVIDER_NOT_CONFIGURED');

    const openapi = await apiJson<{ openapi: string; paths: Record<string, unknown> }>(
      h.baseUrl,
      '/openapi.json',
    );
    assert.equal(openapi.status, 200);
    assert.equal(openapi.data.openapi, '3.1.0');
    assert.ok('/monitoring/telemetry' in openapi.data.paths);
  } finally {
    await h.close();
  }
});

test('Authentication, email verification, RBAC enforcement, anti-self-escalation, and admin audit trail', async () => {
  const h = await startHarness();
  try {
    // 401 unauthenticated
    const unauth = await apiJson(h.baseUrl, '/auth/me');
    assert.equal(unauth.status, 401);

    // Bootstrap admin with unverified email MUST NOT receive admin privileges or pass requireVerifiedEmail
    const unverifiedAdminCheck = await apiJson(h.baseUrl, '/admin/users', { token: 'tok-unverified' });
    assert.equal(unverifiedAdminCheck.status, 403);

    // Bootstrap admin with verified email succeeds
    const adminMe = await apiJson<{ principal: { roles: string[] } }>(h.baseUrl, '/auth/me', {
      token: 'tok-admin',
    });
    assert.equal(adminMe.status, 200);
    assert.ok(adminMe.data.principal.roles.includes('admin'));

    // Member cannot access /admin/users or escalate own role via PATCH /users/me
    const memberAdmin = await apiJson(h.baseUrl, '/admin/users', { token: 'tok-member1' });
    assert.equal(memberAdmin.status, 403);

    const selfEscalate = await apiJson(h.baseUrl, '/users/me', {
      method: 'PATCH',
      token: 'tok-member1',
      body: { roles: ['admin'] },
    });
    assert.equal(selfEscalate.status, 403);

    // Admin registers member1 and grants/revokes researcher role with audit log
    await apiJson(h.baseUrl, '/auth/me', { token: 'tok-member1' });
    const grantRes = await apiJson<{ roles: string[] }>(h.baseUrl, '/admin/users/uid-member-1/roles', {
      method: 'POST',
      token: 'tok-admin',
      body: { role: 'researcher', action: 'grant', reason: 'Verified field researcher credentials' },
    });
    assert.equal(grantRes.status, 200);
    assert.ok(grantRes.data.roles.includes('researcher'));

    const auditRes = await apiJson<{ events: Array<{ action: string; targetId: string }> }>(
      h.baseUrl,
      '/admin/audit?limit=10',
      { token: 'tok-admin' },
    );
    assert.equal(auditRes.status, 200);
    assert.ok(auditRes.data.events.some((e) => e.action === 'ROLE_GRANTED' && e.targetId === 'uid-member-1'));
  } finally {
    await h.close();
  }
});

test('Reports, evidence magic-byte validation, original-vs-public isolation, and Phase 8 verification self-review block', async () => {
  const h = await startHarness();
  try {
    // Reject spoofed SVG disguised as JPEG
    const badUpload = await apiJson(h.baseUrl, '/evidence/upload', {
      method: 'POST',
      token: 'tok-member1',
      body: {
        reportId: 'rep-test-1',
        fileName: 'malicious.jpg',
        mimeType: 'image/jpeg',
        base64Data: Buffer.from('<svg onload="alert(1)"></svg>').toString('base64'),
      },
    });
    assert.equal(badUpload.status, 400);

    // Accept valid PNG upload with SHA-256 & public derivative isolation
    const goodUpload = await apiJson<{
      evidence: { id: string; sha256: string; validatedKind: string };
    }>(h.baseUrl, '/evidence/upload', {
      method: 'POST',
      token: 'tok-member1',
      body: {
        reportId: 'rep-test-1',
        fileName: 'stream-sample.png',
        mimeType: 'image/png',
        base64Data: VALID_PNG_BASE64,
      },
    });
    assert.equal(goodUpload.status, 201);
    const evId = goodUpload.data.evidence.id;
    assert.equal(goodUpload.data.evidence.validatedKind, 'png');
    assert.equal(goodUpload.data.evidence.sha256.length, 64);

    // Other regular member CANNOT access ?variant=original (403), CAN access ?variant=public (200)
    const unauthOrig = await fetch(`${h.baseUrl}/evidence/${evId}?variant=original`, {
      headers: { Authorization: 'Bearer tok-member2' },
    });
    assert.equal(unauthOrig.status, 403);

    const reviewerOrig = await fetch(`${h.baseUrl}/evidence/${evId}?variant=original`, {
      headers: { Authorization: 'Bearer tok-reviewer' },
    });
    assert.equal(reviewerOrig.status, 200);

    const publicDer = await fetch(`${h.baseUrl}/evidence/${evId}?variant=public`, {
      headers: { Authorization: 'Bearer tok-member2' },
    });
    assert.equal(publicDer.status, 200);

    // Member 1 submits report with exact private coords
    const createReport = await apiJson<{ report: { id: string } }>(h.baseUrl, '/reports', {
      method: 'POST',
      token: 'tok-member1',
      body: {
        id: 'rep-test-1',
        category: 'water',
        title: 'Discolored runoff near North Bridge',
        description: 'Visible foam and turbidity plume below stormwater outfall culvert.',
        publicLat: 51.51,
        publicLng: -0.12,
        exactLat: 51.512345,
        exactLng: -0.123456,
        publicLocationLabel: 'North Bridge Zone',
        evidence: [goodUpload.data.evidence],
      },
    });
    assert.equal(createReport.status, 201);

    // Public anonymous & unrelated member listing redacts privateCoordinates
    const anonList = await apiJson<{ reports: Array<{ id: string; privateCoordinates?: unknown }> }>(
      h.baseUrl,
      '/reports',
    );
    const anonItem = anonList.data.reports.find((r) => r.id === 'rep-test-1');
    assert.ok(anonItem);
    assert.equal(anonItem.privateCoordinates, undefined);

    // Self-review blocked even if author also holds admin role!
    // Have admin create own report, then try to review it -> 403 CONFLICT_OF_INTEREST
    await apiJson(h.baseUrl, '/reports', {
      method: 'POST',
      token: 'tok-admin',
      body: {
        id: 'rep-admin-own',
        category: 'air',
        title: 'Dust plume near construction corridor',
        description: 'Particulate dispersion observed near heavy transport route.',
        publicLat: 51.52,
        publicLng: -0.11,
      },
    });
    const selfReview = await apiJson<{ error: { code: string } }>(
      h.baseUrl,
      '/verification/cases/rep-admin-own/reviews',
      {
        method: 'POST',
        token: 'tok-admin',
        body: {
          decision: 'APPROVE',
          explanation: 'Attempting prohibited self-verification on own observation.',
        },
      },
    );
    assert.equal(selfReview.status, 403);
    assert.equal(selfReview.data.error.code, 'CONFLICT_OF_INTEREST');

    // Independent reviewer verifies member1's report -> TrustScore history created
    const rev1 = await apiJson<{
      trustScore: { score: number; versionNumber: number };
      review: { id: string };
    }>(h.baseUrl, '/verification/cases/rep-test-1/reviews', {
      method: 'POST',
      token: 'tok-reviewer',
      body: {
        decision: 'APPROVE',
        explanation: 'Verified PNG evidence checksum and consistent stormwater discharge indicators.',
      },
    });
    assert.equal(rev1.status, 201);
    assert.ok(rev1.data.trustScore.score > 0);
    assert.equal(rev1.data.trustScore.versionNumber >= 1, true);

    // Duplicate review by same reviewer blocked -> 409 DUPLICATE_REVIEW
    const dupRev = await apiJson<{ error: { code: string } }>(
      h.baseUrl,
      '/verification/cases/rep-test-1/reviews',
      {
        method: 'POST',
        token: 'tok-reviewer',
        body: {
          decision: 'APPROVE',
          explanation: 'Second vote from same reviewer should be blocked.',
        },
      },
    );
    assert.equal(dupRev.status, 409);
    assert.equal(dupRev.data.error.code, 'DUPLICATE_REVIEW');
  } finally {
    await h.close();
  }
});

test('Device provisioning, scrypt X-Device-Token auth, QA/QC telemetry validation, calibration, null preservation & alerts', async () => {
  const h = await startHarness();
  try {
    // Register device as admin
    const reg = await apiJson<{
      device: { deviceId: string };
      oneTimeDeviceToken: string;
    }>(h.baseUrl, '/monitoring/devices', {
      method: 'POST',
      token: 'tok-admin',
      body: {
        deviceId: 'aq-north-01',
        deviceName: 'North Basin PM2.5 Sensor',
        deviceType: 'Optical Particulate Counter',
        category: 'air',
        protocol: 'HTTPS_REST',
        supportedMeasurements: [
          { measurementType: 'pm25', unit: 'ug/m3', minValid: 0, maxValid: 2000, alertHighThreshold: 35.4 },
        ],
      },
    });
    assert.equal(reg.status, 201);
    const deviceToken = reg.data.oneTimeDeviceToken;
    assert.ok(deviceToken.startsWith('eco_dev_'));

    // Wrong device token rejected (401)
    const badTok = await apiJson(h.baseUrl, '/monitoring/telemetry', {
      method: 'POST',
      deviceToken: 'eco_dev_wrongsecret',
      body: {
        deviceId: 'aq-north-01',
        measurementId: 'm-bad-tok',
        measuredAt: new Date().toISOString(),
        measurementType: 'pm25',
        value: 12,
        unit: 'ug/m3',
      },
    });
    assert.equal(badTok.status, 401);

    // Record PASSED calibration first
    const now = new Date();
    const calRes = await apiJson<{ calibrationStatus: string }>(h.baseUrl, '/monitoring/calibration', {
      method: 'POST',
      token: 'tok-researcher',
      body: {
        deviceId: 'aq-north-01',
        calibrationDate: new Date(now.getTime() - 86400_000).toISOString(),
        validUntil: new Date(now.getTime() + 86400_000 * 90).toISOString(),
        method: 'NIST Co-Location',
        referenceStandard: 'ISO/IEC 17025',
        responsibleEntity: 'Calibration Team',
        result: 'PASSED',
      },
    });
    assert.equal(calRes.status, 201);
    assert.equal(calRes.data.calibrationStatus, 'VALIDATED');

    // Valid telemetry -> 201 VALIDATED & idempotent replay -> 200 deduplicated
    const validPayload = {
      deviceId: 'aq-north-01',
      measurementId: 'm-valid-1',
      measuredAt: new Date().toISOString(),
      measurementType: 'pm25',
      value: 14.5,
      unit: 'ug/m3',
    };
    const t1 = await apiJson<{ measurement: { validationStatus: string; rawValue: number } }>(
      h.baseUrl,
      '/monitoring/telemetry',
      { method: 'POST', deviceToken, body: validPayload },
    );
    assert.equal(t1.status, 201);
    assert.equal(t1.data.measurement.validationStatus, 'VALIDATED');
    assert.equal(t1.data.measurement.rawValue, 14.5);

    const t1Replay = await apiJson<{ deduplicated: boolean }>(h.baseUrl, '/monitoring/telemetry', {
      method: 'POST',
      deviceToken,
      body: validPayload,
    });
    assert.equal(t1Replay.status, 200);
    assert.equal(t1Replay.data.deduplicated, true);

    // Unit mismatch & future timestamp -> 400 + dead-letter queue
    const badUnit = await apiJson<{ error: { code: string } }>(h.baseUrl, '/monitoring/telemetry', {
      method: 'POST',
      deviceToken,
      body: {
        deviceId: 'aq-north-01',
        measurementId: 'm-bad-unit',
        measuredAt: new Date().toISOString(),
        measurementType: 'pm25',
        value: 15,
        unit: 'ppm',
      },
    });
    assert.equal(badUnit.status, 400);
    assert.equal(badUnit.data.error.code, 'UNIT_MISMATCH');

    const futureTs = await apiJson<{ error: { code: string } }>(h.baseUrl, '/monitoring/telemetry', {
      method: 'POST',
      deviceToken,
      body: {
        deviceId: 'aq-north-01',
        measurementId: 'm-future',
        measuredAt: new Date(Date.now() + 3600_000).toISOString(),
        measurementType: 'pm25',
        value: 15,
        unit: 'ug/m3',
      },
    });
    assert.equal(futureTs.status, 400);
    assert.equal(futureTs.data.error.code, 'FUTURE_TIMESTAMP');

    // Out-of-bounds value -> stored as INVALID
    const oob = await apiJson<{ measurement: { validationStatus: string; qualityFlags: string[] } }>(
      h.baseUrl,
      '/monitoring/telemetry',
      {
        method: 'POST',
        deviceToken,
        body: {
          deviceId: 'aq-north-01',
          measurementId: 'm-oob',
          measuredAt: new Date().toISOString(),
          measurementType: 'pm25',
          value: 99999,
          unit: 'ug/m3',
        },
      },
    );
    assert.equal(oob.status, 201);
    assert.equal(oob.data.measurement.validationStatus, 'INVALID');
    assert.ok(oob.data.measurement.qualityFlags.includes('OUT_OF_BOUNDS'));

    // Explicit null preserved as UNAVAILABLE (never coerced to 0)
    const nullReading = await apiJson<{
      measurement: { rawValue: number | null; validationStatus: string };
    }>(h.baseUrl, '/monitoring/telemetry', {
      method: 'POST',
      deviceToken,
      body: {
        deviceId: 'aq-north-01',
        measurementId: 'm-null',
        measuredAt: new Date().toISOString(),
        measurementType: 'pm25',
        value: null,
        unit: 'ug/m3',
      },
    });
    assert.equal(nullReading.status, 201);
    assert.equal(nullReading.data.measurement.rawValue, null);
    assert.equal(nullReading.data.measurement.validationStatus, 'UNAVAILABLE');

    // Threshold exceedance triggers alert + acknowledge + resolve workflow
    const exceed = await apiJson<{ createdAlerts: Array<{ id: string; conditionType: string }> }>(
      h.baseUrl,
      '/monitoring/telemetry',
      {
        method: 'POST',
        deviceToken,
        body: {
          deviceId: 'aq-north-01',
          measurementId: 'm-exceed',
          measuredAt: new Date().toISOString(),
          measurementType: 'pm25',
          value: 62.0,
          unit: 'ug/m3',
        },
      },
    );
    assert.equal(exceed.status, 201);
    const alert = exceed.data.createdAlerts.find((a) => a.conditionType === 'THRESHOLD_EXCEEDANCE');
    assert.ok(alert);

    const ack = await apiJson<{ alert: { status: string } }>(
      h.baseUrl,
      `/monitoring/alerts/${alert.id}/acknowledge`,
      { method: 'POST', token: 'tok-researcher', body: {} },
    );
    assert.equal(ack.status, 200);
    assert.equal(ack.data.alert.status, 'ACKNOWLEDGED');

    const resolve = await apiJson<{ alert: { status: string } }>(
      h.baseUrl,
      `/monitoring/alerts/${alert.id}/resolve`,
      { method: 'POST', token: 'tok-researcher', body: { resolutionNote: 'Verified sensor check complete.' } },
    );
    assert.equal(resolve.status, 200);
    assert.equal(resolve.data.alert.status, 'RESOLVED');

    // Dead letters recorded for unit mismatch + future timestamp
    const dlqRes = await apiJson<{ deadLetters: Array<{ measurementId: string }> }>(
      h.baseUrl,
      '/monitoring/dead-letters',
      { token: 'tok-admin' },
    );
    assert.equal(dlqRes.status, 200);
    assert.ok(dlqRes.data.deadLetters.some((d) => d.measurementId === 'm-bad-unit'));
    assert.ok(dlqRes.data.deadLetters.some((d) => d.measurementId === 'm-future'));
  } finally {
    await h.close();
  }
});

test('Migration API excludes DEMO fixtures, preserves local IDs, and rate limiter enforces 429', async () => {
  const h = await startHarness({ rateLimitMaxPerWindow: 6, rateLimitWindowMs: 60_000 });
  try {
    const reportsPayload = [
      {
        id: 'rep-demo-seed-1',
        isDemo: true,
        category: 'water',
        title: 'Seeded demo report',
        description: 'Should be excluded from cloud migration',
        status: 'SUBMITTED',
      },
      {
        id: 'RPT-LOCAL-4242',
        isDemo: false,
        category: 'soil',
        title: 'Community soil check',
        description: 'Local record created before Firebase sign-in',
        status: 'SUBMITTED',
        observedAt: '2026-09-10T08:00:00Z',
      },
    ];

    const preview = await apiJson<{
      preview: { eligibleReports: number; excludedDemoReports: number };
    }>(h.baseUrl, '/migration/preview', {
      method: 'POST',
      token: 'tok-member1',
      body: { reports: reportsPayload, notifications: [] },
    });
    assert.equal(preview.status, 200);
    assert.equal(preview.data.preview.eligibleReports, 1);
    assert.equal(preview.data.preview.excludedDemoReports, 1);

    const exec1 = await apiJson<{
      summary: { migratedReportIds: string[]; excludedDemoIds: string[] };
    }>(h.baseUrl, '/migration/execute', {
      method: 'POST',
      token: 'tok-member1',
      body: { reports: reportsPayload, notifications: [] },
    });
    assert.equal(exec1.status, 200);
    assert.deepEqual(exec1.data.summary.migratedReportIds, ['RPT-LOCAL-4242']);
    assert.deepEqual(exec1.data.summary.excludedDemoIds, ['rep-demo-seed-1']);

    // Idempotent retry skips already-migrated ID
    const exec2 = await apiJson<{
      summary: { migratedReportIds: string[]; skippedDuplicateIds: string[] };
    }>(h.baseUrl, '/migration/execute', {
      method: 'POST',
      token: 'tok-member1',
      body: { reports: reportsPayload, notifications: [] },
    });
    assert.equal(exec2.status, 200);
    assert.deepEqual(exec2.data.summary.migratedReportIds, []);
    assert.deepEqual(exec2.data.summary.skippedDuplicateIds, ['RPT-LOCAL-4242']);

    // Trigger rate limit (429 + Retry-After)
    let hit429 = false;
    for (let i = 0; i < 10; i += 1) {
      const r = await apiJson(h.baseUrl, '/health');
      if (r.status === 429) {
        assert.ok(Number(r.headers.get('retry-after')) >= 1);
        hit429 = true;
        break;
      }
    }
    assert.equal(hit429, true);
  } finally {
    await h.close();
  }
});
