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
import type { EnvironmentalDeviceRecord } from '../types';
import {
  computeFleetSummaryCounts,
  escapeCsvCell,
  formatMeasurementsCsv,
  getDisplayStatus,
  redactSecretsFromJson,
  validateDeviceConfigPatch,
  validateStationInput,
} from './iotEngine';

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
  'tok-member': { uid: 'iot-member-1', email: 'm@ecosphere.test', emailVerified: true, displayName: 'Member' },
  'tok-researcher': { uid: 'iot-res-1', email: 'r@ecosphere.test', emailVerified: true, displayName: 'Researcher' },
  'tok-admin': { uid: 'iot-adm-1', email: 'a@ecosphere.test', emailVerified: true, displayName: 'Admin' },
};

function startServer(db: BackendDatabase): Promise<{ url: string; close: () => Promise<void> }> {
  const now = new Date().toISOString();
  for (const u of Object.values(TOKENS)) {
    db.upsertUserFromPrincipal({ uid: u.uid, email: u.email, displayName: u.displayName });
  }
  db.grantUserRole('iot-res-1', 'researcher', 'system', now);
  db.grantUserRole('iot-adm-1', 'admin', 'system', now);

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
      const addr = server.address() as { port: number };
      resolve({
        url: `http://127.0.0.1:${addr.port}/api/v1`,
        close: () => new Promise((done) => server.close(() => done())),
      });
    });
  });
}

test('redactSecretsFromJson removes credentials, tokens, passwords, and API keys', () => {
  const redacted = redactSecretsFromJson(
    JSON.stringify({
      deviceId: 'dev-1',
      deviceToken: 'super-secret-token',
      nested: { password: 'pw', apiKey: 'ak-123', ok: 'keep' },
    }),
  );
  assert.doesNotMatch(redacted, /super-secret-token/);
  assert.doesNotMatch(redacted, /ak-123/);
  assert.match(redacted, /"deviceToken":"\[REDACTED\]"/);
  assert.match(redacted, /"ok":"keep"/);
});

test('computeFleetSummaryCounts separates physical connected, physical not connected, and simulated devices', () => {
  const base = (over: Partial<EnvironmentalDeviceRecord>): EnvironmentalDeviceRecord => ({
    deviceId: 'd',
    deviceName: 'D',
    deviceType: 'Node',
    manufacturer: 'M',
    model: 'X',
    ownerUid: 'u',
    ownerDisplay: 'U',
    deploymentOrganization: 'Org',
    category: 'water',
    location: { lat: 0, lng: 0, precisionM: 100, label: 'L', isApproximate: false },
    privacyMode: 'public_approximate',
    installedAt: '2026-12-01T00:00:00Z',
    operationalStatus: 'NEVER_CONNECTED',
    lastCommunicationAt: null,
    firmwareVersion: null,
    supportedMeasurements: [{ measurementType: 'ph', unit: 'pH' }],
    calibrationStatus: 'UNCALIBRATED',
    activeCalibrationId: null,
    dataQualityStatus: 'UNAVAILABLE',
    protocol: 'HTTPS_REST',
    topicPattern: null,
    credentialReference: 'ref',
    expectedIntervalS: 300,
    createdAt: '2026-12-01T00:00:00Z',
    updatedAt: '2026-12-01T00:00:00Z',
    ...over,
  });

  const sim = base({ deviceId: 'sim-1', mode: 'SIMULATED', operationalStatus: 'ONLINE' });
  assert.equal(getDisplayStatus(sim), 'SIMULATING');

  const counts = computeFleetSummaryCounts(
    [
      base({ deviceId: 'p1', mode: 'PHYSICAL', operationalStatus: 'ONLINE' }),
      base({ deviceId: 'p2', mode: 'PHYSICAL', operationalStatus: 'OFFLINE' }),
      sim,
      base({ deviceId: 'r1', mode: 'PHYSICAL', operationalStatus: 'DISABLED', retiredAt: '2026-12-02T00:00:00Z' }),
    ],
    2,
  );
  assert.equal(counts.physicalConnected, 1);
  assert.equal(counts.physicalNotConnected, 1);
  assert.equal(counts.simulatedCount, 1);
  assert.equal(counts.disabledOrRetired, 1);
  assert.equal(counts.totalStations, 2);
});

test('validators and CSV exporter enforce bounds and formula neutralization', () => {
  assert.equal(validateStationInput({ name: 'A', code: 'x', region: '', lat: 99, lng: 0 }).valid, false);
  assert.equal(
    validateStationInput({ name: 'Turag North', code: 'turag-n1', region: 'Dhaka', lat: 23.88, lng: 90.39 }).valid,
    true,
  );
  assert.equal(validateDeviceConfigPatch({ delayedMultiplier: 4, offlineMultiplier: 3 }).valid, false);
  assert.equal(escapeCsvCell('=CMD()'), "'=CMD()");
  const csv = formatMeasurementsCsv(
    {
      deviceId: 'dev-x',
      deviceName: '=Evil',
      mode: 'PHYSICAL',
    } as EnvironmentalDeviceRecord,
    [
      {
        id: 'm1',
        deviceId: 'dev-x',
        measurementId: 'msg-1',
        ownerUid: 'u',
        measuredAt: '2026-12-01T00:00:00Z',
        receivedAt: '2026-12-01T00:00:01Z',
        measurementType: 'ph',
        rawValue: 7.1,
        unit: 'pH',
        calibrationStatus: 'UNCALIBRATED',
        calibrationReference: null,
        validationStatus: 'UNCALIBRATED',
        qualityFlags: [],
        dataOrigin: 'REAL_SENSOR_DATA',
        sensorMetadata: {},
        geographicReference: null,
        validationNotes: [],
      },
    ],
  );
  assert.match(csv, /'=Evil/);
});

test('Three acceptance cycles: Cycle 1 (Primary), Cycle 2 (Simulated/Config/Export/Restart), Cycle 3 (Security/Rotate/Retire/Ledger)', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ecosphere-f10-test-'));
  const dbPath = path.join(tmpDir, 'test.sqlite');
  let db = new BackendDatabase({ dbPath, storageDir: tmpDir });
  let srv = await startServer(db);

  const req = async (
    route: string,
    options?: { method?: string; token?: string; deviceToken?: string; body?: unknown },
  ) => {
    const headers: Record<string, string> = {};
    if (options?.token) headers.Authorization = `Bearer ${options.token}`;
    if (options?.deviceToken) headers['X-Device-Token'] = options.deviceToken;
    if (options?.body !== undefined) headers['Content-Type'] = 'application/json';
    const resp = await fetch(`${srv.url}${route}`, {
      method: options?.method ?? 'GET',
      headers,
      body: options?.body !== undefined ? JSON.stringify(options.body) : undefined,
    });
    const text = await resp.text();
    let json: Record<string, unknown> | null = null;
    try {
      json = JSON.parse(text) as Record<string, unknown>;
    } catch {
      json = null;
    }
    return { status: resp.status, headers: resp.headers, text, json };
  };

  try {
    // Migration check
    const mig = db.db
      .prepare("SELECT version FROM schema_migrations WHERE version = '009_f10_v1_iot_stations_history'")
      .get() as { version: string } | undefined;
    assert.equal(mig?.version, '009_f10_v1_iot_stations_history');

    // =========================================================================
    // CYCLE 1 — Primary Workflow: Station -> Physical Device -> Telemetry -> Ingestion -> Ledger
    // =========================================================================
    const stnRes = await req('/monitoring/stations', {
      method: 'POST',
      token: 'tok-admin',
      body: { name: 'Turag Weir Station', code: 'TURAG-W1', region: 'Dhaka North', lat: 23.88, lng: 90.4 },
    });
    assert.equal(stnRes.status, 201);
    const stationId = (stnRes.json?.station as { id: string }).id;

    const regPhys = await req('/monitoring/devices', {
      method: 'POST',
      token: 'tok-admin',
      body: {
        deviceName: 'Turag Water Probe A',
        deviceType: 'Multiparameter Sonde',
        mode: 'PHYSICAL',
        category: 'water',
        stationId,
        protocol: 'HTTPS_REST',
        supportedMeasurements: [{ measurementType: 'ph', unit: 'pH', minValid: 0, maxValid: 14 }],
      },
    });
    assert.equal(regPhys.status, 201);
    const physId = (regPhys.json?.device as EnvironmentalDeviceRecord).deviceId;
    const physToken = String(regPhys.json?.oneTimeDeviceToken);
    assert.equal((regPhys.json?.device as EnvironmentalDeviceRecord).operationalStatus, 'NEVER_CONNECTED');

    // Send valid telemetry via X-Device-Token
    const nowIso = new Date().toISOString();
    const t1 = await req('/monitoring/telemetry', {
      method: 'POST',
      deviceToken: physToken,
      body: { deviceId: physId, measurementId: 'm-001', measuredAt: nowIso, measurementType: 'ph', value: 7.2, unit: 'pH' },
    });
    assert.equal(t1.status, 201);

    // Duplicate measurementId deduplicates cleanly
    const tDup = await req('/monitoring/telemetry', {
      method: 'POST',
      deviceToken: physToken,
      body: { deviceId: physId, measurementId: 'm-001', measuredAt: nowIso, measurementType: 'ph', value: 7.2, unit: 'pH' },
    });
    assert.equal(tDup.status, 200);
    assert.equal(tDup.json?.deduplicated, true);

    // Explicit null preserved as UNAVAILABLE
    const tNull = await req('/monitoring/telemetry', {
      method: 'POST',
      deviceToken: physToken,
      body: { deviceId: physId, measurementId: 'm-002', measuredAt: nowIso, measurementType: 'ph', value: null, unit: 'pH' },
    });
    assert.equal(tNull.status, 201);
    assert.equal((tNull.json?.measurement as { validationStatus: string }).validationStatus, 'UNAVAILABLE');

    // Bad unit logged to dead-letter queue
    const tBad = await req('/monitoring/telemetry', {
      method: 'POST',
      deviceToken: physToken,
      body: { deviceId: physId, measurementId: 'm-003', measuredAt: nowIso, measurementType: 'ph', value: 7.0, unit: 'mg/L', deviceToken: 'SECRET_LEAK_TEST' },
    });
    assert.equal(tBad.status, 400);

    const ing = await req(`/monitoring/devices/${physId}/ingestion`);
    assert.equal(ing.status, 200);
    assert.equal((ing.json?.ingestion as { acceptedCount: number }).acceptedCount, 2);
    assert.equal((ing.json?.ingestion as { rejectedCount: number }).rejectedCount, 1);
    assert.doesNotMatch(JSON.stringify(ing.json), /SECRET_LEAK_TEST/);

    // Verify F08 ledger chain integrity
    const v1 = await req('/evidence/ledger/verify?mode=full', { token: 'tok-researcher' });
    assert.equal(v1.status, 200);
    assert.equal((v1.json?.verification as { status: string }).status, 'VERIFIED');

    // =========================================================================
    // CYCLE 2 — Simulated Isolation, Config Mapping, Maintenance, Export & Restart
    // =========================================================================
    const regSim = await req('/monitoring/devices', {
      method: 'POST',
      token: 'tok-admin',
      body: {
        deviceName: 'Demo Virtual Air Node',
        deviceType: 'Virtual Sensor',
        mode: 'SIMULATED',
        category: 'air',
        protocol: 'HTTPS_REST',
        supportedMeasurements: [{ measurementType: 'pm25', unit: 'ug/m3' }],
      },
    });
    assert.equal(regSim.status, 201);
    const simId = (regSim.json?.device as EnvironmentalDeviceRecord).deviceId;
    const simToken = String(regSim.json?.oneTimeDeviceToken);
    assert.equal((regSim.json?.device as EnvironmentalDeviceRecord).operationalStatus, 'SIMULATING');

    // Attempt to spoof REAL_SENSOR_DATA on SIMULATED device -> MUST remain SIMULATED_DATA & SIMULATING!
    const tSim = await req('/monitoring/telemetry', {
      method: 'POST',
      deviceToken: simToken,
      body: {
        deviceId: simId,
        measurementId: 'sim-001',
        measuredAt: nowIso,
        measurementType: 'pm25',
        value: 28.4,
        unit: 'ug/m3',
        dataOrigin: 'REAL_SENSOR_DATA',
      },
    });
    assert.equal(tSim.status, 201);
    assert.equal((tSim.json?.measurement as { dataOrigin: string }).dataOrigin, 'SIMULATED_DATA');
    const simDetail = await req(`/monitoring/devices/${simId}`);
    assert.equal((simDetail.json?.device as EnvironmentalDeviceRecord).operationalStatus, 'SIMULATING');

    // Summary counts separate physical vs simulated
    const sumRes = await req('/monitoring/summary');
    assert.equal((sumRes.json?.counts as { physicalConnected: number }).physicalConnected, 1);
    assert.equal((sumRes.json?.counts as { simulatedCount: number }).simulatedCount, 1);

    // Config patch with parameter/unit mapping
    const patchRes = await req(`/monitoring/devices/${physId}`, {
      method: 'PATCH',
      token: 'tok-admin',
      body: {
        expectedIntervalS: 120,
        parameterMappings: { raw_ph: 'ph' },
        unitMappings: { 'pH units': 'pH' },
      },
    });
    assert.equal(patchRes.status, 200);
    assert.equal(patchRes.json?.message, 'Configuration saved. Applies from the next message.');

    const tMapped = await req('/monitoring/telemetry', {
      method: 'POST',
      deviceToken: physToken,
      body: {
        deviceId: physId,
        measurementId: 'm-mapped',
        measuredAt: nowIso,
        measurementType: 'raw_ph',
        value: 6.9,
        unit: 'pH units',
      },
    });
    assert.equal(tMapped.status, 201);
    assert.equal((tMapped.json?.measurement as { measurementType: string; unit: string }).measurementType, 'ph');
    assert.equal((tMapped.json?.measurement as { unit: string }).unit, 'pH');

    // Maintenance log
    const maint = await req(`/monitoring/devices/${physId}/maintenance`, {
      method: 'POST',
      token: 'tok-researcher',
      body: { workType: 'Cleaning', summary: 'Cleaned glass probe bulb' },
    });
    assert.equal(maint.status, 201);

    // Export CSV & JSON with SHA-256 header
    const expCsv = await req(`/monitoring/devices/${physId}/export?format=csv`);
    assert.equal(expCsv.status, 200);
    assert.ok(expCsv.headers.get('x-artifact-sha256'));
    const expJson = await req(`/monitoring/devices/${physId}/export?format=json`);
    assert.equal(expJson.status, 200);
    assert.ok(expJson.headers.get('x-artifact-sha256'));

    // Reopen DB -> confirm full persistence
    await srv.close();
    db.close();
    db = new BackendDatabase({ dbPath, storageDir: tmpDir });
    srv = await startServer(db);
    const afterHist = await req(`/monitoring/devices/${physId}/history`);
    assert.equal(afterHist.status, 200);
    assert.ok((afterHist.json?.events as unknown[]).length >= 3);

    // =========================================================================
    // CYCLE 3 — Security, Rotation, Soft-Retire (Preserves History), Privacy, Final Ledger
    // =========================================================================
    const unauthStn = await req('/monitoring/stations', {
      method: 'POST',
      body: { name: 'X', code: 'X1', region: 'Y', lat: 0, lng: 0 },
    });
    assert.equal(unauthStn.status, 401);

    const memberPatch = await req(`/monitoring/devices/${physId}`, {
      method: 'PATCH',
      token: 'tok-member',
      body: { expectedIntervalS: 60 },
    });
    assert.equal(memberPatch.status, 403);

    // Rotate token -> old token rejected, new token accepted
    const rot = await req(`/monitoring/devices/${physId}/rotate-token`, { method: 'POST', token: 'tok-admin' });
    assert.equal(rot.status, 200);
    const newToken = String(rot.json?.oneTimeDeviceToken);
    const oldTry = await req('/monitoring/telemetry', {
      method: 'POST',
      deviceToken: physToken,
      body: { deviceId: physId, measurementId: 'm-old', measuredAt: nowIso, measurementType: 'ph', value: 7.1, unit: 'pH' },
    });
    assert.equal(oldTry.status, 401);
    const newTry = await req('/monitoring/telemetry', {
      method: 'POST',
      deviceToken: newToken,
      body: { deviceId: physId, measurementId: 'm-new', measuredAt: nowIso, measurementType: 'ph', value: 7.1, unit: 'pH' },
    });
    assert.equal(newTry.status, 201);

    // Soft-retire preserves historical measurements & rejects further ingestion
    const ret = await req(`/monitoring/devices/${physId}`, {
      method: 'DELETE',
      token: 'tok-admin',
      body: { reason: 'End of field deployment' },
    });
    assert.equal(ret.status, 200);
    assert.equal(ret.json?.historicalRecordsRetained, true);

    const afterRetireTry = await req('/monitoring/telemetry', {
      method: 'POST',
      deviceToken: newToken,
      body: { deviceId: physId, measurementId: 'm-after', measuredAt: nowIso, measurementType: 'ph', value: 7.0, unit: 'pH' },
    });
    assert.equal(afterRetireTry.status, 403);

    const measAfterRetire = await req(`/monitoring/measurements?deviceId=${physId}`);
    assert.equal((measAfterRetire.json?.measurements as unknown[]).length, 4);

    // Restricted device privacy check
    const regPriv = await req('/monitoring/devices', {
      method: 'POST',
      token: 'tok-admin',
      body: {
        deviceName: 'Restricted Lab Node',
        deviceType: 'Lab Probe',
        privacyMode: 'restricted_organization',
        protocol: 'MANUAL',
      },
    });
    const privId = (regPriv.json?.device as EnvironmentalDeviceRecord).deviceId;
    assert.equal((await req(`/monitoring/devices/${privId}`)).status, 403);
    assert.equal((await req(`/monitoring/devices/${privId}`, { token: 'tok-member' })).status, 403);
    assert.equal((await req(`/monitoring/devices/${privId}`, { token: 'tok-researcher' })).status, 200);

    // Final F08 ledger chain integrity check
    const finalLedger = await req('/evidence/ledger/verify?mode=full', { token: 'tok-admin' });
    assert.equal(finalLedger.status, 200);
    assert.equal((finalLedger.json?.verification as { status: string }).status, 'VERIFIED');
  } finally {
    await srv.close();
    db.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
