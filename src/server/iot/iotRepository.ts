import crypto from 'node:crypto';
import type { BackendDatabase } from '../db';
import { LedgerService } from '../ledger/ledgerService';
import type { LedgerEventType } from '../ledger/ledgerTypes';
import type {
  CreateStationInput,
  DeviceLifecycleEventRecord,
  DeviceLifecycleEventType,
  MonitoringStationRecord,
} from './iotTypes';

function mapStationRow(row: Record<string, unknown>): MonitoringStationRecord {
  return {
    id: String(row.id),
    name: String(row.name),
    code: String(row.code),
    region: String(row.region),
    lat: Number(row.lat),
    lng: Number(row.lng),
    precisionM: Number(row.precision_m),
    privacyMode: String(row.privacy_mode) as MonitoringStationRecord['privacyMode'],
    organization: String(row.organization),
    description: String(row.description ?? ''),
    status: String(row.status) as MonitoringStationRecord['status'],
    createdByUid: String(row.created_by_uid),
    deviceCount: row.device_count !== undefined ? Number(row.device_count) : undefined,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

function mapLifecycleRow(row: Record<string, unknown>): DeviceLifecycleEventRecord {
  let details: Record<string, unknown> = {};
  try {
    details = JSON.parse(String(row.details_json || '{}')) as Record<string, unknown>;
  } catch {
    details = {};
  }
  return {
    id: String(row.id),
    deviceId: String(row.device_id),
    eventType: String(row.event_type) as DeviceLifecycleEventType,
    actorUid: String(row.actor_uid),
    actorDisplay: String(row.actor_display),
    summary: String(row.summary),
    details,
    occurredAt: String(row.occurred_at),
    createdAt: String(row.created_at),
  };
}

export class IotRepository {
  private readonly ledger: LedgerService;

  constructor(private readonly db: BackendDatabase) {
    this.ledger = new LedgerService(db);
  }

  listStations(): MonitoringStationRecord[] {
    const rows = this.db.db
      .prepare(
        `SELECT s.*,
                (SELECT COUNT(*) FROM environmental_devices d WHERE d.station_id = s.id) AS device_count
         FROM monitoring_stations s
         ORDER BY s.name ASC`,
      )
      .all() as Array<Record<string, unknown>>;
    return rows.map(mapStationRow);
  }

  getStationById(id: string): MonitoringStationRecord | null {
    const row = this.db.db
      .prepare(
        `SELECT s.*,
                (SELECT COUNT(*) FROM environmental_devices d WHERE d.station_id = s.id) AS device_count
         FROM monitoring_stations s
         WHERE s.id = ?`,
      )
      .get(id) as Record<string, unknown> | undefined;
    return row ? mapStationRow(row) : null;
  }

  getStationByCode(code: string): MonitoringStationRecord | null {
    const row = this.db.db
      .prepare('SELECT * FROM monitoring_stations WHERE UPPER(code) = UPPER(?)')
      .get(code) as Record<string, unknown> | undefined;
    return row ? mapStationRow(row) : null;
  }

  createStation(input: CreateStationInput, actorUid: string): MonitoringStationRecord {
    const now = new Date().toISOString();
    const id = `stn-${crypto.randomUUID().slice(0, 8)}`;
    this.db.db
      .prepare(
        `INSERT INTO monitoring_stations
         (id, name, code, region, lat, lng, precision_m, privacy_mode, organization, description, status, created_by_uid, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.name,
        input.code,
        input.region,
        input.lat,
        input.lng,
        input.precisionM ?? 250,
        input.privacyMode ?? 'public_approximate',
        input.organization ?? 'Community Monitoring Network',
        input.description ?? '',
        input.status ?? 'ACTIVE',
        actorUid,
        now,
        now,
      );
    return this.getStationById(id)!;
  }

  updateStation(id: string, input: Partial<CreateStationInput>): MonitoringStationRecord | null {
    const existing = this.getStationById(id);
    if (!existing) return null;
    const now = new Date().toISOString();
    this.db.db
      .prepare(
        `UPDATE monitoring_stations
         SET name = ?, code = ?, region = ?, lat = ?, lng = ?, precision_m = ?, privacy_mode = ?, organization = ?, description = ?, status = ?, updated_at = ?
         WHERE id = ?`,
      )
      .run(
        input.name ?? existing.name,
        input.code ?? existing.code,
        input.region ?? existing.region,
        input.lat ?? existing.lat,
        input.lng ?? existing.lng,
        input.precisionM ?? existing.precisionM,
        input.privacyMode ?? existing.privacyMode,
        input.organization ?? existing.organization,
        input.description ?? existing.description,
        input.status ?? existing.status,
        now,
        id,
      );
    return this.getStationById(id);
  }

  recordLifecycleEvent(
    params: {
      deviceId: string;
      eventType: DeviceLifecycleEventType;
      actorUid: string;
      actorDisplay: string;
      summary: string;
      details?: Record<string, unknown>;
      occurredAt?: string;
    },
    options?: { insideTransaction?: boolean; recordLedger?: boolean; actorRole?: string },
  ): DeviceLifecycleEventRecord {
    const now = new Date().toISOString();
    const id = `dle-${crypto.randomUUID().slice(0, 10)}`;
    const occurredAt = params.occurredAt ?? now;

    const doWrite = () => {
      this.db.db
        .prepare(
          `INSERT INTO device_lifecycle_events
           (id, device_id, event_type, actor_uid, actor_display, summary, details_json, occurred_at, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          id,
          params.deviceId,
          params.eventType,
          params.actorUid,
          params.actorDisplay,
          params.summary,
          JSON.stringify(params.details ?? {}),
          occurredAt,
          now,
        );

      if (options?.recordLedger !== false) {
        const ledgerEventType: LedgerEventType =
          params.eventType === 'MAINTENANCE' || params.eventType === 'CALIBRATION'
            ? 'MEASUREMENT_REVIEWED'
            : 'LEDGER_EVENT_CORRECTED';
        this.ledger.recordIntegrationEvent(
          {
            idempotencyKey: `iot:device:${params.deviceId}:${params.eventType}:${id}`,
            eventType: ledgerEventType,
            sourceType: 'sensor_device',
            sourceRecordId: params.deviceId,
            actorId: params.actorUid,
            actorRole: options?.actorRole ?? 'admin',
            occurredAt,
            payload: {
              lifecycleEventId: id,
              deviceId: params.deviceId,
              deviceEventType: params.eventType,
              summary: params.summary,
              details: params.details ?? {},
            },
            metadata: { module: 'F10', domain: 'iot_sensors' },
          },
          { insideTransaction: true },
        );
      }

      const row = this.db.db
        .prepare('SELECT * FROM device_lifecycle_events WHERE id = ?')
        .get(id) as Record<string, unknown>;
      return mapLifecycleRow(row);
    };

    return options?.insideTransaction ? doWrite() : this.db.runTransaction(doWrite);
  }

  listLifecycleEvents(deviceId: string, limit = 100): DeviceLifecycleEventRecord[] {
    const rows = this.db.db
      .prepare(
        'SELECT * FROM device_lifecycle_events WHERE device_id = ? ORDER BY occurred_at DESC, created_at DESC LIMIT ?',
      )
      .all(deviceId, Math.min(Math.max(limit, 1), 300)) as Array<Record<string, unknown>>;
    return rows.map(mapLifecycleRow);
  }
}
