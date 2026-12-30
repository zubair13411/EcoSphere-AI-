import crypto from 'node:crypto';
import type { BackendDatabase } from '../db';
import type {
  BaciObservationSelectionRecord,
  ImpactAssumptionRecord,
  ImpactAuditEventRecord,
  ImpactEvaluationRecord,
  ImpactEvaluationResultRecord,
  ImpactHistoryEventRecord,
  ImpactObservationDatasetRecord,
  ImpactReportArtifactRecord,
  ImpactSensitivityRunRecord,
  ImpactSiteRecord,
  InterventionEvidenceRecord,
  InterventionRecord,
  ObservationInputRecord,
  SiteAssignmentRecord,
} from './impactTypes';

function safeJsonParse<T>(raw: unknown, fallback: T): T {
  if (typeof raw !== 'string' || !raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export class ImpactRepository {
  constructor(readonly db: BackendDatabase) {}

  // --------------------------------------------------------------------------
  // Cross-feature Dependency Discovery (F05 canonical, F04 watersheds/connectivity, F03 satellite)
  // --------------------------------------------------------------------------
  listF04Watersheds(limit = 50): Array<{ watershedId: string; label: string; areaKm2: number | null; analysisRunId: string }> {
    const rows = this.db.db
      .prepare(
        `SELECT watershed_id, analysis_run_id, label, area_km2
         FROM hydrology_watersheds
         ORDER BY rowid DESC LIMIT ?`,
      )
      .all(Math.min(200, Math.max(1, limit))) as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      watershedId: String(r.watershed_id),
      analysisRunId: String(r.analysis_run_id),
      label: String(r.label || r.watershed_id),
      areaKm2: r.area_km2 === null || r.area_km2 === undefined ? null : Number(r.area_km2),
    }));
  }

  listF04ConnectivityRuns(limit = 50): Array<{
    connectivityId: string;
    analysisRunId: string;
    status: string;
    confidenceCategory: string;
    payload: Record<string, unknown>;
  }> {
    const rows = this.db.db
      .prepare(
        `SELECT connectivity_id, analysis_run_id, status, confidence_category, payload_json
         FROM hydrology_connectivity_results
         ORDER BY rowid DESC LIMIT ?`,
      )
      .all(Math.min(200, Math.max(1, limit))) as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      connectivityId: String(r.connectivity_id),
      analysisRunId: String(r.analysis_run_id),
      status: String(r.status),
      confidenceCategory: String(r.confidence_category || 'UNKNOWN'),
      payload: safeJsonParse(r.payload_json, {}),
    }));
  }

  getF04ConnectivityById(connectivityId: string): {
    connectivityId: string;
    status: string;
    confidenceCategory: string;
    payload: Record<string, unknown>;
  } | null {
    const row = this.db.db
      .prepare(
        `SELECT connectivity_id, status, confidence_category, payload_json
         FROM hydrology_connectivity_results WHERE connectivity_id = ?`,
      )
      .get(connectivityId) as Record<string, unknown> | undefined;
    if (!row) return null;
    return {
      connectivityId: String(row.connectivity_id),
      status: String(row.status),
      confidenceCategory: String(row.confidence_category || 'UNKNOWN'),
      payload: safeJsonParse(row.payload_json, {}),
    };
  }

  listF03SatelliteRuns(limit = 50): Array<{ analysisRunId: string; createdAt: string; status: string }> {
    try {
      const rows = this.db.db
        .prepare(
          `SELECT id, status, created_at FROM satellite_analysis_runs ORDER BY created_at DESC LIMIT ?`,
        )
        .all(Math.min(200, Math.max(1, limit))) as Array<Record<string, unknown>>;
      return rows.map((r) => ({
        analysisRunId: String(r.id),
        status: String(r.status || 'COMPLETED'),
        createdAt: String(r.created_at || ''),
      }));
    } catch {
      return [];
    }
  }

  queryF05CanonicalMeasurements(filters?: {
    parameter?: string;
    siteIds?: string[];
    fromIso?: string;
    toIso?: string;
    limit?: number;
  }): ObservationInputRecord[] {
    const clauses: string[] = [];
    const args: Array<string | number> = [];

    if (filters?.parameter) {
      clauses.push('LOWER(m.measurement_type) = ?');
      args.push(filters.parameter.trim().toLowerCase());
    }
    if (filters?.siteIds && filters.siteIds.length > 0) {
      clauses.push(`m.site_id IN (${filters.siteIds.map(() => '?').join(',')})`);
      args.push(...filters.siteIds);
    }
    if (filters?.fromIso) {
      clauses.push('m.measured_at >= ?');
      args.push(filters.fromIso);
    }
    if (filters?.toIso) {
      clauses.push('m.measured_at <= ?');
      args.push(filters.toIso);
    }

    const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    const limit = Math.min(5000, Math.max(1, filters?.limit ?? 1000));

    const rows = this.db.db
      .prepare(
        `SELECT m.id, m.device_id, m.site_id, m.sample_id, m.measurement_type, m.measured_at,
                m.validation_status, m.canonical_value, m.canonical_unit,
                m.original_value, m.original_unit, m.payload_json,
                q.overall_status AS qa_overall_status, q.flags_json AS qa_flags_json,
                u.combined_standard_uncertainty AS unc_sd
         FROM environmental_measurements m
         LEFT JOIN measurement_qa_results q ON q.measurement_id = m.id
         LEFT JOIN measurement_uncertainty u ON u.measurement_id = m.id
         ${where}
         ORDER BY m.measured_at ASC
         LIMIT ?`,
      )
      .all(...args, limit) as Array<Record<string, unknown>>;

    return rows.map((r) => {
      const payload = safeJsonParse<Record<string, unknown>>(r.payload_json, {});
      const meta = (payload.metadata ?? {}) as Record<string, unknown>;
      const rawVal = r.canonical_value ?? r.original_value ?? payload.value;
      const val = rawVal === null || rawVal === undefined || rawVal === '' ? null : Number(rawVal);
      const unit = String(r.canonical_unit || r.original_unit || payload.unit || '');
      const qaStatus = String(r.qa_overall_status || r.validation_status || 'UNVALIDATED').toUpperCase();
      const flags = safeJsonParse<string[]>(r.qa_flags_json, []);

      // Determine latest calibration status for the device if available
      const calStatus = String(payload.calibrationStatus || meta.calibrationStatus || 'UNKNOWN').toUpperCase();

      return {
        id: String(r.id),
        sourceTable: 'environmental_measurements',
        siteId: String(r.site_id || r.device_id || 'UNSPECIFIED'),
        sampleId: String(r.sample_id || ''),
        parameter: String(r.measurement_type || ''),
        measuredAtUtc: String(r.measured_at || ''),
        value: val !== null && Number.isFinite(val) ? val : null,
        unit,
        uncertaintySd: r.unc_sd === null || r.unc_sd === undefined ? null : Number(r.unc_sd),
        qaStatus,
        calibrationStatus: calStatus,
        flags: Array.isArray(flags) ? flags : [],
        isSyntheticTestData: Boolean(meta.isSyntheticTestData || payload.dataOrigin === 'SYNTHETIC_TEST_DATA'),
      };
    });
  }

  getF05SummaryCounts(): { total: number; validated: number; rejected: number; synthetic: number } {
    const row = this.db.db
      .prepare(
        `SELECT
           COUNT(*) AS total,
           SUM(CASE WHEN validation_status = 'VALIDATED' THEN 1 ELSE 0 END) AS validated,
           SUM(CASE WHEN validation_status = 'REJECTED' THEN 1 ELSE 0 END) AS rejected
         FROM environmental_measurements`,
      )
      .get() as Record<string, unknown>;
    return {
      total: Number(row?.total ?? 0),
      validated: Number(row?.validated ?? 0),
      rejected: Number(row?.rejected ?? 0),
      synthetic: 0,
    };
  }

  // --------------------------------------------------------------------------
  // Interventions & Evidence
  // --------------------------------------------------------------------------
  saveIntervention(rec: InterventionRecord): void {
    this.db.db
      .prepare(
        `INSERT INTO interventions (
           id, owner_uid, owner_display, workspace_id, title, description,
           intervention_type, status, implementation_start_at, implementation_end_at,
           location_label, lat, lng, crs_epsg, boundary_geojson_json,
           f04_watershed_id, f04_analysis_run_id, f03_analysis_run_id,
           target_parameters_json, expected_outcomes_json, evidence_metadata_json,
           version, is_archived, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           title = excluded.title,
           description = excluded.description,
           intervention_type = excluded.intervention_type,
           status = excluded.status,
           implementation_start_at = excluded.implementation_start_at,
           implementation_end_at = excluded.implementation_end_at,
           location_label = excluded.location_label,
           lat = excluded.lat,
           lng = excluded.lng,
           crs_epsg = excluded.crs_epsg,
           boundary_geojson_json = excluded.boundary_geojson_json,
           f04_watershed_id = excluded.f04_watershed_id,
           f04_analysis_run_id = excluded.f04_analysis_run_id,
           f03_analysis_run_id = excluded.f03_analysis_run_id,
           target_parameters_json = excluded.target_parameters_json,
           expected_outcomes_json = excluded.expected_outcomes_json,
           evidence_metadata_json = excluded.evidence_metadata_json,
           version = excluded.version,
           is_archived = excluded.is_archived,
           updated_at = excluded.updated_at`,
      )
      .run(
        rec.id,
        rec.ownerUid,
        rec.ownerDisplay,
        rec.workspaceId,
        rec.title,
        rec.description,
        rec.interventionType,
        rec.status,
        rec.implementationStartAt,
        rec.implementationEndAt,
        rec.locationLabel,
        rec.lat,
        rec.lng,
        rec.crsEpsg,
        rec.boundaryGeoJson ? JSON.stringify(rec.boundaryGeoJson) : null,
        rec.f04WatershedId,
        rec.f04AnalysisRunId,
        rec.f03AnalysisRunId,
        JSON.stringify(rec.targetParameters),
        JSON.stringify(rec.expectedOutcomes),
        JSON.stringify(rec.evidenceMetadata),
        rec.version,
        rec.isArchived ? 1 : 0,
        rec.createdAt,
        rec.updatedAt,
      );
    this.db.flushDurably();
  }

  private mapInterventionRow(r: Record<string, unknown>): InterventionRecord {
    return {
      id: String(r.id),
      ownerUid: String(r.owner_uid),
      ownerDisplay: String(r.owner_display),
      workspaceId: String(r.workspace_id),
      title: String(r.title),
      description: String(r.description || ''),
      interventionType: String(r.intervention_type) as InterventionRecord['interventionType'],
      status: String(r.status) as InterventionRecord['status'],
      implementationStartAt: r.implementation_start_at ? String(r.implementation_start_at) : null,
      implementationEndAt: r.implementation_end_at ? String(r.implementation_end_at) : null,
      locationLabel: String(r.location_label || ''),
      lat: r.lat === null || r.lat === undefined ? null : Number(r.lat),
      lng: r.lng === null || r.lng === undefined ? null : Number(r.lng),
      crsEpsg: Number(r.crs_epsg || 4326),
      boundaryGeoJson: safeJsonParse(r.boundary_geojson_json, null),
      f04WatershedId: r.f04_watershed_id ? String(r.f04_watershed_id) : null,
      f04AnalysisRunId: r.f04_analysis_run_id ? String(r.f04_analysis_run_id) : null,
      f03AnalysisRunId: r.f03_analysis_run_id ? String(r.f03_analysis_run_id) : null,
      targetParameters: safeJsonParse(r.target_parameters_json, []),
      expectedOutcomes: safeJsonParse(r.expected_outcomes_json, []),
      evidenceMetadata: safeJsonParse(r.evidence_metadata_json, {}),
      version: Number(r.version || 1),
      isArchived: Boolean(r.is_archived),
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    };
  }

  getIntervention(id: string): InterventionRecord | null {
    const row = this.db.db.prepare('SELECT * FROM interventions WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    return row ? this.mapInterventionRow(row) : null;
  }

  listInterventions(ownerUid?: string, includeAll = false): InterventionRecord[] {
    if (includeAll) {
      const rows = this.db.db
        .prepare('SELECT * FROM interventions WHERE is_archived = 0 ORDER BY updated_at DESC LIMIT 200')
        .all() as Array<Record<string, unknown>>;
      return rows.map((r) => this.mapInterventionRow(r));
    }
    const rows = this.db.db
      .prepare('SELECT * FROM interventions WHERE owner_uid = ? AND is_archived = 0 ORDER BY updated_at DESC LIMIT 200')
      .all(ownerUid ?? '') as Array<Record<string, unknown>>;
    return rows.map((r) => this.mapInterventionRow(r));
  }

  saveInterventionEvidence(ev: InterventionEvidenceRecord): void {
    this.db.db
      .prepare(
        `INSERT INTO intervention_evidence (
           id, intervention_id, owner_uid, evidence_type, title, description,
           source_ref, captured_at, sha256, metadata_json, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        ev.id,
        ev.interventionId,
        ev.ownerUid,
        ev.evidenceType,
        ev.title,
        ev.description,
        ev.sourceRef,
        ev.capturedAt,
        ev.sha256,
        JSON.stringify(ev.metadata),
        ev.createdAt,
      );
  }

  listInterventionEvidence(interventionId: string): InterventionEvidenceRecord[] {
    const rows = this.db.db
      .prepare('SELECT * FROM intervention_evidence WHERE intervention_id = ? ORDER BY created_at DESC')
      .all(interventionId) as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: String(r.id),
      interventionId: String(r.intervention_id),
      ownerUid: String(r.owner_uid),
      evidenceType: String(r.evidence_type),
      title: String(r.title),
      description: String(r.description || ''),
      sourceRef: r.source_ref ? String(r.source_ref) : null,
      capturedAt: r.captured_at ? String(r.captured_at) : null,
      sha256: r.sha256 ? String(r.sha256) : null,
      metadata: safeJsonParse(r.metadata_json, {}),
      createdAt: String(r.created_at),
    }));
  }

  // --------------------------------------------------------------------------
  // Sites
  // --------------------------------------------------------------------------
  saveSite(site: ImpactSiteRecord): void {
    this.db.db
      .prepare(
        `INSERT INTO impact_sites (
           id, owner_uid, workspace_id, site_code, name, role_hint, lat, lng, crs_epsg,
           watershed_id, f04_connectivity_id, hydrological_position,
           baseline_characteristics_json, land_cover_summary, notes, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           name = excluded.name,
           role_hint = excluded.role_hint,
           lat = excluded.lat,
           lng = excluded.lng,
           watershed_id = excluded.watershed_id,
           f04_connectivity_id = excluded.f04_connectivity_id,
           hydrological_position = excluded.hydrological_position,
           baseline_characteristics_json = excluded.baseline_characteristics_json,
           land_cover_summary = excluded.land_cover_summary,
           notes = excluded.notes,
           updated_at = excluded.updated_at`,
      )
      .run(
        site.id,
        site.ownerUid,
        site.workspaceId,
        site.siteCode,
        site.name,
        site.roleHint,
        site.lat,
        site.lng,
        site.crsEpsg,
        site.watershedId,
        site.f04ConnectivityId,
        site.hydrologicalPosition,
        JSON.stringify(site.baselineCharacteristics),
        site.landCoverSummary,
        site.notes,
        site.createdAt,
        site.updatedAt,
      );
  }

  private mapSiteRow(r: Record<string, unknown>): ImpactSiteRecord {
    return {
      id: String(r.id),
      ownerUid: String(r.owner_uid),
      workspaceId: String(r.workspace_id),
      siteCode: String(r.site_code),
      name: String(r.name),
      roleHint: String(r.role_hint) as ImpactSiteRecord['roleHint'],
      lat: r.lat === null || r.lat === undefined ? null : Number(r.lat),
      lng: r.lng === null || r.lng === undefined ? null : Number(r.lng),
      crsEpsg: Number(r.crs_epsg || 4326),
      watershedId: r.watershed_id ? String(r.watershed_id) : null,
      f04ConnectivityId: r.f04_connectivity_id ? String(r.f04_connectivity_id) : null,
      hydrologicalPosition: String(r.hydrological_position || 'UNKNOWN') as ImpactSiteRecord['hydrologicalPosition'],
      baselineCharacteristics: safeJsonParse(r.baseline_characteristics_json, {}),
      landCoverSummary: String(r.land_cover_summary || ''),
      notes: String(r.notes || ''),
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    };
  }

  getSite(id: string): ImpactSiteRecord | null {
    const row = this.db.db.prepare('SELECT * FROM impact_sites WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    return row ? this.mapSiteRow(row) : null;
  }

  listSites(ownerUid?: string, includeAll = false): ImpactSiteRecord[] {
    if (includeAll) {
      const rows = this.db.db.prepare('SELECT * FROM impact_sites ORDER BY site_code ASC LIMIT 500').all() as Array<Record<string, unknown>>;
      return rows.map((r) => this.mapSiteRow(r));
    }
    const rows = this.db.db
      .prepare('SELECT * FROM impact_sites WHERE owner_uid = ? ORDER BY site_code ASC LIMIT 500')
      .all(ownerUid ?? '') as Array<Record<string, unknown>>;
    return rows.map((r) => this.mapSiteRow(r));
  }

  // --------------------------------------------------------------------------
  // Observation Datasets (CSV / manual / synthetic fixtures when F11 absent)
  // --------------------------------------------------------------------------
  saveDataset(ds: ImpactObservationDatasetRecord): void {
    this.db.db
      .prepare(
        `INSERT INTO impact_observation_datasets (
           id, owner_uid, workspace_id, name, source_type, data_origin_label,
           is_synthetic_test_data, parameter_code, original_unit, canonical_unit,
           record_count, sha256, records_json, metadata_json, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        ds.id,
        ds.ownerUid,
        ds.workspaceId,
        ds.name,
        ds.sourceType,
        ds.dataOriginLabel,
        ds.isSyntheticTestData ? 1 : 0,
        ds.parameterCode,
        ds.originalUnit,
        ds.canonicalUnit,
        ds.recordCount,
        ds.sha256,
        JSON.stringify(ds.records),
        JSON.stringify(ds.metadata),
        ds.createdAt,
      );
  }

  getDataset(id: string): ImpactObservationDatasetRecord | null {
    const r = this.db.db.prepare('SELECT * FROM impact_observation_datasets WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    if (!r) return null;
    return {
      id: String(r.id),
      ownerUid: String(r.owner_uid),
      workspaceId: String(r.workspace_id),
      name: String(r.name),
      sourceType: String(r.source_type) as ImpactObservationDatasetRecord['sourceType'],
      dataOriginLabel: String(r.data_origin_label),
      isSyntheticTestData: Boolean(r.is_synthetic_test_data),
      parameterCode: String(r.parameter_code),
      originalUnit: String(r.original_unit),
      canonicalUnit: String(r.canonical_unit),
      recordCount: Number(r.record_count),
      sha256: String(r.sha256),
      records: safeJsonParse(r.records_json, []),
      metadata: safeJsonParse(r.metadata_json, {}),
      createdAt: String(r.created_at),
    };
  }

  listDatasets(ownerUid?: string, includeAll = false): Array<Omit<ImpactObservationDatasetRecord, 'records'>> {
    const sql = includeAll
      ? `SELECT id, owner_uid, workspace_id, name, source_type, data_origin_label, is_synthetic_test_data,
                parameter_code, original_unit, canonical_unit, record_count, sha256, metadata_json, created_at
         FROM impact_observation_datasets ORDER BY created_at DESC LIMIT 200`
      : `SELECT id, owner_uid, workspace_id, name, source_type, data_origin_label, is_synthetic_test_data,
                parameter_code, original_unit, canonical_unit, record_count, sha256, metadata_json, created_at
         FROM impact_observation_datasets WHERE owner_uid = ? ORDER BY created_at DESC LIMIT 200`;
    const rows = (includeAll
      ? this.db.db.prepare(sql).all()
      : this.db.db.prepare(sql).all(ownerUid ?? '')) as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: String(r.id),
      ownerUid: String(r.owner_uid),
      workspaceId: String(r.workspace_id),
      name: String(r.name),
      sourceType: String(r.source_type) as ImpactObservationDatasetRecord['sourceType'],
      dataOriginLabel: String(r.data_origin_label),
      isSyntheticTestData: Boolean(r.is_synthetic_test_data),
      parameterCode: String(r.parameter_code),
      originalUnit: String(r.original_unit),
      canonicalUnit: String(r.canonical_unit),
      recordCount: Number(r.record_count),
      sha256: String(r.sha256),
      metadata: safeJsonParse(r.metadata_json, {}),
      createdAt: String(r.created_at),
    }));
  }

  // --------------------------------------------------------------------------
  // Evaluations, Assignments, Results, Assumptions, Sensitivity, History
  // --------------------------------------------------------------------------
  saveEvaluation(ev: ImpactEvaluationRecord, snapshotPayload?: Record<string, unknown>): void {
    this.db.db
      .prepare(
        `INSERT INTO impact_evaluations (
           id, intervention_id, owner_uid, owner_display, workspace_id, title, description,
           parameter_code, canonical_unit, status, version, parent_evaluation_id,
           study_design_json, model_config_json, data_origin_summary, is_synthetic_test_data,
           input_snapshot_sha256, input_snapshot_json, random_seed, engine_name, engine_version,
           f04_connectivity_id, f03_analysis_run_id, latest_result_id, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           title = excluded.title,
           description = excluded.description,
           status = excluded.status,
           version = excluded.version,
           data_origin_summary = excluded.data_origin_summary,
           is_synthetic_test_data = excluded.is_synthetic_test_data,
           input_snapshot_sha256 = excluded.input_snapshot_sha256,
           input_snapshot_json = CASE WHEN excluded.input_snapshot_json = '{}' THEN impact_evaluations.input_snapshot_json ELSE excluded.input_snapshot_json END,
           latest_result_id = excluded.latest_result_id,
           updated_at = excluded.updated_at`,
      )
      .run(
        ev.id,
        ev.interventionId,
        ev.ownerUid,
        ev.ownerDisplay,
        ev.workspaceId,
        ev.title,
        ev.description,
        ev.parameterCode,
        ev.canonicalUnit,
        ev.status,
        ev.version,
        ev.parentEvaluationId,
        JSON.stringify(ev.studyDesign),
        JSON.stringify(ev.modelConfig),
        ev.dataOriginSummary,
        ev.isSyntheticTestData ? 1 : 0,
        ev.inputSnapshotSha256,
        snapshotPayload ? JSON.stringify(snapshotPayload) : '{}',
        ev.randomSeed,
        ev.engineName,
        ev.engineVersion,
        ev.f04ConnectivityId,
        ev.f03AnalysisRunId,
        ev.latestResultId,
        ev.createdAt,
        ev.updatedAt,
      );
    this.db.flushDurably();
  }

  private mapEvalRow(r: Record<string, unknown>): ImpactEvaluationRecord {
    return {
      id: String(r.id),
      interventionId: String(r.intervention_id),
      ownerUid: String(r.owner_uid),
      ownerDisplay: String(r.owner_display),
      workspaceId: String(r.workspace_id),
      title: String(r.title),
      description: String(r.description || ''),
      parameterCode: String(r.parameter_code),
      canonicalUnit: String(r.canonical_unit),
      status: String(r.status) as ImpactEvaluationRecord['status'],
      version: Number(r.version || 1),
      parentEvaluationId: r.parent_evaluation_id ? String(r.parent_evaluation_id) : null,
      studyDesign: safeJsonParse(r.study_design_json, {
        studyPeriods: { beforeStart: '', beforeEnd: '', afterStart: '', afterEnd: '' },
        datasetIds: [],
        includeF05Canonical: false,
      }),
      modelConfig: safeJsonParse(r.model_config_json, {
        preferredModel: 'AUTO',
        alpha: 0.05,
        excludeWarnings: false,
        excludeExpiredCalibration: false,
        outlierMethod: 'NONE',
        outlierThreshold: 1.5,
        timeSeriesFrequency: 'W',
        nPermutations: 1000,
        nBootstrap: 1000,
        runSensitivity: true,
      }),
      dataOriginSummary: String(r.data_origin_summary || 'UNKNOWN'),
      isSyntheticTestData: Boolean(r.is_synthetic_test_data),
      inputSnapshotSha256: String(r.input_snapshot_sha256 || ''),
      randomSeed: Number(r.random_seed || 42),
      engineName: String(r.engine_name || 'ecosphere-baci-python'),
      engineVersion: String(r.engine_version || '1.0.0'),
      f04ConnectivityId: r.f04_connectivity_id ? String(r.f04_connectivity_id) : null,
      f03AnalysisRunId: r.f03_analysis_run_id ? String(r.f03_analysis_run_id) : null,
      latestResultId: r.latest_result_id ? String(r.latest_result_id) : null,
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    };
  }

  getEvaluation(id: string): ImpactEvaluationRecord | null {
    const r = this.db.db.prepare('SELECT * FROM impact_evaluations WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    return r ? this.mapEvalRow(r) : null;
  }

  getEvaluationSnapshot(id: string): Record<string, unknown> | null {
    const r = this.db.db
      .prepare('SELECT input_snapshot_json FROM impact_evaluations WHERE id = ?')
      .get(id) as { input_snapshot_json?: string } | undefined;
    if (!r?.input_snapshot_json || r.input_snapshot_json === '{}') return null;
    return safeJsonParse(r.input_snapshot_json, null);
  }

  listEvaluations(ownerUid?: string, includeAll = false): ImpactEvaluationRecord[] {
    const rows = (includeAll
      ? this.db.db.prepare('SELECT * FROM impact_evaluations ORDER BY updated_at DESC LIMIT 200').all()
      : this.db.db.prepare('SELECT * FROM impact_evaluations WHERE owner_uid = ? ORDER BY updated_at DESC LIMIT 200').all(ownerUid ?? '')) as Array<Record<string, unknown>>;
    return rows.map((r) => this.mapEvalRow(r));
  }

  replaceSiteAssignments(evaluationId: string, assignments: SiteAssignmentRecord[]): void {
    this.db.db.prepare('DELETE FROM impact_site_assignments WHERE evaluation_id = ?').run(evaluationId);
    const stmt = this.db.db.prepare(
      `INSERT INTO impact_site_assignments (
         id, evaluation_id, site_id, site_group, is_paired, pair_group_key,
         comparability_score, comparability_notes_json, spillover_risk, f04_relationship, created_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    for (const a of assignments) {
      stmt.run(
        a.id,
        evaluationId,
        a.siteId,
        a.siteGroup,
        a.isPaired ? 1 : 0,
        a.pairGroupKey,
        a.comparabilityScore,
        JSON.stringify(a.comparabilityNotes),
        a.spilloverRisk,
        a.f04Relationship,
        a.createdAt,
      );
    }
  }

  listSiteAssignments(evaluationId: string): SiteAssignmentRecord[] {
    const rows = this.db.db
      .prepare('SELECT * FROM impact_site_assignments WHERE evaluation_id = ? ORDER BY site_group DESC, site_id ASC')
      .all(evaluationId) as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: String(r.id),
      evaluationId: String(r.evaluation_id),
      siteId: String(r.site_id),
      siteGroup: String(r.site_group) as 'TREATMENT' | 'CONTROL',
      isPaired: Boolean(r.is_paired),
      pairGroupKey: r.pair_group_key ? String(r.pair_group_key) : null,
      comparabilityScore: r.comparability_score === null || r.comparability_score === undefined ? null : Number(r.comparability_score),
      comparabilityNotes: safeJsonParse(r.comparability_notes_json, {}),
      spilloverRisk: String(r.spillover_risk || 'UNKNOWN'),
      f04Relationship: String(r.f04_relationship || 'UNASSESSED'),
      createdAt: String(r.created_at),
    }));
  }

  replaceStudyPeriods(
    evaluationId: string,
    periods: Array<{
      id: string;
      periodRole: string;
      label: string;
      startAt: string;
      endAt: string;
      timezone: string;
      seasonTag: string;
      isExcluded: boolean;
      exclusionReason: string | null;
      createdAt: string;
    }>,
  ): void {
    this.db.db.prepare('DELETE FROM impact_study_periods WHERE evaluation_id = ?').run(evaluationId);
    const stmt = this.db.db.prepare(
      `INSERT INTO impact_study_periods (
         id, evaluation_id, period_role, label, start_at, end_at, timezone, season_tag, is_excluded, exclusion_reason, created_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    for (const p of periods) {
      stmt.run(
        p.id,
        evaluationId,
        p.periodRole,
        p.label,
        p.startAt,
        p.endAt,
        p.timezone,
        p.seasonTag,
        p.isExcluded ? 1 : 0,
        p.exclusionReason,
        p.createdAt,
      );
    }
  }

  saveEvaluationResult(res: ImpactEvaluationResultRecord): void {
    this.db.db
      .prepare(
        `INSERT INTO impact_evaluation_results (
           id, evaluation_id, version, input_snapshot_sha256,
           baci_estimate, baci_standard_error, ci_lower_95, ci_upper_95,
           test_statistic, degrees_of_freedom, p_value, relative_change_pct,
           primary_model_type, ecological_direction, interpretation_category,
           interpretation_summary, causal_qualification, group_summaries_json,
           models_json, diagnostics_json, time_series_json, warnings_json,
           limitations_json, provenance_json, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        res.id,
        res.evaluationId,
        res.version,
        res.inputSnapshotSha256,
        res.baciEstimate,
        res.baciStandardError,
        res.ciLower95,
        res.ciUpper95,
        res.testStatistic,
        res.degreesOfFreedom,
        res.pValue,
        res.relativeChangePct,
        res.primaryModelType,
        res.ecologicalDirection,
        res.interpretationCategory,
        res.interpretationSummary,
        res.causalQualification,
        JSON.stringify(res.groupSummaries),
        JSON.stringify(res.models),
        JSON.stringify(res.diagnostics),
        JSON.stringify(res.timeSeries),
        JSON.stringify(res.warnings),
        JSON.stringify(res.limitations),
        JSON.stringify(res.provenance),
        res.createdAt,
      );
  }

  private mapResultRow(r: Record<string, unknown>): ImpactEvaluationResultRecord {
    return {
      id: String(r.id),
      evaluationId: String(r.evaluation_id),
      version: Number(r.version),
      inputSnapshotSha256: String(r.input_snapshot_sha256),
      baciEstimate: r.baci_estimate === null || r.baci_estimate === undefined ? null : Number(r.baci_estimate),
      baciStandardError: r.baci_standard_error === null || r.baci_standard_error === undefined ? null : Number(r.baci_standard_error),
      ciLower95: r.ci_lower_95 === null || r.ci_lower_95 === undefined ? null : Number(r.ci_lower_95),
      ciUpper95: r.ci_upper_95 === null || r.ci_upper_95 === undefined ? null : Number(r.ci_upper_95),
      testStatistic: r.test_statistic === null || r.test_statistic === undefined ? null : Number(r.test_statistic),
      degreesOfFreedom: r.degrees_of_freedom === null || r.degrees_of_freedom === undefined ? null : Number(r.degrees_of_freedom),
      pValue: r.p_value === null || r.p_value === undefined ? null : Number(r.p_value),
      relativeChangePct: r.relative_change_pct === null || r.relative_change_pct === undefined ? null : Number(r.relative_change_pct),
      primaryModelType: String(r.primary_model_type),
      ecologicalDirection: String(r.ecological_direction),
      interpretationCategory: String(r.interpretation_category),
      interpretationSummary: String(r.interpretation_summary),
      causalQualification: String(r.causal_qualification),
      groupSummaries: safeJsonParse(r.group_summaries_json, {}),
      models: safeJsonParse(r.models_json, {}),
      diagnostics: safeJsonParse(r.diagnostics_json, {}),
      timeSeries: safeJsonParse(r.time_series_json, {}),
      warnings: safeJsonParse(r.warnings_json, []),
      limitations: safeJsonParse(r.limitations_json, []),
      provenance: safeJsonParse(r.provenance_json, {}),
      createdAt: String(r.created_at),
    };
  }

  getLatestResult(evaluationId: string): ImpactEvaluationResultRecord | null {
    const r = this.db.db
      .prepare('SELECT * FROM impact_evaluation_results WHERE evaluation_id = ? ORDER BY version DESC, created_at DESC LIMIT 1')
      .get(evaluationId) as Record<string, unknown> | undefined;
    return r ? this.mapResultRow(r) : null;
  }

  listResults(evaluationId: string): ImpactEvaluationResultRecord[] {
    const rows = this.db.db
      .prepare('SELECT * FROM impact_evaluation_results WHERE evaluation_id = ? ORDER BY version DESC, created_at DESC')
      .all(evaluationId) as Array<Record<string, unknown>>;
    return rows.map((r) => this.mapResultRow(r));
  }

  saveStatisticalModels(evaluationId: string, resultId: string, primaryType: string, models: Record<string, Record<string, unknown>>, nowIso: string): void {
    const stmt = this.db.db.prepare(
      `INSERT INTO impact_statistical_models (
         id, evaluation_id, result_id, model_type, is_primary, status,
         estimate, standard_error, ci_lower_95, ci_upper_95, test_statistic, p_value, details_json, created_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    for (const [mType, m] of Object.entries(models)) {
      stmt.run(
        `f07m-${crypto.randomUUID().slice(0, 10)}`,
        evaluationId,
        resultId,
        mType,
        mType === primaryType ? 1 : 0,
        String(m.status || 'UNKNOWN'),
        typeof m.estimate === 'number' ? m.estimate : null,
        typeof m.standardError === 'number' ? m.standardError : null,
        typeof m.ciLower95 === 'number' ? m.ciLower95 : null,
        typeof m.ciUpper95 === 'number' ? m.ciUpper95 : null,
        typeof m.testStatistic === 'number' ? m.testStatistic : null,
        typeof m.pValue === 'number' ? m.pValue : null,
        JSON.stringify(m),
        nowIso,
      );
    }
  }

  saveObservationSelections(rows: BaciObservationSelectionRecord[]): void {
    const stmt = this.db.db.prepare(
      `INSERT INTO impact_observation_selections (
         id, evaluation_id, result_id, source_table, source_record_id, site_id,
         site_group, period_role, measured_at_utc, original_value, original_unit,
         canonical_value, canonical_unit, uncertainty_sd, qa_status, calibration_status,
         is_synthetic_test_data, status, exclusion_reason, flags_json, created_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    for (const r of rows) {
      stmt.run(
        r.id,
        r.evaluationId,
        r.resultId,
        r.sourceTable,
        r.sourceRecordId,
        r.siteId,
        r.siteGroup,
        r.periodRole,
        r.measuredAtUtc,
        r.originalValue,
        r.originalUnit,
        r.canonicalValue,
        r.canonicalUnit,
        r.uncertaintySd,
        r.qaStatus,
        r.calibrationStatus,
        r.isSyntheticTestData ? 1 : 0,
        r.status,
        r.exclusionReason,
        JSON.stringify(r.flags),
        r.createdAt,
      );
    }
  }

  listObservationSelections(evaluationId: string, resultId?: string | null): BaciObservationSelectionRecord[] {
    const rows = (resultId
      ? this.db.db
          .prepare('SELECT * FROM impact_observation_selections WHERE evaluation_id = ? AND result_id = ? ORDER BY measured_at_utc ASC')
          .all(evaluationId, resultId)
      : this.db.db
          .prepare('SELECT * FROM impact_observation_selections WHERE evaluation_id = ? ORDER BY created_at DESC LIMIT 500')
          .all(evaluationId)) as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: String(r.id),
      evaluationId: String(r.evaluation_id),
      resultId: r.result_id ? String(r.result_id) : null,
      sourceTable: String(r.source_table),
      sourceRecordId: String(r.source_record_id),
      siteId: String(r.site_id),
      siteGroup: String(r.site_group),
      periodRole: String(r.period_role),
      measuredAtUtc: String(r.measured_at_utc),
      originalValue: r.original_value === null || r.original_value === undefined ? null : Number(r.original_value),
      originalUnit: r.original_unit ? String(r.original_unit) : null,
      canonicalValue: r.canonical_value === null || r.canonical_value === undefined ? null : Number(r.canonical_value),
      canonicalUnit: r.canonical_unit ? String(r.canonical_unit) : null,
      uncertaintySd: r.uncertainty_sd === null || r.uncertainty_sd === undefined ? null : Number(r.uncertainty_sd),
      qaStatus: String(r.qa_status),
      calibrationStatus: String(r.calibration_status),
      isSyntheticTestData: Boolean(r.is_synthetic_test_data),
      status: String(r.status) as 'INCLUDED' | 'EXCLUDED',
      exclusionReason: r.exclusion_reason ? String(r.exclusion_reason) : null,
      flags: safeJsonParse(r.flags_json, []),
      createdAt: String(r.created_at),
    }));
  }

  saveAssumptions(evaluationId: string, resultId: string | null, items: ImpactAssumptionRecord[]): void {
    const stmt = this.db.db.prepare(
      `INSERT INTO impact_assumption_assessments (
         id, evaluation_id, result_id, assumption_code, title, status,
         evidence_summary, metrics_json, limitations_json, assessed_by, created_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    for (const a of items) {
      stmt.run(
        a.id,
        evaluationId,
        resultId,
        a.assumptionCode,
        a.title,
        a.status,
        a.evidenceSummary,
        JSON.stringify(a.metrics),
        JSON.stringify(a.limitations),
        a.assessedBy,
        a.createdAt,
      );
    }
  }

  listAssumptions(evaluationId: string, resultId?: string | null): ImpactAssumptionRecord[] {
    const rows = (resultId
      ? this.db.db
          .prepare('SELECT * FROM impact_assumption_assessments WHERE evaluation_id = ? AND result_id = ? ORDER BY created_at ASC')
          .all(evaluationId, resultId)
      : this.db.db
          .prepare('SELECT * FROM impact_assumption_assessments WHERE evaluation_id = ? ORDER BY created_at DESC LIMIT 100')
          .all(evaluationId)) as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: String(r.id),
      evaluationId: String(r.evaluation_id),
      resultId: r.result_id ? String(r.result_id) : null,
      assumptionCode: String(r.assumption_code),
      title: String(r.title),
      status: String(r.status),
      evidenceSummary: String(r.evidence_summary),
      metrics: safeJsonParse(r.metrics_json, {}),
      limitations: safeJsonParse(r.limitations_json, []),
      assessedBy: String(r.assessed_by),
      createdAt: String(r.created_at),
    }));
  }

  saveSensitivityRuns(runs: ImpactSensitivityRunRecord[]): void {
    const stmt = this.db.db.prepare(
      `INSERT INTO impact_sensitivity_runs (
         id, evaluation_id, owner_uid, scenario_label, scenario_type, config_json,
         estimate, standard_error, ci_lower_95, ci_upper_95, p_value, delta_from_primary,
         direction_consistent, included_n, status, details_json, created_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    for (const s of runs) {
      stmt.run(
        s.id,
        s.evaluationId,
        s.ownerUid,
        s.scenarioLabel,
        s.scenarioType,
        JSON.stringify(s.config),
        s.estimate,
        s.standardError,
        s.ciLower95,
        s.ciUpper95,
        s.pValue,
        s.deltaFromPrimary,
        s.directionConsistent === null ? null : s.directionConsistent ? 1 : 0,
        s.includedN,
        s.status,
        JSON.stringify(s.details),
        s.createdAt,
      );
    }
  }

  listSensitivityRuns(evaluationId: string): ImpactSensitivityRunRecord[] {
    const rows = this.db.db
      .prepare('SELECT * FROM impact_sensitivity_runs WHERE evaluation_id = ? ORDER BY created_at DESC LIMIT 100')
      .all(evaluationId) as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: String(r.id),
      evaluationId: String(r.evaluation_id),
      ownerUid: String(r.owner_uid),
      scenarioLabel: String(r.scenario_label),
      scenarioType: String(r.scenario_type),
      config: safeJsonParse(r.config_json, {}),
      estimate: r.estimate === null || r.estimate === undefined ? null : Number(r.estimate),
      standardError: r.standard_error === null || r.standard_error === undefined ? null : Number(r.standard_error),
      ciLower95: r.ci_lower_95 === null || r.ci_lower_95 === undefined ? null : Number(r.ci_lower_95),
      ciUpper95: r.ci_upper_95 === null || r.ci_upper_95 === undefined ? null : Number(r.ci_upper_95),
      pValue: r.p_value === null || r.p_value === undefined ? null : Number(r.p_value),
      deltaFromPrimary: r.delta_from_primary === null || r.delta_from_primary === undefined ? null : Number(r.delta_from_primary),
      directionConsistent:
        r.direction_consistent === null || r.direction_consistent === undefined ? null : Boolean(r.direction_consistent),
      includedN: Number(r.included_n || 0),
      status: String(r.status),
      details: safeJsonParse(r.details_json, {}),
      createdAt: String(r.created_at),
    }));
  }

  appendHistoryEvent(evt: ImpactHistoryEventRecord): void {
    this.db.db
      .prepare(
        `INSERT INTO impact_evaluation_history (
           id, evaluation_id, version, event_type, actor_uid, actor_display,
           summary, snapshot_sha256, result_id, metadata_json, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        evt.id,
        evt.evaluationId,
        evt.version,
        evt.eventType,
        evt.actorUid,
        evt.actorDisplay,
        evt.summary,
        evt.snapshotSha256,
        evt.resultId,
        JSON.stringify(evt.metadata),
        evt.createdAt,
      );
  }

  listHistoryEvents(evaluationId: string): ImpactHistoryEventRecord[] {
    const rows = this.db.db
      .prepare('SELECT * FROM impact_evaluation_history WHERE evaluation_id = ? ORDER BY version DESC, created_at DESC')
      .all(evaluationId) as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: String(r.id),
      evaluationId: String(r.evaluation_id),
      version: Number(r.version),
      eventType: String(r.event_type),
      actorUid: String(r.actor_uid),
      actorDisplay: String(r.actor_display),
      summary: String(r.summary),
      snapshotSha256: String(r.snapshot_sha256 || ''),
      resultId: r.result_id ? String(r.result_id) : null,
      metadata: safeJsonParse(r.metadata_json, {}),
      createdAt: String(r.created_at),
    }));
  }

  saveArtifact(art: ImpactReportArtifactRecord): void {
    this.db.db
      .prepare(
        `INSERT INTO impact_report_artifacts (
           id, evaluation_id, result_id, owner_uid, format, file_name,
           safe_storage_name, mime_type, size_bytes, sha256, metadata_json, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        art.id,
        art.evaluationId,
        art.resultId,
        art.ownerUid,
        art.format,
        art.fileName,
        art.safeStorageName,
        art.mimeType,
        art.sizeBytes,
        art.sha256,
        JSON.stringify(art.metadata),
        art.createdAt,
      );
  }

  getArtifact(id: string): ImpactReportArtifactRecord | null {
    const r = this.db.db.prepare('SELECT * FROM impact_report_artifacts WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    if (!r) return null;
    return {
      id: String(r.id),
      evaluationId: String(r.evaluation_id),
      resultId: r.result_id ? String(r.result_id) : null,
      ownerUid: String(r.owner_uid),
      format: String(r.format) as 'CSV' | 'JSON' | 'PDF',
      fileName: String(r.file_name),
      safeStorageName: String(r.safe_storage_name),
      mimeType: String(r.mime_type),
      sizeBytes: Number(r.size_bytes),
      sha256: String(r.sha256),
      metadata: safeJsonParse(r.metadata_json, {}),
      createdAt: String(r.created_at),
    };
  }

  listArtifacts(evaluationId: string): ImpactReportArtifactRecord[] {
    const rows = this.db.db
      .prepare('SELECT * FROM impact_report_artifacts WHERE evaluation_id = ? ORDER BY created_at DESC')
      .all(evaluationId) as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: String(r.id),
      evaluationId: String(r.evaluation_id),
      resultId: r.result_id ? String(r.result_id) : null,
      ownerUid: String(r.owner_uid),
      format: String(r.format) as 'CSV' | 'JSON' | 'PDF',
      fileName: String(r.file_name),
      safeStorageName: String(r.safe_storage_name),
      mimeType: String(r.mime_type),
      sizeBytes: Number(r.size_bytes),
      sha256: String(r.sha256),
      metadata: safeJsonParse(r.metadata_json, {}),
      createdAt: String(r.created_at),
    }));
  }

  appendAuditEvent(evt: ImpactAuditEventRecord): void {
    this.db.db
      .prepare(
        `INSERT INTO impact_audit_events (
           id, evaluation_id, intervention_id, actor_uid, actor_display, action, detail_json, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        evt.id,
        evt.evaluationId,
        evt.interventionId,
        evt.actorUid,
        evt.actorDisplay,
        evt.action,
        JSON.stringify(evt.detail),
        evt.createdAt,
      );
    this.db.flushDurably();
  }

  listAuditEvents(limit = 100): ImpactAuditEventRecord[] {
    const rows = this.db.db
      .prepare('SELECT * FROM impact_audit_events ORDER BY created_at DESC LIMIT ?')
      .all(Math.min(300, Math.max(1, limit))) as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: String(r.id),
      evaluationId: r.evaluation_id ? String(r.evaluation_id) : null,
      interventionId: r.intervention_id ? String(r.intervention_id) : null,
      actorUid: String(r.actor_uid),
      actorDisplay: String(r.actor_display),
      action: String(r.action),
      detail: safeJsonParse(r.detail_json, {}),
      createdAt: String(r.created_at),
    }));
  }

  getDashboardSummary(ownerUid: string, includeAll: boolean) {
    const interventions = this.listInterventions(ownerUid, includeAll);
    const sites = this.listSites(ownerUid, includeAll);
    const evaluations = this.listEvaluations(ownerUid, includeAll);
    const datasets = this.listDatasets(ownerUid, includeAll);
    const completed = evaluations.filter((e) => e.status === 'COMPLETED').length;
    const syntheticEvals = evaluations.filter((e) => e.isSyntheticTestData).length;
    return {
      interventionsCount: interventions.length,
      implementedInterventionsCount: interventions.filter((i) => ['IMPLEMENTED', 'MONITORING', 'EVALUATED'].includes(i.status)).length,
      sitesCount: sites.length,
      datasetsCount: datasets.length,
      evaluationsCount: evaluations.length,
      completedEvaluationsCount: completed,
      syntheticEvaluationsCount: syntheticEvals,
    };
  }
}
