/**
 * EcoSphere AI — Showcase Demo Client Transport
 * Automatically routes /api/v1/* requests to the isolated sandbox /api/v1/demo/sandbox/*
 * when showcase demo mode is active.
 *
 * Works both when `window.fetch` is writable and when the host environment exposes
 * a read-only / getter-only `window.fetch` property.
 */

import { handleClientStandaloneRequest, isStandaloneHost } from './clientStandaloneRouter';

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

  const resolvedInit: RequestInit =
    input instanceof Request
      ? {
          method: init?.method ?? input.method,
          headers: init?.headers ?? input.headers,
          body: init?.body,
        }
      : (init ?? {});

  // If deployed to a static host without a Node backend (e.g. Netlify, Vercel, GitHub Pages)
  if (isApiV1 && isStandaloneHost()) {
    try {
      return await handleClientStandaloneRequest(urlString, resolvedInit);
    } catch {
      // Fall through to native fetch if unexpected router error
    }
  }

  const isDemoControl = urlString.includes('/api/v1/demo/') || urlString.endsWith('/api/v1/demo');

  if (demoTransportActive && isApiV1 && !isDemoControl) {
    const rewrittenPath = resolveDemoApiUrl(urlString);
    const nextHeaders = new Headers(
      init?.headers || (input instanceof Request ? input.headers : undefined),
    );

    // In demo mode, strip Firebase / F19 Bearer token and tag with demo header
    nextHeaders.delete('Authorization');
    nextHeaders.set('X-Requested-With', 'EcoSphere-Demo');

    const nextInit: RequestInit = {
      ...init,
      credentials: 'include', // Ensure HttpOnly demo cookie transmits
      headers: nextHeaders,
    };

    try {
      let resp: Response;
      if (typeof input === 'string' || input instanceof URL) {
        resp = await nativeFetch(rewrittenPath, nextInit);
      } else {
        const nextReq = new Request(rewrittenPath, {
          ...nextInit,
          method: input.method,
          body: init?.body ?? input.body,
        });
        resp = await nativeFetch(nextReq);
      }
      if (resp.status === 404) {
        return await handleClientStandaloneRequest(urlString, resolvedInit);
      }
      return resp;
    } catch {
      return await handleClientStandaloneRequest(urlString, resolvedInit);
    }
  }

  try {
    const res = await nativeFetch(input, init);
    // If backend returns 404 for an /api/v1 route, transparently fall back to client router
    if (isApiV1 && (res.status === 404 || res.status === 502)) {
      return await handleClientStandaloneRequest(urlString, resolvedInit);
    }
    return res;
  } catch (err) {
    if (isApiV1) {
      return await handleClientStandaloneRequest(urlString, resolvedInit);
    }
    throw err;
  }
}

function installGlobalFetchInterceptor(): void {
  if (typeof window === 'undefined' || globalInterceptorInstalled) return;
  globalInterceptorInstalled = true;

  // Always capture native fetch reference first (works even on getter-only properties)
  getNativeFetch();

  // Only attempt to override window.fetch if the environment permits it.
  // In sandboxed runtimes where window.fetch is getter-only & non-configurable,
  // direct callers still route through demoAwareFetch().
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

// Install opportunistically in browser context (safe even on getter-only window.fetch)
if (typeof window !== 'undefined') {
  installGlobalFetchInterceptor();
}
