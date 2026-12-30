import crypto from 'node:crypto';
import type { BackendDatabase } from '../db';
import { LedgerService } from '../ledger/ledgerService';
import { formatDepthLabel } from './soilEngine';
import {
  NUTRIENT_SOIL_PARAMETERS,
  type CreateSoilSampleInput,
  type CreateSoilSiteInput,
  type SoilImportBatchRecord,
  type SoilMoistureBasis,
  type SoilParameter,
  type SoilParameterRangeRecord,
  type SoilQualityStatus,
  type SoilSampleRecord,
  type SoilSiteRecord,
} from './soilTypes';

function parseStringArray(raw: unknown): string[] {
  if (typeof raw !== 'string' || !raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}

function parseErrorsArray(raw: unknown): Array<{ row: number; message: string }> {
  if (typeof raw !== 'string' || !raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function mapSiteRow(r: Record<string, unknown>): SoilSiteRecord {
  return {
    id: String(r.id),
    name: String(r.name),
    region: String(r.region),
    description: String(r.description || ''),
    lat: Number(r.lat),
    lng: Number(r.lng),
    precisionM: Number(r.precision_m ?? 50),
    elevationM: r.elevation_m === null || r.elevation_m === undefined ? null : Number(r.elevation_m),
    landUse: String(r.land_use || ''),
    soilTexture: String(r.soil_texture || ''),
    privacyMode:
      String(r.privacy_mode) === 'restricted_organization'
        ? 'restricted_organization'
        : 'public_approximate',
    linkedDeviceId: r.linked_device_id ? String(r.linked_device_id) : null,
    ownerUid: String(r.owner_uid),
    isActive: Number(r.is_active) === 1,
    isDemo: Number(r.is_demo) === 1,
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at),
  };
}

function mapSampleRow(r: Record<string, unknown>): SoilSampleRecord {
  return {
    id: String(r.id),
    siteId: String(r.site_id),
    sampledAt: String(r.sampled_at),
    depthCm: Number(r.depth_cm),
    depthLabel: String(r.depth_label),
    parameter: String(r.parameter) as SoilParameter,
    value: Number(r.value),
    unit: String(r.unit),
    moistureBasis: r.moisture_basis ? (String(r.moisture_basis) as SoilMoistureBasis) : null,
    method: String(r.method),
    extractMethod: String(r.extract_method || ''),
    instrumentOrLab: String(r.instrument_or_lab || ''),
    dataOrigin: String(r.data_origin) as SoilSampleRecord['dataOrigin'],
    providerName: String(r.provider_name || ''),
    qualityStatus: String(r.quality_status) as SoilQualityStatus,
    qualityFlags: parseStringArray(r.quality_flags_json),
    note: String(r.note || ''),
    attachmentName: r.attachment_name ? String(r.attachment_name) : null,
    attachmentMime: r.attachment_mime ? String(r.attachment_mime) : null,
    attachmentSizeBytes:
      r.attachment_size_bytes === null || r.attachment_size_bytes === undefined
        ? null
        : Number(r.attachment_size_bytes),
    attachmentSha256: r.attachment_sha256 ? String(r.attachment_sha256) : null,
    attachmentStorageName: r.attachment_storage_name ? String(r.attachment_storage_name) : null,
    importBatchId: r.import_batch_id ? String(r.import_batch_id) : null,
    idempotencyKey: r.idempotency_key ? String(r.idempotency_key) : null,
    supersedesSampleId: r.supersedes_sample_id ? String(r.supersedes_sample_id) : null,
    recordedByUid: String(r.recorded_by_uid),
    recordedByRole: String(r.recorded_by_role),
    isDemo: Number(r.is_demo) === 1,
    isSimulated: Number(r.is_simulated) === 1,
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at),
  };
}

function mapRangeRow(r: Record<string, unknown>): SoilParameterRangeRecord {
  return {
    id: String(r.id),
    siteId: r.site_id ? String(r.site_id) : null,
    parameter: String(r.parameter) as SoilParameter,
    unit: String(r.unit),
    moistureBasis: r.moisture_basis ? (String(r.moisture_basis) as SoilMoistureBasis) : null,
    depthCm: r.depth_cm === null || r.depth_cm === undefined ? null : Number(r.depth_cm),
    minValue: Number(r.min_value),
    maxValue: Number(r.max_value),
    referenceStandard: String(r.reference_standard || ''),
    configuredByUid: String(r.configured_by_uid),
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at),
  };
}

function mapImportBatchRow(r: Record<string, unknown>): SoilImportBatchRecord {
  return {
    id: String(r.id),
    siteId: String(r.site_id),
    providerName: String(r.provider_name),
    fileName: String(r.file_name),
    sha256: String(r.sha256),
    rowCount: Number(r.row_count),
    acceptedCount: Number(r.accepted_count),
    rejectedCount: Number(r.rejected_count),
    errors: parseErrorsArray(r.errors_json),
    importedByUid: String(r.imported_by_uid),
    createdAt: String(r.created_at),
  };
}

export class SoilRepository {
  readonly db: BackendDatabase;
  readonly ledger: LedgerService;

  constructor(db: BackendDatabase) {
    this.db = db;
    this.ledger = new LedgerService(db);
  }

  listSites(options?: {
    region?: string;
    search?: string;
    includeRestricted?: boolean;
    ownerUid?: string;
  }): SoilSiteRecord[] {
    const clauses: string[] = ['is_active = 1'];
    const params: Array<string | number> = [];

    if (!options?.includeRestricted) {
      if (options?.ownerUid) {
        clauses.push("(privacy_mode = 'public_approximate' OR owner_uid = ?)");
        params.push(options.ownerUid);
      } else {
        clauses.push("privacy_mode = 'public_approximate'");
      }
    }
    if (options?.region) {
      clauses.push('LOWER(region) = LOWER(?)');
      params.push(options.region.trim());
    }
    if (options?.search) {
      clauses.push('(LOWER(name) LIKE ? OR LOWER(region) LIKE ? OR LOWER(id) LIKE ?)');
      const like = `%${options.search.trim().toLowerCase()}%`;
      params.push(like, like, like);
    }

    const rows = this.db.db
      .prepare(`SELECT * FROM soil_sites WHERE ${clauses.join(' AND ')} ORDER BY updated_at DESC, name ASC LIMIT 200`)
      .all(...params) as Array<Record<string, unknown>>;

    return rows.map((row) => {
      const site = mapSiteRow(row);
      const stats = this.db.db
        .prepare(
          `SELECT COUNT(*) AS cnt, MAX(sampled_at) AS latest
           FROM soil_samples WHERE site_id = ?`,
        )
        .get(site.id) as { cnt: number; latest: string | null };

      const depthRows = this.db.db
        .prepare('SELECT DISTINCT depth_cm FROM soil_samples WHERE site_id = ? ORDER BY depth_cm ASC')
        .all(site.id) as Array<{ depth_cm: number }>;

      const methodRows = this.db.db
        .prepare('SELECT DISTINCT method FROM soil_samples WHERE site_id = ? ORDER BY method ASC')
        .all(site.id) as Array<{ method: string }>;

      const nutrientRow = this.db.db
        .prepare(
          `SELECT 1 AS ok FROM soil_samples
           WHERE site_id = ? AND parameter IN (${NUTRIENT_SOIL_PARAMETERS.map(() => '?').join(',')})
           LIMIT 1`,
        )
        .get(site.id, ...NUTRIENT_SOIL_PARAMETERS);

      return {
        ...site,
        sampleCount: Number(stats.cnt ?? 0),
        latestSampledAt: stats.latest ?? null,
        depthsCm: depthRows.map((d) => Number(d.depth_cm)),
        methods: methodRows.map((m) => String(m.method)),
        hasNutrients: Boolean(nutrientRow),
      };
    });
  }

  getSiteById(siteId: string): SoilSiteRecord | null {
    const row = this.db.db
      .prepare('SELECT * FROM soil_sites WHERE id = ?')
      .get(siteId) as Record<string, unknown> | undefined;
    if (!row) return null;
    return mapSiteRow(row);
  }

  createSite(input: CreateSoilSiteInput, actorUid: string): SoilSiteRecord {
    const now = new Date().toISOString();
    const id = `soil-site-${crypto.randomUUID().slice(0, 8)}`;
    this.db.db
      .prepare(
        `INSERT INTO soil_sites (
          id, name, region, description, lat, lng, precision_m, elevation_m,
          land_use, soil_texture, privacy_mode, linked_device_id, owner_uid,
          is_active, is_demo, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`,
      )
      .run(
        id,
        input.name.trim(),
        input.region.trim(),
        (input.description ?? '').trim().slice(0, 1000),
        input.lat,
        input.lng,
        Math.round(input.precisionM ?? 50),
        input.elevationM ?? null,
        (input.landUse ?? '').trim().slice(0, 120),
        (input.soilTexture ?? '').trim().slice(0, 120),
        input.privacyMode ?? 'public_approximate',
        input.linkedDeviceId ?? null,
        actorUid,
        input.isDemo ? 1 : 0,
        now,
        now,
      );
    return this.getSiteById(id)!;
  }

  updateSite(
    siteId: string,
    patch: Partial<CreateSoilSiteInput> & { isActive?: boolean },
  ): SoilSiteRecord | null {
    const existing = this.getSiteById(siteId);
    if (!existing) return null;
    const now = new Date().toISOString();
    this.db.db
      .prepare(
        `UPDATE soil_sites
         SET name = ?, region = ?, description = ?, lat = ?, lng = ?, precision_m = ?,
             elevation_m = ?, land_use = ?, soil_texture = ?, privacy_mode = ?,
             linked_device_id = ?, is_active = ?, updated_at = ?
         WHERE id = ?`,
      )
      .run(
        patch.name !== undefined ? patch.name.trim() : existing.name,
        patch.region !== undefined ? patch.region.trim() : existing.region,
        patch.description !== undefined ? patch.description.trim().slice(0, 1000) : existing.description,
        patch.lat !== undefined ? patch.lat : existing.lat,
        patch.lng !== undefined ? patch.lng : existing.lng,
        patch.precisionM !== undefined ? Math.round(patch.precisionM) : existing.precisionM,
        patch.elevationM !== undefined ? patch.elevationM : existing.elevationM,
        patch.landUse !== undefined ? patch.landUse.trim().slice(0, 120) : existing.landUse,
        patch.soilTexture !== undefined ? patch.soilTexture.trim().slice(0, 120) : existing.soilTexture,
        patch.privacyMode ?? existing.privacyMode,
        patch.linkedDeviceId !== undefined ? patch.linkedDeviceId : existing.linkedDeviceId,
        patch.isActive !== undefined ? (patch.isActive ? 1 : 0) : existing.isActive ? 1 : 0,
        now,
        siteId,
      );
    return this.getSiteById(siteId);
  }

  getSampleById(sampleId: string): SoilSampleRecord | null {
    const row = this.db.db
      .prepare('SELECT * FROM soil_samples WHERE id = ?')
      .get(sampleId) as Record<string, unknown> | undefined;
    return row ? mapSampleRow(row) : null;
  }

  findSampleByIdempotencyKey(key: string): SoilSampleRecord | null {
    const row = this.db.db
      .prepare('SELECT * FROM soil_samples WHERE idempotency_key = ?')
      .get(key) as Record<string, unknown> | undefined;
    return row ? mapSampleRow(row) : null;
  }

  createSample(
    siteId: string,
    input: CreateSoilSampleInput,
    actorUid: string,
    actorRole: string,
    options?: { insideTransaction?: boolean; recordLedger?: boolean },
  ): { sample: SoilSampleRecord; deduplicated: boolean } {
    if (input.idempotencyKey) {
      const existing = this.findSampleByIdempotencyKey(input.idempotencyKey);
      if (existing) {
        return { sample: existing, deduplicated: true };
      }
    }

    const doInsert = (): SoilSampleRecord => {
      const now = new Date().toISOString();
      const id = `soil-smp-${crypto.randomUUID().slice(0, 10)}`;
      const origin = input.dataOrigin ?? 'MEASURED';

      this.db.db
        .prepare(
          `INSERT INTO soil_samples (
            id, site_id, sampled_at, depth_cm, depth_label, parameter, value, unit,
            moisture_basis, method, extract_method, instrument_or_lab, data_origin,
            provider_name, quality_status, quality_flags_json, note,
            import_batch_id, idempotency_key, supersedes_sample_id,
            recorded_by_uid, recorded_by_role, is_demo, is_simulated, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'NOT_ASSESSED', '[]', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          id,
          siteId,
          input.sampledAt,
          input.depthCm,
          formatDepthLabel(input.depthCm),
          input.parameter,
          input.value,
          input.unit!,
          input.moistureBasis ?? null,
          input.method,
          input.extractMethod ?? '',
          input.instrumentOrLab ?? '',
          origin,
          input.providerName ?? '',
          input.note ?? '',
          input.importBatchId ?? null,
          input.idempotencyKey ?? null,
          input.supersedesSampleId ?? null,
          actorUid,
          actorRole,
          input.isDemo ? 1 : 0,
          input.isSimulated ? 1 : 0,
          now,
          now,
        );

      this.db.db.prepare('UPDATE soil_sites SET updated_at = ? WHERE id = ?').run(now, siteId);

      const sample = this.getSampleById(id)!;

      if (options?.recordLedger !== false) {
        const isCorrection = Boolean(input.supersedesSampleId);
        this.ledger.recordIntegrationEvent(
          {
            idempotencyKey: `soil:${sample.id}:v1:${isCorrection ? 'CORRECTED' : 'RECORDED'}`,
            eventType: isCorrection ? 'MEASUREMENT_CORRECTED' : 'MEASUREMENT_RECORDED',
            sourceType: 'soil_sample',
            sourceRecordId: sample.id,
            actorId: actorUid,
            actorRole,
            occurredAt: sample.sampledAt,
            payload: {
              sampleId: sample.id,
              siteId: sample.siteId,
              parameter: sample.parameter,
              value: sample.value,
              unit: sample.unit,
              depthCm: sample.depthCm,
              moistureBasis: sample.moistureBasis,
              method: sample.method,
              dataOrigin: sample.dataOrigin,
              providerName: sample.providerName || null,
              qualityStatus: sample.qualityStatus,
              supersedesSampleId: sample.supersedesSampleId,
              isDemo: sample.isDemo,
              isSimulated: sample.isSimulated,
            },
            metadata: { module: 'F09', domain: 'soil' },
          },
          { insideTransaction: true },
        );
      }

      return sample;
    };

    const sample = options?.insideTransaction ? doInsert() : this.db.runTransaction(doInsert);
    return { sample, deduplicated: false };
  }

  listSamples(
    siteId: string,
    filters?: {
      parameter?: SoilParameter;
      depthCm?: number;
      method?: string;
      moistureBasis?: SoilMoistureBasis;
      qualityStatus?: SoilQualityStatus;
      fromIso?: string;
      toIso?: string;
      order?: 'asc' | 'desc';
      limit?: number;
      offset?: number;
    },
  ): { samples: SoilSampleRecord[]; total: number } {
    const clauses: string[] = ['site_id = ?'];
    const params: Array<string | number> = [siteId];

    if (filters?.parameter) {
      clauses.push('parameter = ?');
      params.push(filters.parameter);
    }
    if (filters?.depthCm !== undefined && Number.isFinite(filters.depthCm)) {
      clauses.push('ABS(depth_cm - ?) < 0.01');
      params.push(filters.depthCm);
    }
    if (filters?.method) {
      clauses.push('method = ?');
      params.push(filters.method);
    }
    if (filters?.moistureBasis) {
      clauses.push('moisture_basis = ?');
      params.push(filters.moistureBasis);
    }
    if (filters?.qualityStatus) {
      clauses.push('quality_status = ?');
      params.push(filters.qualityStatus);
    }
    if (filters?.fromIso) {
      clauses.push('sampled_at >= ?');
      params.push(filters.fromIso);
    }
    if (filters?.toIso) {
      clauses.push('sampled_at <= ?');
      params.push(filters.toIso);
    }

    const where = clauses.join(' AND ');
    const countRow = this.db.db
      .prepare(`SELECT COUNT(*) AS c FROM soil_samples WHERE ${where}`)
      .get(...params) as { c: number };

    const dir = filters?.order === 'asc' ? 'ASC' : 'DESC';
    const limit = Math.min(Math.max(filters?.limit ?? 100, 1), 500);
    const offset = Math.max(filters?.offset ?? 0, 0);

    const rows = this.db.db
      .prepare(
        `SELECT * FROM soil_samples WHERE ${where}
         ORDER BY sampled_at ${dir}, created_at ${dir}
         LIMIT ? OFFSET ?`,
      )
      .all(...params, limit, offset) as Array<Record<string, unknown>>;

    return {
      samples: rows.map(mapSampleRow),
      total: Number(countRow.c ?? 0),
    };
  }

  updateSampleQuality(
    sampleId: string,
    qualityStatus: SoilQualityStatus,
    qualityFlags: string[],
    actorUid: string,
    actorRole: string,
    options?: { insideTransaction?: boolean },
  ): SoilSampleRecord | null {
    const doUpdate = (): SoilSampleRecord | null => {
      const existing = this.getSampleById(sampleId);
      if (!existing) return null;
      const now = new Date().toISOString();
      this.db.db
        .prepare(
          'UPDATE soil_samples SET quality_status = ?, quality_flags_json = ?, updated_at = ? WHERE id = ?',
        )
        .run(qualityStatus, JSON.stringify(qualityFlags), now, sampleId);

      const updated = this.getSampleById(sampleId)!;
      const eventType =
        qualityStatus === 'VALIDATED'
          ? 'MEASUREMENT_VALIDATED'
          : qualityStatus === 'INVALID'
            ? 'MEASUREMENT_REJECTED'
            : qualityStatus === 'SUSPECT' || qualityStatus === 'POOR'
              ? 'MEASUREMENT_FLAGGED'
              : 'MEASUREMENT_REVIEWED';

      this.ledger.recordIntegrationEvent(
        {
          idempotencyKey: `soil:${sampleId}:qa:${qualityStatus}:${now}`,
          eventType,
          sourceType: 'soil_sample',
          sourceRecordId: sampleId,
          actorId: actorUid,
          actorRole,
          occurredAt: now,
          payload: {
            sampleId,
            siteId: updated.siteId,
            parameter: updated.parameter,
            previousQualityStatus: existing.qualityStatus,
            qualityStatus,
            qualityFlags,
          },
          metadata: { module: 'F09', domain: 'soil' },
        },
        { insideTransaction: true },
      );

      return updated;
    };

    return options?.insideTransaction ? doUpdate() : this.db.runTransaction(doUpdate);
  }

  attachFileToSample(
    sampleId: string,
    meta: {
      originalName: string;
      mimeType: string;
      sizeBytes: number;
      sha256: string;
      storageName: string;
    },
  ): SoilSampleRecord | null {
    const now = new Date().toISOString();
    this.db.db
      .prepare(
        `UPDATE soil_samples
         SET attachment_name = ?, attachment_mime = ?, attachment_size_bytes = ?,
             attachment_sha256 = ?, attachment_storage_name = ?, updated_at = ?
         WHERE id = ?`,
      )
      .run(
        meta.originalName,
        meta.mimeType,
        meta.sizeBytes,
        meta.sha256,
        meta.storageName,
        now,
        sampleId,
      );
    return this.getSampleById(sampleId);
  }

  listRanges(siteId?: string | null): SoilParameterRangeRecord[] {
    if (siteId) {
      const rows = this.db.db
        .prepare(
          'SELECT * FROM soil_parameter_ranges WHERE site_id IS NULL OR site_id = ? ORDER BY site_id DESC, parameter ASC',
        )
        .all(siteId) as Array<Record<string, unknown>>;
      return rows.map(mapRangeRow);
    }
    const rows = this.db.db
      .prepare('SELECT * FROM soil_parameter_ranges ORDER BY site_id ASC, parameter ASC')
      .all() as Array<Record<string, unknown>>;
    return rows.map(mapRangeRow);
  }

  upsertRange(input: {
    siteId: string | null;
    parameter: SoilParameter;
    unit: string;
    moistureBasis: SoilMoistureBasis | null;
    depthCm: number | null;
    minValue: number;
    maxValue: number;
    referenceStandard: string;
    actorUid: string;
  }): SoilParameterRangeRecord {
    const now = new Date().toISOString();
    const existing = this.db.db
      .prepare(
        `SELECT id FROM soil_parameter_ranges
         WHERE COALESCE(site_id, '') = COALESCE(?, '')
           AND parameter = ?
           AND unit = ?
           AND COALESCE(moisture_basis, '') = COALESCE(?, '')
           AND COALESCE(depth_cm, -1) = COALESCE(?, -1)`,
      )
      .get(
        input.siteId,
        input.parameter,
        input.unit,
        input.moistureBasis,
        input.depthCm,
      ) as { id: string } | undefined;

    if (existing) {
      this.db.db
        .prepare(
          `UPDATE soil_parameter_ranges
           SET min_value = ?, max_value = ?, reference_standard = ?, configured_by_uid = ?, updated_at = ?
           WHERE id = ?`,
        )
        .run(input.minValue, input.maxValue, input.referenceStandard, input.actorUid, now, existing.id);
      const row = this.db.db
        .prepare('SELECT * FROM soil_parameter_ranges WHERE id = ?')
        .get(existing.id) as Record<string, unknown>;
      return mapRangeRow(row);
    }

    const id = `soil-rng-${crypto.randomUUID().slice(0, 8)}`;
    this.db.db
      .prepare(
        `INSERT INTO soil_parameter_ranges (
          id, site_id, parameter, unit, moisture_basis, depth_cm,
          min_value, max_value, reference_standard, configured_by_uid, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.siteId,
        input.parameter,
        input.unit,
        input.moistureBasis,
        input.depthCm,
        input.minValue,
        input.maxValue,
        input.referenceStandard,
        input.actorUid,
        now,
        now,
      );
    const row = this.db.db
      .prepare('SELECT * FROM soil_parameter_ranges WHERE id = ?')
      .get(id) as Record<string, unknown>;
    return mapRangeRow(row);
  }

  deleteRange(rangeId: string): boolean {
    const res = this.db.db.prepare('DELETE FROM soil_parameter_ranges WHERE id = ?').run(rangeId);
    return Number(res.changes ?? 0) > 0;
  }

  createImportBatch(input: {
    siteId: string;
    providerName: string;
    fileName: string;
    sha256: string;
    rowCount: number;
    acceptedCount: number;
    rejectedCount: number;
    errors: Array<{ row: number; message: string }>;
    actorUid: string;
  }): SoilImportBatchRecord {
    const id = `soil-imp-${crypto.randomUUID().slice(0, 8)}`;
    const now = new Date().toISOString();
    this.db.db
      .prepare(
        `INSERT INTO soil_import_batches (
          id, site_id, provider_name, file_name, sha256,
          row_count, accepted_count, rejected_count, errors_json, imported_by_uid, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.siteId,
        input.providerName,
        input.fileName,
        input.sha256,
        input.rowCount,
        input.acceptedCount,
        input.rejectedCount,
        JSON.stringify(input.errors.slice(0, 100)),
        input.actorUid,
        now,
      );
    const row = this.db.db
      .prepare('SELECT * FROM soil_import_batches WHERE id = ?')
      .get(id) as Record<string, unknown>;
    return mapImportBatchRow(row);
  }

  listImportBatches(siteId: string): SoilImportBatchRecord[] {
    const rows = this.db.db
      .prepare('SELECT * FROM soil_import_batches WHERE site_id = ? ORDER BY created_at DESC LIMIT 30')
      .all(siteId) as Array<Record<string, unknown>>;
    return rows.map(mapImportBatchRow);
  }
}
