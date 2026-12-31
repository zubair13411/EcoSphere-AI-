import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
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
}

export interface SqliteSnapshotPersistenceOptions {
  objectKey?: string;
  maxSnapshotBytes?: number;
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
    if (!Number.isFinite(this.maxSnapshotBytes) || this.maxSnapshotBytes < 1024) {
      throw new Error('SQLITE_SNAPSHOT_CONFIGURATION_ERROR: SQLITE_SNAPSHOT_MAX_BYTES must be at least 1024 bytes.');
    }
  }

  async initialize(): Promise<void> {
    const existing = await this.storage.headObject(this.objectKey);
    if (existing) {
      this.lastSha256 = existing.sha256 || null;
      this.lastSizeBytes = existing.sizeBytes;
      this.lastUploadedAt = existing.uploadedAt;
      this.lastError = null;
      return;
    }
    await this.flush();
  }

  async flush(): Promise<SqliteSnapshotStatus> {
    const operation = this.flushTail.catch(() => undefined).then(() => this.performFlush());
    this.flushTail = operation.then(() => undefined, () => undefined);
    return await operation;
  }

  private async performFlush(): Promise<SqliteSnapshotStatus> {
    if (this.db.dbPath === ':memory:') {
      throw new Error('SQLITE_SNAPSHOT_UNAVAILABLE: In-memory databases cannot be snapshotted for durable production use.');
    }

    const backupPath = path.join(os.tmpdir(), `ecosphere-snapshot-${crypto.randomUUID()}.sqlite`);
    try {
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
        },
      });
      if (stored.sha256 !== sha256 || stored.sizeBytes !== bytes.byteLength) {
        throw new Error('SQLITE_SNAPSHOT_INVALID: Uploaded object manifest does not match local backup.');
      }

      this.lastSha256 = sha256;
      this.lastSizeBytes = bytes.byteLength;
      this.lastUploadedAt = stored.uploadedAt;
      this.lastError = null;
      this.flushCount += 1;
      return this.getStatus();
    } catch (error) {
      this.lastError = error instanceof Error ? error.message : String(error);
      throw error;
    } finally {
      if (fs.existsSync(backupPath)) fs.rmSync(backupPath, { force: true });
    }
  }

  async checkHealth(): Promise<boolean> {
    try {
      if (this.storage.checkHealth && !(await this.storage.checkHealth())) return false;
      const existing = await this.storage.headObject(this.objectKey);
      if (!existing) return false;
      if (!existing.sha256 || existing.sha256 !== this.lastSha256) {
        this.lastSha256 = existing.sha256 || null;
        this.lastSizeBytes = existing.sizeBytes;
        this.lastUploadedAt = existing.uploadedAt;
      }
      return this.lastSha256 !== null;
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
