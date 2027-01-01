/**
 * EcoSphere AI — PostgreSQL Schema, Repository, Lease, Outbox & SQLite Migration Tests
 *
 * Runs against real embedded PostgreSQL (@electric-sql/pglite) so every DDL statement,
 * constraint, trigger, LISTEN/NOTIFY notification, and row migration executes genuinely.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { EventEmitter } from 'node:events';
import { BackendDatabase } from '../db';
import { AnomalyRepository } from '../anomaly/anomalyRepository';
import { BlueprintRepository } from '../blueprints/blueprintRepository';
import { SpatialRepository } from '../spatial/spatialRepository';
import { ProductionPgDatabase } from './pgDatabase';
import { PostgresCoreRepository } from './coreRepository';
import { runSqliteToPostgresMigration } from '../../../scripts/migrate-sqlite-to-pg';
import type {
  EnvironmentalAlertRecord,
  EnvironmentalDeviceRecord,
  StoredMeasurementRecord,
} from '../types';

test('PostgreSQL migrations apply all 142 core + 4 infra tables idempotently', async () => {
  const pg = new ProductionPgDatabase({ driver: 'pglite', pglitePath: ':memory:' });
  try {
    const first = await pg.runMigrations();
    assert.ok(first.length >= 2, `Expected >=2 migration files, got ${first.length}`);
    assert.ok(first.every((m) => m.appliedNow), 'First run should apply all migrations');

    const second = await pg.runMigrations();
    assert.ok(second.every((m) => !m.appliedNow), 'Second run should be idempotent');

    const verified = await pg.verifyMigrations();
    assert.equal(verified.length, first.length, 'Read-only migration verification should cover every checked-in SQL file');
    assert.ok(verified.every((m) => !m.appliedNow), 'Verification must never mutate migration state');

    const tables = await pg.listTables();
    const infraTables = [
      'ecosphere_schema_migrations',
      'worker_leases',
      'realtime_event_outbox',
      'storage_object_manifest',
    ];
    for (const t of infraTables) {
      assert.ok(tables.includes(t), `Missing infra table: ${t}`);
    }

    assert.ok(
      tables.length >= 146,
      `Expected >=146 tables (142 core + 4 infra), found ${tables.length}`,
    );

    const health = await pg.healthCheck();
    assert.equal(health.ok, true);
    assert.equal(health.driver, 'pglite');
    assert.equal(health.tableCount, tables.length);
    assert.equal(health.migrationCount, first.length);
  } finally {
    await pg.close();
  }
});

test('PostgresCoreRepository supports users, devices, idempotent telemetry, rollback, redaction, and manifest', async () => {
  const pg = new ProductionPgDatabase({ driver: 'pglite', pglitePath: ':memory:' });
  try {
    await pg.runMigrations();
    const repo = new PostgresCoreRepository(pg);
    const now = new Date().toISOString();

    await repo.upsertUser({
      uid: 'u-pg-1',
      email: 'researcher@ecosphere.test',
      displayName: 'PG Researcher',
      nowIso: now,
    });
    const user = await repo.getUser('u-pg-1');
    assert.equal(user?.email, 'researcher@ecosphere.test');

    const device = {
      deviceId: 'dev-pg-001',
      deviceName: 'River Node 01',
      deviceType: 'air_quality_node',
      manufacturer: 'EcoSense',
      model: 'AQ-2',
      ownerUid: 'u-pg-1',
      ownerDisplay: 'PG Researcher',
      deploymentOrganization: 'EcoSphere Test Lab',
      category: 'air',
      mode: 'PHYSICAL',
      stationId: null,
      location: { lat: 23.81, lng: 90.41, precisionM: 50, label: 'Dhaka', isApproximate: true },
      privacyMode: 'public_approximate',
      installedAt: now,
      operationalStatus: 'ACTIVE',
      lastCommunicationAt: now,
      firmwareVersion: '1.0.0',
      calibrationStatus: 'CALIBRATED',
      createdAt: now,
      updatedAt: now,
    } as unknown as EnvironmentalDeviceRecord;

    await repo.saveDevice(device, 'scrypt$dummy-hash');
    const fetchedDevice = await repo.getDeviceWithAuth('dev-pg-001');
    assert.equal(fetchedDevice?.device.deviceId, 'dev-pg-001');
    assert.equal(fetchedDevice?.credentialHash, 'scrypt$dummy-hash');

    const measurement: StoredMeasurementRecord = {
      id: 'm-pg-001',
      deviceId: 'dev-pg-001',
      measurementId: 'seq-001',
      ownerUid: 'u-pg-1',
      measurementType: 'PM25',
      rawValue: 28.4,
      unit: 'ug/m3',
      measuredAt: now,
      receivedAt: now,
      validationStatus: 'VALID',
      dataOrigin: 'FIELD_DEVICE',
      qualityFlags: [],
      metadata: {},
    } as unknown as StoredMeasurementRecord;

    const alert: EnvironmentalAlertRecord = {
      id: 'alert-pg-001',
      deviceId: 'dev-pg-001',
      ownerUid: 'u-pg-1',
      conditionType: 'THRESHOLD_EXCEEDED',
      severity: 'HIGH',
      status: 'OPEN',
      message: 'PM2.5 elevated',
      createdAt: now,
      updatedAt: now,
    } as unknown as EnvironmentalAlertRecord;

    const firstIngest = await repo.ingestMeasurementTransactional(measurement, [alert]);
    assert.equal(firstIngest.inserted, true);

    const dupIngest = await repo.ingestMeasurementTransactional(
      { ...measurement, id: 'm-pg-001-dup' },
      [],
    );
    assert.equal(dupIngest.inserted, false, 'Duplicate (device_id, measurement_id) must be deduplicated');

    const listed = await repo.listMeasurementsForDevice('dev-pg-001');
    assert.equal(listed.length, 1);
    const recent = await repo.listRecentMeasurements(10);
    assert.equal(recent.length, 1, 'Recent PostgreSQL telemetry should be readable');
    assert.equal(recent[0].measurementId, 'seq-001');
    const persistedAlerts = await repo.listAlertsForDevice('dev-pg-001');
    assert.equal(persistedAlerts.length, 1, 'PostgreSQL alerts should be readable by device');
    assert.equal(persistedAlerts[0].id, 'alert-pg-001');

    // Transactional rollback check
    await assert.rejects(async () => {
      await pg.transaction(async (tx) => {
        await tx.query(
          `INSERT INTO audit_events (id, actor_uid, actor_display, action, target_type, target_id, reason, metadata_json, created_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
          ['aud-rollback', 'u-pg-1', 'Test', 'TEST', 'DEV', 'dev-pg-001', 'rollback check', '{}', now],
        );
        throw new Error('simulated failure');
      });
    });
    const rollbackCheck = await pg.query('SELECT id FROM audit_events WHERE id = $1', ['aud-rollback']);
    assert.equal(rollbackCheck.rowCount, 0, 'Rolled back transaction must not persist');

    // Secret redaction in dead letters
    await repo.recordDeadLetter({
      deviceId: 'dev-pg-001',
      measurementId: 'seq-bad',
      reason: 'INVALID_PAYLOAD',
      rawPayload: JSON.stringify({
        deviceId: 'dev-pg-001',
        deviceToken: 'super-secret-device-token',
        nested: { apiKey: 'sk-live-secret' },
      }),
    });
    const dlq = await repo.listDeadLetters(5);
    assert.equal(dlq.length, 1);
    assert.ok(!dlq[0].rawPayloadJson.includes('super-secret-device-token'));
    assert.ok(!dlq[0].rawPayloadJson.includes('sk-live-secret'));
    assert.ok(dlq[0].rawPayloadJson.includes('[REDACTED]'));

    // Storage manifest roundtrip
    await repo.recordStorageObject({
      id: 'obj-1',
      backend: 'gcs',
      bucketName: 'ecosphere-staging-artifacts',
      objectKey: 'evidence/u-pg-1/sample.pdf',
      privacyClass: 'private',
      contentType: 'application/pdf',
      sizeBytes: 1024,
      sha256: 'a'.repeat(64),
      entityType: 'evidence',
      entityId: 'ev-1',
      ownerUid: 'u-pg-1',
      metadata: { source: 'test' },
    });
    const obj = await repo.getStorageObject('gcs', 'evidence/u-pg-1/sample.pdf');
    assert.equal(obj?.bucketName, 'ecosphere-staging-artifacts');
    assert.equal(obj?.sizeBytes, 1024);

    // Evidence metadata flags are stored as BIGINT for the SQLite schema parity.
    // The reader must decode the numeric string '0' as false, not JavaScript truthy.
    await repo.saveEvidenceMetadata({
      id: 'ev-meta-false',
      reportId: 'rep-pg-001',
      ownerUid: 'u-pg-1',
      originalFileName: 'original.pdf',
      safeStorageName: 'safe-original.pdf',
      mimeType: 'application/pdf',
      sizeBytes: 1024,
      sha256: 'b'.repeat(64),
      exifStripped: false,
      originalPath: 'evidence/u-pg-1/original.pdf',
      publicPath: 'evidence/u-pg-1/public.pdf',
      createdAt: now,
    });
    const unstrippedMeta = await repo.getEvidenceMetadata('ev-meta-false');
    assert.equal(unstrippedMeta?.exifStripped, false, 'BIGINT zero must decode as false');

    await repo.saveEvidenceMetadata({
      id: 'ev-meta-true',
      reportId: 'rep-pg-001',
      ownerUid: 'u-pg-1',
      originalFileName: 'photo.jpg',
      safeStorageName: 'safe-photo.jpg',
      mimeType: 'image/jpeg',
      sizeBytes: 2048,
      sha256: 'c'.repeat(64),
      exifStripped: true,
      originalPath: 'evidence/u-pg-1/photo.jpg',
      publicPath: 'evidence/u-pg-1/photo-public.jpg',
      createdAt: now,
    });
    const strippedMeta = await repo.getEvidenceMetadata('ev-meta-true');
    assert.equal(strippedMeta?.exifStripped, true, 'BIGINT one must decode as true');
  } finally {
    await pg.close();
  }
});

test('Distributed worker_leases prevent split-brain MQTT workers', async () => {
  const pg = new ProductionPgDatabase({ driver: 'pglite', pglitePath: ':memory:' });
  try {
    await pg.runMigrations();

    const leaseA = await pg.acquireWorkerLease('mqtt-ingestor', 'worker-a', 30);
    assert.ok(leaseA, 'Worker A should acquire lease');
    assert.equal(leaseA.holderId, 'worker-a');

    const leaseB = await pg.acquireWorkerLease('mqtt-ingestor', 'worker-b', 30);
    assert.equal(leaseB, null, 'Worker B must be rejected while A holds active lease');

    const renewed = await pg.renewWorkerLease('mqtt-ingestor', 'worker-a', 45);
    assert.equal(renewed, true);

    const wrongRenew = await pg.renewWorkerLease('mqtt-ingestor', 'worker-b', 45);
    assert.equal(wrongRenew, false);

    const released = await pg.releaseWorkerLease('mqtt-ingestor', 'worker-a');
    assert.equal(released, true);

    const leaseBAfter = await pg.acquireWorkerLease('mqtt-ingestor', 'worker-b', 30);
    assert.ok(leaseBAfter, 'Worker B should acquire lease after A releases');
    assert.equal(leaseBAfter.holderId, 'worker-b');
  } finally {
    await pg.close();
  }
});

test('realtime_event_outbox triggers PostgreSQL LISTEN/NOTIFY after commit', async () => {
  const pg = new ProductionPgDatabase({ driver: 'pglite', pglitePath: ':memory:' });
  try {
    await pg.runMigrations();

    const received: Array<{ eventId?: number; eventType?: string; deviceId?: string | null }> = [];
    const unsubscribe = await pg.subscribeRealtimeNotifications((msg) => {
      received.push(msg);
    });

    const published = await pg.publishRealtimeEvent(
      'telemetry:ingested',
      { deviceId: 'dev-notify', value: 42 },
      'dev-notify',
    );

    // Give embedded PGlite notification pump a brief tick
    await new Promise((resolve) => setTimeout(resolve, 100));

    assert.ok(published.eventId >= 1);
    assert.ok(received.length >= 1, 'Expected at least one LISTEN/NOTIFY payload');
    assert.equal(received[0].eventType, 'telemetry:ingested');
    assert.equal(received[0].deviceId, 'dev-notify');

    const replay = await pg.listRealtimeEventsSince(0, 10);
    assert.equal(replay.length, 1);
    assert.equal(replay[0].eventId, published.eventId);

    await unsubscribe();
  } finally {
    await pg.close();
  }
});

test('runSqliteToPostgresMigration copies real EcoSphere SQLite DB into PostgreSQL idempotently', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ecosphere-pg-mig-test-'));
  const sqlitePath = path.join(tmpDir, 'ecosphere-backend.sqlite');
  const seedDb = new BackendDatabase({ dbPath: sqlitePath, storageDir: tmpDir });
  new AnomalyRepository(seedDb);
  new SpatialRepository(seedDb);
  new BlueprintRepository(seedDb.db, { exportsDir: path.join(tmpDir, 'f20-exports') });
  seedDb.close();

  const dryPg = new ProductionPgDatabase({ driver: 'pglite', pglitePath: ':memory:' });
  const livePg = new ProductionPgDatabase({ driver: 'pglite', pglitePath: ':memory:' });
  try {
    const dryReport = await runSqliteToPostgresMigration({
      sourcePath: sqlitePath,
      targetPg: dryPg,
      dryRun: true,
    });
    assert.equal(dryReport.ok, true);
    assert.equal(dryReport.dryRun, true);
    assert.ok(dryReport.totalTables >= 142, `Expected >=142 tables in SQLite, got ${dryReport.totalTables}`);
    assert.ok(dryReport.totalSourceRows > 0, 'Expected seeded rows in SQLite');

    const firstCopy = await runSqliteToPostgresMigration({
      sourcePath: sqlitePath,
      targetPg: livePg,
      dryRun: false,
    });
    assert.equal(
      firstCopy.ok,
      true,
      `Migration mismatches: ${firstCopy.mismatchedTables.join(', ')}`,
    );
    assert.equal(firstCopy.totalTargetRows, firstCopy.totalSourceRows);
    assert.equal(firstCopy.mismatchedTables.length, 0);

    // Idempotent second run must not duplicate rows or fail
    const secondCopy = await runSqliteToPostgresMigration({
      sourcePath: sqlitePath,
      targetPg: livePg,
      dryRun: false,
    });
    assert.equal(secondCopy.ok, true);
    assert.equal(secondCopy.totalTargetRows, firstCopy.totalSourceRows);
    assert.ok(
      secondCopy.tables.every((t) => t.insertedRows === 0),
      'Second run should insert 0 duplicate rows',
    );
  } finally {
    await dryPg.close();
    await livePg.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});


test('PostgreSQL LISTEN client errors are handled and reconnect with durable outbox catch-up', async () => {
  class FakeListenClient extends EventEmitter {
    readonly queries: string[] = [];
    readonly releases: boolean[] = [];

    async query(sql: string): Promise<{ rows: unknown[]; rowCount: number }> {
      this.queries.push(sql);
      return { rows: [], rowCount: 0 };
    }

    release(destroy?: boolean): void {
      this.releases.push(Boolean(destroy));
    }
  }

  const firstClient = new FakeListenClient();
  const secondClient = new FakeListenClient();
  const clients = [firstClient, secondClient];
  let connectCount = 0;
  let poolEnded = false;
  const fakePool = {
    connect: async () => clients[Math.min(connectCount++, clients.length - 1)],
    end: async () => {
      poolEnded = true;
    },
  };

  const pg = new ProductionPgDatabase({ driver: 'pglite', pglitePath: ':memory:' });
  Object.defineProperty(pg, 'pool', {
    configurable: true,
    writable: true,
    value: fakePool,
  });

  const catchUpSignals: Array<{ eventId?: number; eventType?: string; deviceId?: string | null }> = [];
  const unsubscribe = await pg.subscribeRealtimeNotifications((msg) => {
    catchUpSignals.push(msg);
  });

  assert.deepEqual(firstClient.queries, ['LISTEN ecosphere_realtime']);
  firstClient.emit('error', new Error('terminating connection due to administrator command'));

  const reconnectDeadline = Date.now() + 5_000;
  while (connectCount < 2 && Date.now() < reconnectDeadline) {
    await new Promise((resolve) => setTimeout(resolve, 25));
  }

  assert.equal(connectCount, 2, 'Listener should reconnect after the disconnected client is released.');
  assert.deepEqual(secondClient.queries, ['LISTEN ecosphere_realtime']);
  assert.ok(catchUpSignals.length >= 1, 'Reconnect should request a durable outbox catch-up.');
  assert.deepEqual(firstClient.releases, [true], 'Failed clients must be destroyed, not returned to the pool.');

  await unsubscribe();
  assert.deepEqual(secondClient.releases, [false], 'A healthy listener should be released cleanly on unsubscribe.');
  await pg.close();
  assert.equal(poolEnded, true);
});

test('PostgresRealtimeEventBus delivers published telemetry events via LISTEN/NOTIFY outbox', async () => {
  const { PostgresRealtimeEventBus } = await import('../realtimeEventBus');
  const pg = new ProductionPgDatabase({ driver: 'pglite', pglitePath: ':memory:' });
  try {
    await pg.runMigrations();
    const bus = new PostgresRealtimeEventBus(pg);
    await bus.start();

    const received: Array<{ eventType: string; deviceId: string | null }> = [];
    const unsub = bus.subscribe((evt) => {
      received.push({ eventType: evt.eventType, deviceId: evt.deviceId });
    });

    await bus.publish({
      eventType: 'telemetry:ingested',
      deviceId: 'dev-bus-01',
      measurement: {
        id: 'm-bus-1',
        deviceId: 'dev-bus-01',
        measurementId: 'seq-bus-1',
        ownerUid: 'u-1',
        measurementType: 'PM25',
      } as unknown as StoredMeasurementRecord,
      alerts: [],
    });

    await new Promise((resolve) => setTimeout(resolve, 120));
    await bus.drainOutbox();

    assert.equal(received.length, 1);
    assert.equal(received[0].eventType, 'telemetry:ingested');
    assert.equal(received[0].deviceId, 'dev-bus-01');

    unsub();
    await bus.close();
  } finally {
    await pg.close();
  }
});
