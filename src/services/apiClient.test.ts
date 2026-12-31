import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildApiUrl,
  normalizeApiBaseUrl,
  resolveRuntimeApiMode,
  resolveWebSocketUrl,
} from './runtimeConfig';
import { isOriginAllowed, parseCorsOrigins } from '../server/security';

test('normalizeApiBaseUrl handles trailing slashes, /api/v1 suffixes, and invalid values', () => {
  assert.equal(normalizeApiBaseUrl(''), '');
  assert.equal(normalizeApiBaseUrl('MY_API_URL'), '');
  assert.equal(normalizeApiBaseUrl('https://api.ecosphere.run.app/'), 'https://api.ecosphere.run.app');
  assert.equal(normalizeApiBaseUrl('https://api.ecosphere.run.app///'), 'https://api.ecosphere.run.app');
  assert.equal(normalizeApiBaseUrl('https://api.ecosphere.run.app/api/v1'), 'https://api.ecosphere.run.app');
  assert.equal(normalizeApiBaseUrl('https://api.ecosphere.run.app/api/v1/'), 'https://api.ecosphere.run.app');
  assert.equal(normalizeApiBaseUrl('javascript:alert(1)'), '');
  assert.equal(normalizeApiBaseUrl('/backend/'), '/backend');
});

test('buildApiUrl prevents duplicate /api/v1 and preserves query parameters', () => {
  const base = 'https://ecosphere-api.example.com/api/v1/';
  assert.equal(
    buildApiUrl('/monitoring/devices?status=ONLINE&limit=10', base),
    'https://ecosphere-api.example.com/api/v1/monitoring/devices?status=ONLINE&limit=10',
  );
  assert.equal(
    buildApiUrl('/api/v1/monitoring/devices?status=ONLINE', base),
    'https://ecosphere-api.example.com/api/v1/monitoring/devices?status=ONLINE',
  );
  assert.equal(
    buildApiUrl('/api/v1/api/v1/health', base),
    'https://ecosphere-api.example.com/api/v1/health',
  );
  assert.equal(
    buildApiUrl('health', ''),
    '/api/v1/health',
  );
  assert.equal(
    buildApiUrl('https://other.example.com/api/v1/api/v1/health', base),
    'https://other.example.com/api/v1/health',
  );
});

test('resolveRuntimeApiMode enforces strict production > demo > unconfigured > same-origin priority', () => {
  // Configured API URL always wins over demo or standalone host flags
  assert.equal(
    resolveRuntimeApiMode({
      apiBaseUrl: 'https://ecosphere-api.example.com',
      isStandaloneHost: true,
      demoSessionActive: false,
    }),
    'REAL_API',
  );
  assert.equal(
    resolveRuntimeApiMode({
      apiBaseUrl: 'https://ecosphere-api.example.com',
      isStandaloneHost: true,
      demoSessionActive: true,
      enableStandaloneDemo: true,
    }),
    'REAL_API',
  );

  // Explicit demo mode works when no API base URL is configured
  assert.equal(
    resolveRuntimeApiMode({
      apiBaseUrl: '',
      isStandaloneHost: true,
      demoSessionActive: true,
    }),
    'SHOWCASE_DEMO',
  );
  assert.equal(
    resolveRuntimeApiMode({
      apiBaseUrl: '',
      isStandaloneHost: true,
      enableStandaloneDemo: 'true',
    }),
    'SHOWCASE_DEMO',
  );

  // Static host without API URL and without explicit demo session reports BACKEND_UNCONFIGURED
  assert.equal(
    resolveRuntimeApiMode({
      apiBaseUrl: '',
      isStandaloneHost: true,
      demoSessionActive: false,
      enableStandaloneDemo: false,
    }),
    'BACKEND_UNCONFIGURED',
  );

  // Local dev / preview / monolith defaults to same-origin API
  assert.equal(
    resolveRuntimeApiMode({
      apiBaseUrl: '',
      isStandaloneHost: false,
      demoSessionActive: false,
    }),
    'SAME_ORIGIN_API',
  );

  // Explicit VITE_APP_MODE=production blocks accidental demo fallback
  assert.equal(
    resolveRuntimeApiMode({
      apiBaseUrl: '',
      appMode: 'production',
      isStandaloneHost: true,
      enableStandaloneDemo: true,
    }),
    'BACKEND_UNCONFIGURED',
  );
  assert.equal(
    resolveRuntimeApiMode({
      apiBaseUrl: '',
      appMode: 'demo',
      isStandaloneHost: true,
    }),
    'SHOWCASE_DEMO',
  );
  assert.equal(
    resolveRuntimeApiMode({
      apiBaseUrl: 'https://ecosphere-api.example.com',
      appMode: 'demo',
      isStandaloneHost: true,
    }),
    'REAL_API',
  );
});

test('resolveWebSocketUrl prefers VITE_WS_URL, derives from VITE_API_BASE_URL, and avoids fake host on static sites', () => {
  assert.equal(
    resolveWebSocketUrl({
      wsUrl: 'wss://ws.ecosphere.example.com',
      apiBaseUrl: 'https://api.ecosphere.example.com',
      isStandaloneHost: true,
    }),
    'wss://ws.ecosphere.example.com/ws/telemetry',
  );
  assert.equal(
    resolveWebSocketUrl({
      wsUrl: 'https://ws.ecosphere.example.com/custom-ws',
    }),
    'wss://ws.ecosphere.example.com/custom-ws',
  );
  assert.equal(
    resolveWebSocketUrl({
      apiBaseUrl: 'https://api.ecosphere.example.com/api/v1/',
      isStandaloneHost: true,
    }),
    'wss://api.ecosphere.example.com/ws/telemetry',
  );
  assert.equal(
    resolveWebSocketUrl({
      apiBaseUrl: '',
      wsUrl: '',
      isStandaloneHost: true,
      windowLocation: { protocol: 'https:', host: 'ecosphereaii.netlify.app' },
    }),
    null,
  );
  assert.equal(
    resolveWebSocketUrl({
      apiBaseUrl: '',
      wsUrl: '',
      isStandaloneHost: false,
      windowLocation: { protocol: 'https:', host: 'ais-dev.run.app' },
    }),
    'wss://ais-dev.run.app/ws/telemetry',
  );
});

test('parseCorsOrigins and isOriginAllowed enforce multi-origin allowlist without wildcards', () => {
  const parsed = parseCorsOrigins(
    'https://ecosphereaii.netlify.app/, https://staging.ecosphere.test, *, MY_BAD, ftp://nope.test, invalid',
  );
  assert.deepEqual(parsed, ['https://ecosphereaii.netlify.app', 'https://staging.ecosphere.test']);

  assert.equal(
    isOriginAllowed(
      'https://ecosphereaii.netlify.app',
      'ecosphere-api.run.app',
      'https://ecosphere-api.run.app',
      'https://ecosphereaii.netlify.app,https://staging.ecosphere.test',
    ),
    true,
  );
  assert.equal(
    isOriginAllowed(
      'https://staging.ecosphere.test',
      'ecosphere-api.run.app',
      'https://ecosphere-api.run.app',
      'https://ecosphereaii.netlify.app, https://staging.ecosphere.test',
    ),
    true,
  );
  assert.equal(
    isOriginAllowed(
      'https://ecosphere-api.run.app',
      'ecosphere-api.run.app',
      'https://ecosphere-api.run.app',
      'https://ecosphereaii.netlify.app',
    ),
    true,
  );
  assert.equal(
    isOriginAllowed(
      'https://evil.example.com',
      'ecosphere-api.run.app',
      'https://ecosphere-api.run.app',
      'https://ecosphereaii.netlify.app, *',
    ),
    false,
  );
});
