import crypto from 'node:crypto';
import path from 'node:path';
import express, { type Request, type Response, type Router } from 'express';
import { BackendDatabase } from '../db';
import { CollaborationPgDatabase } from '../collaboration/pgDatabase';
import { TelemetryIngestionWorker } from '../mqttWorker';
import { createApiV1Router } from '../apiV1Router';
import {
  clearDemoSessionCookie,
  DEMO_COOKIE_NAME,
  DEMO_MAX_MUTATIONS_PER_SESSION,
  DemoSandboxInstance,
  DemoSandboxStore,
  isCsrfSafeForDemoRequest,
  readDemoSessionIdFromRequest,
  setDemoSessionCookie,
  SHOWCASE_USER_IDENTITY,
} from './demoSession';
import {
  buildDemoCatalogPayload,
  DEMO_DISCLAIMER_BANNER,
  seedDemoSandbox,
} from './demoSandboxSeed';

export interface DemoRouterOptions {
  demoStore?: DemoSandboxStore;
}

export function createDemoRouter(options: DemoRouterOptions = {}): Router {
  const router = express.Router();
  const store = options.demoStore ?? new DemoSandboxStore();
  // Prevent simultaneous PGlite WASM initialization spikes from taking down
  // the single 512 MiB production instance.
  let sessionCreationTail: Promise<void> = Promise.resolve();

  async function createSandboxSession(req: Request, res: Response): Promise<DemoSandboxInstance> {
    let releaseCreation!: () => void;
    const previousCreation = sessionCreationTail;
    sessionCreationTail = new Promise<void>((resolve) => {
      releaseCreation = resolve;
    });
    await previousCreation;

    try {
      await store.reserveSlot();
      return await createSandboxSessionLocked(req, res);
    } finally {
      releaseCreation();
    }
  }

  async function createSandboxSessionLocked(req: Request, res: Response): Promise<DemoSandboxInstance> {
    const sessionId = store.generateSessionId();
    const internalToken = `demo_tok_${crypto.randomBytes(24).toString('hex')}`;
    const storageDir = path.join(store['rootDir'], sessionId);
    const exportsDir = path.join(storageDir, 'f20-exports');

    const sqliteDb = new BackendDatabase({
      dbPath: ':memory:',
      storageDir,
    });

    const pgDb = new CollaborationPgDatabase({
      inMemory: true,
      temporaryDisk: true,
      storageDir,
    });

    const now = Date.now();
    const seedManifest = await seedDemoSandbox(sqliteDb, pgDb, exportsDir);

    const dummyMqttWorker = new TelemetryIngestionWorker(sqliteDb, () => {});

    const sandboxRouter = createApiV1Router({
      db: sqliteDb,
      mqttWorker: dummyMqttWorker,
      pgDb,
      blueprintExportsDir: exportsDir,
      isDemoSandbox: true,
      verifyToken: async (token: string) => {
        if (token === internalToken) {
          return {
            uid: SHOWCASE_USER_IDENTITY.uid,
            email: SHOWCASE_USER_IDENTITY.email,
            emailVerified: true,
            displayName: SHOWCASE_USER_IDENTITY.displayName,
          };
        }
        throw new Error('Invalid demonstration sandbox bearer token');
      },
    });

    const instance: DemoSandboxInstance = {
      sessionId,
      internalToken,
      storageDir,
      exportsDir,
      sqliteDb,
      pgDb,
      sandboxRouter,
      createdAtMs: now,
      lastAccessedAtMs: now,
      expiresAtMs: now + 2 * 60 * 60 * 1000,
      mutationCount: 0,
      seedManifest,
    };

    await store.put(instance);
    setDemoSessionCookie(req, res, sessionId);
    return instance;
  }

  // --------------------------------------------------------------------------
  // Catalog & Previews (Public, no session required)
  // --------------------------------------------------------------------------
  router.get('/catalog', (_req: Request, res: Response) => {
    res.json(buildDemoCatalogPayload());
  });

  // --------------------------------------------------------------------------
  // Session Lifecycle
  // --------------------------------------------------------------------------
  router.get('/session', (req: Request, res: Response) => {
    const sid = readDemoSessionIdFromRequest(req);
    if (!sid) {
      res.json({ ok: true, active: false, identity: null });
      return;
    }
    const inst = store.get(sid);
    if (!inst) {
      res.json({ ok: true, active: false, identity: null });
      return;
    }
    res.json({
      ok: true,
      active: true,
      sessionId: inst.sessionId,
      identity: SHOWCASE_USER_IDENTITY,
      expiresAt: new Date(inst.expiresAtMs).toISOString(),
      createdAt: new Date(inst.createdAtMs).toISOString(),
      mutationsRemaining: Math.max(0, DEMO_MAX_MUTATIONS_PER_SESSION - inst.mutationCount),
      manifest: inst.seedManifest,
    });
  });

  router.post('/session', async (req: Request, res: Response) => {
    try {
      if (!isCsrfSafeForDemoRequest(req)) {
        res.status(403).json({
          ok: false,
          error: { code: 'CSRF_BLOCKED', message: 'Cross-origin state modification blocked.' },
        });
        return;
      }
      const existingSid = readDemoSessionIdFromRequest(req);
      if (existingSid) {
        const existingInst = store.get(existingSid);
        if (existingInst) {
          setDemoSessionCookie(req, res, existingInst.sessionId);
          res.json({
            ok: true,
            active: true,
            resumed: true,
            sessionId: existingInst.sessionId,
            identity: SHOWCASE_USER_IDENTITY,
            expiresAt: new Date(existingInst.expiresAtMs).toISOString(),
            manifest: existingInst.seedManifest,
          });
          return;
        }
      }

      const instance = await createSandboxSession(req, res);
      res.status(201).json({
        ok: true,
        active: true,
        resumed: false,
        sessionId: instance.sessionId,
        identity: SHOWCASE_USER_IDENTITY,
        expiresAt: new Date(instance.expiresAtMs).toISOString(),
        manifest: instance.seedManifest,
      });
    } catch (err) {
      console.error('[demoRouter] failed to initialize session:', err);
      res.status(500).json({
        ok: false,
        error: {
          code: 'DEMO_INIT_FAILED',
          message: err instanceof Error ? err.message : 'Unable to create demonstration sandbox.',
        },
      });
    }
  });

  router.post('/reset', async (req: Request, res: Response) => {
    try {
      if (!isCsrfSafeForDemoRequest(req)) {
        res.status(403).json({
          ok: false,
          error: { code: 'CSRF_BLOCKED', message: 'Cross-origin state modification blocked.' },
        });
        return;
      }
      const existingSid = readDemoSessionIdFromRequest(req);
      if (existingSid) {
        await store.destroy(existingSid);
      }
      const instance = await createSandboxSession(req, res);
      res.json({
        ok: true,
        reset: true,
        sessionId: instance.sessionId,
        identity: SHOWCASE_USER_IDENTITY,
        expiresAt: new Date(instance.expiresAtMs).toISOString(),
        manifest: instance.seedManifest,
      });
    } catch (err) {
      console.error('[demoRouter] failed to reset session:', err);
      res.status(500).json({
        ok: false,
        error: { code: 'DEMO_RESET_FAILED', message: 'Failed to reset demonstration sandbox.' },
      });
    }
  });

  const exitHandler = async (req: Request, res: Response) => {
    if (!isCsrfSafeForDemoRequest(req)) {
      res.status(403).json({
        ok: false,
        error: { code: 'CSRF_BLOCKED', message: 'Cross-origin state modification blocked.' },
      });
      return;
    }
    const sid = readDemoSessionIdFromRequest(req);
    if (sid) {
      await store.destroy(sid);
    }
    clearDemoSessionCookie(req, res);
    res.json({
      ok: true,
      message: 'Showcase demo sandbox exited and temporary data discarded.',
    });
  };

  router.post('/exit', exitHandler);
  router.delete('/session', exitHandler);

  // --------------------------------------------------------------------------
  // Sandboxed API Middleware (/api/v1/demo/sandbox/*)
  // --------------------------------------------------------------------------
  router.use('/sandbox', (req: Request, res: Response, next) => {
    const sid = readDemoSessionIdFromRequest(req);
    if (!sid) {
      res.status(401).json({
        ok: false,
        error: {
          code: 'DEMO_SESSION_REQUIRED',
          message: 'No active showcase demo session. Click "Demo" or visit /demo to initialize a showcase sandbox.',
        },
      });
      return;
    }

    const instance = store.get(sid);
    if (!instance) {
      clearDemoSessionCookie(req, res);
      res.status(401).json({
        ok: false,
        error: {
          code: 'DEMO_SESSION_EXPIRED',
          message: 'Showcase demo sandbox expired. Enter Demo again to start a fresh sandbox.',
        },
      });
      return;
    }

    const isMutation = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method.toUpperCase());
    if (isMutation) {
      if (!isCsrfSafeForDemoRequest(req)) {
        res.status(403).json({
          ok: false,
          error: {
            code: 'CSRF_BLOCKED',
            message: 'Cross-origin request validation failed for demo sandbox mutation.',
          },
        });
        return;
      }
      if (instance.mutationCount >= DEMO_MAX_MUTATIONS_PER_SESSION) {
        res.status(429).json({
          ok: false,
          error: {
            code: 'DEMO_MUTATION_BUDGET_EXCEEDED',
            message: `Sandbox mutation limit (${DEMO_MAX_MUTATIONS_PER_SESSION}) reached. Reset demo to restore initial state.`,
          },
        });
        return;
      }
      instance.mutationCount++;
    }

    // Always tag outgoing demo responses with non-production header (strict ASCII for HTTP headers)
    res.setHeader('X-EcoSphere-Demo-Sandbox', 'true');
    res.setHeader('X-EcoSphere-Disclaimer', DEMO_DISCLAIMER_BANNER.replace(/[^\x20-\x7E]/g, '-'));

    const subPath = req.path;

    // Intercept external provider calls inside Demo
    if (req.method === 'GET' && subPath === '/monitoring/providers') {
      res.json({
        ok: true,
        fetchedAt: new Date().toISOString(),
        providers: [
          {
            providerId: 'openmeteo-demo',
            providerName: 'Open-Meteo Air Quality (DEMO Sandbox)',
            status: 'LIVE_CONNECTED',
            attribution: 'Preloaded Open-Meteo Atmospheric Forecast Curves',
            fetchedAt: new Date().toISOString(),
            readings: [
              {
                id: 'om-demo-1',
                providerId: 'openmeteo-demo',
                providerName: 'Open-Meteo DEMO',
                attribution: 'DEMO',
                dataOrigin: 'OFFICIAL_EXTERNAL_DATA',
                siteId: 'site-creek-demo',
                siteName: 'Sample Creek Basin (Demo)',
                lat: 39.741,
                lng: -105.221,
                parameter: 'pm25',
                value: 11.2,
                unit: 'ug/m3',
                observedAt: new Date().toISOString(),
                fetchedAt: new Date().toISOString(),
                validationStatus: 'VALIDATED',
              },
            ],
          },
          {
            providerId: 'usgs-water-demo',
            providerName: 'USGS Water Services (DEMO)',
            status: 'LIVE_CONNECTED',
            attribution: 'USGS National Water Information System (Demo Reference)',
            fetchedAt: new Date().toISOString(),
            readings: [
              {
                id: 'usgs-demo-1',
                providerId: 'usgs-water-demo',
                providerName: 'USGS DEMO',
                attribution: 'DEMO',
                dataOrigin: 'OFFICIAL_EXTERNAL_DATA',
                siteId: '06719505',
                siteName: 'Sample Creek Reference Weir',
                lat: 39.741,
                lng: -105.221,
                parameter: 'discharge',
                value: 0.82,
                unit: 'cms',
                observedAt: new Date().toISOString(),
                fetchedAt: new Date().toISOString(),
                validationStatus: 'VALIDATED',
              },
            ],
          },
          {
            providerId: 'openaq-demo',
            providerName: 'OpenAQ Platform (DEMO Offline)',
            status: 'UNAVAILABLE',
            message: 'OpenAQ live API disabled in demo sandbox.',
            attribution: 'OpenAQ Open Data Platform',
            fetchedAt: new Date().toISOString(),
            readings: [],
          },
          {
            providerId: 'copernicus-demo',
            providerName: 'Copernicus Data Space Ecosystem (DEMO Preloaded)',
            status: 'LIVE_CONNECTED',
            attribution: 'Sentinel-2 L2A Preloaded Scene Archive (Offline Demonstration)',
            fetchedAt: new Date().toISOString(),
            readings: [],
          },
        ],
      });
      return;
    }

    if (req.method === 'GET' && subPath === '/monitoring/mqtt/status') {
      res.json({
        ok: true,
        mqtt: {
          configured: false,
          connected: false,
          brokerUrl: 'disabled://demo-sandbox',
          reconnectAttempts: 0,
          subscriptions: [],
          stats: { received: 22, processed: 22, failed: 0, deduped: 0 },
          notice: 'Live MQTT broker ingestion is disabled in Showcase Demo mode. Telemetry is pre-seeded in the isolated SQLite sandbox.',
        },
      });
      return;
    }

    if (subPath.startsWith('/migration/')) {
      res.status(403).json({
        ok: false,
        error: {
          code: 'DEMO_MIGRATION_BLOCKED',
          message: 'Local-to-cloud migration is disabled in public showcase demo mode to prevent accidental data contamination.',
        },
      });
      return;
    }

    if (req.method === 'POST' && subPath === '/users/me/role-request') {
      res.status(403).json({
        ok: false,
        error: {
          code: 'DEMO_ROLE_REQUEST_BLOCKED',
          message: 'The showcase demo researcher already holds all four roles (member, researcher, reviewer, admin) inside the demonstration sandbox.',
        },
      });
      return;
    }

    if (req.method === 'POST' && subPath.startsWith('/collaboration/auth/')) {
      res.json({
        ok: true,
        message: 'You are automatically authenticated as EcoSphere Showcase Researcher in demo mode.',
        user: {
          id: 'cusr-demo-researcher',
          email: SHOWCASE_USER_IDENTITY.email,
          displayName: SHOWCASE_USER_IDENTITY.displayName,
          authProvider: 'DEMO_SHOWCASE',
          platformRoles: ['member', 'researcher', 'reviewer', 'admin'],
        },
      });
      return;
    }

    // Set internal token authorization for sandboxRouter execution
    req.headers.authorization = `Bearer ${instance.internalToken}`;

    // Delegate to sandbox router
    instance.sandboxRouter(req, res, next);
  });

  return router;
}
