/**
 * EcoSphere AI — Production PostgreSQL Core Repository
 *
 * Implements parameterized, transactional PostgreSQL persistence for core
 * domain records (users, devices, idempotent telemetry measurements, redacted
 * dead letters, alerts, audit events, and durable object storage manifests).
 */

import crypto from 'node:crypto';
import { redactSecretsFromJson } from '../iot/iotEngine';
import type { EvidenceBlobMetaRecord } from '../db';
import type {
  EnvironmentalAlertRecord,
  EnvironmentalDeviceRecord,
  ServerAuditEvent,
  StoredMeasurementRecord,
} from '../types';
import type { ProductionPgDatabase, PgQueryable } from './pgDatabase';

export interface StorageManifestRecord {
  id: string;
  backend: 'local' | 'gcs' | 'neon';
  bucketName: string | null;
  objectKey: string;
  privacyClass: 'private' | 'public_derivative';
  contentType: string;
  sizeBytes: number;
  sha256: string;
  entityType: string;
  entityId: string | null;
  ownerUid: string | null;
  metadata?: Record<string, unknown>;
}

export class PostgresCoreRepository {
  constructor(private readonly pg: ProductionPgDatabase) {}

  async upsertUser(user: {
    uid: string;
    email: string;
    displayName: string;
    bio?: string;
    affiliation?: string;
    nowIso?: string;
  }): Promise<void> {
    const now = user.nowIso ?? new Date().toISOString();
    await this.pg.query(
      `INSERT INTO users (uid, email, display_name, bio, affiliation, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $6)
       ON CONFLICT (uid) DO UPDATE
         SET email = EXCLUDED.email,
             display_name = EXCLUDED.display_name,
             updated_at = EXCLUDED.updated_at`,
      [user.uid, user.email, user.displayName, user.bio ?? '', user.affiliation ?? '', now],
    );
  }

  async getUser(uid: string): Promise<{ uid: string; email: string; displayName: string } | null> {
    const res = await this.pg.query<{ uid: string; email: string; display_name: string }>(
      'SELECT uid, email, display_name FROM users WHERE uid = $1',
      [uid],
    );
    const row = res.rows[0];
    if (!row) return null;
    return { uid: row.uid, email: row.email, displayName: row.display_name };
  }

  async saveDevice(device: EnvironmentalDeviceRecord, credentialHash: string): Promise<void> {
    await this.pg.query(
      `INSERT INTO environmental_devices (
         device_id, owner_uid, category, operational_status, calibration_status,
         credential_hash, payload_json, created_at, updated_at, mode, station_id, retired_at
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
       ON CONFLICT (device_id) DO UPDATE
         SET category = EXCLUDED.category,
             operational_status = EXCLUDED.operational_status,
             calibration_status = EXCLUDED.calibration_status,
             credential_hash = EXCLUDED.credential_hash,
             payload_json = EXCLUDED.payload_json,
             updated_at = EXCLUDED.updated_at,
             mode = EXCLUDED.mode,
             station_id = EXCLUDED.station_id,
             retired_at = EXCLUDED.retired_at`,
      [
        device.deviceId,
        device.ownerUid,
        device.category,
        device.operationalStatus,
        device.calibrationStatus,
        credentialHash,
        JSON.stringify(device),
        device.createdAt,
        device.updatedAt,
        device.mode ?? 'PHYSICAL',
        device.stationId ?? null,
        (device as EnvironmentalDeviceRecord & { retiredAt?: string | null }).retiredAt ?? null,
      ],
    );
  }

  async getDeviceWithAuth(
    deviceId: string,
  ): Promise<{ device: EnvironmentalDeviceRecord; credentialHash: string } | null> {
    const res = await this.pg.query<{ payload_json: string; credential_hash: string }>(
      'SELECT payload_json, credential_hash FROM environmental_devices WHERE device_id = $1',
      [deviceId],
    );
    const row = res.rows[0];
    if (!row) return null;
    return {
      device: JSON.parse(row.payload_json) as EnvironmentalDeviceRecord,
      credentialHash: row.credential_hash,
    };
  }

  async listDevices(): Promise<EnvironmentalDeviceRecord[]> {
    const res = await this.pg.query<{ payload_json: string }>(
      'SELECT payload_json FROM environmental_devices ORDER BY created_at DESC',
    );
    return res.rows.map((r) => JSON.parse(r.payload_json) as EnvironmentalDeviceRecord);
  }

  /**
   * Atomically persists a telemetry measurement with (device_id, measurement_id)
   * idempotency, optionally saves generated alerts, and appends realtime outbox
   * events in the exact same PostgreSQL transaction so broadcasts only fire after commit.
   */
  async ingestMeasurementTransactional(
    measurement: StoredMeasurementRecord,
    alerts: EnvironmentalAlertRecord[] = [],
  ): Promise<{ inserted: boolean; measurement: StoredMeasurementRecord }> {
    return await this.pg.transaction(async (tx: PgQueryable) => {
      const insertRes = await tx.query<{ id: string }>(
        `INSERT INTO environmental_measurements (
           id, device_id, measurement_id, owner_uid, measurement_type,
           measured_at, received_at, validation_status, data_origin, payload_json,
           canonical_value, canonical_unit, original_value, original_unit, updated_at
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)
         ON CONFLICT (device_id, measurement_id) DO NOTHING
         RETURNING id`,
        [
          measurement.id,
          measurement.deviceId,
          measurement.measurementId,
          measurement.ownerUid,
          measurement.measurementType,
          measurement.measuredAt,
          measurement.receivedAt,
          measurement.validationStatus,
          measurement.dataOrigin,
          JSON.stringify(measurement),
          measurement.rawValue,
          measurement.unit,
          measurement.rawValue,
          measurement.unit,
          measurement.receivedAt,
        ],
      );

      if (insertRes.rowCount === 0) {
        const existingRes = await tx.query<{ payload_json: string }>(
          'SELECT payload_json FROM environmental_measurements WHERE device_id = $1 AND measurement_id = $2',
          [measurement.deviceId, measurement.measurementId],
        );
        return {
          inserted: false,
          measurement: existingRes.rows[0]
            ? (JSON.parse(existingRes.rows[0].payload_json) as StoredMeasurementRecord)
            : measurement,
        };
      }

      for (const alert of alerts) {
        await tx.query(
          `INSERT INTO environmental_alerts (
             id, device_id, owner_uid, condition_type, severity, status,
             payload_json, created_at, updated_at
           ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
           ON CONFLICT (id) DO NOTHING`,
          [
            alert.id,
            alert.deviceId,
            alert.ownerUid,
            alert.conditionType,
            alert.severity,
            alert.status,
            JSON.stringify(alert),
            alert.createdAt,
            alert.updatedAt,
          ],
        );
        await this.pg.publishRealtimeEvent(
          'alert:created',
          { alert },
          alert.deviceId,
          tx,
        );
      }

      await this.pg.publishRealtimeEvent(
        'telemetry:ingested',
        { measurement, alertCount: alerts.length },
        measurement.deviceId,
        tx,
      );

      return { inserted: true, measurement };
    });
  }

  async listMeasurementsForDevice(deviceId: string, limit = 50): Promise<StoredMeasurementRecord[]> {
    const safeLimit = Math.max(1, Math.min(500, Math.floor(limit)));
    const res = await this.pg.query<{ payload_json: string }>(
      `SELECT payload_json FROM environmental_measurements
       WHERE device_id = $1
       ORDER BY measured_at DESC
       LIMIT $2`,
      [deviceId, safeLimit],
    );
    return res.rows.map((r) => JSON.parse(r.payload_json) as StoredMeasurementRecord);
  }

  async listRecentMeasurements(limit = 120): Promise<StoredMeasurementRecord[]> {
    const safeLimit = Math.max(1, Math.min(500, Math.floor(limit)));
    const res = await this.pg.query<{ payload_json: string }>(
      `SELECT payload_json FROM environmental_measurements
       ORDER BY measured_at DESC
       LIMIT $1`,
      [safeLimit],
    );
    return res.rows.map((r) => JSON.parse(r.payload_json) as StoredMeasurementRecord);
  }

  async listAlertsForDevice(deviceId: string, limit = 50): Promise<EnvironmentalAlertRecord[]> {
    const safeLimit = Math.max(1, Math.min(500, Math.floor(limit)));
    const res = await this.pg.query<{ payload_json: string }>(
      `SELECT payload_json FROM environmental_alerts
       WHERE device_id = $1
       ORDER BY created_at DESC
       LIMIT $2`,
      [deviceId, safeLimit],
    );
    return res.rows.map((r) => JSON.parse(r.payload_json) as EnvironmentalAlertRecord);
  }

  async recordDeadLetter(entry: {
    id?: string;
    deviceId: string | null;
    measurementId: string | null;
    reason: string;
    rawPayload: string;
    retryCount?: number;
    createdAt?: string;
  }): Promise<void> {
    const safePayload = redactSecretsFromJson(entry.rawPayload);
    await this.pg.query(
      `INSERT INTO telemetry_dead_letters (
         id, device_id, measurement_id, reason, raw_payload_json, retry_count, created_at
       ) VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [
        entry.id ?? `dlq-pg-${crypto.randomUUID().slice(0, 12)}`,
        entry.deviceId,
        entry.measurementId,
        entry.reason,
        safePayload,
        entry.retryCount ?? 0,
        entry.createdAt ?? new Date().toISOString(),
      ],
    );
  }

  async listDeadLetters(limit = 50): Promise<Array<{ id: string; reason: string; rawPayloadJson: string }>> {
    const res = await this.pg.query<{ id: string; reason: string; raw_payload_json: string }>(
      'SELECT id, reason, raw_payload_json FROM telemetry_dead_letters ORDER BY created_at DESC LIMIT $1',
      [limit],
    );
    return res.rows.map((r) => ({
      id: r.id,
      reason: r.reason,
      rawPayloadJson: r.raw_payload_json,
    }));
  }

  async appendAuditEvent(event: ServerAuditEvent): Promise<void> {
    await this.pg.query(
      `INSERT INTO audit_events (
         id, actor_uid, actor_display, action, target_type, target_id, reason, metadata_json, created_at
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [
        event.id,
        event.actorUid,
        event.actorDisplay,
        event.action,
        event.targetType,
        event.targetId,
        event.reason,
        JSON.stringify(event.metadata ?? {}),
        event.createdAt,
      ],
    );
  }

  async deleteEvidenceMetadata(id: string): Promise<void> {
    await this.pg.query('DELETE FROM evidence_metadata WHERE id = $1', [id]);
  }

  async recordStorageObject(rec: StorageManifestRecord): Promise<void> {
    await this.pg.query(
      `INSERT INTO storage_object_manifest (
         id, backend, bucket_name, object_key, privacy_class, content_type,
         size_bytes, sha256, entity_type, entity_id, owner_uid, metadata_json
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::jsonb)
       ON CONFLICT (backend, object_key) DO UPDATE
         SET sha256 = EXCLUDED.sha256,
             size_bytes = EXCLUDED.size_bytes,
             content_type = EXCLUDED.content_type,
             metadata_json = EXCLUDED.metadata_json`,
      [
        rec.id,
        rec.backend,
        rec.bucketName,
        rec.objectKey,
        rec.privacyClass,
        rec.contentType,
        rec.sizeBytes,
        rec.sha256,
        rec.entityType,
        rec.entityId,
        rec.ownerUid,
        JSON.stringify(rec.metadata ?? {}),
      ],
    );
  }

  async saveEvidenceMetadata(meta: EvidenceBlobMetaRecord): Promise<void> {
    await this.pg.query(
      `INSERT INTO evidence_metadata (
         id, report_id, owner_uid, original_file_name, safe_storage_name,
         mime_type, size_bytes, sha256, exif_stripped, original_path, public_path, created_at
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
       ON CONFLICT (id) DO UPDATE SET
         original_file_name = EXCLUDED.original_file_name,
         safe_storage_name = EXCLUDED.safe_storage_name,
         mime_type = EXCLUDED.mime_type,
         size_bytes = EXCLUDED.size_bytes,
         sha256 = EXCLUDED.sha256,
         exif_stripped = EXCLUDED.exif_stripped,
         original_path = EXCLUDED.original_path,
         public_path = EXCLUDED.public_path`,
      [
        meta.id,
        meta.reportId,
        meta.ownerUid,
        meta.originalFileName,
        meta.safeStorageName,
        meta.mimeType,
        meta.sizeBytes,
        meta.sha256,
        meta.exifStripped ? 1 : 0,
        meta.originalPath,
        meta.publicPath,
        meta.createdAt,
      ],
    );
  }

  async getEvidenceMetadata(id: string): Promise<EvidenceBlobMetaRecord | null> {
    const res = await this.pg.query<{
      id: string;
      report_id: string;
      owner_uid: string;
      original_file_name: string;
      safe_storage_name: string;
      mime_type: string;
      size_bytes: string | number;
      sha256: string;
      exif_stripped: string | number | boolean;
      original_path: string;
      public_path: string | null;
      created_at: string;
    }>('SELECT * FROM evidence_metadata WHERE id = $1', [id]);
    const row = res.rows[0];
    if (!row) return null;
    return {
      id: row.id,
      reportId: row.report_id,
      ownerUid: row.owner_uid,
      originalFileName: row.original_file_name,
      safeStorageName: row.safe_storage_name,
      mimeType: row.mime_type,
      sizeBytes: Number(row.size_bytes),
      sha256: row.sha256,
      exifStripped: Number(row.exif_stripped) !== 0,
      originalPath: row.original_path,
      publicPath: row.public_path,
      createdAt: row.created_at,
    };
  }

  async deleteStorageObject(backend: 'local' | 'gcs' | 'neon', objectKey: string): Promise<void> {
    await this.pg.query('DELETE FROM storage_object_manifest WHERE backend = $1 AND object_key = $2', [backend, objectKey]);
  }

  async getStorageObject(backend: 'local' | 'gcs' | 'neon', objectKey: string): Promise<StorageManifestRecord | null> {
    const res = await this.pg.query<{
      id: string;
      backend: 'local' | 'gcs' | 'neon';
      bucket_name: string | null;
      object_key: string;
      privacy_class: 'private' | 'public_derivative';
      content_type: string;
      size_bytes: string | number;
      sha256: string;
      entity_type: string;
      entity_id: string | null;
      owner_uid: string | null;
      metadata_json: Record<string, unknown>;
    }>(
      'SELECT * FROM storage_object_manifest WHERE backend = $1 AND object_key = $2',
      [backend, objectKey],
    );
    const r = res.rows[0];
    if (!r) return null;
    return {
      id: r.id,
      backend: r.backend,
      bucketName: r.bucket_name,
      objectKey: r.object_key,
      privacyClass: r.privacy_class,
      contentType: r.content_type,
      sizeBytes: Number(r.size_bytes),
      sha256: r.sha256,
      entityType: r.entity_type,
      entityId: r.entity_id,
      ownerUid: r.owner_uid,
      metadata: r.metadata_json,
    };
  }
}
