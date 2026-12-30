import 'dotenv/config';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { createServer as createViteServer } from 'vite';
import { BackendDatabase } from './src/server/db';
import { TelemetryIngestionWorker } from './src/server/mqttWorker';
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

  const db = new BackendDatabase();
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
  let wsController: ReturnType<typeof attachTelemetryWebSocketServer> | null = null;

  const mqttWorker = new TelemetryIngestionWorker(
    db,
    (measurement: StoredMeasurementRecord, alerts: EnvironmentalAlertRecord[]) => {
      wsController?.broadcastTelemetry(measurement, alerts);
    },
  );
  wsController = attachTelemetryWebSocketServer({
    server,
    db,
    mqttWorker,
  });
  mqttWorker.start();

  app.use('/api/v1', createCorsMiddleware());
  app.use(
    '/api/v1',
    createApiV1Router({
      db,
      mqttWorker,
      onTelemetryBroadcast: (measurement, alerts) => {
        wsController?.broadcastTelemetry(measurement, alerts);
      },
      onAlertBroadcast: (alert) => {
        wsController?.broadcastAlert(alert);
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
        mqttConfigured: diag.mqttConfigured,
        openAqConfigured: diag.openAqConfigured,
        copernicusConfigured: diag.copernicusConfigured,
        warningsCount: diag.warnings.length,
      }),
    );
  });

  const shutdown = async () => {
    await mqttWorker.stop();
    if (wsController) {
      await wsController.close();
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
