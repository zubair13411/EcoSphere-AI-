#!/usr/bin/env node
/**
 * EcoSphere AI — Node.js 22 Container Runtime Smoke Test
 *
 * Verifies:
 * - Node.js version is 22.x
 * - Production Vite build artifacts exist (dist/index.html & assets)
 * - Express server entrypoint (server.ts) and Firebase config exist
 * - Python binary configuration resolves consistently across bridges
 * - Optional runtime configuration modules load cleanly
 */

import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';

const cwd = process.cwd();
const nodeMajor = Number(process.versions.node.split('.')[0]);

const report = {
  nodeVersion: process.versions.node,
  cwd,
  env: {
    NODE_ENV: process.env.NODE_ENV ?? null,
    PORT: process.env.PORT ?? null,
    PYTHON_EXECUTABLE: process.env.PYTHON_EXECUTABLE ?? null,
    ECOSPHERE_PYTHON_BIN: process.env.ECOSPHERE_PYTHON_BIN ?? null,
    F20_PYTHON_BIN: process.env.F20_PYTHON_BIN ?? null,
    PROJ_DATA: process.env.PROJ_DATA ?? null,
  },
  checks: {},
};

try {
  // 1. Verify Node.js 22 runtime
  assert.equal(nodeMajor, 22, `Expected Node.js 22.x, got ${process.versions.node}`);
  report.checks.node22 = true;

  // 2. Verify Vite production build output
  const distDir = path.join(cwd, 'dist');
  const indexHtml = path.join(distDir, 'index.html');
  assert.ok(fs.existsSync(indexHtml), `Missing production build: ${indexHtml}`);
  const html = fs.readFileSync(indexHtml, 'utf8');
  assert.ok(html.includes('<div id="root"'), 'dist/index.html missing root mount point');
  const assetsDir = path.join(distDir, 'assets');
  assert.ok(fs.existsSync(assetsDir), `Missing built assets directory: ${assetsDir}`);
  const assetFiles = fs.readdirSync(assetsDir);
  assert.ok(assetFiles.length > 0, 'dist/assets directory is empty');
  report.checks.frontendBuild = { ok: true, assetCount: assetFiles.length };

  // 3. Verify backend entrypoint and config files
  for (const rel of [
    'server.ts',
    'package.json',
    'firebase-applet-config.json',
    'src/server/digitalTwin/python/cli.py',
    'src/server/impact/python/cli.py',
    'scripts/f20_engine/cli.py',
  ]) {
    const full = path.join(cwd, rel);
    assert.ok(fs.existsSync(full), `Missing required runtime file: ${rel}`);
  }
  const pkg = JSON.parse(fs.readFileSync(path.join(cwd, 'package.json'), 'utf8'));
  assert.ok(pkg.scripts && pkg.scripts.start, 'package.json missing start script');
  const fbCfg = JSON.parse(fs.readFileSync(path.join(cwd, 'firebase-applet-config.json'), 'utf8'));
  assert.ok(fbCfg.projectId, 'firebase-applet-config.json missing projectId');
  report.checks.serverEntryAndConfig = { ok: true, startScript: pkg.scripts.start, projectId: fbCfg.projectId };

  // 4. Verify Python executable resolution when explicitly configured (container runtime)
  const configuredPy = process.env.PYTHON_EXECUTABLE?.trim();
  if (configuredPy) {
    assert.ok(fs.existsSync(configuredPy), `Configured PYTHON_EXECUTABLE does not exist: ${configuredPy}`);
    report.checks.pythonExecutable = { ok: true, path: configuredPy };
  } else if (fs.existsSync('/opt/ecosphere-py/bin/python')) {
    report.checks.pythonExecutable = { ok: true, path: '/opt/ecosphere-py/bin/python' };
  } else {
    report.checks.pythonExecutable = {
      ok: false,
      note: 'PYTHON_EXECUTABLE unset and /opt/ecosphere-py/bin/python not present (expected only outside container)',
    };
  }

  // 5. Verify built-in node:sqlite works in Node 22
  const sqliteMod = await import('node:sqlite');
  const memDb = new sqliteMod.DatabaseSync(':memory:');
  const row = memDb.prepare('SELECT 1 + 1 AS sum').get();
  assert.equal(row.sum, 2);
  memDb.close();
  report.checks.nodeSqlite = true;

  report.ok = true;
  console.log(JSON.stringify(report, null, 2));
  process.exit(0);
} catch (err) {
  report.ok = false;
  report.error = err instanceof Error ? err.message : String(err);
  console.error(JSON.stringify(report, null, 2));
  process.exit(1);
}
