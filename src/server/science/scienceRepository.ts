import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { BackendDatabase } from '../db';
import type { StoredMeasurementRecord } from '../types';
import {
  DEFAULT_PARAMETER_DEFINITIONS,
} from './unitEngine';
import { deriveCalibrationStatus } from './calibrationEngine';
import type {
  ImportBatchRecord,
  ImportRowPreview,
  MeasurementDuplicateReviewRecord,
  MeasurementQaResult,
  MeasurementUncertaintyRecord,
  ParameterDefinition,
  ReplicateGroupStatistics,
  ScienceCalibrationRecord,
  ScienceExportRecord,
  ScienceInstrumentRecord,
  ScienceMeasurementRecord,
  ValidationHistoryEntry,
  WaterParameterCode,
} from './scienceTypes';

export class ScienceRepository {
  readonly db: BackendDatabase;

  constructor(db: BackendDatabase) {
    this.db = db;
    this.seedDefaultParameterDefinitionsIfMissing();
  }

  private seedDefaultParameterDefinitionsIfMissing(): void {
    const nowIso = new Date().toISOString();
    const stmt = this.db.db.prepare(
      `INSERT INTO measurement_parameter_definitions
       (code, name, canonical_unit, version, min_valid, max_valid, warn_min, warn_max, supported_units_json, metadata_json, updated_by_uid, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(code) DO NOTHING`,
    );
    for (const def of Object.values(DEFAULT_PARAMETER_DEFINITIONS)) {
      stmt.run(
        def.code,
        def.name,
        def.canonicalUnit,
        def.version,
        def.minValid,
        def.maxValid,
        def.warnMin,
        def.warnMax,
        JSON.stringify(def.supportedUnits),
        JSON.stringify({ description: def.description, scientificNotes: def.scientificNotes }),
        'system-seed',
        nowIso,
      );
    }
  }

  listParameterDefinitions(): ParameterDefinition[] {
    const rows = this.db.db
      .prepare('SELECT * FROM measurement_parameter_definitions ORDER BY code ASC')
      .all() as Array<Record<string, unknown>>;
    return rows.map((r) => {
      const meta = JSON.parse(String(r.metadata_json || '{}')) as {
        description?: string;
        scientificNotes?: string;
      };
      return {
        code: String(r.code) as WaterParameterCode,
        name: String(r.name),
        canonicalUnit: String(r.canonical_unit) as ParameterDefinition['canonicalUnit'],
        description: meta.description || '',
        version: Number(r.version),
        minValid: Number(r.min_valid),
        maxValid: Number(r.max_valid),
        warnMin: Number(r.warn_min),
        warnMax: Number(r.warn_max),
        supportedUnits: JSON.parse(String(r.supported_units_json)) as string[],
        scientificNotes: meta.scientificNotes || '',
        updatedByUid: String(r.updated_by_uid),
        updatedAt: String(r.updated_at),
      };
    });
  }

  updateParameterDefinition(
    code: WaterParameterCode,
    patch: { minValid: number; maxValid: number; warnMin: number; warnMax: number; scientificNotes?: string },
    actorUid: string,
  ): ParameterDefinition {
    const existing = this.listParameterDefinitions().find((p) => p.code === code);
    if (!existing) throw new Error(`Parameter definition '${code}' not found.`);
    const nowIso = new Date().toISOString();
    const nextVersion = existing.version + 1;
    const nextNotes = patch.scientificNotes !== undefined ? patch.scientificNotes : existing.scientificNotes;
    this.db.db
      .prepare(
        `UPDATE measurement_parameter_definitions
         SET version = ?, min_valid = ?, max_valid = ?, warn_min = ?, warn_max = ?, metadata_json = ?, updated_by_uid = ?, updated_at = ?
         WHERE code = ?`,
      )
      .run(
        nextVersion,
        patch.minValid,
        patch.maxValid,
        patch.warnMin,
        patch.warnMax,
        JSON.stringify({ description: existing.description, scientificNotes: nextNotes }),
        actorUid,
        nowIso,
        code,
      );
    this.db.flushDurably();
    return this.listParameterDefinitions().find((p) => p.code === code)!;
  }

  saveInstrument(inst: ScienceInstrumentRecord): void {
    this.db.db
      .prepare(
        `INSERT INTO measurement_instruments
         (id, owner_uid, name, manufacturer, model, serial_number, supported_parameters_json, measurement_range_json, resolution, accuracy_spec, calibration_interval_days, responsible_org, documentation_ref, is_active, payload_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           name = excluded.name,
           manufacturer = excluded.manufacturer,
           model = excluded.model,
           supported_parameters_json = excluded.supported_parameters_json,
           measurement_range_json = excluded.measurement_range_json,
           resolution = excluded.resolution,
           accuracy_spec = excluded.accuracy_spec,
           calibration_interval_days = excluded.calibration_interval_days,
           responsible_org = excluded.responsible_org,
           documentation_ref = excluded.documentation_ref,
           is_active = excluded.is_active,
           payload_json = excluded.payload_json,
           updated_at = excluded.updated_at`,
      )
      .run(
        inst.id,
        inst.ownerUid,
        inst.name,
        inst.manufacturer,
        inst.model,
        inst.serialNumber,
        JSON.stringify(inst.supportedParameters),
        JSON.stringify(inst.measurementRangeByParam ?? {}),
        inst.resolution,
        inst.accuracySpec,
        inst.calibrationIntervalDays,
        inst.responsibleOrganization,
        inst.documentationRef,
        inst.isActive ? 1 : 0,
        JSON.stringify(inst),
        inst.createdAt,
        inst.updatedAt,
      );
    this.db.flushDurably();
  }

  getInstrument(id: string): ScienceInstrumentRecord | null {
    const row = this.db.db
      .prepare('SELECT payload_json FROM measurement_instruments WHERE id = ?')
      .get(id) as { payload_json: string } | undefined;
    if (!row) return null;
    const inst = JSON.parse(row.payload_json) as ScienceInstrumentRecord;
    return this.hydrateInstrumentCalibrationStatus(inst);
  }

  listInstruments(limit = 200): ScienceInstrumentRecord[] {
    const rows = this.db.db
      .prepare('SELECT payload_json FROM measurement_instruments ORDER BY updated_at DESC LIMIT ?')
      .all(limit) as Array<{ payload_json: string }>;
    return rows.map((r) => this.hydrateInstrumentCalibrationStatus(JSON.parse(r.payload_json) as ScienceInstrumentRecord));
  }

  private hydrateInstrumentCalibrationStatus(inst: ScienceInstrumentRecord): ScienceInstrumentRecord {
    const cals = this.listCalibrationRecords(inst.id);
    const evalRes = deriveCalibrationStatus(inst, cals, undefined, new Date().toISOString());
    const latest = cals[0] ?? null;
    return {
      ...inst,
      currentCalibrationStatus: evalRes.status,
      lastCalibrationAt: latest?.calibrationDate ?? null,
      nextCalibrationDueAt: latest?.expirationDate ?? null,
    };
  }

  /**
   * Appends an immutable calibration record into the canonical calibration_records table.
   * Never overwrites prior calibration history.
   */
  appendCalibrationRecord(rec: ScienceCalibrationRecord): void {
    this.db.db
      .prepare(
        `INSERT INTO calibration_records
         (id, device_id, owner_uid, calibration_date, valid_until, result, payload_json, created_at, parameter, calibration_error_pct, acceptance_tolerance_pct)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        rec.id,
        rec.instrumentId,
        rec.ownerUid,
        rec.calibrationDate,
        rec.expirationDate,
        rec.outcome,
        JSON.stringify(rec),
        rec.createdAt,
        rec.parameter,
        rec.calibrationErrorPct,
        rec.acceptanceTolerancePct,
      );
    this.db.flushDurably();
  }

  listCalibrationRecords(instrumentId?: string, limit = 100): ScienceCalibrationRecord[] {
    const rows = instrumentId
      ? (this.db.db
          .prepare(
            `SELECT payload_json FROM calibration_records
             WHERE device_id = ? AND parameter != ''
             ORDER BY calibration_date DESC, created_at DESC LIMIT ?`,
          )
          .all(instrumentId, limit) as Array<{ payload_json: string }>)
      : (this.db.db
          .prepare(
            `SELECT payload_json FROM calibration_records
             WHERE parameter != ''
             ORDER BY calibration_date DESC, created_at DESC LIMIT ?`,
          )
          .all(limit) as Array<{ payload_json: string }>);
    return rows.map((r) => JSON.parse(r.payload_json) as ScienceCalibrationRecord);
  }

  /**
   * Persists a canonical measurement inside environmental_measurements (reusing canonical table)
   * without duplicating records or triggering cascade deletes.
   */
  saveMeasurement(rec: ScienceMeasurementRecord): void {
    const storedCompat: StoredMeasurementRecord & { scienceRecord: ScienceMeasurementRecord } = {
      id: rec.id,
      deviceId: rec.instrumentId || 'science-lab-registry',
      measurementId: rec.id,
      ownerUid: rec.ownerUid,
      measuredAt: rec.measuredAt,
      receivedAt: rec.dataEntryAt,
      measurementType: rec.parameter,
      rawValue: rec.canonicalValue,
      unit: rec.canonicalUnit,
      calibrationStatus: 'VALIDATED',
      calibrationReference: rec.calibrationRef || null,
      validationStatus:
        rec.validationStatus === 'VALIDATED'
          ? 'VALIDATED'
          : rec.validationStatus === 'REJECTED'
            ? 'INVALID'
            : rec.validationStatus === 'WARNING' || rec.validationStatus === 'REVIEW_REQUIRED'
              ? 'SUSPECT'
              : 'PENDING_VALIDATION',
      qualityFlags: rec.qualityFlags,
      dataOrigin: rec.metadata?.isSyntheticTestData ? 'SIMULATED_DATA' : 'MANUAL_OBSERVATION',
      sensorMetadata: {
        sampleId: rec.sampleId,
        campaignId: rec.campaignId,
        siteId: rec.siteId,
        originalValue: rec.originalValue,
        originalUnit: rec.originalUnit,
        designation: rec.designation,
      },
      geographicReference:
        rec.lat !== null && rec.lng !== null
          ? { lat: rec.lat, lng: rec.lng, label: rec.siteLabel || rec.siteId }
          : null,
      validationNotes: [],
      scienceRecord: rec,
    };

    const statusCol =
      rec.validationStatus === 'REVIEW_REQUIRED' ? 'REVIEW_REQUIRED' : rec.validationStatus;

    this.db.db
      .prepare(
        `INSERT INTO environmental_measurements
         (id, device_id, measurement_id, owner_uid, measurement_type, measured_at, received_at, validation_status, data_origin, payload_json,
          site_id, sample_id, campaign_id, canonical_value, canonical_unit, original_value, original_unit, source_system, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'F05_SCIENCE', ?)
         ON CONFLICT(id) DO UPDATE SET
           device_id = excluded.device_id,
           measurement_type = excluded.measurement_type,
           measured_at = excluded.measured_at,
           validation_status = excluded.validation_status,
           payload_json = excluded.payload_json,
           site_id = excluded.site_id,
           sample_id = excluded.sample_id,
           campaign_id = excluded.campaign_id,
           canonical_value = excluded.canonical_value,
           canonical_unit = excluded.canonical_unit,
           original_value = excluded.original_value,
           original_unit = excluded.original_unit,
           updated_at = excluded.updated_at`,
      )
      .run(
        rec.id,
        rec.instrumentId || 'science-lab-registry',
        rec.id,
        rec.ownerUid,
        rec.parameter,
        rec.measuredAt,
        rec.dataEntryAt,
        statusCol,
        storedCompat.dataOrigin,
        JSON.stringify(storedCompat),
        rec.siteId,
        rec.sampleId,
        rec.campaignId,
        rec.canonicalValue,
        rec.canonicalUnit,
        rec.originalValue,
        rec.originalUnit,
        rec.updatedAt,
      );
    this.db.flushDurably();
  }

  private rowToScienceMeasurement(row: {
    id: string;
    device_id: string;
    owner_uid: string;
    measurement_type: string;
    measured_at: string;
    received_at: string;
    validation_status: string;
    payload_json: string;
  }): ScienceMeasurementRecord | null {
    try {
      const parsed = JSON.parse(row.payload_json) as {
        scienceRecord?: ScienceMeasurementRecord;
        rawValue?: number;
        unit?: string;
        geographicReference?: { lat: number; lng: number; label?: string } | null;
        qualityFlags?: string[];
      };
      if (parsed.scienceRecord) {
        return parsed.scienceRecord;
      }
      // Adapt legacy F01/F02 telemetry row cleanly when compatible water parameter
      const upperType = row.measurement_type.toUpperCase();
      const mappedParam: WaterParameterCode | null =
        upperType === 'PH'
          ? 'PH'
          : upperType === 'DO' || upperType === 'DISSOLVED_OXYGEN'
            ? 'DO'
            : upperType === 'EC' || upperType === 'CONDUCTIVITY'
              ? 'EC'
              : upperType === 'TURBIDITY'
                ? 'TURBIDITY'
                : upperType === 'WATER_TEMPERATURE' || upperType === 'TEMPERATURE'
                  ? 'WATER_TEMPERATURE'
                  : null;
      if (!mappedParam || typeof parsed.rawValue !== 'number') return null;

      return {
        id: row.id,
        parameter: mappedParam,
        value: parsed.rawValue,
        originalValue: parsed.rawValue,
        originalUnit: parsed.unit || DEFAULT_PARAMETER_DEFINITIONS[mappedParam].canonicalUnit,
        canonicalValue: parsed.rawValue,
        canonicalUnit: DEFAULT_PARAMETER_DEFINITIONS[mappedParam].canonicalUnit,
        measuredAt: row.measured_at,
        originalTimestamp: row.measured_at,
        originalTimezone: 'UTC',
        timezoneKnown: true,
        sampleCollectedAt: row.measured_at,
        sampleId: '',
        campaignId: '',
        siteId: row.device_id,
        siteLabel: parsed.geographicReference?.label || row.device_id,
        lat: parsed.geographicReference?.lat ?? null,
        lng: parsed.geographicReference?.lng ?? null,
        crs: 'EPSG:4326',
        horizontalUncertaintyM: null,
        coordinatePrecisionDecimals: null,
        instrumentId: row.device_id,
        instrumentModel: 'Connected IoT Device',
        calibrationRef: '',
        observerId: row.owner_uid,
        dataSource: 'ECOSPHERE_TELEMETRY',
        samplingMethod: 'Continuous sensor',
        measurementMethod: 'Automated probe',
        designation: 'FIELD',
        replicateNumber: 1,
        ownerUid: row.owner_uid,
        dataEntryAt: row.received_at,
        validationStatus:
          row.validation_status === 'VALIDATED'
            ? 'VALIDATED'
            : row.validation_status === 'INVALID'
              ? 'REJECTED'
              : 'WARNING',
        qualityFlags: (parsed.qualityFlags ?? ['PROVENANCE_INCOMPLETE']) as ScienceMeasurementRecord['qualityFlags'],
        metadata: {},
        provenance: {
          source: 'ECOSPHERE_TELEMETRY',
          operatorUid: row.owner_uid,
          operatorDisplay: 'Telemetry Ingestion',
          transformationHistory: [],
          recordVersion: 1,
        },
        createdAt: row.received_at,
        updatedAt: row.received_at,
      };
    } catch {
      return null;
    }
  }

  getMeasurement(id: string): ScienceMeasurementRecord | null {
    const row = this.db.db
      .prepare(
        `SELECT id, device_id, owner_uid, measurement_type, measured_at, received_at, validation_status, payload_json
         FROM environmental_measurements WHERE id = ?`,
      )
      .get(id) as
      | {
          id: string;
          device_id: string;
          owner_uid: string;
          measurement_type: string;
          measured_at: string;
          received_at: string;
          validation_status: string;
          payload_json: string;
        }
      | undefined;
    return row ? this.rowToScienceMeasurement(row) : null;
  }

  listMeasurements(filters?: {
    parameter?: string;
    siteId?: string;
    sampleId?: string;
    status?: string;
    instrumentId?: string;
    fromIso?: string;
    toIso?: string;
    search?: string;
    sortBy?: 'measuredAt' | 'parameter' | 'canonicalValue' | 'validationStatus';
    sortDir?: 'asc' | 'desc';
    limit?: number;
    offset?: number;
  }): { records: ScienceMeasurementRecord[]; total: number } {
    const rows = this.db.db
      .prepare(
        `SELECT id, device_id, owner_uid, measurement_type, measured_at, received_at, validation_status, payload_json
         FROM environmental_measurements
         ORDER BY measured_at DESC LIMIT 2000`,
      )
      .all() as Array<{
      id: string;
      device_id: string;
      owner_uid: string;
      measurement_type: string;
      measured_at: string;
      received_at: string;
      validation_status: string;
      payload_json: string;
    }>;

    let all = rows
      .map((r) => this.rowToScienceMeasurement(r))
      .filter((r): r is ScienceMeasurementRecord => r !== null);

    if (filters?.parameter) {
      all = all.filter((r) => r.parameter === filters.parameter);
    }
    if (filters?.siteId) {
      all = all.filter((r) => r.siteId.toLowerCase() === filters.siteId!.toLowerCase());
    }
    if (filters?.sampleId) {
      all = all.filter((r) => r.sampleId.toLowerCase().includes(filters.sampleId!.toLowerCase()));
    }
    if (filters?.status) {
      all = all.filter((r) => r.validationStatus === filters.status);
    }
    if (filters?.instrumentId) {
      all = all.filter((r) => r.instrumentId === filters.instrumentId);
    }
    if (filters?.fromIso) {
      const fMs = Date.parse(filters.fromIso);
      if (Number.isFinite(fMs)) all = all.filter((r) => Date.parse(r.measuredAt) >= fMs);
    }
    if (filters?.toIso) {
      const tMs = Date.parse(filters.toIso);
      if (Number.isFinite(tMs)) all = all.filter((r) => Date.parse(r.measuredAt) <= tMs);
    }
    if (filters?.search) {
      const q = filters.search.trim().toLowerCase();
      all = all.filter(
        (r) =>
          r.id.toLowerCase().includes(q) ||
          r.sampleId.toLowerCase().includes(q) ||
          r.siteId.toLowerCase().includes(q) ||
          r.siteLabel.toLowerCase().includes(q) ||
          r.instrumentModel.toLowerCase().includes(q) ||
          r.observerId.toLowerCase().includes(q),
      );
    }

    const dir = filters?.sortDir === 'asc' ? 1 : -1;
    const sortBy = filters?.sortBy ?? 'measuredAt';
    all.sort((a, b) => {
      if (sortBy === 'canonicalValue') return (a.canonicalValue - b.canonicalValue) * dir;
      if (sortBy === 'parameter') return a.parameter.localeCompare(b.parameter) * dir;
      if (sortBy === 'validationStatus') return a.validationStatus.localeCompare(b.validationStatus) * dir;
      return (Date.parse(a.measuredAt) - Date.parse(b.measuredAt)) * dir;
    });

    const total = all.length;
    const offset = Math.max(0, filters?.offset ?? 0);
    const limit = Math.min(200, Math.max(1, filters?.limit ?? 50));
    return {
      records: all.slice(offset, offset + limit),
      total,
    };
  }

  saveQaResult(qa: MeasurementQaResult, actorUid: string): void {
    this.db.db
      .prepare(
        `INSERT INTO measurement_qa_results
         (id, measurement_id, overall_status, rule_version, flags_json, payload_json, evaluated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(measurement_id) DO UPDATE SET
           id = excluded.id,
           overall_status = excluded.overall_status,
           rule_version = excluded.rule_version,
           flags_json = excluded.flags_json,
           payload_json = excluded.payload_json,
           evaluated_at = excluded.evaluated_at`,
      )
      .run(
        qa.id,
        qa.measurementId,
        qa.overallStatus,
        qa.ruleVersion,
        JSON.stringify(qa.flags),
        JSON.stringify(qa),
        qa.evaluatedAt,
      );

    this.db.db
      .prepare(
        `INSERT INTO measurement_validation_history
         (id, measurement_id, overall_status, rule_version, actor_uid, flags_json, payload_json, evaluated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        `vh-${crypto.randomUUID().slice(0, 12)}`,
        qa.measurementId,
        qa.overallStatus,
        qa.ruleVersion,
        actorUid,
        JSON.stringify(qa.flags),
        JSON.stringify(qa),
        qa.evaluatedAt,
      );
    this.db.flushDurably();
  }

  getQaResult(measurementId: string): MeasurementQaResult | null {
    const row = this.db.db
      .prepare('SELECT payload_json FROM measurement_qa_results WHERE measurement_id = ?')
      .get(measurementId) as { payload_json: string } | undefined;
    return row ? (JSON.parse(row.payload_json) as MeasurementQaResult) : null;
  }

  listAllQaResults(): MeasurementQaResult[] {
    const rows = this.db.db
      .prepare('SELECT payload_json FROM measurement_qa_results ORDER BY evaluated_at DESC LIMIT 1000')
      .all() as Array<{ payload_json: string }>;
    return rows.map((r) => JSON.parse(r.payload_json) as MeasurementQaResult);
  }

  listValidationHistory(measurementId: string): ValidationHistoryEntry[] {
    const rows = this.db.db
      .prepare(
        `SELECT id, measurement_id, overall_status, rule_version, actor_uid, flags_json, evaluated_at
         FROM measurement_validation_history
         WHERE measurement_id = ?
         ORDER BY evaluated_at DESC, rowid DESC`,
      )
      .all(measurementId) as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: String(r.id),
      measurementId: String(r.measurement_id),
      overallStatus: String(r.overall_status) as ValidationHistoryEntry['overallStatus'],
      ruleVersion: String(r.rule_version),
      actorUid: String(r.actor_uid),
      flags: JSON.parse(String(r.flags_json)),
      evaluatedAt: String(r.evaluated_at),
    }));
  }

  saveUncertainty(unc: MeasurementUncertaintyRecord): void {
    this.db.db
      .prepare(
        `INSERT INTO measurement_uncertainty
         (id, measurement_id, combined_standard_uncertainty, expanded_uncertainty, coverage_factor, is_complete, method, version, payload_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(measurement_id) DO UPDATE SET
           combined_standard_uncertainty = excluded.combined_standard_uncertainty,
           expanded_uncertainty = excluded.expanded_uncertainty,
           coverage_factor = excluded.coverage_factor,
           is_complete = excluded.is_complete,
           method = excluded.method,
           version = excluded.version,
           payload_json = excluded.payload_json,
           updated_at = excluded.updated_at`,
      )
      .run(
        unc.id,
        unc.measurementId,
        unc.combinedStandardUncertainty,
        unc.expandedUncertainty,
        unc.coverageFactor,
        unc.isComplete ? 1 : 0,
        unc.method,
        unc.version,
        JSON.stringify(unc),
        unc.createdAt,
        unc.updatedAt,
      );
    this.db.flushDurably();
  }

  getUncertainty(measurementId: string): MeasurementUncertaintyRecord | null {
    const row = this.db.db
      .prepare('SELECT payload_json FROM measurement_uncertainty WHERE measurement_id = ?')
      .get(measurementId) as { payload_json: string } | undefined;
    return row ? (JSON.parse(row.payload_json) as MeasurementUncertaintyRecord) : null;
  }

  listAllUncertainties(): MeasurementUncertaintyRecord[] {
    const rows = this.db.db
      .prepare('SELECT payload_json FROM measurement_uncertainty ORDER BY updated_at DESC LIMIT 1000')
      .all() as Array<{ payload_json: string }>;
    return rows.map((r) => JSON.parse(r.payload_json) as MeasurementUncertaintyRecord);
  }

  saveReplicateStatistics(rep: ReplicateGroupStatistics): void {
    this.db.db
      .prepare(
        `INSERT INTO measurement_replicates
         (id, sample_id, parameter, site_id, total_count, valid_count, excluded_count, payload_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(sample_id, parameter) DO UPDATE SET
           site_id = excluded.site_id,
           total_count = excluded.total_count,
           valid_count = excluded.valid_count,
           excluded_count = excluded.excluded_count,
           payload_json = excluded.payload_json,
           updated_at = excluded.updated_at`,
      )
      .run(
        rep.id,
        rep.sampleId,
        rep.parameter,
        rep.siteId,
        rep.totalCount,
        rep.validCount,
        rep.excludedCount,
        JSON.stringify(rep),
        rep.createdAt,
        rep.updatedAt,
      );
    this.db.flushDurably();
  }

  listReplicateStatistics(): ReplicateGroupStatistics[] {
    const rows = this.db.db
      .prepare('SELECT payload_json FROM measurement_replicates ORDER BY updated_at DESC LIMIT 200')
      .all() as Array<{ payload_json: string }>;
    return rows.map((r) => JSON.parse(r.payload_json) as ReplicateGroupStatistics);
  }

  saveDuplicateReview(dup: MeasurementDuplicateReviewRecord): void {
    this.db.db
      .prepare(
        `INSERT INTO measurement_duplicate_reviews
         (id, primary_measurement_id, suspected_duplicate_id, classification, match_score, match_reason, status, resolved_by_uid, resolution_notes, payload_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(primary_measurement_id, suspected_duplicate_id) DO UPDATE SET
           match_score = excluded.match_score,
           match_reason = excluded.match_reason,
           updated_at = excluded.updated_at`,
      )
      .run(
        dup.id,
        dup.primaryMeasurementId,
        dup.suspectedDuplicateId,
        dup.classification,
        dup.matchScore,
        dup.matchReason,
        dup.status,
        dup.resolvedByUid ?? null,
        dup.resolutionNotes ?? null,
        JSON.stringify(dup),
        dup.createdAt,
        dup.updatedAt,
      );
    this.db.flushDurably();
  }

  getDuplicateReview(id: string): MeasurementDuplicateReviewRecord | null {
    const row = this.db.db
      .prepare('SELECT payload_json FROM measurement_duplicate_reviews WHERE id = ?')
      .get(id) as { payload_json: string } | undefined;
    return row ? (JSON.parse(row.payload_json) as MeasurementDuplicateReviewRecord) : null;
  }

  resolveDuplicateReview(
    id: string,
    status: 'CONFIRMED_DUPLICATE' | 'LEGITIMATE_REPLICATE' | 'DISMISSED',
    resolvedByUid: string,
    resolutionNotes: string,
  ): MeasurementDuplicateReviewRecord | null {
    const existing = this.getDuplicateReview(id);
    if (!existing) return null;
    const nowIso = new Date().toISOString();
    const updated: MeasurementDuplicateReviewRecord = {
      ...existing,
      status,
      resolvedByUid,
      resolutionNotes,
      updatedAt: nowIso,
    };
    this.db.db
      .prepare(
        `UPDATE measurement_duplicate_reviews
         SET status = ?, resolved_by_uid = ?, resolution_notes = ?, payload_json = ?, updated_at = ?
         WHERE id = ?`,
      )
      .run(status, resolvedByUid, resolutionNotes, JSON.stringify(updated), nowIso, id);
    this.db.flushDurably();
    return updated;
  }

  listDuplicateReviews(status?: string): MeasurementDuplicateReviewRecord[] {
    const rows = status
      ? (this.db.db
          .prepare('SELECT payload_json FROM measurement_duplicate_reviews WHERE status = ? ORDER BY created_at DESC LIMIT 200')
          .all(status) as Array<{ payload_json: string }>)
      : (this.db.db
          .prepare('SELECT payload_json FROM measurement_duplicate_reviews ORDER BY created_at DESC LIMIT 200')
          .all() as Array<{ payload_json: string }>);
    return rows.map((r) => JSON.parse(r.payload_json) as MeasurementDuplicateReviewRecord);
  }

  saveImportBatch(batch: ImportBatchRecord, rows: ImportRowPreview[]): void {
    this.db.db
      .prepare(
        `INSERT INTO measurement_import_batches
         (id, owner_uid, idempotency_key, filename, total_rows, valid_rows, rejected_rows, duplicate_rows, status, summary_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           valid_rows = excluded.valid_rows,
           rejected_rows = excluded.rejected_rows,
           duplicate_rows = excluded.duplicate_rows,
           status = excluded.status,
           summary_json = excluded.summary_json,
           updated_at = excluded.updated_at`,
      )
      .run(
        batch.id,
        batch.ownerUid,
        batch.idempotencyKey ?? null,
        batch.filename,
        batch.totalRows,
        batch.validRows,
        batch.rejectedRows,
        batch.duplicateRows,
        batch.status,
        JSON.stringify(batch),
        batch.createdAt,
        batch.updatedAt,
      );

    this.db.db.prepare('DELETE FROM measurement_import_rows WHERE batch_id = ?').run(batch.id);
    const insRow = this.db.db.prepare(
      `INSERT INTO measurement_import_rows
       (id, batch_id, row_number, measurement_id, status, rejection_reason, raw_row_json, normalized_json)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    for (const r of rows) {
      insRow.run(
        `ir-${batch.id}-${r.rowNumber}`,
        batch.id,
        r.rowNumber,
        r.matchedExistingId ?? null,
        r.status,
        r.rejectionReason,
        JSON.stringify(r.rawRow),
        JSON.stringify(r),
      );
    }
    this.db.flushDurably();
  }

  getImportBatchByIdempotencyKey(ownerUid: string, key: string): ImportBatchRecord | null {
    const row = this.db.db
      .prepare('SELECT summary_json FROM measurement_import_batches WHERE owner_uid = ? AND idempotency_key = ?')
      .get(ownerUid, key) as { summary_json: string } | undefined;
    return row ? (JSON.parse(row.summary_json) as ImportBatchRecord) : null;
  }

  getImportBatch(id: string): { batch: ImportBatchRecord; rows: ImportRowPreview[] } | null {
    const row = this.db.db
      .prepare('SELECT summary_json FROM measurement_import_batches WHERE id = ?')
      .get(id) as { summary_json: string } | undefined;
    if (!row) return null;
    const rowRecords = this.db.db
      .prepare('SELECT normalized_json FROM measurement_import_rows WHERE batch_id = ? ORDER BY row_number ASC')
      .all(id) as Array<{ normalized_json: string }>;
    return {
      batch: JSON.parse(row.summary_json) as ImportBatchRecord,
      rows: rowRecords.map((r) => JSON.parse(r.normalized_json) as ImportRowPreview),
    };
  }

  listImportBatches(limit = 30): ImportBatchRecord[] {
    const rows = this.db.db
      .prepare('SELECT summary_json FROM measurement_import_batches ORDER BY created_at DESC LIMIT ?')
      .all(limit) as Array<{ summary_json: string }>;
    return rows.map((r) => JSON.parse(r.summary_json) as ImportBatchRecord);
  }

  saveExportArtifact(
    meta: Omit<ScienceExportRecord, 'safeStorageName' | 'sizeBytes' | 'sha256'>,
    content: Buffer,
  ): ScienceExportRecord {
    const safeName = `${meta.id.replace(/[^a-zA-Z0-9._-]/g, '_')}-${path.basename(meta.fileName).replace(/[^a-zA-Z0-9._-]/g, '_')}`;
    const resolvedDir = path.resolve(this.db.scienceArtifactsDir);
    const targetPath = path.resolve(resolvedDir, safeName);
    if (!targetPath.startsWith(resolvedDir + path.sep)) {
      throw new Error('Path traversal blocked for science artifact storage.');
    }
    fs.mkdirSync(resolvedDir, { recursive: true });
    fs.writeFileSync(targetPath, content);
    const sha256 = crypto.createHash('sha256').update(content).digest('hex');

    const full: ScienceExportRecord = {
      ...meta,
      safeStorageName: safeName,
      sizeBytes: content.byteLength,
      sha256,
    };

    this.db.db
      .prepare(
        `INSERT INTO measurement_exports
         (id, owner_uid, export_type, format, file_name, safe_storage_name, mime_type, size_bytes, sha256, record_count, metadata_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        full.id,
        full.ownerUid,
        full.exportType,
        full.format,
        full.fileName,
        full.safeStorageName,
        full.mimeType,
        full.sizeBytes,
        full.sha256,
        full.recordCount,
        JSON.stringify(full.metadata),
        full.createdAt,
      );
    this.db.flushDurably();
    return full;
  }

  getExportArtifact(id: string): { record: ScienceExportRecord; bytes: Buffer } | null {
    const row = this.db.db
      .prepare('SELECT * FROM measurement_exports WHERE id = ?')
      .get(id) as Record<string, unknown> | undefined;
    if (!row) return null;

    const safeName = String(row.safe_storage_name);
    const resolvedDir = path.resolve(this.db.scienceArtifactsDir);
    const targetPath = path.resolve(resolvedDir, safeName);
    if (!targetPath.startsWith(resolvedDir + path.sep) || !fs.existsSync(targetPath)) {
      return null;
    }

    return {
      record: {
        id: String(row.id),
        ownerUid: String(row.owner_uid),
        exportType: String(row.export_type) as ScienceExportRecord['exportType'],
        format: String(row.format) as ScienceExportRecord['format'],
        fileName: String(row.file_name),
        safeStorageName: safeName,
        mimeType: String(row.mime_type),
        sizeBytes: Number(row.size_bytes),
        sha256: String(row.sha256),
        recordCount: Number(row.record_count),
        metadata: JSON.parse(String(row.metadata_json || '{}')),
        createdAt: String(row.created_at),
      },
      bytes: fs.readFileSync(targetPath),
    };
  }

  listExports(limit = 30): ScienceExportRecord[] {
    const rows = this.db.db
      .prepare('SELECT * FROM measurement_exports ORDER BY created_at DESC LIMIT ?')
      .all(limit) as Array<Record<string, unknown>>;
    return rows.map((row) => ({
      id: String(row.id),
      ownerUid: String(row.owner_uid),
      exportType: String(row.export_type) as ScienceExportRecord['exportType'],
      format: String(row.format) as ScienceExportRecord['format'],
      fileName: String(row.file_name),
      safeStorageName: String(row.safe_storage_name),
      mimeType: String(row.mime_type),
      sizeBytes: Number(row.size_bytes),
      sha256: String(row.sha256),
      recordCount: Number(row.record_count),
      metadata: JSON.parse(String(row.metadata_json || '{}')),
      createdAt: String(row.created_at),
    }));
  }

  appendScienceAuditEvent(params: {
    measurementId?: string | null;
    entityType: string;
    entityId: string;
    actorUid: string;
    actorDisplay: string;
    action: string;
    detail: Record<string, unknown>;
  }): void {
    const nowIso = new Date().toISOString();
    const id = `sciaud-${crypto.randomUUID().slice(0, 12)}`;
    this.db.db
      .prepare(
        `INSERT INTO measurement_audit_events
         (id, measurement_id, entity_type, entity_id, actor_uid, actor_display, action, detail_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        params.measurementId ?? null,
        params.entityType,
        params.entityId,
        params.actorUid,
        params.actorDisplay,
        params.action,
        JSON.stringify(params.detail),
        nowIso,
      );

    // Also mirror to global audit_events for platform-wide admin visibility
    this.db.appendAuditEvent({
      id: `aud-${crypto.randomUUID().slice(0, 10)}`,
      actorUid: params.actorUid,
      actorDisplay: params.actorDisplay,
      action: `F05_${params.action}`,
      targetType: params.entityType,
      targetId: params.entityId,
      reason: String(params.detail.reason || params.action),
      metadata: params.detail,
      createdAt: nowIso,
    });
  }

  listScienceAuditEvents(limit = 100): Array<{
    id: string;
    measurementId: string | null;
    entityType: string;
    entityId: string;
    actorUid: string;
    actorDisplay: string;
    action: string;
    detail: Record<string, unknown>;
    createdAt: string;
  }> {
    const rows = this.db.db
      .prepare('SELECT * FROM measurement_audit_events ORDER BY created_at DESC LIMIT ?')
      .all(limit) as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: String(r.id),
      measurementId: r.measurement_id ? String(r.measurement_id) : null,
      entityType: String(r.entity_type),
      entityId: String(r.entity_id),
      actorUid: String(r.actor_uid),
      actorDisplay: String(r.actor_display),
      action: String(r.action),
      detail: JSON.parse(String(r.detail_json || '{}')),
      createdAt: String(r.created_at),
    }));
  }
}
