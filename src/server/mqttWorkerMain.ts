/**
 * EcoSphere AI — Dedicated Cloud Run MQTT Ingestion Worker Entrypoint
 *
 * Designed to run as a single-leader service (`ecosphere-mqtt-worker`, minScale=1, maxScale=1)
 * decoupled from the auto-scaling HTTP/WebSocket API tier.
 * - Acquires a distributed PostgreSQL worker lease (`mqtt-ingestor`) before starting MQTT.
 * - Renews the lease on a heartbeat interval; stops ingestion immediately if lease is lost.
 * - Publishes ingested telemetry to the PostgreSQL realtime outbox so all API replicas fan out over WebSockets.
 * - Exposes minimal /healthz and /readyz HTTP endpoints for Cloud Run probes.
 * - Shuts down cleanly on SIGTERM / SIGINT and releases the worker lease.
 */

import 'dotenv/config';
import crypto from 'node:crypto';
import http from 'node:http';
import { BackendDatabase } from './db';
import { TelemetryIngestionWorker } from './mqttWorker';
import { ProductionPgDatabase, resolvePostgresConnectionString } from './postgres/pgDatabase';
import {
  InProcessRealtimeEventBus,
  PostgresRealtimeEventBus,
  type RealtimeEventBus,
} from './realtimeEventBus';
import type { EnvironmentalAlertRecord, StoredMeasurementRecord } from './types';

const LEASE_NAME = 'mqtt-ingestor';
const LEASE_TTL_SECONDS = 45;
const RENEW_INTERVAL_MS = 15_000;

async function startWorkerService(): Promise<void> {
  const port = Number(process.env.PORT || 8080);
  const holderId = `${process.env.K_REVISION || 'local'}-${crypto.randomUUID().slice(0, 8)}`;

  const db = new BackendDatabase();
  const connStr = resolvePostgresConnectionString();
  let pg: ProductionPgDatabase | null = null;
  let eventBus: RealtimeEventBus = new InProcessRealtimeEventBus();
  let hasLease = !connStr; // In standalone non-PG mode, operate as single local worker.
  let shuttingDown = false;

  if (connStr) {
    pg = new ProductionPgDatabase({ connectionString: connStr });
    await pg.runMigrations();
    eventBus = new PostgresRealtimeEventBus(pg);
    await eventBus.start();
  }

  const mqttWorker = new TelemetryIngestionWorker(
    db,
    async (measurement: StoredMeasurementRecord, alerts: EnvironmentalAlertRecord[]) => {
      await eventBus.publish({
        eventType: 'telemetry:ingested',
        deviceId: measurement.deviceId,
        measurement,
        alerts,
      });
    },
  );

  const tryAcquireAndStart = async (): Promise<void> => {
    if (!pg || shuttingDown) return;
    const lease = await pg.acquireWorkerLease(LEASE_NAME, holderId, LEASE_TTL_SECONDS, {
      service: 'ecosphere-mqtt-worker',
      startedAt: new Date().toISOString(),
    });
    if (lease) {
      hasLease = true;
      mqttWorker.start();
    } else {
      hasLease = false;
    }
  };

  if (pg) {
    await tryAcquireAndStart();
  } else {
    mqttWorker.start();
  }

  const leaseTimer = pg
    ? setInterval(() => {
        if (shuttingDown || !pg) return;
        void (async () => {
          try {
            if (hasLease) {
              const ok = await pg.renewWorkerLease(LEASE_NAME, holderId, LEASE_TTL_SECONDS);
              if (!ok) {
                hasLease = false;
                await mqttWorker.stop();
              }
            } else {
              await tryAcquireAndStart();
            }
          } catch (err) {
            console.error(
              JSON.stringify({
                event: 'worker_lease_error',
                holderId,
                error: err instanceof Error ? err.message : String(err),
              }),
            );
          }
        })();
      }, RENEW_INTERVAL_MS)
    : null;
  leaseTimer?.unref();

  const healthServer = http.createServer((req, res) => {
    const url = req.url || '/';
    if (url === '/healthz' || url === '/api/v1/health/live') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          ok: true,
          service: 'ecosphere-mqtt-worker',
          holderId,
          hasLease,
          eventBusMode: eventBus.mode,
          mqtt: mqttWorker.getStatus(),
        }),
      );
      return;
    }
    if (url === '/readyz' || url === '/api/v1/health/ready') {
      const ready = hasLease || !pg;
      res.writeHead(ready ? 200 : 503, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: ready, hasLease, holderId, mqtt: mqttWorker.getStatus() }));
      return;
    }
    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: false, error: 'NOT_FOUND' }));
  });

  healthServer.listen(port, '0.0.0.0', () => {
    console.log(
      JSON.stringify({
        event: 'mqtt_worker_service_started',
        port,
        holderId,
        hasLease,
        postgresEnabled: Boolean(pg),
        mqttStatus: mqttWorker.getStatus().status,
      }),
    );
  });

  const shutdown = async () => {
    if (shuttingDown) return;
    shuttingDown = true;
    if (leaseTimer) clearInterval(leaseTimer);
    await mqttWorker.stop();
    if (pg && hasLease) {
      try {
        await pg.releaseWorkerLease(LEASE_NAME, holderId);
      } catch {
        // Ignore release errors during forced termination
      }
    }
    await eventBus.close();
    if (pg) await pg.close();
    await new Promise<void>((resolve) => healthServer.close(() => resolve()));
    db.close();
    process.exit(0);
  };

  process.on('SIGTERM', () => {
    void shutdown();
  });
  process.on('SIGINT', () => {
    void shutdown();
  });
}

void startWorkerService();
