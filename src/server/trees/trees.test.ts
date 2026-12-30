import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';
import http from 'node:http';
import express from 'express';
import { createApiV1Router } from '../apiV1Router';
import { BackendDatabase } from '../db';
import type { TelemetryIngestionWorker } from '../mqttWorker';
import { TreeRepository, haversineDistanceMeters } from './treeRepository';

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
  'tok-admin': { uid: 'tree-adm-1', email: 'admin@ecosphere.test', emailVerified: true, displayName: 'Tree Admin' },
};

function startServer(db: BackendDatabase): Promise<{ url: string; close: () => Promise<void> }> {
  const now = new Date().toISOString();
  db.upsertUserFromPrincipal({ uid: 'tree-adm-1', email: 'admin@ecosphere.test', displayName: 'Tree Admin' });
  db.grantUserRole('tree-adm-1', 'admin', 'system', now);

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

test('Smart Tree Tracking (F12) Repository, Engine & API Integration', async (t) => {
  const tmpDir = path.resolve(process.cwd(), '.ecosphere-data-test-trees');
  if (fs.existsSync(tmpDir)) {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  const db = new BackendDatabase({ storageDir: tmpDir, dbPath: path.join(tmpDir, 'test.sqlite') });
  const repo = new TreeRepository(db.db);

  await t.test('Haversine distance calculation is accurate', () => {
    const dist = haversineDistanceMeters(0, 0, 0, 0.0001);
    assert.ok(dist > 10 && dist < 15);
  });

  await t.test('Tree registration and duplicate detection within 15m', () => {
    const t1 = repo.createTree({
      commonName: 'Banyan Tree',
      scientificName: 'Ficus benghalensis',
      identificationConfidence: 'Certain',
      plantingDate: '2024-05-20',
      planterDisplay: 'Ecology Lead',
      ownerUid: 'tree-adm-1',
      latitude: 12.9716,
      longitude: 77.5946,
      siteNote: 'Central park circle',
      condition: 'Healthy-looking',
      provenance: 'MEASURED',
    });

    assert.equal(t1.systemId, 'TR-0001');
    assert.equal(t1.commonName, 'Banyan Tree');

    const nearby = repo.findNearbyTrees(12.971601, 77.594601, 15);
    assert.equal(nearby.length, 1);
    assert.equal(nearby[0].id, t1.id);
  });

  await t.test('Observations, maintenance logs, and summary stats', () => {
    const trees = repo.getAllTrees();
    const treeId = trees[0].id;

    repo.addObservation(treeId, 'tree-adm-1', {
      observationDate: '2026-06-01',
      condition: 'Healthy-looking',
      heightM: 3.5,
      stemDiameterCm: 8.0,
      notes: 'Thriving canopy.',
    });

    repo.addMaintenance(treeId, 'tree-adm-1', {
      maintenanceDate: '2026-06-02',
      activity: 'mulching',
      notes: 'Added organic mulch layer.',
    });

    const stats = repo.getSummaryStats();
    assert.equal(stats.registeredCount, 1);
    assert.equal(stats.aliveCount, 1);
    assert.ok(stats.survivalSentence.includes('trees checked'));
  });

  await t.test('Server API endpoints integration', async () => {
    const { url, close } = await startServer(db);

    try {
      // GET summary
      const sumRes = await fetch(`${url}/api/v1/trees/summary`, {
        headers: { Authorization: 'Bearer tok-admin' },
      });
      const sumJson = await (sumRes.json() as Promise<any>);
      assert.equal(sumRes.status, 200);
      assert.equal(sumJson.ok, true);
      assert.equal(sumJson.stats.registeredCount, 1);

      // GET trees list
      const listRes = await fetch(`${url}/api/v1/trees`, {
        headers: { Authorization: 'Bearer tok-admin' },
      });
      const listJson = await (listRes.json() as Promise<any>);
      assert.equal(listRes.status, 200);
      assert.equal(listJson.trees.length, 1);

      // POST duplicate tree (< 15m) without override -> 409
      const dupRes = await fetch(`${url}/api/v1/trees`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok-admin' },
        body: JSON.stringify({
          commonName: 'Duplicate Banyan',
          scientificName: 'Ficus benghalensis',
          identificationConfidence: 'Probable',
          plantingDate: '2026-01-01',
          planterDisplay: 'Test',
          latitude: 12.9716,
          longitude: 77.5946,
          siteNote: 'Too close',
          condition: 'Healthy-looking',
          provenance: 'COMMUNITY-REPORTED',
        }),
      });
      assert.equal(dupRes.status, 409);

      // POST duplicate tree with override -> 201
      const overrideRes = await fetch(`${url}/api/v1/trees`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok-admin' },
        body: JSON.stringify({
          commonName: 'Duplicate Banyan',
          scientificName: 'Ficus benghalensis',
          identificationConfidence: 'Probable',
          plantingDate: '2026-01-01',
          planterDisplay: 'Test',
          latitude: 12.9716,
          longitude: 77.5946,
          siteNote: 'Distinct tree override',
          condition: 'Healthy-looking',
          provenance: 'COMMUNITY-REPORTED',
          allowDuplicateOverride: true,
        }),
      });
      const overrideJson = await overrideRes.json();
      if (overrideRes.status !== 201) {
        console.log('OVERRIDE ERROR JSON:', overrideJson);
      }
      assert.equal(overrideRes.status, 201);
    } finally {
      await close();
    }
  });

  try {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  } catch {}
});
