import fs from 'node:fs';
import path from 'node:path';
import type http from 'node:http';
import type { Duplex } from 'node:stream';
import type { Request, Response, NextFunction } from 'express';
import { WebSocketServer, WebSocket } from 'ws';
import type { Role } from '../app/roles';
import { hasStrictAssignedRole as hasAnyRole } from '../app/roles';
import {
  readFirebaseProjectId,
  verifyFirebaseIdToken,
  type TokenVerifierFn,
} from './authMiddleware';
import type { BackendDatabase } from './db';
import type { TelemetryIngestionWorker } from './mqttWorker';
import type { RealtimeEventBus } from './realtimeEventBus';
import type { AuthenticatedPrincipal, EnvironmentalAlertRecord, StoredMeasurementRecord } from './types';

export interface StartupDiagnostics {
  ok: boolean;
  port: number;
  nodeEnv: string;
  dataDir: string;
  firebaseProjectId: string;
  firestoreDatabaseId: string;
  storageBucket: string;
  mqttConfigured: boolean;
  openAqConfigured: boolean;
  copernicusConfigured: boolean;
  warnings: string[];
}

export function validateStartupEnvironment(): StartupDiagnostics {
  const warnings: string[] = [];
  const rawPort = process.env.PORT?.trim();
  const port = rawPort ? Number(rawPort) : 3000;
  if (!Number.isInteger(port) || port <= 0 || port > 65535) {
    warnings.push(`Invalid PORT "${rawPort}"; falling back to 3000.`);
  }

  const nodeEnv = process.env.NODE_ENV || 'development';
  const dataDir = path.resolve(process.cwd(), process.env.ECOSPHERE_DATA_DIR || '.ecosphere-data');

  let firebaseProjectId = readFirebaseProjectId();
  let firestoreDatabaseId = '';
  let storageBucket = '';
  try {
    const cfgRaw = fs.readFileSync(path.resolve(process.cwd(), 'firebase-applet-config.json'), 'utf8');
    const parsed = JSON.parse(cfgRaw) as {
      projectId?: string;
      firestoreDatabaseId?: string;
      storageBucket?: string;
    };
    firebaseProjectId = parsed.projectId?.trim() || firebaseProjectId;
    firestoreDatabaseId = parsed.firestoreDatabaseId?.trim() || '';
    storageBucket = parsed.storageBucket?.trim() || '';
  } catch {
    warnings.push('firebase-applet-config.json could not be read; Firebase JWT verification may fail.');
  }

  const mqttConfigured = Boolean(process.env.MQTT_BROKER_URL?.trim());
  const openAqKey = process.env.OPENAQ_API_KEY?.trim() || '';
  const openAqConfigured = Boolean(openAqKey && !openAqKey.startsWith('MY_'));
  const copId = process.env.COPERNICUS_CLIENT_ID?.trim() || '';
  const copSec = process.env.COPERNICUS_CLIENT_SECRET?.trim() || '';
  const copernicusConfigured = Boolean(copId && copSec && !copId.startsWith('MY_'));

  if (!mqttConfigured) {
    warnings.push('MQTT_BROKER_URL is unset (MQTT worker reports MQTT_PROVIDER_NOT_CONFIGURED).');
  }
  if (!openAqConfigured) {
    warnings.push('OPENAQ_API_KEY is unset (OpenAQ v3 adapter reports CONFIGURATION_REQUIRED).');
  }
  if (!copernicusConfigured) {
    warnings.push('COPERNICUS_CLIENT_ID/SECRET are unset (Copernicus adapter reports CONFIGURATION_REQUIRED).');
  }

  return {
    ok: Boolean(firebaseProjectId),
    port: Number.isInteger(port) && port > 0 && port <= 65535 ? port : 3000,
    nodeEnv,
    dataDir,
    firebaseProjectId,
    firestoreDatabaseId,
    storageBucket,
    mqttConfigured,
    openAqConfigured,
    copernicusConfigured,
    warnings,
  };
}

export function parseCorsOrigins(rawCorsOrigins?: string): string[] {
  if (!rawCorsOrigins || typeof rawCorsOrigins !== 'string') return [];
  const results: string[] = [];
  for (const entry of rawCorsOrigins.split(',')) {
    const trimmed = entry.trim();
    if (!trimmed || trimmed === '*' || trimmed.startsWith('MY_')) continue;
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        results.push(parsed.origin.toLowerCase());
      }
    } catch {
      // Ignore malformed origin entry
    }
  }
  return results;
}

export function isOriginAllowed(
  originHeader: string | undefined,
  hostHeader: string | undefined,
  configuredAppUrl = process.env.APP_URL,
  configuredCorsOrigins = process.env.CORS_ORIGINS,
): boolean {
  if (!originHeader) return true;
  let parsedOrigin: URL;
  try {
    parsedOrigin = new URL(originHeader);
  } catch {
    return false;
  }

  const normalizedOrigin = parsedOrigin.origin.toLowerCase();
  const allowed = new Set<string>([
    'http://localhost:3000',
    'http://127.0.0.1:3000',
    'https://localhost:3000',
    'https://127.0.0.1:3000',
  ]);

  if (hostHeader) {
    const cleanHost = hostHeader.trim().toLowerCase();
    allowed.add(`http://${cleanHost}`);
    allowed.add(`https://${cleanHost}`);
  }

  if (configuredAppUrl && !configuredAppUrl.startsWith('MY_')) {
    try {
      allowed.add(new URL(configuredAppUrl).origin.toLowerCase());
    } catch {
      // Ignore malformed APP_URL
    }
  }

  for (const origin of parseCorsOrigins(configuredCorsOrigins)) {
    allowed.add(origin);
  }

  return allowed.has(normalizedOrigin);
}

export function createHttpsRedirectMiddleware(isProd: boolean) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!isProd) {
      next();
      return;
    }
    const host = (req.headers.host || '').toLowerCase();
    const isLocal = host.startsWith('localhost') || host.startsWith('127.0.0.1');
    const proto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
    if (!isLocal && proto === 'http' && req.path !== '/api/v1/health') {
      res.redirect(301, `https://${req.headers.host}${req.originalUrl}`);
      return;
    }
    next();
  };
}

export function createSecurityHeadersMiddleware(isProd: boolean) {
  return (req: Request, res: Response, next: NextFunction): void => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'geolocation=(self), camera=(), microphone=()');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
    res.setHeader('X-Permitted-Cross-Domain-Policies', 'none');
    res.setHeader('X-DNS-Prefetch-Control', 'off');
    if (isProd) {
      res.setHeader(
        'Content-Security-Policy',
        [
          "default-src 'self'",
          "script-src 'self' 'unsafe-inline' https://apis.google.com https://www.gstatic.com",
          "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://unpkg.com",
          "font-src 'self' data: https://fonts.gstatic.com",
          "img-src 'self' data: blob: https:",
          "connect-src 'self' https: wss:",
          "object-src 'none'",
          "base-uri 'self'",
          "form-action 'self'",
          'upgrade-insecure-requests',
        ].join('; '),
      );
    }
    if (isProd || req.secure || req.headers['x-forwarded-proto'] === 'https') {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    next();
  };
}

export function createCorsMiddleware(options?: { appUrl?: string; corsOrigins?: string }) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const origin = req.headers.origin;
    if (!origin) {
      next();
      return;
    }

    if (
      !isOriginAllowed(
        origin,
        req.headers.host,
        options?.appUrl ?? process.env.APP_URL,
        options?.corsOrigins ?? process.env.CORS_ORIGINS,
      )
    ) {
      res.status(403).json({
        ok: false,
        error: {
          code: 'CORS_ORIGIN_FORBIDDEN',
          message: 'Cross-origin request rejected by server CORS allowlist.',
        },
      });
      return;
    }

    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Device-Token, X-Requested-With');
    res.setHeader('Access-Control-Max-Age', '600');

    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }

    next();
  };
}

interface AuthedWsClient {
  ws: WebSocket;
  principal: AuthenticatedPrincipal;
  isAlive: boolean;
}

export interface TelemetryWsController {
  wss: WebSocketServer;
  broadcastTelemetry: (measurement: StoredMeasurementRecord, alerts: EnvironmentalAlertRecord[]) => void;
  broadcastAlert: (alert: EnvironmentalAlertRecord) => void;
  getAuthenticatedClientCount: () => number;
  close: () => Promise<void>;
}

export function attachTelemetryWebSocketServer(options: {
  server: http.Server;
  db: BackendDatabase;
  mqttWorker: TelemetryIngestionWorker;
  verifyToken?: TokenVerifierFn;
  appUrl?: string;
  corsOrigins?: string;
  authTimeoutMs?: number;
  eventBus?: RealtimeEventBus;
}): TelemetryWsController {
  const { server, db, mqttWorker } = options;
  const verifyToken = options.verifyToken ?? ((token: string) => verifyFirebaseIdToken(token));
  const authTimeoutMs = options.authTimeoutMs ?? 4000;

  const wss = new WebSocketServer({ noServer: true, maxPayload: 16 * 1024 });
  const authenticatedClients = new Map<WebSocket, AuthedWsClient>();

  const authenticateToken = async (rawToken: string): Promise<AuthenticatedPrincipal> => {
    const claims = await verifyToken(rawToken.trim());
    const roles: Role[] = db.resolveUserRoles(claims.uid, claims.email, claims.emailVerified);
    return {
      uid: claims.uid,
      email: claims.email,
      emailVerified: claims.emailVerified,
      displayName: claims.displayName,
      roles,
      authSource: options.verifyToken ? 'test-harness' : 'firebase-jwt',
    };
  };

  const canClientReceiveDeviceEvent = (principal: AuthenticatedPrincipal, deviceId: string | undefined): boolean => {
    if (!deviceId) return true;
    const device = db.getDevice(deviceId);
    if (!device || device.privacyMode !== 'restricted_organization') return true;
    return device.ownerUid === principal.uid || hasAnyRole(principal.roles, ['admin', 'researcher']);
  };

  const sendSafe = (ws: WebSocket, payload: Record<string, unknown>) => {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(payload));
    }
  };

  const handleUpgrade = (req: http.IncomingMessage, socket: Duplex, head: Buffer) => {
    let pathname = '';
    try {
      pathname = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`).pathname;
    } catch {
      socket.destroy();
      return;
    }
    if (pathname !== '/ws/telemetry') {
      return;
    }

    if (
      !isOriginAllowed(
        req.headers.origin,
        req.headers.host,
        options.appUrl ?? process.env.APP_URL,
        options.corsOrigins ?? process.env.CORS_ORIGINS,
      )
    ) {
      socket.write('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
      socket.destroy();
      return;
    }

    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit('connection', ws, req);
    });
  };

  server.on('upgrade', handleUpgrade);

  wss.on('connection', (ws, req) => {
    let settled = false;
    const authHeader = req.headers.authorization;
    const headerToken =
      typeof authHeader === 'string' && authHeader.startsWith('Bearer ')
        ? authHeader.slice('Bearer '.length).trim()
        : '';

    const completeAuth = async (token: string) => {
      if (settled) return;
      try {
        const principal = await authenticateToken(token);
        settled = true;
        clearTimeout(timeoutHandle);
        authenticatedClients.set(ws, { ws, principal, isAlive: true });
        sendSafe(ws, {
          type: 'ws:connected',
          uid: principal.uid,
          roles: principal.roles,
          timestamp: new Date().toISOString(),
          mqtt: mqttWorker.getStatus(),
        });
      } catch (err) {
        settled = true;
        clearTimeout(timeoutHandle);
        sendSafe(ws, {
          type: 'ws:error',
          code: 'UNAUTHORIZED',
          message: err instanceof Error ? err.message : 'Invalid telemetry stream token.',
        });
        ws.close(4401, 'Unauthorized');
      }
    };

    const timeoutHandle = setTimeout(() => {
      if (!settled) {
        settled = true;
        sendSafe(ws, {
          type: 'ws:error',
          code: 'AUTH_TIMEOUT',
          message: 'WebSocket authentication handshake timed out.',
        });
        ws.close(4401, 'Authentication timeout');
      }
    }, authTimeoutMs);

    ws.on('pong', () => {
      const entry = authenticatedClients.get(ws);
      if (entry) entry.isAlive = true;
    });

    ws.on('message', (raw) => {
      try {
        const msg = JSON.parse(String(raw)) as { type?: string; token?: string };
        if (!settled && msg.type === 'ws:auth' && typeof msg.token === 'string' && msg.token.trim()) {
          void completeAuth(msg.token);
          return;
        }
        if (msg.type === 'ws:ping') {
          sendSafe(ws, { type: 'ws:pong', timestamp: new Date().toISOString() });
        }
      } catch {
        // Ignore malformed client frame
      }
    });

    ws.on('close', () => {
      clearTimeout(timeoutHandle);
      authenticatedClients.delete(ws);
    });

    ws.on('error', () => {
      clearTimeout(timeoutHandle);
      authenticatedClients.delete(ws);
    });

    if (headerToken) {
      void completeAuth(headerToken);
    }
  });

  const heartbeatInterval = setInterval(() => {
    for (const [ws, client] of authenticatedClients.entries()) {
      if (!client.isAlive) {
        authenticatedClients.delete(ws);
        ws.terminate();
        continue;
      }
      client.isAlive = false;
      ws.ping();
    }
  }, 30_000);
  heartbeatInterval.unref();

  const broadcastTelemetryLocal = (
    measurement: StoredMeasurementRecord,
    alerts: EnvironmentalAlertRecord[],
  ) => {
    for (const { ws, principal } of authenticatedClients.values()) {
      if (!canClientReceiveDeviceEvent(principal, measurement.deviceId)) continue;
      sendSafe(ws, { type: 'telemetry:ingested', measurement });
      for (const alert of alerts) {
        sendSafe(ws, { type: 'alert:created', alert });
      }
    }
  };

  const broadcastAlertLocal = (alert: EnvironmentalAlertRecord) => {
    for (const { ws, principal } of authenticatedClients.values()) {
      if (!canClientReceiveDeviceEvent(principal, alert.deviceId)) continue;
      sendSafe(ws, { type: 'alert:updated', alert });
    }
  };

  const unsubscribeEventBus = options.eventBus
    ? options.eventBus.subscribe((event) => {
        if (event.eventType === 'telemetry:ingested') {
          broadcastTelemetryLocal(event.measurement, event.alerts);
        } else if (event.eventType === 'alert:updated') {
          broadcastAlertLocal(event.alert);
        }
      })
    : null;

  return {
    wss,
    broadcastTelemetry: broadcastTelemetryLocal,
    broadcastAlert: broadcastAlertLocal,
    getAuthenticatedClientCount: () => authenticatedClients.size,
    close: async () => {
      if (unsubscribeEventBus) unsubscribeEventBus();
      clearInterval(heartbeatInterval);
      server.off('upgrade', handleUpgrade);
      for (const client of wss.clients) {
        try {
          client.close(1001, 'Server shutting down');
        } catch {
          // ignore
        }
      }
      await new Promise<void>((resolve) => {
        wss.close(() => resolve());
      });
    },
  };
}
