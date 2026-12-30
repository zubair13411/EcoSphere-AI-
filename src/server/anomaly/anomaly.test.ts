import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateRobustStats, calculateModifiedZScore } from './robustStatistics';
import { evaluateEwmaSeries } from './ewmaDetector';
import { evaluateCusumSeries } from './cusumDetector';
import { IsolationForestModel, extractAnomalyFeatures } from './isolationForest';
import { evaluateSensorHealth } from './sensorHealthEngine';
import { AnomalyRepository } from './anomalyRepository';
import { AnomalyDetectionEngine } from './anomalyDetectionEngine';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import express from 'express';
import { evaluateMultivariateAnomaly } from './multivariateDetector';
import { createApiV1Router } from '../apiV1Router';
import { BOOTSTRAP_ADMIN_EMAIL, type TokenVerifierFn } from '../authMiddleware';
import { BackendDatabase } from '../db';
import { TelemetryIngestionWorker } from '../mqttWorker';
import type { StoredMeasurementRecord } from '../types';

test('F02 Robust Statistics: median, MAD, and division-by-zero safety', () => {
  // 1. Normal distributed-like series
  const data = [12, 14, 15, 15, 16, 17, 18, 19, 20];
  const stats = calculateRobustStats(data);
  assert.equal(stats.median, 16);
  assert.ok(stats.mad > 0, 'MAD should be positive');

  // Modified Z-score of a normal point
  const normalZ = calculateModifiedZScore(17, stats);
  assert.ok(Math.abs(normalZ.modifiedZScore) < 2.0);

  // Modified Z-score of an extreme outlier
  const outlierZ = calculateModifiedZScore(85, stats);
  assert.ok(outlierZ.modifiedZScore > 5.0);

  // 2. Division-by-zero protection on identical constant readings
  const constantData = [10, 10, 10, 10, 10, 10, 10, 10];
  const constantStats = calculateRobustStats(constantData);
  assert.equal(constantStats.median, 10);
  assert.equal(constantStats.mad, 0);

  // Even with MAD=0, calculateModifiedZScore must not return NaN or Infinity
  const safeZ = calculateModifiedZScore(25, constantStats);
  assert.ok(Number.isFinite(safeZ.modifiedZScore), 'Modified Z must be finite number');
  assert.ok(!Number.isNaN(safeZ.modifiedZScore), 'Modified Z must not be NaN');

  const zeroDeltaZ = calculateModifiedZScore(10, constantStats);
  assert.equal(zeroDeltaZ.modifiedZScore, 0);
});

test('F02 EWMA Detector: time-varying control limits and shift tracking', () => {
  // Stable baseline with mean around 20
  const history = [19, 20, 21, 20, 19, 20, 21, 20, 20, 19, 21, 20, 20, 19, 20];

  // Normal next observation
  const normalRes = evaluateEwmaSeries(history, 20);
  assert.equal(normalRes.isAnomaly, false);
  assert.ok(normalRes.currentEwma > 19 && normalRes.currentEwma < 21);

  // Severe shift to 65
  const shiftRes = evaluateEwmaSeries(history, 65);
  assert.equal(shiftRes.isAnomaly, true);
  assert.ok(shiftRes.shiftMagnitude > 0);
});

test('F02 CUSUM Detector: persistent mean shift tracking', () => {
  const history = [10, 10.5, 9.8, 10.2, 10.1, 9.9, 10.0, 10.3, 10.1, 9.8, 10.2, 10.0];

  // Normal value: no shift
  const normalRes = evaluateCusumSeries(history, 10.1);
  assert.equal(normalRes.isShiftDetected, false);
  assert.equal(normalRes.shiftDirection, 'NONE');

  // Severe positive spike: triggers positive CUSUM
  const highRes = evaluateCusumSeries(history, 35.0);
  assert.equal(highRes.isShiftDetected, true);
  assert.equal(highRes.shiftDirection, 'POSITIVE');
});

test('F02 In-Process Isolation Forest: deterministic scoring and multi-feature extraction', () => {
  // Train model with clustered normal vectors
  const trainingVectors: number[][] = [];
  for (let i = 0; i < 40; i++) {
    trainingVectors.push([20 + (i % 3) * 0.5, 0.2, 0.1]);
  }

  const model = new IsolationForestModel({
    nTrees: 50,
    subsampleSize: 32,
    randomSeed: 12345, // Seeded PRNG ensures 100% deterministic reproducibility
  });

  const trained = model.train(trainingVectors);
  assert.equal(trained, true);

  // Feature extraction sanity check (4-element feature vector)
  const features = extractAnomalyFeatures([10, 10.2, 10.1, 10.0, 25.0], 4, 10.1, 0.2);
  assert.equal(features.length, 4);
  assert.ok(features[0] > 10, 'Standardized deviation should reflect anomaly jump');

  // Inlier vector
  const inlierScore = model.score([20.5, 0.2, 0.1]);
  assert.ok(inlierScore.anomalyScore < 0.55, `Inlier score ${inlierScore.anomalyScore} should be < 0.55`);

  // Severe outlier vector
  const outlierScore = model.score([180.0, 12.0, 25.0]);
  assert.ok(outlierScore.anomalyScore > inlierScore.anomalyScore, `Outlier score should be > inlier score`);
  assert.ok(outlierScore.anomalyScore > 0.55, `Outlier score ${outlierScore.anomalyScore} should be > 0.55`);
});

test('F02 Multivariate Detector: aligned multi-parameter gating and correlation anomaly detection', () => {
  // 1. Fewer than 20 synchronized samples must honestly report INSUFFICIENT_DATA
  const shortHistory = Array.from({ length: 12 }, (_, idx) => ({
    measuredAt: new Date(Date.now() - (20 - idx) * 60_000).toISOString(),
    parameters: { ph: 7.2 + (idx % 3) * 0.05, dissolved_oxygen: 6.8 - (idx % 3) * 0.05 },
  }));

  const insufficientRes = evaluateMultivariateAnomaly(
    shortHistory,
    { measuredAt: new Date().toISOString(), parameters: { ph: 3.5, dissolved_oxygen: 1.2 } },
    ['ph', 'dissolved_oxygen'],
  );
  assert.equal(insufficientRes.status, 'INSUFFICIENT_DATA');
  assert.equal(insufficientRes.isAnomaly, false);

  // 2. Sufficient synchronized history (>= 20) enables multivariate Isolation Forest
  const normalHistory = Array.from({ length: 30 }, (_, idx) => ({
    measuredAt: new Date(Date.now() - (40 - idx) * 60_000).toISOString(),
    parameters: {
      ph: 7.2 + (idx % 4) * 0.06,
      dissolved_oxygen: 6.9 + (idx % 3) * 0.08,
    },
  }));

  const inlierMulti = evaluateMultivariateAnomaly(
    normalHistory,
    { measuredAt: new Date().toISOString(), parameters: { ph: 7.25, dissolved_oxygen: 7.0 } },
    ['ph', 'dissolved_oxygen'],
  );
  assert.equal(inlierMulti.status, 'EVALUATED');
  assert.equal(inlierMulti.isAnomaly, false);

  const outlierMulti = evaluateMultivariateAnomaly(
    normalHistory,
    { measuredAt: new Date().toISOString(), parameters: { ph: 3.1, dissolved_oxygen: 0.9 } },
    ['ph', 'dissolved_oxygen'],
  );
  assert.equal(outlierMulti.status, 'EVALUATED');
  assert.equal(outlierMulti.isAnomaly, true);
  assert.ok(outlierMulti.score >= 0.6);
  assert.ok(outlierMulti.contributingParameters.length >= 1);
});

test('F02 Sensor Health Engine: stuck sensor, spike, drift, and noise', () => {
  // 1. Stuck sensor: 8 consecutive identical values on analog parameter
  const stuckHistory = [15.2, 15.2, 15.2, 15.2, 15.2, 15.2, 15.2, 15.2, 15.2];
  const stuckRes = evaluateSensorHealth(stuckHistory, 15.2);
  assert.equal(stuckRes.isStuck, true);
  assert.ok(stuckRes.stuckConsecutiveCount >= 8);

  // 2. Normal fluctuating sensor
  const normalHistory = [15.1, 15.4, 15.0, 15.3, 15.2, 15.5, 15.1, 15.2];
  const normalRes = evaluateSensorHealth(normalHistory, 15.3);
  assert.equal(normalRes.isStuck, false);

  // 3. Isolated single spike
  const stableHistory = [20, 20.1, 19.9, 20, 20.2, 19.8, 20.1, 20];
  const spikeRes = evaluateSensorHealth(stableHistory, 95);
  assert.equal(spikeRes.isSpike, true);

  // 4. Monotonic sensor drift (6 consecutive increasing values)
  const driftHistory = [10.0, 10.8, 11.6, 12.4, 13.2, 14.0];
  const driftRes = evaluateSensorHealth(driftHistory, 14.8);
  assert.equal(driftRes.isDrift, true);
  assert.equal(driftRes.driftDirection, 'UPWARD');
});

test('F02 Pipeline & Anti-Spam Deduplication: fingerprinting and baseline gating', () => {
  const db = new BackendDatabase({ dbPath: ':memory:' });
  const repo = new AnomalyRepository(db);
  const engine = new AnomalyDetectionEngine(db, repo);

  // Create a physical device
  db.saveDevice(
    {
      deviceId: 'dev-sensor-turag-01',
      deviceName: 'Turag River Station 01',
      deviceType: 'Turbidity Sonde',
      manufacturer: 'EcoSphere Sensors',
      model: 'EcoTurb-X',
      ownerUid: 'uid-lead-researcher',
      ownerDisplay: 'Lead Researcher',
      deploymentOrganization: 'Turag River Authority',
      category: 'water',
      location: { lat: 23.88, lng: 90.39, precisionM: 10, label: 'Tongi Bridge', isApproximate: false },
      privacyMode: 'public_approximate',
      installedAt: '2026-01-01T00:00:00.000Z',
      operationalStatus: 'ONLINE',
      lastCommunicationAt: '2026-01-01T00:00:00.000Z',
      firmwareVersion: '2.1.0',
      supportedMeasurements: [{ measurementType: 'turbidity', unit: 'NTU' }],
      calibrationStatus: 'VALIDATED',
      activeCalibrationId: null,
      dataQualityStatus: 'VALIDATED',
      protocol: 'MQTT',
      topicPattern: 'sensors/turag/turbidity',
      credentialReference: 'cred-turag',
      expectedIntervalS: 60,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    },
    'fake-cred-turag-hash',
  );

  const now = Date.now();

  // 1. Gating check: fewer than 15 measurements must report INSUFFICIENT_DATA or COLLECTING_HISTORY
  for (let i = 0; i < 5; i++) {
    const meas: StoredMeasurementRecord = {
      id: `meas-pre-${i}`,
      deviceId: 'dev-sensor-turag-01',
      measurementId: `m-pre-${i}`,
      ownerUid: 'uid-lead-researcher',
      measuredAt: new Date(now - (30 - i) * 60000).toISOString(),
      receivedAt: new Date(now - (30 - i) * 60000).toISOString(),
      measurementType: 'turbidity',
      rawValue: 4.5 + (i % 2) * 0.2,
      unit: 'NTU',
      calibrationStatus: 'VALIDATED',
      calibrationReference: null,
      validationStatus: 'VALIDATED',
      qualityFlags: [],
      dataOrigin: 'REAL_SENSOR_DATA',
      sensorMetadata: {},
      geographicReference: { lat: 23.88, lng: 90.39, label: 'Tongi Bridge' },
      validationNotes: [],
    };
    db.insertMeasurement(meas);

    const outcome = engine.evaluateIncomingMeasurement(meas);
    assert.equal(outcome.hasAnomaly, false, 'Should not flag anomalies before 15 baseline samples');
  }

  const initialProfile = repo.getProfile('dev-sensor-turag-01', 'turbidity');
  assert.ok(initialProfile);
  assert.equal(initialProfile?.baselineStatus, 'COLLECTING_HISTORY');

  // 2. Add 20 more regular measurements to build a solid baseline (~4.5 NTU)
  for (let i = 5; i < 25; i++) {
    const meas: StoredMeasurementRecord = {
      id: `meas-base-${i}`,
      deviceId: 'dev-sensor-turag-01',
      measurementId: `m-base-${i}`,
      ownerUid: 'uid-lead-researcher',
      measuredAt: new Date(now - (30 - i) * 60000).toISOString(),
      receivedAt: new Date(now - (30 - i) * 60000).toISOString(),
      measurementType: 'turbidity',
      rawValue: 4.5 + (i % 3) * 0.1,
      unit: 'NTU',
      calibrationStatus: 'VALIDATED',
      calibrationReference: null,
      validationStatus: 'VALIDATED',
      qualityFlags: [],
      dataOrigin: 'REAL_SENSOR_DATA',
      sensorMetadata: {},
      geographicReference: { lat: 23.88, lng: 90.39, label: 'Tongi Bridge' },
      validationNotes: [],
    };
    db.insertMeasurement(meas);
    engine.evaluateIncomingMeasurement(meas);
  }

  const readyProfile = repo.getProfile('dev-sensor-turag-01', 'turbidity');
  assert.equal(readyProfile?.baselineStatus, 'READY');
  assert.ok(readyProfile.baselineMedian > 4.4 && readyProfile.baselineMedian < 4.8);

  // 3. Ingest severe anomaly: Turbidity jumps to 95.0 NTU (industrial dump)
  const anomalyMeas1: StoredMeasurementRecord = {
    id: 'meas-anomaly-01',
    deviceId: 'dev-sensor-turag-01',
    measurementId: 'm-anom-1',
    ownerUid: 'uid-lead-researcher',
    measuredAt: new Date(now).toISOString(),
    receivedAt: new Date(now).toISOString(),
    measurementType: 'turbidity',
    rawValue: 95.0,
    unit: 'NTU',
    calibrationStatus: 'VALIDATED',
    calibrationReference: null,
    validationStatus: 'VALIDATED',
    qualityFlags: [],
    dataOrigin: 'REAL_SENSOR_DATA',
    sensorMetadata: {},
    geographicReference: { lat: 23.88, lng: 90.39, label: 'Tongi Bridge' },
    validationNotes: [],
  };
  db.insertMeasurement(anomalyMeas1);

  const outcome1 = engine.evaluateIncomingMeasurement(anomalyMeas1);
  assert.equal(outcome1.hasAnomaly, true);
  assert.equal(outcome1.isNewEvent, true);
  assert.ok(outcome1.event);
  assert.ok(outcome1.createdAlert);
  assert.equal(outcome1.createdAlert?.conditionType, 'ANOMALY_DETECTED');

  const firstEventId = outcome1.event.id;

  // 4. Ingest consecutive elevated reading (anti-spam alert deduplication test)
  const anomalyMeas2: StoredMeasurementRecord = {
    id: 'meas-anomaly-02',
    deviceId: 'dev-sensor-turag-01',
    measurementId: 'm-anom-2',
    ownerUid: 'uid-lead-researcher',
    measuredAt: new Date(now + 60000).toISOString(),
    receivedAt: new Date(now + 60000).toISOString(),
    measurementType: 'turbidity',
    rawValue: 98.5,
    unit: 'NTU',
    calibrationStatus: 'VALIDATED',
    calibrationReference: null,
    validationStatus: 'VALIDATED',
    qualityFlags: [],
    dataOrigin: 'REAL_SENSOR_DATA',
    sensorMetadata: {},
    geographicReference: { lat: 23.88, lng: 90.39, label: 'Tongi Bridge' },
    validationNotes: [],
  };
  db.insertMeasurement(anomalyMeas2);

  const outcome2 = engine.evaluateIncomingMeasurement(anomalyMeas2);
  assert.equal(outcome2.hasAnomaly, true);
  assert.equal(outcome2.isNewEvent, false, 'Must NOT open a duplicate event for same ongoing anomaly fingerprint');
  assert.equal(outcome2.createdAlert, undefined, 'Must NOT dispatch duplicate alert for ongoing open event');
  assert.equal(outcome2.event?.id, firstEventId, 'Must update existing open event in place');
  assert.equal(outcome2.event?.observedValue, 98.5);

  // 5. Human Review and feedback audit trail
  repo.recordFeedback({
    id: 'feedback-01',
    eventId: firstEventId,
    actorUid: 'reviewer-alice',
    actorDisplay: 'Alice Specialist',
    decision: 'LIKELY_ENVIRONMENTAL_SIGNAL',
    explanation: 'Confirmed industrial discharge plume downstream of Tongi textile plant.',
    supportingMeasurementIds: [anomalyMeas1.id, anomalyMeas2.id],
    createdAt: new Date().toISOString(),
  });

  const reviewedEvent = repo.getAnomalyEventById(firstEventId);
  assert.equal(reviewedEvent?.interpretationStatus, 'LIKELY_ENVIRONMENTAL_SIGNAL');

  const feedbackList = repo.listFeedbackForEvent(firstEventId);
  assert.equal(feedbackList.length, 1);
  assert.equal(feedbackList[0].decision, 'LIKELY_ENVIRONMENTAL_SIGNAL');

  // Resolving event
  repo.updateEventStatus(firstEventId, 'RESOLVED');
  const resolvedEvent = repo.getAnomalyEventById(firstEventId);
  assert.equal(resolvedEvent?.eventStatus, 'RESOLVED');
});

test('F02 Express API Integration: telemetry anomaly pipeline, RBAC feedback, status updates, and batch analysis', async () => {
  const storageDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ecosphere-f02-test-'));
  const db = new BackendDatabase({ dbPath: ':memory:', storageDir });
  const mqttWorker = new TelemetryIngestionWorker(db);
  const nowIso = new Date().toISOString();

  const TEST_TOKENS: Record<string, Awaited<ReturnType<TokenVerifierFn>>> = {
    'tok-admin': {
      uid: 'uid-admin-f02',
      email: BOOTSTRAP_ADMIN_EMAIL,
      emailVerified: true,
      displayName: 'Admin F02',
    },
    'tok-reviewer': {
      uid: 'uid-rev-f02',
      email: 'reviewer-f02@ecosphere.test',
      emailVerified: true,
      displayName: 'Reviewer F02',
    },
    'tok-member': {
      uid: 'uid-mem-f02',
      email: 'member-f02@ecosphere.test',
      emailVerified: true,
      displayName: 'Member F02',
    },
  };

  db.upsertUserFromPrincipal({
    uid: 'uid-rev-f02',
    email: 'reviewer-f02@ecosphere.test',
    displayName: 'Reviewer F02',
  });
  db.grantUserRole('uid-rev-f02', 'reviewer', 'test-seed', nowIso);

  db.upsertUserFromPrincipal({
    uid: 'uid-mem-f02',
    email: 'member-f02@ecosphere.test',
    displayName: 'Member F02',
  });

  const app = express();
  app.use(express.json({ limit: '5mb' }));
  app.use(
    '/api/v1',
    createApiV1Router({
      db,
      mqttWorker,
      rateLimitMaxPerWindow: 500,
      verifyToken: async (tok) => {
        const claims = TEST_TOKENS[tok];
        if (!claims) throw new Error('Invalid token');
        return claims;
      },
    }),
  );

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address();
  assert.ok(addr && typeof addr === 'object');
  const baseUrl = `http://127.0.0.1:${addr.port}/api/v1`;

  async function reqJson<T = Record<string, unknown>>(
    route: string,
    opts: { method?: string; token?: string; deviceToken?: string; body?: unknown } = {},
  ): Promise<{ status: number; data: T }> {
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
    if (opts.deviceToken) headers['X-Device-Token'] = opts.deviceToken;
    if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
    const res = await fetch(`${baseUrl}${route}`, {
      method: opts.method ?? 'GET',
      headers,
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    });
    return { status: res.status, data: (await res.json()) as T };
  }

  try {
    // 1. Check status discovery endpoint
    const statusRes = await reqJson<{ ok: boolean; feature: string; minBaselineSamplesRequired: number }>(
      '/monitoring/anomalies/status',
    );
    assert.equal(statusRes.status, 200);
    assert.equal(statusRes.data.ok, true);
    assert.equal(statusRes.data.feature, 'F02_AI_ANOMALY_DETECTION');
    assert.equal(statusRes.data.minBaselineSamplesRequired, 15);

    // 2. Register device + calibration record
    const reg = await reqJson<{ device: { deviceId: string }; oneTimeDeviceToken: string }>(
      '/monitoring/devices',
      {
        method: 'POST',
        token: 'tok-admin',
        body: {
          deviceId: 'f02-water-01',
          deviceName: 'Turag Sensor F02',
          deviceType: 'Water Probe',
          category: 'water',
          protocol: 'HTTPS_REST',
          supportedMeasurements: [{ measurementType: 'turbidity', unit: 'NTU', minValid: 0, maxValid: 5000 }],
        },
      },
    );
    assert.equal(reg.status, 201);
    const deviceToken = reg.data.oneTimeDeviceToken;

    await reqJson('/monitoring/calibration', {
      method: 'POST',
      token: 'tok-admin',
      body: {
        deviceId: 'f02-water-01',
        calibrationDate: new Date(Date.now() - 86400_000).toISOString(),
        validUntil: new Date(Date.now() + 86400_000 * 30).toISOString(),
        method: 'Formazin Standard',
        referenceStandard: 'ISO 7027',
        responsibleEntity: 'Lab Team',
        result: 'PASSED',
      },
    });

    // 3. Stream 20 baseline readings via POST /monitoring/telemetry
    const baseMs = Date.now() - 30 * 60_000;
    for (let i = 0; i < 20; i++) {
      const tRes = await reqJson<{ createdAlerts: Array<{ conditionType: string }> }>('/monitoring/telemetry', {
        method: 'POST',
        deviceToken,
        body: {
          deviceId: 'f02-water-01',
          measurementId: `f02-base-${i}`,
          measuredAt: new Date(baseMs + i * 60_000).toISOString(),
          measurementType: 'turbidity',
          value: 3.1 + (i % 3) * 0.1,
          unit: 'NTU',
        },
      });
      assert.equal(tRes.status, 201);
      assert.equal(
        tRes.data.createdAlerts.some((a) => a.conditionType === 'ANOMALY_DETECTED'),
        false,
      );
    }

    // 4. Stream spike reading -> creates ANOMALY_DETECTED alert + event
    const spike1 = await reqJson<{ createdAlerts: Array<{ conditionType: string }> }>('/monitoring/telemetry', {
      method: 'POST',
      deviceToken,
      body: {
        deviceId: 'f02-water-01',
        measurementId: 'f02-spike-1',
        measuredAt: new Date(baseMs + 21 * 60_000).toISOString(),
        measurementType: 'turbidity',
        value: 82.0,
        unit: 'NTU',
      },
    });
    assert.equal(spike1.status, 201);
    assert.ok(spike1.data.createdAlerts.some((a) => a.conditionType === 'ANOMALY_DETECTED'));

    // 5. Consecutive spike deduplicated -> no second ANOMALY_DETECTED alert
    const spike2 = await reqJson<{ createdAlerts: Array<{ conditionType: string }> }>('/monitoring/telemetry', {
      method: 'POST',
      deviceToken,
      body: {
        deviceId: 'f02-water-01',
        measurementId: 'f02-spike-2',
        measuredAt: new Date(baseMs + 22 * 60_000).toISOString(),
        measurementType: 'turbidity',
        value: 86.5,
        unit: 'NTU',
      },
    });
    assert.equal(spike2.status, 201);
    assert.equal(
      spike2.data.createdAlerts.some((a) => a.conditionType === 'ANOMALY_DETECTED'),
      false,
    );

    // 6. Query events and event detail
    const eventsRes = await reqJson<{ count: number; events: Array<{ id: string; linkedAlertId: string | null }> }>(
      '/monitoring/anomalies/events?deviceId=f02-water-01',
    );
    assert.equal(eventsRes.status, 200);
    assert.equal(eventsRes.data.count, 1);
    const eventId = eventsRes.data.events[0].id;
    assert.ok(eventsRes.data.events[0].linkedAlertId, 'Linked alert ID should be persisted');

    const detailRes = await reqJson<{ ok: boolean; event: { id: string }; linkedAlert: { id: string } | null }>(
      `/monitoring/anomalies/events/${eventId}`,
    );
    assert.equal(detailRes.status, 200);
    assert.ok(detailRes.data.linkedAlert);

    // 7. RBAC checks on feedback & status endpoints
    const unauthFeedback = await reqJson(`/monitoring/anomalies/events/${eventId}/feedback`, {
      method: 'POST',
      body: { decision: 'FALSE_POSITIVE' },
    });
    assert.equal(unauthFeedback.status, 401);

    const memberFeedback = await reqJson(`/monitoring/anomalies/events/${eventId}/feedback`, {
      method: 'POST',
      token: 'tok-member',
      body: { decision: 'FALSE_POSITIVE' },
    });
    assert.equal(memberFeedback.status, 403);

    const reviewerFeedback = await reqJson<{
      ok: boolean;
      event: { interpretationStatus: string };
      feedback: { id: string };
    }>(`/monitoring/anomalies/events/${eventId}/feedback`, {
      method: 'POST',
      token: 'tok-reviewer',
      body: {
        decision: 'LIKELY_ENVIRONMENTAL_SIGNAL',
        explanation: 'Confirmed downstream sediment discharge.',
      },
    });
    assert.equal(reviewerFeedback.status, 200);
    assert.equal(reviewerFeedback.data.event.interpretationStatus, 'LIKELY_ENVIRONMENTAL_SIGNAL');

    const statusPatch = await reqJson<{ ok: boolean; event: { eventStatus: string } }>(
      `/monitoring/anomalies/events/${eventId}/status`,
      {
        method: 'PATCH',
        token: 'tok-reviewer',
        body: { eventStatus: 'RESOLVED' },
      },
    );
    assert.equal(statusPatch.status, 200);
    assert.equal(statusPatch.data.event.eventStatus, 'RESOLVED');

    // 8. Batch historical analyze + runs + baselines rebuild
    const analyzeRes = await reqJson<{ ok: boolean; summary: { baselineStatus: string; totalEvaluated: number } }>(
      '/monitoring/anomalies/analyze',
      {
        method: 'POST',
        token: 'tok-reviewer',
        body: { deviceId: 'f02-water-01', measurementType: 'turbidity' },
      },
    );
    assert.equal(analyzeRes.status, 200);
    assert.equal(analyzeRes.data.summary.baselineStatus, 'READY');
    assert.ok(analyzeRes.data.summary.totalEvaluated >= 20);

    const runsRes = await reqJson<{ ok: boolean; count: number }>('/monitoring/anomalies/runs');
    assert.equal(runsRes.status, 200);
    assert.ok(runsRes.data.count >= 1);

    const rebuildRes = await reqJson<{ ok: boolean; count: number }>('/monitoring/anomalies/baselines/rebuild', {
      method: 'POST',
      token: 'tok-reviewer',
    });
    assert.equal(rebuildRes.status, 200);
    assert.ok(rebuildRes.data.count >= 1);
  } finally {
    await mqttWorker.stop();
    db.close();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    fs.rmSync(storageDir, { recursive: true, force: true });
  }
});
