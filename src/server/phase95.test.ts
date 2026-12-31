import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { execFileSync } from 'node:child_process';
import express from 'express';
import WebSocket from 'ws';
import { createApiV1Router } from './apiV1Router';
import { BOOTSTRAP_ADMIN_EMAIL, type TokenVerifierFn } from './authMiddleware';
import { BackendDatabase } from './db';
import { TelemetryIngestionWorker } from './mqttWorker';
import {
  fetchOpenMeteoAirQuality,
  fetchUsgsWaterServices,
  fetchOpenAqProvider,
  getCopernicusProviderStatus,
} from './providers';
import {
  attachTelemetryWebSocketServer,
  createCorsMiddleware,
  createSecurityHeadersMiddleware,
  validateStartupEnvironment,
  type TelemetryWsController,
} from './security';

const TEST_TOKENS: Record<string, Awaited<ReturnType<TokenVerifierFn>>> = {
  'tok-admin': {
    uid: 'uid-admin-95',
    email: BOOTSTRAP_ADMIN_EMAIL,
    emailVerified: true,
    displayName: 'Bootstrap Admin',
  },
  'tok-researcher': {
    uid: 'uid-researcher-95',
    email: 'researcher95@ecosphere.test',
    emailVerified: true,
    displayName: 'Field Researcher 95',
  },
  'tok-member1': {
    uid: 'uid-member1-95',
    email: 'member195@ecosphere.test',
    emailVerified: true,
    displayName: 'Member One',
  },
  'tok-member2': {
    uid: 'uid-member2-95',
    email: 'member295@ecosphere.test',
    emailVerified: true,
    displayName: 'Member Two',
  },
};

const VALID_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

interface HardenedHarness {
  baseHttpUrl: string;
  apiBaseUrl: string;
  wsUrl: string;
  storageDir: string;
  dbPath: string;
  db: BackendDatabase;
  mqttWorker: TelemetryIngestionWorker;
  wsController: TelemetryWsController;
  close: () => Promise<void>;
}

async function startHardenedHarness(opts?: {
  diskDb?: boolean;
  appUrl?: string;
  authTimeoutMs?: number;
}): Promise<HardenedHarness> {
  const storageDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ecosphere-p95-'));
  const dbPath = opts?.diskDb ? path.join(storageDir, 'ecosphere-backend.sqlite') : ':memory:';
  const db = new BackendDatabase({ dbPath, storageDir });
  const mqttWorker = new TelemetryIngestionWorker(db);

  const nowIso = new Date().toISOString();
  db.upsertUserFromPrincipal({
    uid: 'uid-researcher-95',
    email: 'researcher95@ecosphere.test',
    displayName: 'Field Researcher 95',
  });
  db.grantUserRole('uid-researcher-95', 'researcher', 'p95-test-seed', nowIso);

  const app = express();
  app.disable('x-powered-by');
  app.use(createSecurityHeadersMiddleware(true));
  app.use(createCorsMiddleware({ appUrl: opts?.appUrl }));
  app.use(express.json({ limit: '10mb' }));

  const server = http.createServer(app);
  const wsController = attachTelemetryWebSocketServer({
    server,
    db,
    mqttWorker,
    appUrl: opts?.appUrl,
    authTimeoutMs: opts?.authTimeoutMs ?? 400,
    verifyToken: async (token: string) => {
      const claims = TEST_TOKENS[token];
      if (!claims) throw new Error('Invalid test token');
      return claims;
    },
  });

  app.use(
    '/api/v1',
    createApiV1Router({
      db,
      mqttWorker,
      verifyToken: async (token: string) => {
        const claims = TEST_TOKENS[token];
        if (!claims) throw new Error('Invalid test token');
        return claims;
      },
      onTelemetryBroadcast: (m, alerts) => wsController.broadcastTelemetry(m, alerts),
      onAlertBroadcast: (alert) => wsController.broadcastAlert(alert),
    }),
  );

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address();
  assert.ok(addr && typeof addr === 'object');

  return {
    baseHttpUrl: `http://127.0.0.1:${addr.port}`,
    apiBaseUrl: `http://127.0.0.1:${addr.port}/api/v1`,
    wsUrl: `ws://127.0.0.1:${addr.port}/ws/telemetry`,
    storageDir,
    dbPath,
    db,
    mqttWorker,
    wsController,
    close: async () => {
      try {
        await mqttWorker.stop();
      } catch {
        // ignore
      }
      try {
        await wsController.close();
      } catch {
        // ignore
      }
      db.close();
      try {
        await new Promise<void>((resolve) => server.close(() => resolve()));
      } catch {
        // ignore
      }
      fs.rmSync(storageDir, { recursive: true, force: true });
    },
  };
}

test('Startup environment diagnostics, security headers, and strict CORS allowlist', async () => {
  const diag = validateStartupEnvironment();
  assert.equal(diag.ok, true);
  assert.equal(diag.firebaseProjectId, 'gen-lang-client-0672530356');
  assert.ok(diag.port > 0);

  const h = await startHardenedHarness({ appUrl: 'https://allowed.ecosphere.example' });
  try {
    const res = await fetch(`${h.apiBaseUrl}/health`, {
      headers: {
        Origin: 'https://allowed.ecosphere.example',
        'X-Forwarded-Proto': 'https',
      },
    });
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('x-powered-by'), null);
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(res.headers.get('referrer-policy'), 'strict-origin-when-cross-origin');
    assert.equal(res.headers.get('cross-origin-opener-policy'), 'same-origin-allow-popups');
    assert.equal(res.headers.get('x-frame-options'), null);
    assert.ok((res.headers.get('strict-transport-security') || '').includes('max-age=31536000'));
    assert.equal(res.headers.get('access-control-allow-origin'), 'https://allowed.ecosphere.example');
    assert.equal(res.headers.get('vary'), 'Origin');

    const blocked = await fetch(`${h.apiBaseUrl}/health`, {
      headers: { Origin: 'https://evil-attacker.example' },
    });
    assert.equal(blocked.status, 403);
    const blockedJson = (await blocked.json()) as { error: { code: string } };
    assert.equal(blockedJson.error.code, 'CORS_ORIGIN_FORBIDDEN');
  } finally {
    await h.close();
  }
});

test('IDOR prevention on reports & evidence, plus input hardening and inline evidence headers', async () => {
  const h = await startHardenedHarness();
  try {
    // Invalid preferences shape rejected
    const badPref = await fetch(`${h.apiBaseUrl}/users/me/preferences`, {
      method: 'PUT',
      headers: { Authorization: 'Bearer tok-member1', 'Content-Type': 'application/json' },
      body: JSON.stringify(['not-an-object']),
    });
    assert.equal(badPref.status, 400);

    // Member 1 uploads evidence & creates report
    const ev1Res = await fetch(`${h.apiBaseUrl}/evidence/upload`, {
      method: 'POST',
      headers: { Authorization: 'Bearer tok-member1', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        reportId: 'rep-idor-95',
        fileName: 'evidence.png',
        mimeType: 'image/png',
        base64Data: VALID_PNG_BASE64,
      }),
    });
    assert.equal(ev1Res.status, 201);
    const ev1 = (await ev1Res.json()) as { evidence: { id: string } };

    const repRes = await fetch(`${h.apiBaseUrl}/reports`, {
      method: 'POST',
      headers: { Authorization: 'Bearer tok-member1', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: 'rep-idor-95',
        category: 'water',
        title: 'River sheen near intake',
        description: 'Observed hydrocarbon iridescence at eastern intake gate.',
        publicLat: 51.5,
        publicLng: -0.1,
        evidence: [ev1.evidence],
      }),
    });
    assert.equal(repRes.status, 201);

    // Member 2 cannot overwrite Member 1's report ID (IDOR -> 403)
    const idorRep = await fetch(`${h.apiBaseUrl}/reports`, {
      method: 'POST',
      headers: { Authorization: 'Bearer tok-member2', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: 'rep-idor-95',
        category: 'water',
        title: 'Hijacked report',
        description: 'Attempting cross-user overwrite on existing report ID.',
        publicLat: 51.5,
        publicLng: -0.1,
      }),
    });
    assert.equal(idorRep.status, 403);
    const idorRepJson = (await idorRep.json()) as { error: { code: string } };
    assert.equal(idorRepJson.error.code, 'REPORT_ID_OWNED_BY_ANOTHER_USER');

    // Member 2 cannot attach evidence to Member 1's report (IDOR -> 403)
    const idorEv = await fetch(`${h.apiBaseUrl}/evidence/upload`, {
      method: 'POST',
      headers: { Authorization: 'Bearer tok-member2', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        reportId: 'rep-idor-95',
        fileName: 'inject.png',
        mimeType: 'image/png',
        base64Data: VALID_PNG_BASE64,
      }),
    });
    assert.equal(idorEv.status, 403);

    // Member 1 cannot overwrite already-submitted report via POST /reports (409)
    const resubmit = await fetch(`${h.apiBaseUrl}/reports`, {
      method: 'POST',
      headers: { Authorization: 'Bearer tok-member1', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: 'rep-idor-95',
        category: 'water',
        title: 'Overwrite submitted report',
        description: 'Should conflict when attempting duplicate submission.',
        publicLat: 51.5,
        publicLng: -0.1,
      }),
    });
    assert.equal(resubmit.status, 409);

    // Evidence headers harden inline preview & original no-store
    const origRes = await fetch(`${h.apiBaseUrl}/evidence/${ev1.evidence.id}?variant=original`, {
      headers: { Authorization: 'Bearer tok-member1' },
    });
    assert.equal(origRes.status, 200);
    assert.equal(origRes.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(origRes.headers.get('cache-control'), 'private, no-store');
    assert.ok((origRes.headers.get('content-disposition') || '').startsWith('inline; filename='));
  } finally {
    await h.close();
  }
});

test('Restricted device privacy, token rotation, device disable, and authenticated WebSocket isolation', async () => {
  const h = await startHardenedHarness({ authTimeoutMs: 250 });
  try {
    // 1. Register one public device and one restricted_organization device
    const pubRegRes = await fetch(`${h.apiBaseUrl}/monitoring/devices`, {
      method: 'POST',
      headers: { Authorization: 'Bearer tok-admin', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        deviceId: 'pub-ws-01',
        deviceName: 'Public Bridge Air Node',
        deviceType: 'AQ Monitor',
        category: 'air',
        privacyMode: 'public_approximate',
        location: { lat: 51.51, lng: -0.12, precisionM: 500, label: 'Bridge', isApproximate: true },
        supportedMeasurements: [{ measurementType: 'pm25', unit: 'ug/m3', minValid: 0, maxValid: 500, alertHighThreshold: 35 }],
      }),
    });
    assert.equal(pubRegRes.status, 201);
    const pubReg = (await pubRegRes.json()) as { oneTimeDeviceToken: string };

    const restRegRes = await fetch(`${h.apiBaseUrl}/monitoring/devices`, {
      method: 'POST',
      headers: { Authorization: 'Bearer tok-admin', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        deviceId: 'priv-org-01',
        deviceName: 'Restricted Facility Outfall Sensor',
        deviceType: 'Water Probe',
        category: 'water',
        privacyMode: 'restricted_organization',
        location: { lat: 51.9999, lng: -0.8888, precisionM: 10, label: 'Private Gate', isApproximate: false },
        supportedMeasurements: [{ measurementType: 'turbidity', unit: 'FNU', minValid: 0, maxValid: 1000 }],
      }),
    });
    assert.equal(restRegRes.status, 201);
    const restReg = (await restRegRes.json()) as { oneTimeDeviceToken: string };

    // Anonymous / regular member cannot view restricted_organization device detail or coords
    const anonListRes = await fetch(`${h.apiBaseUrl}/monitoring/devices`);
    const anonList = (await anonListRes.json()) as {
      devices: Array<{ deviceId: string; ownerUid: string; location: { lat: number; lng: number } }>;
    };
    const restrictedListed = anonList.devices.find((d) => d.deviceId === 'priv-org-01');
    assert.ok(restrictedListed);
    assert.equal(restrictedListed.ownerUid, 'redacted');
    assert.equal(restrictedListed.location.lat, 0);

    const memberDetail = await fetch(`${h.apiBaseUrl}/monitoring/devices/priv-org-01`, {
      headers: { Authorization: 'Bearer tok-member1' },
    });
    assert.equal(memberDetail.status, 403);

    const researcherDetail = await fetch(`${h.apiBaseUrl}/monitoring/devices/priv-org-01`, {
      headers: { Authorization: 'Bearer tok-researcher' },
    });
    assert.equal(researcherDetail.status, 200);

    // 2. WebSocket security checks
    // Cross-origin upgrade rejected with 403
    await assert.rejects(async () => {
      await new Promise<void>((resolve, reject) => {
        const evilWs = new WebSocket(h.wsUrl, { headers: { Origin: 'https://evil-attacker.example' } });
        evilWs.on('open', () => reject(new Error('Cross-origin WebSocket should not open')));
        evilWs.on('error', (err) => reject(err));
      });
    });

    // Unauthenticated WS receives timeout error & closes with 4401
    const unauthCloseCode = await new Promise<number>((resolve) => {
      const ws = new WebSocket(h.wsUrl);
      ws.on('close', (code) => resolve(code));
    });
    assert.equal(unauthCloseCode, 4401);

    // Authenticated member WS vs researcher WS isolation test
    const memberMessages: Array<Record<string, unknown>> = [];
    const researcherMessages: Array<Record<string, unknown>> = [];

    const memberWs = new WebSocket(h.wsUrl);
    await new Promise<void>((resolve, reject) => {
      memberWs.on('open', () => memberWs.send(JSON.stringify({ type: 'ws:auth', token: 'tok-member1' })));
      memberWs.on('message', (raw) => {
        const msg = JSON.parse(String(raw)) as Record<string, unknown>;
        memberMessages.push(msg);
        if (msg.type === 'ws:connected') resolve();
      });
      memberWs.on('error', reject);
    });

    const researcherWs = new WebSocket(h.wsUrl);
    await new Promise<void>((resolve, reject) => {
      researcherWs.on('open', () => researcherWs.send(JSON.stringify({ type: 'ws:auth', token: 'tok-researcher' })));
      researcherWs.on('message', (raw) => {
        const msg = JSON.parse(String(raw)) as Record<string, unknown>;
        researcherMessages.push(msg);
        if (msg.type === 'ws:connected') resolve();
      });
      researcherWs.on('error', reject);
    });

    // Ingest on restricted device -> researcher gets telemetry:ingested, member MUST NOT
    await fetch(`${h.apiBaseUrl}/monitoring/telemetry`, {
      method: 'POST',
      headers: { 'X-Device-Token': restReg.oneTimeDeviceToken, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        deviceId: 'priv-org-01',
        measurementId: 'm-priv-1',
        measuredAt: new Date().toISOString(),
        measurementType: 'turbidity',
        value: 18.4,
        unit: 'FNU',
      }),
    });

    // Ingest high reading on public device -> both member and researcher get telemetry + alert
    await fetch(`${h.apiBaseUrl}/monitoring/telemetry`, {
      method: 'POST',
      headers: { 'X-Device-Token': pubReg.oneTimeDeviceToken, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        deviceId: 'pub-ws-01',
        measurementId: 'm-pub-1',
        measuredAt: new Date().toISOString(),
        measurementType: 'pm25',
        value: 52.1,
        unit: 'ug/m3',
      }),
    });

    await new Promise((r) => setTimeout(r, 100));

    assert.equal(
      memberMessages.some(
        (m) => m.type === 'telemetry:ingested' && (m.measurement as { deviceId?: string })?.deviceId === 'priv-org-01',
      ),
      false,
    );
    assert.equal(
      memberMessages.some(
        (m) => m.type === 'telemetry:ingested' && (m.measurement as { deviceId?: string })?.deviceId === 'pub-ws-01',
      ),
      true,
    );
    assert.equal(
      researcherMessages.some(
        (m) => m.type === 'telemetry:ingested' && (m.measurement as { deviceId?: string })?.deviceId === 'priv-org-01',
      ),
      true,
    );

    memberWs.close();
    researcherWs.close();

    // 3. Token rotation invalidates old token & activates new token
    const rotateRes = await fetch(`${h.apiBaseUrl}/monitoring/devices/pub-ws-01/rotate-token`, {
      method: 'POST',
      headers: { Authorization: 'Bearer tok-admin', 'Content-Type': 'application/json' },
      body: JSON.stringify({ reason: 'Scheduled rotation test' }),
    });
    assert.equal(rotateRes.status, 200);
    const rotated = (await rotateRes.json()) as { oneTimeDeviceToken: string };
    assert.notEqual(rotated.oneTimeDeviceToken, pubReg.oneTimeDeviceToken);

    const oldTokAttempt = await fetch(`${h.apiBaseUrl}/monitoring/telemetry`, {
      method: 'POST',
      headers: { 'X-Device-Token': pubReg.oneTimeDeviceToken, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        deviceId: 'pub-ws-01',
        measurementId: 'm-old-tok',
        measuredAt: new Date().toISOString(),
        measurementType: 'pm25',
        value: 11,
        unit: 'ug/m3',
      }),
    });
    assert.equal(oldTokAttempt.status, 401);

    const newTokAttempt = await fetch(`${h.apiBaseUrl}/monitoring/telemetry`, {
      method: 'POST',
      headers: { 'X-Device-Token': rotated.oneTimeDeviceToken, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        deviceId: 'pub-ws-01',
        measurementId: 'm-new-tok',
        measuredAt: new Date().toISOString(),
        measurementType: 'pm25',
        value: 11,
        unit: 'ug/m3',
      }),
    });
    assert.equal(newTokAttempt.status, 201);

    // 4. Device disable blocks further telemetry (403 DEVICE_DISABLED) and creates audit event
    const disableRes = await fetch(`${h.apiBaseUrl}/monitoring/devices/pub-ws-01/disable`, {
      method: 'POST',
      headers: { Authorization: 'Bearer tok-admin', 'Content-Type': 'application/json' },
      body: JSON.stringify({ reason: 'Decommissioned sensor' }),
    });
    assert.equal(disableRes.status, 200);

    const disabledTelemetry = await fetch(`${h.apiBaseUrl}/monitoring/telemetry`, {
      method: 'POST',
      headers: { 'X-Device-Token': rotated.oneTimeDeviceToken, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        deviceId: 'pub-ws-01',
        measurementId: 'm-disabled',
        measuredAt: new Date().toISOString(),
        measurementType: 'pm25',
        value: 9,
        unit: 'ug/m3',
      }),
    });
    assert.equal(disabledTelemetry.status, 403);
    const disabledJson = (await disabledTelemetry.json()) as { error: { code: string } };
    assert.equal(disabledJson.error.code, 'DEVICE_DISABLED');

    const auditRes = await fetch(`${h.apiBaseUrl}/admin/audit?limit=20`, {
      headers: { Authorization: 'Bearer tok-admin' },
    });
    const audit = (await auditRes.json()) as { events: Array<{ action: string; targetId: string }> };
    assert.ok(audit.events.some((e) => e.action === 'DEVICE_TOKEN_ROTATED' && e.targetId === 'pub-ws-01'));
    assert.ok(audit.events.some((e) => e.action === 'DEVICE_DISABLED' && e.targetId === 'pub-ws-01'));
  } finally {
    await h.close();
  }
});

test('Disk-backed SQLite WAL health, hot backup script, and disaster restore round-trip', async () => {
  const h = await startHardenedHarness({ diskDb: true });
  const backupOutDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ecosphere-p95-bkp-'));
  try {
    const healthRes = await fetch(`${h.apiBaseUrl}/health`);
    assert.equal(healthRes.status, 200);
    const health = (await healthRes.json()) as { sqlite: string; sqliteJournalMode: string; sqliteIntegrity: boolean };
    assert.equal(health.sqlite, 'wal-ready');
    assert.equal(health.sqliteJournalMode, 'wal');
    assert.equal(health.sqliteIntegrity, true);

    // Seed report on disk
    const repRes = await fetch(`${h.apiBaseUrl}/reports`, {
      method: 'POST',
      headers: { Authorization: 'Bearer tok-member1', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: 'rep-wal-persist',
        category: 'soil',
        title: 'Soil compaction survey',
        description: 'Persistent WAL verification record prior to backup.',
        publicLat: 51.5,
        publicLng: -0.1,
      }),
    });
    assert.equal(repRes.status, 201);

    // Run scripts/backup-db.ts against this data dir
    const backupStdout = execFileSync(
      'npx',
      ['--yes', 'tsx', 'scripts/backup-db.ts', backupOutDir],
      {
        cwd: process.cwd(),
        env: { ...process.env, ECOSPHERE_DATA_DIR: h.storageDir },
        encoding: 'utf8',
      },
    );
    const backupMeta = JSON.parse(backupStdout) as {
      ok: boolean;
      snapshotDir: string;
      sqliteBackup: { integrityOk: boolean; sha256: string };
    };
    assert.equal(backupMeta.ok, true);
    assert.equal(backupMeta.sqliteBackup.integrityOk, true);
    assert.equal(backupMeta.sqliteBackup.sha256.length, 64);

    // Close DB cleanly, corrupt DB on disk, then run scripts/restore-db.ts
    await h.mqttWorker.stop();
    await h.wsController.close();
    h.db.close();
    fs.writeFileSync(h.dbPath, 'CORRUPTED_BYTES');

    const restoreTargetDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ecosphere-p95-restored-'));
    try {
      const restoreStdout = execFileSync(
        'npx',
        ['--yes', 'tsx', 'scripts/restore-db.ts', backupMeta.snapshotDir, restoreTargetDir],
        {
          cwd: process.cwd(),
          encoding: 'utf8',
        },
      );
      const restoreMeta = JSON.parse(restoreStdout) as { ok: boolean; integrity: string };
      assert.equal(restoreMeta.ok, true);
      assert.equal(restoreMeta.integrity, 'ok');

      const reopened = new BackendDatabase({ storageDir: restoreTargetDir });
      try {
        const restoredRow = reopened.getReportRow('rep-wal-persist');
        assert.ok(restoredRow);
        assert.equal(restoredRow.report.title, 'Soil compaction survey');
      } finally {
        reopened.close();
      }
    } finally {
      fs.rmSync(restoreTargetDir, { recursive: true, force: true });
    }
  } finally {
    fs.rmSync(backupOutDir, { recursive: true, force: true });
    await h.close();
  }
});

test('External environmental providers return honest status, preserve nulls, and fail gracefully without mock data', async () => {
  // Deterministic failure behavior: simulate an upstream abort without making CI depend on public APIs.
  const abortFetch: typeof fetch = async () => {
    throw new Error('Simulated upstream connection abort.');
  };
  const abortedOpenMeteo = await fetchOpenMeteoAirQuality({ fetchImpl: abortFetch, maxRetries: 0 });
  assert.equal(abortedOpenMeteo.status, 'UNAVAILABLE');
  assert.deepEqual(abortedOpenMeteo.readings, []);

  const abortedUsgs = await fetchUsgsWaterServices({ fetchImpl: abortFetch, maxRetries: 0 });
  assert.equal(abortedUsgs.status, 'UNAVAILABLE');
  assert.deepEqual(abortedUsgs.readings, []);

  // Unconfigured secret-based providers report CONFIGURATION_REQUIRED honestly.
  if (!process.env.OPENAQ_API_KEY) {
    const openAq = await fetchOpenAqProvider();
    assert.equal(openAq.status, 'CONFIGURATION_REQUIRED');
    assert.deepEqual(openAq.readings, []);
  }
  if (!process.env.COPERNICUS_CLIENT_ID || !process.env.COPERNICUS_CLIENT_SECRET) {
    const cop = getCopernicusProviderStatus();
    assert.equal(cop.status, 'CONFIGURATION_REQUIRED');
    assert.deepEqual(cop.readings, []);
  }

  // Deterministic success fixtures verify the real provider parsers without depending on live network availability.
  const meteoFetch: typeof fetch = async () =>
    new Response(JSON.stringify({
      latitude: 23.81,
      longitude: 90.41,
      current: {
        time: '2026-12-31T12:00',
        pm10: 25,
        pm2_5: 12,
        nitrogen_dioxide: 8,
        ozone: 30,
        us_aqi: 45,
        european_aqi: 20,
      },
    }), { status: 200, headers: { 'content-type': 'application/json' } });
  const liveMeteo = await fetchOpenMeteoAirQuality({ fetchImpl: meteoFetch, maxRetries: 0 });
  assert.equal(liveMeteo.status, 'LIVE_CONNECTED');
  assert.ok(liveMeteo.readings.length >= 4);
  assert.ok(liveMeteo.readings.every((r) => r.dataOrigin === 'OFFICIAL_EXTERNAL_DATA' || r.value === null));

  const usgsFetch: typeof fetch = async () =>
    new Response(JSON.stringify({
      value: {
        timeSeries: [{
          sourceInfo: {
            siteName: 'Verified USGS Test Station',
            siteCode: [{ value: '01646500' }],
            geoLocation: { geogLocation: { latitude: 38.99, longitude: -77.12 } },
          },
          variable: {
            variableCode: [{ value: '00010' }],
            variableName: 'Temperature',
            unit: { unitCode: 'deg C' },
          },
          values: [{
            value: [{ value: '12.5', dateTime: '2026-12-31T12:00:00.000Z' }],
          }],
        }],
      },
    }), { status: 200, headers: { 'content-type': 'application/json' } });
  const liveUsgs = await fetchUsgsWaterServices({ fetchImpl: usgsFetch, maxRetries: 0 });
  assert.equal(liveUsgs.status, 'LIVE_CONNECTED');
  assert.ok(liveUsgs.readings.length > 0);
  assert.ok(liveUsgs.readings.every((r) => r.attribution.includes('USGS')));
});

test('Satellite analysis endpoint requires auth and returns CONFIGURATION_REQUIRED when unconfigured', async () => {
  const h = await startHardenedHarness();
  try {
    // Unauthenticated call must remain rejected (401)
    const unauthRes = await fetch(`${h.apiBaseUrl}/monitoring/satellite/analyze`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ indexType: 'NDWI' }),
    });
    assert.equal(unauthRes.status, 401);

    // Authenticated researcher call succeeds with honest CONFIGURATION_REQUIRED status
    const res = await fetch(`${h.apiBaseUrl}/monitoring/satellite/analyze`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer tok-researcher',
      },
      body: JSON.stringify({ indexType: 'NDWI' }),
    });
    assert.equal(res.status, 200);
    const data = (await res.json()) as { status: string; indexType: string; meanIndexValue: number | null };
    assert.equal(data.status, 'CONFIGURATION_REQUIRED');
    assert.equal(data.indexType, 'NDWI');
    assert.equal(data.meanIndexValue, null);
  } finally {
    await h.close();
  }
});
