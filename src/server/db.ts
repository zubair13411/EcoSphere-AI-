import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import type { Role } from '../app/roles';
import type {
  CalibrationRecord,
  CalibrationStatus,
  DeviceOperationalStatus,
  EnvironmentalAlertRecord,
  EnvironmentalDeviceRecord,
  ServerAuditEvent,
  ServerNotificationRecord,
  StoredMeasurementRecord,
  ApiReportSummary,
} from './types';
import { BOOTSTRAP_ADMIN_EMAIL } from './authMiddleware';
import type {
  DisputeRecord,
  EvidenceAssessmentRecord,
  TrustScoreRecord,
  VerificationCaseRecord,
  VerificationReviewRecord,
} from '../features/verification/verificationTypes';

export interface ServerUserRecord {
  uid: string;
  email: string;
  displayName: string;
  bio: string;
  areaOfInterest: string;
  affiliation: string;
  preferencesJson: string;
  onboardingStatus: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface RoleAccessRequestServerRecord {
  id: string;
  requesterUid: string;
  requesterDisplay: string;
  requestedRole: 'researcher' | 'reviewer';
  rationale: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  createdAt: string;
  updatedAt: string;
  decidedByUid?: string;
}

export interface DeadLetterTelemetryRecord {
  id: string;
  deviceId: string | null;
  measurementId: string | null;
  reason: string;
  rawPayloadJson: string;
  createdAt: string;
  retryCount: number;
}

export interface EvidenceBlobMetaRecord {
  id: string;
  reportId: string;
  ownerUid: string;
  originalFileName: string;
  safeStorageName: string;
  mimeType: string;
  sizeBytes: number;
  sha256: string;
  exifStripped: boolean;
  originalPath: string;
  publicPath: string | null;
  createdAt: string;
}

export class BackendDatabase {
  readonly db: DatabaseSync;
  readonly storageDir: string;
  readonly evidenceDir: string;
  readonly satelliteArtifactsDir: string;
  readonly hydrologyArtifactsDir: string;
  readonly scienceArtifactsDir: string;
  readonly digitalTwinArtifactsDir: string;
  readonly impactArtifactsDir: string;
  readonly ledgerArtifactsDir: string;
  readonly ledgerCheckpointsDir: string;
  readonly soilArtifactsDir: string;
  readonly dbPath: string;

  constructor(options?: { dbPath?: string; storageDir?: string }) {
    const baseDir =
      options?.storageDir ??
      path.resolve(process.cwd(), process.env.ECOSPHERE_DATA_DIR || '.ecosphere-data');
    this.storageDir = baseDir;
    this.evidenceDir = path.join(baseDir, 'evidence-objects');
    this.satelliteArtifactsDir = path.join(baseDir, 'satellite-artifacts');
    this.hydrologyArtifactsDir = path.join(baseDir, 'hydrology-artifacts');
    this.scienceArtifactsDir = path.join(baseDir, 'science-artifacts');
    this.digitalTwinArtifactsDir = path.join(baseDir, 'digital-twin-artifacts');
    this.impactArtifactsDir = path.join(baseDir, 'impact-artifacts');
    this.ledgerArtifactsDir = path.join(baseDir, 'ledger-artifacts');
    this.ledgerCheckpointsDir = path.join(baseDir, 'ledger-checkpoints');
    this.soilArtifactsDir = path.join(baseDir, 'soil-artifacts');

    const dbPath = options?.dbPath ?? path.join(baseDir, 'ecosphere-backend.sqlite');
    this.dbPath = dbPath;
    if (dbPath !== ':memory:' || options?.storageDir) {
      if (dbPath !== ':memory:') {
        fs.mkdirSync(path.dirname(dbPath), { recursive: true });
      }
      fs.mkdirSync(this.evidenceDir, { recursive: true });
      fs.mkdirSync(this.satelliteArtifactsDir, { recursive: true });
      fs.mkdirSync(this.hydrologyArtifactsDir, { recursive: true });
      fs.mkdirSync(this.scienceArtifactsDir, { recursive: true });
      fs.mkdirSync(this.digitalTwinArtifactsDir, { recursive: true });
      fs.mkdirSync(this.impactArtifactsDir, { recursive: true });
      fs.mkdirSync(this.ledgerArtifactsDir, { recursive: true });
      fs.mkdirSync(this.ledgerCheckpointsDir, { recursive: true });
      fs.mkdirSync(this.soilArtifactsDir, { recursive: true });
    }

    this.db = new DatabaseSync(dbPath);
    this.db.exec('PRAGMA busy_timeout = 5000;');
    this.db.exec('PRAGMA journal_mode = WAL;');
    this.db.exec('PRAGMA synchronous = FULL;');
    this.db.exec('PRAGMA foreign_keys = ON;');
    this.initSchema();
  }

  flushDurably(): void {
    if (this.dbPath === ':memory:' || this.isClosed) return;
    try {
      this.checkpointWal('PASSIVE');
    } catch {
      // Non-fatal: WAL remains durable under synchronous = FULL
    }
  }

  private initSchema(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS users (
        uid TEXT PRIMARY KEY,
        email TEXT NOT NULL,
        display_name TEXT NOT NULL,
        bio TEXT NOT NULL DEFAULT '',
        area_of_interest TEXT NOT NULL DEFAULT '',
        affiliation TEXT NOT NULL DEFAULT '',
        preferences_json TEXT NOT NULL DEFAULT '{}',
        onboarding_status TEXT NOT NULL DEFAULT 'not_started',
        is_active INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS user_roles (
        uid TEXT NOT NULL,
        role TEXT NOT NULL,
        granted_by TEXT NOT NULL,
        granted_at TEXT NOT NULL,
        PRIMARY KEY (uid, role)
      );

      CREATE TABLE IF NOT EXISTS role_access_requests (
        id TEXT PRIMARY KEY,
        requester_uid TEXT NOT NULL,
        requester_display TEXT NOT NULL,
        requested_role TEXT NOT NULL,
        rationale TEXT NOT NULL,
        status TEXT NOT NULL,
        decided_by_uid TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS reports (
        id TEXT PRIMARY KEY,
        owner_uid TEXT NOT NULL,
        status TEXT NOT NULL,
        category TEXT NOT NULL,
        title TEXT NOT NULL,
        version INTEGER NOT NULL DEFAULT 1,
        payload_json TEXT NOT NULL,
        private_json TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS evidence_metadata (
        id TEXT PRIMARY KEY,
        report_id TEXT NOT NULL,
        owner_uid TEXT NOT NULL,
        original_file_name TEXT NOT NULL,
        safe_storage_name TEXT NOT NULL,
        mime_type TEXT NOT NULL,
        size_bytes INTEGER NOT NULL,
        sha256 TEXT NOT NULL,
        exif_stripped INTEGER NOT NULL,
        original_path TEXT NOT NULL,
        public_path TEXT,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS verification_cases (
        report_id TEXT PRIMARY KEY,
        case_id TEXT NOT NULL UNIQUE,
        status TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS verification_reviews (
        id TEXT PRIMARY KEY,
        report_id TEXT NOT NULL,
        reviewer_uid TEXT NOT NULL,
        decision TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        created_at TEXT NOT NULL,
        UNIQUE(report_id, reviewer_uid)
      );

      CREATE TABLE IF NOT EXISTS evidence_assessments (
        report_id TEXT PRIMARY KEY,
        payload_json TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS trust_scores (
        report_id TEXT PRIMARY KEY,
        version_number INTEGER NOT NULL,
        payload_json TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS trust_score_history (
        id TEXT PRIMARY KEY,
        report_id TEXT NOT NULL,
        version_number INTEGER NOT NULL,
        payload_json TEXT NOT NULL,
        calculated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS disputes (
        id TEXT PRIMARY KEY,
        report_id TEXT NOT NULL,
        submitted_by_uid TEXT NOT NULL,
        status TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS appeals (
        id TEXT PRIMARY KEY,
        report_id TEXT NOT NULL,
        dispute_id TEXT,
        appellant_uid TEXT NOT NULL,
        grounds TEXT NOT NULL,
        status TEXT NOT NULL,
        resolution TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS environmental_devices (
        device_id TEXT PRIMARY KEY,
        owner_uid TEXT NOT NULL,
        category TEXT NOT NULL,
        operational_status TEXT NOT NULL,
        calibration_status TEXT NOT NULL,
        credential_hash TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS calibration_records (
        id TEXT PRIMARY KEY,
        device_id TEXT NOT NULL,
        owner_uid TEXT NOT NULL,
        calibration_date TEXT NOT NULL,
        valid_until TEXT,
        result TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS environmental_measurements (
        id TEXT PRIMARY KEY,
        device_id TEXT NOT NULL,
        measurement_id TEXT NOT NULL,
        owner_uid TEXT NOT NULL,
        measurement_type TEXT NOT NULL,
        measured_at TEXT NOT NULL,
        received_at TEXT NOT NULL,
        validation_status TEXT NOT NULL,
        data_origin TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        UNIQUE(device_id, measurement_id)
      );

      CREATE TABLE IF NOT EXISTS environmental_alerts (
        id TEXT PRIMARY KEY,
        device_id TEXT NOT NULL,
        owner_uid TEXT NOT NULL,
        status TEXT NOT NULL,
        severity TEXT NOT NULL,
        condition_type TEXT NOT NULL,
        source_measurement_id TEXT,
        payload_json TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS telemetry_dead_letters (
        id TEXT PRIMARY KEY,
        device_id TEXT,
        measurement_id TEXT,
        reason TEXT NOT NULL,
        raw_payload_json TEXT NOT NULL,
        retry_count INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS notifications (
        id TEXT PRIMARY KEY,
        recipient_uid TEXT NOT NULL,
        type TEXT NOT NULL,
        title TEXT NOT NULL,
        summary TEXT NOT NULL,
        link TEXT NOT NULL,
        created_at TEXT NOT NULL,
        read_at TEXT
      );

      CREATE TABLE IF NOT EXISTS audit_events (
        id TEXT PRIMARY KEY,
        actor_uid TEXT NOT NULL,
        actor_display TEXT NOT NULL,
        action TEXT NOT NULL,
        target_type TEXT NOT NULL,
        target_id TEXT NOT NULL,
        reason TEXT NOT NULL,
        metadata_json TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS migration_batches (
        id TEXT PRIMARY KEY,
        owner_uid TEXT NOT NULL,
        summary_json TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS satellite_scenes (
        scene_id TEXT PRIMARY KEY,
        acquisition_datetime TEXT NOT NULL,
        cloud_cover_pct REAL,
        mgrs_tile TEXT,
        bbox_json TEXT NOT NULL,
        quicklook_href TEXT,
        payload_json TEXT NOT NULL,
        cached_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS satellite_analysis_runs (
        id TEXT PRIMARY KEY,
        owner_uid TEXT NOT NULL,
        owner_display TEXT NOT NULL,
        analysis_type TEXT NOT NULL,
        title TEXT NOT NULL,
        aoi_label TEXT NOT NULL,
        aoi_geojson_json TEXT NOT NULL,
        bbox_json TEXT NOT NULL,
        crs_epsg INTEGER NOT NULL,
        area_km2 REAL NOT NULL,
        status TEXT NOT NULL,
        availability_status TEXT NOT NULL,
        scene_ids_json TEXT NOT NULL,
        parameters_json TEXT NOT NULL,
        summary_json TEXT NOT NULL,
        limitations_json TEXT NOT NULL,
        is_saved INTEGER NOT NULL DEFAULT 1,
        is_restricted INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS satellite_change_results (
        id TEXT PRIMARY KEY,
        analysis_run_id TEXT NOT NULL,
        category TEXT NOT NULL,
        pixel_count INTEGER NOT NULL,
        area_m2 REAL NOT NULL,
        area_ha REAL NOT NULL,
        area_km2 REAL NOT NULL,
        pct_valid_paired REAL,
        pct_total_aoi REAL NOT NULL,
        mean_delta REAL,
        classification_type TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        FOREIGN KEY (analysis_run_id) REFERENCES satellite_analysis_runs(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS satellite_artifacts (
        id TEXT PRIMARY KEY,
        analysis_run_id TEXT NOT NULL,
        kind TEXT NOT NULL,
        label TEXT NOT NULL,
        file_name TEXT NOT NULL,
        safe_storage_name TEXT NOT NULL,
        mime_type TEXT NOT NULL,
        size_bytes INTEGER NOT NULL,
        sha256 TEXT NOT NULL,
        bbox_json TEXT,
        created_at TEXT NOT NULL,
        FOREIGN KEY (analysis_run_id) REFERENCES satellite_analysis_runs(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS satellite_jobs (
        id TEXT PRIMARY KEY,
        owner_uid TEXT NOT NULL,
        job_type TEXT NOT NULL,
        status TEXT NOT NULL,
        progress_pct INTEGER NOT NULL DEFAULT 0,
        analysis_run_id TEXT,
        error_json TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS hydrology_dem_sources (
        dataset_id TEXT PRIMARY KEY,
        owner_uid TEXT,
        provider_id TEXT NOT NULL,
        product_name TEXT NOT NULL,
        resolution_m REAL NOT NULL,
        bbox_json TEXT NOT NULL,
        sha256 TEXT NOT NULL,
        is_user_upload INTEGER NOT NULL DEFAULT 0,
        metadata_json TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS hydrology_dem_artifacts (
        id TEXT PRIMARY KEY,
        dataset_id TEXT NOT NULL,
        safe_storage_name TEXT NOT NULL,
        mime_type TEXT NOT NULL,
        size_bytes INTEGER NOT NULL,
        sha256 TEXT NOT NULL,
        created_at TEXT NOT NULL,
        FOREIGN KEY (dataset_id) REFERENCES hydrology_dem_sources(dataset_id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS hydrology_analysis_runs (
        id TEXT PRIMARY KEY,
        owner_uid TEXT NOT NULL,
        owner_display TEXT NOT NULL,
        title TEXT NOT NULL,
        aoi_label TEXT NOT NULL,
        bbox_json TEXT NOT NULL,
        crs_epsg INTEGER NOT NULL,
        area_km2 REAL NOT NULL,
        provider_id TEXT NOT NULL,
        dataset_id TEXT,
        status TEXT NOT NULL,
        confidence_category TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS hydrology_terrain_products (
        id TEXT PRIMARY KEY,
        analysis_run_id TEXT NOT NULL,
        conditioning_method TEXT NOT NULL,
        flow_algorithm TEXT NOT NULL,
        stats_json TEXT NOT NULL,
        quality_json TEXT NOT NULL,
        created_at TEXT NOT NULL,
        FOREIGN KEY (analysis_run_id) REFERENCES hydrology_analysis_runs(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS hydrology_stream_networks (
        network_id TEXT PRIMARY KEY,
        analysis_run_id TEXT NOT NULL,
        origin TEXT NOT NULL,
        threshold_km2 REAL NOT NULL,
        reach_count INTEGER NOT NULL,
        max_strahler_order INTEGER NOT NULL,
        payload_json TEXT NOT NULL,
        created_at TEXT NOT NULL,
        FOREIGN KEY (analysis_run_id) REFERENCES hydrology_analysis_runs(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS hydrology_watersheds (
        watershed_id TEXT PRIMARY KEY,
        analysis_run_id TEXT NOT NULL,
        owner_uid TEXT NOT NULL,
        label TEXT NOT NULL,
        area_km2 REAL NOT NULL,
        touches_dem_edge INTEGER NOT NULL DEFAULT 0,
        payload_json TEXT NOT NULL,
        created_at TEXT NOT NULL,
        FOREIGN KEY (analysis_run_id) REFERENCES hydrology_analysis_runs(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS hydrology_connectivity_results (
        connectivity_id TEXT PRIMARY KEY,
        analysis_run_id TEXT NOT NULL,
        owner_uid TEXT NOT NULL,
        status TEXT NOT NULL,
        confidence_category TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        created_at TEXT NOT NULL,
        FOREIGN KEY (analysis_run_id) REFERENCES hydrology_analysis_runs(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS hydrology_jobs (
        id TEXT PRIMARY KEY,
        owner_uid TEXT NOT NULL,
        job_type TEXT NOT NULL,
        status TEXT NOT NULL,
        progress_pct INTEGER NOT NULL DEFAULT 0,
        current_stage_message TEXT NOT NULL DEFAULT '',
        analysis_run_id TEXT,
        idempotency_key TEXT,
        parameters_json TEXT NOT NULL DEFAULT '{}',
        error_json TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS hydrology_job_events (
        id TEXT PRIMARY KEY,
        job_id TEXT NOT NULL,
        status TEXT NOT NULL,
        progress_pct INTEGER NOT NULL,
        message TEXT NOT NULL,
        created_at TEXT NOT NULL,
        FOREIGN KEY (job_id) REFERENCES hydrology_jobs(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS hydrology_artifacts (
        id TEXT PRIMARY KEY,
        analysis_run_id TEXT NOT NULL,
        kind TEXT NOT NULL,
        label TEXT NOT NULL,
        file_name TEXT NOT NULL,
        safe_storage_name TEXT NOT NULL,
        mime_type TEXT NOT NULL,
        size_bytes INTEGER NOT NULL,
        sha256 TEXT NOT NULL,
        bbox_json TEXT,
        crs_epsg INTEGER,
        created_at TEXT NOT NULL,
        FOREIGN KEY (analysis_run_id) REFERENCES hydrology_analysis_runs(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS hydrology_analysis_audit (
        id TEXT PRIMARY KEY,
        analysis_run_id TEXT,
        actor_uid TEXT NOT NULL,
        action TEXT NOT NULL,
        detail_json TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_hydro_runs_owner ON hydrology_analysis_runs(owner_uid, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_hydro_ws_run ON hydrology_watersheds(analysis_run_id);
      CREATE INDEX IF NOT EXISTS idx_hydro_conn_run ON hydrology_connectivity_results(analysis_run_id);
      CREATE INDEX IF NOT EXISTS idx_hydro_jobs_owner ON hydrology_jobs(owner_uid, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_hydro_artifacts_run ON hydrology_artifacts(analysis_run_id);

      CREATE TABLE IF NOT EXISTS schema_migrations (
        version TEXT PRIMARY KEY,
        description TEXT NOT NULL,
        applied_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS measurement_parameter_definitions (
        code TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        canonical_unit TEXT NOT NULL,
        version INTEGER NOT NULL DEFAULT 1,
        min_valid REAL NOT NULL,
        max_valid REAL NOT NULL,
        warn_min REAL NOT NULL,
        warn_max REAL NOT NULL,
        supported_units_json TEXT NOT NULL,
        metadata_json TEXT NOT NULL,
        updated_by_uid TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS measurement_instruments (
        id TEXT PRIMARY KEY,
        owner_uid TEXT NOT NULL,
        name TEXT NOT NULL,
        manufacturer TEXT NOT NULL,
        model TEXT NOT NULL,
        serial_number TEXT NOT NULL,
        supported_parameters_json TEXT NOT NULL,
        measurement_range_json TEXT NOT NULL,
        resolution TEXT NOT NULL,
        accuracy_spec TEXT NOT NULL,
        calibration_interval_days INTEGER NOT NULL DEFAULT 90,
        responsible_org TEXT NOT NULL DEFAULT '',
        documentation_ref TEXT NOT NULL DEFAULT '',
        is_active INTEGER NOT NULL DEFAULT 1,
        payload_json TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        UNIQUE(serial_number)
      );

      CREATE TABLE IF NOT EXISTS measurement_qa_results (
        id TEXT PRIMARY KEY,
        measurement_id TEXT NOT NULL UNIQUE,
        overall_status TEXT NOT NULL,
        rule_version TEXT NOT NULL,
        flags_json TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        evaluated_at TEXT NOT NULL,
        FOREIGN KEY (measurement_id) REFERENCES environmental_measurements(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS measurement_validation_history (
        id TEXT PRIMARY KEY,
        measurement_id TEXT NOT NULL,
        overall_status TEXT NOT NULL,
        rule_version TEXT NOT NULL,
        actor_uid TEXT NOT NULL,
        flags_json TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        evaluated_at TEXT NOT NULL,
        FOREIGN KEY (measurement_id) REFERENCES environmental_measurements(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS measurement_uncertainty (
        id TEXT PRIMARY KEY,
        measurement_id TEXT NOT NULL UNIQUE,
        combined_standard_uncertainty REAL,
        expanded_uncertainty REAL,
        coverage_factor REAL NOT NULL DEFAULT 2,
        is_complete INTEGER NOT NULL DEFAULT 0,
        method TEXT NOT NULL,
        version TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        FOREIGN KEY (measurement_id) REFERENCES environmental_measurements(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS measurement_replicates (
        id TEXT PRIMARY KEY,
        sample_id TEXT NOT NULL,
        parameter TEXT NOT NULL,
        site_id TEXT NOT NULL DEFAULT '',
        total_count INTEGER NOT NULL,
        valid_count INTEGER NOT NULL,
        excluded_count INTEGER NOT NULL,
        payload_json TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        UNIQUE(sample_id, parameter)
      );

      CREATE TABLE IF NOT EXISTS measurement_duplicate_reviews (
        id TEXT PRIMARY KEY,
        primary_measurement_id TEXT NOT NULL,
        suspected_duplicate_id TEXT NOT NULL,
        classification TEXT NOT NULL,
        match_score REAL NOT NULL,
        match_reason TEXT NOT NULL,
        status TEXT NOT NULL,
        resolved_by_uid TEXT,
        resolution_notes TEXT,
        payload_json TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        UNIQUE(primary_measurement_id, suspected_duplicate_id)
      );

      CREATE TABLE IF NOT EXISTS measurement_import_batches (
        id TEXT PRIMARY KEY,
        owner_uid TEXT NOT NULL,
        idempotency_key TEXT,
        filename TEXT NOT NULL,
        total_rows INTEGER NOT NULL,
        valid_rows INTEGER NOT NULL,
        rejected_rows INTEGER NOT NULL,
        duplicate_rows INTEGER NOT NULL DEFAULT 0,
        status TEXT NOT NULL,
        summary_json TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        UNIQUE(owner_uid, idempotency_key)
      );

      CREATE TABLE IF NOT EXISTS measurement_import_rows (
        id TEXT PRIMARY KEY,
        batch_id TEXT NOT NULL,
        row_number INTEGER NOT NULL,
        measurement_id TEXT,
        status TEXT NOT NULL,
        rejection_reason TEXT,
        raw_row_json TEXT NOT NULL,
        normalized_json TEXT,
        FOREIGN KEY (batch_id) REFERENCES measurement_import_batches(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS measurement_exports (
        id TEXT PRIMARY KEY,
        owner_uid TEXT NOT NULL,
        export_type TEXT NOT NULL,
        format TEXT NOT NULL,
        file_name TEXT NOT NULL,
        safe_storage_name TEXT NOT NULL,
        mime_type TEXT NOT NULL,
        size_bytes INTEGER NOT NULL,
        sha256 TEXT NOT NULL,
        record_count INTEGER NOT NULL,
        metadata_json TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS measurement_audit_events (
        id TEXT PRIMARY KEY,
        measurement_id TEXT,
        entity_type TEXT NOT NULL,
        entity_id TEXT NOT NULL,
        actor_uid TEXT NOT NULL,
        actor_display TEXT NOT NULL,
        action TEXT NOT NULL,
        detail_json TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_meas_type_time ON environmental_measurements(measurement_type, measured_at DESC);
      CREATE INDEX IF NOT EXISTS idx_meas_owner_time ON environmental_measurements(owner_uid, measured_at DESC);
      CREATE INDEX IF NOT EXISTS idx_sci_qa_meas ON measurement_qa_results(measurement_id);
      CREATE INDEX IF NOT EXISTS idx_sci_hist_meas ON measurement_validation_history(measurement_id, evaluated_at DESC);
      CREATE INDEX IF NOT EXISTS idx_sci_dup_status ON measurement_duplicate_reviews(status, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_sci_imp_owner ON measurement_import_batches(owner_uid, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_sci_exp_owner ON measurement_exports(owner_uid, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_sci_aud_entity ON measurement_audit_events(entity_type, entity_id, created_at DESC);
    `);

    this.ensureColumn('environmental_measurements', 'site_id', "TEXT NOT NULL DEFAULT ''");
    this.ensureColumn('environmental_measurements', 'sample_id', "TEXT NOT NULL DEFAULT ''");
    this.ensureColumn('environmental_measurements', 'campaign_id', "TEXT NOT NULL DEFAULT ''");
    this.ensureColumn('environmental_measurements', 'canonical_value', 'REAL');
    this.ensureColumn('environmental_measurements', 'canonical_unit', "TEXT NOT NULL DEFAULT ''");
    this.ensureColumn('environmental_measurements', 'original_value', 'REAL');
    this.ensureColumn('environmental_measurements', 'original_unit', "TEXT NOT NULL DEFAULT ''");
    this.ensureColumn('environmental_measurements', 'source_system', "TEXT NOT NULL DEFAULT 'TELEMETRY'");
    this.ensureColumn('environmental_measurements', 'updated_at', "TEXT NOT NULL DEFAULT ''");

    this.ensureColumn('calibration_records', 'parameter', "TEXT NOT NULL DEFAULT ''");
    this.ensureColumn('calibration_records', 'calibration_error_pct', 'REAL');
    this.ensureColumn('calibration_records', 'acceptance_tolerance_pct', 'REAL');

    this.db
      .prepare(
        `INSERT INTO schema_migrations (version, description, applied_at)
         VALUES ('f05_v1_science_registry', 'F05 Scientific Water Quality QA/QC, Calibration, Uncertainty & Import/Export schema', ?)
         ON CONFLICT(version) DO NOTHING`,
      )
      .run(new Date().toISOString());

    this.db.exec(`
      CREATE TABLE IF NOT EXISTS watershed_models (
        id TEXT PRIMARY KEY,
        owner_uid TEXT NOT NULL,
        owner_display TEXT NOT NULL,
        workspace_id TEXT NOT NULL DEFAULT 'default',
        name TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        study_area TEXT NOT NULL,
        crs_epsg INTEGER NOT NULL DEFAULT 4326,
        f04_analysis_run_id TEXT,
        f04_watershed_id TEXT,
        dem_dataset_id TEXT,
        f03_analysis_run_id TEXT,
        status TEXT NOT NULL DEFAULT 'DRAFT',
        calibration_status TEXT NOT NULL DEFAULT 'UNCALIBRATED',
        validation_status TEXT NOT NULL DEFAULT 'NOT_VALIDATED',
        model_version INTEGER NOT NULL DEFAULT 1,
        is_archived INTEGER NOT NULL DEFAULT 0,
        boundary_geojson_json TEXT,
        config_json TEXT NOT NULL,
        provenance_json TEXT NOT NULL,
        validation_summary_json TEXT NOT NULL DEFAULT '{}',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS drainage_networks (
        id TEXT PRIMARY KEY,
        model_id TEXT NOT NULL UNIQUE,
        origin_type TEXT NOT NULL,
        name TEXT NOT NULL,
        crs_epsg INTEGER NOT NULL DEFAULT 4326,
        is_verified INTEGER NOT NULL DEFAULT 0,
        validation_json TEXT NOT NULL DEFAULT '{}',
        metadata_json TEXT NOT NULL DEFAULT '{}',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        FOREIGN KEY (model_id) REFERENCES watershed_models(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS drainage_nodes (
        id TEXT PRIMARY KEY,
        model_id TEXT NOT NULL,
        network_id TEXT NOT NULL,
        node_code TEXT NOT NULL,
        node_type TEXT NOT NULL,
        lat REAL NOT NULL,
        lng REAL NOT NULL,
        invert_elev_m REAL NOT NULL,
        max_depth_m REAL NOT NULL,
        init_depth_m REAL NOT NULL DEFAULT 0,
        storage_area_m2 REAL,
        boundary_condition TEXT DEFAULT 'FREE',
        provenance_label TEXT NOT NULL,
        metadata_json TEXT NOT NULL DEFAULT '{}',
        UNIQUE(model_id, node_code),
        FOREIGN KEY (model_id) REFERENCES watershed_models(id) ON DELETE CASCADE,
        FOREIGN KEY (network_id) REFERENCES drainage_networks(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS drainage_conduits (
        id TEXT PRIMARY KEY,
        model_id TEXT NOT NULL,
        network_id TEXT NOT NULL,
        conduit_code TEXT NOT NULL,
        from_node_code TEXT NOT NULL,
        to_node_code TEXT NOT NULL,
        length_m REAL NOT NULL,
        shape TEXT NOT NULL DEFAULT 'CIRCULAR',
        geom1_m REAL NOT NULL DEFAULT 1.0,
        geom2_m REAL NOT NULL DEFAULT 0,
        roughness REAL NOT NULL DEFAULT 0.015,
        slope_pct REAL,
        provenance_label TEXT NOT NULL,
        metadata_json TEXT NOT NULL DEFAULT '{}',
        UNIQUE(model_id, conduit_code),
        FOREIGN KEY (model_id) REFERENCES watershed_models(id) ON DELETE CASCADE,
        FOREIGN KEY (network_id) REFERENCES drainage_networks(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS model_subcatchments (
        id TEXT PRIMARY KEY,
        model_id TEXT NOT NULL,
        subcatchment_code TEXT NOT NULL,
        outlet_node_code TEXT NOT NULL,
        area_ha REAL NOT NULL,
        impervious_pct REAL NOT NULL,
        width_m REAL NOT NULL,
        slope_pct REAL NOT NULL,
        infiltration_method TEXT NOT NULL DEFAULT 'CURVE_NUMBER',
        curve_number REAL NOT NULL DEFAULT 75,
        depression_storage_imperv_mm REAL NOT NULL DEFAULT 1.5,
        depression_storage_perv_mm REAL NOT NULL DEFAULT 4.0,
        land_cover_source TEXT NOT NULL DEFAULT 'ASSUMED_MODEL_PARAMETER',
        soil_source TEXT NOT NULL DEFAULT 'ASSUMED_MODEL_PARAMETER',
        geometry_geojson_json TEXT,
        metadata_json TEXT NOT NULL DEFAULT '{}',
        UNIQUE(model_id, subcatchment_code),
        FOREIGN KEY (model_id) REFERENCES watershed_models(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS model_input_datasets (
        id TEXT PRIMARY KEY,
        model_id TEXT NOT NULL,
        owner_uid TEXT NOT NULL,
        kind TEXT NOT NULL,
        name TEXT NOT NULL,
        data_origin_label TEXT NOT NULL,
        source_description TEXT NOT NULL,
        parameter_code TEXT,
        unit TEXT NOT NULL,
        canonical_unit TEXT NOT NULL,
        temporal_resolution_min REAL,
        timezone TEXT NOT NULL DEFAULT 'UTC',
        completeness_pct REAL NOT NULL DEFAULT 100,
        sha256 TEXT NOT NULL,
        records_json TEXT NOT NULL,
        quality_summary_json TEXT NOT NULL,
        provenance_json TEXT NOT NULL,
        created_at TEXT NOT NULL,
        FOREIGN KEY (model_id) REFERENCES watershed_models(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS model_scenarios (
        id TEXT PRIMARY KEY,
        model_id TEXT NOT NULL,
        owner_uid TEXT NOT NULL,
        name TEXT NOT NULL,
        scenario_type TEXT NOT NULL,
        parent_scenario_id TEXT,
        description TEXT NOT NULL DEFAULT '',
        rainfall_dataset_id TEXT,
        pollutant_dataset_id TEXT,
        parameter_overrides_json TEXT NOT NULL DEFAULT '{}',
        interventions_json TEXT NOT NULL DEFAULT '[]',
        hypothetical_rainfall_json TEXT,
        pollutant_config_json TEXT,
        assumptions_json TEXT NOT NULL DEFAULT '[]',
        validation_json TEXT NOT NULL DEFAULT '{}',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        FOREIGN KEY (model_id) REFERENCES watershed_models(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS model_runs (
        id TEXT PRIMARY KEY,
        model_id TEXT NOT NULL,
        scenario_id TEXT NOT NULL,
        owner_uid TEXT NOT NULL,
        owner_display TEXT NOT NULL,
        model_version INTEGER NOT NULL,
        status TEXT NOT NULL,
        engine_name TEXT NOT NULL,
        engine_version TEXT NOT NULL,
        input_checksum TEXT NOT NULL,
        random_seed INTEGER,
        cloned_from_run_id TEXT,
        config_snapshot_json TEXT NOT NULL,
        results_json TEXT,
        mass_balance_json TEXT,
        warnings_json TEXT NOT NULL DEFAULT '[]',
        limitations_json TEXT NOT NULL DEFAULT '[]',
        provenance_json TEXT NOT NULL,
        error_json TEXT,
        started_at TEXT NOT NULL,
        completed_at TEXT,
        created_at TEXT NOT NULL,
        FOREIGN KEY (model_id) REFERENCES watershed_models(id) ON DELETE CASCADE,
        FOREIGN KEY (scenario_id) REFERENCES model_scenarios(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS model_run_events (
        id TEXT PRIMARY KEY,
        run_id TEXT NOT NULL,
        stage TEXT NOT NULL,
        level TEXT NOT NULL DEFAULT 'INFO',
        message TEXT NOT NULL,
        created_at TEXT NOT NULL,
        FOREIGN KEY (run_id) REFERENCES model_runs(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS model_calibration_runs (
        id TEXT PRIMARY KEY,
        model_id TEXT NOT NULL,
        scenario_id TEXT NOT NULL,
        owner_uid TEXT NOT NULL,
        observation_dataset_id TEXT NOT NULL,
        target_variable TEXT NOT NULL,
        calibrated_parameters_json TEXT NOT NULL,
        initial_parameters_json TEXT NOT NULL,
        optimized_parameters_json TEXT NOT NULL,
        iterations_json TEXT NOT NULL,
        metrics_json TEXT NOT NULL,
        calibration_period_json TEXT NOT NULL,
        status TEXT NOT NULL,
        limitations_json TEXT NOT NULL,
        created_at TEXT NOT NULL,
        FOREIGN KEY (model_id) REFERENCES watershed_models(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS model_validation_results (
        id TEXT PRIMARY KEY,
        model_id TEXT NOT NULL,
        scenario_id TEXT NOT NULL,
        calibration_run_id TEXT,
        owner_uid TEXT NOT NULL,
        observation_dataset_id TEXT NOT NULL,
        calibration_period_json TEXT,
        validation_period_json TEXT NOT NULL,
        is_disjoint_from_calibration INTEGER NOT NULL DEFAULT 0,
        metrics_json TEXT NOT NULL,
        status TEXT NOT NULL,
        limitations_json TEXT NOT NULL,
        created_at TEXT NOT NULL,
        FOREIGN KEY (model_id) REFERENCES watershed_models(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS model_comparisons (
        id TEXT PRIMARY KEY,
        model_id TEXT NOT NULL,
        owner_uid TEXT NOT NULL,
        title TEXT NOT NULL,
        baseline_run_id TEXT NOT NULL,
        compared_run_ids_json TEXT NOT NULL,
        comparison_json TEXT NOT NULL,
        created_at TEXT NOT NULL,
        FOREIGN KEY (model_id) REFERENCES watershed_models(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS model_output_artifacts (
        id TEXT PRIMARY KEY,
        model_id TEXT NOT NULL,
        run_id TEXT,
        owner_uid TEXT NOT NULL,
        kind TEXT NOT NULL,
        format TEXT NOT NULL,
        file_name TEXT NOT NULL,
        safe_storage_name TEXT NOT NULL,
        mime_type TEXT NOT NULL,
        size_bytes INTEGER NOT NULL,
        sha256 TEXT NOT NULL,
        metadata_json TEXT NOT NULL DEFAULT '{}',
        created_at TEXT NOT NULL,
        FOREIGN KEY (model_id) REFERENCES watershed_models(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS model_audit_events (
        id TEXT PRIMARY KEY,
        model_id TEXT,
        run_id TEXT,
        actor_uid TEXT NOT NULL,
        actor_display TEXT NOT NULL,
        action TEXT NOT NULL,
        detail_json TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_dt_models_owner ON watershed_models(owner_uid, updated_at DESC);
      CREATE INDEX IF NOT EXISTS idx_dt_inputs_model ON model_input_datasets(model_id, kind);
      CREATE INDEX IF NOT EXISTS idx_dt_scenarios_model ON model_scenarios(model_id, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_dt_runs_model ON model_runs(model_id, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_dt_runs_owner ON model_runs(owner_uid, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_dt_run_events ON model_run_events(run_id, created_at ASC);
      CREATE INDEX IF NOT EXISTS idx_dt_artifacts_model ON model_output_artifacts(model_id, created_at DESC);
    `);

    this.db
      .prepare(
        `INSERT INTO schema_migrations (version, description, applied_at)
         VALUES ('f06_v1_digital_twin', 'F06 Environmental Digital Twin & Pollution Scenario Simulator schema', ?)
         ON CONFLICT(version) DO NOTHING`,
      )
      .run(new Date().toISOString());

    this.db.exec(`
      CREATE TABLE IF NOT EXISTS interventions (
        id TEXT PRIMARY KEY,
        owner_uid TEXT NOT NULL,
        owner_display TEXT NOT NULL,
        workspace_id TEXT NOT NULL DEFAULT 'default',
        title TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        intervention_type TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'DRAFT',
        implementation_start_at TEXT,
        implementation_end_at TEXT,
        location_label TEXT NOT NULL DEFAULT '',
        lat REAL,
        lng REAL,
        crs_epsg INTEGER NOT NULL DEFAULT 4326,
        boundary_geojson_json TEXT,
        f04_watershed_id TEXT,
        f04_analysis_run_id TEXT,
        f03_analysis_run_id TEXT,
        target_parameters_json TEXT NOT NULL DEFAULT '[]',
        expected_outcomes_json TEXT NOT NULL DEFAULT '[]',
        evidence_metadata_json TEXT NOT NULL DEFAULT '{}',
        version INTEGER NOT NULL DEFAULT 1,
        is_archived INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS intervention_evidence (
        id TEXT PRIMARY KEY,
        intervention_id TEXT NOT NULL,
        owner_uid TEXT NOT NULL,
        evidence_type TEXT NOT NULL,
        title TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        source_ref TEXT,
        captured_at TEXT,
        sha256 TEXT,
        metadata_json TEXT NOT NULL DEFAULT '{}',
        created_at TEXT NOT NULL,
        FOREIGN KEY (intervention_id) REFERENCES interventions(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS impact_sites (
        id TEXT PRIMARY KEY,
        owner_uid TEXT NOT NULL,
        workspace_id TEXT NOT NULL DEFAULT 'default',
        site_code TEXT NOT NULL,
        name TEXT NOT NULL,
        role_hint TEXT NOT NULL DEFAULT 'UNASSIGNED',
        lat REAL,
        lng REAL,
        crs_epsg INTEGER NOT NULL DEFAULT 4326,
        watershed_id TEXT,
        f04_connectivity_id TEXT,
        hydrological_position TEXT NOT NULL DEFAULT 'UNKNOWN',
        baseline_characteristics_json TEXT NOT NULL DEFAULT '{}',
        land_cover_summary TEXT NOT NULL DEFAULT '',
        notes TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        UNIQUE(owner_uid, site_code)
      );

      CREATE TABLE IF NOT EXISTS impact_observation_datasets (
        id TEXT PRIMARY KEY,
        owner_uid TEXT NOT NULL,
        workspace_id TEXT NOT NULL DEFAULT 'default',
        name TEXT NOT NULL,
        source_type TEXT NOT NULL,
        data_origin_label TEXT NOT NULL,
        is_synthetic_test_data INTEGER NOT NULL DEFAULT 0,
        parameter_code TEXT NOT NULL,
        original_unit TEXT NOT NULL,
        canonical_unit TEXT NOT NULL,
        record_count INTEGER NOT NULL DEFAULT 0,
        sha256 TEXT NOT NULL,
        records_json TEXT NOT NULL,
        metadata_json TEXT NOT NULL DEFAULT '{}',
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS impact_evaluations (
        id TEXT PRIMARY KEY,
        intervention_id TEXT NOT NULL,
        owner_uid TEXT NOT NULL,
        owner_display TEXT NOT NULL,
        workspace_id TEXT NOT NULL DEFAULT 'default',
        title TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        parameter_code TEXT NOT NULL,
        canonical_unit TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'DRAFT',
        version INTEGER NOT NULL DEFAULT 1,
        parent_evaluation_id TEXT,
        study_design_json TEXT NOT NULL,
        model_config_json TEXT NOT NULL,
        data_origin_summary TEXT NOT NULL DEFAULT 'UNKNOWN',
        is_synthetic_test_data INTEGER NOT NULL DEFAULT 0,
        input_snapshot_sha256 TEXT NOT NULL DEFAULT '',
        input_snapshot_json TEXT NOT NULL DEFAULT '{}',
        random_seed INTEGER NOT NULL DEFAULT 42,
        engine_name TEXT NOT NULL DEFAULT 'ecosphere-baci-python',
        engine_version TEXT NOT NULL DEFAULT '1.0.0',
        f04_connectivity_id TEXT,
        f03_analysis_run_id TEXT,
        latest_result_id TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        FOREIGN KEY (intervention_id) REFERENCES interventions(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS impact_site_assignments (
        id TEXT PRIMARY KEY,
        evaluation_id TEXT NOT NULL,
        site_id TEXT NOT NULL,
        site_group TEXT NOT NULL,
        is_paired INTEGER NOT NULL DEFAULT 0,
        pair_group_key TEXT,
        comparability_score REAL,
        comparability_notes_json TEXT NOT NULL DEFAULT '{}',
        spillover_risk TEXT NOT NULL DEFAULT 'UNKNOWN',
        f04_relationship TEXT NOT NULL DEFAULT 'UNASSESSED',
        created_at TEXT NOT NULL,
        UNIQUE(evaluation_id, site_id),
        FOREIGN KEY (evaluation_id) REFERENCES impact_evaluations(id) ON DELETE CASCADE,
        FOREIGN KEY (site_id) REFERENCES impact_sites(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS impact_study_periods (
        id TEXT PRIMARY KEY,
        evaluation_id TEXT NOT NULL,
        period_role TEXT NOT NULL,
        label TEXT NOT NULL,
        start_at TEXT NOT NULL,
        end_at TEXT NOT NULL,
        timezone TEXT NOT NULL DEFAULT 'UTC',
        season_tag TEXT NOT NULL DEFAULT '',
        is_excluded INTEGER NOT NULL DEFAULT 0,
        exclusion_reason TEXT,
        created_at TEXT NOT NULL,
        FOREIGN KEY (evaluation_id) REFERENCES impact_evaluations(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS impact_observation_selections (
        id TEXT PRIMARY KEY,
        evaluation_id TEXT NOT NULL,
        result_id TEXT,
        source_table TEXT NOT NULL,
        source_record_id TEXT NOT NULL,
        site_id TEXT NOT NULL,
        site_group TEXT NOT NULL,
        period_role TEXT NOT NULL,
        measured_at_utc TEXT NOT NULL,
        original_value REAL,
        original_unit TEXT,
        canonical_value REAL,
        canonical_unit TEXT,
        uncertainty_sd REAL,
        qa_status TEXT NOT NULL DEFAULT 'UNKNOWN',
        calibration_status TEXT NOT NULL DEFAULT 'UNKNOWN',
        is_synthetic_test_data INTEGER NOT NULL DEFAULT 0,
        status TEXT NOT NULL,
        exclusion_reason TEXT,
        flags_json TEXT NOT NULL DEFAULT '[]',
        created_at TEXT NOT NULL,
        FOREIGN KEY (evaluation_id) REFERENCES impact_evaluations(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS impact_exclusions (
        id TEXT PRIMARY KEY,
        evaluation_id TEXT NOT NULL,
        target_type TEXT NOT NULL,
        target_id TEXT NOT NULL,
        reason_code TEXT NOT NULL,
        reason_detail TEXT NOT NULL,
        recorded_by_uid TEXT NOT NULL,
        created_at TEXT NOT NULL,
        FOREIGN KEY (evaluation_id) REFERENCES impact_evaluations(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS impact_evaluation_results (
        id TEXT PRIMARY KEY,
        evaluation_id TEXT NOT NULL,
        version INTEGER NOT NULL,
        input_snapshot_sha256 TEXT NOT NULL,
        baci_estimate REAL,
        baci_standard_error REAL,
        ci_lower_95 REAL,
        ci_upper_95 REAL,
        test_statistic REAL,
        degrees_of_freedom REAL,
        p_value REAL,
        relative_change_pct REAL,
        primary_model_type TEXT NOT NULL,
        ecological_direction TEXT NOT NULL,
        interpretation_category TEXT NOT NULL,
        interpretation_summary TEXT NOT NULL,
        causal_qualification TEXT NOT NULL,
        group_summaries_json TEXT NOT NULL,
        models_json TEXT NOT NULL,
        diagnostics_json TEXT NOT NULL,
        time_series_json TEXT NOT NULL,
        warnings_json TEXT NOT NULL DEFAULT '[]',
        limitations_json TEXT NOT NULL DEFAULT '[]',
        provenance_json TEXT NOT NULL,
        created_at TEXT NOT NULL,
        FOREIGN KEY (evaluation_id) REFERENCES impact_evaluations(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS impact_statistical_models (
        id TEXT PRIMARY KEY,
        evaluation_id TEXT NOT NULL,
        result_id TEXT NOT NULL,
        model_type TEXT NOT NULL,
        is_primary INTEGER NOT NULL DEFAULT 0,
        status TEXT NOT NULL,
        estimate REAL,
        standard_error REAL,
        ci_lower_95 REAL,
        ci_upper_95 REAL,
        test_statistic REAL,
        p_value REAL,
        details_json TEXT NOT NULL,
        created_at TEXT NOT NULL,
        FOREIGN KEY (evaluation_id) REFERENCES impact_evaluations(id) ON DELETE CASCADE,
        FOREIGN KEY (result_id) REFERENCES impact_evaluation_results(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS impact_assumption_assessments (
        id TEXT PRIMARY KEY,
        evaluation_id TEXT NOT NULL,
        result_id TEXT,
        assumption_code TEXT NOT NULL,
        title TEXT NOT NULL,
        status TEXT NOT NULL,
        evidence_summary TEXT NOT NULL,
        metrics_json TEXT NOT NULL DEFAULT '{}',
        limitations_json TEXT NOT NULL DEFAULT '[]',
        assessed_by TEXT NOT NULL,
        created_at TEXT NOT NULL,
        FOREIGN KEY (evaluation_id) REFERENCES impact_evaluations(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS impact_sensitivity_runs (
        id TEXT PRIMARY KEY,
        evaluation_id TEXT NOT NULL,
        owner_uid TEXT NOT NULL,
        scenario_label TEXT NOT NULL,
        scenario_type TEXT NOT NULL,
        config_json TEXT NOT NULL,
        estimate REAL,
        standard_error REAL,
        ci_lower_95 REAL,
        ci_upper_95 REAL,
        p_value REAL,
        delta_from_primary REAL,
        direction_consistent INTEGER,
        included_n INTEGER NOT NULL DEFAULT 0,
        status TEXT NOT NULL,
        details_json TEXT NOT NULL,
        created_at TEXT NOT NULL,
        FOREIGN KEY (evaluation_id) REFERENCES impact_evaluations(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS impact_evaluation_history (
        id TEXT PRIMARY KEY,
        evaluation_id TEXT NOT NULL,
        version INTEGER NOT NULL,
        event_type TEXT NOT NULL,
        actor_uid TEXT NOT NULL,
        actor_display TEXT NOT NULL,
        summary TEXT NOT NULL,
        snapshot_sha256 TEXT NOT NULL DEFAULT '',
        result_id TEXT,
        metadata_json TEXT NOT NULL DEFAULT '{}',
        created_at TEXT NOT NULL,
        FOREIGN KEY (evaluation_id) REFERENCES impact_evaluations(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS impact_report_artifacts (
        id TEXT PRIMARY KEY,
        evaluation_id TEXT NOT NULL,
        result_id TEXT,
        owner_uid TEXT NOT NULL,
        format TEXT NOT NULL,
        file_name TEXT NOT NULL,
        safe_storage_name TEXT NOT NULL,
        mime_type TEXT NOT NULL,
        size_bytes INTEGER NOT NULL,
        sha256 TEXT NOT NULL,
        metadata_json TEXT NOT NULL DEFAULT '{}',
        created_at TEXT NOT NULL,
        FOREIGN KEY (evaluation_id) REFERENCES impact_evaluations(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS impact_audit_events (
        id TEXT PRIMARY KEY,
        evaluation_id TEXT,
        intervention_id TEXT,
        actor_uid TEXT NOT NULL,
        actor_display TEXT NOT NULL,
        action TEXT NOT NULL,
        detail_json TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_f07_interventions_owner ON interventions(owner_uid, updated_at DESC);
      CREATE INDEX IF NOT EXISTS idx_f07_sites_owner ON impact_sites(owner_uid, site_code);
      CREATE INDEX IF NOT EXISTS idx_f07_evals_owner ON impact_evaluations(owner_uid, updated_at DESC);
      CREATE INDEX IF NOT EXISTS idx_f07_evals_intervention ON impact_evaluations(intervention_id, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_f07_obs_sel_eval ON impact_observation_selections(evaluation_id, status);
      CREATE INDEX IF NOT EXISTS idx_f07_results_eval ON impact_evaluation_results(evaluation_id, version DESC);
      CREATE INDEX IF NOT EXISTS idx_f07_assump_eval ON impact_assumption_assessments(evaluation_id, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_f07_sens_eval ON impact_sensitivity_runs(evaluation_id, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_f07_hist_eval ON impact_evaluation_history(evaluation_id, version DESC);
      CREATE INDEX IF NOT EXISTS idx_f07_artifacts_eval ON impact_report_artifacts(evaluation_id, created_at DESC);
    `);

    this.db
      .prepare(
        `INSERT INTO schema_migrations (version, description, applied_at)
         VALUES ('f07_v1_baci_impact', 'F07 Before-After-Control-Impact (BACI) Evaluation Framework schema', ?)
         ON CONFLICT(version) DO NOTHING`,
      )
      .run(new Date().toISOString());

    // ------------------------------------------------------------------------
    // Migration 007: F08 Tamper-Evident Environmental Evidence Ledger
    // ------------------------------------------------------------------------
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS evidence_ledger (
        id TEXT PRIMARY KEY,
        sequence_number INTEGER NOT NULL UNIQUE CHECK(sequence_number >= 1),
        idempotency_key TEXT UNIQUE,
        event_type TEXT NOT NULL,
        source_type TEXT NOT NULL,
        source_record_id TEXT NOT NULL,
        actor_id TEXT NOT NULL,
        actor_role TEXT NOT NULL,
        occurred_at TEXT,
        recorded_at TEXT NOT NULL,
        schema_version TEXT NOT NULL,
        canonicalization_version TEXT NOT NULL,
        canonical_payload TEXT NOT NULL,
        payload_hash TEXT NOT NULL,
        previous_hash TEXT NOT NULL,
        current_hash TEXT NOT NULL,
        metadata_json TEXT NOT NULL DEFAULT '{}',
        supersedes_event_id TEXT
      );

      CREATE INDEX IF NOT EXISTS idx_f08_ledger_seq ON evidence_ledger(sequence_number ASC);
      CREATE INDEX IF NOT EXISTS idx_f08_ledger_source ON evidence_ledger(source_type, source_record_id, sequence_number ASC);
      CREATE INDEX IF NOT EXISTS idx_f08_ledger_event_type ON evidence_ledger(event_type, recorded_at DESC);
      CREATE INDEX IF NOT EXISTS idx_f08_ledger_actor ON evidence_ledger(actor_id, recorded_at DESC);
      CREATE INDEX IF NOT EXISTS idx_f08_ledger_recorded ON evidence_ledger(recorded_at DESC);
      CREATE INDEX IF NOT EXISTS idx_f08_ledger_hash ON evidence_ledger(current_hash);

      CREATE TRIGGER IF NOT EXISTS trg_evidence_ledger_no_update
      BEFORE UPDATE ON evidence_ledger
      BEGIN
        SELECT RAISE(ABORT, 'evidence_ledger is append-only: UPDATE is forbidden');
      END;

      CREATE TRIGGER IF NOT EXISTS trg_evidence_ledger_no_delete
      BEFORE DELETE ON evidence_ledger
      BEGIN
        SELECT RAISE(ABORT, 'evidence_ledger is append-only: DELETE is forbidden');
      END;

      CREATE TABLE IF NOT EXISTS evidence_ledger_outbox (
        id TEXT PRIMARY KEY,
        idempotency_key TEXT NOT NULL UNIQUE,
        event_type TEXT NOT NULL,
        source_type TEXT NOT NULL,
        source_record_id TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        actor_id TEXT NOT NULL,
        actor_role TEXT NOT NULL,
        occurred_at TEXT,
        metadata_json TEXT NOT NULL DEFAULT '{}',
        supersedes_event_id TEXT,
        status TEXT NOT NULL DEFAULT 'PENDING',
        attempts INTEGER NOT NULL DEFAULT 0,
        last_error TEXT,
        committed_event_id TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_f08_outbox_status ON evidence_ledger_outbox(status, updated_at ASC);

      CREATE TABLE IF NOT EXISTS evidence_ledger_checkpoints (
        id TEXT PRIMARY KEY,
        ledger_id TEXT NOT NULL,
        highest_sequence_number INTEGER NOT NULL,
        latest_event_id TEXT,
        latest_event_hash TEXT NOT NULL,
        event_count INTEGER NOT NULL,
        checkpoint_schema_version TEXT NOT NULL,
        verification_status TEXT NOT NULL,
        signature_status TEXT NOT NULL,
        signature_algorithm TEXT,
        signature_b64 TEXT,
        public_key_fingerprint TEXT,
        storage_file TEXT,
        created_by_uid TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_f08_checkpoints_seq ON evidence_ledger_checkpoints(highest_sequence_number DESC, created_at DESC);

      CREATE TRIGGER IF NOT EXISTS trg_evidence_ledger_checkpoints_no_update
      BEFORE UPDATE ON evidence_ledger_checkpoints
      BEGIN
        SELECT RAISE(ABORT, 'evidence_ledger_checkpoints is append-only: UPDATE is forbidden');
      END;

      CREATE TRIGGER IF NOT EXISTS trg_evidence_ledger_checkpoints_no_delete
      BEFORE DELETE ON evidence_ledger_checkpoints
      BEGIN
        SELECT RAISE(ABORT, 'evidence_ledger_checkpoints is append-only: DELETE is forbidden');
      END;

      CREATE TABLE IF NOT EXISTS evidence_ledger_verifications (
        id TEXT PRIMARY KEY,
        mode TEXT NOT NULL,
        status TEXT NOT NULL,
        first_invalid_sequence INTEGER,
        affected_event_id TEXT,
        expected_hash TEXT,
        actual_hash TEXT,
        failure_category TEXT,
        total_examined INTEGER NOT NULL,
        valid_count INTEGER NOT NULL,
        invalid_count INTEGER NOT NULL,
        unsupported_count INTEGER NOT NULL,
        range_start INTEGER,
        range_end INTEGER,
        source_type TEXT,
        source_record_id TEXT,
        checkpoint_id TEXT,
        summary_message TEXT NOT NULL,
        result_json TEXT NOT NULL,
        triggered_by_uid TEXT NOT NULL,
        verified_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_f08_verifications_at ON evidence_ledger_verifications(verified_at DESC);

      CREATE TABLE IF NOT EXISTS evidence_ledger_backups (
        id TEXT PRIMARY KEY,
        snapshot_dir TEXT NOT NULL,
        sqlite_path TEXT NOT NULL,
        sqlite_sha256 TEXT NOT NULL,
        size_bytes INTEGER NOT NULL,
        highest_sequence_number INTEGER NOT NULL,
        latest_event_hash TEXT NOT NULL,
        sqlite_integrity_ok INTEGER NOT NULL,
        ledger_verification_status TEXT NOT NULL,
        external_retention_note TEXT NOT NULL,
        created_by_uid TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS evidence_ledger_security_events (
        id TEXT PRIMARY KEY,
        actor_uid TEXT NOT NULL,
        actor_role TEXT NOT NULL,
        event_category TEXT NOT NULL,
        action TEXT NOT NULL,
        outcome TEXT NOT NULL,
        target_type TEXT,
        target_id TEXT,
        detail_json TEXT NOT NULL DEFAULT '{}',
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_f08_sec_events_at ON evidence_ledger_security_events(created_at DESC);

      CREATE TABLE IF NOT EXISTS evidence_ledger_exports (
        id TEXT PRIMARY KEY,
        format TEXT NOT NULL,
        file_name TEXT NOT NULL,
        safe_storage_name TEXT NOT NULL,
        mime_type TEXT NOT NULL,
        size_bytes INTEGER NOT NULL,
        sha256 TEXT NOT NULL,
        is_complete_ledger INTEGER NOT NULL,
        event_count INTEGER NOT NULL,
        range_start INTEGER,
        range_end INTEGER,
        checkpoint_id TEXT,
        created_by_uid TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
    `);

    this.db
      .prepare(
        `INSERT INTO schema_migrations (version, description, applied_at)
         VALUES ('007_f08_v1_evidence_ledger', 'F08 Tamper-Evident Environmental Evidence Ledger (append-only SHA-256 chain, outbox, checkpoints, backups, security events)', ?)
         ON CONFLICT(version) DO NOTHING`,
      )
      .run(new Date().toISOString());

    // Feature 09: Soil Health Monitoring schema (sites, depth-indexed samples, configured ranges, lab CSV import batches)
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS soil_sites (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        region TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        lat REAL NOT NULL,
        lng REAL NOT NULL,
        precision_m INTEGER NOT NULL DEFAULT 50,
        elevation_m REAL,
        land_use TEXT NOT NULL DEFAULT '',
        soil_texture TEXT NOT NULL DEFAULT '',
        privacy_mode TEXT NOT NULL DEFAULT 'public_approximate' CHECK (privacy_mode IN ('public_approximate', 'restricted_organization')),
        linked_device_id TEXT,
        owner_uid TEXT NOT NULL,
        is_active INTEGER NOT NULL DEFAULT 1,
        is_demo INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_soil_sites_region ON soil_sites(region, is_active);
      CREATE INDEX IF NOT EXISTS idx_soil_sites_owner ON soil_sites(owner_uid);

      CREATE TABLE IF NOT EXISTS soil_import_batches (
        id TEXT PRIMARY KEY,
        site_id TEXT NOT NULL REFERENCES soil_sites(id) ON DELETE CASCADE,
        provider_name TEXT NOT NULL,
        file_name TEXT NOT NULL,
        sha256 TEXT NOT NULL,
        row_count INTEGER NOT NULL,
        accepted_count INTEGER NOT NULL,
        rejected_count INTEGER NOT NULL,
        errors_json TEXT NOT NULL DEFAULT '[]',
        imported_by_uid TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_soil_import_batches_site ON soil_import_batches(site_id, created_at DESC);

      CREATE TABLE IF NOT EXISTS soil_samples (
        id TEXT PRIMARY KEY,
        site_id TEXT NOT NULL REFERENCES soil_sites(id) ON DELETE CASCADE,
        sampled_at TEXT NOT NULL,
        depth_cm REAL NOT NULL CHECK (depth_cm >= 0 AND depth_cm <= 500),
        depth_label TEXT NOT NULL,
        parameter TEXT NOT NULL CHECK (parameter IN ('moisture', 'ph', 'temperature', 'ec', 'nitrogen', 'phosphorus', 'potassium', 'organic_carbon')),
        value REAL NOT NULL,
        unit TEXT NOT NULL,
        moisture_basis TEXT CHECK (moisture_basis IS NULL OR moisture_basis IN ('VOLUMETRIC', 'GRAVIMETRIC')),
        method TEXT NOT NULL,
        extract_method TEXT NOT NULL DEFAULT '',
        instrument_or_lab TEXT NOT NULL DEFAULT '',
        data_origin TEXT NOT NULL DEFAULT 'MEASURED' CHECK (data_origin IN ('MEASURED', 'IMPORTED', 'SIMULATED', 'DEMO')),
        provider_name TEXT NOT NULL DEFAULT '',
        quality_status TEXT NOT NULL DEFAULT 'NOT_ASSESSED' CHECK (quality_status IN ('NOT_ASSESSED', 'VALIDATED', 'SUSPECT', 'INVALID', 'POOR')),
        quality_flags_json TEXT NOT NULL DEFAULT '[]',
        note TEXT NOT NULL DEFAULT '',
        attachment_name TEXT,
        attachment_mime TEXT,
        attachment_size_bytes INTEGER,
        attachment_sha256 TEXT,
        attachment_storage_name TEXT,
        import_batch_id TEXT REFERENCES soil_import_batches(id) ON DELETE SET NULL,
        idempotency_key TEXT UNIQUE,
        supersedes_sample_id TEXT REFERENCES soil_samples(id) ON DELETE SET NULL,
        recorded_by_uid TEXT NOT NULL,
        recorded_by_role TEXT NOT NULL,
        is_demo INTEGER NOT NULL DEFAULT 0,
        is_simulated INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_soil_samples_site_param ON soil_samples(site_id, parameter, depth_cm, sampled_at DESC);
      CREATE INDEX IF NOT EXISTS idx_soil_samples_site_time ON soil_samples(site_id, sampled_at DESC);
      CREATE INDEX IF NOT EXISTS idx_soil_samples_batch ON soil_samples(import_batch_id);

      CREATE TABLE IF NOT EXISTS soil_parameter_ranges (
        id TEXT PRIMARY KEY,
        site_id TEXT REFERENCES soil_sites(id) ON DELETE CASCADE,
        parameter TEXT NOT NULL CHECK (parameter IN ('moisture', 'ph', 'temperature', 'ec', 'nitrogen', 'phosphorus', 'potassium', 'organic_carbon')),
        unit TEXT NOT NULL,
        moisture_basis TEXT CHECK (moisture_basis IS NULL OR moisture_basis IN ('VOLUMETRIC', 'GRAVIMETRIC')),
        depth_cm REAL,
        min_value REAL NOT NULL,
        max_value REAL NOT NULL,
        reference_standard TEXT NOT NULL DEFAULT '',
        configured_by_uid TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        CHECK (max_value >= min_value)
      );
      CREATE INDEX IF NOT EXISTS idx_soil_ranges_site_param ON soil_parameter_ranges(site_id, parameter);
    `);

    this.db
      .prepare(
        `INSERT INTO schema_migrations (version, description, applied_at)
         VALUES ('008_f09_v1_soil_health', 'F09 Soil Health Monitoring (sites, depth-indexed samples, methods, quality, configured ranges, lab CSV import batches)', ?)
         ON CONFLICT(version) DO NOTHING`,
      )
      .run(new Date().toISOString());

    // Migration 009: F10 IoT Multi-Sensor Integration (stations, lifecycle history, mode/retirement columns)
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS monitoring_stations (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        code TEXT NOT NULL UNIQUE,
        region TEXT NOT NULL,
        lat REAL NOT NULL CHECK (lat >= -90 AND lat <= 90),
        lng REAL NOT NULL CHECK (lng >= -180 AND lng <= 180),
        precision_m REAL NOT NULL DEFAULT 250 CHECK (precision_m >= 0),
        privacy_mode TEXT NOT NULL DEFAULT 'public_approximate' CHECK (privacy_mode IN ('public_exact', 'public_approximate', 'restricted_organization')),
        organization TEXT NOT NULL DEFAULT 'Community Monitoring Network',
        description TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'MAINTENANCE', 'RETIRED')),
        created_by_uid TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_monitoring_stations_region_status ON monitoring_stations(region, status);

      CREATE TABLE IF NOT EXISTS device_lifecycle_events (
        id TEXT PRIMARY KEY,
        device_id TEXT NOT NULL,
        event_type TEXT NOT NULL CHECK (event_type IN ('REGISTERED', 'CONFIG_UPDATED', 'MAINTENANCE', 'CALIBRATION', 'TOKEN_ROTATED', 'DISABLED', 'RETIRED', 'STATION_LINKED')),
        actor_uid TEXT NOT NULL,
        actor_display TEXT NOT NULL,
        summary TEXT NOT NULL,
        details_json TEXT NOT NULL DEFAULT '{}',
        occurred_at TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_device_lifecycle_device_time ON device_lifecycle_events(device_id, occurred_at DESC);
    `);

    this.ensureColumn('environmental_devices', 'mode', "TEXT NOT NULL DEFAULT 'PHYSICAL'");
    this.ensureColumn('environmental_devices', 'station_id', 'TEXT');
    this.ensureColumn('environmental_devices', 'retired_at', 'TEXT');

    this.db
      .prepare(
        `INSERT INTO schema_migrations (version, description, applied_at)
         VALUES ('009_f10_v1_iot_stations_history', 'F10 IoT Multi-Sensor Integration (stations registry, device lifecycle/config/maintenance history, mode & retirement tracking)', ?)
         ON CONFLICT(version) DO NOTHING`,
      )
      .run(new Date().toISOString());

    // Migration 010: F11 Comparison & Reference-Site Data Intelligence Engine
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS comparison_groups (
        id TEXT PRIMARY KEY,
        owner_uid TEXT NOT NULL,
        owner_display TEXT NOT NULL,
        name TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        study_ref TEXT NOT NULL DEFAULT '',
        intervention_id TEXT,
        objective TEXT NOT NULL DEFAULT '',
        parameter_code TEXT NOT NULL,
        canonical_unit TEXT NOT NULL DEFAULT '',
        before_start TEXT NOT NULL,
        before_end TEXT NOT NULL,
        after_start TEXT NOT NULL,
        after_end TEXT NOT NULL,
        timezone TEXT NOT NULL DEFAULT 'UTC',
        f04_connectivity_id TEXT,
        inclusion_criteria_json TEXT NOT NULL DEFAULT '{}',
        thresholds_json TEXT NOT NULL DEFAULT '{}',
        weights_json TEXT NOT NULL DEFAULT '{}',
        status TEXT NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'IN_REVIEW', 'APPROVED', 'REJECTED', 'CHANGES_REQUESTED', 'ARCHIVED')),
        version INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_cmp_groups_owner_status ON comparison_groups(owner_uid, status, updated_at DESC);
      CREATE INDEX IF NOT EXISTS idx_cmp_groups_intervention ON comparison_groups(intervention_id);

      CREATE TABLE IF NOT EXISTS comparison_group_sites (
        id TEXT PRIMARY KEY,
        group_id TEXT NOT NULL REFERENCES comparison_groups(id) ON DELETE CASCADE,
        site_id TEXT NOT NULL,
        source_entity TEXT NOT NULL CHECK (source_entity IN ('impact_sites', 'monitoring_stations', 'environmental_devices', 'soil_sites')),
        site_name TEXT NOT NULL,
        site_role TEXT NOT NULL CHECK (site_role IN ('TREATMENT', 'CANDIDATE_COMPARISON', 'APPROVED_COMPARISON', 'REJECTED_COMPARISON')),
        added_by_uid TEXT NOT NULL,
        notes TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        UNIQUE(group_id, site_id)
      );
      CREATE INDEX IF NOT EXISTS idx_cmp_group_sites_group ON comparison_group_sites(group_id, site_role);

      CREATE TABLE IF NOT EXISTS comparison_assessments (
        id TEXT PRIMARY KEY,
        group_id TEXT NOT NULL REFERENCES comparison_groups(id) ON DELETE CASCADE,
        site_id TEXT NOT NULL,
        treatment_site_id TEXT,
        assessment_version INTEGER NOT NULL DEFAULT 1,
        scoring_model_version TEXT NOT NULL,
        aggregate_score REAL,
        effective_weight_sum REAL NOT NULL DEFAULT 0,
        eligibility_status TEXT NOT NULL CHECK (eligibility_status IN ('ELIGIBLE', 'PROVISIONALLY_ELIGIBLE', 'REQUIRES_REVIEW', 'INSUFFICIENT_DATA', 'INELIGIBLE', 'ASSESSMENT_UNAVAILABLE')),
        baseline_evidence_status TEXT NOT NULL CHECK (baseline_evidence_status IN ('EVALUATED', 'INSUFFICIENT_BASELINE_EVIDENCE')),
        disqualifiers_json TEXT NOT NULL DEFAULT '[]',
        dimensions_json TEXT NOT NULL DEFAULT '[]',
        thresholds_json TEXT NOT NULL DEFAULT '{}',
        weights_json TEXT NOT NULL DEFAULT '{}',
        warnings_json TEXT NOT NULL DEFAULT '[]',
        missing_info_json TEXT NOT NULL DEFAULT '[]',
        assessed_by_uid TEXT NOT NULL,
        assessed_at TEXT NOT NULL,
        is_current INTEGER NOT NULL DEFAULT 1
      );
      CREATE INDEX IF NOT EXISTS idx_cmp_assessments_group_site ON comparison_assessments(group_id, site_id, is_current DESC, assessment_version DESC);

      CREATE TABLE IF NOT EXISTS comparison_datasets (
        id TEXT PRIMARY KEY,
        group_id TEXT NOT NULL REFERENCES comparison_groups(id) ON DELETE CASCADE,
        version INTEGER NOT NULL DEFAULT 1,
        name TEXT NOT NULL,
        parameter_code TEXT NOT NULL,
        canonical_unit TEXT NOT NULL,
        before_start TEXT NOT NULL,
        before_end TEXT NOT NULL,
        after_start TEXT NOT NULL,
        after_end TEXT NOT NULL,
        treatment_site_ids_json TEXT NOT NULL DEFAULT '[]',
        comparison_site_ids_json TEXT NOT NULL DEFAULT '[]',
        source_assessment_ids_json TEXT NOT NULL DEFAULT '[]',
        applied_filters_json TEXT NOT NULL DEFAULT '{}',
        coverage_summary_json TEXT NOT NULL DEFAULT '{}',
        quality_status TEXT NOT NULL CHECK (quality_status IN ('VERIFIED', 'WARNINGS_PRESENT', 'INCOMPLETE', 'INELIGIBLE')),
        status TEXT NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'IN_REVIEW', 'APPROVED', 'REJECTED', 'CHANGES_REQUESTED', 'SUPERSEDED')),
        sha256 TEXT NOT NULL,
        included_refs_json TEXT NOT NULL DEFAULT '[]',
        excluded_refs_json TEXT NOT NULL DEFAULT '[]',
        provenance_json TEXT NOT NULL DEFAULT '{}',
        f07_handoff_status TEXT NOT NULL DEFAULT 'NOT_SENT' CHECK (f07_handoff_status IN ('NOT_SENT', 'READY', 'HANDED_OFF', 'BLOCKED')),
        f07_dataset_id TEXT,
        f07_evaluation_id TEXT,
        f07_handed_off_at TEXT,
        reviewed_by_uid TEXT,
        reviewed_at TEXT,
        review_reason TEXT,
        created_by_uid TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        UNIQUE(group_id, version)
      );
      CREATE INDEX IF NOT EXISTS idx_cmp_datasets_group_status ON comparison_datasets(group_id, status, version DESC);

      CREATE TABLE IF NOT EXISTS comparison_reviews (
        id TEXT PRIMARY KEY,
        group_id TEXT NOT NULL REFERENCES comparison_groups(id) ON DELETE CASCADE,
        dataset_id TEXT,
        action TEXT NOT NULL CHECK (action IN ('SUBMIT_REVIEW', 'APPROVE', 'REJECT', 'REQUEST_CHANGES', 'F07_HANDOFF')),
        decision TEXT NOT NULL,
        reason TEXT NOT NULL DEFAULT '',
        actor_uid TEXT NOT NULL,
        actor_display TEXT NOT NULL,
        actor_role TEXT NOT NULL,
        metadata_json TEXT NOT NULL DEFAULT '{}',
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_cmp_reviews_group ON comparison_reviews(group_id, created_at DESC);

      CREATE TABLE IF NOT EXISTS comparison_audit_events (
        id TEXT PRIMARY KEY,
        group_id TEXT,
        dataset_id TEXT,
        actor_uid TEXT NOT NULL,
        actor_display TEXT NOT NULL,
        action TEXT NOT NULL,
        detail_json TEXT NOT NULL DEFAULT '{}',
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_cmp_audit_group ON comparison_audit_events(group_id, created_at DESC);

      CREATE TABLE IF NOT EXISTS tree_records (
        id TEXT PRIMARY KEY,
        system_id TEXT NOT NULL UNIQUE,
        common_name TEXT NOT NULL,
        scientific_name TEXT NOT NULL,
        identification_confidence TEXT NOT NULL CHECK (identification_confidence IN ('Certain', 'Probable', 'Unknown')),
        physical_tag TEXT,
        planting_date TEXT NOT NULL,
        planting_campaign TEXT,
        planter_display TEXT NOT NULL,
        owner_uid TEXT NOT NULL,
        latitude REAL NOT NULL,
        longitude REAL NOT NULL,
        site_note TEXT NOT NULL DEFAULT '',
        condition TEXT NOT NULL CHECK (condition IN ('Healthy-looking', 'Stressed', 'Damaged', 'Dead', 'Not found')),
        provenance TEXT NOT NULL CHECK (provenance IN ('COMMUNITY-REPORTED', 'MEASURED')),
        photo_url TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_tree_records_coords ON tree_records(latitude, longitude);
      CREATE INDEX IF NOT EXISTS idx_tree_records_condition ON tree_records(condition);

      CREATE TABLE IF NOT EXISTS tree_observations (
        id TEXT PRIMARY KEY,
        tree_id TEXT NOT NULL REFERENCES tree_records(id) ON DELETE CASCADE,
        observer_uid TEXT NOT NULL,
        observation_date TEXT NOT NULL,
        condition TEXT NOT NULL CHECK (condition IN ('Healthy-looking', 'Stressed', 'Damaged', 'Dead', 'Not found')),
        height_m REAL,
        stem_diameter_cm REAL,
        notes TEXT NOT NULL DEFAULT '',
        photo_url TEXT,
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_tree_obs_tree ON tree_observations(tree_id, observation_date DESC);

      CREATE TABLE IF NOT EXISTS tree_maintenance (
        id TEXT PRIMARY KEY,
        tree_id TEXT NOT NULL REFERENCES tree_records(id) ON DELETE CASCADE,
        maintainer_uid TEXT NOT NULL,
        maintenance_date TEXT NOT NULL,
        activity TEXT NOT NULL CHECK (activity IN ('watering', 'mulching', 'protection', 'pruning', 'other')),
        notes TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_tree_maint_tree ON tree_maintenance(tree_id, maintenance_date DESC);

      CREATE TABLE IF NOT EXISTS tree_audit_events (
        id TEXT PRIMARY KEY,
        tree_id TEXT,
        actor_uid TEXT NOT NULL,
        action TEXT NOT NULL,
        details_json TEXT NOT NULL DEFAULT '{}',
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_tree_audit_tree ON tree_audit_events(tree_id, created_at DESC);

      -- Migration 012: F13 AI Green Recommendation Engine
      CREATE TABLE IF NOT EXISTS recommendation_requests (
        id TEXT PRIMARY KEY,
        user_uid TEXT NOT NULL,
        location_name TEXT NOT NULL,
        issue TEXT NOT NULL,
        budget_level TEXT NOT NULL,
        people_available TEXT NOT NULL,
        timeframe TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_rec_req_user ON recommendation_requests(user_uid, created_at DESC);

      CREATE TABLE IF NOT EXISTS recommendations (
        id TEXT PRIMARY KEY,
        request_id TEXT NOT NULL REFERENCES recommendation_requests(id) ON DELETE CASCADE,
        title TEXT NOT NULL,
        evidence_class TEXT NOT NULL,
        priority TEXT NOT NULL,
        priority_reason TEXT NOT NULL,
        resources_json TEXT NOT NULL DEFAULT '{}',
        expected_outcomes TEXT NOT NULL DEFAULT '',
        limitations_risks TEXT NOT NULL DEFAULT '',
        explanation_json TEXT NOT NULL DEFAULT '{}',
        is_safety_warning INTEGER NOT NULL DEFAULT 0,
        safety_message TEXT,
        status TEXT NOT NULL DEFAULT 'ACTIVE',
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_recs_request ON recommendations(request_id);

      CREATE TABLE IF NOT EXISTS recommendation_feedback (
        id TEXT PRIMARY KEY,
        recommendation_id TEXT NOT NULL REFERENCES recommendations(id) ON DELETE CASCADE,
        user_uid TEXT NOT NULL,
        is_helpful INTEGER NOT NULL,
        reason TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL
      );

      -- Migration 013: F14 Smart Waste Management Assistant
      CREATE TABLE IF NOT EXISTS waste_guidance_rules (
        id TEXT PRIMARY KEY,
        category TEXT NOT NULL UNIQUE,
        title TEXT NOT NULL,
        handling_steps_json TEXT NOT NULL DEFAULT '[]',
        do_not_touch_warning INTEGER NOT NULL DEFAULT 0,
        warning_text TEXT,
        local_rules_text TEXT,
        source_reference TEXT,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS waste_collection_requests (
        id TEXT PRIMARY KEY,
        report_id TEXT,
        reporter_uid TEXT NOT NULL,
        category TEXT NOT NULL,
        estimated_size TEXT NOT NULL,
        location_name TEXT NOT NULL,
        latitude REAL,
        longitude REAL,
        status TEXT NOT NULL DEFAULT 'Reported',
        assigned_collector TEXT,
        scheduled_date TEXT,
        collected_at TEXT,
        notes TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_waste_col_status ON waste_collection_requests(status);
      CREATE INDEX IF NOT EXISTS idx_waste_col_reporter ON waste_collection_requests(reporter_uid);

      CREATE TABLE IF NOT EXISTS waste_reduction_logs (
        id TEXT PRIMARY KEY,
        user_uid TEXT NOT NULL,
        intervention_id TEXT,
        category TEXT NOT NULL,
        weight_kg REAL NOT NULL,
        activity_type TEXT NOT NULL,
        logged_date TEXT NOT NULL,
        provenance TEXT NOT NULL DEFAULT 'SELF_REPORTED',
        notes TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_waste_red_cat ON waste_reduction_logs(category);

      -- Migration 014: F15 Open Environmental Research Hub
      CREATE TABLE IF NOT EXISTS research_items (
        id TEXT PRIMARY KEY,
        type TEXT NOT NULL,
        title TEXT NOT NULL,
        authors_json TEXT NOT NULL DEFAULT '[]',
        published_on TEXT,
        peer_review_status TEXT NOT NULL DEFAULT 'Platform sample — not peer-reviewed',
        licence TEXT NOT NULL DEFAULT 'CC-BY-4.0',
        abstract TEXT NOT NULL DEFAULT '',
        research_category TEXT,
        region TEXT,
        year INTEGER,
        availability TEXT NOT NULL DEFAULT 'Metadata only',
        source_url TEXT,
        has_broken_source_link INTEGER NOT NULL DEFAULT 0,
        doi TEXT,
        collection_method TEXT,
        update_frequency TEXT,
        last_updated TEXT,
        limitations TEXT,
        payload_json TEXT NOT NULL DEFAULT '{}',
        is_demo INTEGER NOT NULL DEFAULT 0,
        status TEXT NOT NULL DEFAULT 'PUBLISHED',
        submitter_uid TEXT,
        reviewer_notes TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_research_type ON research_items(type);
      CREATE INDEX IF NOT EXISTS idx_research_status ON research_items(status);
      CREATE INDEX IF NOT EXISTS idx_research_category ON research_items(research_category);
      CREATE INDEX IF NOT EXISTS idx_research_submitter ON research_items(submitter_uid);

      CREATE TABLE IF NOT EXISTS researcher_profiles (
        id TEXT PRIMARY KEY,
        user_uid TEXT,
        name TEXT NOT NULL,
        self_declared_affiliation TEXT NOT NULL DEFAULT '',
        expertise_json TEXT NOT NULL DEFAULT '[]',
        bio TEXT NOT NULL DEFAULT '',
        region_focus TEXT NOT NULL DEFAULT '',
        authored_item_ids_json TEXT NOT NULL DEFAULT '[]',
        is_demo INTEGER NOT NULL DEFAULT 0,
        note TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS user_saved_research_items (
        id TEXT PRIMARY KEY,
        user_uid TEXT NOT NULL,
        item_id TEXT NOT NULL REFERENCES research_items(id) ON DELETE CASCADE,
        created_at TEXT NOT NULL,
        UNIQUE(user_uid, item_id)
      );
      CREATE INDEX IF NOT EXISTS idx_saved_items_user ON user_saved_research_items(user_uid);

      CREATE TABLE IF NOT EXISTS user_saved_research_searches (
        id TEXT PRIMARY KEY,
        user_uid TEXT NOT NULL,
        title TEXT NOT NULL,
        query_json TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_saved_searches_user ON user_saved_research_searches(user_uid);

      CREATE TABLE IF NOT EXISTS research_broken_link_reports (
        id TEXT PRIMARY KEY,
        item_id TEXT NOT NULL,
        reporter_uid TEXT,
        notes TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'OPEN',
        created_at TEXT NOT NULL
      );
    `);

    this.db
      .prepare(
        `INSERT INTO schema_migrations (version, description, applied_at)
         VALUES ('010_f11_v1_comparison_engine', 'F11 Environmental Comparison & Reference-Site Data Intelligence Engine (groups, site associations, versioned assessments, datasets, reviews, F07 handoff linkage)', ?)
         ON CONFLICT(version) DO NOTHING`,
      )
      .run(new Date().toISOString());

    this.db
      .prepare(
        `INSERT INTO schema_migrations (version, description, applied_at)
         VALUES ('011_f12_v1_smart_tree_tracking', 'F12 Smart Tree Tracking (tree records, observations, maintenance, survival metrics, duplicate detection)', ?)
         ON CONFLICT(version) DO NOTHING`,
      )
      .run(new Date().toISOString());

    this.db
      .prepare(
        `INSERT INTO schema_migrations (version, description, applied_at)
         VALUES ('012_f13_v1_green_recommendations', 'F13 AI Green Recommendation Engine (requests, recommendations, explanation drawer, safety rules, feedback)', ?)
         ON CONFLICT(version) DO NOTHING`,
      )
      .run(new Date().toISOString());

    this.db
      .prepare(
        `INSERT INTO schema_migrations (version, description, applied_at)
         VALUES ('013_f14_v1_waste_management', 'F14 Smart Waste Management Assistant (guidance rules, collection requests, reduction logs, classification)', ?)
         ON CONFLICT(version) DO NOTHING`,
      )
      .run(new Date().toISOString());

    this.db
      .prepare(
        `INSERT INTO schema_migrations (version, description, applied_at)
         VALUES ('014_f15_v1_research_hub', 'F15 Open Environmental Research Hub (items, researcher profiles, saved items, saved searches, submissions, reviews)', ?)
         ON CONFLICT(version) DO NOTHING`,
      )
      .run(new Date().toISOString());

    // Migration 015: Feature 16 — Environmental Intervention Tracker
    // Reuses canonical `interventions` & `intervention_evidence` tables (preserving F07 BACI foreign keys)
    this.ensureColumn('interventions', 'category', `TEXT NOT NULL DEFAULT 'other'`);
    this.ensureColumn('interventions', 'problem', `TEXT NOT NULL DEFAULT ''`);
    this.ensureColumn('interventions', 'action', `TEXT NOT NULL DEFAULT ''`);
    this.ensureColumn('interventions', 'expected_outcome', `TEXT NOT NULL DEFAULT ''`);
    this.ensureColumn('interventions', 'safety_permissions', `TEXT NOT NULL DEFAULT ''`);
    this.ensureColumn('interventions', 'area_code', `TEXT`);
    this.ensureColumn('interventions', 'location_precision_m', `INTEGER`);
    this.ensureColumn('interventions', 'location_is_approximate', `INTEGER NOT NULL DEFAULT 0`);
    this.ensureColumn('interventions', 'stage', `TEXT NOT NULL DEFAULT 'DRAFT'`);
    this.ensureColumn('interventions', 'verification_state', `TEXT NOT NULL DEFAULT 'NOT_SUBMITTED'`);
    this.ensureColumn('interventions', 'lead_uid', `TEXT`);
    this.ensureColumn('interventions', 'lead_display', `TEXT`);
    this.ensureColumn('interventions', 'linked_evidence_json', `TEXT NOT NULL DEFAULT '[]'`);
    this.ensureColumn('interventions', 'linked_recommendation_id', `TEXT`);
    this.ensureColumn('interventions', 'cancel_reason', `TEXT`);
    this.ensureColumn('interventions', 'lessons_learned', `TEXT NOT NULL DEFAULT ''`);
    this.ensureColumn('interventions', 'unmeasurable_notes', `TEXT NOT NULL DEFAULT ''`);
    this.ensureColumn('interventions', 'limitations_notes', `TEXT NOT NULL DEFAULT ''`);
    this.ensureColumn('interventions', 'origin', `TEXT NOT NULL DEFAULT 'COMMUNITY_REPORTED'`);
    this.ensureColumn('interventions', 'is_demo', `INTEGER NOT NULL DEFAULT 0`);
    this.ensureColumn('interventions', 'is_simulated', `INTEGER NOT NULL DEFAULT 0`);
    this.ensureColumn('interventions', 'quality', `TEXT NOT NULL DEFAULT 'NOT_ASSESSED'`);
    this.ensureColumn('interventions', 'published_impact_record_id', `TEXT`);

    this.db.exec(`
      CREATE TABLE IF NOT EXISTS intervention_milestones (
        id TEXT PRIMARY KEY,
        intervention_id TEXT NOT NULL,
        title TEXT NOT NULL,
        due_date TEXT NOT NULL,
        owner_uid TEXT,
        owner_display TEXT NOT NULL,
        completed INTEGER NOT NULL DEFAULT 0,
        completed_at TEXT,
        sort_order INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        FOREIGN KEY (intervention_id) REFERENCES interventions(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_int_milestones_int ON intervention_milestones(intervention_id, sort_order, due_date);

      CREATE TABLE IF NOT EXISTS intervention_participants (
        id TEXT PRIMARY KEY,
        intervention_id TEXT NOT NULL,
        user_uid TEXT NOT NULL,
        display_name TEXT NOT NULL,
        role_label TEXT NOT NULL DEFAULT 'PARTICIPANT',
        joined_at TEXT NOT NULL,
        UNIQUE(intervention_id, user_uid),
        FOREIGN KEY (intervention_id) REFERENCES interventions(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_int_participants_user ON intervention_participants(user_uid);

      CREATE TABLE IF NOT EXISTS intervention_resources (
        id TEXT PRIMARY KEY,
        intervention_id TEXT NOT NULL,
        item TEXT NOT NULL,
        quantity_planned TEXT NOT NULL,
        quantity_used TEXT,
        status TEXT NOT NULL DEFAULT 'ESTIMATED',
        notes TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        FOREIGN KEY (intervention_id) REFERENCES interventions(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_int_resources_int ON intervention_resources(intervention_id);

      CREATE TABLE IF NOT EXISTS intervention_indicators (
        id TEXT PRIMARY KEY,
        intervention_id TEXT NOT NULL,
        name TEXT NOT NULL,
        unit TEXT NOT NULL,
        method TEXT NOT NULL,
        before_value REAL,
        after_value REAL,
        measured_before_at TEXT,
        measured_after_at TEXT,
        origin TEXT NOT NULL DEFAULT 'COMMUNITY_REPORTED',
        is_demo INTEGER NOT NULL DEFAULT 0,
        is_simulated INTEGER NOT NULL DEFAULT 0,
        notes TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        FOREIGN KEY (intervention_id) REFERENCES interventions(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_int_indicators_int ON intervention_indicators(intervention_id);

      CREATE TABLE IF NOT EXISTS intervention_updates (
        id TEXT PRIMARY KEY,
        intervention_id TEXT NOT NULL,
        author_uid TEXT NOT NULL,
        author_display TEXT NOT NULL,
        entry_type TEXT NOT NULL DEFAULT 'UPDATE',
        message TEXT NOT NULL,
        origin TEXT NOT NULL DEFAULT 'COMMUNITY_REPORTED',
        created_at TEXT NOT NULL,
        FOREIGN KEY (intervention_id) REFERENCES interventions(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_int_updates_int ON intervention_updates(intervention_id, created_at DESC);

      CREATE TABLE IF NOT EXISTS intervention_verifications (
        id TEXT PRIMARY KEY,
        intervention_id TEXT NOT NULL,
        reviewer_uid TEXT NOT NULL,
        reviewer_display TEXT NOT NULL,
        decision TEXT NOT NULL,
        notes TEXT NOT NULL,
        created_at TEXT NOT NULL,
        FOREIGN KEY (intervention_id) REFERENCES interventions(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_int_verifications_int ON intervention_verifications(intervention_id, created_at DESC);

      CREATE TABLE IF NOT EXISTS impact_records (
        id TEXT PRIMARY KEY,
        intervention_id TEXT,
        title TEXT NOT NULL,
        category TEXT NOT NULL DEFAULT 'other',
        indicator TEXT NOT NULL,
        unit TEXT NOT NULL,
        evidence_type TEXT NOT NULL DEFAULT 'MEASURED',
        before_value REAL,
        after_value REAL,
        period TEXT NOT NULL,
        contributors_count INTEGER,
        verification_state TEXT NOT NULL DEFAULT 'NOT_SUBMITTED',
        limitations TEXT NOT NULL DEFAULT '',
        origin TEXT NOT NULL DEFAULT 'COMMUNITY_REPORTED',
        source_name TEXT,
        observed_at TEXT NOT NULL,
        lat REAL,
        lng REAL,
        area_code TEXT,
        location_label TEXT NOT NULL DEFAULT '',
        is_demo INTEGER NOT NULL DEFAULT 0,
        is_simulated INTEGER NOT NULL DEFAULT 0,
        quality TEXT NOT NULL DEFAULT 'NOT_ASSESSED',
        published_by_uid TEXT,
        created_at TEXT NOT NULL,
        FOREIGN KEY (intervention_id) REFERENCES interventions(id) ON DELETE SET NULL
      );
      CREATE INDEX IF NOT EXISTS idx_impact_records_int ON impact_records(intervention_id);
      CREATE INDEX IF NOT EXISTS idx_interventions_stage ON interventions(stage);
      CREATE INDEX IF NOT EXISTS idx_interventions_category ON interventions(category);
      CREATE INDEX IF NOT EXISTS idx_interventions_lead ON interventions(lead_uid);
    `);

    this.db
      .prepare(
        `INSERT INTO schema_migrations (version, description, applied_at)
         VALUES ('015_f16_v1_intervention_tracker', 'F16 Environmental Intervention Tracker (extends canonical interventions; adds milestones, participants, resources, indicators, updates, verifications, impact_records)', ?)
         ON CONFLICT(version) DO NOTHING`,
      )
      .run(new Date().toISOString());
  }

  private ensureColumn(tableName: string, columnName: string, columnDef: string): void {
    const cols = this.db.prepare(`PRAGMA table_info(${tableName})`).all() as Array<{ name: string }>;
    if (!cols.some((c) => c.name === columnName)) {
      this.db.exec(`ALTER TABLE ${tableName} ADD COLUMN ${columnName} ${columnDef};`);
    }
  }

  runTransaction<T>(fn: () => T): T {
    this.db.exec('BEGIN IMMEDIATE;');
    try {
      const result = fn();
      this.db.exec('COMMIT;');
      return result;
    } catch (err) {
      this.db.exec('ROLLBACK;');
      throw err;
    }
  }

  resolveUserRoles(uid: string, email: string, emailVerified: boolean): Role[] {
    const roles = new Set<Role>(['member']);
    if (emailVerified && email.toLowerCase() === BOOTSTRAP_ADMIN_EMAIL.toLowerCase()) {
      roles.add('researcher');
      roles.add('reviewer');
      roles.add('admin');
    }
    const rows = this.db
      .prepare('SELECT role FROM user_roles WHERE uid = ?')
      .all(uid) as Array<{ role: string }>;
    for (const row of rows) {
      if (row.role === 'member' || row.role === 'researcher' || row.role === 'reviewer' || row.role === 'admin') {
        roles.add(row.role);
      }
      if (row.role === 'admin') {
        roles.add('researcher');
        roles.add('reviewer');
      }
    }
    return Array.from(roles);
  }

  grantUserRole(uid: string, role: Role, grantedBy: string, nowIso = new Date().toISOString()): void {
    this.db
      .prepare('INSERT OR REPLACE INTO user_roles (uid, role, granted_by, granted_at) VALUES (?, ?, ?, ?)')
      .run(uid, role, grantedBy, nowIso);
    this.flushDurably();
  }

  revokeUserRole(uid: string, role: Role): void {
    this.db.prepare('DELETE FROM user_roles WHERE uid = ? AND role = ?').run(uid, role);
    this.flushDurably();
  }

  upsertUserFromPrincipal(params: {
    uid: string;
    email: string;
    displayName: string;
    nowIso?: string;
  }): ServerUserRecord {
    const nowIso = params.nowIso ?? new Date().toISOString();
    const existing = this.getUserByUid(params.uid);
    if (!existing) {
      this.db
        .prepare(
          `INSERT INTO users (uid, email, display_name, bio, area_of_interest, affiliation, preferences_json, onboarding_status, is_active, created_at, updated_at)
           VALUES (?, ?, ?, '', '', '', '{}', 'not_started', 1, ?, ?)`,
        )
        .run(params.uid, params.email, params.displayName, nowIso, nowIso);
      this.flushDurably();
      return this.getUserByUid(params.uid)!;
    }
    return existing;
  }

  getUserByUid(uid: string): ServerUserRecord | null {
    const row = this.db.prepare('SELECT * FROM users WHERE uid = ?').get(uid) as
      | Record<string, unknown>
      | undefined;
    if (!row) return null;
    return {
      uid: String(row.uid),
      email: String(row.email),
      displayName: String(row.display_name),
      bio: String(row.bio),
      areaOfInterest: String(row.area_of_interest),
      affiliation: String(row.affiliation),
      preferencesJson: String(row.preferences_json),
      onboardingStatus: String(row.onboarding_status),
      isActive: Boolean(row.is_active),
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    };
  }

  updateUserProfile(
    uid: string,
    patch: Partial<{
      displayName: string;
      bio: string;
      areaOfInterest: string;
      affiliation: string;
      preferencesJson: string;
      onboardingStatus: string;
    }>,
    nowIso = new Date().toISOString(),
  ): ServerUserRecord | null {
    const existing = this.getUserByUid(uid);
    if (!existing) return null;
    this.db
      .prepare(
        `UPDATE users SET display_name = ?, bio = ?, area_of_interest = ?, affiliation = ?, preferences_json = ?, onboarding_status = ?, updated_at = ? WHERE uid = ?`,
      )
      .run(
        patch.displayName ?? existing.displayName,
        patch.bio ?? existing.bio,
        patch.areaOfInterest ?? existing.areaOfInterest,
        patch.affiliation ?? existing.affiliation,
        patch.preferencesJson ?? existing.preferencesJson,
        patch.onboardingStatus ?? existing.onboardingStatus,
        nowIso,
        uid,
      );
    this.flushDurably();
    return this.getUserByUid(uid);
  }

  listUsers(): ServerUserRecord[] {
    const rows = this.db.prepare('SELECT * FROM users ORDER BY created_at DESC LIMIT 200').all() as Array<
      Record<string, unknown>
    >;
    return rows.map((row) => ({
      uid: String(row.uid),
      email: String(row.email),
      displayName: String(row.display_name),
      bio: String(row.bio),
      areaOfInterest: String(row.area_of_interest),
      affiliation: String(row.affiliation),
      preferencesJson: String(row.preferences_json),
      onboardingStatus: String(row.onboarding_status),
      isActive: Boolean(row.is_active),
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    }));
  }

  deactivateUser(uid: string, nowIso = new Date().toISOString()): void {
    this.db.prepare('UPDATE users SET is_active = 0, updated_at = ? WHERE uid = ?').run(nowIso, uid);
  }

  createRoleAccessRequest(rec: RoleAccessRequestServerRecord): void {
    this.db
      .prepare(
        `INSERT INTO role_access_requests (id, requester_uid, requester_display, requested_role, rationale, status, decided_by_uid, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, NULL, ?, ?)`,
      )
      .run(
        rec.id,
        rec.requesterUid,
        rec.requesterDisplay,
        rec.requestedRole,
        rec.rationale,
        rec.status,
        rec.createdAt,
        rec.updatedAt,
      );
  }

  listRoleAccessRequests(): RoleAccessRequestServerRecord[] {
    const rows = this.db
      .prepare('SELECT * FROM role_access_requests ORDER BY created_at DESC LIMIT 100')
      .all() as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: String(r.id),
      requesterUid: String(r.requester_uid),
      requesterDisplay: String(r.requester_display),
      requestedRole: String(r.requested_role) as 'researcher' | 'reviewer',
      rationale: String(r.rationale),
      status: String(r.status) as 'PENDING' | 'APPROVED' | 'REJECTED',
      decidedByUid: r.decided_by_uid ? String(r.decided_by_uid) : undefined,
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    }));
  }

  decideRoleAccessRequest(
    requestId: string,
    status: 'APPROVED' | 'REJECTED',
    decidedByUid: string,
    nowIso = new Date().toISOString(),
  ): RoleAccessRequestServerRecord | null {
    const row = this.db
      .prepare('SELECT * FROM role_access_requests WHERE id = ?')
      .get(requestId) as Record<string, unknown> | undefined;
    if (!row) return null;

    this.runTransaction(() => {
      this.db
        .prepare('UPDATE role_access_requests SET status = ?, decided_by_uid = ?, updated_at = ? WHERE id = ?')
        .run(status, decidedByUid, nowIso, requestId);
      if (status === 'APPROVED') {
        const reqUid = String(row.requester_uid);
        const role = String(row.requested_role) as Role;
        this.grantUserRole(reqUid, role, decidedByUid, nowIso);
      }
    });

    return this.listRoleAccessRequests().find((r) => r.id === requestId) ?? null;
  }

  saveReport(
    report: ApiReportSummary,
    privateData: { exactLat?: number; exactLng?: number; internalReviewerNotes?: string } = {},
  ): void {
    const nowIso = report.updatedAt || new Date().toISOString();
    const createdIso = report.submittedAt || report.observedAt || nowIso;
    this.db
      .prepare(
        `INSERT OR REPLACE INTO reports (id, owner_uid, status, category, title, version, payload_json, private_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        report.id,
        report.ownerUid,
        report.status,
        report.category,
        report.title,
        report.serverVersion ?? 1,
        JSON.stringify(report),
        JSON.stringify(privateData),
        createdIso,
        nowIso,
      );
  }

  getReportRow(reportId: string): {
    report: ApiReportSummary;
    privateData: { exactLat?: number; exactLng?: number; internalReviewerNotes?: string };
  } | null {
    const row = this.db.prepare('SELECT payload_json, private_json FROM reports WHERE id = ?').get(reportId) as
      | { payload_json: string; private_json: string }
      | undefined;
    if (!row) return null;
    return {
      report: JSON.parse(row.payload_json) as ApiReportSummary,
      privateData: JSON.parse(row.private_json) as {
        exactLat?: number;
        exactLng?: number;
        internalReviewerNotes?: string;
      },
    };
  }

  listReportRows(): Array<{
    report: ApiReportSummary;
    privateData: { exactLat?: number; exactLng?: number; internalReviewerNotes?: string };
  }> {
    const rows = this.db
      .prepare('SELECT payload_json, private_json FROM reports ORDER BY updated_at DESC LIMIT 200')
      .all() as Array<{ payload_json: string; private_json: string }>;
    return rows.map((row) => ({
      report: JSON.parse(row.payload_json) as ApiReportSummary,
      privateData: JSON.parse(row.private_json) as {
        exactLat?: number;
        exactLng?: number;
        internalReviewerNotes?: string;
      },
    }));
  }

  saveEvidenceMetadata(meta: EvidenceBlobMetaRecord): void {
    this.db
      .prepare(
        `INSERT OR REPLACE INTO evidence_metadata
         (id, report_id, owner_uid, original_file_name, safe_storage_name, mime_type, size_bytes, sha256, exif_stripped, original_path, public_path, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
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
      );
  }

  getEvidenceMetadata(id: string): EvidenceBlobMetaRecord | null {
    const row = this.db.prepare('SELECT * FROM evidence_metadata WHERE id = ?').get(id) as
      | Record<string, unknown>
      | undefined;
    if (!row) return null;
    return {
      id: String(row.id),
      reportId: String(row.report_id),
      ownerUid: String(row.owner_uid),
      originalFileName: String(row.original_file_name),
      safeStorageName: String(row.safe_storage_name),
      mimeType: String(row.mime_type),
      sizeBytes: Number(row.size_bytes),
      sha256: String(row.sha256),
      exifStripped: Boolean(row.exif_stripped),
      originalPath: String(row.original_path),
      publicPath: row.public_path ? String(row.public_path) : null,
      createdAt: String(row.created_at),
    };
  }

  deleteEvidenceMetadata(id: string): void {
    this.db.prepare('DELETE FROM evidence_metadata WHERE id = ?').run(id);
  }

  saveVerificationCase(rec: VerificationCaseRecord): void {
    this.db
      .prepare(
        `INSERT OR REPLACE INTO verification_cases (report_id, case_id, status, payload_json, updated_at)
         VALUES (?, ?, ?, ?, ?)`,
      )
      .run(rec.reportId, rec.id, rec.status, JSON.stringify(rec), rec.updatedAt);
  }

  getVerificationCase(reportId: string): VerificationCaseRecord | null {
    const row = this.db
      .prepare('SELECT payload_json FROM verification_cases WHERE report_id = ?')
      .get(reportId) as { payload_json: string } | undefined;
    return row ? (JSON.parse(row.payload_json) as VerificationCaseRecord) : null;
  }

  listVerificationCases(): VerificationCaseRecord[] {
    const rows = this.db
      .prepare('SELECT payload_json FROM verification_cases ORDER BY updated_at DESC LIMIT 200')
      .all() as Array<{ payload_json: string }>;
    return rows.map((r) => JSON.parse(r.payload_json) as VerificationCaseRecord);
  }

  insertVerificationReview(rev: VerificationReviewRecord): void {
    this.db
      .prepare(
        `INSERT INTO verification_reviews (id, report_id, reviewer_uid, decision, payload_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(rev.id, rev.reportId, rev.reviewerId, rev.decision, JSON.stringify(rev), rev.createdAt);
  }

  listVerificationReviews(reportId: string): VerificationReviewRecord[] {
    const rows = this.db
      .prepare('SELECT payload_json FROM verification_reviews WHERE report_id = ? ORDER BY created_at ASC')
      .all(reportId) as Array<{ payload_json: string }>;
    return rows.map((r) => JSON.parse(r.payload_json) as VerificationReviewRecord);
  }

  saveEvidenceAssessment(assessment: EvidenceAssessmentRecord): void {
    this.db
      .prepare(
        `INSERT OR REPLACE INTO evidence_assessments (report_id, payload_json, updated_at)
         VALUES (?, ?, ?)`,
      )
      .run(assessment.reportId, JSON.stringify(assessment), assessment.createdAt);
  }

  getEvidenceAssessment(reportId: string): EvidenceAssessmentRecord | null {
    const row = this.db
      .prepare('SELECT payload_json FROM evidence_assessments WHERE report_id = ?')
      .get(reportId) as { payload_json: string } | undefined;
    return row ? (JSON.parse(row.payload_json) as EvidenceAssessmentRecord) : null;
  }

  saveTrustScoreAndHistory(ts: TrustScoreRecord): TrustScoreRecord {
    const history = this.listTrustScoreHistory(ts.reportId);
    const latest = history[history.length - 1];
    const unchanged =
      latest &&
      latest.score === ts.score &&
      latest.confidence === ts.confidence &&
      latest.sourceRecordsCount === ts.sourceRecordsCount &&
      JSON.stringify(latest.componentScores) === JSON.stringify(ts.componentScores);
    if (unchanged && latest) {
      return latest;
    }

    const versioned: TrustScoreRecord = {
      ...ts,
      id: ts.id || `ts-${ts.reportId}-v${history.length + 1}-${crypto.randomUUID().slice(0, 6)}`,
      versionNumber: history.length + 1,
    };

    this.db
      .prepare(
        `INSERT OR REPLACE INTO trust_scores (report_id, version_number, payload_json, updated_at)
         VALUES (?, ?, ?, ?)`,
      )
      .run(ts.reportId, versioned.versionNumber!, JSON.stringify(versioned), versioned.calculatedAt);

    this.db
      .prepare(
        `INSERT INTO trust_score_history (id, report_id, version_number, payload_json, calculated_at)
         VALUES (?, ?, ?, ?, ?)`,
      )
      .run(
        `${versioned.id}-h${versioned.versionNumber}`,
        ts.reportId,
        versioned.versionNumber!,
        JSON.stringify(versioned),
        versioned.calculatedAt,
      );

    return versioned;
  }

  getTrustScore(reportId: string): TrustScoreRecord | null {
    const row = this.db
      .prepare('SELECT payload_json FROM trust_scores WHERE report_id = ?')
      .get(reportId) as { payload_json: string } | undefined;
    return row ? (JSON.parse(row.payload_json) as TrustScoreRecord) : null;
  }

  listTrustScoreHistory(reportId: string): TrustScoreRecord[] {
    const rows = this.db
      .prepare('SELECT payload_json FROM trust_score_history WHERE report_id = ? ORDER BY version_number ASC')
      .all(reportId) as Array<{ payload_json: string }>;
    return rows.map((r) => JSON.parse(r.payload_json) as TrustScoreRecord);
  }

  saveDispute(dispute: DisputeRecord): void {
    this.db
      .prepare(
        `INSERT OR REPLACE INTO disputes (id, report_id, submitted_by_uid, status, payload_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        dispute.id,
        dispute.reportId,
        dispute.submittedBy,
        dispute.status,
        JSON.stringify(dispute),
        dispute.createdAt,
        dispute.resolvedAt || dispute.createdAt,
      );
  }

  listDisputes(reportId?: string): DisputeRecord[] {
    const rows = reportId
      ? (this.db
          .prepare('SELECT payload_json FROM disputes WHERE report_id = ? ORDER BY created_at DESC')
          .all(reportId) as Array<{ payload_json: string }>)
      : (this.db
          .prepare('SELECT payload_json FROM disputes ORDER BY created_at DESC LIMIT 200')
          .all() as Array<{ payload_json: string }>);
    return rows.map((r) => JSON.parse(r.payload_json) as DisputeRecord);
  }

  createAppeal(appeal: {
    id: string;
    reportId: string;
    disputeId?: string;
    appellantUid: string;
    grounds: string;
    status: 'SUBMITTED' | 'UNDER_REVIEW' | 'UPHELD' | 'DENIED';
    createdAt: string;
    updatedAt: string;
  }): void {
    this.db
      .prepare(
        `INSERT INTO appeals (id, report_id, dispute_id, appellant_uid, grounds, status, resolution, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, NULL, ?, ?)`,
      )
      .run(
        appeal.id,
        appeal.reportId,
        appeal.disputeId ?? null,
        appeal.appellantUid,
        appeal.grounds,
        appeal.status,
        appeal.createdAt,
        appeal.updatedAt,
      );
  }

  // Devices, Calibration, Telemetry, Alerts
  saveDevice(device: EnvironmentalDeviceRecord, credentialHash?: string): void {
    const existingHashRow = this.db
      .prepare('SELECT credential_hash FROM environmental_devices WHERE device_id = ?')
      .get(device.deviceId) as { credential_hash: string } | undefined;
    const finalHash = credentialHash ?? existingHashRow?.credential_hash;
    if (!finalHash) {
      throw new Error('Device credential hash is required when creating a new device.');
    }
    this.db
      .prepare(
        `INSERT OR REPLACE INTO environmental_devices
         (device_id, owner_uid, category, operational_status, calibration_status, credential_hash, mode, station_id, retired_at, payload_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        device.deviceId,
        device.ownerUid,
        device.category,
        device.operationalStatus,
        device.calibrationStatus,
        finalHash,
        device.mode ?? 'PHYSICAL',
        device.stationId ?? null,
        device.retiredAt ?? null,
        JSON.stringify(device),
        device.createdAt,
        device.updatedAt,
      );
  }

  getDeviceWithCredentialHash(
    deviceId: string,
  ): { device: EnvironmentalDeviceRecord; credentialHash: string } | null {
    const row = this.db
      .prepare('SELECT payload_json, credential_hash FROM environmental_devices WHERE device_id = ?')
      .get(deviceId) as { payload_json: string; credential_hash: string } | undefined;
    if (!row) return null;
    return {
      device: JSON.parse(row.payload_json) as EnvironmentalDeviceRecord,
      credentialHash: row.credential_hash,
    };
  }

  getDevice(deviceId: string): EnvironmentalDeviceRecord | null {
    return this.getDeviceWithCredentialHash(deviceId)?.device ?? null;
  }

  listDevices(): EnvironmentalDeviceRecord[] {
    const rows = this.db
      .prepare('SELECT payload_json FROM environmental_devices ORDER BY updated_at DESC LIMIT 200')
      .all() as Array<{ payload_json: string }>;
    return rows.map((r) => JSON.parse(r.payload_json) as EnvironmentalDeviceRecord);
  }

  deleteDevice(deviceId: string): void {
    this.db.prepare('DELETE FROM environmental_devices WHERE device_id = ?').run(deviceId);
  }

  saveCalibrationRecord(rec: CalibrationRecord): void {
    this.db
      .prepare(
        `INSERT INTO calibration_records (id, device_id, owner_uid, calibration_date, valid_until, result, payload_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        rec.id,
        rec.deviceId,
        rec.ownerUid,
        rec.calibrationDate,
        rec.validUntil,
        rec.result,
        JSON.stringify(rec),
        rec.createdAt,
      );
  }

  listCalibrationRecords(deviceId: string): CalibrationRecord[] {
    const rows = this.db
      .prepare('SELECT payload_json FROM calibration_records WHERE device_id = ? ORDER BY calibration_date DESC LIMIT 50')
      .all(deviceId) as Array<{ payload_json: string }>;
    return rows.map((r) => JSON.parse(r.payload_json) as CalibrationRecord);
  }

  getMeasurementByDeviceAndMeasurementId(
    deviceId: string,
    measurementId: string,
  ): StoredMeasurementRecord | null {
    const row = this.db
      .prepare('SELECT payload_json FROM environmental_measurements WHERE device_id = ? AND measurement_id = ?')
      .get(deviceId, measurementId) as { payload_json: string } | undefined;
    return row ? (JSON.parse(row.payload_json) as StoredMeasurementRecord) : null;
  }

  insertMeasurement(rec: StoredMeasurementRecord): void {
    this.db
      .prepare(
        `INSERT INTO environmental_measurements
         (id, device_id, measurement_id, owner_uid, measurement_type, measured_at, received_at, validation_status, data_origin, payload_json)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        rec.id,
        rec.deviceId,
        rec.measurementId,
        rec.ownerUid,
        rec.measurementType,
        rec.measuredAt,
        rec.receivedAt,
        rec.validationStatus,
        rec.dataOrigin,
        JSON.stringify(rec),
      );
  }

  listMeasurements(filters?: {
    deviceId?: string;
    measurementType?: string;
    fromIso?: string;
    toIso?: string;
    limit?: number;
  }): StoredMeasurementRecord[] {
    const clauses: string[] = [];
    const args: Array<string | number> = [];
    if (filters?.deviceId) {
      clauses.push('device_id = ?');
      args.push(filters.deviceId);
    }
    if (filters?.measurementType) {
      clauses.push('measurement_type = ?');
      args.push(filters.measurementType);
    }
    if (filters?.fromIso) {
      clauses.push('measured_at >= ?');
      args.push(filters.fromIso);
    }
    if (filters?.toIso) {
      clauses.push('measured_at <= ?');
      args.push(filters.toIso);
    }
    const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    const limit = Math.min(500, Math.max(1, filters?.limit ?? 100));
    const rows = this.db
      .prepare(`SELECT payload_json FROM environmental_measurements ${where} ORDER BY measured_at DESC LIMIT ?`)
      .all(...args, limit) as Array<{ payload_json: string }>;
    return rows.map((r) => JSON.parse(r.payload_json) as StoredMeasurementRecord);
  }

  saveAlert(alert: EnvironmentalAlertRecord): void {
    this.db
      .prepare(
        `INSERT OR REPLACE INTO environmental_alerts
         (id, device_id, owner_uid, status, severity, condition_type, source_measurement_id, payload_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        alert.id,
        alert.deviceId,
        alert.ownerUid,
        alert.status,
        alert.severity,
        alert.conditionType,
        alert.sourceMeasurementId,
        JSON.stringify(alert),
        alert.createdAt,
        alert.updatedAt,
      );
  }

  getAlert(id: string): EnvironmentalAlertRecord | null {
    const row = this.db
      .prepare('SELECT payload_json FROM environmental_alerts WHERE id = ?')
      .get(id) as { payload_json: string } | undefined;
    return row ? (JSON.parse(row.payload_json) as EnvironmentalAlertRecord) : null;
  }

  listAlerts(filters?: { deviceId?: string; status?: string }): EnvironmentalAlertRecord[] {
    const clauses: string[] = [];
    const args: string[] = [];
    if (filters?.deviceId) {
      clauses.push('device_id = ?');
      args.push(filters.deviceId);
    }
    if (filters?.status) {
      clauses.push('status = ?');
      args.push(filters.status);
    }
    const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    const rows = this.db
      .prepare(`SELECT payload_json FROM environmental_alerts ${where} ORDER BY created_at DESC LIMIT 200`)
      .all(...args) as Array<{ payload_json: string }>;
    return rows.map((r) => JSON.parse(r.payload_json) as EnvironmentalAlertRecord);
  }

  recordDeadLetter(entry: DeadLetterTelemetryRecord): void {
    this.db
      .prepare(
        `INSERT INTO telemetry_dead_letters (id, device_id, measurement_id, reason, raw_payload_json, retry_count, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        entry.id,
        entry.deviceId,
        entry.measurementId,
        entry.reason,
        entry.rawPayloadJson,
        entry.retryCount,
        entry.createdAt,
      );
  }

  listDeadLetters(limit = 50): DeadLetterTelemetryRecord[] {
    const rows = this.db
      .prepare('SELECT * FROM telemetry_dead_letters ORDER BY created_at DESC LIMIT ?')
      .all(limit) as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: String(r.id),
      deviceId: r.device_id ? String(r.device_id) : null,
      measurementId: r.measurement_id ? String(r.measurement_id) : null,
      reason: String(r.reason),
      rawPayloadJson: String(r.raw_payload_json),
      retryCount: Number(r.retry_count),
      createdAt: String(r.created_at),
    }));
  }

  listDeadLettersForDevice(deviceId: string, limit = 50): DeadLetterTelemetryRecord[] {
    const rows = this.db
      .prepare('SELECT * FROM telemetry_dead_letters WHERE device_id = ? ORDER BY created_at DESC LIMIT ?')
      .all(deviceId, limit) as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: String(r.id),
      deviceId: r.device_id ? String(r.device_id) : null,
      measurementId: r.measurement_id ? String(r.measurement_id) : null,
      reason: String(r.reason),
      rawPayloadJson: String(r.raw_payload_json),
      retryCount: Number(r.retry_count),
      createdAt: String(r.created_at),
    }));
  }

  addNotification(notif: ServerNotificationRecord): void {
    this.db
      .prepare(
        `INSERT INTO notifications (id, recipient_uid, type, title, summary, link, created_at, read_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        notif.id,
        notif.recipientUid,
        notif.type,
        notif.title,
        notif.summary,
        notif.link,
        notif.createdAt,
        notif.readAt,
      );
  }

  listNotifications(recipientUid: string): ServerNotificationRecord[] {
    const rows = this.db
      .prepare('SELECT * FROM notifications WHERE recipient_uid = ? ORDER BY created_at DESC LIMIT 100')
      .all(recipientUid) as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: String(r.id),
      recipientUid: String(r.recipient_uid),
      type: String(r.type) as ServerNotificationRecord['type'],
      title: String(r.title),
      summary: String(r.summary),
      link: String(r.link),
      createdAt: String(r.created_at),
      readAt: r.read_at ? String(r.read_at) : null,
    }));
  }

  markNotificationRead(recipientUid: string, id: string, nowIso = new Date().toISOString()): boolean {
    const res = this.db
      .prepare('UPDATE notifications SET read_at = ? WHERE id = ? AND recipient_uid = ?')
      .run(nowIso, id, recipientUid);
    return Number(res.changes) > 0;
  }

  appendAuditEvent(evt: ServerAuditEvent): void {
    this.db
      .prepare(
        `INSERT INTO audit_events (id, actor_uid, actor_display, action, target_type, target_id, reason, metadata_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        evt.id,
        evt.actorUid,
        evt.actorDisplay,
        evt.action,
        evt.targetType,
        evt.targetId,
        evt.reason,
        JSON.stringify(evt.metadata),
        evt.createdAt,
      );
    this.flushDurably();
  }

  listAuditEvents(limit = 150): ServerAuditEvent[] {
    const rows = this.db
      .prepare('SELECT * FROM audit_events ORDER BY created_at DESC LIMIT ?')
      .all(limit) as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: String(r.id),
      actorUid: String(r.actor_uid),
      actorDisplay: String(r.actor_display),
      action: String(r.action),
      targetType: String(r.target_type),
      targetId: String(r.target_id),
      reason: String(r.reason),
      metadata: JSON.parse(String(r.metadata_json)) as Record<string, unknown>,
      createdAt: String(r.created_at),
    }));
  }

  recordMigrationBatch(id: string, ownerUid: string, summary: unknown, nowIso = new Date().toISOString()): void {
    this.db
      .prepare('INSERT INTO migration_batches (id, owner_uid, summary_json, created_at) VALUES (?, ?, ?, ?)')
      .run(id, ownerUid, JSON.stringify(summary), nowIso);
  }

  updateDeviceHealth(
    deviceId: string,
    operationalStatus: DeviceOperationalStatus,
    calibrationStatus: CalibrationStatus,
    lastCommunicationAt: string | null,
    dataQualityStatus: EnvironmentalDeviceRecord['dataQualityStatus'],
  ): EnvironmentalDeviceRecord | null {
    const device = this.getDevice(deviceId);
    if (!device) return null;
    const updated: EnvironmentalDeviceRecord = {
      ...device,
      operationalStatus,
      calibrationStatus,
      lastCommunicationAt: lastCommunicationAt ?? device.lastCommunicationAt,
      dataQualityStatus,
      updatedAt: new Date().toISOString(),
    };
    this.saveDevice(updated);
    return updated;
  }

  revokeDeviceCredential(deviceId: string): EnvironmentalDeviceRecord | null {
    const device = this.getDevice(deviceId);
    if (!device) return null;
    const updated: EnvironmentalDeviceRecord = {
      ...device,
      operationalStatus: 'DISABLED',
      credentialReference: `revoked_${crypto.randomBytes(4).toString('hex')}`,
      updatedAt: new Date().toISOString(),
    };
    this.saveDevice(updated, `revoked:${crypto.randomBytes(24).toString('hex')}`);
    return updated;
  }

  checkHealth(): {
    ok: boolean;
    journalMode: string;
    integrityOk: boolean;
    dbSizeBytes: number;
    walSizeBytes: number;
  } {
    try {
      this.db.prepare('SELECT 1 AS alive').get();
      const modeRow = this.db.prepare('PRAGMA journal_mode;').get() as Record<string, unknown> | undefined;
      const journalMode = modeRow ? String(Object.values(modeRow)[0] ?? 'unknown') : 'unknown';
      const qcRow = this.db.prepare('PRAGMA quick_check(1);').get() as Record<string, unknown> | undefined;
      const qcVal = qcRow ? String(Object.values(qcRow)[0] ?? '') : '';
      const integrityOk = qcVal.toLowerCase() === 'ok';
      let dbSizeBytes = 0;
      let walSizeBytes = 0;
      if (this.dbPath !== ':memory:') {
        try {
          dbSizeBytes = fs.statSync(this.dbPath).size;
        } catch {
          dbSizeBytes = 0;
        }
        try {
          walSizeBytes = fs.statSync(`${this.dbPath}-wal`).size;
        } catch {
          walSizeBytes = 0;
        }
      }
      return {
        ok: integrityOk,
        journalMode,
        integrityOk,
        dbSizeBytes,
        walSizeBytes,
      };
    } catch {
      return {
        ok: false,
        journalMode: 'error',
        integrityOk: false,
        dbSizeBytes: 0,
        walSizeBytes: 0,
      };
    }
  }

  checkpointWal(mode: 'PASSIVE' | 'FULL' | 'RESTART' | 'TRUNCATE' = 'TRUNCATE'): {
    busy: number;
    log: number;
    checkpointed: number;
  } {
    if (this.dbPath === ':memory:') {
      return { busy: 0, log: 0, checkpointed: 0 };
    }
    const row = this.db.prepare(`PRAGMA wal_checkpoint(${mode});`).get() as
      | { busy?: number; log?: number; checkpointed?: number }
      | undefined;
    return {
      busy: Number(row?.busy ?? 0),
      log: Number(row?.log ?? 0),
      checkpointed: Number(row?.checkpointed ?? 0),
    };
  }

  verifyIntegrity(): { ok: boolean; messages: string[] } {
    const rows = this.db.prepare('PRAGMA integrity_check;').all() as Array<Record<string, unknown>>;
    const messages = rows.map((r) => String(Object.values(r)[0] ?? ''));
    const ok = messages.length === 1 && messages[0].toLowerCase() === 'ok';
    return { ok, messages };
  }

  createHotBackup(targetDbPath: string): {
    backupPath: string;
    sha256: string;
    sizeBytes: number;
    integrityOk: boolean;
  } {
    const resolvedTarget = path.resolve(targetDbPath);
    fs.mkdirSync(path.dirname(resolvedTarget), { recursive: true });
    if (fs.existsSync(resolvedTarget)) {
      fs.rmSync(resolvedTarget, { force: true });
    }
    this.checkpointWal('TRUNCATE');
    const escapedPath = resolvedTarget.replace(/'/g, "''");
    this.db.exec(`VACUUM INTO '${escapedPath}';`);

    const verifyConn = new DatabaseSync(resolvedTarget);
    let integrityOk = false;
    try {
      const row = verifyConn.prepare('PRAGMA integrity_check;').get() as Record<string, unknown> | undefined;
      integrityOk = row ? String(Object.values(row)[0] ?? '').toLowerCase() === 'ok' : false;
    } finally {
      verifyConn.close();
    }

    const bytes = fs.readFileSync(resolvedTarget);
    const sha256 = crypto.createHash('sha256').update(bytes).digest('hex');
    return {
      backupPath: resolvedTarget,
      sha256,
      sizeBytes: bytes.byteLength,
      integrityOk,
    };
  }

  private isClosed = false;

  close(): void {
    if (this.isClosed) return;
    this.isClosed = true;
    try {
      this.db.close();
    } catch {
      // Ignore if already closed
    }
  }
}
