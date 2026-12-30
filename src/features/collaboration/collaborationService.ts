import { getAuthTokenOrNull } from '../../services/apiClient';
import { demoAwareFetch } from '../../services/demoTransport';

/**
 * In-memory F19 open-source session token (never persisted to localStorage/sessionStorage).
 * Cross-reload persistence relies on the server-issued HttpOnly; Secure; SameSite=None; Partitioned cookie.
 */
let inMemorySessionToken: string | null = null;

export function setCollabSessionToken(token: string | null): void {
  inMemorySessionToken = token;
}

export function getCollabSessionToken(): string | null {
  return inMemorySessionToken;
}

export interface CollabApiResult<T> {
  ok: boolean;
  status: number;
  data?: T;
  error?: { code: string; message: string };
}

export async function collabRequest<T = Record<string, unknown>>(
  subPath: string,
  options: {
    method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
    body?: unknown;
    skipAuthHeader?: boolean;
  } = {},
): Promise<CollabApiResult<T>> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
    'X-Requested-With': 'EcoSphere-F19',
  };

  if (!options.skipAuthHeader) {
    if (inMemorySessionToken) {
      headers.Authorization = `Bearer ${inMemorySessionToken}`;
    } else {
      const fbToken = await getAuthTokenOrNull();
      if (fbToken) {
        headers.Authorization = `Bearer ${fbToken}`;
      }
    }
  }

  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  try {
    const res = await demoAwareFetch(`/api/v1/collaboration${subPath}`, {
      method: options.method ?? 'GET',
      credentials: 'include',
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });
    const json = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      error?: { code: string; message: string };
    } & T;

    if (!res.ok || json.ok === false) {
      return {
        ok: false,
        status: res.status,
        error: json.error ?? {
          code: `HTTP_${res.status}`,
          message: `Request failed with HTTP ${res.status}.`,
        },
      };
    }
    return { ok: true, status: res.status, data: json as T };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      error: {
        code: 'NETWORK_ERROR',
        message: err instanceof Error ? err.message : 'Unable to reach collaboration server.',
      },
    };
  }
}

export async function downloadCollabEvidence(
  evidenceId: string,
  fallbackFileName: string,
  version?: number,
): Promise<{ ok: boolean; error?: string }> {
  const headers: Record<string, string> = {
    'X-Requested-With': 'EcoSphere-F19',
  };
  if (inMemorySessionToken) {
    headers.Authorization = `Bearer ${inMemorySessionToken}`;
  } else {
    const fbToken = await getAuthTokenOrNull();
    if (fbToken) headers.Authorization = `Bearer ${fbToken}`;
  }
  const qs = version ? `?version=${version}` : '';
  try {
    const res = await demoAwareFetch(`/api/v1/collaboration/evidence/${encodeURIComponent(evidenceId)}/download${qs}`, {
      method: 'GET',
      credentials: 'include',
      headers,
    });
    if (!res.ok) {
      const errJson = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
      return { ok: false, error: errJson.error?.message || `Download denied (HTTP ${res.status}).` };
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fallbackFileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Download failed.' };
  }
}

export function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error('Failed to read selected file.'));
    reader.readAsDataURL(file);
  });
}

export interface CollabUserSummary {
  id: string;
  email: string;
  displayName: string;
  authMethod: string;
  authProvider: string;
  emailVerified: boolean;
  platformRoles: string[];
  affiliation: string;
}

export interface CollabStatusSummary {
  postgresMode: string;
  postgresConnected: boolean;
  postgresVersion: string | null;
  openSourceAuthEnabled: boolean;
  passwordAlgorithm: string;
  firebaseIdentityBridgeEnabled: boolean;
  emailDeliveryConfigured: boolean;
  emailDeliveryNote: string;
  malwareScanningAvailable: boolean;
  malwareScanningNote: string;
  maxUploadBytes: number;
  migrationVersion: string;
}
