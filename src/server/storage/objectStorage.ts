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

export type StorageBackendType = 'local' | 'gcs' | 'neon';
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
  checkHealth?(): Promise<boolean>;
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


export interface NeonObjectStorageOptions {
  bucketName: string;
  endpoint?: string;
  region?: string;
  accessKeyId?: string;
  secretAccessKey?: string;
  fetchImpl?: (input: string, init?: RequestInit) => Promise<Response>;
}

function awsEncode(value: string): string {
  return encodeURIComponent(value).replace(/[!'()*]/g, (character) =>
    '%' + character.charCodeAt(0).toString(16).toUpperCase(),
  );
}

function hmacSha256(key: Buffer | string, value: string): Buffer {
  return crypto.createHmac('sha256', key).update(value, 'utf8').digest();
}

function deriveS3SigningKey(secret: string, dateStamp: string, region: string): Buffer {
  const dateKey = hmacSha256('AWS4' + secret, dateStamp);
  const regionKey = hmacSha256(dateKey, region);
  const serviceKey = hmacSha256(regionKey, 's3');
  return hmacSha256(serviceKey, 'aws4_request');
}

function normalizeAwsHeader(value: string): string {
  return value.trim().replace(/\s+/g, ' ');
}

function sha256Hex(value: Buffer | string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

/**
 * Neon S3-compatible object storage adapter. Uses the AWS SigV4 protocol with
 * branch-scoped Neon credentials and path-style addressing; no extra SDK is required.
 */
export class NeonObjectStorageAdapter implements ObjectStorageAdapter {
  readonly backend: StorageBackendType = 'neon';
  readonly bucketName: string;
  private readonly endpoint: URL;
  private readonly region: string;
  private readonly accessKeyId: string;
  private readonly secretAccessKey: string;
  private readonly fetchImpl: (input: string, init?: RequestInit) => Promise<Response>;

  constructor(options: NeonObjectStorageOptions) {
    const bucketName = options.bucketName?.trim();
    const endpoint = options.endpoint ?? process.env.AWS_ENDPOINT_URL_S3 ?? '';
    const region = options.region ?? process.env.AWS_REGION ?? '';
    const accessKeyId = options.accessKeyId ?? process.env.AWS_ACCESS_KEY_ID ?? '';
    const secretAccessKey = options.secretAccessKey ?? process.env.AWS_SECRET_ACCESS_KEY ?? '';
    if (!bucketName || !/^[a-z0-9][a-z0-9-]{1,62}[a-z0-9]$/.test(bucketName)) {
      throw new Error('NEON_STORAGE_CONFIGURATION_ERROR: NEON_STORAGE_BUCKET must be a valid bucket name.');
    }
    if (!endpoint || !region || !accessKeyId || !secretAccessKey) {
      throw new Error('NEON_STORAGE_CONFIGURATION_ERROR: AWS_ENDPOINT_URL_S3, AWS_REGION, AWS_ACCESS_KEY_ID, and AWS_SECRET_ACCESS_KEY are required.');
    }
    let parsed: URL;
    try {
      parsed = new URL(endpoint);
    } catch {
      throw new Error('NEON_STORAGE_CONFIGURATION_ERROR: AWS_ENDPOINT_URL_S3 must be an absolute HTTPS URL.');
    }
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.search || parsed.hash || parsed.pathname !== '/') {
      throw new Error('NEON_STORAGE_CONFIGURATION_ERROR: AWS_ENDPOINT_URL_S3 must be a clean HTTPS origin.');
    }
    this.bucketName = bucketName;
    this.endpoint = parsed;
    this.region = region;
    this.accessKeyId = accessKeyId;
    this.secretAccessKey = secretAccessKey;
    this.fetchImpl = options.fetchImpl ?? ((input, init) => fetch(input, init));
  }

  private objectPath(rawKey: string, bucketRoot = false): string {
    if (bucketRoot) return '/' + awsEncode(this.bucketName);
    const key = sanitizeObjectKey(rawKey);
    return '/' + awsEncode(this.bucketName) + '/' + key.split('/').map(awsEncode).join('/');
  }

  private async signedRequest(input: {
    method: 'PUT' | 'GET' | 'HEAD' | 'DELETE';
    key: string;
    body?: Buffer;
    contentType?: string;
    metadata?: Record<string, string>;
    cacheControl?: string;
    bucketRoot?: boolean;
  }): Promise<Response> {
    const pathname = this.objectPath(input.key, input.bucketRoot);
    const now = new Date();
    const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
    const dateStamp = amzDate.slice(0, 8);
    const body = input.body;
    const payloadHash = body ? sha256Hex(body) : sha256Hex(Buffer.alloc(0));
    const headers: Record<string, string> = {
      'x-amz-date': amzDate,
      'x-amz-content-sha256': payloadHash,
    };
    if (input.contentType) headers['content-type'] = input.contentType;
    if (input.cacheControl) headers['cache-control'] = input.cacheControl;
    for (const [key, value] of Object.entries(input.metadata ?? {})) {
      const safeKey = key.toLowerCase().replace(/[^a-z0-9-]/g, '-');
      const safeValue = String(value).replace(/[\r\n]/g, ' ').slice(0, 1024);
      headers['x-amz-meta-' + safeKey] = safeValue;
    }
    const signingHeaders: Record<string, string> = { ...headers, host: this.endpoint.host };
    const signedHeaderNames = Object.keys(signingHeaders).sort();
    const canonicalHeaders = signedHeaderNames
      .map((name) => name + ':' + normalizeAwsHeader(signingHeaders[name]) + '\n')
      .join('');
    const signedHeaders = signedHeaderNames.join(';');
    const canonicalRequest = [
      input.method,
      pathname,
      '',
      canonicalHeaders,
      signedHeaders,
      payloadHash,
    ].join('\n');
    const scope = dateStamp + '/' + this.region + '/s3/aws4_request';
    const stringToSign = [
      'AWS4-HMAC-SHA256',
      amzDate,
      scope,
      sha256Hex(Buffer.from(canonicalRequest, 'utf8')),
    ].join('\n');
    const signature = hmacSha256(deriveS3SigningKey(this.secretAccessKey, dateStamp, this.region), stringToSign).toString('hex');
    const authorization =
      'AWS4-HMAC-SHA256 Credential=' + this.accessKeyId + '/' + scope +
      ', SignedHeaders=' + signedHeaders + ', Signature=' + signature;
    const requestHeaders: Record<string, string> = { ...headers, authorization };
    const response = await this.fetchImpl(this.endpoint.origin + pathname, {
      method: input.method,
      headers: requestHeaders,
      ...(body ? { body: body as unknown as BodyInit } : {}),
    });
    if (!response.ok && response.status !== 404) {
      throw new Error('NEON_OBJECT_STORAGE_ERROR: S3 request failed with HTTP ' + response.status + '.');
    }
    return response;
  }

  async putObject(input: PutObjectInput): Promise<StoredObjectInfo> {
    const maxBytes = input.maxBytes ?? DEFAULT_MAX_OBJECT_BYTES;
    if (input.body.length > maxBytes) {
      throw new Error('OBJECT_TOO_LARGE: Size ' + input.body.length + ' exceeds limit ' + maxBytes + '.');
    }
    const magic = validateMagicBytes(input.contentType, input.body);
    if (!magic.ok) throw new Error('OBJECT_CONTENT_INVALID: ' + magic.reason);
    const key = sanitizeObjectKey(input.key);
    const sha256 = computeSha256(input.body);
    const privacyClass = input.privacyClass ?? 'private';
    const uploadedAt = new Date().toISOString();
    const metadata = {
      ...(input.metadata ?? {}),
      ecosphereSha256: sha256,
      ecospherePrivacyClass: privacyClass,
      ecosphereUploadedAt: uploadedAt,
    };
    await this.signedRequest({
      method: 'PUT',
      key,
      body: input.body,
      contentType: input.contentType,
      metadata,
      cacheControl: privacyClass === 'public_derivative' ? 'private, no-store, max-age=0' : 'private, no-store, max-age=0',
    });
    return {
      backend: 'neon',
      bucketName: this.bucketName,
      objectKey: key,
      privacyClass,
      contentType: input.contentType,
      sizeBytes: input.body.length,
      sha256,
      uploadedAt,
      metadata,
    };
  }

  async getObject(rawKey: string): Promise<Buffer> {
    const key = sanitizeObjectKey(rawKey);
    const response = await this.signedRequest({ method: 'GET', key });
    if (response.status === 404) throw new Error('OBJECT_NOT_FOUND: ' + key);
    return Buffer.from(await response.arrayBuffer());
  }

  async headObject(rawKey: string): Promise<StoredObjectInfo | null> {
    const key = sanitizeObjectKey(rawKey);
    const response = await this.signedRequest({ method: 'HEAD', key });
    if (response.status === 404) return null;
    const metadata: Record<string, string> = {};
    response.headers.forEach((value, name) => {
      if (name.startsWith('x-amz-meta-')) metadata[name.slice('x-amz-meta-'.length)] = value;
    });
    return {
      backend: 'neon',
      bucketName: this.bucketName,
      objectKey: key,
      privacyClass: metadata.ecospheresha256 && metadata.ecosphereprivacyclass === 'public_derivative' ? 'public_derivative' : 'private',
      contentType: response.headers.get('content-type') ?? 'application/octet-stream',
      sizeBytes: Number(response.headers.get('content-length') ?? 0),
      sha256: metadata.ecospheresha256 ?? '',
      uploadedAt: metadata.ecosphereuploadedat ?? response.headers.get('last-modified') ?? new Date().toISOString(),
      metadata,
    };
  }

  async deleteObject(rawKey: string): Promise<boolean> {
    const key = sanitizeObjectKey(rawKey);
    const response = await this.signedRequest({ method: 'DELETE', key });
    return response.status !== 404;
  }

  async checkHealth(): Promise<boolean> {
    try {
      // S3 HeadBucket verifies the actual bucket exists and this credential can reach it.
      // Unlike HEAD on a missing object, a 404 here fails closed for a missing bucket.
      const response = await this.signedRequest({ method: 'HEAD', key: '', bucketRoot: true });
      return response.ok;
    } catch {
      return false;
    }
  }

  async getSignedReadUrl(rawKey: string, expiresInSeconds = 300): Promise<string> {
    const key = sanitizeObjectKey(rawKey);
    const boundedTtl = Math.max(30, Math.min(3600, Math.round(expiresInSeconds)));
    const now = new Date();
    const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
    const dateStamp = amzDate.slice(0, 8);
    const scope = dateStamp + '/' + this.region + '/s3/aws4_request';
    const params: Array<[string, string]> = [
      ['X-Amz-Algorithm', 'AWS4-HMAC-SHA256'],
      ['X-Amz-Credential', this.accessKeyId + '/' + scope],
      ['X-Amz-Date', amzDate],
      ['X-Amz-Expires', String(boundedTtl)],
      ['X-Amz-SignedHeaders', 'host'],
    ];
    const canonicalQuery = params
      .map(([name, value]) => [awsEncode(name), awsEncode(value)] as const)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([name, value]) => name + '=' + value)
      .join('&');
    const pathname = this.objectPath(key);
    const canonicalRequest = [
      'GET',
      pathname,
      canonicalQuery,
      'host:' + this.endpoint.host + '\n',
      'host',
      'UNSIGNED-PAYLOAD',
    ].join('\n');
    const stringToSign = [
      'AWS4-HMAC-SHA256',
      amzDate,
      scope,
      sha256Hex(Buffer.from(canonicalRequest, 'utf8')),
    ].join('\n');
    const signature = hmacSha256(deriveS3SigningKey(this.secretAccessKey, dateStamp, this.region), stringToSign).toString('hex');
    return this.endpoint.origin + pathname + '?' + canonicalQuery + '&X-Amz-Signature=' + signature;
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

  if (rawBackend === 'neon') {
    return new NeonObjectStorageAdapter({
      bucketName: options?.bucketName ?? process.env.NEON_STORAGE_BUCKET ?? '',
      endpoint: process.env.AWS_ENDPOINT_URL_S3,
      region: process.env.AWS_REGION,
      accessKeyId: process.env.AWS_ACCESS_KEY_ID,
      secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY,
    });
  }

  if (rawBackend !== 'local') {
    throw new Error(`STORAGE_BACKEND_INVALID: Unsupported STORAGE_BACKEND "${rawBackend}". Use "local", "gcs", or "neon".`);
  }

  const dataDir =
    options?.localRootDir ??
    path.join(path.resolve(process.cwd(), process.env.ECOSPHERE_DATA_DIR || '.ecosphere-data'), 'object-storage');
  return new LocalObjectStorageAdapter(dataDir);
}
