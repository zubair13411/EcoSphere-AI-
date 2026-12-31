/**
 * EcoSphere AI — Showcase Demo & Configured Backend Client Transport
 *
 * Strict routing priority:
 *   1. REAL_API (VITE_API_BASE_URL set) -> always calls real backend; ZERO demo fallback.
 *   2. SHOWCASE_DEMO (explicit demo session or VITE_ENABLE_STANDALONE_DEMO=true) -> isolated
 *      /api/v1/demo/sandbox/* backend route, or standalone router only on static showcase hosts.
 *   3. BACKEND_UNCONFIGURED (static host without VITE_API_BASE_URL and no demo session) ->
 *      returns honest HTTP 503 BACKEND_NOT_CONFIGURED response (never silent fake data).
 *   4. SAME_ORIGIN_API (local dev / preview / Cloud Run monolith) -> calls same-origin backend.
 */

import { handleClientStandaloneRequest, isStandaloneHost } from './clientStandaloneRouter';
import {
  buildApiUrl,
  getConfiguredApiBaseUrl,
  resolveRuntimeApiMode,
} from './runtimeConfig';

let demoTransportActive = false;
let globalInterceptorInstalled = false;
let capturedNativeFetch: typeof globalThis.fetch | null = null;

function getNativeFetch(): typeof globalThis.fetch {
  if (capturedNativeFetch) return capturedNativeFetch;
  const target = typeof window !== 'undefined' ? window : globalThis;
  const fn = target.fetch;
  capturedNativeFetch = fn.bind(target);
  return capturedNativeFetch;
}

export function isShowcaseDemoTransportActive(): boolean {
  return demoTransportActive;
}

export function setShowcaseDemoTransport(active: boolean): void {
  demoTransportActive = active;
  if (typeof window !== 'undefined' && !globalInterceptorInstalled) {
    installGlobalFetchInterceptor();
  }
}

export function resolveDemoApiUrl(inputUrl: string): string {
  if (!demoTransportActive) return inputUrl;
  if (typeof inputUrl !== 'string') return inputUrl;

  // Do not rewrite demo control routes
  if (
    inputUrl.startsWith('/api/v1/demo/') ||
    inputUrl === '/api/v1/demo' ||
    inputUrl.includes('/api/v1/demo/')
  ) {
    return inputUrl;
  }

  // Handle full absolute URLs containing /api/v1
  const apiIdx = inputUrl.indexOf('/api/v1');
  if (apiIdx >= 0) {
    const prefix = inputUrl.slice(0, apiIdx);
    const rest = inputUrl.slice(apiIdx + '/api/v1'.length);
    if (rest === '' || rest.startsWith('/') || rest.startsWith('?')) {
      return `${prefix}/api/v1/demo/sandbox${rest}`;
    }
  }

  return inputUrl;
}

function makeBackendUnconfiguredResponse(): Response {
  return new Response(
    JSON.stringify({
      ok: false,
      error: {
        code: 'BACKEND_NOT_CONFIGURED',
        message:
          'No live backend API URL is configured for this deployment. Set VITE_API_BASE_URL to connect to the EcoSphere backend, or explicitly enter Showcase Demo Mode.',
      },
    }),
    {
      status: 503,
      headers: { 'Content-Type': 'application/json' },
    },
  );
}

export async function demoAwareFetch(
  input: RequestInfo | URL,
  init?: RequestInit,
): Promise<Response> {
  const nativeFetch = getNativeFetch();

  let urlString = '';
  if (typeof input === 'string') {
    urlString = input;
  } else if (input instanceof URL) {
    urlString = input.pathname + input.search;
  } else if (input && typeof (input as Request).url === 'string') {
    urlString = (input as Request).url;
  }

  const isApiV1 =
    urlString.startsWith('/api/v1/') ||
    urlString === '/api/v1' ||
    urlString.includes('/api/v1/');

  if (!isApiV1) {
    return nativeFetch(input, init);
  }

  const resolvedInit: RequestInit =
    input instanceof Request
      ? {
          method: init?.method ?? input.method,
          headers: init?.headers ?? input.headers,
          body: init?.body,
        }
      : (init ?? {});

  const apiBase = getConfiguredApiBaseUrl();
  const staticHost = isStandaloneHost();
  const isDemoControl = urlString.includes('/api/v1/demo/') || urlString.endsWith('/api/v1/demo');
  const mode = resolveRuntimeApiMode({
    apiBaseUrl: apiBase,
    isStandaloneHost: staticHost,
    demoSessionActive: demoTransportActive,
  });

  // 1. REAL_API: configured backend base URL — never substitute standalone/demo data!
  if (mode === 'REAL_API') {
    const targetUrl =
      demoTransportActive && !isDemoControl
        ? buildApiUrl(resolveDemoApiUrl(urlString), apiBase)
        : buildApiUrl(urlString, apiBase);

    const nextHeaders = new Headers(resolvedInit.headers);
    if (demoTransportActive && !isDemoControl) {
      nextHeaders.delete('Authorization');
      nextHeaders.set('X-Requested-With', 'EcoSphere-Demo');
    }

    return nativeFetch(targetUrl, {
      ...resolvedInit,
      headers: nextHeaders,
    });
  }

  // 2. Explicit Showcase Demo mode without a separate API base URL
  if (mode === 'SHOWCASE_DEMO') {
    if (staticHost) {
      return handleClientStandaloneRequest(urlString, resolvedInit);
    }

    const targetUrl = isDemoControl ? urlString : resolveDemoApiUrl(urlString);
    const nextHeaders = new Headers(resolvedInit.headers);
    if (!isDemoControl) {
      nextHeaders.delete('Authorization');
      nextHeaders.set('X-Requested-With', 'EcoSphere-Demo');
    }

    const nextInit: RequestInit = {
      ...resolvedInit,
      credentials: 'include',
      headers: nextHeaders,
    };

    if (typeof input === 'string' || input instanceof URL) {
      return nativeFetch(targetUrl, nextInit);
    }
    const nextReq = new Request(targetUrl, {
      ...nextInit,
      method: input.method,
      body: init?.body ?? input.body,
    });
    return nativeFetch(nextReq);
  }

  // 3. Explicit demo-control endpoints on a static host allow starting/checking Showcase Demo
  if (mode === 'BACKEND_UNCONFIGURED') {
    if (isDemoControl) {
      return handleClientStandaloneRequest(urlString, resolvedInit);
    }
    return makeBackendUnconfiguredResponse();
  }

  // 4. SAME_ORIGIN_API (local dev / AI Studio preview / Cloud Run monolith)
  return nativeFetch(input, init);
}

function installGlobalFetchInterceptor(): void {
  if (typeof window === 'undefined' || globalInterceptorInstalled) return;
  globalInterceptorInstalled = true;

  getNativeFetch();

  try {
    const ownDesc = Object.getOwnPropertyDescriptor(window, 'fetch');
    const proto = Object.getPrototypeOf(window);
    const protoDesc = proto ? Object.getOwnPropertyDescriptor(proto, 'fetch') : undefined;
    const activeDesc = ownDesc ?? protoDesc;

    if (ownDesc && (ownDesc.writable || typeof ownDesc.set === 'function')) {
      window.fetch = demoAwareFetch;
    } else if (activeDesc?.configurable) {
      Object.defineProperty(window, 'fetch', {
        value: demoAwareFetch,
        configurable: true,
        writable: true,
      });
    } else if (!ownDesc && (!protoDesc || protoDesc.writable || typeof protoDesc.set === 'function')) {
      window.fetch = demoAwareFetch;
    }
  } catch {
    // Gracefully fall back to explicit demoAwareFetch() callers without throwing.
  }
}

if (typeof window !== 'undefined') {
  installGlobalFetchInterceptor();
}
