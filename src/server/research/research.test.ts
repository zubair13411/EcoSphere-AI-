import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';
import http from 'node:http';
import express from 'express';
import { createApiV1Router } from '../apiV1Router';
import { BackendDatabase } from '../db';
import type { TelemetryIngestionWorker } from '../mqttWorker';
import { ResearchRepository } from './researchRepository';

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
  'tok-admin': { uid: 'res-adm-1', email: 'admin@ecosphere.test', emailVerified: true, displayName: 'Hub Admin' },
  'tok-researcher': { uid: 'res-sci-1', email: 'researcher@ecosphere.test', emailVerified: true, displayName: 'Field Researcher' },
  'tok-member': { uid: 'res-mem-1', email: 'member@ecosphere.test', emailVerified: true, displayName: 'Community Member' },
};

function startServer(db: BackendDatabase): Promise<{ url: string; close: () => Promise<void> }> {
  const now = new Date().toISOString();
  db.upsertUserFromPrincipal({ uid: 'res-adm-1', email: 'admin@ecosphere.test', displayName: 'Hub Admin' });
  db.grantUserRole('res-adm-1', 'admin', 'system', now);

  db.upsertUserFromPrincipal({ uid: 'res-sci-1', email: 'researcher@ecosphere.test', displayName: 'Field Researcher' });
  db.grantUserRole('res-sci-1', 'researcher', 'system', now);

  db.upsertUserFromPrincipal({ uid: 'res-mem-1', email: 'member@ecosphere.test', displayName: 'Community Member' });
  db.grantUserRole('res-mem-1', 'member', 'system', now);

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

test('Open Environmental Research Hub (F15) Repository, Security & API Integration', async (t) => {
  const tmpDir = path.resolve(process.cwd(), '.ecosphere-data-test-research');
  if (fs.existsSync(tmpDir)) {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
  const dbPath = path.join(tmpDir, 'test.sqlite');

  let db = new BackendDatabase({ storageDir: tmpDir, dbPath });
  let repo = new ResearchRepository(db.db);

  await t.test('Migration 014 exists and seeds canonical research items and researcher profiles', () => {
    const mig = db.db
      .prepare("SELECT version FROM schema_migrations WHERE version = '014_f15_v1_research_hub'")
      .get() as { version: string } | undefined;
    assert.equal(mig?.version, '014_f15_v1_research_hub');

    const { items, total } = repo.getPublishedItems({ limit: 50 });
    assert.ok(total >= 5);
    assert.ok(items.some((i) => i.id === 'DEMO_RES_01'));
    assert.ok(items[0].origin);
    assert.ok(items[0].observedAt);

    const facets = repo.getFacetsSummary();
    assert.equal(facets.totalPublished, total);
    assert.ok((facets.types.dataset || 0) >= 1);

    const profiles = repo.getResearcherProfiles();
    assert.ok(profiles.length >= 2);
  });

  await t.test('Submission validation enforces rights confirmation and required fields', () => {
    assert.throws(() => {
      repo.createSubmission(
        {
          type: 'article',
          title: 'Unconfirmed Rights Paper',
          authors: ['Dr. Test'],
          abstract: 'Test abstract',
          licence: 'CC-BY-4.0',
          rightsConfirmed: false,
        },
        'res-sci-1',
      );
    }, /confirm rights/);

    assert.throws(() => {
      repo.createSubmission(
        {
          type: 'article',
          title: '',
          authors: ['Dr. Test'],
          abstract: 'Test abstract',
          licence: 'CC-BY-4.0',
          rightsConfirmed: true,
        },
        'res-sci-1',
      );
    }, /mandatory/);
  });

  await t.test('HTTP API: Public discovery, RBAC submission/review, saved items/searches, downloads & broken link reports', async () => {
    const { url, close } = await startServer(db);

    try {
      // 1. Public list & query filtering without auth
      const pubRes = await fetch(`${url}/api/v1/research/items?type=dataset&limit=10`);
      const pubJson = await (pubRes.json() as Promise<any>);
      assert.equal(pubRes.status, 200);
      assert.equal(pubJson.ok, true);
      assert.ok(pubJson.items.length >= 1);
      assert.ok(pubJson.items.every((i: any) => i.type === 'dataset'));

      // 2. Public facets & researchers
      const facRes = await fetch(`${url}/api/v1/research/facets`);
      assert.equal(facRes.status, 200);

      const profRes = await fetch(`${url}/api/v1/research/researchers/demo-researcher-1`);
      const profJson = await (profRes.json() as Promise<any>);
      assert.equal(profRes.status, 200);
      assert.equal(profJson.profile.id, 'demo-researcher-1');

      // 3. Unauthenticated saved-items rejected
      const unauthSavedRes = await fetch(`${url}/api/v1/research/my/saved-items`);
      assert.equal(unauthSavedRes.status, 401);

      // 4. Verified member can submit a research resource for independent review
      const memSubRes = await fetch(`${url}/api/v1/research/submissions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok-member' },
        body: JSON.stringify({
          type: 'article',
          title: 'Community River Quality Observation',
          authors: ['Community Member'],
          abstract: 'A field observation with documented location and sampling date.',
          licence: 'CC-BY-4.0',
          rightsConfirmed: true,
        }),
      });
      const memSubJson = await (memSubRes.json() as Promise<any>);
      assert.equal(memSubRes.status, 201);
      assert.equal(memSubJson.submission.status, 'SUBMITTED');

      const adminOwnSubRes = await fetch(`${url}/api/v1/research/submissions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok-admin' },
        body: JSON.stringify({
          type: 'report',
          title: 'Admin Authored Research Report',
          authors: ['Hub Admin'],
          abstract: 'Admin-authored item that must be reviewed by another administrator.',
          licence: 'CC-BY-4.0',
          rightsConfirmed: true,
        }),
      });
      const adminOwnSub = await (adminOwnSubRes.json() as Promise<any>);
      assert.equal(adminOwnSubRes.status, 201);
      const adminSelfReviewRes = await fetch(`${url}/api/v1/research/admin/submissions/${adminOwnSub.submission.id}/review`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok-admin' },
        body: JSON.stringify({ decision: 'PUBLISHED', reviewerNotes: 'Self approval attempt' }),
      });
      assert.equal(adminSelfReviewRes.status, 403);

      // 5. Researcher submits a downloadable dataset -> status SUBMITTED
      const sciSubRes = await fetch(`${url}/api/v1/research/submissions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok-researcher' },
        body: JSON.stringify({
          type: 'dataset',
          title: 'Basin Nitrate & Turbidity 2026 Dataset',
          authors: ['Field Researcher'],
          abstract: 'High-frequency nitrate monitoring dataset with formula-safe CSV export.',
          licence: 'CC0-1.0',
          researchCategory: 'Water Quality',
          region: 'Upper Valley',
          year: 2026,
          availability: 'Open sample',
          rightsConfirmed: true,
          variableDictionary: [
            { name: 'station_id', description: 'Station', unit: 'code', type: 'code', missingCode: 'NULL' },
            { name: 'nitrate_mg_l', description: 'Nitrate', unit: 'mg/L', type: 'number', missingCode: 'NULL' },
            { name: 'notes', description: 'Field note', unit: 'text', type: 'string', missingCode: 'NULL' },
          ],
          previewRows: [
            { station_id: 'STN-01', nitrate_mg_l: 2.4, notes: '=1+1' },
            { station_id: 'STN-02', nitrate_mg_l: null, notes: 'Normal, clean' },
          ],
          files: [{ name: 'basin-nitrate.csv', format: 'CSV', sizeLabel: '1.2 KB', isAvailable: true }],
        }),
      });
      const sciSubJson = await (sciSubRes.json() as Promise<any>);
      assert.equal(sciSubRes.status, 201);
      assert.equal(sciSubJson.submission.status, 'SUBMITTED');
      const subId = sciSubJson.submission.id;

      // 6. Unpublished submission is hidden from public detail endpoint
      const hiddenRes = await fetch(`${url}/api/v1/research/items/${subId}`);
      assert.equal(hiddenRes.status, 404);

      // 7. Researcher cannot review/publish their own submission (403)
      const sciReviewRes = await fetch(`${url}/api/v1/research/admin/submissions/${subId}/review`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok-researcher' },
        body: JSON.stringify({ decision: 'PUBLISHED', reviewerNotes: 'Self approve' }),
      });
      assert.equal(sciReviewRes.status, 403);

      // 8. Admin lists moderation queue and publishes submission
      const admQueueRes = await fetch(`${url}/api/v1/research/admin/submissions?status=SUBMITTED`, {
        headers: { Authorization: 'Bearer tok-admin' },
      });
      const admQueueJson = await (admQueueRes.json() as Promise<any>);
      assert.equal(admQueueRes.status, 200);
      assert.ok(admQueueJson.submissions.some((s: any) => s.id === subId));

      const admPubRes = await fetch(`${url}/api/v1/research/admin/submissions/${subId}/review`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok-admin' },
        body: JSON.stringify({ decision: 'PUBLISHED', reviewerNotes: 'Provenance and CC0 verified.' }),
      });
      const admPubJson = await (admPubRes.json() as Promise<any>);
      assert.equal(admPubRes.status, 200);
      assert.equal(admPubJson.submission.status, 'PUBLISHED');

      // 9. Published dataset now appears publicly and CSV download works with formula guard
      const visibleRes = await fetch(`${url}/api/v1/research/items/${subId}`);
      assert.equal(visibleRes.status, 200);

      const dlRes = await fetch(`${url}/api/v1/research/items/${subId}/download/0`);
      assert.equal(dlRes.status, 200);
      const csvText = await dlRes.text();
      assert.ok(csvText.includes('station_id,nitrate_mg_l,notes'));
      assert.ok(csvText.includes("'=1+1"), 'Formula injection guard must prefix leading =');
      assert.ok(csvText.includes('"Normal, clean"'));

      // 10. Unavailable demo dataset download returns 404
      const unavailDlRes = await fetch(`${url}/api/v1/research/items/DEMO_RES_01/download/0`);
      assert.equal(unavailDlRes.status, 404);

      // 11. Member saves item and saved search, isolated from other users
      const saveItemRes = await fetch(`${url}/api/v1/research/my/saved-items/${subId}`, {
        method: 'POST',
        headers: { Authorization: 'Bearer tok-member' },
      });
      assert.equal(saveItemRes.status, 201);

      const mySavedRes = await fetch(`${url}/api/v1/research/my/saved-items`, {
        headers: { Authorization: 'Bearer tok-member' },
      });
      const mySavedJson = await (mySavedRes.json() as Promise<any>);
      assert.equal(mySavedRes.status, 200);
      assert.equal(mySavedJson.saved.length, 1);
      assert.equal(mySavedJson.saved[0].itemId, subId);

      // Admin's saved list must NOT include member's saved item
      const admSavedRes = await fetch(`${url}/api/v1/research/my/saved-items`, {
        headers: { Authorization: 'Bearer tok-admin' },
      });
      const admSavedJson = await (admSavedRes.json() as Promise<any>);
      assert.equal(admSavedJson.saved.length, 0);

      const saveSearchRes = await fetch(`${url}/api/v1/research/my/saved-searches`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok-member' },
        body: JSON.stringify({ title: 'Nitrate datasets', query: { q: 'nitrate', type: 'dataset' } }),
      });
      assert.equal(saveSearchRes.status, 201);
      const searchId = (await (saveSearchRes.json() as Promise<any>)).search.id;

      const listSearchRes = await fetch(`${url}/api/v1/research/my/saved-searches`, {
        headers: { Authorization: 'Bearer tok-member' },
      });
      assert.equal((await (listSearchRes.json() as Promise<any>)).searches.length, 1);

      const delSearchRes = await fetch(`${url}/api/v1/research/my/saved-searches/${searchId}`, {
        method: 'DELETE',
        headers: { Authorization: 'Bearer tok-member' },
      });
      assert.equal(delSearchRes.status, 200);

      // 12. Broken link reporting
      const blkRes = await fetch(`${url}/api/v1/research/items/${subId}/report-link`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ notes: 'HTTP 404 on external DOI' }),
      });
      assert.equal(blkRes.status, 200);
      const updatedAfterBlk = repo.getItemById(subId);
      assert.equal(updatedAfterBlk?.hasBrokenSourceLink, true);
    } finally {
      await close();
    }
  });

  await t.test('Database restart recovery preserves published submissions and saved bookmarks', () => {
    db.close();
    db = new BackendDatabase({ storageDir: tmpDir, dbPath });
    repo = new ResearchRepository(db.db);

    const { items } = repo.getPublishedItems({ q: 'Nitrate' });
    assert.equal(items.length, 1);
    assert.equal(items[0].title, 'Basin Nitrate & Turbidity 2026 Dataset');

    const saved = repo.getSavedItems('res-mem-1');
    assert.equal(saved.length, 1);
    assert.equal(saved[0].item?.title, 'Basin Nitrate & Turbidity 2026 Dataset');
    db.close();
  });

  try {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  } catch {}
});
