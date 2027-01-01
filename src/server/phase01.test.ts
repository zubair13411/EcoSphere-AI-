import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';
import express from 'express';
import { BackendDatabase } from './db';
import { TelemetryIngestionWorker } from './mqttWorker';
import { createApiV1Router } from './apiV1Router';
import { fetchOpenAqProvider, parseRetryAfterMs, safeFetchJson, type ProviderFetchErrorInfo } from './providers';
import {
  loadCoverageQualityPanel,
  loadGeographicPanel,
  loadOperationsPanel,
  loadOverviewPanel,
  loadRiskPanel,
  loadTrendsPanel,
  resolveDashboardRepository,
} from '../features/dashboard/dashboardService';
import { DEFAULT_DASHBOARD_FILTERS } from '../features/dashboard/dashboardLogic';
import {
  createDefaultOnboardingState,
  createDefaultProfileForPersona,
  createDefaultSettings,
  detectFirebaseAuthConfig,
} from '../app/auth/authLogic';

test('parseRetryAfterMs handles numeric seconds, caps large delays, and ignores invalid values', () => {
  assert.equal(parseRetryAfterMs('2'), 2000);
  assert.equal(parseRetryAfterMs('999'), 10000);
  assert.equal(parseRetryAfterMs('0'), 0);
  assert.equal(parseRetryAfterMs(''), undefined);
  assert.equal(parseRetryAfterMs('not-a-date'), undefined);
  assert.equal(parseRetryAfterMs(null), undefined);
});

test('OpenAQ provider fetches latest station readings and maps sensor metadata', async () => {
  const calls: string[] = [];
  const result = await fetchOpenAqProvider({
    apiKey: 'unit-test-key',
    fetchImpl: async (input) => {
      const url = String(input);
      calls.push(url);
      if (url.endsWith('/v3/locations?limit=3')) {
        return new Response(JSON.stringify({
          results: [{
            id: 2178,
            name: 'Test monitoring station',
            coordinates: { latitude: 23.8103, longitude: 90.4125 },
          }],
        }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      if (url.endsWith('/v3/locations/2178/sensors')) {
        return new Response(JSON.stringify({
          results: [{
            id: 3920,
            name: 'pm25 ug/m3',
            parameter: { name: 'pm25', displayName: 'PM2.5', units: 'µg/m³' },
          }],
        }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      if (url.endsWith('/v3/locations/2178/latest?limit=100')) {
        return new Response(JSON.stringify({
          results: [{
            datetime: { utc: '2026-12-31T12:00:00Z' },
            value: 18.4,
            coordinates: { latitude: 23.8103, longitude: 90.4125 },
            sensorsId: 3920,
            locationsId: 2178,
          }],
        }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      return new Response('{}', { status: 404 });
    },
  });

  assert.equal(result.status, 'LIVE_CONNECTED');
  assert.equal(result.readings.length, 1);
  assert.equal(result.readings[0].siteName, 'Test monitoring station');
  assert.equal(result.readings[0].parameter, 'PM2.5');
  assert.equal(result.readings[0].value, 18.4);
  assert.equal(result.readings[0].unit, 'µg/m³');
  assert.equal(result.readings[0].lat, 23.8103);
  assert.equal(result.readings[0].lng, 90.4125);
  assert.equal(result.readings[0].dataOrigin, 'OFFICIAL_EXTERNAL_DATA');
  assert.equal(calls.length, 3);
  assert.ok(calls.some((url) => url.endsWith('/v3/locations/2178/sensors')));
});

test('OpenAQ provider reports required configuration without making an upstream request', async () => {
  let called = false;
  const result = await fetchOpenAqProvider({
    apiKey: '',
    fetchImpl: async () => {
      called = true;
      return new Response('{}', { status: 200 });
    },
  });
  assert.equal(result.status, 'CONFIGURATION_REQUIRED');
  assert.equal(result.statusCode, 'OPENAQ_API_KEY_MISSING');
  assert.equal(called, false);
});

test('safeFetchJson blocks disallowed hosts immediately without calling fetch', async () => {
  let called = 0;
  await assert.rejects(
    () =>
      safeFetchJson('https://evil.example.com/data.json', {
        fetchImpl: async () => {
          called += 1;
          return new Response('{}', { status: 200 });
        },
      }),
    (err: unknown) => {
      const e = err as ProviderFetchErrorInfo;
      assert.equal(e.code, 'BLOCKED_HOST');
      assert.equal(e.attempts, 0);
      return true;
    },
  );
  assert.equal(called, 0);
});

test('safeFetchJson retries HTTP 429 honoring Retry-After and succeeds on subsequent attempt', async () => {
  let calls = 0;
  const delays: number[] = [];
  const data = await safeFetchJson('https://air-quality-api.open-meteo.com/v1/air-quality', {
    maxRetries: 2,
    baseDelayMs: 50,
    fetchImpl: async () => {
      calls += 1;
      if (calls === 1) {
        return new Response('rate limited', {
          status: 429,
          statusText: 'Too Many Requests',
          headers: { 'Retry-After': '1' },
        });
      }
      return new Response(JSON.stringify({ ok: true, value: 42 }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    },
    sleepImpl: async (ms) => {
      delays.push(ms);
    },
  });
  assert.deepEqual(data, { ok: true, value: 42 });
  assert.equal(calls, 2);
  assert.deepEqual(delays, [1000]);
});

test('safeFetchJson stops after bounded retries on persistent 503 and does not retry 404', async () => {
  let calls503 = 0;
  const delays503: number[] = [];
  await assert.rejects(
    () =>
      safeFetchJson('https://waterservices.usgs.gov/nwis/iv/', {
        maxRetries: 2,
        baseDelayMs: 25,
        fetchImpl: async () => {
          calls503 += 1;
          return new Response('down', { status: 503, statusText: 'Service Unavailable' });
        },
        sleepImpl: async (ms) => {
          delays503.push(ms);
        },
      }),
    (err: unknown) => {
      const e = err as ProviderFetchErrorInfo;
      assert.equal(e.code, 'UPSTREAM_HTTP_ERROR');
      assert.equal(e.status, 503);
      assert.equal(e.attempts, 3);
      return true;
    },
  );
  assert.equal(calls503, 3);
  assert.deepEqual(delays503, [25, 50]);

  let calls404 = 0;
  await assert.rejects(
    () =>
      safeFetchJson('https://waterservices.usgs.gov/nwis/iv/', {
        maxRetries: 2,
        fetchImpl: async () => {
          calls404 += 1;
          return new Response('missing', { status: 404, statusText: 'Not Found' });
        },
      }),
    (err: unknown) => {
      const e = err as ProviderFetchErrorInfo;
      assert.equal(e.status, 404);
      assert.equal(e.attempts, 1);
      return true;
    },
  );
  assert.equal(calls404, 1);
});

test('GET /api/v1/admin/configuration is removed (404) while /api/v1/admin/users enforces 401/403 RBAC', async () => {
  const db = new BackendDatabase({ dbPath: ':memory:' });
  const mqttWorker = new TelemetryIngestionWorker(db);
  const app = express();
  app.use(express.json());
  app.use(
    '/api/v1',
    createApiV1Router({
      db,
      mqttWorker,
      verifyToken: async (token) => {
        if (token === 'tok-admin') {
          return { uid: 'u-admin', email: 'hossainzubair000@gmail.com', emailVerified: true, displayName: 'Admin' };
        }
        if (token === 'tok-member') {
          return { uid: 'u-member', email: 'member@example.com', emailVerified: true, displayName: 'Member' };
        }
        if (token === 'tok-unverified') {
          return { uid: 'u-unv', email: 'unv@example.com', emailVerified: false, displayName: 'Unverified' };
        }
        throw new Error('Invalid token');
      },
    }),
  );

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address() as { port: number };
  const baseUrl = `http://127.0.0.1:${addr.port}/api/v1`;

  try {
    const removedRes = await fetch(`${baseUrl}/admin/configuration`, {
      headers: { Authorization: 'Bearer tok-admin' },
    });
    assert.equal(removedRes.status, 404);

    const resUnauth = await fetch(`${baseUrl}/admin/users`);
    assert.equal(resUnauth.status, 401);

    const resUnv = await fetch(`${baseUrl}/admin/users`, {
      headers: { Authorization: 'Bearer tok-unverified' },
    });
    assert.equal(resUnv.status, 403);

    const resMember = await fetch(`${baseUrl}/admin/users`, {
      headers: { Authorization: 'Bearer tok-member' },
    });
    assert.equal(resMember.status, 403);

    const resAdmin = await fetch(`${baseUrl}/admin/users`, {
      headers: { Authorization: 'Bearer tok-admin' },
    });
    assert.equal(resAdmin.status, 200);
    const json = (await resAdmin.json()) as { ok: boolean; users: unknown[] };
    assert.equal(json.ok, true);
    assert.ok(Array.isArray(json.users));
  } finally {
    await mqttWorker.stop();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    db.close();
  }
});

test('dashboardService refuses silent demo-data fallback when isDemoMode is false', async () => {
  assert.equal(resolveDashboardRepository({ isDemoMode: false }), null);
  assert.ok(resolveDashboardRepository({ isDemoMode: true }) !== null);

  const [overview, trends, geo, risk, ops, coverage] = await Promise.all([
    loadOverviewPanel({ filters: DEFAULT_DASHBOARD_FILTERS, isDemoMode: false }),
    loadTrendsPanel({ filters: DEFAULT_DASHBOARD_FILTERS, isDemoMode: false }),
    loadGeographicPanel({ filters: DEFAULT_DASHBOARD_FILTERS, settings: createDefaultSettings(), isDemoMode: false }),
    loadRiskPanel({ filters: DEFAULT_DASHBOARD_FILTERS, isDemoMode: false }),
    loadOperationsPanel({
      filters: DEFAULT_DASHBOARD_FILTERS,
      isDemoMode: false,
      roles: ['member'],
      profile: createDefaultProfileForPersona('member'),
      onboarding: createDefaultOnboardingState('member'),
      settings: createDefaultSettings(),
      providerCapabilities: detectFirebaseAuthConfig({}),
    }),
    loadCoverageQualityPanel({
      filters: DEFAULT_DASHBOARD_FILTERS,
      isDemoMode: false,
      personaKey: 'member',
      roles: ['member'],
    }),
  ]);

  for (const state of [overview, trends, geo, risk, ops, coverage]) {
    assert.equal(state.status, 'unavailable');
    assert.equal(state.data, null);
    assert.equal(state.dataMode, 'UNAVAILABLE');
  }
});
