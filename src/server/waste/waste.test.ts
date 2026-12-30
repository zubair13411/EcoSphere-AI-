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
import { classifyWasteText, classifyWastePhotoDemo } from './wasteEngine';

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
  app.use(express.json());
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

test('Smart Waste Management Assistant (F14) Engine, Repository & API Integration', async (t) => {
  const tmpDir = path.resolve(process.cwd(), '.ecosphere-data-test-waste');
  if (fs.existsSync(tmpDir)) {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  const db = new BackendDatabase({ storageDir: tmpDir, dbPath: path.join(tmpDir, 'test.sqlite') });
  const repo = new WasteRepository(db.db);

  await t.test('Waste classification engine matches keywords and handles demo fallback', () => {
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

    // Demo photo fallback
    const demo = classifyWastePhotoDemo('trash.jpg');
    assert.equal(demo.isDemo, true);
    assert.equal(demo.provenance, 'DEMO');
    assert.ok(demo.message?.includes('Image classification is not connected'));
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

      // 3. POST identify photo demo
      const photoRes = await fetch(`${url}/api/v1/waste/identify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok-member' },
        body: JSON.stringify({ isPhotoUpload: true, photoName: 'bottle.png' }),
      });
      const photoJson = await (photoRes.json() as Promise<any>);
      assert.equal(photoRes.status, 200);
      assert.equal(photoJson.result.isDemo, true);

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
