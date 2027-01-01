import { getFirebaseAuth } from '../firebase';
import { demoAwareFetch, isShowcaseDemoTransportActive } from './demoTransport';
import { isStandaloneHost } from './clientStandaloneRouter';
import {
  buildApiUrl,
  getConfiguredApiBaseUrl,
  resolveRuntimeApiMode,
  resolveWebSocketUrl,
} from './runtimeConfig';

export interface ApiErrorShape {
  code: string;
  message: string;
  [key: string]: unknown;
}

export interface ApiResult<T> {
  ok: boolean;
  data?: T;
  error?: ApiErrorShape;
  status: number;
}

export type TelemetryWsStatus = 'connecting' | 'open' | 'closed' | 'error' | 'auth_required' | 'unavailable';

export async function getAuthTokenOrNull(forceRefresh = false): Promise<string | null> {
  try {
    const auth = getFirebaseAuth();
    const user = auth.currentUser;
    if (!user) return null;
    return await user.getIdToken(forceRefresh);
  } catch {
    return null;
  }
}

export async function apiRequest<T = Record<string, unknown>>(
  path: string,
  options: {
    method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
    body?: unknown;
    requireAuth?: boolean;
    /** Explicit Firebase ID token for flows hydrating a User before auth.currentUser settles. */
    authToken?: string;
  } = {},
): Promise<ApiResult<T>> {
  const token = options.authToken ?? await getAuthTokenOrNull();
  const isDemo = isShowcaseDemoTransportActive();
  const apiBase = getConfiguredApiBaseUrl();
  const staticHost = isStandaloneHost();
  const mode = resolveRuntimeApiMode({
    apiBaseUrl: apiBase,
    isStandaloneHost: staticHost,
    demoSessionActive: isDemo,
  });

  if (options.requireAuth && !token && mode !== 'SHOWCASE_DEMO') {
    return {
      ok: false,
      status: 401,
      error: {
        code: 'NO_FIREBASE_SESSION',
        message: 'Sign in with a verified Firebase account to perform this cloud operation.',
      },
    };
  }

  const headers: Record<string, string> = {
    Accept: 'application/json',
  };
  if (token && mode !== 'SHOWCASE_DEMO') {
    headers.Authorization = `Bearer ${token}`;
  }
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  const apiUrl = buildApiUrl(path, apiBase);

  try {
    const res = await demoAwareFetch(apiUrl, {
      method: options.method ?? 'GET',
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });
    const json = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      error?: ApiErrorShape | string;
      message?: string;
    } & T;

    if (!res.ok || json.ok === false || typeof json !== 'object' || json === null) {
      const rawErr = json?.error;
      const topMessage = typeof json?.message === 'string' && json.message.trim() ? json.message.trim() : undefined;
      const { ok: _ok, error: _err, ...extraFields } = (json || {}) as Record<string, unknown>;
      const normalizedError: ApiErrorShape =
        rawErr && typeof rawErr === 'object'
          ? {
              code: String((rawErr as { code?: unknown }).code || `HTTP_${res.status}`),
              message: String(
                (rawErr as { message?: unknown }).message || topMessage || `Request failed with HTTP ${res.status}.`,
              ),
              ...extraFields,
              ...(rawErr as Record<string, unknown>),
            }
          : {
              code: typeof rawErr === 'string' && rawErr.trim() ? rawErr.trim() : `HTTP_${res.status}`,
              message:
                topMessage ||
                (typeof rawErr === 'string' && rawErr.trim() ? rawErr.trim() : `Request failed with HTTP ${res.status}.`),
              ...extraFields,
            };
      return {
        ok: false,
        status: res.status,
        error: normalizedError,
      };
    }

    return {
      ok: true,
      status: res.status,
      data: json as T,
    };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      error: {
        code: 'NETWORK_ERROR',
        message: err instanceof Error ? err.message : 'Unable to reach EcoSphere API server.',
      },
    };
  }
}

export function createTelemetryWebSocket(
  onMessage: (event: { type: string; [key: string]: unknown }) => void,
  onStatusChange?: (status: TelemetryWsStatus) => void,
): () => void {
  if (typeof window === 'undefined') {
    return () => {};
  }

  const isDemo = isShowcaseDemoTransportActive();
  const apiBase = getConfiguredApiBaseUrl();
  const staticHost = isStandaloneHost();
  const mode = resolveRuntimeApiMode({
    apiBaseUrl: apiBase,
    isStandaloneHost: staticHost,
    demoSessionActive: isDemo,
  });

  // Only emit simulated live telemetry when explicit Showcase Demo mode is active without a real backend.
  if (mode === 'SHOWCASE_DEMO' && staticHost) {
    onStatusChange?.('open');
    let tickCount = 0;
    const interval = setInterval(() => {
      tickCount++;
      const parameters = ['turbidity', 'dissolved_oxygen', 'pm25', 'temperature'];
      const param = parameters[tickCount % parameters.length];
      const val =
        param === 'turbidity'
          ? +(12.0 + Math.random() * 2.5).toFixed(1)
          : param === 'dissolved_oxygen'
            ? +(7.4 + Math.random() * 0.8).toFixed(1)
            : param === 'pm25'
              ? +(15.0 + Math.random() * 3.0).toFixed(1)
              : +(18.0 + Math.random() * 1.5).toFixed(1);

      onMessage({
        type: 'telemetry:ingested',
        measurement: {
          deviceId: 'DEMO_DEV_CREEK_WQ',
          stationId: 'DEMO_SITE_001',
          parameter: param,
          value: val,
          unit: param === 'turbidity' ? 'NTU' : param === 'dissolved_oxygen' ? 'mg/L' : param === 'pm25' ? 'µg/m³' : '°C',
          timestamp: new Date().toISOString(),
          qualityFlag: 'VALIDATED',
        },
        createdAlerts: [],
      });
    }, 6000);

    return () => {
      clearInterval(interval);
    };
  }

  const wsUrl = resolveWebSocketUrl({
    apiBaseUrl: apiBase,
    isStandaloneHost: staticHost,
    demoSessionActive: isDemo,
  });

  if (!wsUrl || typeof WebSocket === 'undefined') {
    onStatusChange?.('unavailable');
    return () => {};
  }

  let closedManually = false;
  let ws: WebSocket | null = null;
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  let isConnecting = false;
  let hasAttemptedAuthRefresh = false;

  const clearReconnectTimer = () => {
    if (reconnectTimer) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
  };

  const scheduleReconnect = (delayMs = 5000) => {
    if (closedManually || reconnectTimer) return;
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null;
      void connect(hasAttemptedAuthRefresh);
    }, delayMs);
  };

  const connect = async (forceTokenRefresh = false) => {
    if (closedManually || isConnecting) return;
    isConnecting = true;

    try {
      const token = await getAuthTokenOrNull(forceTokenRefresh);
      if (closedManually) return;
      if (!token) {
        onStatusChange?.('auth_required');
        return;
      }

      onStatusChange?.('connecting');
      const socket = new WebSocket(wsUrl);
      ws = socket;

      socket.onopen = () => {
        if (closedManually || ws !== socket) {
          socket.close();
          return;
        }
        if (socket.readyState === WebSocket.OPEN) {
          socket.send(JSON.stringify({ type: 'ws:auth', token }));
        }
      };

      socket.onclose = (evt) => {
        if (ws === socket) {
          ws = null;
        }
        if (closedManually) return;

        if (evt.code === 4401) {
          if (!hasAttemptedAuthRefresh) {
            hasAttemptedAuthRefresh = true;
            scheduleReconnect(1000);
            return;
          }
          onStatusChange?.('auth_required');
          return;
        }

        onStatusChange?.('closed');
        scheduleReconnect(5000);
      };

      socket.onerror = () => {
        if (!closedManually) {
          onStatusChange?.('error');
        }
      };

      socket.onmessage = (msg) => {
        try {
          const parsed = JSON.parse(String(msg.data)) as { type: string; [key: string]: unknown };
          if (parsed.type === 'ws:connected') {
            hasAttemptedAuthRefresh = false;
            onStatusChange?.('open');
          } else if (parsed.type === 'ws:error') {
            onStatusChange?.('auth_required');
          }
          onMessage(parsed);
        } catch {
          // Ignore malformed frame
        }
      };
    } finally {
      isConnecting = false;
    }
  };

  void connect(false);

  return () => {
    closedManually = true;
    clearReconnectTimer();
    if (ws) {
      const active = ws;
      ws = null;
      active.close();
    }
  };
}
