import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { IClientOptions, MqttClient } from 'mqtt';
import { generateDeviceCredential } from './authMiddleware';
import { BackendDatabase } from './db';
import { redactSecretsFromJson } from './iot/iotEngine';
import { parseTelemetryTopic, TelemetryIngestionWorker } from './mqttWorker';
import type {
  EnvironmentalAlertRecord,
  EnvironmentalDeviceRecord,
  StoredMeasurementRecord,
} from './types';

class FakeMqttClient extends EventEmitter {
  subscriptions: Array<{ topic: string; qos?: number }> = [];
  ended = false;
  lastMessageError: Error | null = null;
  lastUrl = '';
  lastOptions: IClientOptions | undefined;

  subscribe(
    topic: string,
    optsOrCb: unknown,
    maybeCb?: (err: Error | null) => void,
  ): this {
    const cb = typeof optsOrCb === 'function' ? (optsOrCb as (err: Error | null) => void) : maybeCb;
    const qos =
      optsOrCb && typeof optsOrCb === 'object' && 'qos' in optsOrCb
        ? Number((optsOrCb as { qos?: number }).qos)
        : undefined;
    this.subscriptions.push({ topic, qos });
    cb?.(null);
    return this;
  }

  end(_force?: boolean, _opts?: unknown, cb?: () => void): this {
    this.ended = true;
    cb?.();
    return this;
  }

  handleMessage(
    packet: { topic: string; payload: Buffer },
    callback: (error?: Error) => void,
  ): void {
    this.emit('message', packet.topic, packet.payload, packet);
    callback();
  }

  emitMessage(topic: string, payload: string | Record<string, unknown>): Promise<void> {
    const text = typeof payload === 'string' ? payload : JSON.stringify(payload);
    const packet = { topic, payload: Buffer.from(text, 'utf8') };
    return new Promise((resolve, reject) => {
      this.handleMessage(packet, (error) => {
        this.lastMessageError = error ?? null;
        if (error) reject(error);
        else resolve();
      });
    });
  }
}

function makeTestDevice(
  overrides: Partial<EnvironmentalDeviceRecord> & { deviceId: string; credentialReference: string },
): EnvironmentalDeviceRecord {
  const now = new Date().toISOString();
  return {
    deviceName: `Sensor ${overrides.deviceId}`,
    deviceType: 'air_quality_node',
    manufacturer: 'EcoSense',
    model: 'AQ-200',
    ownerUid: 'uid-owner-mqtt',
    ownerDisplay: 'Owner',
    deploymentOrganization: 'EcoSphere Field Ops',
    category: 'air',
    mode: 'PHYSICAL',
    location: { lat: 23.75, lng: 90.39, precisionM: 25, label: 'Test Site', isApproximate: true },
    privacyMode: 'public_approximate',
    installedAt: now,
    operationalStatus: 'NEVER_CONNECTED',
    lastCommunicationAt: null,
    firmwareVersion: '1.0.0',
    supportedMeasurements: [{ measurementType: 'pm25', unit: 'ug/m3', minValid: 0, maxValid: 2000 }],
    calibrationStatus: 'VALIDATED',
    activeCalibrationId: null,
    dataQualityStatus: 'PENDING_VALIDATION',
    protocol: 'MQTT',
    topicPattern: `ecosphere/devices/${overrides.deviceId}/telemetry`,
    qos: 1,
    expectedIntervalS: 300,
    retiredAt: null,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

function setupMqttEnv(hooks?: {
  onTelemetryAccepted?: () => Promise<void> | void;
  onMessageProcessed?: () => Promise<void> | void;
}) {
  const storageDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ecosphere-mqtt-sec-'));
  const db = new BackendDatabase({ dbPath: ':memory:', storageDir });
  const fakeClients: FakeMqttClient[] = [];
  const accepted: Array<{ m: StoredMeasurementRecord; alerts: EnvironmentalAlertRecord[] }> = [];

  const connectFn = (url: string, opts?: IClientOptions): MqttClient => {
    const client = new FakeMqttClient();
    client.lastUrl = url;
    client.lastOptions = opts;
    fakeClients.push(client);
    return client as unknown as MqttClient;
  };

  const worker = new TelemetryIngestionWorker(
    db,
    async (m, alerts) => {
      accepted.push({ m, alerts });
      await hooks?.onTelemetryAccepted?.();
    },
    {
      brokerUrl: 'mqtts://user:supersecret@broker.example.test:8883',
      topicPattern: 'ecosphere/devices/+/telemetry',
      username: 'broker-user',
      password: 'broker-password-xyz',
      connectFn,
      watchdogIntervalMs: 0,
      onMessageProcessed: hooks?.onMessageProcessed,
    },
  );

  const physicalCred = generateDeviceCredential();
  db.saveDevice(
    makeTestDevice({
      deviceId: 'dev-phys-01',
      credentialReference: physicalCred.credentialReference,
      protocol: 'MQTT',
      mode: 'PHYSICAL',
      operationalStatus: 'NEVER_CONNECTED',
    }),
    physicalCred.tokenHash,
  );

  const disabledCred = generateDeviceCredential();
  db.saveDevice(
    makeTestDevice({
      deviceId: 'dev-disabled-01',
      credentialReference: disabledCred.credentialReference,
      operationalStatus: 'DISABLED',
    }),
    disabledCred.tokenHash,
  );

  const retiredCred = generateDeviceCredential();
  db.saveDevice(
    makeTestDevice({
      deviceId: 'dev-retired-01',
      credentialReference: retiredCred.credentialReference,
      retiredAt: new Date().toISOString(),
    }),
    retiredCred.tokenHash,
  );

  const restCred = generateDeviceCredential();
  db.saveDevice(
    makeTestDevice({
      deviceId: 'dev-rest-01',
      credentialReference: restCred.credentialReference,
      protocol: 'HTTPS_REST',
    }),
    restCred.tokenHash,
  );

  const simCred = generateDeviceCredential();
  db.saveDevice(
    makeTestDevice({
      deviceId: 'dev-sim-01',
      credentialReference: simCred.credentialReference,
      protocol: 'MQTT',
      mode: 'SIMULATED',
    }),
    simCred.tokenHash,
  );

  const cleanup = async () => {
    await worker.stop();
    db.close();
    fs.rmSync(storageDir, { recursive: true, force: true });
  };

  return {
    db,
    worker,
    fakeClients,
    accepted,
    creds: {
      physical: physicalCred.rawToken,
      disabled: disabledCred.rawToken,
      retired: retiredCred.rawToken,
      rest: restCred.rawToken,
      sim: simCred.rawToken,
    },
    cleanup,
  };
}

const flush = () => new Promise<void>((resolve) => setImmediate(resolve));

test('MQTT acknowledgement waits for durable message processing', async () => {
  let releasePersistence!: () => void;
  let persistenceStarted = false;
  let acknowledged = false;
  const persistenceGate = new Promise<void>((resolve) => { releasePersistence = resolve; });
  const env = setupMqttEnv({
    onMessageProcessed: async () => {
      persistenceStarted = true;
      await persistenceGate;
    },
  });

  try {
    env.worker.start();
    const client = env.fakeClients[0];
    client.emit('connect');
    const delivery = client.emitMessage('ecosphere/devices/dev-phys-01/telemetry', {
      deviceId: 'dev-phys-01',
      deviceToken: env.creds.physical,
      measurementId: 'm-durable-ack',
      measuredAt: new Date().toISOString(),
      measurementType: 'pm25',
      value: 18,
      unit: 'ug/m3',
    }).then(() => { acknowledged = true; });

    await flush();
    assert.equal(persistenceStarted, true, 'durability hook must start');
    assert.equal(acknowledged, false, 'MQTT callback must remain pending during persistence');

    releasePersistence();
    await delivery;
    assert.equal(acknowledged, true);
    assert.equal(env.worker.getStatus().messagesProcessed, 1);
  } finally {
    releasePersistence();
    await env.cleanup();
  }
});

test('MQTT persistence failure fails packet handling instead of acknowledging it', async () => {
  const env = setupMqttEnv({
    onMessageProcessed: async () => {
      throw new Error('remote snapshot write failed');
    },
  });

  try {
    env.worker.start();
    const client = env.fakeClients[0];
    client.emit('connect');
    await assert.rejects(
      client.emitMessage('ecosphere/devices/dev-phys-01/telemetry', {
        deviceId: 'dev-phys-01',
        deviceToken: env.creds.physical,
        measurementId: 'm-durable-failure',
        measuredAt: new Date().toISOString(),
        measurementType: 'pm25',
        value: 19,
        unit: 'ug/m3',
      }),
      /remote snapshot write failed/,
    );
    assert.equal(env.worker.getStatus().status, 'ERROR');
    assert.equal(env.worker.getStatus().messagesProcessed, 0);
  } finally {
    await env.cleanup();
  }
});

test('parseTelemetryTopic strictly enforces ecosphere/devices/{deviceId}/telemetry', () => {
  assert.deepEqual(parseTelemetryTopic('ecosphere/devices/dev-phys-01/telemetry'), {
    ok: true,
    deviceId: 'dev-phys-01',
  });
  assert.equal(parseTelemetryTopic('').ok, false);
  assert.equal(parseTelemetryTopic('ecosphere/devices/+/telemetry').ok, false);
  assert.equal(parseTelemetryTopic('ecosphere/devices/#').ok, false);
  assert.equal(parseTelemetryTopic('ecosphere/telemetry/dev-phys-01').ok, false);
  assert.equal(parseTelemetryTopic('ecosphere/devices/dev-phys-01/telemetry/extra').ok, false);
  assert.equal(parseTelemetryTopic('ecosphere/devices/../telemetry').ok, false);
  assert.equal(parseTelemetryTopic('other/devices/dev-phys-01/telemetry').ok, false);
});

test('redactSecretsFromJson redacts nested case-insensitive secrets and malformed payloads', () => {
  const sampleSecret = 'eco_dev_SUPER_SECRET_TOKEN_12345';
  const nestedJson = JSON.stringify({
    deviceId: 'dev-phys-01',
    DeviceToken: sampleSecret,
    apiKey: 'api_secret_999',
    nested: {
      client_secret: 'client_secret_abc',
      authorization: 'Bearer eyJhbGciOiJSUzI1NiJ9.secret',
      password: 'my-password-77',
      accessToken: 'acc_tok_888',
      refreshToken: 'ref_tok_777',
      privateKey: '-----BEGIN PRIVATE KEY-----\nMIIEvgIBADAN\n-----END PRIVATE KEY-----',
    },
    value: 12.3,
  });

  const redacted = redactSecretsFromJson(nestedJson);
  assert.ok(!redacted.includes(sampleSecret));
  assert.ok(!redacted.includes('api_secret_999'));
  assert.ok(!redacted.includes('client_secret_abc'));
  assert.ok(!redacted.includes('eyJhbGciOiJSUzI1NiJ9'));
  assert.ok(!redacted.includes('my-password-77'));
  assert.ok(!redacted.includes('acc_tok_888'));
  assert.ok(!redacted.includes('ref_tok_777'));
  assert.ok(!redacted.includes('MIIEvgIBADAN'));
  assert.ok(redacted.includes('[REDACTED]'));
  assert.ok(redacted.includes('12.3'));

  // Malformed JSON containing unclosed token string
  const malformed = `{"deviceId":"dev-phys-01","deviceToken":"${sampleSecret}`;
  const scrubbedMalformed = redactSecretsFromJson(malformed);
  assert.ok(!scrubbedMalformed.includes(sampleSecret));
});

test('MQTT worker validates topics, devices, credentials, duplicates, redacts dead letters, and handles lifecycle safely', async () => {
  const env = setupMqttEnv();
  const capturedLogs: string[] = [];
  const origLog = console.log;
  const origErr = console.error;
  const origWarn = console.warn;
  console.log = (...args: unknown[]) => capturedLogs.push(args.map(String).join(' '));
  console.error = (...args: unknown[]) => capturedLogs.push(args.map(String).join(' '));
  console.warn = (...args: unknown[]) => capturedLogs.push(args.map(String).join(' '));

  try {
    // 1. Worker start() double-start guard & credential-free status URL
    assert.equal(env.worker.getStatus().brokerUrl, 'mqtts://broker.example.test:8883');
    assert.equal(env.worker.getStatus().running, false);
    env.worker.start();
    env.worker.start(); // second call must be ignored (no duplicate client)
    assert.equal(env.fakeClients.length, 1);
    assert.equal(env.worker.getStatus().status, 'CONNECTING');
    assert.equal(env.worker.getStatus().running, true);
    assert.equal(env.fakeClients[0].lastOptions?.rejectUnauthorized, true);

    const client = env.fakeClients[0];
    client.emit('connect');
    assert.equal(env.worker.getStatus().status, 'CONNECTED');
    assert.deepEqual(client.subscriptions, [{ topic: 'ecosphere/devices/+/telemetry', qos: 1 }]);

    const nowIso = new Date().toISOString();

    // 2. Valid message on valid topic for valid physical MQTT device
    client.emitMessage('ecosphere/devices/dev-phys-01/telemetry', {
      deviceId: 'dev-phys-01',
      deviceToken: env.creds.physical,
      measurementId: 'm-valid-1',
      measuredAt: nowIso,
      measurementType: 'pm25',
      value: 14.5,
      unit: 'ug/m3',
    });
    await flush();
    assert.equal(env.accepted.length, 1);
    assert.equal(env.worker.getStatus().messagesProcessed, 1);
    assert.equal(env.accepted[0].m.dataOrigin, 'REAL_SENSOR_DATA');

    // 3. Valid message without payload.deviceId (uses verified topic deviceId)
    client.emitMessage('ecosphere/devices/dev-phys-01/telemetry', {
      deviceToken: env.creds.physical,
      measurementId: 'm-valid-2',
      measuredAt: nowIso,
      measurementType: 'pm25',
      value: 16.0,
      unit: 'ug/m3',
    });
    await flush();
    assert.equal(env.accepted.length, 2);

    // 4. Duplicate measurementId is deduplicated cleanly (no extra broadcast, no dead letter)
    client.emitMessage('ecosphere/devices/dev-phys-01/telemetry', {
      deviceId: 'dev-phys-01',
      deviceToken: env.creds.physical,
      measurementId: 'm-valid-1',
      measuredAt: nowIso,
      measurementType: 'pm25',
      value: 14.5,
      unit: 'ug/m3',
    });
    await flush();
    assert.equal(env.accepted.length, 2);
    assert.equal(env.worker.getStatus().messagesProcessed, 2);

    // 5. Invalid topics rejected
    const badSecret = 'eco_dev_LEAK_GUARD_SECRET_99999';
    for (const badTopic of [
      'ecosphere/telemetry/dev-phys-01',
      'ecosphere/devices/dev-phys-01/telemetry/extra',
      'ecosphere/devices/+/telemetry',
      'ecosphere/devices/../telemetry',
      'evil/topic',
    ]) {
      client.emitMessage(badTopic, { deviceToken: badSecret, measurementId: 'm-bad-topic' });
    }
    await flush();

    // 6. Topic/payload deviceId mismatch rejected
    client.emitMessage('ecosphere/devices/dev-phys-01/telemetry', {
      deviceId: 'dev-other-99',
      deviceToken: env.creds.physical,
      measurementId: 'm-mismatch',
      measuredAt: nowIso,
      measurementType: 'pm25',
      value: 10,
      unit: 'ug/m3',
    });

    // 7. Unknown device rejected
    client.emitMessage('ecosphere/devices/dev-unknown-404/telemetry', {
      deviceId: 'dev-unknown-404',
      deviceToken: badSecret,
      measurementId: 'm-unknown',
      measuredAt: nowIso,
      measurementType: 'pm25',
      value: 10,
      unit: 'ug/m3',
    });

    // 8. Disabled device rejected
    client.emitMessage('ecosphere/devices/dev-disabled-01/telemetry', {
      deviceId: 'dev-disabled-01',
      deviceToken: env.creds.disabled,
      measurementId: 'm-disabled',
      measuredAt: nowIso,
      measurementType: 'pm25',
      value: 10,
      unit: 'ug/m3',
    });

    // 9. Retired device rejected
    client.emitMessage('ecosphere/devices/dev-retired-01/telemetry', {
      deviceId: 'dev-retired-01',
      deviceToken: env.creds.retired,
      measurementId: 'm-retired',
      measuredAt: nowIso,
      measurementType: 'pm25',
      value: 10,
      unit: 'ug/m3',
    });

    // 10. Non-MQTT device rejected
    client.emitMessage('ecosphere/devices/dev-rest-01/telemetry', {
      deviceId: 'dev-rest-01',
      deviceToken: env.creds.rest,
      measurementId: 'm-rest',
      measuredAt: nowIso,
      measurementType: 'pm25',
      value: 10,
      unit: 'ug/m3',
    });

    // 11. SIMULATED device rejected on physical MQTT ingestion
    client.emitMessage('ecosphere/devices/dev-sim-01/telemetry', {
      deviceId: 'dev-sim-01',
      deviceToken: env.creds.sim,
      measurementId: 'm-sim',
      measuredAt: nowIso,
      measurementType: 'pm25',
      value: 10,
      unit: 'ug/m3',
    });

    // 12. Invalid & missing device tokens rejected
    client.emitMessage('ecosphere/devices/dev-phys-01/telemetry', {
      deviceId: 'dev-phys-01',
      deviceToken: badSecret,
      apiKey: 'secret-api-key-leak-check',
      measurementId: 'm-bad-token',
      measuredAt: nowIso,
      measurementType: 'pm25',
      value: 12,
      unit: 'ug/m3',
    });
    client.emitMessage('ecosphere/devices/dev-phys-01/telemetry', {
      deviceId: 'dev-phys-01',
      measurementId: 'm-missing-token',
      measuredAt: nowIso,
      measurementType: 'pm25',
      value: 12,
      unit: 'ug/m3',
    });

    // 13. Malformed JSON with secret token redacted in DB dead letter
    client.emitMessage(
      'ecosphere/devices/dev-phys-01/telemetry',
      `{"deviceId":"dev-phys-01","deviceToken":"${badSecret}","password":"pw-leak-check"`,
    );

    // 14. Non-object JSON rejected
    client.emitMessage('ecosphere/devices/dev-phys-01/telemetry', '["not-an-object"]');

    // 15. Invalid timestamp, unit mismatch, and invalid value type rejected (dead letter redacted)
    client.emitMessage('ecosphere/devices/dev-phys-01/telemetry', {
      deviceId: 'dev-phys-01',
      deviceToken: env.creds.physical,
      measurementId: 'm-bad-ts',
      measuredAt: 'not-a-timestamp',
      measurementType: 'pm25',
      value: 12,
      unit: 'ug/m3',
    });
    client.emitMessage('ecosphere/devices/dev-phys-01/telemetry', {
      deviceId: 'dev-phys-01',
      deviceToken: env.creds.physical,
      measurementId: 'm-bad-unit',
      measuredAt: nowIso,
      measurementType: 'pm25',
      value: 12,
      unit: 'mg/L',
    });
    client.emitMessage('ecosphere/devices/dev-phys-01/telemetry', {
      deviceId: 'dev-phys-01',
      deviceToken: env.creds.physical,
      measurementId: 'm-bad-val',
      measuredAt: nowIso,
      measurementType: 'pm25',
      value: 'twelve' as unknown as number,
      unit: 'ug/m3',
    });
    await flush();

    // Verify EVERY single dead-letter row in SQLite has ZERO leaked secrets
    const deadLetters = env.db.listDeadLetters(100);
    assert.ok(deadLetters.length >= 16, `Expected >= 16 dead letters, got ${deadLetters.length}`);
    for (const row of deadLetters) {
      assert.ok(!row.rawPayloadJson.includes(badSecret), `Secret leaked in dead letter ${row.id}`);
      assert.ok(!row.rawPayloadJson.includes(env.creds.physical), `Device token leaked in dead letter ${row.id}`);
      assert.ok(!row.rawPayloadJson.includes(env.creds.disabled), `Disabled token leaked in dead letter ${row.id}`);
      assert.ok(!row.rawPayloadJson.includes(env.creds.retired), `Retired token leaked in dead letter ${row.id}`);
      assert.ok(!row.rawPayloadJson.includes(env.creds.rest), `REST token leaked in dead letter ${row.id}`);
      assert.ok(!row.rawPayloadJson.includes(env.creds.sim), `SIM token leaked in dead letter ${row.id}`);
      assert.ok(!row.rawPayloadJson.includes('secret-api-key-leak-check'), `apiKey leaked in dead letter ${row.id}`);
      assert.ok(!row.rawPayloadJson.includes('pw-leak-check'), `password leaked in dead letter ${row.id}`);
      assert.ok(!row.rawPayloadJson.includes('supersecret'), `broker URL secret leaked in dead letter ${row.id}`);
    }

    // Verify console logs contain zero secrets
    const allLogs = capturedLogs.join('\n');
    assert.ok(!allLogs.includes(badSecret));
    assert.ok(!allLogs.includes(env.creds.physical));
    assert.ok(!allLogs.includes('broker-password-xyz'));

    // Verify specific rejection reasons were recorded
    const reasons = deadLetters.map((d) => d.reason).join('\n');
    assert.ok(reasons.includes('MQTT_TOPIC_DEVICE_MISMATCH'));
    assert.ok(reasons.includes('MQTT_UNKNOWN_DEVICE'));
    assert.ok(reasons.includes('MQTT_DEVICE_DISABLED'));
    assert.ok(reasons.includes('MQTT_DEVICE_RETIRED'));
    assert.ok(reasons.includes('MQTT_DEVICE_PROTOCOL_MISMATCH'));
    assert.ok(reasons.includes('MQTT_DEVICE_NOT_PHYSICAL'));
    assert.ok(reasons.includes('MQTT_DEVICE_AUTH_FAILED'));
    assert.ok(reasons.includes('MQTT_MALFORMED_JSON'));
    assert.ok(reasons.includes('MQTT_INVALID_PAYLOAD_OBJECT'));
    assert.ok(reasons.includes('INVALID_TIMESTAMP'));
    assert.ok(reasons.includes('UNIT_MISMATCH'));
    assert.ok(reasons.includes('INVALID_VALUE_TYPE'));

    // 16. Reconnect, error, close, and stop lifecycle reporting
    client.emit('error', new Error('connection reset password=hidden-err-pw'));
    assert.equal(env.worker.getStatus().status, 'ERROR');
    assert.ok(!String(env.worker.getStatus().lastError).includes('hidden-err-pw'));

    client.emit('reconnect');
    assert.equal(env.worker.getStatus().status, 'CONNECTING');

    client.emit('close');
    assert.equal(env.worker.getStatus().status, 'DISCONNECTED');

    await env.worker.stop();
    assert.equal(client.ended, true);
    assert.equal(env.worker.getStatus().running, false);
    assert.equal(env.worker.getStatus().status, 'DISCONNECTED');

    // Restart after stop succeeds cleanly with a fresh client
    env.worker.start();
    assert.equal(env.fakeClients.length, 2);
  } finally {
    console.log = origLog;
    console.error = origErr;
    console.warn = origWarn;
    await env.cleanup();
  }
});
