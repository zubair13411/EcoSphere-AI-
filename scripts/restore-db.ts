import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';

function main() {
  const snapshotDirArg = process.argv[2];
  if (!snapshotDirArg) {
    console.error('Usage: npx tsx scripts/restore-db.ts <snapshot-dir> [target-data-dir]');
    process.exit(1);
  }

  const snapshotDir = path.resolve(process.cwd(), snapshotDirArg);
  const targetDataDir = path.resolve(
    process.cwd(),
    process.argv[3] || process.env.ECOSPHERE_DATA_DIR || '.ecosphere-data',
  );
  const backupSqlite = path.join(snapshotDir, 'ecosphere-backend.sqlite');
  const manifestPath = path.join(snapshotDir, 'manifest.json');

  if (!fs.existsSync(backupSqlite)) {
    throw new Error(`Backup SQLite file missing: ${backupSqlite}`);
  }

  if (fs.existsSync(manifestPath)) {
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as {
      sqliteBackup?: { sha256?: string };
    };
    if (manifest.sqliteBackup?.sha256) {
      const actualHash = crypto.createHash('sha256').update(fs.readFileSync(backupSqlite)).digest('hex');
      if (actualHash !== manifest.sqliteBackup.sha256) {
        throw new Error('Backup SHA-256 checksum verification failed.');
      }
    }
  }

  // Verify snapshot integrity before touching target directory
  const checkConn = new DatabaseSync(backupSqlite);
  try {
    const row = checkConn.prepare('PRAGMA integrity_check;').get() as Record<string, unknown> | undefined;
    const status = row ? String(Object.values(row)[0] ?? '') : '';
    if (status.toLowerCase() !== 'ok') {
      throw new Error(`Snapshot integrity check failed: ${status}`);
    }
  } finally {
    checkConn.close();
  }

  fs.mkdirSync(targetDataDir, { recursive: true });
  const targetDb = path.join(targetDataDir, 'ecosphere-backend.sqlite');
  for (const suffix of ['', '-wal', '-shm']) {
    const f = `${targetDb}${suffix}`;
    if (fs.existsSync(f)) fs.rmSync(f, { force: true });
  }
  fs.copyFileSync(backupSqlite, targetDb);

  const evidenceArchive = path.join(snapshotDir, 'evidence-objects.tar.gz');
  if (fs.existsSync(evidenceArchive)) {
    execFileSync('tar', ['-xzf', evidenceArchive, '-C', targetDataDir]);
  }

  const restoredConn = new DatabaseSync(targetDb);
  try {
    restoredConn.exec('PRAGMA journal_mode = WAL;');
    const row = restoredConn.prepare('PRAGMA integrity_check;').get() as Record<string, unknown> | undefined;
    const status = row ? String(Object.values(row)[0] ?? '') : '';
    if (status.toLowerCase() !== 'ok') {
      throw new Error(`Restored database integrity check failed: ${status}`);
    }
  } finally {
    restoredConn.close();
  }

  console.log(JSON.stringify({ ok: true, restoredTo: targetDataDir, integrity: 'ok' }, null, 2));
}

main();
