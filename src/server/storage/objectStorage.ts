/**
 * EcoSphere AI — Durable Object Storage Abstraction (Local Dev & Google Cloud Storage)
 *
 * Design rules:
 * - Private objects by default; access granted via authenticated streaming or short-lived V4 signed URLs.
 * - Strict object key sanitization and path.resolve + path.sep confinement for local storage.
 * - Zero silent fallback to local filesystem when GCS is explicitly requested (STORAGE_BACKEND=gcs).
 * - SHA-256 integrity checksums and content-type/magic-byte verification helpers.
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Storage } from '@google-cloud/storage';

export type StorageBackendType = 'local' | 'gcs';
export type ObjectPrivacyClass = 'private' | 'public_derivative';

export interface PutObjectInput {
  key: string;
  body: Buffer;
  contentType: string;
  privacyClass?: ObjectPrivacyClass;
  maxBytes?: number;
  metadata?: Record<string, string>;
}

export interface StoredObjectInfo {
  backend: StorageBackendType;
  bucketName: string | null;
  objectKey: string;
  privacyClass: ObjectPrivacyClass;
  contentType: string;
  sizeBytes: number;
  sha256: string;
  uploadedAt: string;
  metadata: Record<string, string>;
}

export interface ObjectStorageAdapter {
  readonly backend: StorageBackendType;
  readonly bucketName: string | null;
  putObject(input: PutObjectInput): Promise<StoredObjectInfo>;
  getObject(key: string): Promise<Buffer>;
  headObject(key: string): Promise<StoredObjectInfo | null>;
  deleteObject(key: string): Promise<boolean>;
  getSignedReadUrl(key: string, expiresInSeconds?: number): Promise<string | null>;
}

/** Minimal bucket/file contract used by GcsObjectStorageAdapter so tests can inject a fake client. */
export interface GcsFileLike {
  save(
    data: Buffer,
    options?: {
      contentType?: string;
      resumable?: boolean;
      metadata?: { metadata?: Record<string, string>; contentType?: string; cacheControl?: string };
      validation?: string | boolean;
    },
  ): Promise<void>;
  download(): Promise<[Buffer]>;
  exists(): Promise<[boolean]>;
  getMetadata(): Promise<[Record<string, unknown>]>;
  delete(options?: { ignoreNotFound?: boolean }): Promise<unknown>;
  getSignedUrl(options: {
    version: 'v4';
    action: 'read';
    expires: number;
    responseDisposition?: string;
  }): Promise<[string]>;
}

export interface GcsBucketLike {
  name: string;
  file(key: string): GcsFileLike;
}

export const DEFAULT_MAX_OBJECT_BYTES = 25 * 1024 * 1024; // 25 MiB

export function computeSha256(buf: Buffer): string {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

/**
 * Validates and normalizes an object storage key, blocking traversal, null bytes,
 * backslashes, leading slashes, and control characters.
 */
export function sanitizeObjectKey(rawKey: string): string {
  if (typeof rawKey !== 'string') {
    throw new Error('OBJECT_KEY_INVALID: Object key must be a string.');
  }
  const key = rawKey.trim();
  if (!key) {
    throw new Error('OBJECT_KEY_INVALID: Object key cannot be empty.');
  }
  if (key.includes('\0') || key.includes('\\') || /[\x00-\x1f\x7f]/.test(key)) {
    throw new Error('OBJECT_KEY_INVALID: Object key contains forbidden characters.');
  }
  if (key.startsWith('/') || /^[a-zA-Z]:/.test(key)) {
    throw new Error('OBJECT_KEY_INVALID: Absolute paths are not allowed as object keys.');
  }
  const segments = key.split('/');
  for (const seg of segments) {
    if (!seg || seg === '.' || seg === '..') {
      throw new Error(`OBJECT_KEY_INVALID: Unsafe path segment "${seg}" in object key.`);
    }
  }
  return segments.join('/');
}

/**
 * Lightweight magic-byte check to catch disguised executable uploads or mismatched binary formats.
 */
export function validateMagicBytes(contentType: string, buf: Buffer): { ok: boolean; reason?: string } {
  const mime = (contentType || '').toLowerCase().split(';')[0].trim();
  if (buf.length === 0) {
    return { ok: false, reason: 'Empty file buffer is not permitted.' };
  }

  // Block common executable headers regardless of claimed MIME type
  const isElf = buf.length >= 4 && buf[0] === 0x7f && buf[1] === 0x45 && buf[2] === 0x4c && buf[3] === 0x46;
  const isPe = buf.length >= 2 && buf[0] === 0x4d && buf[1] === 0x5a;
  if (isElf || isPe) {
    return { ok: false, reason: 'Executable binary signatures are prohibited.' };
  }

  if (mime === 'application/pdf') {
    if (buf.length < 4 || buf.subarray(0, 4).toString('ascii') !== '%PDF') {
      return { ok: false, reason: 'File content does not match PDF signature (%PDF).' };
    }
  } else if (mime === 'image/png') {
    const pngSig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    if (buf.length < 8 || !buf.subarray(0, 8).equals(pngSig)) {
      return { ok: false, reason: 'File content does not match PNG signature.' };
    }
  } else if (mime === 'image/jpeg') {
    if (buf.length < 3 || buf[0] !== 0xff || buf[1] !== 0xd8 || buf[2] !== 0xff) {
      return { ok: false, reason: 'File content does not match JPEG signature.' };
    }
  } else if (mime === 'application/zip') {
    if (buf.length < 4 || buf[0] !== 0x50 || buf[1] !== 0x4b) {
      return { ok: false, reason: 'File content does not match ZIP signature.' };
    }
  } else if (mime === 'image/tiff' || mime === 'image/geotiff') {
    const isLe = buf.length >= 4 && buf[0] === 0x49 && buf[1] === 0x49 && buf[2] === 0x2a && buf[3] === 0x00;
    const isBe = buf.length >= 4 && buf[0] === 0x4d && buf[1] === 0x4d && buf[2] === 0x00 && buf[3] === 0x2a;
    if (!isLe && !isBe) {
      return { ok: false, reason: 'File content does not match TIFF/GeoTIFF signature.' };
    }
  }

  return { ok: true };
}

export class LocalObjectStorageAdapter implements ObjectStorageAdapter {
  readonly backend: StorageBackendType = 'local';
  readonly bucketName: string | null = null;
  readonly rootDir: string;

  constructor(baseDir: string) {
    this.rootDir = path.resolve(baseDir);
    fs.mkdirSync(this.rootDir, { recursive: true });
  }

  private resolveSafePath(rawKey: string): { key: string; fullPath: string; metaPath: string } {
    const key = sanitizeObjectKey(rawKey);
    const fullPath = path.resolve(this.rootDir, key);
    if (!fullPath.startsWith(this.rootDir + path.sep)) {
      throw new Error('OBJECT_KEY_TRAVERSAL_BLOCKED: Resolved path escapes storage root.');
    }
    const metaPath = `${fullPath}.meta.json`;
    if (!metaPath.startsWith(this.rootDir + path.sep)) {
      throw new Error('OBJECT_KEY_TRAVERSAL_BLOCKED: Metadata path escapes storage root.');
    }
    return { key, fullPath, metaPath };
  }

  async putObject(input: PutObjectInput): Promise<StoredObjectInfo> {
    const maxBytes = input.maxBytes ?? DEFAULT_MAX_OBJECT_BYTES;
    if (input.body.length > maxBytes) {
      throw new Error(`OBJECT_TOO_LARGE: Size ${input.body.length} exceeds limit ${maxBytes}.`);
    }
    const magic = validateMagicBytes(input.contentType, input.body);
    if (!magic.ok) {
      throw new Error(`OBJECT_CONTENT_INVALID: ${magic.reason}`);
    }

    const { key, fullPath, metaPath } = this.resolveSafePath(input.key);
    fs.mkdirSync(path.dirname(fullPath), { recursive: true });
    fs.writeFileSync(fullPath, input.body);

    const info: StoredObjectInfo = {
      backend: 'local',
      bucketName: null,
      objectKey: key,
      privacyClass: input.privacyClass ?? 'private',
      contentType: input.contentType,
      sizeBytes: input.body.length,
      sha256: computeSha256(input.body),
      uploadedAt: new Date().toISOString(),
      metadata: { ...(input.metadata ?? {}) },
    };
    fs.writeFileSync(metaPath, JSON.stringify(info, null, 2), 'utf8');
    return info;
  }

  async getObject(rawKey: string): Promise<Buffer> {
    const { fullPath } = this.resolveSafePath(rawKey);
    if (!fs.existsSync(fullPath)) {
      throw new Error(`OBJECT_NOT_FOUND: ${rawKey}`);
    }
    return fs.readFileSync(fullPath);
  }

  async headObject(rawKey: string): Promise<StoredObjectInfo | null> {
    const { key, fullPath, metaPath } = this.resolveSafePath(rawKey);
    if (!fs.existsSync(fullPath)) return null;
    if (fs.existsSync(metaPath)) {
      return JSON.parse(fs.readFileSync(metaPath, 'utf8')) as StoredObjectInfo;
    }
    const buf = fs.readFileSync(fullPath);
    const stat = fs.statSync(fullPath);
    return {
      backend: 'local',
      bucketName: null,
      objectKey: key,
      privacyClass: 'private',
      contentType: 'application/octet-stream',
      sizeBytes: stat.size,
      sha256: computeSha256(buf),
      uploadedAt: stat.mtime.toISOString(),
      metadata: {},
    };
  }

  async deleteObject(rawKey: string): Promise<boolean> {
    const { fullPath, metaPath } = this.resolveSafePath(rawKey);
    if (!fs.existsSync(fullPath)) return false;
    fs.unlinkSync(fullPath);
    if (fs.existsSync(metaPath)) fs.unlinkSync(metaPath);
    return true;
  }

  async getSignedReadUrl(_key: string, _expiresInSeconds = 300): Promise<string | null> {
    // Local dev adapter serves objects exclusively through authenticated backend streaming routes.
    return null;
  }
}

export class GcsObjectStorageAdapter implements ObjectStorageAdapter {
  readonly backend: StorageBackendType = 'gcs';
  readonly bucketName: string;
  private readonly bucket: GcsBucketLike;

  constructor(options: { bucketName: string; projectId?: string; bucketClient?: GcsBucketLike }) {
    const cleanBucket = options.bucketName?.trim();
    if (!cleanBucket || cleanBucket.startsWith('MY_')) {
      throw new Error('GCS_CONFIGURATION_ERROR: GCS_BUCKET_NAME is required for GCS storage backend.');
    }
    this.bucketName = cleanBucket;
    if (options.bucketClient) {
      this.bucket = options.bucketClient;
    } else {
      const storage = new Storage(options.projectId ? { projectId: options.projectId } : undefined);
      this.bucket = storage.bucket(cleanBucket) as unknown as GcsBucketLike;
    }
  }

  async putObject(input: PutObjectInput): Promise<StoredObjectInfo> {
    const maxBytes = input.maxBytes ?? DEFAULT_MAX_OBJECT_BYTES;
    if (input.body.length > maxBytes) {
      throw new Error(`OBJECT_TOO_LARGE: Size ${input.body.length} exceeds limit ${maxBytes}.`);
    }
    const magic = validateMagicBytes(input.contentType, input.body);
    if (!magic.ok) {
      throw new Error(`OBJECT_CONTENT_INVALID: ${magic.reason}`);
    }

    const key = sanitizeObjectKey(input.key);
    const sha256 = computeSha256(input.body);
    const privacyClass = input.privacyClass ?? 'private';
    const uploadedAt = new Date().toISOString();
    const customMeta: Record<string, string> = {
      ...(input.metadata ?? {}),
      ecosphereSha256: sha256,
      ecospherePrivacyClass: privacyClass,
      ecosphereUploadedAt: uploadedAt,
    };

    const file = this.bucket.file(key);
    await file.save(input.body, {
      contentType: input.contentType,
      resumable: input.body.length > 5 * 1024 * 1024,
      metadata: {
        contentType: input.contentType,
        cacheControl:
          privacyClass === 'public_derivative'
            ? 'public, max-age=3600'
            : 'private, no-store, max-age=0',
        metadata: customMeta,
      },
    });

    return {
      backend: 'gcs',
      bucketName: this.bucketName,
      objectKey: key,
      privacyClass,
      contentType: input.contentType,
      sizeBytes: input.body.length,
      sha256,
      uploadedAt,
      metadata: customMeta,
    };
  }

  async getObject(rawKey: string): Promise<Buffer> {
    const key = sanitizeObjectKey(rawKey);
    const [buf] = await this.bucket.file(key).download();
    return buf;
  }

  async headObject(rawKey: string): Promise<StoredObjectInfo | null> {
    const key = sanitizeObjectKey(rawKey);
    const file = this.bucket.file(key);
    const [exists] = await file.exists();
    if (!exists) return null;
    const [meta] = await file.getMetadata();
    const nested = (meta.metadata ?? {}) as Record<string, string>;
    return {
      backend: 'gcs',
      bucketName: this.bucketName,
      objectKey: key,
      privacyClass:
        nested.ecospherePrivacyClass === 'public_derivative' ? 'public_derivative' : 'private',
      contentType: String(meta.contentType ?? 'application/octet-stream'),
      sizeBytes: Number(meta.size ?? 0),
      sha256: String(nested.ecosphereSha256 ?? ''),
      uploadedAt: String(nested.ecosphereUploadedAt ?? meta.updated ?? new Date().toISOString()),
      metadata: nested,
    };
  }

  async deleteObject(rawKey: string): Promise<boolean> {
    const key = sanitizeObjectKey(rawKey);
    const file = this.bucket.file(key);
    const [exists] = await file.exists();
    if (!exists) return false;
    await file.delete({ ignoreNotFound: true });
    return true;
  }

  async getSignedReadUrl(rawKey: string, expiresInSeconds = 300): Promise<string> {
    const key = sanitizeObjectKey(rawKey);
    const boundedTtl = Math.max(30, Math.min(3600, Math.round(expiresInSeconds)));
    const [url] = await this.bucket.file(key).getSignedUrl({
      version: 'v4',
      action: 'read',
      expires: Date.now() + boundedTtl * 1000,
    });
    return url;
  }
}

export function resolveObjectStorageAdapter(options?: {
  backend?: string;
  bucketName?: string;
  localRootDir?: string;
  projectId?: string;
}): ObjectStorageAdapter {
  const rawBackend = (options?.backend ?? process.env.STORAGE_BACKEND ?? 'local')
    .trim()
    .toLowerCase();

  if (rawBackend === 'gcs') {
    const bucketName = options?.bucketName ?? process.env.GCS_BUCKET_NAME ?? '';
    return new GcsObjectStorageAdapter({
      bucketName,
      projectId: options?.projectId ?? process.env.GOOGLE_CLOUD_PROJECT ?? undefined,
    });
  }

  if (rawBackend !== 'local') {
    throw new Error(`STORAGE_BACKEND_INVALID: Unsupported STORAGE_BACKEND "${rawBackend}". Use "local" or "gcs".`);
  }

  const dataDir =
    options?.localRootDir ??
    path.join(path.resolve(process.cwd(), process.env.ECOSPHERE_DATA_DIR || '.ecosphere-data'), 'object-storage');
  return new LocalObjectStorageAdapter(dataDir);
}
