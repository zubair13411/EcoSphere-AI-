import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import { createDemoRouter } from './demoRouter';
import { DEMO_COOKIE_NAME, DemoSandboxStore, SHOWCASE_USER_IDENTITY } from './demoSession';
import { seedDemoSandbox } from './demoSandboxSeed';
import { BackendDatabase } from '../db';
import { CollaborationPgDatabase } from '../collaboration/pgDatabase';
import { InterventionRepository } from '../interventions/interventionRepository';
import { VALID_F16_STAGES, VALID_F16_VERIFICATION_STATES } from '../interventions/interventionTypes';

describe('EcoSphere AI Showcase Demo System', () => {
  it('seeds isolated SQLite and PGlite sandbox instances with F01-F20 data', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ecosphere-seed-test-'));
    const exportsDir = path.join(tmpDir, 'f20-exports');
    const sqlite = new BackendDatabase({ dbPath: ':memory:', storageDir: tmpDir });
    const pg = new CollaborationPgDatabase({ inMemory: true, storageDir: tmpDir });

    try {
      const manifest = (await seedDemoSandbox(sqlite, pg, exportsDir)) as {
        storylinesSeeded: string[];
        ledgerCheckpointId: string;
        ledgerTamperEventId: string | null;
        blueprintsSeeded: string[];
        f19ProjectsSeeded: string[];
      };

      assert.deepEqual(manifest.storylinesSeeded, [
        'DEMO_SITE_001',
        'DEMO_SITE_002',
        'DEMO_SITE_003',
        'DEMO_SITE_TURAG_PLAN',
      ]);
      assert.ok(manifest.ledgerCheckpointId);
      assert.equal(manifest.blueprintsSeeded.length, 3);
      assert.equal(manifest.f19ProjectsSeeded.length, 3);

      // Verify devices and measurements seeded (22 creek + 18 urban + 6 ridge + 1 scientific DO = 47)
      const devices = sqlite.listDevices();
      assert.equal(devices.length, 3);
      const measurements = sqlite.listMeasurements({ limit: 100 });
      assert.equal(measurements.length, 47);

      // Verify reports seeded
      const reports = sqlite.listReportRows();
      assert.equal(reports.length, 3);
      assert.ok(reports.some((r) => r.report.id === 'rep-demo-creek-01' && r.report.status === 'VERIFIED'));
      assert.ok(reports.some((r) => r.report.id === 'rep-demo-ridge-03' && r.report.status === 'NEEDS_INFORMATION'));
      assert.ok(reports.some((r) => r.report.id === 'rep-demo-urban-02' && r.report.status === 'UNDER_REVIEW'));

      // Verify seeded interventions have valid lifecycle stages and verification states
      const intRepo = new InterventionRepository(sqlite);
      const { items: demoInterventions } = intRepo.listInterventions(null, { includeDemo: true });
      assert.equal(demoInterventions.length, 3);
      for (const item of demoInterventions) {
        assert.ok(VALID_F16_STAGES.includes(item.stage), `Invalid stage: ${item.stage}`);
        assert.ok(
          VALID_F16_VERIFICATION_STATES.includes(item.verificationState),
          `Invalid verificationState: ${item.verificationState}`,
        );
      }
      const creekInt = demoInterventions.find((i) => i.id === 'int-demo-creek-01');
      assert.ok(creekInt);
      assert.equal(creekInt.stage, 'COMPLETED');
      assert.equal(creekInt.verificationState, 'COMMUNITY_VERIFIED');

      // Verify PGlite collaboration tables seeded
      const orgRes = await pg.query('SELECT id, name FROM organizations');
      assert.ok(orgRes.rows.length >= 1);

      const projRes = await pg.query('SELECT id, name FROM projects');
      assert.equal(projRes.rows.length, 3);

      // Verify F20 exports generated in isolated dir
      assert.ok(fs.existsSync(exportsDir));
      const exportFiles = fs.readdirSync(exportsDir);
      assert.ok(exportFiles.length >= 1);
    } finally {
      sqlite.close();
      await pg.close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('manages demo session lifecycle via HTTP endpoints with CSRF protection and isolation', async () => {
    // Production may skip external PostgreSQL migrations because its schema is pre-applied.
    // Demo sessions use isolated in-memory PGlite and must still initialize their own schema.
    const previousRunMigrations = process.env.RUN_DATABASE_MIGRATIONS;
    process.env.RUN_DATABASE_MIGRATIONS = 'false';
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ecosphere-demo-http-'));
    const store = new DemoSandboxStore(tmpRoot);
    const app = express();
    app.use(express.json());
    app.use('/api/v1/demo', createDemoRouter({ demoStore: store }));

    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, resolve));
    const port = (server.address() as { port: number }).port;
    const baseUrl = `http://127.0.0.1:${port}/api/v1/demo`;

    try {
      // 1. Initial state: no session
      const noSessRes = await fetch(`${baseUrl}/session`);
      assert.equal(noSessRes.status, 200);
      const noSessJson = (await noSessRes.json()) as { active: boolean };
      assert.equal(noSessJson.active, false);

      // 2. CSRF rejection with cross-origin Origin header
      const blockedRes = await fetch(`${baseUrl}/session`, {
        method: 'POST',
        headers: {
          Origin: 'https://attacker.evil.com',
          'Content-Type': 'application/json',
        },
      });
      assert.equal(blockedRes.status, 403);
      const blockedJson = (await blockedRes.json()) as { error: { code: string } };
      assert.equal(blockedJson.error.code, 'CSRF_BLOCKED');

      // 3. Create demo session A
      const createResA = await fetch(`${baseUrl}/session`, {
        method: 'POST',
        headers: {
          'X-Requested-With': 'EcoSphere-Demo',
          'Content-Type': 'application/json',
        },
      });
      assert.equal(createResA.status, 201);
      const createJsonA = (await createResA.json()) as {
        ok: boolean;
        sessionId: string;
        identity: { displayName: string };
      };
      assert.equal(createJsonA.ok, true);
      assert.equal(createJsonA.identity.displayName, SHOWCASE_USER_IDENTITY.displayName);
      const sidA = createJsonA.sessionId;
      assert.ok(sidA);

      // The PostgreSQL database is isolated per session and stored in the
      // session's disposable directory, not in the process memory filesystem.
      assert.equal(store.get(sidA)!.pgDb.mode, 'pglite-memory');
      assert.ok(fs.existsSync(path.join(store.get(sidA)!.storageDir, 'pglite-data', 'PG_VERSION')));

      // Verify HttpOnly cookie set
      const setCookie = createResA.headers.get('set-cookie');
      assert.ok(setCookie);
      assert.ok(setCookie.includes('ecosphere_demo_sid='));
      assert.ok(setCookie.includes('HttpOnly'));

      // 4. Session probe with cookie
      const checkRes = await fetch(`${baseUrl}/session`, {
        headers: { Cookie: `ecosphere_demo_sid=${sidA}` },
      });
      assert.equal(checkRes.status, 200);
      const checkJson = (await checkRes.json()) as { active: boolean; sessionId: string };
      assert.equal(checkJson.active, true);
      assert.equal(checkJson.sessionId, sidA);

      // 5. Query sandbox endpoints (F05/F11/F19/F20/catalog)
      const catalogRes = await fetch(`${baseUrl}/catalog`);
      assert.equal(catalogRes.status, 200);
      const catalogJson = (await catalogRes.json()) as {
        storylines: unknown[];
        featureExamples: unknown[];
        f15CopilotPreview: { liveAiConnected: boolean };
      };
      assert.ok(catalogJson.storylines.length >= 3);
      assert.ok(catalogJson.featureExamples.length >= 20);
      assert.equal(catalogJson.f15CopilotPreview.liveAiConnected, false);

      // Check reports inside sandbox
      const reportsRes = await fetch(`${baseUrl}/sandbox/reports`, {
        headers: {
          Cookie: `ecosphere_demo_sid=${sidA}`,
          'X-Requested-With': 'EcoSphere-Demo',
        },
      });
      assert.equal(reportsRes.status, 200);
      assert.equal(reportsRes.headers.get('x-ecosphere-demo-sandbox'), 'true');
      const reportsJson = (await reportsRes.json()) as { reports: unknown[] };
      assert.equal(reportsJson.reports.length, 3);

      // Check collaboration auth/session auto-auth inside sandbox
      const collabSessRes = await fetch(`${baseUrl}/sandbox/collaboration/auth/session`, {
        headers: {
          Cookie: `ecosphere_demo_sid=${sidA}`,
          'X-Requested-With': 'EcoSphere-Demo',
        },
      });
      assert.equal(collabSessRes.status, 200);
      const collabSessJson = (await collabSessRes.json()) as { authenticated: boolean; user: { id: string } };
      assert.equal(collabSessJson.authenticated, true);
      assert.ok(collabSessJson.user.id);

      // Check collaboration dashboard inside sandbox
      const collabDashRes = await fetch(`${baseUrl}/sandbox/collaboration/dashboard`, {
        headers: {
          Cookie: `ecosphere_demo_sid=${sidA}`,
          'X-Requested-With': 'EcoSphere-Demo',
        },
      });
      assert.equal(collabDashRes.status, 200);
      const collabDashJson = (await collabDashRes.json()) as { ok: boolean; metrics: { activeProjectsCount: number } };
      assert.equal(collabDashJson.ok, true);
      assert.ok(collabDashJson.metrics.activeProjectsCount >= 1);

      // Check migration is blocked in demo mode
      const migRes = await fetch(`${baseUrl}/sandbox/migration/import`, {
        method: 'POST',
        headers: {
          Cookie: `ecosphere_demo_sid=${sidA}`,
          'X-Requested-With': 'EcoSphere-Demo',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({}),
      });
      assert.equal(migRes.status, 403);

      // 6. Verify session B is isolated from session A mutations
      const createResB = await fetch(`${baseUrl}/session`, {
        method: 'POST',
        headers: { 'X-Requested-With': 'EcoSphere-Demo', 'Content-Type': 'application/json' },
      });
      const sidB = ((await createResB.json()) as { sessionId: string }).sessionId;
      assert.notEqual(sidA, sidB);

      const instA = store.get(sidA)!;
      const instB = store.get(sidB)!;
      instA.sqliteDb.saveReport({
        ...instA.sqliteDb.listReportRows()[0].report,
        id: 'rep-only-in-a',
        title: 'Only in Session A',
      });
      assert.equal(instA.sqliteDb.listReportRows().length, 4);
      assert.equal(instB.sqliteDb.listReportRows().length, 3);

      // 7. Reset session A restores initial 3 reports
      const resetRes = await fetch(`${baseUrl}/reset`, {
        method: 'POST',
        headers: {
          Cookie: `ecosphere_demo_sid=${sidA}`,
          'X-Requested-With': 'EcoSphere-Demo',
        },
      });
      assert.equal(resetRes.status, 200);
      const resetJson = (await resetRes.json()) as { ok: boolean; reset: boolean; sessionId: string };
      assert.equal(resetJson.ok, true);
      assert.equal(resetJson.reset, true);
      const instAReset = store.get(resetJson.sessionId)!;
      assert.equal(instAReset.sqliteDb.listReportRows().length, 3);

      // 8. Exit session A destroys it and leaves B intact
      const exitRes = await fetch(`${baseUrl}/exit`, {
        method: 'POST',
        headers: {
          Cookie: `ecosphere_demo_sid=${resetJson.sessionId}`,
          'X-Requested-With': 'EcoSphere-Demo',
        },
      });
      assert.equal(exitRes.status, 200);
      assert.equal(store.get(resetJson.sessionId), null);
      assert.ok(store.get(sidB));
    } finally {
      if (previousRunMigrations === undefined) {
        delete process.env.RUN_DATABASE_MIGRATIONS;
      } else {
        process.env.RUN_DATABASE_MIGRATIONS = previousRunMigrations;
      }
      await store.destroyAll();
      server.close();
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });

  it('rejects forged X-Requested-With: EcoSphere-Demo header on non-sandbox collaboration routes', async () => {
    const { createCollaborationRouter } = await import('../collaboration/collaborationRouter');
    const sqlite = new BackendDatabase({ dbPath: ':memory:' });
    const pg = new CollaborationPgDatabase({ inMemory: true });
    const app = express();
    app.use(express.json());
    app.use('/api/v1/collaboration', createCollaborationRouter({ sqliteDb: sqlite, pgDb: pg }));

    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const port = (server.address() as { port: number }).port;
    const baseUrl = `http://127.0.0.1:${port}/api/v1/collaboration`;

    try {
      const meRes = await fetch(`${baseUrl}/auth/me`, {
        headers: { 'X-Requested-With': 'EcoSphere-Demo' },
      });
      assert.equal(meRes.status, 401);

      const dashRes = await fetch(`${baseUrl}/dashboard`, {
        headers: { 'X-Requested-With': 'EcoSphere-Demo' },
      });
      assert.equal(dashRes.status, 401);

      const sessRes = await fetch(`${baseUrl}/auth/session`, {
        headers: { 'X-Requested-With': 'EcoSphere-Demo' },
      });
      assert.equal(sessRes.status, 200);
      const sessJson = (await sessRes.json()) as { authenticated: boolean; user: unknown };
      assert.equal(sessJson.authenticated, false);
      assert.equal(sessJson.user, null);
    } finally {
      server.close();
      await pg.close();
      sqlite.close();
    }
  });
});
