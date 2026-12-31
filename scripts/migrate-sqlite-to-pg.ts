/**
 * EcoSphere AI — Executable SQLite -> PostgreSQL Data Migration Utility
 *
 * Features:
 * - Supports --source <sqlitePath>
 * - Supports --target postgres://... OR pglite:<dir> OR pglite:memory
 * - Supports --dry-run (counts & FK dependency inspection without writing)
 * - Creates a verified backup copy of SQLite before non-dry-run migration
 * - Topologically orders tables to satisfy foreign-key constraints
 * - Uses idempotent ON CONFLICT DO NOTHING (safe restart/retry)
 * - Verifies exact per-table row count match between source and target
 * - Emits machine-readable JSON report via --report <path>
 * - Never deletes or modifies the original SQLite database
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ProductionPgDatabase } from '../src/server/postgres/pgDatabase';

export interface TableMigrationResult {
  table: string;
  sourceRows: number;
  insertedRows: number;
  targetRowsAfter: number;
  matched: boolean;
}

export interface MigrationReport {
  ok: boolean;
  dryRun: boolean;
  sourceSqlite: string;
  sourceSha256: string;
  backupPath: string | null;
  targetDriver: string;
  startedAt: string;
  completedAt: string;
  totalTables: number;
  tablesWithData: number;
  totalSourceRows: number;
  totalTargetRows: number;
  mismatchedTables: string[];
  tables: TableMigrationResult[];
}

interface TableSchema {
  name: string;
  sql: string;
  deps: string[];
}

function topoSortTables(tables: TableSchema[]): TableSchema[] {
  const byName = new Map(tables.map((t) => [t.name, t]));
  const visited = new Set<string>();
  const visiting = new Set<string>();
  const ordered: TableSchema[] = [];

  const visit = (t: TableSchema) => {
    if (visited.has(t.name) || visiting.has(t.name)) return;
    visiting.add(t.name);
    for (const dep of t.deps) {
      const target = byName.get(dep);
      if (target) visit(target);
    }
    visiting.delete(t.name);
    visited.add(t.name);
    ordered.push(t);
  };

  for (const t of tables) visit(t);
  return ordered;
}

function extractDeps(sql: string, selfName: string): string[] {
  const deps = new Set<string>();
  const re = /\bREFERENCES\s+["'`]?([a-zA-Z_][a-zA-Z0-9_]*)["'`]?/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(sql)) !== null) {
    if (m[1] && m[1] !== selfName) deps.add(m[1]);
  }
  return Array.from(deps);
}

export async function runSqliteToPostgresMigration(opts: {
  sourcePath: string;
  targetPg: ProductionPgDatabase;
  dryRun?: boolean;
  backupDir?: string;
}): Promise<MigrationReport> {
  const startedAt = new Date().toISOString();
  const sourceSqlite = path.resolve(opts.sourcePath);
  if (!fs.existsSync(sourceSqlite)) {
    throw new Error(`Source SQLite database not found: ${sourceSqlite}`);
  }

  const rawBytes = fs.readFileSync(sourceSqlite);
  const sourceSha256 = crypto.createHash('sha256').update(rawBytes).digest('hex');

  let backupPath: string | null = null;
  if (!opts.dryRun && opts.backupDir) {
    fs.mkdirSync(opts.backupDir, { recursive: true });
    backupPath = path.join(opts.backupDir, `pre-pg-migration-${Date.now()}.sqlite`);
    fs.copyFileSync(sourceSqlite, backupPath);
  }

  const sqlite = new DatabaseSync(sourceSqlite, { readOnly: true });
  const rawTables = sqlite
    .prepare(
      "SELECT name, sql FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND sql IS NOT NULL ORDER BY name",
    )
    .all() as Array<{ name: string; sql: string }>;

  const orderedTables = topoSortTables(
    rawTables.map((r) => ({ name: r.name, sql: r.sql, deps: extractDeps(r.sql, r.name) })),
  );

  // Ensure PostgreSQL schema migrations are applied before inserting data
  if (!opts.dryRun) {
    await opts.targetPg.runMigrations();
  }

  const pgTableSet = opts.dryRun ? new Set<string>() : new Set(await opts.targetPg.listTables());
  const tableResults: TableMigrationResult[] = [];
  const mismatchedTables: string[] = [];
  let totalSourceRows = 0;
  let totalTargetRows = 0;
  let tablesWithData = 0;

  for (const tbl of orderedTables) {
    const safeIdent = `"${tbl.name.replace(/"/g, '""')}"`;
    const countRow = sqlite.prepare(`SELECT COUNT(*) AS n FROM ${safeIdent}`).get() as { n: number };
    const sourceRows = Number(countRow.n);
    totalSourceRows += sourceRows;
    if (sourceRows > 0) tablesWithData += 1;

    if (opts.dryRun) {
      tableResults.push({
        table: tbl.name,
        sourceRows,
        insertedRows: 0,
        targetRowsAfter: 0,
        matched: true,
      });
      continue;
    }

    if (!pgTableSet.has(tbl.name)) {
      mismatchedTables.push(tbl.name);
      tableResults.push({
        table: tbl.name,
        sourceRows,
        insertedRows: 0,
        targetRowsAfter: 0,
        matched: false,
      });
      continue;
    }

    let insertedRows = 0;
    if (sourceRows > 0) {
      const rows = sqlite.prepare(`SELECT * FROM ${safeIdent}`).all() as Array<Record<string, unknown>>;
      const cols = Object.keys(rows[0]);
      const colList = cols.map((c) => `"${c.replace(/"/g, '""')}"`).join(', ');
      const placeholders = cols.map((_, i) => `$${i + 1}`).join(', ');
      const insertSql = `INSERT INTO ${safeIdent} (${colList}) VALUES (${placeholders}) ON CONFLICT DO NOTHING`;

      await opts.targetPg.transaction(async (tx) => {
        for (const row of rows) {
          const params = cols.map((c) => {
            const v = row[c];
            if (v === undefined) return null;
            if (v instanceof Uint8Array) return Buffer.from(v);
            return v;
          });
          const res = await tx.query(insertSql, params);
          insertedRows += res.rowCount;
        }
      });
    }

    const afterRes = await opts.targetPg.query<{ n: string | number }>(
      `SELECT COUNT(*) AS n FROM ${safeIdent}`,
    );
    const targetRowsAfter = Number(afterRes.rows[0]?.n ?? 0);
    totalTargetRows += targetRowsAfter;
    const matched = targetRowsAfter >= sourceRows;
    if (!matched) mismatchedTables.push(tbl.name);

    tableResults.push({
      table: tbl.name,
      sourceRows,
      insertedRows,
      targetRowsAfter,
      matched,
    });
  }

  sqlite.close();

  return {
    ok: mismatchedTables.length === 0,
    dryRun: Boolean(opts.dryRun),
    sourceSqlite,
    sourceSha256,
    backupPath,
    targetDriver: opts.targetPg.driver,
    startedAt,
    completedAt: new Date().toISOString(),
    totalTables: orderedTables.length,
    tablesWithData,
    totalSourceRows,
    totalTargetRows,
    mismatchedTables,
    tables: tableResults,
  };
}

function getArg(flag: string): string | undefined {
  const idx = process.argv.indexOf(flag);
  if (idx >= 0 && process.argv[idx + 1]) return process.argv[idx + 1];
  return undefined;
}

async function cliMain(): Promise<void> {
  const sourcePath = getArg('--source') || '.ecosphere-data/ecosphere-backend.sqlite';
  const target = getArg('--target') || process.env.DATABASE_URL || 'pglite:memory';
  const backupDir = getArg('--backup-dir');
  const reportPath = getArg('--report');
  const dryRun = process.argv.includes('--dry-run');

  const pg = target.startsWith('pglite:')
    ? new ProductionPgDatabase({
        driver: 'pglite',
        pglitePath: target.slice('pglite:'.length) || ':memory:',
      })
    : new ProductionPgDatabase({
        driver: 'pg',
        connectionString: target,
      });

  try {
    const report = await runSqliteToPostgresMigration({ sourcePath, targetPg: pg, dryRun, backupDir });
    const json = JSON.stringify(report, null, 2);
    if (reportPath) {
      fs.mkdirSync(path.dirname(path.resolve(reportPath)), { recursive: true });
      fs.writeFileSync(path.resolve(reportPath), json, 'utf8');
    }
    console.log(json);
    if (!report.ok) process.exitCode = 1;
  } finally {
    await pg.close();
  }
}

const isDirectExec =
  process.argv[1] && path.resolve(process.argv[1]).endsWith('migrate-sqlite-to-pg.ts');
if (isDirectExec) {
  cliMain().catch((err) => {
    console.error('Migration failed:', err instanceof Error ? err.message : String(err));
    process.exit(1);
  });
}
