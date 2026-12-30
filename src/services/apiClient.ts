import { getFirebaseAuth } from '../firebase';
import { demoAwareFetch, isShowcaseDemoTransportActive } from './demoTransport';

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

export type TelemetryWsStatus = 'connecting' | 'open' | 'closed' | 'error' | 'auth_required';

export async function getAuthTokenOrNull(): Promise<string | null> {
  try {
    const auth = getFirebaseAuth();
    const user = auth.currentUser;
    if (!user) return null;
    return await user.getIdToken();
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
  } = {},
): Promise<ApiResult<T>> {
  const token = await getAuthTokenOrNull();
  const isDemo = isShowcaseDemoTransportActive();

  if (options.requireAuth && !token && !isDemo) {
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
  if (token && !isDemo) {
    headers.Authorization = `Bearer ${token}`;
  }
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  try {
    const res = await demoAwareFetch(`/api/v1${path}`, {
      method: options.method ?? 'GET',
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });
    const json = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      error?: ApiErrorShape | string;
      message?: string;
    } & T;

    if (!res.ok || json.ok === false) {
      const rawErr = json.error;
      const topMessage = typeof json.message === 'string' && json.message.trim() ? json.message.trim() : undefined;
      const { ok: _ok, error: _err, ...extraFields } = json as Record<string, unknown>;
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
  if (typeof window === 'undefined' || typeof WebSocket === 'undefined') {
    return () => {};
  }

  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  const url = `${proto}//${window.location.host}/ws/telemetry`;
  let closedManually = false;
  let ws: WebSocket | null = null;
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;

  const connect = async () => {
    if (closedManually) return;
    const token = await getAuthTokenOrNull();
    if (!token) {
      onStatusChange?.('auth_required');
      return;
    }

    onStatusChange?.('connecting');
    ws = new WebSocket(url);
    ws.onopen = () => {
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'ws:auth', token }));
      }
    };
    ws.onclose = (evt) => {
      if (evt.code === 4401) {
        onStatusChange?.('auth_required');
        return;
      }
      onStatusChange?.('closed');
      if (!closedManually) {
        reconnectTimer = setTimeout(() => {
          void connect();
        }, 5000);
      }
    };
    ws.onerror = () => onStatusChange?.('error');
    ws.onmessage = (msg) => {
      try {
        const parsed = JSON.parse(String(msg.data)) as { type: string; [key: string]: unknown };
        if (parsed.type === 'ws:connected') {
          onStatusChange?.('open');
        } else if (parsed.type === 'ws:error') {
          onStatusChange?.('auth_required');
        }
        onMessage(parsed);
      } catch {
        // Ignore malformed frame
      }
    };
  };

  void connect();

  return () => {
    closedManually = true;
    if (reconnectTimer) clearTimeout(reconnectTimer);
    ws?.close();
  };
}
