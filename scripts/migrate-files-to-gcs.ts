/**
 * EcoSphere AI — Durable File Migration Utility (Local Artifacts -> Google Cloud Storage)
 *
 * Scans EcoSphere durable local artifact directories, computes SHA-256 checksums,
 * supports --dry-run, skips unchanged objects idempotently, writes a JSON manifest,
 * and NEVER deletes or mutates source files.
 */

import fs from 'node:fs';
import path from 'node:path';
import {
  computeSha256,
  GcsObjectStorageAdapter,
  sanitizeObjectKey,
  type ObjectStorageAdapter,
} from '../src/server/storage/objectStorage';

export const DEFAULT_ARTIFACT_DIRS = [
  'evidence-objects',
  'satellite-artifacts',
  'hydrology-artifacts',
  'science-artifacts',
  'digital-twin-artifacts',
  'impact-artifacts',
  'ledger-artifacts',
  'ledger-checkpoints',
  'soil-artifacts',
  'f19-evidence-objects',
  'f20-exports',
];

export interface FileMigrationItem {
  objectKey: string;
  localPath: string;
  sizeBytes: number;
  sha256: string;
  status: 'planned' | 'uploaded' | 'skipped_matching' | 'failed';
  error?: string;
}

export interface FileMigrationReport {
  ok: boolean;
  dryRun: boolean;
  dataDir: string;
  targetBackend: string;
  targetBucket: string | null;
  startedAt: string;
  completedAt: string;
  scannedFiles: number;
  uploadedFiles: number;
  skippedFiles: number;
  failedFiles: number;
  totalBytes: number;
  items: FileMigrationItem[];
}

function guessContentType(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  const map: Record<string, string> = {
    '.pdf': 'application/pdf',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.json': 'application/json',
    '.geojson': 'application/geo+json',
    '.csv': 'text/csv',
    '.txt': 'text/plain',
    '.tif': 'image/tiff',
    '.tiff': 'image/tiff',
    '.zip': 'application/zip',
    '.inp': 'text/plain',
    '.rpt': 'text/plain',
  };
  return map[ext] ?? 'application/octet-stream';
}

function walkFiles(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkFiles(full));
    } else if (entry.isFile() && !entry.name.endsWith('.meta.json')) {
      results.push(full);
    }
  }
  return results;
}

export async function runLocalFilesMigration(opts: {
  dataDir: string;
  adapter?: ObjectStorageAdapter | null;
  dryRun?: boolean;
  subdirs?: string[];
}): Promise<FileMigrationReport> {
  const startedAt = new Date().toISOString();
  const resolvedRoot = path.resolve(opts.dataDir);
  const subdirs = opts.subdirs ?? DEFAULT_ARTIFACT_DIRS;
  const dryRun = Boolean(opts.dryRun);

  const items: FileMigrationItem[] = [];
  let uploadedFiles = 0;
  let skippedFiles = 0;
  let failedFiles = 0;
  let totalBytes = 0;

  for (const subdir of subdirs) {
    const absSubdir = path.resolve(resolvedRoot, subdir);
    if (!absSubdir.startsWith(resolvedRoot + path.sep)) continue;
    const files = walkFiles(absSubdir);

    for (const filePath of files) {
      const rel = path.relative(resolvedRoot, filePath).split(path.sep).join('/');
      let objectKey: string;
      try {
        objectKey = sanitizeObjectKey(rel);
      } catch (err) {
        failedFiles += 1;
        items.push({
          objectKey: rel,
          localPath: filePath,
          sizeBytes: 0,
          sha256: '',
          status: 'failed',
          error: err instanceof Error ? err.message : String(err),
        });
        continue;
      }

      const buf = fs.readFileSync(filePath);
      const sha256 = computeSha256(buf);
      totalBytes += buf.length;

      if (dryRun || !opts.adapter) {
        items.push({
          objectKey,
          localPath: filePath,
          sizeBytes: buf.length,
          sha256,
          status: 'planned',
        });
        continue;
      }

      try {
        const existing = await opts.adapter.headObject(objectKey);
        if (existing && existing.sha256 === sha256) {
          skippedFiles += 1;
          items.push({
            objectKey,
            localPath: filePath,
            sizeBytes: buf.length,
            sha256,
            status: 'skipped_matching',
          });
          continue;
        }

        await opts.adapter.putObject({
          key: objectKey,
          body: buf,
          contentType: guessContentType(filePath),
          privacyClass: 'private',
          metadata: { sourceSubdir: subdir },
        });
        uploadedFiles += 1;
        items.push({
          objectKey,
          localPath: filePath,
          sizeBytes: buf.length,
          sha256,
          status: 'uploaded',
        });
      } catch (err) {
        failedFiles += 1;
        items.push({
          objectKey,
          localPath: filePath,
          sizeBytes: buf.length,
          sha256,
          status: 'failed',
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }
  }

  return {
    ok: failedFiles === 0,
    dryRun,
    dataDir: resolvedRoot,
    targetBackend: opts.adapter?.backend ?? 'gcs',
    targetBucket: opts.adapter?.bucketName ?? (process.env.GCS_BUCKET_NAME?.trim() || null),
    startedAt,
    completedAt: new Date().toISOString(),
    scannedFiles: items.length,
    uploadedFiles,
    skippedFiles,
    failedFiles,
    totalBytes,
    items,
  };
}

function getArg(flag: string): string | undefined {
  const idx = process.argv.indexOf(flag);
  if (idx >= 0 && process.argv[idx + 1]) return process.argv[idx + 1];
  return undefined;
}

async function cliMain(): Promise<void> {
  const dataDir = getArg('--data-dir') || process.env.ECOSPHERE_DATA_DIR || '.ecosphere-data';
  const bucket = getArg('--bucket') || process.env.GCS_BUCKET_NAME || '';
  const manifestPath = getArg('--manifest');
  const dryRun = process.argv.includes('--dry-run');

  const adapter = dryRun ? null : new GcsObjectStorageAdapter({ bucketName: bucket });
  const report = await runLocalFilesMigration({ dataDir, adapter, dryRun });
  const json = JSON.stringify(report, null, 2);

  if (manifestPath) {
    fs.mkdirSync(path.dirname(path.resolve(manifestPath)), { recursive: true });
    fs.writeFileSync(path.resolve(manifestPath), json, 'utf8');
  }
  console.log(json);
  if (!report.ok) process.exitCode = 1;
}

const isDirectExec =
  process.argv[1] && path.resolve(process.argv[1]).endsWith('migrate-files-to-gcs.ts');
if (isDirectExec) {
  cliMain().catch((err) => {
    console.error('GCS migration failed:', err instanceof Error ? err.message : String(err));
    process.exit(1);
  });
}
