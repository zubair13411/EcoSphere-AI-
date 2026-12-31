import 'dotenv/config';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { createServer as createViteServer } from 'vite';
import { BackendDatabase } from './src/server/db';
import { TelemetryIngestionWorker } from './src/server/mqttWorker';
import { PostgresCoreRepository } from './src/server/postgres/coreRepository';
import { CollaborationPgDatabase } from './src/server/collaboration/pgDatabase';
import { resolveObjectStorageAdapter } from './src/server/storage/objectStorage';
import { restoreSqliteSnapshotBeforeOpen, SqliteSnapshotPersistence } from './src/server/sqliteSnapshotPersistence';
import { ProductionPgDatabase, resolvePostgresConnectionString } from './src/server/postgres/pgDatabase';
import {
  InProcessRealtimeEventBus,
  PostgresRealtimeEventBus,
  type RealtimeEventBus,
} from './src/server/realtimeEventBus';
import { createApiV1Router } from './src/server/apiV1Router';
import {
  attachTelemetryWebSocketServer,
  createCorsMiddleware,
  createHttpsRedirectMiddleware,
  createSecurityHeadersMiddleware,
  validateStartupEnvironment,
} from './src/server/security';
import type { EnvironmentalAlertRecord, StoredMeasurementRecord } from './src/server/types';

async function bootstrap() {
  const diag = validateStartupEnvironment();
  const port = diag.port;
  const isProd = diag.nodeEnv === 'production';

  const dataDir = path.resolve(process.cwd(), process.env.ECOSPHERE_DATA_DIR || '.ecosphere-data');
  const sqlitePath = path.join(dataDir, 'ecosphere-backend.sqlite');
  const evidenceDir = path.join(dataDir, 'evidence-objects');
  fs.mkdirSync(evidenceDir, { recursive: true });
  const objectStorage = resolveObjectStorageAdapter({ localRootDir: evidenceDir });
  const storageBackend = objectStorage.backend;
  const requireSqliteSnapshot = (process.env.REQUIRE_SQLITE_SNAPSHOT_IN_PRODUCTION ?? 'false').trim().toLowerCase() === 'true';
  const snapshotEnabled = storageBackend === 'neon' || requireSqliteSnapshot;

  // Render Free disks are ephemeral. Restore the last acknowledged SQLite
  // snapshot before BackendDatabase opens the file or initializes empty tables.
  const snapshotRestore = snapshotEnabled
    ? await restoreSqliteSnapshotBeforeOpen(sqlitePath, objectStorage)
    : { restored: false, objectKey: '', sha256: null, sizeBytes: 0, restoredAt: null };
  const db = new BackendDatabase({ dbPath: sqlitePath, storageDir: dataDir });
  const sqliteSnapshots = snapshotEnabled
    ? new SqliteSnapshotPersistence(db, objectStorage)
    : null;
  if (sqliteSnapshots) {
    await sqliteSnapshots.initialize();
  }
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use(createHttpsRedirectMiddleware(isProd));
  app.use(createSecurityHeadersMiddleware(isProd));
  // Block direct access to sensitive dotfiles, backups, keys, or internal blueprint specs
  app.use((req, res, next) => {
    const p = req.path.toLowerCase();
    const isViteInternal = !isProd && p.startsWith('/node_modules/.vite/');
    if (
      !isViteInternal &&
      (p.includes('/.env') ||
        p.includes('/.git') ||
        p.includes('/.ecosphere-') ||
        p.includes('/.aistudio') ||
        p.startsWith('/assets/aistudio/') ||
        p.endsWith('.sqlite') ||
        p.endsWith('.sqlite-wal') ||
        p.endsWith('.sqlite-shm') ||
        p.endsWith('.db') ||
        p.endsWith('.pem') ||
        p.endsWith('.key'))
    ) {
      res.status(404).end();
      return;
    }
    next();
  });
  app.use(express.json({ limit: '10mb' }));

  const server = http.createServer(app);
  const embeddedMqttEnabled = (process.env.ENABLE_EMBEDDED_MQTT_WORKER ?? 'true').trim().toLowerCase() !== 'false';
  const pgConnStr = resolvePostgresConnectionString();

  let pg: ProductionPgDatabase | null = null;
  let pgCore: PostgresCoreRepository | null = null;
  let collaborationPgDb: CollaborationPgDatabase | null = null;
  let eventBus: RealtimeEventBus = new InProcessRealtimeEventBus();
  if (pgConnStr) {
    pg = new ProductionPgDatabase({ connectionString: pgConnStr });

    // Production deployments use a least-privilege runtime role. Schema changes are
    // applied separately by the migration owner; do not require DDL privileges at boot.
    const runDatabaseMigrations =
      (process.env.RUN_DATABASE_MIGRATIONS ?? 'true').trim().toLowerCase() !== 'false';
    if (runDatabaseMigrations) {
      await pg.runMigrations();
    } else {
      const verifiedMigrations = await pg.verifyMigrations();
      const schemaHealth = await pg.healthCheck();
      if (
        !schemaHealth.ok ||
        verifiedMigrations.length < 1 ||
        schemaHealth.migrationCount !== verifiedMigrations.length
      ) {
        throw new Error(
          'PostgreSQL schema is not ready or does not match this build. Apply the checked-in migrations before starting with RUN_DATABASE_MIGRATIONS=false.',
        );
      }
    }

    pgCore = new PostgresCoreRepository(pg);
    collaborationPgDb = new CollaborationPgDatabase({ forceExternal: true });
    await collaborationPgDb.ensureInitialized();
    eventBus = new PostgresRealtimeEventBus(pg);
  }
  await eventBus.start();

  // Rehydrate the operational device registry from PostgreSQL before the MQTT
  // worker accepts messages. Render's local filesystem can be ephemeral.
  let postgresDevicesHydrated = 0;
  if (pgCore) {
    const persistedDevices = await pgCore.listDevices();
    for (const device of persistedDevices) {
      const withCredential = await pgCore.getDeviceWithAuth(device.deviceId);
      if (withCredential) {
        db.saveDevice(withCredential.device, withCredential.credentialHash);
        postgresDevicesHydrated += 1;
      }
    }
  }

  let wsController: ReturnType<typeof attachTelemetryWebSocketServer> | null = null;

  const mqttWorker = new TelemetryIngestionWorker(
    db,
    (measurement: StoredMeasurementRecord, alerts: EnvironmentalAlertRecord[]) => {
      void (async () => {
        if (pgCore) {
          await pgCore.ingestMeasurementTransactional(measurement, alerts);
        } else {
          await eventBus.publish({
            eventType: 'telemetry:ingested',
            deviceId: measurement.deviceId,
            measurement,
            alerts,
          });
        }
        // MQTT writes are acknowledged only after the Neon snapshot is durable.
        if (sqliteSnapshots) await sqliteSnapshots.flush();
      })().catch((error: unknown) => {
        console.error(
          JSON.stringify({
            event: 'telemetry_persistence_failed',
            deviceId: measurement.deviceId,
            message: error instanceof Error ? error.message : 'Unknown telemetry persistence error',
          }),
        );
      });
    },
  );
  wsController = attachTelemetryWebSocketServer({
    server,
    db,
    mqttWorker,
    eventBus,
  });
  if (embeddedMqttEnabled) {
    mqttWorker.start();
  }

  app.use('/api/v1', createCorsMiddleware());

  // Mutating API responses are delayed until the whole synchronous SQLite state
  // has been snapshotted and checksum-verified in Neon private object storage.
  if (sqliteSnapshots) {
    app.use('/api/v1', (req, res, next) => {
      if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method.toUpperCase())) {
        next();
        return;
      }
      const response = res as unknown as { end: (...args: any[]) => any; statusCode: number; removeHeader: (name: string) => void; setHeader: (name: string, value: string) => void };
      const originalEnd = response.end.bind(res);
      let ending = false;
      response.end = (...args: any[]) => {
        if (ending) return res;
        ending = true;
        void sqliteSnapshots.flush()
          .then(() => originalEnd(...args))
          .catch((error: unknown) => {
            console.error(JSON.stringify({
              event: 'sqlite_snapshot_flush_failed',
              method: req.method,
              path: req.path,
              message: error instanceof Error ? error.message : 'Unknown snapshot persistence error',
            }));
            response.statusCode = 503;
            response.removeHeader('Content-Length');
            response.removeHeader('ETag');
            response.setHeader('Content-Type', 'application/json; charset=utf-8');
            originalEnd(JSON.stringify({
              ok: false,
              error: {
                code: 'DURABLE_PERSISTENCE_FAILED',
                message: 'The write could not be confirmed in durable storage. Please retry safely.',
              },
            }));
          });
        return res;
      };
      next();
    });
  }

  app.get('/api/v1/health/live', (_req, res) => {
    res.status(200).json({
      ok: true,
      service: 'ecosphere-backend',
      timestamp: new Date().toISOString(),
    });
  });

  app.get('/api/v1/health/ready', async (_req, res) => {
    const sqliteHealth = db.checkHealth();
    const pgHealth = pg ? await pg.healthCheck() : null;
    const collaborationPgHealth = collaborationPgDb ? await collaborationPgDb.checkHealth() : null;
    const requirePg = (process.env.REQUIRE_POSTGRES_IN_PRODUCTION ?? 'false').trim().toLowerCase() === 'true';
    const requireGcs = (process.env.REQUIRE_GCS_IN_PRODUCTION ?? 'false').trim().toLowerCase() === 'true';
    const requireObjectStorage = (process.env.REQUIRE_OBJECT_STORAGE_IN_PRODUCTION ?? 'false').trim().toLowerCase() === 'true';
    const requireCorePostgres = (process.env.REQUIRE_CORE_POSTGRES_IN_PRODUCTION ?? 'false').trim().toLowerCase() === 'true';
    const requireSnapshot = (process.env.REQUIRE_SQLITE_SNAPSHOT_IN_PRODUCTION ?? 'false').trim().toLowerCase() === 'true';
    // Core API CRUD still uses BackendDatabase (node:sqlite). Only device/telemetry
    // mirrors, selected repositories, and F19 use PostgreSQL; never report full
    // production readiness until the complete core persistence cutover is verified.
    const corePostgresCutoverComplete = false;
    const gcsBucketConfigured = Boolean(
      process.env.GCS_BUCKET_NAME?.trim() && !process.env.GCS_BUCKET_NAME.trim().startsWith('MY_'),
    );
    const pgReady = requirePg
      ? Boolean(pgHealth?.ok && pgHealth.migrationCount > 0 && collaborationPgHealth?.ok)
      : (!pgHealth || pgHealth.ok) && (!collaborationPgHealth || collaborationPgHealth.ok);
    const gcsStorageConfigured = storageBackend === 'gcs' && gcsBucketConfigured;
    const neonStorageConfigured = storageBackend === 'neon' && objectStorage.bucketName === process.env.NEON_STORAGE_BUCKET;
    const storageConfigured = requireGcs
      ? gcsStorageConfigured
      : requireObjectStorage
        ? gcsStorageConfigured || neonStorageConfigured
        : storageBackend === 'local' || gcsStorageConfigured || neonStorageConfigured;
    const storageConnected = storageConfigured && (
      requireObjectStorage && objectStorage.checkHealth
        ? await objectStorage.checkHealth()
        : true
    );
    const snapshotReady = requireSnapshot
      ? Boolean(sqliteSnapshots && await sqliteSnapshots.checkHealth())
      : !requireSnapshot;
    const corePersistenceReady = (!requireCorePostgres || corePostgresCutoverComplete) && snapshotReady;
    const ready = Boolean(sqliteHealth.ok) && pgReady && storageConfigured && storageConnected && corePersistenceReady;

    res.status(ready ? 200 : 503).json({
      ok: ready,
      service: 'ecosphere-backend',
      embeddedMqttEnabled,
      eventBusMode: eventBus.mode,
      sqlite: {
        ok: sqliteHealth.ok,
        journalMode: sqliteHealth.journalMode,
      },
      postgres: pgHealth
        ? {
            ok: pgHealth.ok,
            required: requirePg,
            driver: pgHealth.driver,
            tableCount: pgHealth.tableCount,
            migrationCount: pgHealth.migrationCount,
            latencyMs: pgHealth.latencyMs,
          }
        : { configured: false, required: requirePg },
      collaborationPostgres: collaborationPgHealth
        ? { ok: collaborationPgHealth.ok, version: collaborationPgHealth.version }
        : { configured: false, required: requirePg },
      corePersistence: {
        mode: sqliteSnapshots ? 'sqlite_neon_snapshot' : 'sqlite_local',
        cutoverComplete: corePostgresCutoverComplete,
        requiredPostgres: requireCorePostgres,
        snapshotRequired: requireSnapshot,
        snapshot: sqliteSnapshots?.getStatus() ?? null,
        restoredFromSnapshotAtBoot: snapshotRestore.restored,
        ready: corePersistenceReady,
        warning: corePostgresCutoverComplete ? undefined : 'core_api_routes_still_use_sqlite_with_remote_snapshot_compatibility',
      },
      storage: {
        backend: storageBackend,
        requiredGcs: requireGcs,
        required: requireGcs || requireObjectStorage,
        bucketName: objectStorage.bucketName,
        configured: storageConfigured,
        connected: storageConnected,
        ...(isProd && storageBackend === 'local'
          ? { warning: 'ephemeral_local_storage_in_production' }
          : {}),
      },
      mqtt: mqttWorker.getStatus(),
    });
  });

  app.use(
    '/api/v1',
    createApiV1Router({
      db,
      mqttWorker,
      pgCore: pgCore ?? undefined,
      pgDb: collaborationPgDb ?? undefined,
      objectStorage,
      onTelemetryBroadcast: (measurement, alerts) => {
        if (eventBus.mode === 'postgres_outbox') {
          void eventBus.publish({
            eventType: 'telemetry:ingested',
            deviceId: measurement.deviceId,
            measurement,
            alerts,
          });
        } else {
          wsController?.broadcastTelemetry(measurement, alerts);
        }
      },
      onAlertBroadcast: (alert) => {
        if (eventBus.mode === 'postgres_outbox') {
          void eventBus.publish({
            eventType: 'alert:updated',
            deviceId: alert.deviceId,
            alert,
          });
        } else {
          wsController?.broadcastAlert(alert);
        }
      },
    }),
  );

  // Return structured JSON 404 for unknown API paths instead of falling through to SPA HTML
  app.use('/api', (_req, res) => {
    res.status(404).json({
      ok: false,
      error: { code: 'API_ROUTE_NOT_FOUND', message: 'Requested API endpoint does not exist.' },
    });
  });

  // Safe global error handler (never expose stack traces to clients)
  app.use((err: unknown, req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (res.headersSent) {
      next(err);
      return;
    }
    const isJsonSyntaxError =
      err instanceof SyntaxError && 'status' in err && (err as { status?: number }).status === 400;
    if (isJsonSyntaxError) {
      res.status(400).json({
        ok: false,
        error: { code: 'INVALID_JSON', message: 'Malformed JSON request payload.' },
      });
      return;
    }
    if (req.path.startsWith('/api')) {
      res.status(500).json({
        ok: false,
        error: { code: 'INTERNAL_ERROR', message: 'An unexpected server error occurred.' },
      });
      return;
    }
    res.status(500).send('An unexpected error occurred.');
  });

  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(
      express.static(distDir, {
        dotfiles: 'ignore',
        maxAge: '1h',
      }),
    );
    app.get('*', (_req, res) => {
      const indexHtml = path.join(distDir, 'index.html');
      if (fs.existsSync(indexHtml)) {
        res.sendFile(indexHtml);
      } else {
        res.status(503).send('Production build missing. Run npm run build.');
      }
    });
  }

  server.listen(port, '0.0.0.0', () => {
    console.log(
      JSON.stringify({
        event: 'server_started',
        port,
        mode: isProd ? 'production' : 'development',
        firebaseProjectId: diag.firebaseProjectId || 'unconfigured',
        sqliteMode: db.checkHealth().journalMode,
        postgresDevicesHydrated,
        sqliteSnapshotRestored: snapshotRestore.restored,
        sqliteSnapshotEnabled: Boolean(sqliteSnapshots),
        sqliteSnapshotObjectKey: sqliteSnapshots?.getStatus().objectKey ?? null,
        collaborationPostgresMode: collaborationPgDb?.mode ?? 'unconfigured',
        mqttConfigured: diag.mqttConfigured,
        openAqConfigured: diag.openAqConfigured,
        copernicusConfigured: diag.copernicusConfigured,
        warningsCount: diag.warnings.length,
      }),
    );
  });

  const shutdown = async () => {
    await mqttWorker.stop();
    if (sqliteSnapshots) {
      await sqliteSnapshots.flush();
    }
    if (wsController) {
      await wsController.close();
    }
    await eventBus.close();
    if (collaborationPgDb) {
      await collaborationPgDb.close();
    }
    if (pg) {
      await pg.close();
    }
    await new Promise<void>((resolve) => {
      server.close(() => resolve());
    });
    try {
      db.checkpointWal('TRUNCATE');
    } catch {
      // Ignore checkpoint error during shutdown
    }
    db.close();
    process.exit(0);
  };

  process.on('SIGINT', () => {
    void shutdown();
  });
  process.on('SIGTERM', () => {
    void shutdown();
  });
}

void bootstrap();
