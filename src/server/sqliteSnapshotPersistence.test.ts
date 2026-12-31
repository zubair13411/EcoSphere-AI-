import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { execFileSync } from 'node:child_process';
import express from 'express';
import { createServer } from 'node:http';
import { BackendDatabase } from './db';
import { LocalObjectStorageAdapter, type ObjectStorageAdapter } from './storage/objectStorage';
import {
  createSqliteSnapshotWriteBarrier,
  restoreSqliteSnapshotBeforeOpen,
  SqliteSnapshotPersistence,
} from './sqliteSnapshotPersistence';

function createTempRoot(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'ecosphere-sqlite-snapshot-'));
}

test('SQLite snapshot is uploaded, verified, restored, and preserves all existing records', async () => {
  const root = createTempRoot();
  const dataDir = path.join(root, 'data');
  const dbPath = path.join(dataDir, 'ecosphere-backend.sqlite');
  const objectDir = path.join(root, 'object-store');
  fs.mkdirSync(dataDir, { recursive: true });

  const storage = new LocalObjectStorageAdapter(objectDir);
  const db = new BackendDatabase({ dbPath, storageDir: dataDir });
  try {
    db.db.exec('CREATE TABLE snapshot_probe (id TEXT PRIMARY KEY, payload TEXT NOT NULL)');
    db.db.prepare('INSERT INTO snapshot_probe (id, payload) VALUES (?, ?)').run('probe-1', 'persistent-value');
    const artifactDir = db.satelliteArtifactsDir;
    fs.mkdirSync(artifactDir, { recursive: true });
    fs.writeFileSync(path.join(artifactDir, 'satellite-scene.bin'), Buffer.from([1, 2, 3, 4]));
    const f20ExportsDir = path.join(dataDir, 'f20-exports');
    fs.mkdirSync(f20ExportsDir, { recursive: true });
    fs.writeFileSync(path.join(f20ExportsDir, 'blueprint-report.pdf'), Buffer.from('%PDF-1.7 test artifact'));
    const persistence = new SqliteSnapshotPersistence(db, storage, {
      objectKey: 'system/sqlite/test-backend.sqlite',
      maxSnapshotBytes: 10 * 1024 * 1024,
    });

    await persistence.initialize();
    const first = persistence.getStatus();
    assert.equal(first.available, true);
    assert.equal(first.flushCount, 1);
    assert.equal(first.backend, 'local');
    assert.equal(first.sizeBytes > 0, true);
    assert.equal(first.sha256?.length, 64);
  } finally {
    db.close();
  }

  // Simulate a Render restart: discard the ephemeral local database before boot.
  fs.rmSync(dbPath, { force: true });
  fs.rmSync(`${dbPath}-wal`, { force: true });
  fs.rmSync(`${dbPath}-shm`, { force: true });
  fs.rmSync(path.join(dataDir, 'satellite-artifacts', 'satellite-scene.bin'), { force: true });
  fs.rmSync(path.join(dataDir, 'f20-exports', 'blueprint-report.pdf'), { force: true });

  const archiveBytes = await storage.getObject('system/artifacts/ecosphere-artifacts.tar.gz');
  const archivePath = path.join(root, 'pre-restore-artifacts.tar.gz');
  fs.writeFileSync(archivePath, archiveBytes);
  const archiveListing = execFileSync('tar', ['--list', '--gzip', '--file', archivePath], { encoding: 'utf8' });
  assert.match(archiveListing, /satellite-artifacts\/satellite-scene\.bin/);
  assert.match(archiveListing, /f20-exports\/blueprint-report\.pdf/);

  const restored = await restoreSqliteSnapshotBeforeOpen(
    dbPath,
    storage,
    'system/sqlite/test-backend.sqlite',
  );
  assert.equal(restored.restored, true);
  assert.equal(restored.sha256?.length, 64);

  const restartedDb = new BackendDatabase({ dbPath, storageDir: dataDir });
  try {
    const restoredPersistence = new SqliteSnapshotPersistence(restartedDb, storage);
    await restoredPersistence.initialize();
    const row = restartedDb.db.prepare('SELECT payload FROM snapshot_probe WHERE id = ?').get('probe-1') as { payload: string } | undefined;
    assert.equal(row?.payload, 'persistent-value');
    assert.equal(restartedDb.checkHealth().integrityOk, true);
    assert.deepEqual(fs.readFileSync(path.join(restartedDb.satelliteArtifactsDir, 'satellite-scene.bin')), Buffer.from([1, 2, 3, 4]));
    assert.deepEqual(fs.readFileSync(path.join(dataDir, 'f20-exports', 'blueprint-report.pdf')), Buffer.from('%PDF-1.7 test artifact'));
    assert.equal(restoredPersistence.getStatus().artifactArchiveAvailable, true);
  } finally {
    restartedDb.close();
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('SQLite snapshot serializes concurrent flushes and keeps the last acknowledged state', async () => {
  const root = createTempRoot();
  const dataDir = path.join(root, 'data');
  const dbPath = path.join(dataDir, 'ecosphere-backend.sqlite');
  const storage = new LocalObjectStorageAdapter(path.join(root, 'objects'));
  const db = new BackendDatabase({ dbPath, storageDir: dataDir });
  try {
    db.db.exec('CREATE TABLE snapshot_queue_probe (id INTEGER PRIMARY KEY, value TEXT NOT NULL)');
    const persistence = new SqliteSnapshotPersistence(db, storage, {
      objectKey: 'system/sqlite/queued.sqlite',
      maxSnapshotBytes: 10 * 1024 * 1024,
    });
    await persistence.initialize();

    db.db.prepare('INSERT INTO snapshot_queue_probe (value) VALUES (?)').run('one');
    const first = persistence.flush();
    db.db.prepare('INSERT INTO snapshot_queue_probe (value) VALUES (?)').run('two');
    const second = persistence.flush();
    await Promise.all([first, second]);

    const status = persistence.getStatus();
    assert.ok(status.flushCount >= 2 && status.flushCount <= 3, 'Concurrent flushes must upload all changes without unnecessary duplicate snapshots.');
    const remote = await storage.getObject('system/sqlite/queued.sqlite');
    const restoredPath = path.join(root, 'restored.sqlite');
    fs.writeFileSync(restoredPath, remote);
    const verify = new (await import('node:sqlite')).DatabaseSync(restoredPath, { readOnly: true });
    try {
      const row = verify.prepare('SELECT COUNT(*) AS n FROM snapshot_queue_probe').get() as { n: number };
      assert.equal(Number(row.n), 2);
    } finally {
      verify.close();
    }
  } finally {
    db.close();
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('artifact-only filesystem changes trigger a new durable archive', async () => {
  const root = createTempRoot();
  const dataDir = path.join(root, 'data');
  const dbPath = path.join(dataDir, 'ecosphere-backend.sqlite');
  const storage = new LocalObjectStorageAdapter(path.join(root, 'objects'));
  const db = new BackendDatabase({ dbPath, storageDir: dataDir });
  const persistence = new SqliteSnapshotPersistence(db, storage, {
    objectKey: 'system/sqlite/artifact-only.sqlite',
    maxSnapshotBytes: 10 * 1024 * 1024,
    maxArtifactArchiveBytes: 10 * 1024 * 1024,
  });
  try {
    await persistence.initialize();
    const flushCountBefore = persistence.getStatus().flushCount;
    fs.writeFileSync(path.join(db.satelliteArtifactsDir, 'background-result.bin'), Buffer.from([9, 8, 7, 6]));
    assert.equal(persistence.getStatus().artifactChangesPending, true);

    const status = await persistence.flush();
    assert.equal(status.flushCount, flushCountBefore + 1);
    assert.equal(status.artifactChangesPending, false);

    const archiveBytes = await storage.getObject('system/artifacts/ecosphere-artifacts.tar.gz');
    const archivePath = path.join(root, 'artifact-only.tar.gz');
    fs.writeFileSync(archivePath, archiveBytes);
    const listing = execFileSync('tar', ['--list', '--gzip', '--file', archivePath], { encoding: 'utf8' });
    assert.match(listing, /satellite-artifacts\/background-result\.bin/);
  } finally {
    db.close();
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('SQLite snapshot restore fails closed on corrupted remote bytes', async () => {
  const storage = {
    backend: 'neon' as const,
    bucketName: 'ecosphere-artifacts',
    async putObject() { throw new Error('not used'); },
    async getObject() { return Buffer.from('not a sqlite file'); },
    async headObject() {
      return {
        backend: 'neon' as const,
        bucketName: 'ecosphere-artifacts',
        objectKey: 'system/sqlite/corrupt.sqlite',
        privacyClass: 'private' as const,
        contentType: 'application/vnd.sqlite3',
        sizeBytes: 18,
        sha256: 'a'.repeat(64),
        uploadedAt: new Date().toISOString(),
        metadata: {},
      };
    },
    async deleteObject() { return false; },
    async getSignedReadUrl() { return null; },
  };
  const root = createTempRoot();
  const dbPath = path.join(root, 'db.sqlite');
  try {
    await assert.rejects(
      () => restoreSqliteSnapshotBeforeOpen(dbPath, storage, 'system/sqlite/corrupt.sqlite'),
      /SQLITE_SNAPSHOT_INVALID/,
    );
    assert.equal(fs.existsSync(dbPath), false);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});


test('mutating API responses wait for durable snapshot upload', async () => {
  const root = createTempRoot();
  const dataDir = path.join(root, 'data');
  const dbPath = path.join(dataDir, 'ecosphere-backend.sqlite');
  const storage = new LocalObjectStorageAdapter(path.join(root, 'objects'));
  const db = new BackendDatabase({ dbPath, storageDir: dataDir });
  const persistence = new SqliteSnapshotPersistence(db, storage, {
    objectKey: 'system/sqlite/http-barrier.sqlite',
    maxSnapshotBytes: 10 * 1024 * 1024,
  });
  await persistence.initialize();
  db.db.exec('CREATE TABLE snapshot_probe_http (id INTEGER PRIMARY KEY, value TEXT NOT NULL)');

  const app = express();
  app.use(express.json());
  app.use('/api', createSqliteSnapshotWriteBarrier(persistence));
  app.post('/api/write', (_req, res) => {
    db.db.prepare('INSERT INTO snapshot_probe_http (value) VALUES (?)').run('acknowledged');
    res.status(201).json({ ok: true });
  });
  const server = createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Test HTTP server did not bind a TCP port.');
  try {
    const response = await fetch(`http://127.0.0.1:${address.port}/api/write`, { method: 'POST' });
    assert.equal(response.status, 201);
    assert.equal((await response.json() as { ok: boolean }).ok, true);

    const remote = await storage.getObject('system/sqlite/http-barrier.sqlite');
    const restoredPath = path.join(root, 'acknowledged.sqlite');
    fs.writeFileSync(restoredPath, remote);
    const verification = new DatabaseSync(restoredPath, { readOnly: true });
    try {
      const row = verification.prepare('SELECT COUNT(*) AS n FROM snapshot_probe_http').get() as { n: number };
      assert.equal(Number(row.n), 1, 'Acknowledged write must already exist in durable snapshot');
    } finally {
      verification.close();
    }
  } finally {
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    db.close();
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('mutating API responses return 503 when durable snapshot upload fails', async () => {
  const root = createTempRoot();
  const dataDir = path.join(root, 'data');
  const dbPath = path.join(dataDir, 'ecosphere-backend.sqlite');
  const baseStorage = new LocalObjectStorageAdapter(path.join(root, 'objects'));
  const failingStorage: ObjectStorageAdapter = {
    backend: 'neon',
    bucketName: 'ecosphere-artifacts',
    putObject: async () => { throw new Error('simulated storage outage'); },
    getObject: (key) => baseStorage.getObject(key),
    headObject: (key) => baseStorage.headObject(key),
    deleteObject: (key) => baseStorage.deleteObject(key),
    getSignedReadUrl: (key, ttl) => baseStorage.getSignedReadUrl(key, ttl),
  };
  const db = new BackendDatabase({ dbPath, storageDir: dataDir });
  db.db.exec('CREATE TABLE snapshot_failure_probe (id INTEGER PRIMARY KEY, value TEXT NOT NULL)');
  const persistence = new SqliteSnapshotPersistence(db, failingStorage, {
    objectKey: 'system/sqlite/failing.sqlite',
    maxSnapshotBytes: 10 * 1024 * 1024,
  });

  const app = express();
  app.use(express.json());
  app.use('/api', createSqliteSnapshotWriteBarrier(persistence));
  app.post('/api/write', (_req, res) => {
    db.db.prepare('INSERT INTO snapshot_failure_probe (value) VALUES (?)').run('not-acknowledged');
    res.status(201).json({ ok: true });
  });

  const server = createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Test HTTP server did not bind a TCP port.');
  try {
    const response = await fetch(`http://127.0.0.1:${address.port}/api/write`, { method: 'POST' });
    assert.equal(response.status, 503);
    const body = await response.json() as { ok: boolean; error: { code: string } };
    assert.equal(body.ok, false);
    assert.equal(body.error.code, 'DURABLE_PERSISTENCE_FAILED');
  } finally {
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    db.close();
    fs.rmSync(root, { recursive: true, force: true });
  }
});
