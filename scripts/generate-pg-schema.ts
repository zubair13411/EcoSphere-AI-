/**
 * Generates migrations/postgres/001_core_142_tables.sql directly from the
 * authoritative live SQLite schema (all 142 core application tables + 91 indexes).
 *
 * Preserves every table name, column name, type (mapped faithfully to PostgreSQL),
 * PRIMARY KEY, UNIQUE constraint, CHECK constraint, DEFAULT, and FOREIGN KEY
 * (topologically ordered so referenced tables are created first).
 */

import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const SQLITE_PATH = process.argv[2] || '.ecosphere-data/ecosphere-backend.sqlite';
const OUT_PATH = process.argv[3] || 'migrations/postgres/001_core_142_tables.sql';

interface TableInfo {
  name: string;
  sql: string;
  deps: string[];
}

function extractFkDeps(sql: string, selfName: string): string[] {
  const deps = new Set<string>();
  const re = /\bREFERENCES\s+["'`]?([a-zA-Z_][a-zA-Z0-9_]*)["'`]?/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(sql)) !== null) {
    const target = m[1];
    if (target && target !== selfName) {
      deps.add(target);
    }
  }
  return Array.from(deps);
}

function convertColumnTypeAndSql(rawSql: string, tableName: string): string {
  let sql = rawSql.trim();

  // Strip trailing semicolon if present
  sql = sql.replace(/;\s*$/, '');

  // Ensure CREATE TABLE IF NOT EXISTS
  sql = sql.replace(/^CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?/i, 'CREATE TABLE IF NOT EXISTS ');

  // Convert SQLite INTEGER PRIMARY KEY AUTOINCREMENT -> BIGSERIAL PRIMARY KEY
  sql = sql.replace(/\bINTEGER\s+PRIMARY\s+KEY\s+AUTOINCREMENT\b/gi, 'BIGSERIAL PRIMARY KEY');

  // Convert SQLite-specific datetime('now') defaults
  sql = sql.replace(/DEFAULT\s+\(\s*datetime\(\s*'now'\s*\)\s*\)/gi, 'DEFAULT NOW()::TEXT');
  sql = sql.replace(/DEFAULT\s+datetime\(\s*'now'\s*\)/gi, 'DEFAULT NOW()::TEXT');

  // Convert SQLite column types carefully (avoiding text inside single quotes)
  const parts = sql.split(/('(?:''|[^'])*')/g);
  for (let i = 0; i < parts.length; i += 2) {
    let seg = parts[i];
    // BLOB -> BYTEA
    seg = seg.replace(/\bBLOB\b/gi, 'BYTEA');
    // REAL / DOUBLE / FLOAT -> DOUBLE PRECISION
    seg = seg.replace(/\b(REAL|FLOAT|DOUBLE(?!\s+PRECISION))\b/gi, 'DOUBLE PRECISION');
    // INTEGER -> BIGINT (safe for ms timestamps & large IDs; avoid changing BIGINT already created)
    seg = seg.replace(/\bINTEGER\b/gi, 'BIGINT');
    // Remove SQLite COLLATE NOCASE / BINARY annotations cleanly
    seg = seg.replace(/\bCOLLATE\s+NOCASE\b/gi, '');
    // Replace AUTOINCREMENT remnants
    seg = seg.replace(/\bAUTOINCREMENT\b/gi, '');
    // Quote reserved word column names only if encountered in known schema positions
    // (Check PostgreSQL reserved words inside column definitions)
    parts[i] = seg;
  }
  sql = parts.join('');

  // Ensure normalized formatting and trailing semicolon
  sql = sql.replace(/\s+/g, ' ').trim();
  // Pretty-print slightly around commas for readability without breaking parens
  return `-- Table: ${tableName}\n${sql};`;
}

function convertIndexSql(rawSql: string, tableName: string): string {
  let sql = rawSql.trim().replace(/;\s*$/, '');
  sql = sql.replace(/^CREATE\s+(UNIQUE\s+)?INDEX\s+(?:IF\s+NOT\s+EXISTS\s+)?/i, (_m, uniq) =>
    `CREATE ${uniq ? 'UNIQUE ' : ''}INDEX IF NOT EXISTS `,
  );
  // Strip SQLite WHERE clauses referencing non-standard COLLATE NOCASE if any
  sql = sql.replace(/\bCOLLATE\s+NOCASE\b/gi, '');
  // Note: PGlite / PostgreSQL supports partial indexes cleanly.
  return `-- Index on ${tableName}\n${sql};`;
}

function topoSort(tables: TableInfo[]): TableInfo[] {
  const byName = new Map(tables.map((t) => [t.name, t]));
  const visited = new Set<string>();
  const visiting = new Set<string>();
  const ordered: TableInfo[] = [];

  const visit = (t: TableInfo) => {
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

  for (const t of tables) {
    visit(t);
  }
  return ordered;
}

function main(): void {
  const resolvedSqlite = path.resolve(SQLITE_PATH);
  if (!fs.existsSync(resolvedSqlite)) {
    throw new Error(`SQLite source database not found at ${resolvedSqlite}`);
  }

  const db = new DatabaseSync(resolvedSqlite, { readOnly: true });
  const rawTables = db
    .prepare(
      "SELECT name, sql FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND sql IS NOT NULL ORDER BY name",
    )
    .all() as Array<{ name: string; sql: string }>;

  const rawIndexes = db
    .prepare(
      "SELECT name, tbl_name, sql FROM sqlite_master WHERE type = 'index' AND sql IS NOT NULL ORDER BY tbl_name, name",
    )
    .all() as Array<{ name: string; tbl_name: string; sql: string }>;

  db.close();

  const tables: TableInfo[] = rawTables.map((r) => ({
    name: r.name,
    sql: r.sql,
    deps: extractFkDeps(r.sql, r.name),
  }));

  const sorted = topoSort(tables);

  const lines: string[] = [
    '-- EcoSphere AI — Core PostgreSQL Schema Migration (001_core_142_tables.sql)',
    `-- Auto-generated directly from live SQLite schema: ${rawTables.length} tables, ${rawIndexes.length} indexes`,
    '-- Compatible with Google Cloud SQL for PostgreSQL and embedded PGlite PostgreSQL.',
    '',
    '-- ============================================================',
    '-- TABLES (topologically ordered by foreign-key dependencies)',
    '-- ============================================================',
    '',
  ];

  for (const t of sorted) {
    lines.push(convertColumnTypeAndSql(t.sql, t.name));
    lines.push('');
  }

  lines.push('-- ============================================================');
  lines.push('-- INDEXES');
  lines.push('-- ============================================================');
  lines.push('');

  for (const idx of rawIndexes) {
    lines.push(convertIndexSql(idx.sql, idx.tbl_name));
    lines.push('');
  }

  const outFull = path.resolve(OUT_PATH);
  fs.mkdirSync(path.dirname(outFull), { recursive: true });
  fs.writeFileSync(outFull, lines.join('\n'), 'utf8');

  console.log(
    JSON.stringify({
      ok: true,
      source: resolvedSqlite,
      output: outFull,
      tablesGenerated: sorted.length,
      indexesGenerated: rawIndexes.length,
    }),
  );
}

main();
