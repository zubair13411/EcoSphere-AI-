import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { BackendDatabase } from '../src/server/db';

function main() {
  const dataDir = path.resolve(process.cwd(), process.env.ECOSPHERE_DATA_DIR || '.ecosphere-data');
  const backupRoot = path.resolve(process.cwd(), process.argv[2] || '.ecosphere-backups');
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const destDir = path.join(backupRoot, `snapshot-${stamp}`);
  fs.mkdirSync(destDir, { recursive: true });

  const db = new BackendDatabase({ storageDir: dataDir });
  try {
    const health = db.checkHealth();
    if (!health.ok) {
      throw new Error(`Database health check failed prior to backup (mode=${health.journalMode}).`);
    }
    const sqliteDest = path.join(destDir, 'ecosphere-backend.sqlite');
    const result = db.createHotBackup(sqliteDest);

    const evidenceArchive = path.join(destDir, 'evidence-objects.tar.gz');
    if (fs.existsSync(db.evidenceDir)) {
      execFileSync('tar', ['-czf', evidenceArchive, '-C', db.storageDir, 'evidence-objects']);
    }

    const manifest = {
      createdAt: new Date().toISOString(),
      sourceDataDir: dataDir,
      sqliteBackup: result,
      evidenceArchive: fs.existsSync(evidenceArchive) ? evidenceArchive : null,
    };
    fs.writeFileSync(path.join(destDir, 'manifest.json'), JSON.stringify(manifest, null, 2));
    console.log(JSON.stringify({ ok: true, snapshotDir: destDir, ...manifest }, null, 2));
  } finally {
    db.close();
  }
}

main();
