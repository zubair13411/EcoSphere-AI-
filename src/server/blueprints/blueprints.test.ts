import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import test from 'node:test';
import express from 'express';
import { createAuthMiddleware } from '../authMiddleware';
import { BackendDatabase } from '../db';
import { createBlueprintRouter } from './blueprintRouter';

function createHarness() {
  const tmpDir = fs.mkdtempSync('/tmp/ecosphere-f20-test-');
  const prevDataDir = process.env.ECOSPHERE_DATA_DIR;
  process.env.ECOSPHERE_DATA_DIR = tmpDir;

  const db = new BackendDatabase({ dbPath: path.join(tmpDir, 'test.sqlite'), storageDir: tmpDir });
  const auth = createAuthMiddleware({
    verifyToken: async (token: string) => {
      if (token === 'owner-token') {
        return { uid: 'u-owner', email: 'owner@example.org', emailVerified: true, displayName: 'Owner User' };
      }
      if (token === 'viewer-token') {
        return { uid: 'u-viewer', email: 'viewer@example.org', emailVerified: true, displayName: 'Other User' };
      }
      if (token === 'reviewer-token') {
        return { uid: 'u-reviewer', email: 'reviewer@example.org', emailVerified: true, displayName: 'Reviewer User' };
      }
      throw new Error('Invalid token');
    },
    resolveRoles: (uid: string) => {
      if (uid === 'u-reviewer') return ['member', 'reviewer'];
      return ['member'];
    },
  });

  const app = express();
  app.use(express.json({ limit: '15mb' }));
  app.use('/api/v1/blueprints', createBlueprintRouter(db, auth));

  const server = http.createServer(app);
  return {
    tmpDir,
    prevDataDir,
    db,
    server,
    async start() {
      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
      const addr = server.address() as { port: number };
      return `http://127.0.0.1:${addr.port}`;
    },
    async close() {
      await new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
      if (prevDataDir === undefined) delete process.env.ECOSPHERE_DATA_DIR;
      else process.env.ECOSPHERE_DATA_DIR = prevDataDir;
      fs.rmSync(tmpDir, { recursive: true, force: true });
    },
  };
}

async function reqJson(base: string, method: string, urlPath: string, token?: string, body?: unknown, headers?: Record<string, string>) {
  const res = await fetch(`${base}${urlPath}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(headers || {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json: any = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }
  return { status: res.status, headers: res.headers, json, text };
}

test('F20 full lifecycle: Cycle 1 generation/PDF, Cycle 2 isolated replication, Cycle 3 RBAC & security', async () => {
  const harness = createHarness();
  const base = await harness.start();
  try {
    // Health endpoint verifies live Python GeoPandas/Jinja2/ReportLab stack
    const health = await reqJson(base, 'GET', '/api/v1/blueprints/health');
    assert.equal(health.status, 200);
    assert.equal(health.json.ok, true);
    assert.equal(health.json.engine.pdfEngine, 'reportlab');

    // CYCLE 1: Create pilot -> GIS -> baseline -> monitoring -> infra -> budget -> generate -> PDF -> approve
    const created = await reqJson(base, 'POST', '/api/v1/blueprints/pilots', 'owner-token', {
      title: 'Urban River Pilot Cycle 1',
      environmentalDomain: 'Water',
      organization: 'EcoSphere Test Lab',
      monitoringDurationMonths: 6,
      objectives: ['Establish baseline monitoring'],
    });
    assert.equal(created.status, 201);
    const pilotId = created.json.pilot.id;

    const geojson = {
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          properties: {},
          geometry: {
            type: 'Polygon',
            coordinates: [[[90.35, 23.75], [90.37, 23.75], [90.37, 23.77], [90.35, 23.77], [90.35, 23.75]]],
          },
        },
      ],
    };

    const siteRes = await reqJson(base, 'PUT', `/api/v1/blueprints/pilots/${pilotId}/site`, 'owner-token', {
      siteName: 'Reach A',
      country: 'Bangladesh',
      region: 'Dhaka',
      siteCategory: 'RIVER',
      environmentalDomain: 'Water',
      sourceCrs: 'EPSG:4326',
      boundaryGeoJson: geojson,
    });
    assert.equal(siteRes.status, 200);
    assert.equal(siteRes.json.spatial.valid, true);
    assert.ok(siteRes.json.spatial.areaKm2 > 3 && siteRes.json.spatial.areaKm2 < 6);

    const obsRes = await reqJson(base, 'POST', `/api/v1/blueprints/pilots/${pilotId}/observations`, 'owner-token', {
      parameterName: 'Dissolved Oxygen',
      domain: 'water',
      value: 4.1,
      unit: 'mg/L',
      observedAt: '2026-01-10',
      measurementMethod: 'DO Probe',
      qaQcStatus: 'VERIFIED',
    });
    assert.equal(obsRes.status, 201);

    await reqJson(base, 'POST', `/api/v1/blueprints/pilots/${pilotId}/locations`, 'owner-token', {
      name: 'Alpha Station',
      latitude: 23.76,
      longitude: 90.36,
    });

    await reqJson(base, 'POST', `/api/v1/blueprints/pilots/${pilotId}/monitoring-requirements`, 'owner-token', {
      parameterName: 'Dissolved Oxygen',
      domain: 'water',
      unit: 'mg/L',
      frequencyPerMonth: 4,
      requiresLab: false,
    });

    await reqJson(base, 'POST', `/api/v1/blueprints/pilots/${pilotId}/infrastructure`, 'owner-token', {
      name: 'Optical DO Meter',
      category: 'EQUIPMENT',
      quantityAvailable: 1,
      quantityRequired: 2,
      status: 'OPERATIONAL',
    });

    await reqJson(base, 'PUT', `/api/v1/blueprints/pilots/${pilotId}/budget-profile`, 'owner-token', {
      currency: 'USD',
      totalAvailableBudget: 4000,
      budgetPeriodMonths: 6,
      contingencyPercent: 10,
      taxPercent: 0,
    });

    await reqJson(base, 'POST', `/api/v1/blueprints/pilots/${pilotId}/budget-items`, 'owner-token', {
      name: 'DO Probe',
      category: 'EQUIPMENT',
      quantity: 1,
      unitPrice: 1200,
      currency: 'USD',
      scenarioTier: 'MINIMUM',
    });

    await reqJson(base, 'POST', `/api/v1/blueprints/pilots/${pilotId}/budget-items`, 'owner-token', {
      name: 'Lab Assays',
      category: 'LABORATORY',
      quantity: 1,
      unitPrice: null,
      currency: 'USD',
      scenarioTier: 'STANDARD',
    });

    const gen1 = await reqJson(
      base,
      'POST',
      `/api/v1/blueprints/pilots/${pilotId}/generate`,
      'owner-token',
      { changeSummary: 'Initial Cycle 1 generation' },
      { 'idempotency-key': 'idem-cycle-1' },
    );
    assert.equal(gen1.status, 201);
    assert.equal(gen1.json.version.version, 1);
    assert.ok(gen1.json.version.blueprintMarkdown.includes('INCOMPLETE_ESTIMATE'));
    assert.ok(gen1.json.version.monitoringProtocolMarkdown.includes('20. Protocol Limitations'));
    const bpId = gen1.json.blueprint.id;
    const mdExportId = gen1.json.exports[0].id;

    // Idempotent replay returns exact same v1 without creating v2
    const replay = await reqJson(
      base,
      'POST',
      `/api/v1/blueprints/pilots/${pilotId}/generate`,
      'owner-token',
      {},
      { 'idempotency-key': 'idem-cycle-1' },
    );
    assert.equal(replay.status, 200);
    assert.equal(replay.json.idempotentReplay, true);
    assert.equal(replay.json.version.version, 1);

    // Real ReportLab PDF export & safe download headers
    const pdfExp = await reqJson(base, 'POST', `/api/v1/blueprints/blueprints/${bpId}/export/pdf`, 'owner-token', { version: 1 });
    assert.equal(pdfExp.status, 201);
    assert.ok(pdfExp.json.export.sizeBytes > 2000);
    const pdfDl = await fetch(`${base}/api/v1/blueprints/exports/${pdfExp.json.export.id}/download`, {
      headers: { Authorization: 'Bearer owner-token' },
    });
    assert.equal(pdfDl.status, 200);
    assert.equal(pdfDl.headers.get('x-content-type-options'), 'nosniff');
    assert.match(pdfDl.headers.get('content-disposition') || '', /attachment/);
    const pdfBuf = Buffer.from(await pdfDl.arrayBuffer());
    assert.equal(pdfBuf.subarray(0, 5).toString('ascii'), '%PDF-');

    // Explicit approval by reviewer role
    const approve = await reqJson(base, 'POST', `/api/v1/blueprints/blueprints/${bpId}/status`, 'reviewer-token', {
      status: 'APPROVED_FOR_PLANNING',
    });
    assert.equal(approve.status, 200);
    assert.equal(approve.json.blueprint.status, 'APPROVED_FOR_PLANNING');

    // CYCLE 2: Replicate independently to a new target site (different currency & coordinates)
    const repRes = await reqJson(base, 'POST', `/api/v1/blueprints/blueprints/${bpId}/replicate`, 'owner-token', {
      targetTitle: 'Target Coastal Reach Pilot',
      targetSiteName: 'Khulna Reach B',
      targetCountry: 'Bangladesh',
      targetRegion: 'Khulna',
      targetSiteCategory: 'RIVER',
      targetLatitude: 22.8456,
      targetLongitude: 89.5403,
      targetCurrency: 'BDT',
      targetAvailableBudget: 250000,
      targetObservations: [
        { parameterName: 'Dissolved Oxygen', domain: 'water', value: 5.8, unit: 'mg/L', observedAt: '2026-01-12', qaQcStatus: 'UNVERIFIED' },
      ],
    });
    assert.equal(repRes.status, 201);
    assert.equal(repRes.json.replication.compatibilityVerdict, 'COMPATIBLE WITH LOCAL RECALCULATION');
    assert.notEqual(repRes.json.targetPilot.id, pilotId);

    // Update target checklist item and verify source blueprint remains untouched
    const firstItem = repRes.json.replication.checklistItems[0];
    const chkUpd = await reqJson(
      base,
      'PATCH',
      `/api/v1/blueprints/replications/${repRes.json.replication.id}/checklist/${firstItem.id}`,
      'owner-token',
      { status: 'COMPLETE' },
    );
    assert.equal(chkUpd.status, 200);
    assert.equal(chkUpd.json.replication.checklistItems[0].status, 'COMPLETE');

    const srcAfter = await reqJson(base, 'GET', `/api/v1/blueprints/blueprints/${bpId}`, 'owner-token');
    assert.equal(srcAfter.json.blueprint.currentVersion, 1);
    assert.equal(srcAfter.json.blueprint.status, 'APPROVED_FOR_PLANNING');

    // CYCLE 3: RBAC isolation, unsupported GIS upload, missing auth
    const unauth = await reqJson(base, 'GET', '/api/v1/blueprints/pilots');
    assert.equal(unauth.status, 401);

    const viewerRead = await reqJson(base, 'GET', `/api/v1/blueprints/pilots/${pilotId}`, 'viewer-token');
    assert.equal(viewerRead.status, 403);

    const viewerWrite = await reqJson(base, 'POST', `/api/v1/blueprints/pilots/${pilotId}/generate`, 'viewer-token', {});
    assert.equal(viewerWrite.status, 403);

    const viewerDl = await fetch(`${base}/api/v1/blueprints/exports/${mdExportId}/download`, {
      headers: { Authorization: 'Bearer viewer-token' },
    });
    assert.equal(viewerDl.status, 403);

    const badExt = await reqJson(base, 'PUT', `/api/v1/blueprints/pilots/${pilotId}/site`, 'owner-token', {
      siteName: 'Bad Upload Test',
      gisFileName: 'exploit.exe',
      gisFileBase64: Buffer.from('not gis').toString('base64'),
    });
    assert.equal(badExt.status, 400);
  } finally {
    await harness.close();
  }
});
