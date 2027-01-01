/**
 * EcoSphere AI — Multi-Instance Realtime Event Bus
 *
 * Bridges TelemetryIngestionWorker / REST mutations to WebSocket servers across
 * multiple Cloud Run instances via PostgreSQL LISTEN/NOTIFY + transactional outbox.
 * Falls back cleanly to in-process dispatch when no PostgreSQL connection is configured.
 */

import type { ProductionPgDatabase, RealtimeOutboxEvent } from './postgres/pgDatabase';
import type { EnvironmentalAlertRecord, StoredMeasurementRecord } from './types';

export type RealtimeBroadcastEvent =
  | {
      eventType: 'telemetry:ingested';
      deviceId: string | null;
      measurement: StoredMeasurementRecord;
      alerts: EnvironmentalAlertRecord[];
    }
  | {
      eventType: 'alert:updated';
      deviceId: string | null;
      alert: EnvironmentalAlertRecord;
    };

export type RealtimeEventHandler = (event: RealtimeBroadcastEvent) => void;

export interface RealtimeEventBus {
  readonly mode: 'postgres_outbox' | 'in_process';
  start(): Promise<void>;
  publish(event: RealtimeBroadcastEvent): Promise<void>;
  subscribe(handler: RealtimeEventHandler): () => void;
  close(): Promise<void>;
}

export class InProcessRealtimeEventBus implements RealtimeEventBus {
  readonly mode = 'in_process' as const;
  private readonly handlers = new Set<RealtimeEventHandler>();

  async start(): Promise<void> {
    // No external subscription required.
  }

  async publish(event: RealtimeBroadcastEvent): Promise<void> {
    for (const handler of this.handlers) {
      handler(event);
    }
  }

  subscribe(handler: RealtimeEventHandler): () => void {
    this.handlers.add(handler);
    return () => {
      this.handlers.delete(handler);
    };
  }

  async close(): Promise<void> {
    this.handlers.clear();
  }
}

export class PostgresRealtimeEventBus implements RealtimeEventBus {
  readonly mode = 'postgres_outbox' as const;
  private readonly handlers = new Set<RealtimeEventHandler>();
  private unsubscribeNotify: (() => Promise<void>) | null = null;
  private lastSeenEventId = 0;
  private draining = false;
  private pendingDrain = false;
  private pollTimer: ReturnType<typeof setInterval> | null = null;

  constructor(private readonly pg: ProductionPgDatabase) {}

  async start(): Promise<void> {
    if (this.unsubscribeNotify) return;

    // Seed cursor at current tail so newly started replicas only receive new events
    const tailRes = await this.pg.query<{ max_id: string | number | null }>(
      'SELECT COALESCE(MAX(event_id), 0) AS max_id FROM realtime_event_outbox',
    );
    this.lastSeenEventId = Number(tailRes.rows[0]?.max_id ?? 0);

    this.unsubscribeNotify = await this.pg.subscribeRealtimeNotifications(() => {
      void this.drainOutbox().catch((error: unknown) => {
        console.error('[realtime] outbox notification drain failed:', error instanceof Error ? error.message : String(error));
      });
    });

    // LISTEN/NOTIFY is a latency optimization, not the only delivery path.
    // Polling also recovers events after a transient PostgreSQL listener disconnect.
    this.pollTimer = setInterval(() => {
      void this.drainOutbox().catch((error: unknown) => {
        console.error('[realtime] outbox poll failed:', error instanceof Error ? error.message : String(error));
      });
    }, 10_000);
    this.pollTimer.unref();
  }

  private dispatchOutboxRow(row: RealtimeOutboxEvent): void {
    const payload = row.payload ?? {};
    if (row.eventType === 'telemetry:ingested' && payload.measurement) {
      const event: RealtimeBroadcastEvent = {
        eventType: 'telemetry:ingested',
        deviceId: row.deviceId,
        measurement: payload.measurement as StoredMeasurementRecord,
        alerts: Array.isArray(payload.alerts)
          ? (payload.alerts as EnvironmentalAlertRecord[])
          : [],
      };
      for (const handler of this.handlers) handler(event);
    } else if (row.eventType === 'alert:updated' && payload.alert) {
      const event: RealtimeBroadcastEvent = {
        eventType: 'alert:updated',
        deviceId: row.deviceId,
        alert: payload.alert as EnvironmentalAlertRecord,
      };
      for (const handler of this.handlers) handler(event);
    }
  }

  async drainOutbox(): Promise<void> {
    if (this.draining) {
      this.pendingDrain = true;
      return;
    }
    this.draining = true;
    try {
      do {
        this.pendingDrain = false;
        const rows = await this.pg.listRealtimeEventsSince(this.lastSeenEventId, 200);
        for (const row of rows) {
          if (row.eventId > this.lastSeenEventId) {
            this.lastSeenEventId = row.eventId;
          }
          this.dispatchOutboxRow(row);
        }
      } while (this.pendingDrain);
    } finally {
      this.draining = false;
    }
  }

  async publish(event: RealtimeBroadcastEvent): Promise<void> {
    if (event.eventType === 'telemetry:ingested') {
      await this.pg.publishRealtimeEvent(
        'telemetry:ingested',
        { measurement: event.measurement, alerts: event.alerts },
        event.deviceId,
      );
      return;
    }
    await this.pg.publishRealtimeEvent(
      'alert:updated',
      { alert: event.alert },
      event.deviceId,
    );
  }

  subscribe(handler: RealtimeEventHandler): () => void {
    this.handlers.add(handler);
    return () => {
      this.handlers.delete(handler);
    };
  }

  async close(): Promise<void> {
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
    if (this.unsubscribeNotify) {
      await this.unsubscribeNotify();
      this.unsubscribeNotify = null;
    }
    this.handlers.clear();
  }
}
