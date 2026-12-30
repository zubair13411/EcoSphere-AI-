import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';
import http from 'node:http';
import express from 'express';
import { createApiV1Router } from '../apiV1Router';
import { BackendDatabase } from '../db';
import type { TelemetryIngestionWorker } from '../mqttWorker';
import { RecommendationRepository } from './recommendationRepository';
import { checkSafetyRules } from './recommendationEngine';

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
  'tok-admin': { uid: 'rec-adm-1', email: 'admin@ecosphere.test', emailVerified: true, displayName: 'Rec Admin' },
};

function startServer(db: BackendDatabase): Promise<{ url: string; close: () => Promise<void> }> {
  const now = new Date().toISOString();
  db.upsertUserFromPrincipal({ uid: 'rec-adm-1', email: 'admin@ecosphere.test', displayName: 'Rec Admin' });
  db.grantUserRole('rec-adm-1', 'admin', 'system', now);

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

test('AI Green Recommendation Engine (F13) Repository & API Integration', async (t) => {
  const tmpDir = path.resolve(process.cwd(), '.ecosphere-data-test-recs');
  if (fs.existsSync(tmpDir)) {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  const db = new BackendDatabase({ storageDir: tmpDir, dbPath: path.join(tmpDir, 'test.sqlite') });
  const repo = new RecommendationRepository(db.db);

  await t.test('Safety rule validation blocks hazardous issues', () => {
    const safe = checkSafetyRules('Urban heat island temperatures');
    assert.equal(safe.isSafetyWarning, false);

    const unsafe = checkSafetyRules('Hazardous chemical waste spill in river');
    assert.equal(unsafe.isSafetyWarning, true);
    assert.ok(unsafe.safetyMessage?.includes('Contact the responsible authority'));
  });

  await t.test('Repository generates recommendations and stores request', () => {
    const res = repo.createRequestAndGenerate({
      userUid: 'rec-adm-1',
      locationName: 'North Park',
      issue: 'Urban heat island effect',
      budgetLevel: 'Moderate',
      peopleAvailable: '6-20',
      timeframe: '1-3 months',
    });

    assert.ok(res.request.id);
    assert.ok(res.recommendations.length > 0);
    assert.equal(res.recommendations[0].title.length > 0, true);
  });

  await t.test('Server API endpoints integration', async () => {
    const { url, close } = await startServer(db);

    try {
      // POST generate recommendations
      const genRes = await fetch(`${url}/api/v1/recommendations/generate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok-admin' },
        body: JSON.stringify({
          locationName: 'East River Bank',
          issue: 'Stormwater runoff surge',
          budgetLevel: 'Low',
          peopleAvailable: '1-5',
          timeframe: 'Immediate',
        }),
      });
      const genJson = await (genRes.json() as Promise<any>);
      assert.equal(genRes.status, 201);
      assert.equal(genJson.ok, true);
      assert.ok(genJson.recommendations.length > 0);

      const recId = genJson.recommendations[0].id;

      // GET detail
      const detailRes = await fetch(`${url}/api/v1/recommendations/${recId}`, {
        headers: { Authorization: 'Bearer tok-admin' },
      });
      const detailJson = await (detailRes.json() as Promise<any>);
      assert.equal(detailRes.status, 200);
      assert.equal(detailJson.ok, true);
      assert.equal(detailJson.recommendation.id, recId);

      // POST feedback
      const fbRes = await fetch(`${url}/api/v1/recommendations/${recId}/feedback`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok-admin' },
        body: JSON.stringify({ isHelpful: true, reason: 'Very clear guidance.' }),
      });
      const fbJson = await (fbRes.json() as Promise<any>);
      assert.equal(fbRes.status, 200);
      assert.equal(fbJson.ok, true);
    } finally {
      await close();
    }
  });

  try {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  } catch {}
});
