import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import express from 'express';
import { createApiV1Router } from '../apiV1Router';
import { BackendDatabase } from '../db';
import type { TelemetryIngestionWorker } from '../mqttWorker';
import {
  buildConditionOverview,
  buildDiscreteSeries,
  escapeCsvCell,
  formatSoilSamplesCsv,
  parseRfc4180Csv,
  validateSoilSampleInput,
} from './soilEngine';
import type { SoilParameterRangeRecord, SoilSampleRecord } from './soilTypes';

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

const TOKENS: Record<
  string,
  { uid: string; email: string; emailVerified: boolean; displayName: string }
> = {
  'tok-member': { uid: 'soil-member-1', email: 'm@ecosphere.test', emailVerified: true, displayName: 'Member' },
  'tok-researcher': { uid: 'soil-res-1', email: 'r@ecosphere.test', emailVerified: true, displayName: 'Researcher' },
  'tok-reviewer': { uid: 'soil-rev-1', email: 'v@ecosphere.test', emailVerified: true, displayName: 'Reviewer' },
  'tok-admin': { uid: 'soil-adm-1', email: 'a@ecosphere.test', emailVerified: true, displayName: 'Admin' },
};

function startServer(db: BackendDatabase): Promise<{ url: string; close: () => Promise<void> }> {
  const now = new Date().toISOString();
  for (const u of Object.values(TOKENS)) {
    db.upsertUserFromPrincipal({ uid: u.uid, email: u.email, displayName: u.displayName });
  }
  db.grantUserRole('soil-res-1', 'researcher', 'system', now);
  db.grantUserRole('soil-rev-1', 'reviewer', 'system', now);
  db.grantUserRole('soil-adm-1', 'admin', 'system', now);

  const app = express();
  app.use(express.json({ limit: '10mb' }));
  app.use(
    '/api/v1',
    createApiV1Router({
      db,
      mqttWorker: makeMockMqttWorker(),
      verifyToken: async (tok) => {
        const claims = TOKENS[tok];
        if (!claims) throw new Error('Invalid token');
        return claims;
      },
    }),
  );

  return new Promise((resolve) => {
    const server = http.createServer(app);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address() as { port: number };
      resolve({
        url: `http://127.0.0.1:${addr.port}/api/v1`,
        close: () => new Promise((done) => server.close(() => done())),
      });
    });
  });
}

test('soilEngine validates pH, moisture basis, method, units, and IMPORTED provider', () => {
  const badPh = validateSoilSampleInput({
    sampledAt: '2026-12-01T10:00:00Z',
    depthCm: 15,
    parameter: 'ph',
    value: 15.1,
    method: '1:2.5 soil:water suspension',
  });
  assert.equal(badPh.valid, false);
  assert.equal(badPh.errors[0].message, 'pH must be between 0 and 14.');

  const missingBasis = validateSoilSampleInput({
    sampledAt: '2026-12-01T10:00:00Z',
    depthCm: 15,
    parameter: 'moisture',
    value: 25,
    method: 'TDR probe',
  });
  assert.equal(missingBasis.valid, false);
  assert.match(missingBasis.errors[0].message, /VOLUMETRIC/i);

  const missingProvider = validateSoilSampleInput({
    sampledAt: '2026-12-01T10:00:00Z',
    depthCm: 15,
    parameter: 'ec',
    value: 0.4,
    method: '1:5 soil:water extract',
    dataOrigin: 'IMPORTED',
  });
  assert.equal(missingProvider.valid, false);
  assert.match(missingProvider.errors[0].message, /provider/i);

  const goodPh = validateSoilSampleInput({
    sampledAt: '2026-12-01T10:00:00Z',
    depthCm: 15,
    parameter: 'ph',
    value: 6.4,
    unit: 'pH',
    method: '1:2.5 soil:water suspension',
  });
  assert.equal(goodPh.valid, true);
  assert.equal(goodPh.normalized?.value, 6.4);
});

test('buildConditionOverview hides nutrients when absent and separates moisture bases without composite score', () => {
  const baseSample = (overrides: Partial<SoilSampleRecord>): SoilSampleRecord => ({
    id: 's1',
    siteId: 'site-1',
    sampledAt: '2026-12-01T10:00:00Z',
    depthCm: 15,
    depthLabel: '15 cm',
    parameter: 'ph',
    value: 6.5,
    unit: 'pH',
    moistureBasis: null,
    method: '1:2.5 water',
    extractMethod: '',
    instrumentOrLab: '',
    dataOrigin: 'MEASURED',
    providerName: '',
    qualityStatus: 'NOT_ASSESSED',
    qualityFlags: [],
    note: '',
    attachmentName: null,
    attachmentMime: null,
    attachmentSizeBytes: null,
    attachmentSha256: null,
    attachmentStorageName: null,
    importBatchId: null,
    idempotencyKey: null,
    supersedesSampleId: null,
    recordedByUid: 'u1',
    recordedByRole: 'researcher',
    isDemo: false,
    isSimulated: false,
    createdAt: '2026-12-01T10:00:00Z',
    updatedAt: '2026-12-01T10:00:00Z',
    ...overrides,
  });

  const ranges: SoilParameterRangeRecord[] = [
    {
      id: 'r1',
      siteId: 'site-1',
      parameter: 'ph',
      unit: 'pH',
      moistureBasis: null,
      depthCm: 15,
      minValue: 5.5,
      maxValue: 7.0,
      referenceStandard: 'Guide',
      configuredByUid: 'admin',
      createdAt: '2026-12-01T00:00:00Z',
      updatedAt: '2026-12-01T00:00:00Z',
    },
  ];

  const onePh = buildConditionOverview('site-1', [baseSample({ parameter: 'ph', value: 6.5 })], ranges);
  assert.equal(onePh.hasNutrients, false);
  assert.equal(onePh.nutrientMessage, 'Nutrient data not collected at this site');
  assert.equal(onePh.items.length, 4);
  const phCard = onePh.items.find((i) => i.parameter === 'ph')!;
  assert.equal(phCard.statusLabel, 'Within configured range');
  assert.equal(phCard.trendAvailable, false);
  assert.equal(phCard.trendMessage, 'At least two samples are needed to show change.');

  const mixed = buildDiscreteSeries(
    [
      baseSample({ id: 'm1', parameter: 'moisture', value: 24, unit: '%', moistureBasis: 'VOLUMETRIC', method: 'TDR probe' }),
      baseSample({ id: 'm2', parameter: 'moisture', value: 18, unit: '%', moistureBasis: 'GRAVIMETRIC', method: 'Oven-dry' }),
    ],
    'moisture',
  );
  assert.equal(mixed.mixedMethodsWarning, true);
  assert.equal(mixed.series.length, 2);
});

test('CSV parser handles RFC 4180 quotes and neutralizes spreadsheet formulas', () => {
  const rows = parseRfc4180Csv('a,b,c\n"hello, world","quote ""test""",=SUM(1+1)');
  assert.equal(rows.length, 2);
  assert.equal(rows[1][0], 'hello, world');
  assert.equal(rows[1][1], 'quote "test"');
  assert.equal(escapeCsvCell('=CMD()'), "'=CMD()");
  const csv = formatSoilSamplesCsv(
    [
      {
        id: 'x1',
        siteId: 's1',
        sampledAt: '2026-12-01T00:00:00Z',
        depthCm: 15,
        depthLabel: '15 cm',
        parameter: 'ph',
        value: 6.2,
        unit: 'pH',
        moistureBasis: null,
        method: '1:2.5 water',
        extractMethod: '',
        instrumentOrLab: '',
        dataOrigin: 'MEASURED',
        providerName: '',
        qualityStatus: 'NOT_ASSESSED',
        qualityFlags: [],
        note: '=1+1',
        attachmentName: null,
        attachmentMime: null,
        attachmentSizeBytes: null,
        attachmentSha256: null,
        attachmentStorageName: null,
        importBatchId: null,
        idempotencyKey: null,
        supersedesSampleId: null,
        recordedByUid: 'u1',
        recordedByRole: 'researcher',
        isDemo: false,
        isSimulated: false,
        createdAt: '2026-12-01T00:00:00Z',
        updatedAt: '2026-12-01T00:00:00Z',
      },
    ],
    'Site A',
  );
  assert.match(csv, /'=1\+1/);
});

test('Three acceptance cycles: Cycle 1 (Primary), Cycle 2 (CSV/Nutrients/Ranges/Restart), Cycle 3 (Security/Corrections/Recovery)', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ecosphere-f09-test-'));
  const dbPath = path.join(tmpDir, 'test.sqlite');
  let db = new BackendDatabase({ dbPath, storageDir: tmpDir });
  let srv = await startServer(db);

  const req = async (
    route: string,
    options?: { method?: string; token?: string; body?: unknown },
  ) => {
    const headers: Record<string, string> = {};
    if (options?.token) headers.Authorization = `Bearer ${options.token}`;
    if (options?.body !== undefined) headers['Content-Type'] = 'application/json';
    const resp = await fetch(`${srv.url}${route}`, {
      method: options?.method ?? 'GET',
      headers,
      body: options?.body !== undefined ? JSON.stringify(options.body) : undefined,
    });
    const text = await resp.text();
    let json: Record<string, unknown> | null = null;
    try {
      json = JSON.parse(text) as Record<string, unknown>;
    } catch {
      json = null;
    }
    return { status: resp.status, headers: resp.headers, text, json };
  };

  try {
    // Migration check
    const mig = db.db
      .prepare("SELECT version FROM schema_migrations WHERE version = '008_f09_v1_soil_health'")
      .get() as { version: string } | undefined;
    assert.equal(mig?.version, '008_f09_v1_soil_health');

    // Empty state
    const emptyRes = await req('/monitoring/soil/sites');
    assert.equal(emptyRes.status, 200);
    assert.equal(emptyRes.json?.emptyMessage, 'No soil monitoring sites yet.');

    // =========================================================================
    // CYCLE 1 — Complete Primary Workflow + F08 Ledger Verification
    // =========================================================================
    const createSite1 = await req('/monitoring/soil/sites', {
      method: 'POST',
      token: 'tok-researcher',
      body: {
        name: 'Terrace Plot B',
        region: 'Upper Basin',
        lat: 23.8902,
        lng: 90.3911,
        precisionM: 25,
        soilTexture: 'Silt loam',
      },
    });
    assert.equal(createSite1.status, 201);
    const site1Id = (createSite1.json?.site as { id: string }).id;

    // First pH sample -> saved as NOT_ASSESSED, single-sample trend guard
    const smp1 = await req(`/monitoring/soil/sites/${site1Id}/samples`, {
      method: 'POST',
      token: 'tok-researcher',
      body: {
        sampledAt: '2026-12-01T08:00:00Z',
        depthCm: 15,
        parameter: 'ph',
        value: 6.4,
        unit: 'pH',
        method: '1:2.5 soil:water suspension',
        instrumentOrLab: 'Hanna HI98190',
      },
    });
    assert.equal(smp1.status, 201);
    assert.equal(smp1.json?.message, 'Sample added to Terrace Plot B.');
    assert.equal((smp1.json?.sample as SoilSampleRecord).qualityStatus, 'NOT_ASSESSED');

    const detail1 = await req(`/monitoring/soil/sites/${site1Id}?parameter=ph`);
    assert.equal(detail1.status, 200);
    assert.equal(detail1.json?.hasNutrients, false);
    assert.equal(detail1.json?.nutrientMessage, 'Nutrient data not collected at this site');
    assert.equal(
      (detail1.json?.chart as { singleSampleMessage: string | null }).singleSampleMessage,
      'At least two samples are needed to show change.',
    );

    // Add second pH sample -> trend becomes available
    const smp2 = await req(`/monitoring/soil/sites/${site1Id}/samples`, {
      method: 'POST',
      token: 'tok-researcher',
      body: {
        sampledAt: '2026-12-10T08:00:00Z',
        depthCm: 15,
        parameter: 'ph',
        value: 6.6,
        unit: 'pH',
        method: '1:2.5 soil:water suspension',
      },
    });
    assert.equal(smp2.status, 201);

    // Check F08 ledger recorded soil_sample events & chain is VERIFIED
    const ledgerVerify1 = await req('/evidence/ledger/verify?mode=full', {
      token: 'tok-researcher',
    });
    assert.equal(ledgerVerify1.status, 200);
    assert.equal((ledgerVerify1.json?.verification as { status: string }).status, 'VERIFIED');
    const smp1DetailLedger = await req(`/evidence/ledger/events?sourceType=soil_sample&sourceRecordId=${(smp1.json?.sample as SoilSampleRecord).id}`, {
      token: 'tok-researcher',
    });
    assert.equal(smp1DetailLedger.status, 200);
    assert.equal((smp1DetailLedger.json?.events as unknown[]).length, 1);

    // =========================================================================
    // CYCLE 2 — Ranges, Mixed Methods, Lab CSV Import, Nutrients, Export, Restart
    // =========================================================================
    const rangeRes = await req('/monitoring/soil/ranges', {
      method: 'POST',
      token: 'tok-admin',
      body: { siteId: site1Id, parameter: 'ph', unit: 'pH', depthCm: 15, minValue: 5.5, maxValue: 6.5, referenceStandard: 'FAO Guide' },
    });
    assert.equal(rangeRes.status, 201);

    // Latest pH 6.6 is OUTSIDE configured 5.5–6.5 range
    const detail2 = await req(`/monitoring/soil/sites/${site1Id}?parameter=ph`);
    const phOverview = (detail2.json?.conditionOverview as Array<{ parameter: string; statusLabel: string }>).find((i) => i.parameter === 'ph')!;
    assert.equal(phOverview.statusLabel, 'Outside configured range');

    // Separate moisture bases -> warning + 2 series
    await req(`/monitoring/soil/sites/${site1Id}/samples`, {
      method: 'POST',
      token: 'tok-researcher',
      body: { sampledAt: '2026-12-05T08:00:00Z', depthCm: 15, parameter: 'moisture', value: 27.5, unit: '%', moistureBasis: 'VOLUMETRIC', method: 'TDR probe' },
    });
    await req(`/monitoring/soil/sites/${site1Id}/samples`, {
      method: 'POST',
      token: 'tok-researcher',
      body: { sampledAt: '2026-12-06T08:00:00Z', depthCm: 15, parameter: 'moisture', value: 19.2, unit: '%', moistureBasis: 'GRAVIMETRIC', method: 'Oven-dry 105C' },
    });
    const mDetail = await req(`/monitoring/soil/sites/${site1Id}?parameter=moisture`);
    assert.equal((mDetail.json?.chart as { mixedMethodsWarning: boolean }).mixedMethodsWarning, true);
    assert.equal((mDetail.json?.chart as { series: unknown[] }).series.length, 2);

    // Lab CSV import with nutrients + 1 invalid row
    const csvPayload = [
      'sampled_at,depth_cm,parameter,value,unit,moisture_basis,method,note',
      '2026-12-08T09:00:00Z,15,nitrogen,42,mg/kg,,KCl extract,Lab run 1',
      '2026-12-08T09:00:00Z,15,organic_carbon,1.8,%,,Dry combustion,=malicious()',
      '2026-12-08T09:00:00Z,15,ph,19,pH,,1:2.5 water,Bad pH',
    ].join('\n');

    const impRes = await req(`/monitoring/soil/sites/${site1Id}/import-csv`, {
      method: 'POST',
      token: 'tok-researcher',
      body: { providerName: 'Regional Soil Lab', fileName: 'batch1.csv', csvText: csvPayload },
    });
    assert.equal(impRes.status, 201);
    assert.equal(impRes.json?.createdCount, 2);
    assert.equal((impRes.json?.errors as unknown[]).length, 1);

    // Duplicate CSV re-import deduplicates cleanly
    const impDup = await req(`/monitoring/soil/sites/${site1Id}/import-csv`, {
      method: 'POST',
      token: 'tok-researcher',
      body: { providerName: 'Regional Soil Lab', fileName: 'batch1.csv', csvText: csvPayload },
    });
    assert.equal(impDup.json?.createdCount, 0);
    assert.equal(impDup.json?.deduplicatedCount, 2);

    // Nutrients now rendered!
    const nutDetail = await req(`/monitoring/soil/sites/${site1Id}`);
    assert.equal(nutDetail.json?.hasNutrients, true);

    // Export CSV with SHA-256 and formula neutralization
    const expCsv = await req(`/monitoring/soil/sites/${site1Id}/export?format=csv`);
    assert.equal(expCsv.status, 200);
    assert.ok(expCsv.headers.get('x-artifact-sha256'));
    assert.match(expCsv.text, /'=malicious\(\)/);

    // Reopen SQLite DB -> verify persistence
    await srv.close();
    db.close();
    db = new BackendDatabase({ dbPath, storageDir: tmpDir });
    srv = await startServer(db);
    const afterRestart = await req(`/monitoring/soil/sites/${site1Id}`);
    assert.equal(afterRestart.status, 200);
    assert.equal(afterRestart.json?.totalSamples, 6);

    // =========================================================================
    // CYCLE 3 — Security, Validation, Privacy, Corrections, Attachments, Recovery
    // =========================================================================
    const unauth = await req('/monitoring/soil/sites', { method: 'POST', body: { name: 'X', region: 'Y', lat: 0, lng: 0 } });
    assert.equal(unauth.status, 401);

    const memberWrite = await req('/monitoring/soil/sites', {
      method: 'POST',
      token: 'tok-member',
      body: { name: 'No', region: 'No', lat: 0, lng: 0 },
    });
    assert.equal(memberWrite.status, 403);

    const resRange = await req('/monitoring/soil/ranges', {
      method: 'POST',
      token: 'tok-researcher',
      body: { parameter: 'ph', unit: 'pH', minValue: 5, maxValue: 7 },
    });
    assert.equal(resRange.status, 403);

    const badPhApi = await req(`/monitoring/soil/sites/${site1Id}/samples`, {
      method: 'POST',
      token: 'tok-researcher',
      body: { sampledAt: '2026-12-11T08:00:00Z', depthCm: 15, parameter: 'ph', value: 15.2, unit: 'pH', method: '1:2.5 water' },
    });
    assert.equal(badPhApi.status, 400);
    assert.equal((badPhApi.json?.error as { message: string }).message, 'pH must be between 0 and 14.');

    // Restricted site privacy check
    const restrictedRes = await req('/monitoring/soil/sites', {
      method: 'POST',
      token: 'tok-admin',
      body: { name: 'Private Plot', region: 'Restricted', lat: 24.1, lng: 90.2, privacyMode: 'restricted_organization' },
    });
    const privId = (restrictedRes.json?.site as { id: string }).id;
    const anonPriv = await req(`/monitoring/soil/sites/${privId}`);
    assert.equal(anonPriv.status, 403);
    const memberPriv = await req(`/monitoring/soil/sites/${privId}`, { token: 'tok-member' });
    assert.equal(memberPriv.status, 403);
    const revPriv = await req(`/monitoring/soil/sites/${privId}`, { token: 'tok-reviewer' });
    assert.equal(revPriv.status, 200);

    // Append-only correction supersedes original
    const origId = (smp2.json?.sample as SoilSampleRecord).id;
    const corrRes = await req(`/monitoring/soil/sites/${site1Id}/samples/${origId}/correct`, {
      method: 'POST',
      token: 'tok-researcher',
      body: { value: 6.3, note: 'Transcription typo corrected' },
    });
    assert.equal(corrRes.status, 201);
    assert.equal(corrRes.json?.supersededSampleId, origId);

    // Safe attachment upload/download with nosniff
    const newId = (corrRes.json?.sample as SoilSampleRecord).id;
    const attContent = Buffer.from('Lab report line 1', 'utf8').toString('base64');
    const attUp = await req(`/monitoring/soil/sites/${site1Id}/samples/${newId}/attachment`, {
      method: 'POST',
      token: 'tok-researcher',
      body: { fileName: '../../evil.txt', mimeType: 'text/plain', contentBase64: attContent },
    });
    assert.equal(attUp.status, 200);
    assert.equal((attUp.json?.sample as SoilSampleRecord).attachmentName, 'evil.txt');
    const attDown = await req(`/monitoring/soil/sites/${site1Id}/samples/${newId}/attachment`);
    assert.equal(attDown.status, 200);
    assert.equal(attDown.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(attDown.text, 'Lab report line 1');

    // Final F08 ledger chain integrity check
    const finalLedger = await req('/evidence/ledger/verify?mode=full', {
      token: 'tok-admin',
    });
    assert.equal(finalLedger.status, 200);
    assert.equal((finalLedger.json?.verification as { status: string }).status, 'VERIFIED');
  } finally {
    await srv.close();
    db.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
