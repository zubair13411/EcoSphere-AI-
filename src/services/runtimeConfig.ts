/**
 * EcoSphere AI — Runtime API, WebSocket & Demo Mode Configuration
 *
 * Centralizes URL construction and mode selection so split deployments
 * (e.g. Netlify frontend + Cloud Run backend) never duplicate /api/v1 prefixes,
 * never silently substitute demo data for real backend failures, and use
 * explicit WebSocket origins.
 */

export type RuntimeApiMode =
  | 'REAL_API'
  | 'SHOWCASE_DEMO'
  | 'SAME_ORIGIN_API'
  | 'BACKEND_UNCONFIGURED';

export type AppMode = 'production' | 'demo' | 'development';

export interface RuntimeEnvInput {
  apiBaseUrl?: string;
  wsUrl?: string;
  appMode?: string;
  enableStandaloneDemo?: string | boolean;
  isStandaloneHost?: boolean;
  demoSessionActive?: boolean;
  windowLocation?: { protocol: string; host: string } | null;
}

function readViteEnv(key: string): string {
  try {
    const metaEnv = (import.meta as unknown as { env?: Record<string, unknown> })?.env;
    if (metaEnv && typeof metaEnv[key] === 'string') {
      return (metaEnv[key] as string).trim();
    }
  } catch {
    // Non-Vite runtime (e.g. Node tsx --test)
  }
  if (typeof process !== 'undefined' && process.env && typeof process.env[key] === 'string') {
    return (process.env[key] as string).trim();
  }
  return '';
}

export function getConfiguredApiBaseUrl(rawOverride?: string): string {
  const raw = rawOverride !== undefined ? rawOverride : readViteEnv('VITE_API_BASE_URL');
  return normalizeApiBaseUrl(raw);
}

export function getConfiguredWsUrl(rawOverride?: string): string {
  const raw = rawOverride !== undefined ? rawOverride : readViteEnv('VITE_WS_URL');
  return raw ? raw.trim() : '';
}

export function getConfiguredAppMode(rawOverride?: string): AppMode | '' {
  const raw = (rawOverride !== undefined ? rawOverride : readViteEnv('VITE_APP_MODE'))
    .trim()
    .toLowerCase();
  if (raw === 'production' || raw === 'demo' || raw === 'development') {
    return raw;
  }
  return '';
}

export function isExplicitStandaloneDemoEnv(rawOverride?: string | boolean): boolean {
  if (typeof rawOverride === 'boolean') return rawOverride;
  const raw = (rawOverride !== undefined ? rawOverride : readViteEnv('VITE_ENABLE_STANDALONE_DEMO'))
    .trim()
    .toLowerCase();
  return raw === 'true' || raw === '1' || raw === 'yes';
}

/**
 * Normalizes an API base URL (e.g. "https://api.example.com/" or "https://api.example.com/api/v1/")
 * to a clean origin/prefix without trailing slashes or trailing "/api/v1".
 */
export function normalizeApiBaseUrl(raw?: string): string {
  if (!raw || typeof raw !== 'string') return '';
  let trimmed = raw.trim();
  if (!trimmed || trimmed.startsWith('MY_')) return '';

  // Remove trailing slashes first
  trimmed = trimmed.replace(/\/+$/, '');

  // Strip a trailing /api/v1 so buildApiUrl never produces /api/v1/api/v1
  if (trimmed.toLowerCase().endsWith('/api/v1')) {
    trimmed = trimmed.slice(0, -'/api/v1'.length).replace(/\/+$/, '');
  }

  // Validate absolute URL if it declares a scheme
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(trimmed)) {
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        return '';
      }
      return `${parsed.origin}${parsed.pathname.replace(/\/+$/, '')}`;
    } catch {
      return '';
    }
  }

  // Support relative base path overrides (e.g. "/backend")
  if (trimmed.startsWith('/')) {
    return trimmed.replace(/\/+$/, '');
  }

  return '';
}

/**
 * Builds a canonical /api/v1/... URL without duplicating /api/v1 or losing query params.
 */
export function buildApiUrl(path: string, rawBaseUrl?: string): string {
  const input = (path ?? '').trim();

  // Preserve absolute URLs untouched, only normalizing duplicate /api/v1/api/v1
  if (/^https?:\/\//i.test(input)) {
    return input.replace(/\/api\/v1\/api\/v1(\/|\?|$)/i, '/api/v1$1');
  }

  // Split path from query/hash cleanly
  const match = input.match(/^([^?#]*)(\?[^#]*)?(#.*)?$/);
  const rawPathname = match?.[1] ?? '';
  const search = match?.[2] ?? '';
  const hash = match?.[3] ?? '';

  // Collapse leading slashes and remove any leading/duplicate /api/v1 segments
  let subPath = rawPathname.replace(/^\/+/, '');
  while (/^api\/v1(\/|$)/i.test(subPath)) {
    subPath = subPath.slice('api/v1'.length).replace(/^\/+/, '');
  }

  const normalizedApiPath = subPath ? `/api/v1/${subPath}` : '/api/v1';
  const baseUrl = normalizeApiBaseUrl(rawBaseUrl !== undefined ? rawBaseUrl : getConfiguredApiBaseUrl());

  if (!baseUrl) {
    return `${normalizedApiPath}${search}${hash}`;
  }
  return `${baseUrl}${normalizedApiPath}${search}${hash}`;
}

/**
 * Resolves the WebSocket URL for /ws/telemetry.
 * Priority:
 *   1. Explicit VITE_WS_URL
 *   2. Derived from configured VITE_API_BASE_URL (http->ws, https->wss)
 *   3. Same-origin window.location.host ONLY on non-standalone server hosts
 */
export function resolveWebSocketUrl(opts: RuntimeEnvInput = {}): string | null {
  const explicitWs = getConfiguredWsUrl(opts.wsUrl);
  if (explicitWs && !explicitWs.startsWith('MY_')) {
    try {
      const normalizedRaw = explicitWs
        .replace(/^https:\/\//i, 'wss://')
        .replace(/^http:\/\//i, 'ws://');
      const parsed = new URL(normalizedRaw);
      if (parsed.protocol !== 'ws:' && parsed.protocol !== 'wss:') {
        return null;
      }
      if (!parsed.pathname || parsed.pathname === '/') {
        parsed.pathname = '/ws/telemetry';
      }
      return parsed.toString();
    } catch {
      return null;
    }
  }

  const apiBase = getConfiguredApiBaseUrl(opts.apiBaseUrl);
  if (apiBase && /^https?:\/\//i.test(apiBase)) {
    try {
      const parsed = new URL(apiBase);
      const wsProto = parsed.protocol === 'https:' ? 'wss:' : 'ws:';
      return `${wsProto}//${parsed.host}/ws/telemetry`;
    } catch {
      return null;
    }
  }

  if (opts.isStandaloneHost) {
    return null;
  }

  const loc =
    opts.windowLocation !== undefined
      ? opts.windowLocation
      : typeof window !== 'undefined'
        ? { protocol: window.location.protocol, host: window.location.host }
        : null;

  if (!loc || !loc.host) {
    return null;
  }

  const proto = loc.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${loc.host}/ws/telemetry`;
}

/**
 * Determines the strict API transport mode.
 * Priority:
 *   1. Configured VITE_API_BASE_URL -> REAL_API (never falls back to demo data)
 *   2. Active Showcase Demo session or VITE_ENABLE_STANDALONE_DEMO=true -> SHOWCASE_DEMO
 *   3. Standalone static host without backend URL -> BACKEND_UNCONFIGURED
 *   4. Same-origin Express server (local dev / preview / monolith) -> SAME_ORIGIN_API
 */
export function resolveRuntimeApiMode(opts: RuntimeEnvInput = {}): RuntimeApiMode {
  const apiBase = getConfiguredApiBaseUrl(opts.apiBaseUrl);
  if (apiBase) {
    return 'REAL_API';
  }
  const appMode = getConfiguredAppMode(opts.appMode);
  if (appMode === 'production') {
    return opts.isStandaloneHost ? 'BACKEND_UNCONFIGURED' : 'SAME_ORIGIN_API';
  }
  if (appMode === 'demo' || opts.demoSessionActive || isExplicitStandaloneDemoEnv(opts.enableStandaloneDemo)) {
    return 'SHOWCASE_DEMO';
  }
  if (opts.isStandaloneHost) {
    return 'BACKEND_UNCONFIGURED';
  }
  return 'SAME_ORIGIN_API';
}
