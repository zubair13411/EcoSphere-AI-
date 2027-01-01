import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';
import http from 'node:http';
import express from 'express';
import { createApiV1Router } from '../apiV1Router';
import { BackendDatabase } from '../db';
import type { TelemetryIngestionWorker } from '../mqttWorker';
import { WasteRepository } from './wasteRepository';
import { classifyWasteText, classifyWasteImage, WasteImageAnalysisError } from './wasteEngine';

function makeMockMqttWorker(): TelemetryIngestionWorker {
  return {
    getStatus: () => ({
      configured: false,
      status: 'MQTT_PROVIDER_NOT_CONFIGURED',
      brokerUrl: null,
      topicPattern: null,
      messagesProcessed: 0,
      deadLetters: 0,
      lastError: null,
      lastMessageAt: null,
    }),
    start: () => undefined,
    stop: async () => undefined,
  } as unknown as TelemetryIngestionWorker;
}

const TOKENS: Record<string, { uid: string; email: string; emailVerified: boolean; displayName: string }> = {
  'tok-admin': { uid: 'waste-adm-1', email: 'admin@ecosphere.test', emailVerified: true, displayName: 'Waste Admin' },
  'tok-member': { uid: 'waste-mem-1', email: 'member@ecosphere.test', emailVerified: true, displayName: 'Citizen Member' },
};

function startServer(db: BackendDatabase): Promise<{ url: string; close: () => Promise<void> }> {
  const now = new Date().toISOString();
  db.upsertUserFromPrincipal({ uid: 'waste-adm-1', email: 'admin@ecosphere.test', displayName: 'Waste Admin' });
  db.grantUserRole('waste-adm-1', 'admin', 'system', now);

  db.upsertUserFromPrincipal({ uid: 'waste-mem-1', email: 'member@ecosphere.test', displayName: 'Citizen Member' });
  db.grantUserRole('waste-mem-1', 'member', 'system', now);

  const app = express();
  app.use(express.json({ limit: '10mb' }));
  app.use(
    '/api/v1',
    createApiV1Router({
      db,
      mqttWorker: makeMockMqttWorker(),
      verifyToken: async (token) => {
        const info = TOKENS[token];
        if (!info) throw new Error('Invalid token');
        return {
          uid: info.uid,
          email: info.email,
          emailVerified: info.emailVerified,
          displayName: info.displayName,
        };
      },
    }),
  );

  const server = http.createServer(app);
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address() as import('net').AddressInfo;
      resolve({
        url: `http://127.0.0.1:${addr.port}`,
        close: () => new Promise<void>((res) => server.close(() => res())),
      });
    });
  });
}

test('Waste photo analysis sends the actual image to Gemini and validates model output', async () => {
  const pngBase64 = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 1]).toString('base64');
  let capturedUrl = '';
  let capturedBody: any;
  const result = await classifyWasteImage(
    { imageBase64: pngBase64, mimeType: 'image/png' },
    {
      apiKey: 'unit-test-secret',
      fetchImpl: async (url, init) => {
        capturedUrl = String(url);
        capturedBody = JSON.parse(String(init?.body));
        return new Response(JSON.stringify({
          candidates: [{
            content: { parts: [{
              text: JSON.stringify({
                category: 'Plastic',
                confidence: 0.91,
                description: 'A plastic bottle with a paper label is visible.',
                visibleMaterials: ['plastic', 'paper'],
                materialBreakdown: [
                  { material: 'plastic', percentage: 85 },
                  { material: 'paper', percentage: 15 },
                ],
                alternatives: [{ category: 'Paper and cardboard', confidence: 0.08 }],
              }),
            }] },
          }],
        }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      },
    },
  );
  assert.ok(capturedUrl.includes('gemini-3.8-flash:generateContent'));
  assert.equal(capturedBody.contents[0].parts[1].inlineData.data, pngBase64);
  assert.equal(result.category, 'Plastic');
  assert.equal(result.isDemo, false);
  assert.equal(result.provenance, 'INFERRED');
  assert.deepEqual(result.materialBreakdown, [
    { material: 'plastic', percentage: 85 },
    { material: 'paper', percentage: 15 },
  ]);

  await assert.rejects(
    () => classifyWasteImage({ imageBase64: pngBase64, mimeType: 'image/png' }, { apiKey: '' }),
    (error: unknown) => {
      assert.ok(error instanceof WasteImageAnalysisError);
      assert.equal(error.code, 'GEMINI_API_KEY_MISSING');
      return true;
    },
  );
});


test('Waste photo analysis retries transient Gemini capacity responses before succeeding', async () => {
  const pngBase64 = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 1]).toString('base64');
  let attempts = 0;
  const result = await classifyWasteImage(
    { imageBase64: pngBase64, mimeType: 'image/png' },
    {
      apiKey: 'unit-test-secret',
      retryDelayMs: 0,
      fetchImpl: async () => {
        attempts += 1;
        if (attempts === 1) {
          return new Response(JSON.stringify({ error: { status: 'UNAVAILABLE' } }), { status: 503 });
        }
        return new Response(JSON.stringify({
          candidates: [{ content: { parts: [{ text: JSON.stringify({
            category: 'Glass',
            confidence: 0.93,
            description: 'A clear glass jar is visible.',
            visibleMaterials: ['glass'],
            materialBreakdown: [{ material: 'glass', percentage: 100 }],
            alternatives: [],
          }) }] } }],
        }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      },
    },
  );

  assert.equal(attempts, 2);
  assert.equal(result.category, 'Glass');
  assert.equal(result.isDemo, false);
});

test('Waste photo analysis returns a specific, bounded diagnostic after Gemini capacity retries', async () => {
  const pngBase64 = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 1]).toString('base64');
  let attempts = 0;
  await assert.rejects(
    () => classifyWasteImage(
      { imageBase64: pngBase64, mimeType: 'image/png' },
      {
        apiKey: 'unit-test-secret',
        retryDelayMs: 0,
        fetchImpl: async () => {
          attempts += 1;
          return new Response(JSON.stringify({ error: { status: 'UNAVAILABLE', message: 'private upstream message' } }), { status: 503 });
        },
      },
    ),
    (error: unknown) => {
      assert.ok(error instanceof WasteImageAnalysisError);
      assert.equal(error.code, 'GEMINI_CAPACITY_UNAVAILABLE');
      assert.equal(error.httpStatus, 503);
      assert.equal(error.diagnostics.providerStatus, 503);
      assert.equal(error.diagnostics.providerCode, 'UNAVAILABLE');
      assert.equal(error.diagnostics.attempts, 3);
      assert.ok(!error.message.includes('private upstream message'));
      return true;
    },
  );
  assert.equal(attempts, 3);
});

test('Waste photo analysis distinguishes unavailable model configuration from transient service capacity', async () => {
  const pngBase64 = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 1]).toString('base64');
  await assert.rejects(
    () => classifyWasteImage(
      { imageBase64: pngBase64, mimeType: 'image/png' },
      {
        apiKey: 'unit-test-secret',
        fetchImpl: async () => new Response(JSON.stringify({ error: { status: 'NOT_FOUND' } }), { status: 404 }),
      },
    ),
    (error: unknown) => {
      assert.ok(error instanceof WasteImageAnalysisError);
      assert.equal(error.code, 'GEMINI_MODEL_UNAVAILABLE');
      assert.equal(error.diagnostics.providerStatus, 404);
      assert.equal(error.diagnostics.providerCode, 'NOT_FOUND');
      assert.equal(error.diagnostics.attempts, 1);
      return true;
    },
  );
});

test('Smart Waste Management Assistant (F14) Engine, Repository & API Integration', async (t) => {
  const tmpDir = path.resolve(process.cwd(), '.ecosphere-data-test-waste');
  if (fs.existsSync(tmpDir)) {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  const db = new BackendDatabase({ storageDir: tmpDir, dbPath: path.join(tmpDir, 'test.sqlite') });
  const repo = new WasteRepository(db.db);

  await t.test('Waste classification engine matches text rules', () => {
    // Hazardous
    const haz = classifyWasteText('pesticide chemical spill container');
    assert.equal(haz.category, 'Hazardous');
    assert.ok(haz.confidence >= 0.95);

    // Medical or sharps
    const med = classifyWasteText('abandoned syringe with needle in park');
    assert.equal(med.category, 'Medical or sharps');
    assert.ok(med.confidence >= 0.96);

    // E-waste
    const ewaste = classifyWasteText('broken laptop and lithium battery');
    assert.equal(ewaste.category, 'E-waste');
    assert.ok(ewaste.confidence >= 0.92);

    // Organic
    const org = classifyWasteText('vegetable scraps and banana peel compost');
    assert.equal(org.category, 'Organic');
    assert.ok(org.confidence >= 0.91);

    // Unknown fallback
    const unk = classifyWasteText('');
    assert.equal(unk.category, 'Mixed or unknown');

  });

  await t.test('WasteRepository seeds all 10 guidance rules with safety flags', () => {
    const rules = repo.getGuidanceRules();
    assert.equal(rules.length, 10);

    const hazRule = repo.getGuidanceRuleByCategory('Hazardous');
    assert.ok(hazRule);
    assert.equal(hazRule?.doNotTouchWarning, true);
    assert.ok(hazRule?.warningText?.includes('DO NOT TOUCH'));

    const medRule = repo.getGuidanceRuleByCategory('Medical or sharps');
    assert.ok(medRule);
    assert.equal(medRule?.doNotTouchWarning, true);
    assert.ok(medRule?.warningText?.includes('CRITICAL BIOHAZARD'));

    const plasticRule = repo.getGuidanceRuleByCategory('Plastic');
    assert.ok(plasticRule);
    assert.equal(plasticRule?.doNotTouchWarning, false);
    assert.ok(plasticRule?.handlingSteps.length > 0);
  });

  await t.test('Waste collection request lifecycle and invalid status transitions', () => {
    const req = repo.createCollectionRequest({
      reporterUid: 'waste-mem-1',
      category: 'Plastic',
      estimatedSize: 'Large / Truckload / Open Dump',
      locationName: 'North Lake Park',
      latitude: 37.77,
      longitude: -122.42,
      notes: 'Fly-tipping near trail',
    });

    assert.ok(req.id);
    assert.equal(req.status, 'Reported');
    assert.equal(req.category, 'Plastic');

    // Valid transition: Reported -> Acknowledged
    const ack = repo.updateCollectionStatus(req.id, 'Acknowledged');
    assert.equal(ack.status, 'Acknowledged');

    // Valid transition: Acknowledged -> Scheduled
    const sched = repo.updateCollectionStatus(req.id, 'Scheduled', {
      assignedCollector: 'EcoCrew Beta',
      scheduledDate: '2026-12-25',
    });
    assert.equal(sched.status, 'Scheduled');
    assert.equal(sched.assignedCollector, 'EcoCrew Beta');

    // Valid transition: Scheduled -> Collected
    const col = repo.updateCollectionStatus(req.id, 'Collected');
    assert.equal(col.status, 'Collected');
    assert.ok(col.collectedAt);

    // Invalid transition: Collected cannot go back to Reported
    assert.throws(() => {
      repo.updateCollectionStatus(req.id, 'Reported');
    }, /Invalid status transition/);
  });

  await t.test('Reduction logs and insights computation', () => {
    repo.createReductionLog({
      userUid: 'waste-mem-1',
      category: 'Organic',
      weightKg: 25.4,
      activityType: 'Community Clean-up',
      loggedDate: '2026-12-23',
    });

    repo.createReductionLog({
      userUid: 'waste-adm-1',
      category: 'Plastic',
      weightKg: 14.6,
      activityType: 'Home Composting',
      loggedDate: '2026-12-23',
    });

    const insights = repo.getInsightsSummary();
    assert.ok(insights.totalReportsCount >= 1);
    assert.ok(insights.totalCollectedCount >= 1);
    assert.ok(insights.totalWeightDivertedKg >= 40);
    assert.ok(insights.participationCount >= 2);
    assert.ok(insights.reportsByCategory.Plastic >= 1);
    assert.equal(insights.reductionByActivity['Community Clean-up'], 25.4);
  });

  await t.test('Waste API endpoints HTTP integration', async () => {
    const { url, close } = await startServer(db);

    try {
      // 1. GET guidance rules
      const gRes = await fetch(`${url}/api/v1/waste/guidance`);
      const gJson = await (gRes.json() as Promise<any>);
      assert.equal(gRes.status, 200);
      assert.equal(gJson.ok, true);
      assert.equal(gJson.rules.length, 10);

      // 2. POST identify text
      const idRes = await fetch(`${url}/api/v1/waste/identify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok-member' },
        body: JSON.stringify({ text: 'used chemical acid solvent' }),
      });
      const idJson = await (idRes.json() as Promise<any>);
      assert.equal(idRes.status, 200);
      assert.equal(idJson.result.category, 'Hazardous');

      // 3. Photo uploads require real image bytes and a supported MIME type.
      const photoRes = await fetch(`${url}/api/v1/waste/identify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok-member' },
        body: JSON.stringify({ isPhotoUpload: true, photoName: 'bottle.png' }),
      });
      const photoJson = await (photoRes.json() as Promise<any>);
      assert.equal(photoRes.status, 400);
      assert.equal(photoJson.error.code, 'IMAGE_REQUIRED');

      // 4. POST create collection request
      const colCreateRes = await fetch(`${url}/api/v1/waste/collections`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok-member' },
        body: JSON.stringify({
          category: 'Metal',
          estimatedSize: 'Medium / Bin',
          locationName: 'Harbor Pier 4',
          notes: 'Scrap metal cans by dock',
        }),
      });
      const colCreateJson = await (colCreateRes.json() as Promise<any>);
      assert.equal(colCreateRes.status, 201);
      assert.equal(colCreateJson.ok, true);
      const colId = colCreateJson.request.id;

      // 5. Non-admin member cannot advance status to Acknowledged
      const memPatchRes = await fetch(`${url}/api/v1/waste/collections/${colId}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok-member' },
        body: JSON.stringify({ status: 'Acknowledged' }),
      });
      assert.equal(memPatchRes.status, 403);

      // 6. Admin can advance status to Acknowledged
      const admPatchRes = await fetch(`${url}/api/v1/waste/collections/${colId}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok-admin' },
        body: JSON.stringify({ status: 'Acknowledged' }),
      });
      const admPatchJson = await (admPatchRes.json() as Promise<any>);
      assert.equal(admPatchRes.status, 200);
      assert.equal(admPatchJson.request.status, 'Acknowledged');

      // 7. POST reduction log
      const logRes = await fetch(`${url}/api/v1/waste/reduction-logs`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok-member' },
        body: JSON.stringify({
          category: 'Glass',
          weightKg: 18.2,
          activityType: 'Beach / River Clean-up',
        }),
      });
      const logJson = await (logRes.json() as Promise<any>);
      assert.equal(logRes.status, 201);
      assert.equal(logJson.ok, true);

      // 8. GET insights summary
      const insRes = await fetch(`${url}/api/v1/waste/insights`);
      const insJson = await (insRes.json() as Promise<any>);
      assert.equal(insRes.status, 200);
      assert.equal(insJson.ok, true);
      assert.ok(insJson.summary.totalReportsCount >= 2);
    } finally {
      await close();
    }
  });

  try {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  } catch {}
});
