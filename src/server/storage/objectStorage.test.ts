/**
 * EcoSphere AI — Object Storage Abstraction & File Migration Tests
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  computeSha256,
  GcsObjectStorageAdapter,
  LocalObjectStorageAdapter,
  resolveObjectStorageAdapter,
  sanitizeObjectKey,
  validateMagicBytes,
  type GcsBucketLike,
} from './objectStorage';
import { runLocalFilesMigration } from '../../../scripts/migrate-files-to-gcs';

function createFakeGcsBucket(name: string): GcsBucketLike {
  const store = new Map<string, { data: Buffer; metadata: Record<string, unknown> }>();
  return {
    name,
    file(key: string) {
      return {
        async save(data, options) {
          store.set(key, {
            data: Buffer.from(data),
            metadata: {
              contentType: options?.contentType ?? 'application/octet-stream',
              size: data.length,
              metadata: options?.metadata?.metadata ?? {},
              updated: new Date().toISOString(),
            },
          });
        },
        async download() {
          const entry = store.get(key);
          if (!entry) throw new Error(`Not found: ${key}`);
          return [Buffer.from(entry.data)];
        },
        async exists() {
          return [store.has(key)];
        },
        async getMetadata() {
          const entry = store.get(key);
          if (!entry) throw new Error(`Not found: ${key}`);
          return [entry.metadata];
        },
        async delete() {
          store.delete(key);
        },
        async getSignedUrl(options) {
          assert.equal(options.version, 'v4');
          assert.equal(options.action, 'read');
          return [`https://storage.googleapis.com/${name}/${encodeURI(key)}?X-Goog-Expires=300`];
        },
      };
    },
  };
}

test('sanitizeObjectKey and validateMagicBytes enforce upload safety', () => {
  assert.equal(sanitizeObjectKey('evidence/user-1/report.pdf'), 'evidence/user-1/report.pdf');
  assert.throws(() => sanitizeObjectKey('../secret.txt'));
  assert.throws(() => sanitizeObjectKey('/etc/passwd'));
  assert.throws(() => sanitizeObjectKey('evidence\\..\\secret.txt'));
  assert.throws(() => sanitizeObjectKey('evidence/bad\0name.pdf'));

  const validPdf = Buffer.from('%PDF-1.7\nEcoSphere');
  assert.equal(validateMagicBytes('application/pdf', validPdf).ok, true);
  assert.equal(validateMagicBytes('application/pdf', Buffer.from('not-a-pdf')).ok, false);
  assert.equal(
    validateMagicBytes('application/octet-stream', Buffer.from([0x7f, 0x45, 0x4c, 0x46])).ok,
    false,
  );
  assert.equal(validateMagicBytes('text/plain', Buffer.alloc(0)).ok, false);
});

test('LocalObjectStorageAdapter handles upload, head, download, delete, size limit, and traversal block', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ecosphere-local-store-'));
  try {
    const adapter = new LocalObjectStorageAdapter(tmpDir);
    const payload = Buffer.from('%PDF-1.7\nEvidence Payload');
    const info = await adapter.putObject({
      key: 'evidence/u1/doc.pdf',
      body: payload,
      contentType: 'application/pdf',
      privacyClass: 'private',
      metadata: { reportId: 'rep-1' },
    });

    assert.equal(info.backend, 'local');
    assert.equal(info.sha256, computeSha256(payload));
    assert.equal(info.sizeBytes, payload.length);

    const downloaded = await adapter.getObject('evidence/u1/doc.pdf');
    assert.deepEqual(downloaded, payload);

    const head = await adapter.headObject('evidence/u1/doc.pdf');
    assert.equal(head?.sha256, info.sha256);

    assert.equal(await adapter.getSignedReadUrl('evidence/u1/doc.pdf'), null);

    await assert.rejects(() => adapter.getObject('../outside.txt'));
    await assert.rejects(() =>
      adapter.putObject({
        key: 'evidence/u1/huge.txt',
        body: Buffer.alloc(200),
        contentType: 'text/plain',
        maxBytes: 100,
      }),
    );

    assert.equal(await adapter.deleteObject('evidence/u1/doc.pdf'), true);
    assert.equal(await adapter.headObject('evidence/u1/doc.pdf'), null);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('GcsObjectStorageAdapter enforces bucket config (no silent local fallback) and supports signed URLs', async () => {
  assert.throws(
    () => resolveObjectStorageAdapter({ backend: 'gcs', bucketName: '' }),
    /GCS_BUCKET_NAME/,
  );
  assert.throws(
    () => resolveObjectStorageAdapter({ backend: 's3_invalid' }),
    /STORAGE_BACKEND_INVALID/,
  );

  const bucket = createFakeGcsBucket('ecosphere-test-bucket');
  const gcs = new GcsObjectStorageAdapter({
    bucketName: 'ecosphere-test-bucket',
    bucketClient: bucket,
  });

  const body = Buffer.from(JSON.stringify({ site: 'delta', value: 12.3 }));
  const saved = await gcs.putObject({
    key: 'impact-artifacts/run-1/summary.json',
    body,
    contentType: 'application/json',
    privacyClass: 'private',
  });
  assert.equal(saved.backend, 'gcs');
  assert.equal(saved.bucketName, 'ecosphere-test-bucket');
  assert.equal(saved.sha256, computeSha256(body));

  const fetched = await gcs.getObject('impact-artifacts/run-1/summary.json');
  assert.deepEqual(fetched, body);

  const signedUrl = await gcs.getSignedReadUrl('impact-artifacts/run-1/summary.json', 120);
  assert.ok(signedUrl.startsWith('https://storage.googleapis.com/ecosphere-test-bucket/'));

  assert.equal(await gcs.deleteObject('impact-artifacts/run-1/summary.json'), true);
  assert.equal(await gcs.headObject('impact-artifacts/run-1/summary.json'), null);
});

test('runLocalFilesMigration runs idempotent upload and dry-run against .ecosphere-data', async () => {
  const realDryRun = await runLocalFilesMigration({
    dataDir: path.resolve(process.cwd(), '.ecosphere-data'),
    dryRun: true,
  });
  assert.equal(realDryRun.ok, true);
  assert.equal(realDryRun.dryRun, true);
  assert.equal(realDryRun.uploadedFiles, 0);

  const tmpData = fs.mkdtempSync(path.join(os.tmpdir(), 'ecosphere-mig-src-'));
  try {
    const evDir = path.join(tmpData, 'evidence-objects');
    fs.mkdirSync(evDir, { recursive: true });
    fs.writeFileSync(path.join(evDir, 'sample.txt'), 'ecosphere artifact evidence');

    const bucket = createFakeGcsBucket('ecosphere-mig-bucket');
    const adapter = new GcsObjectStorageAdapter({
      bucketName: 'ecosphere-mig-bucket',
      bucketClient: bucket,
    });

    const first = await runLocalFilesMigration({
      dataDir: tmpData,
      adapter,
      subdirs: ['evidence-objects'],
    });
    assert.equal(first.ok, true);
    assert.equal(first.uploadedFiles, 1);
    assert.equal(first.skippedFiles, 0);
    assert.ok(fs.existsSync(path.join(evDir, 'sample.txt')), 'Source file must never be deleted');

    const second = await runLocalFilesMigration({
      dataDir: tmpData,
      adapter,
      subdirs: ['evidence-objects'],
    });
    assert.equal(second.ok, true);
    assert.equal(second.uploadedFiles, 0);
    assert.equal(second.skippedFiles, 1);
  } finally {
    fs.rmSync(tmpData, { recursive: true, force: true });
  }
});
