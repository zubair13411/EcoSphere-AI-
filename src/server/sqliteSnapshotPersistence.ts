import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import type { RequestHandler } from 'express';
import type { BackendDatabase } from './db';
import { computeSha256, type ObjectStorageAdapter } from './storage/objectStorage';

export const DEFAULT_SQLITE_SNAPSHOT_KEY = 'system/sqlite/ecosphere-backend.sqlite';

export interface SqliteSnapshotRestoreResult {
  restored: boolean;
  objectKey: string;
  sha256: string | null;
  sizeBytes: number;
  restoredAt: string | null;
}

export interface SqliteSnapshotStatus {
  enabled: boolean;
  available: boolean;
  backend: string;
  bucketName: string | null;
  objectKey: string;
  sha256: string | null;
  sizeBytes: number;
  lastUploadedAt: string | null;
  lastError: string | null;
  flushCount: number;
  artifactArchiveAvailable: boolean;
  artifactArchiveSha256: string | null;
  artifactArchiveSizeBytes: number;
  lastSnapshotChangeSequence: number;
  pendingChangeCount: number;
  schemaFingerprint: string | null;
  schemaDriftPending: boolean;
  artifactChangesPending: boolean;
}

export interface SqliteSnapshotPersistenceOptions {
  objectKey?: string;
  maxSnapshotBytes?: number;
  maxArtifactArchiveBytes?: number;
}

function assertSqliteHeader(bytes: Buffer): void {
  const header = bytes.subarray(0, 16).toString('binary');
  if (header !== 'SQLite format 3\0') {
    throw new Error('SQLITE_SNAPSHOT_INVALID: Remote object is not a SQLite 3 database.');
  }
}

function verifySqliteFile(filePath: string): void {
  const verification = new DatabaseSync(filePath, { readOnly: true });
  try {
    const row = verification.prepare('PRAGMA integrity_check;').get() as Record<string, unknown> | undefined;
    const result = row ? String(Object.values(row)[0] ?? '').toLowerCase() : '';
    if (result !== 'ok') {
      throw new Error('SQLITE_SNAPSHOT_INVALID: SQLite integrity_check did not return ok.');
    }
  } finally {
    verification.close();
  }
}

/**
 * Restores the last acknowledged SQLite snapshot before BackendDatabase opens the
 * file. A missing snapshot is a first-run condition; corrupt or inaccessible remote
 * snapshots fail closed instead of silently starting with an empty database.
 */
export async function restoreSqliteSnapshotBeforeOpen(
  dbPath: string,
  storage: ObjectStorageAdapter,
  objectKey = DEFAULT_SQLITE_SNAPSHOT_KEY,
): Promise<SqliteSnapshotRestoreResult> {
  if (dbPath === ':memory:') {
    return { restored: false, objectKey, sha256: null, sizeBytes: 0, restoredAt: null };
  }

  const remote = await storage.headObject(objectKey);
  if (!remote) {
    return { restored: false, objectKey, sha256: null, sizeBytes: 0, restoredAt: null };
  }

  const bytes = await storage.getObject(objectKey);
  if (remote.sizeBytes > 0 && bytes.byteLength !== remote.sizeBytes) {
    throw new Error('SQLITE_SNAPSHOT_INVALID: Remote snapshot byte length does not match its object manifest.');
  }
  assertSqliteHeader(bytes);
  const sha256 = computeSha256(bytes);
  if (!remote.sha256 || sha256 !== remote.sha256) {
    throw new Error('SQLITE_SNAPSHOT_INVALID: Remote snapshot SHA-256 checksum mismatch.');
  }

  const resolvedPath = path.resolve(dbPath);
  fs.mkdirSync(path.dirname(resolvedPath), { recursive: true });
  const stagingPath = path.join(path.dirname(resolvedPath), `.ecosphere-restore-${crypto.randomUUID()}.sqlite`);
  const previousPath = `${resolvedPath}.pre-restore-${crypto.randomUUID()}`;

  try {
    fs.writeFileSync(stagingPath, bytes, { mode: 0o600 });
    verifySqliteFile(stagingPath);

    // The application database must not be open while this function runs.
    if (fs.existsSync(`${resolvedPath}-wal`)) fs.rmSync(`${resolvedPath}-wal`, { force: true });
    if (fs.existsSync(`${resolvedPath}-shm`)) fs.rmSync(`${resolvedPath}-shm`, { force: true });
    if (fs.existsSync(resolvedPath)) fs.renameSync(resolvedPath, previousPath);
    fs.renameSync(stagingPath, resolvedPath);
    if (fs.existsSync(previousPath)) fs.rmSync(previousPath, { force: true });
  } catch (error) {
    if (fs.existsSync(stagingPath)) fs.rmSync(stagingPath, { force: true });
    if (!fs.existsSync(resolvedPath) && fs.existsSync(previousPath)) {
      fs.renameSync(previousPath, resolvedPath);
    }
    throw error;
  }

  return {
    restored: true,
    objectKey,
    sha256,
    sizeBytes: bytes.byteLength,
    restoredAt: new Date().toISOString(),
  };
}

/**
 * Neon object-storage snapshot compatibility for the existing synchronous SQLite
 * repositories. Each state-changing API response waits until an integrity-checked
 * database snapshot is uploaded. PostgreSQL remains a separate relational store
 * for the async repositories; this class does not claim a full SQL cutover.
 */
export class SqliteSnapshotPersistence {
  private readonly objectKey: string;
  private readonly maxSnapshotBytes: number;
  private readonly maxArtifactArchiveBytes: number;
  private readonly artifactArchiveKey: string;
  private readonly artifactDirectories: Array<{ name: string; directory: string }>;
  private artifactArchiveSha256: string | null = null;
  private artifactArchiveSizeBytes = 0;
  private lastSnapshotChangeSequence = -1;
  private lastSchemaFingerprint: string | null = null;
  private lastArtifactFingerprint: string | null = null;
  private flushTail: Promise<void> = Promise.resolve();
  private lastSha256: string | null = null;
  private lastSizeBytes = 0;
  private lastUploadedAt: string | null = null;
  private lastError: string | null = null;
  private flushCount = 0;

  constructor(
    private readonly db: BackendDatabase,
    private readonly storage: ObjectStorageAdapter,
    options: SqliteSnapshotPersistenceOptions = {},
  ) {
    this.objectKey = options.objectKey ?? process.env.NEON_SQLITE_SNAPSHOT_KEY ?? DEFAULT_SQLITE_SNAPSHOT_KEY;
    this.maxSnapshotBytes = options.maxSnapshotBytes ?? Number(process.env.SQLITE_SNAPSHOT_MAX_BYTES || 268435456);
    this.maxArtifactArchiveBytes = options.maxArtifactArchiveBytes ?? Number(process.env.SQLITE_ARTIFACT_ARCHIVE_MAX_BYTES || 268435456);
    this.artifactArchiveKey = 'system/artifacts/ecosphere-artifacts.tar.gz';
    this.artifactDirectories = [
      { name: 'evidence-objects', directory: db.evidenceDir },
      { name: 'satellite-artifacts', directory: db.satelliteArtifactsDir },
      { name: 'hydrology-artifacts', directory: db.hydrologyArtifactsDir },
      { name: 'science-artifacts', directory: db.scienceArtifactsDir },
      { name: 'digital-twin-artifacts', directory: db.digitalTwinArtifactsDir },
      { name: 'impact-artifacts', directory: db.impactArtifactsDir },
      { name: 'ledger-artifacts', directory: db.ledgerArtifactsDir },
      { name: 'ledger-checkpoints', directory: db.ledgerCheckpointsDir },
      { name: 'soil-artifacts', directory: db.soilArtifactsDir },
      { name: 'f20-exports', directory: path.join(db.storageDir, 'f20-exports') },
    ];
    if (!Number.isFinite(this.maxSnapshotBytes) || this.maxSnapshotBytes < 1024) {
      throw new Error('SQLITE_SNAPSHOT_CONFIGURATION_ERROR: SQLITE_SNAPSHOT_MAX_BYTES must be at least 1024 bytes.');
    }
    if (!Number.isFinite(this.maxArtifactArchiveBytes) || this.maxArtifactArchiveBytes < 1024) {
      throw new Error('SQLITE_SNAPSHOT_CONFIGURATION_ERROR: SQLITE_ARTIFACT_ARCHIVE_MAX_BYTES must be at least 1024 bytes.');
    }
    for (const entry of this.artifactDirectories) {
      fs.mkdirSync(entry.directory, { recursive: true });
    }
  }

  private installMutationTriggers(): void {
    this.db.db.exec(`
      CREATE TABLE IF NOT EXISTS _ecosphere_snapshot_changes (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        table_name TEXT NOT NULL,
        operation TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      )
    `);

    const rows = this.db.db.prepare(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name <> '_ecosphere_snapshot_changes' ORDER BY name",
    ).all() as Array<{ name: string }>;

    for (const row of rows) {
      const tableName = row.name;
      const safeName = tableName.replace(/[^a-zA-Z0-9_]/g, '_');
      const suffix = crypto.createHash('sha256').update(tableName).digest('hex').slice(0, 12);
      const literalName = tableName.replace(/'/g, "''");
      const quotedName = `"${tableName.replace(/"/g, '""')}"`;
      for (const [operation, event] of [['insert', 'INSERT'], ['update', 'UPDATE'], ['delete', 'DELETE']] as const) {
        const triggerName = `__ecosphere_snapshot_${safeName}_${suffix}_${operation}`;
        this.db.db.exec(`
          CREATE TRIGGER IF NOT EXISTS "${triggerName}"
          AFTER ${event} ON ${quotedName}
          BEGIN
            INSERT INTO _ecosphere_snapshot_changes (table_name, operation)
            VALUES ('${literalName}', '${event}');
          END
        `);
      }
    }
  }

  private getSchemaFingerprint(): string {
    const rows = this.db.db.prepare(
      "SELECT type, name, tbl_name, sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY type, name",
    ).all() as Array<{ type: string; name: string; tbl_name: string; sql: string | null }>;
    return computeSha256(Buffer.from(JSON.stringify(rows), 'utf8'));
  }
  private getArtifactFingerprint(): string {
    const entries: string[] = [];
    const visit = (current: string, relative: string) => {
      for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
        const full = path.join(current, entry.name);
        const childRelative = path.join(relative, entry.name).split(path.sep).join('/');
        const stat = fs.lstatSync(full);
        if (stat.isSymbolicLink()) {
          throw new Error('SQLITE_ARTIFACT_ARCHIVE_UNSAFE: Symbolic links are not allowed in durable artifact directories.');
        }
        if (stat.isDirectory()) {
          entries.push('D|' + childRelative);
          visit(full, childRelative);
        } else if (stat.isFile()) {
          entries.push('F|' + childRelative + '|' + stat.size + '|' + stat.mtimeMs);
        } else {
          throw new Error('SQLITE_ARTIFACT_ARCHIVE_UNSAFE: Only regular files and directories may be snapshotted.');
        }
      }
    };
    for (const directory of this.artifactDirectories) {
      if (fs.existsSync(directory.directory)) visit(directory.directory, directory.name);
    }
    entries.sort();
    return computeSha256(Buffer.from(entries.join('\n'), 'utf8'));
  }
  private getCurrentChangeSequence(): number {
    const row = this.db.db.prepare(
      'SELECT COALESCE(MAX(id), 0) AS seq FROM _ecosphere_snapshot_changes',
    ).get() as { seq: number | string };
    return Number(row.seq ?? 0);
  }

  private getPendingChangeCount(): number {
    const row = this.db.db.prepare(
      'SELECT COUNT(*) AS n FROM _ecosphere_snapshot_changes WHERE id > ?',
    ).get(this.lastSnapshotChangeSequence) as { n: number | string };
    return Number(row.n ?? 0);
  }

  async initialize(): Promise<void> {
    this.installMutationTriggers();
    const [existing, existingArtifacts] = await Promise.all([
      this.storage.headObject(this.objectKey),
      this.storage.headObject(this.artifactArchiveKey),
    ]);
    if (existing) {
      if (!existingArtifacts) {
        throw new Error('SQLITE_ARTIFACT_ARCHIVE_MISSING: Refusing startup because the database snapshot has no matching durable artifact archive.');
      }
      this.lastSha256 = existing.sha256 || null;
      this.lastSizeBytes = existing.sizeBytes;
      this.lastUploadedAt = existing.uploadedAt;
      const sequenceValue = existing.metadata.snapshotchangeseq ?? existing.metadata.snapshotChangeSeq ?? '-1';
      this.lastSnapshotChangeSequence = Number.isFinite(Number(sequenceValue)) ? Number(sequenceValue) : -1;
      this.lastSchemaFingerprint = existing.metadata.snapshotschemafingerprint ?? null;
      this.lastArtifactFingerprint = existing.metadata.snapshotartifactfingerprint ?? null;
      this.lastError = null;
      await this.restoreArtifactArchive();
      if (
        this.getCurrentChangeSequence() > this.lastSnapshotChangeSequence ||
        this.getSchemaFingerprint() !== this.lastSchemaFingerprint ||
        this.getArtifactFingerprint() !== this.lastArtifactFingerprint
      ) {
        await this.flush();
      }
      return;
    }
    // Recovery from a partial first snapshot: preserve the archive if its upload
    // succeeded but the corresponding database snapshot did not.
    if (existingArtifacts) {
      await this.restoreArtifactArchive();
    }
    await this.flush();
  }

  async flush(): Promise<SqliteSnapshotStatus> {
    const operation = this.flushTail.catch(() => undefined).then(() => this.performFlush());
    this.flushTail = operation.then(() => undefined, () => undefined);
    return await operation;
  }

  private createArtifactArchive(targetPath: string): { sha256: string; sizeBytes: number } {
    const existingDirectories = this.artifactDirectories.filter((entry) => fs.existsSync(entry.directory));
    for (const entry of existingDirectories) this.assertNoSymlinks(entry.directory);
    const args = [
      '--create',
      '--gzip',
      '--file',
      targetPath,
      '--directory',
      path.resolve(this.db.storageDir),
      '--sort=name',
      '--mtime=@0',
      '--owner=0',
      '--group=0',
      '--numeric-owner',
      '--no-recursion',
      ...existingDirectories.map((entry) => entry.name),
    ];
    // --no-recursion prevents the intended tree from being archived; omit it so
    // tar includes the verified directory contents recursively.
    const filteredArgs = args.filter((arg) => arg !== '--no-recursion');
    execFileSync('tar', filteredArgs, { stdio: 'pipe' });
    const bytes = fs.readFileSync(targetPath);
    if (bytes.byteLength > this.maxArtifactArchiveBytes) {
      throw new Error(`SQLITE_ARTIFACT_ARCHIVE_TOO_LARGE: ${bytes.byteLength} bytes exceeds configured maximum ${this.maxArtifactArchiveBytes}.`);
    }
    return { sha256: computeSha256(bytes), sizeBytes: bytes.byteLength };
  }

  private assertNoSymlinks(root: string): void {
    const visit = (directory: string) => {
      for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
        const full = path.join(directory, entry.name);
        const stat = fs.lstatSync(full);
        if (stat.isSymbolicLink()) {
          throw new Error('SQLITE_ARTIFACT_ARCHIVE_UNSAFE: Symbolic links are not allowed in durable artifact directories.');
        }
        if (stat.isDirectory()) visit(full);
        else if (!stat.isFile()) {
          throw new Error('SQLITE_ARTIFACT_ARCHIVE_UNSAFE: Only regular files and directories may be snapshotted.');
        }
      }
    };
    if (fs.existsSync(root)) visit(root);
  }

  private async restoreArtifactArchive(): Promise<void> {
    const objectInfo = await this.storage.headObject(this.artifactArchiveKey);
    if (!objectInfo) {
      throw new Error('SQLITE_ARTIFACT_ARCHIVE_MISSING: Database snapshot exists but durable artifact archive is missing.');
    }
    const bytes = await this.storage.getObject(this.artifactArchiveKey);
    if (objectInfo.sizeBytes > 0 && bytes.byteLength !== objectInfo.sizeBytes) {
      throw new Error('SQLITE_ARTIFACT_ARCHIVE_INVALID: Byte length does not match object manifest.');
    }
    const sha256 = computeSha256(bytes);
    if (!objectInfo.sha256 || objectInfo.sha256 !== sha256) {
      throw new Error('SQLITE_ARTIFACT_ARCHIVE_INVALID: SHA-256 checksum mismatch.');
    }

    const archivePath = path.join(os.tmpdir(), `ecosphere-artifacts-restore-${crypto.randomUUID()}.tar.gz`);
    try {
      fs.writeFileSync(archivePath, bytes, { mode: 0o600 });
      const allowedRoots = new Set(this.artifactDirectories.map((entry) => entry.name));
      const listing = execFileSync('tar', ['--list', '--gzip', '--file', archivePath], { encoding: 'utf8' });
      for (const rawName of listing.split('\n').filter(Boolean)) {
        const name = rawName.replace(/\\/g, '/');
        const segments = name.split('/').filter(Boolean);
        if (
          name.startsWith('/') ||
          segments.includes('..') ||
          segments.includes('.') ||
          !allowedRoots.has(segments[0] ?? '')
        ) {
          throw new Error('SQLITE_ARTIFACT_ARCHIVE_UNSAFE: Archive contains an unsafe or unexpected path.');
        }
      }
      for (const entry of this.artifactDirectories) fs.mkdirSync(entry.directory, { recursive: true });
      execFileSync('tar', ['--extract', '--gzip', '--file', archivePath, '--directory', path.resolve(this.db.storageDir), '--no-same-owner', '--no-same-permissions'], { stdio: 'pipe' });
      this.artifactArchiveSha256 = sha256;
      this.artifactArchiveSizeBytes = bytes.byteLength;
    } finally {
      if (fs.existsSync(archivePath)) fs.rmSync(archivePath, { force: true });
    }
  }

  private async performFlush(): Promise<SqliteSnapshotStatus> {
    if (this.db.dbPath === ':memory:') {
      throw new Error('SQLITE_SNAPSHOT_UNAVAILABLE: In-memory databases cannot be snapshotted for durable production use.');
    }

    this.installMutationTriggers();
    const snapshotChangeSequence = this.getCurrentChangeSequence();
    const schemaFingerprint = this.getSchemaFingerprint();
    const artifactFingerprint = this.getArtifactFingerprint();
    if (
      snapshotChangeSequence <= this.lastSnapshotChangeSequence &&
      schemaFingerprint === this.lastSchemaFingerprint &&
      artifactFingerprint === this.lastArtifactFingerprint &&
      this.lastSha256 &&
      this.artifactArchiveSha256
    ) {
      return this.getStatus();
    }

    const backupPath = path.join(os.tmpdir(), `ecosphere-snapshot-${crypto.randomUUID()}.sqlite`);
    const artifactArchivePath = path.join(os.tmpdir(), `ecosphere-artifacts-${crypto.randomUUID()}.tar.gz`);
    try {
      const artifactArchive = this.createArtifactArchive(artifactArchivePath);
      const archivedArtifactFingerprint = this.getArtifactFingerprint();
      if (archivedArtifactFingerprint !== artifactFingerprint) {
        throw new Error('SQLITE_ARTIFACT_ARCHIVE_RACE: An artifact changed while its archive was being created. Retry the snapshot.');
      }
      const artifactBytes = fs.readFileSync(artifactArchivePath);
      const artifactObject = await this.storage.putObject({
        key: this.artifactArchiveKey,
        body: artifactBytes,
        contentType: 'application/gzip',
        privacyClass: 'private',
        maxBytes: this.maxArtifactArchiveBytes,
        metadata: {
          source: 'ecosphere-backend-artifacts',
          sha256: artifactArchive.sha256,
          sizeBytes: String(artifactArchive.sizeBytes),
          snapshotchangeseq: String(snapshotChangeSequence),
          snapshotschemafingerprint: schemaFingerprint,
          snapshotartifactfingerprint: artifactFingerprint,
        },
      });
      if (artifactObject.sha256 !== artifactArchive.sha256 || artifactObject.sizeBytes !== artifactArchive.sizeBytes) {
        throw new Error('SQLITE_ARTIFACT_ARCHIVE_INVALID: Uploaded artifact archive manifest mismatch.');
      }
      this.artifactArchiveSha256 = artifactArchive.sha256;
      this.artifactArchiveSizeBytes = artifactArchive.sizeBytes;

      const backup = this.db.createHotBackup(backupPath);
      if (!backup.integrityOk) {
        throw new Error('SQLITE_SNAPSHOT_INVALID: Local SQLite backup failed integrity_check.');
      }
      if (backup.sizeBytes > this.maxSnapshotBytes) {
        throw new Error(`SQLITE_SNAPSHOT_TOO_LARGE: ${backup.sizeBytes} bytes exceeds configured maximum ${this.maxSnapshotBytes}.`);
      }

      const bytes = fs.readFileSync(backupPath);
      const sha256 = computeSha256(bytes);
      if (sha256 !== backup.sha256) {
        throw new Error('SQLITE_SNAPSHOT_INVALID: Local backup checksum changed before upload.');
      }

      const stored = await this.storage.putObject({
        key: this.objectKey,
        body: bytes,
        contentType: 'application/vnd.sqlite3',
        privacyClass: 'private',
        maxBytes: this.maxSnapshotBytes,
        metadata: {
          source: 'ecosphere-backend-sqlite',
          sha256,
          sizeBytes: String(bytes.byteLength),
          createdAt: new Date().toISOString(),
          snapshotchangeseq: String(snapshotChangeSequence),
        },
      });
      if (stored.sha256 !== sha256 || stored.sizeBytes !== bytes.byteLength) {
        throw new Error('SQLITE_SNAPSHOT_INVALID: Uploaded object manifest does not match local backup.');
      }

      this.lastSha256 = sha256;
      this.lastSizeBytes = bytes.byteLength;
      this.lastUploadedAt = stored.uploadedAt;
      this.lastSnapshotChangeSequence = snapshotChangeSequence;
      this.lastSchemaFingerprint = schemaFingerprint;
      this.lastArtifactFingerprint = artifactFingerprint;
      this.lastError = null;
      this.flushCount += 1;
      // Keep the mutation journal bounded. AUTOINCREMENT preserves the high-water
      // mark even after these acknowledged journal rows are compacted.
      this.db.db.prepare('DELETE FROM _ecosphere_snapshot_changes WHERE id <= ?').run(snapshotChangeSequence);
      return this.getStatus();
    } catch (error) {
      this.lastError = error instanceof Error ? error.message : String(error);
      throw error;
    } finally {
      if (fs.existsSync(backupPath)) fs.rmSync(backupPath, { force: true });
      if (fs.existsSync(artifactArchivePath)) fs.rmSync(artifactArchivePath, { force: true });
    }
  }

  async checkHealth(): Promise<boolean> {
    try {
      if (this.storage.checkHealth && !(await this.storage.checkHealth())) return false;
      const [existing, artifacts] = await Promise.all([
        this.storage.headObject(this.objectKey),
        this.storage.headObject(this.artifactArchiveKey),
      ]);
      if (!existing || !artifacts) return false;
      if (!existing.sha256 || existing.sha256 !== this.lastSha256) {
        this.lastError = 'SQLITE_SNAPSHOT_REMOTE_DIVERGENCE: Remote snapshot checksum changed unexpectedly.';
        return false;
      }
      if (!artifacts.sha256 || artifacts.sha256 !== this.artifactArchiveSha256) {
        this.lastError = 'SQLITE_ARTIFACT_ARCHIVE_DIVERGENCE: Remote artifact archive checksum changed unexpectedly.';
        return false;
      }
      this.lastSizeBytes = existing.sizeBytes;
      this.lastUploadedAt = existing.uploadedAt;
      this.artifactArchiveSizeBytes = artifacts.sizeBytes;

      const noPendingRows = this.getPendingChangeCount() === 0;
      const schemaMatches = this.getSchemaFingerprint() === this.lastSchemaFingerprint;
      const artifactsMatch = this.getArtifactFingerprint() === this.lastArtifactFingerprint;
      return Boolean(this.lastSha256 && this.artifactArchiveSha256 && noPendingRows && schemaMatches && artifactsMatch);
    } catch (error) {
      this.lastError = error instanceof Error ? error.message : String(error);
      return false;
    }
  }

  getStatus(): SqliteSnapshotStatus {
    return {
      enabled: true,
      available: Boolean(this.lastSha256),
      backend: this.storage.backend,
      bucketName: this.storage.bucketName,
      objectKey: this.objectKey,
      sha256: this.lastSha256,
      sizeBytes: this.lastSizeBytes,
      lastUploadedAt: this.lastUploadedAt,
      lastError: this.lastError,
      flushCount: this.flushCount,
      artifactArchiveAvailable: Boolean(this.artifactArchiveSha256),
      artifactArchiveSha256: this.artifactArchiveSha256,
      artifactArchiveSizeBytes: this.artifactArchiveSizeBytes,
      lastSnapshotChangeSequence: this.lastSnapshotChangeSequence,
      pendingChangeCount: this.getPendingChangeCount(),
      schemaFingerprint: this.lastSchemaFingerprint,
      schemaDriftPending: this.getSchemaFingerprint() !== this.lastSchemaFingerprint,
      artifactChangesPending: this.getArtifactFingerprint() !== this.lastArtifactFingerprint,
    };
  }
}


/**
 * Holds a mutating HTTP response until the matching SQLite snapshot is durably
 * uploaded. If the remote write fails, the client receives 503 rather than a
 * success acknowledgment for a write that cannot be recovered after restart.
 */
export function createSqliteSnapshotWriteBarrier(
  persistence: SqliteSnapshotPersistence,
): RequestHandler {
  return (req, res, next) => {
    if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method.toUpperCase())) {
      next();
      return;
    }

    const response = res as unknown as {
      end: (...args: any[]) => any;
      statusCode: number;
      removeHeader: (name: string) => void;
      setHeader: (name: string, value: string) => void;
    };
    const originalEnd = response.end.bind(res);
    let ending = false;

    response.end = (...args: any[]) => {
      if (ending) return res;
      ending = true;
      void persistence.flush()
        .then(() => originalEnd(...args))
        .catch((error: unknown) => {
          console.error(JSON.stringify({
            event: 'sqlite_snapshot_flush_failed',
            method: req.method,
            path: req.path,
            message: error instanceof Error ? error.message : 'Unknown snapshot persistence error',
          }));
          response.statusCode = 503;
          response.removeHeader('Content-Length');
          response.removeHeader('ETag');
          response.setHeader('Content-Type', 'application/json; charset=utf-8');
          originalEnd(JSON.stringify({
            ok: false,
            error: {
              code: 'DURABLE_PERSISTENCE_FAILED',
              message: 'The write could not be confirmed in durable storage. Please retry safely.',
            },
          }));
        });
      return res;
    };
    next();
  };
}
