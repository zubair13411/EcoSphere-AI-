-- EcoSphere AI — Core PostgreSQL Schema Migration (001_core_142_tables.sql)
-- Auto-generated directly from live SQLite schema: 142 tables, 91 indexes
-- Compatible with Google Cloud SQL for PostgreSQL and embedded PGlite PostgreSQL.

-- ============================================================
-- TABLES (topologically ordered by foreign-key dependencies)
-- ============================================================

-- Table: anomaly_analysis_runs
CREATE TABLE IF NOT EXISTS anomaly_analysis_runs ( id TEXT PRIMARY KEY, requested_by_uid TEXT NOT NULL, device_id TEXT NOT NULL, measurement_type TEXT NOT NULL, analysis_mode TEXT NOT NULL, algorithms_json TEXT NOT NULL, parameters_json TEXT NOT NULL, input_sample_count BIGINT NOT NULL, eligible_sample_count BIGINT NOT NULL, excluded_sample_count BIGINT NOT NULL, baseline_status TEXT NOT NULL, result_summary_json TEXT NOT NULL, model_version TEXT NOT NULL, execution_status TEXT NOT NULL, started_at TEXT NOT NULL, completed_at TEXT NOT NULL, error_code TEXT );

-- Table: anomaly_feedback
CREATE TABLE IF NOT EXISTS anomaly_feedback ( id TEXT PRIMARY KEY, event_id TEXT NOT NULL, actor_uid TEXT NOT NULL, actor_display TEXT NOT NULL, decision TEXT NOT NULL, explanation TEXT NOT NULL, supporting_measurement_ids_json TEXT NOT NULL, created_at TEXT NOT NULL );

-- Table: anomaly_model_profiles
CREATE TABLE IF NOT EXISTS anomaly_model_profiles ( id TEXT PRIMARY KEY, device_id TEXT NOT NULL, measurement_type TEXT NOT NULL, unit TEXT NOT NULL DEFAULT '', baseline_status TEXT NOT NULL DEFAULT 'NOT_INITIALIZED', baseline_median DOUBLE PRECISION NOT NULL DEFAULT 0, baseline_mad DOUBLE PRECISION NOT NULL DEFAULT 0, baseline_sample_count BIGINT NOT NULL DEFAULT 0, baseline_window_start TEXT NOT NULL DEFAULT '', baseline_window_end TEXT NOT NULL DEFAULT '', model_version TEXT NOT NULL DEFAULT '1.0.0', last_analysis_at TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL, updated_at TEXT NOT NULL, UNIQUE(device_id, measurement_type) );

-- Table: appeals
CREATE TABLE IF NOT EXISTS appeals ( id TEXT PRIMARY KEY, report_id TEXT NOT NULL, dispute_id TEXT, appellant_uid TEXT NOT NULL, grounds TEXT NOT NULL, status TEXT NOT NULL, resolution TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL );

-- Table: audit_events
CREATE TABLE IF NOT EXISTS audit_events ( id TEXT PRIMARY KEY, actor_uid TEXT NOT NULL, actor_display TEXT NOT NULL, action TEXT NOT NULL, target_type TEXT NOT NULL, target_id TEXT NOT NULL, reason TEXT NOT NULL, metadata_json TEXT NOT NULL, created_at TEXT NOT NULL );

-- Table: calibration_records
CREATE TABLE IF NOT EXISTS calibration_records ( id TEXT PRIMARY KEY, device_id TEXT NOT NULL, owner_uid TEXT NOT NULL, calibration_date TEXT NOT NULL, valid_until TEXT, result TEXT NOT NULL, payload_json TEXT NOT NULL, created_at TEXT NOT NULL , parameter TEXT NOT NULL DEFAULT '', calibration_error_pct DOUBLE PRECISION, acceptance_tolerance_pct DOUBLE PRECISION);

-- Table: comparison_groups
CREATE TABLE IF NOT EXISTS comparison_groups ( id TEXT PRIMARY KEY, owner_uid TEXT NOT NULL, owner_display TEXT NOT NULL, name TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', study_ref TEXT NOT NULL DEFAULT '', intervention_id TEXT, objective TEXT NOT NULL DEFAULT '', parameter_code TEXT NOT NULL, canonical_unit TEXT NOT NULL DEFAULT '', before_start TEXT NOT NULL, before_end TEXT NOT NULL, after_start TEXT NOT NULL, after_end TEXT NOT NULL, timezone TEXT NOT NULL DEFAULT 'UTC', f04_connectivity_id TEXT, inclusion_criteria_json TEXT NOT NULL DEFAULT '{}', thresholds_json TEXT NOT NULL DEFAULT '{}', weights_json TEXT NOT NULL DEFAULT '{}', status TEXT NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'IN_REVIEW', 'APPROVED', 'REJECTED', 'CHANGES_REQUESTED', 'ARCHIVED')), version BIGINT NOT NULL DEFAULT 1, created_at TEXT NOT NULL, updated_at TEXT NOT NULL );

-- Table: comparison_assessments
CREATE TABLE IF NOT EXISTS comparison_assessments ( id TEXT PRIMARY KEY, group_id TEXT NOT NULL REFERENCES comparison_groups(id) ON DELETE CASCADE, site_id TEXT NOT NULL, treatment_site_id TEXT, assessment_version BIGINT NOT NULL DEFAULT 1, scoring_model_version TEXT NOT NULL, aggregate_score DOUBLE PRECISION, effective_weight_sum DOUBLE PRECISION NOT NULL DEFAULT 0, eligibility_status TEXT NOT NULL CHECK (eligibility_status IN ('ELIGIBLE', 'PROVISIONALLY_ELIGIBLE', 'REQUIRES_REVIEW', 'INSUFFICIENT_DATA', 'INELIGIBLE', 'ASSESSMENT_UNAVAILABLE')), baseline_evidence_status TEXT NOT NULL CHECK (baseline_evidence_status IN ('EVALUATED', 'INSUFFICIENT_BASELINE_EVIDENCE')), disqualifiers_json TEXT NOT NULL DEFAULT '[]', dimensions_json TEXT NOT NULL DEFAULT '[]', thresholds_json TEXT NOT NULL DEFAULT '{}', weights_json TEXT NOT NULL DEFAULT '{}', warnings_json TEXT NOT NULL DEFAULT '[]', missing_info_json TEXT NOT NULL DEFAULT '[]', assessed_by_uid TEXT NOT NULL, assessed_at TEXT NOT NULL, is_current BIGINT NOT NULL DEFAULT 1 );

-- Table: comparison_audit_events
CREATE TABLE IF NOT EXISTS comparison_audit_events ( id TEXT PRIMARY KEY, group_id TEXT, dataset_id TEXT, actor_uid TEXT NOT NULL, actor_display TEXT NOT NULL, action TEXT NOT NULL, detail_json TEXT NOT NULL DEFAULT '{}', created_at TEXT NOT NULL );

-- Table: comparison_datasets
CREATE TABLE IF NOT EXISTS comparison_datasets ( id TEXT PRIMARY KEY, group_id TEXT NOT NULL REFERENCES comparison_groups(id) ON DELETE CASCADE, version BIGINT NOT NULL DEFAULT 1, name TEXT NOT NULL, parameter_code TEXT NOT NULL, canonical_unit TEXT NOT NULL, before_start TEXT NOT NULL, before_end TEXT NOT NULL, after_start TEXT NOT NULL, after_end TEXT NOT NULL, treatment_site_ids_json TEXT NOT NULL DEFAULT '[]', comparison_site_ids_json TEXT NOT NULL DEFAULT '[]', source_assessment_ids_json TEXT NOT NULL DEFAULT '[]', applied_filters_json TEXT NOT NULL DEFAULT '{}', coverage_summary_json TEXT NOT NULL DEFAULT '{}', quality_status TEXT NOT NULL CHECK (quality_status IN ('VERIFIED', 'WARNINGS_PRESENT', 'INCOMPLETE', 'INELIGIBLE')), status TEXT NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'IN_REVIEW', 'APPROVED', 'REJECTED', 'CHANGES_REQUESTED', 'SUPERSEDED')), sha256 TEXT NOT NULL, included_refs_json TEXT NOT NULL DEFAULT '[]', excluded_refs_json TEXT NOT NULL DEFAULT '[]', provenance_json TEXT NOT NULL DEFAULT '{}', f07_handoff_status TEXT NOT NULL DEFAULT 'NOT_SENT' CHECK (f07_handoff_status IN ('NOT_SENT', 'READY', 'HANDED_OFF', 'BLOCKED')), f07_dataset_id TEXT, f07_evaluation_id TEXT, f07_handed_off_at TEXT, reviewed_by_uid TEXT, reviewed_at TEXT, review_reason TEXT, created_by_uid TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, UNIQUE(group_id, version) );

-- Table: comparison_group_sites
CREATE TABLE IF NOT EXISTS comparison_group_sites ( id TEXT PRIMARY KEY, group_id TEXT NOT NULL REFERENCES comparison_groups(id) ON DELETE CASCADE, site_id TEXT NOT NULL, source_entity TEXT NOT NULL CHECK (source_entity IN ('impact_sites', 'monitoring_stations', 'environmental_devices', 'soil_sites')), site_name TEXT NOT NULL, site_role TEXT NOT NULL CHECK (site_role IN ('TREATMENT', 'CANDIDATE_COMPARISON', 'APPROVED_COMPARISON', 'REJECTED_COMPARISON')), added_by_uid TEXT NOT NULL, notes TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL, updated_at TEXT NOT NULL, UNIQUE(group_id, site_id) );

-- Table: comparison_reviews
CREATE TABLE IF NOT EXISTS comparison_reviews ( id TEXT PRIMARY KEY, group_id TEXT NOT NULL REFERENCES comparison_groups(id) ON DELETE CASCADE, dataset_id TEXT, action TEXT NOT NULL CHECK (action IN ('SUBMIT_REVIEW', 'APPROVE', 'REJECT', 'REQUEST_CHANGES', 'F07_HANDOFF')), decision TEXT NOT NULL, reason TEXT NOT NULL DEFAULT '', actor_uid TEXT NOT NULL, actor_display TEXT NOT NULL, actor_role TEXT NOT NULL, metadata_json TEXT NOT NULL DEFAULT '{}', created_at TEXT NOT NULL );

-- Table: device_lifecycle_events
CREATE TABLE IF NOT EXISTS device_lifecycle_events ( id TEXT PRIMARY KEY, device_id TEXT NOT NULL, event_type TEXT NOT NULL CHECK (event_type IN ('REGISTERED', 'CONFIG_UPDATED', 'MAINTENANCE', 'CALIBRATION', 'TOKEN_ROTATED', 'DISABLED', 'RETIRED', 'STATION_LINKED')), actor_uid TEXT NOT NULL, actor_display TEXT NOT NULL, summary TEXT NOT NULL, details_json TEXT NOT NULL DEFAULT '{}', occurred_at TEXT NOT NULL, created_at TEXT NOT NULL );

-- Table: disputes
CREATE TABLE IF NOT EXISTS disputes ( id TEXT PRIMARY KEY, report_id TEXT NOT NULL, submitted_by_uid TEXT NOT NULL, status TEXT NOT NULL, payload_json TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL );

-- Table: watershed_models
CREATE TABLE IF NOT EXISTS watershed_models ( id TEXT PRIMARY KEY, owner_uid TEXT NOT NULL, owner_display TEXT NOT NULL, workspace_id TEXT NOT NULL DEFAULT 'default', name TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', study_area TEXT NOT NULL, crs_epsg BIGINT NOT NULL DEFAULT 4326, f04_analysis_run_id TEXT, f04_watershed_id TEXT, dem_dataset_id TEXT, f03_analysis_run_id TEXT, status TEXT NOT NULL DEFAULT 'DRAFT', calibration_status TEXT NOT NULL DEFAULT 'UNCALIBRATED', validation_status TEXT NOT NULL DEFAULT 'NOT_VALIDATED', model_version BIGINT NOT NULL DEFAULT 1, is_archived BIGINT NOT NULL DEFAULT 0, boundary_geojson_json TEXT, config_json TEXT NOT NULL, provenance_json TEXT NOT NULL, validation_summary_json TEXT NOT NULL DEFAULT '{}', created_at TEXT NOT NULL, updated_at TEXT NOT NULL );

-- Table: drainage_networks
CREATE TABLE IF NOT EXISTS drainage_networks ( id TEXT PRIMARY KEY, model_id TEXT NOT NULL UNIQUE, origin_type TEXT NOT NULL, name TEXT NOT NULL, crs_epsg BIGINT NOT NULL DEFAULT 4326, is_verified BIGINT NOT NULL DEFAULT 0, validation_json TEXT NOT NULL DEFAULT '{}', metadata_json TEXT NOT NULL DEFAULT '{}', created_at TEXT NOT NULL, updated_at TEXT NOT NULL, FOREIGN KEY (model_id) REFERENCES watershed_models(id) ON DELETE CASCADE );

-- Table: drainage_conduits
CREATE TABLE IF NOT EXISTS drainage_conduits ( id TEXT PRIMARY KEY, model_id TEXT NOT NULL, network_id TEXT NOT NULL, conduit_code TEXT NOT NULL, from_node_code TEXT NOT NULL, to_node_code TEXT NOT NULL, length_m DOUBLE PRECISION NOT NULL, shape TEXT NOT NULL DEFAULT 'CIRCULAR', geom1_m DOUBLE PRECISION NOT NULL DEFAULT 1.0, geom2_m DOUBLE PRECISION NOT NULL DEFAULT 0, roughness DOUBLE PRECISION NOT NULL DEFAULT 0.015, slope_pct DOUBLE PRECISION, provenance_label TEXT NOT NULL, metadata_json TEXT NOT NULL DEFAULT '{}', UNIQUE(model_id, conduit_code), FOREIGN KEY (model_id) REFERENCES watershed_models(id) ON DELETE CASCADE, FOREIGN KEY (network_id) REFERENCES drainage_networks(id) ON DELETE CASCADE );

-- Table: drainage_nodes
CREATE TABLE IF NOT EXISTS drainage_nodes ( id TEXT PRIMARY KEY, model_id TEXT NOT NULL, network_id TEXT NOT NULL, node_code TEXT NOT NULL, node_type TEXT NOT NULL, lat DOUBLE PRECISION NOT NULL, lng DOUBLE PRECISION NOT NULL, invert_elev_m DOUBLE PRECISION NOT NULL, max_depth_m DOUBLE PRECISION NOT NULL, init_depth_m DOUBLE PRECISION NOT NULL DEFAULT 0, storage_area_m2 DOUBLE PRECISION, boundary_condition TEXT DEFAULT 'FREE', provenance_label TEXT NOT NULL, metadata_json TEXT NOT NULL DEFAULT '{}', UNIQUE(model_id, node_code), FOREIGN KEY (model_id) REFERENCES watershed_models(id) ON DELETE CASCADE, FOREIGN KEY (network_id) REFERENCES drainage_networks(id) ON DELETE CASCADE );

-- Table: environmental_alerts
CREATE TABLE IF NOT EXISTS environmental_alerts ( id TEXT PRIMARY KEY, device_id TEXT NOT NULL, owner_uid TEXT NOT NULL, status TEXT NOT NULL, severity TEXT NOT NULL, condition_type TEXT NOT NULL, source_measurement_id TEXT, payload_json TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL );

-- Table: environmental_anomaly_events
CREATE TABLE IF NOT EXISTS environmental_anomaly_events ( id TEXT PRIMARY KEY, event_fingerprint TEXT NOT NULL, device_id TEXT NOT NULL, owner_uid TEXT NOT NULL, source_measurement_id TEXT NOT NULL, measurement_type TEXT NOT NULL, unit TEXT NOT NULL, anomaly_type TEXT NOT NULL, detection_method TEXT NOT NULL, anomaly_score DOUBLE PRECISION NOT NULL, review_priority TEXT NOT NULL, interpretation_status TEXT NOT NULL DEFAULT 'CANDIDATE', event_status TEXT NOT NULL DEFAULT 'OPEN', observed_value DOUBLE PRECISION NOT NULL, baseline_value DOUBLE PRECISION NOT NULL, deviation DOUBLE PRECISION NOT NULL, baseline_sample_count BIGINT NOT NULL, window_start TEXT NOT NULL, window_end TEXT NOT NULL, first_detected_at TEXT NOT NULL, last_detected_at TEXT NOT NULL, linked_alert_id TEXT, explanation TEXT NOT NULL, payload_json TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL );

-- Table: environmental_devices
CREATE TABLE IF NOT EXISTS environmental_devices ( device_id TEXT PRIMARY KEY, owner_uid TEXT NOT NULL, category TEXT NOT NULL, operational_status TEXT NOT NULL, calibration_status TEXT NOT NULL, credential_hash TEXT NOT NULL, payload_json TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL , mode TEXT NOT NULL DEFAULT 'PHYSICAL', station_id TEXT, retired_at TEXT);

-- Table: environmental_measurements
CREATE TABLE IF NOT EXISTS environmental_measurements ( id TEXT PRIMARY KEY, device_id TEXT NOT NULL, measurement_id TEXT NOT NULL, owner_uid TEXT NOT NULL, measurement_type TEXT NOT NULL, measured_at TEXT NOT NULL, received_at TEXT NOT NULL, validation_status TEXT NOT NULL, data_origin TEXT NOT NULL, payload_json TEXT NOT NULL, site_id TEXT NOT NULL DEFAULT '', sample_id TEXT NOT NULL DEFAULT '', campaign_id TEXT NOT NULL DEFAULT '', canonical_value DOUBLE PRECISION, canonical_unit TEXT NOT NULL DEFAULT '', original_value DOUBLE PRECISION, original_unit TEXT NOT NULL DEFAULT '', source_system TEXT NOT NULL DEFAULT 'TELEMETRY', updated_at TEXT NOT NULL DEFAULT '', UNIQUE(device_id, measurement_id) );

-- Table: evidence_assessments
CREATE TABLE IF NOT EXISTS evidence_assessments ( report_id TEXT PRIMARY KEY, payload_json TEXT NOT NULL, updated_at TEXT NOT NULL );

-- Table: evidence_ledger
CREATE TABLE IF NOT EXISTS evidence_ledger ( id TEXT PRIMARY KEY, sequence_number BIGINT NOT NULL UNIQUE CHECK(sequence_number >= 1), idempotency_key TEXT UNIQUE, event_type TEXT NOT NULL, source_type TEXT NOT NULL, source_record_id TEXT NOT NULL, actor_id TEXT NOT NULL, actor_role TEXT NOT NULL, occurred_at TEXT, recorded_at TEXT NOT NULL, schema_version TEXT NOT NULL, canonicalization_version TEXT NOT NULL, canonical_payload TEXT NOT NULL, payload_hash TEXT NOT NULL, previous_hash TEXT NOT NULL, current_hash TEXT NOT NULL, metadata_json TEXT NOT NULL DEFAULT '{}', supersedes_event_id TEXT );

-- Table: evidence_ledger_backups
CREATE TABLE IF NOT EXISTS evidence_ledger_backups ( id TEXT PRIMARY KEY, snapshot_dir TEXT NOT NULL, sqlite_path TEXT NOT NULL, sqlite_sha256 TEXT NOT NULL, size_bytes BIGINT NOT NULL, highest_sequence_number BIGINT NOT NULL, latest_event_hash TEXT NOT NULL, sqlite_integrity_ok BIGINT NOT NULL, ledger_verification_status TEXT NOT NULL, external_retention_note TEXT NOT NULL, created_by_uid TEXT NOT NULL, created_at TEXT NOT NULL );

-- Table: evidence_ledger_checkpoints
CREATE TABLE IF NOT EXISTS evidence_ledger_checkpoints ( id TEXT PRIMARY KEY, ledger_id TEXT NOT NULL, highest_sequence_number BIGINT NOT NULL, latest_event_id TEXT, latest_event_hash TEXT NOT NULL, event_count BIGINT NOT NULL, checkpoint_schema_version TEXT NOT NULL, verification_status TEXT NOT NULL, signature_status TEXT NOT NULL, signature_algorithm TEXT, signature_b64 TEXT, public_key_fingerprint TEXT, storage_file TEXT, created_by_uid TEXT NOT NULL, created_at TEXT NOT NULL );

-- Table: evidence_ledger_exports
CREATE TABLE IF NOT EXISTS evidence_ledger_exports ( id TEXT PRIMARY KEY, format TEXT NOT NULL, file_name TEXT NOT NULL, safe_storage_name TEXT NOT NULL, mime_type TEXT NOT NULL, size_bytes BIGINT NOT NULL, sha256 TEXT NOT NULL, is_complete_ledger BIGINT NOT NULL, event_count BIGINT NOT NULL, range_start BIGINT, range_end BIGINT, checkpoint_id TEXT, created_by_uid TEXT NOT NULL, created_at TEXT NOT NULL );

-- Table: evidence_ledger_outbox
CREATE TABLE IF NOT EXISTS evidence_ledger_outbox ( id TEXT PRIMARY KEY, idempotency_key TEXT NOT NULL UNIQUE, event_type TEXT NOT NULL, source_type TEXT NOT NULL, source_record_id TEXT NOT NULL, payload_json TEXT NOT NULL, actor_id TEXT NOT NULL, actor_role TEXT NOT NULL, occurred_at TEXT, metadata_json TEXT NOT NULL DEFAULT '{}', supersedes_event_id TEXT, status TEXT NOT NULL DEFAULT 'PENDING', attempts BIGINT NOT NULL DEFAULT 0, last_error TEXT, committed_event_id TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL );

-- Table: evidence_ledger_security_events
CREATE TABLE IF NOT EXISTS evidence_ledger_security_events ( id TEXT PRIMARY KEY, actor_uid TEXT NOT NULL, actor_role TEXT NOT NULL, event_category TEXT NOT NULL, action TEXT NOT NULL, outcome TEXT NOT NULL, target_type TEXT, target_id TEXT, detail_json TEXT NOT NULL DEFAULT '{}', created_at TEXT NOT NULL );

-- Table: evidence_ledger_verifications
CREATE TABLE IF NOT EXISTS evidence_ledger_verifications ( id TEXT PRIMARY KEY, mode TEXT NOT NULL, status TEXT NOT NULL, first_invalid_sequence BIGINT, affected_event_id TEXT, expected_hash TEXT, actual_hash TEXT, failure_category TEXT, total_examined BIGINT NOT NULL, valid_count BIGINT NOT NULL, invalid_count BIGINT NOT NULL, unsupported_count BIGINT NOT NULL, range_start BIGINT, range_end BIGINT, source_type TEXT, source_record_id TEXT, checkpoint_id TEXT, summary_message TEXT NOT NULL, result_json TEXT NOT NULL, triggered_by_uid TEXT NOT NULL, verified_at TEXT NOT NULL );

-- Table: evidence_metadata
CREATE TABLE IF NOT EXISTS evidence_metadata ( id TEXT PRIMARY KEY, report_id TEXT NOT NULL, owner_uid TEXT NOT NULL, original_file_name TEXT NOT NULL, safe_storage_name TEXT NOT NULL, mime_type TEXT NOT NULL, size_bytes BIGINT NOT NULL, sha256 TEXT NOT NULL, exif_stripped BIGINT NOT NULL, original_path TEXT NOT NULL, public_path TEXT, created_at TEXT NOT NULL );

-- Table: f20_audit_events
CREATE TABLE IF NOT EXISTS f20_audit_events ( id TEXT PRIMARY KEY, pilot_id TEXT, actor_uid TEXT NOT NULL, actor_name TEXT NOT NULL DEFAULT '', action TEXT NOT NULL, entity_type TEXT NOT NULL, entity_id TEXT NOT NULL, detail_json TEXT NOT NULL DEFAULT '{}', created_at TEXT NOT NULL );

-- Table: f20_pilot_projects
CREATE TABLE IF NOT EXISTS f20_pilot_projects ( id TEXT PRIMARY KEY, owner_uid TEXT NOT NULL, owner_name TEXT NOT NULL DEFAULT '', organization TEXT NOT NULL DEFAULT '', title TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', environmental_domain TEXT NOT NULL DEFAULT 'Water', objectives_json TEXT NOT NULL DEFAULT '[]', research_questions_json TEXT NOT NULL DEFAULT '[]', intended_outcomes_json TEXT NOT NULL DEFAULT '[]', deployment_scope TEXT NOT NULL DEFAULT 'PILOT', start_date TEXT, monitoring_duration_months BIGINT NOT NULL DEFAULT 6, visibility TEXT NOT NULL DEFAULT 'PRIVATE' CHECK (visibility IN ('PRIVATE', 'ORGANIZATION', 'PUBLIC')), collaborator_uids_json TEXT NOT NULL DEFAULT '[]', status TEXT NOT NULL DEFAULT 'DRAFT', source_pilot_id TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL );

-- Table: f20_blueprints
CREATE TABLE IF NOT EXISTS f20_blueprints ( id TEXT PRIMARY KEY, pilot_id TEXT NOT NULL UNIQUE REFERENCES f20_pilot_projects(id) ON DELETE CASCADE, current_version BIGINT NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'DRAFT', title TEXT NOT NULL, approved_by_uid TEXT, approved_by_name TEXT, approved_at TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL );

-- Table: f20_blueprint_versions
CREATE TABLE IF NOT EXISTS f20_blueprint_versions ( id TEXT PRIMARY KEY, blueprint_id TEXT NOT NULL REFERENCES f20_blueprints(id) ON DELETE CASCADE, pilot_id TEXT NOT NULL REFERENCES f20_pilot_projects(id) ON DELETE CASCADE, version BIGINT NOT NULL, status TEXT NOT NULL, template_version TEXT NOT NULL, generator_version TEXT NOT NULL, change_summary TEXT NOT NULL DEFAULT '', author_uid TEXT NOT NULL, author_name TEXT NOT NULL DEFAULT '', package_json TEXT NOT NULL, blueprint_markdown TEXT NOT NULL, monitoring_protocol_markdown TEXT NOT NULL, markdown_sha256 TEXT NOT NULL, section_overrides_json TEXT NOT NULL DEFAULT '{}', created_at TEXT NOT NULL, UNIQUE(blueprint_id, version) );

-- Table: f20_budget_items
CREATE TABLE IF NOT EXISTS f20_budget_items ( id TEXT PRIMARY KEY, pilot_id TEXT NOT NULL REFERENCES f20_pilot_projects(id) ON DELETE CASCADE, name TEXT NOT NULL, category TEXT NOT NULL, expense_type TEXT NOT NULL DEFAULT 'OPEX', recurrence TEXT NOT NULL DEFAULT 'INITIAL', quantity DOUBLE PRECISION NOT NULL DEFAULT 1, unit TEXT NOT NULL DEFAULT 'unit', unit_price DOUBLE PRECISION, currency TEXT NOT NULL DEFAULT 'USD', supplier_or_source TEXT NOT NULL DEFAULT '', price_date TEXT, cost_confidence TEXT NOT NULL DEFAULT 'USER_ESTIMATE', phase TEXT NOT NULL DEFAULT '', notes TEXT NOT NULL DEFAULT '', scenario_tier TEXT NOT NULL DEFAULT 'STANDARD', created_at TEXT NOT NULL );

-- Table: f20_budget_profiles
CREATE TABLE IF NOT EXISTS f20_budget_profiles ( pilot_id TEXT PRIMARY KEY REFERENCES f20_pilot_projects(id) ON DELETE CASCADE, currency TEXT NOT NULL DEFAULT 'USD', total_available_budget DOUBLE PRECISION, funding_source TEXT NOT NULL DEFAULT '', budget_period_months BIGINT NOT NULL DEFAULT 6, contingency_percent DOUBLE PRECISION NOT NULL DEFAULT 0, tax_percent DOUBLE PRECISION NOT NULL DEFAULT 0, exchange_rates_json TEXT NOT NULL DEFAULT '{}', updated_at TEXT NOT NULL );

-- Table: f20_document_exports
CREATE TABLE IF NOT EXISTS f20_document_exports ( id TEXT PRIMARY KEY, pilot_id TEXT NOT NULL REFERENCES f20_pilot_projects(id) ON DELETE CASCADE, blueprint_id TEXT NOT NULL, version BIGINT NOT NULL, export_type TEXT NOT NULL, file_name TEXT NOT NULL, mime_type TEXT NOT NULL, size_bytes BIGINT NOT NULL, sha256 TEXT NOT NULL, storage_path TEXT NOT NULL, created_by_uid TEXT NOT NULL, created_at TEXT NOT NULL );

-- Table: f20_env_observations
CREATE TABLE IF NOT EXISTS f20_env_observations ( id TEXT PRIMARY KEY, pilot_id TEXT NOT NULL REFERENCES f20_pilot_projects(id) ON DELETE CASCADE, parameter_name TEXT NOT NULL, domain TEXT NOT NULL DEFAULT 'water', value DOUBLE PRECISION, text_value TEXT, unit TEXT NOT NULL DEFAULT '', observed_at TEXT, sampling_location TEXT NOT NULL DEFAULT '', measurement_method TEXT NOT NULL DEFAULT '', data_source TEXT NOT NULL DEFAULT 'manual_input', source_module TEXT, source_record_id TEXT, instrument_ref TEXT, qa_qc_status TEXT NOT NULL DEFAULT 'UNVERIFIED', uncertainty TEXT, reference_min DOUBLE PRECISION, reference_max DOUBLE PRECISION, reference_source TEXT, notes TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL );

-- Table: f20_generation_jobs
CREATE TABLE IF NOT EXISTS f20_generation_jobs ( id TEXT PRIMARY KEY, pilot_id TEXT NOT NULL REFERENCES f20_pilot_projects(id) ON DELETE CASCADE, blueprint_id TEXT, idempotency_key TEXT, status TEXT NOT NULL, requested_by_uid TEXT NOT NULL, error_message TEXT, resulting_version BIGINT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, UNIQUE(pilot_id, idempotency_key) );

-- Table: f20_infrastructure_inventory
CREATE TABLE IF NOT EXISTS f20_infrastructure_inventory ( id TEXT PRIMARY KEY, pilot_id TEXT NOT NULL REFERENCES f20_pilot_projects(id) ON DELETE CASCADE, name TEXT NOT NULL, category TEXT NOT NULL, quantity_available DOUBLE PRECISION NOT NULL DEFAULT 0, quantity_required DOUBLE PRECISION NOT NULL DEFAULT 0, unit TEXT NOT NULL DEFAULT 'unit', status TEXT NOT NULL DEFAULT 'UNKNOWN', condition TEXT NOT NULL DEFAULT '', capacity TEXT NOT NULL DEFAULT '', location TEXT NOT NULL DEFAULT '', owner TEXT NOT NULL DEFAULT '', maintenance_notes TEXT NOT NULL DEFAULT '', unit_cost DOUBLE PRECISION, currency TEXT, cost_source TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL );

-- Table: f20_monitoring_locations
CREATE TABLE IF NOT EXISTS f20_monitoring_locations ( id TEXT PRIMARY KEY, pilot_id TEXT NOT NULL REFERENCES f20_pilot_projects(id) ON DELETE CASCADE, name TEXT NOT NULL, latitude DOUBLE PRECISION NOT NULL, longitude DOUBLE PRECISION NOT NULL, purpose TEXT NOT NULL DEFAULT '', parameters_json TEXT NOT NULL DEFAULT '[]', access_requirements TEXT NOT NULL DEFAULT '', existing_infrastructure TEXT NOT NULL DEFAULT '', station_status TEXT NOT NULL DEFAULT 'USER_PROPOSED', created_at TEXT NOT NULL );

-- Table: f20_monitoring_requirements
CREATE TABLE IF NOT EXISTS f20_monitoring_requirements ( id TEXT PRIMARY KEY, pilot_id TEXT NOT NULL REFERENCES f20_pilot_projects(id) ON DELETE CASCADE, parameter_id TEXT NOT NULL DEFAULT '', parameter_name TEXT NOT NULL, domain TEXT NOT NULL DEFAULT 'water', unit TEXT NOT NULL DEFAULT '', objective TEXT NOT NULL DEFAULT '', measurement_method TEXT NOT NULL DEFAULT '', sampling_method TEXT NOT NULL DEFAULT '', frequency_per_month DOUBLE PRECISION, frequency_label TEXT NOT NULL DEFAULT '', location_ids_json TEXT NOT NULL DEFAULT '[]', instrument_category TEXT NOT NULL DEFAULT '', requires_lab BIGINT NOT NULL DEFAULT 0, qa_qc_notes TEXT NOT NULL DEFAULT '', responsible_role TEXT NOT NULL DEFAULT 'Monitoring Coordinator', method_reference_status TEXT NOT NULL DEFAULT 'EXPERT_CONFIRMATION_REQUIRED', method_reference TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL );

-- Table: f20_pilot_sites
CREATE TABLE IF NOT EXISTS f20_pilot_sites ( id TEXT PRIMARY KEY, pilot_id TEXT NOT NULL UNIQUE REFERENCES f20_pilot_projects(id) ON DELETE CASCADE, site_name TEXT NOT NULL, country TEXT NOT NULL DEFAULT '', region TEXT NOT NULL DEFAULT '', district TEXT NOT NULL DEFAULT '', locality TEXT NOT NULL DEFAULT '', description TEXT NOT NULL DEFAULT '', site_category TEXT NOT NULL DEFAULT 'RIVER', environmental_domain TEXT NOT NULL DEFAULT 'Water', owner_institution TEXT NOT NULL DEFAULT '', access_conditions TEXT NOT NULL DEFAULT '', collection_date TEXT, latitude DOUBLE PRECISION, longitude DOUBLE PRECISION, source_crs TEXT, boundary_geojson_json TEXT, spatial_summary_json TEXT, boundary_file_name TEXT, boundary_sha256 TEXT, updated_at TEXT NOT NULL );

-- Table: f20_replication_projects
CREATE TABLE IF NOT EXISTS f20_replication_projects ( id TEXT PRIMARY KEY, source_pilot_id TEXT NOT NULL REFERENCES f20_pilot_projects(id) ON DELETE CASCADE, source_blueprint_id TEXT NOT NULL, source_blueprint_version BIGINT NOT NULL, target_pilot_id TEXT NOT NULL REFERENCES f20_pilot_projects(id) ON DELETE CASCADE, target_blueprint_id TEXT, compatibility_verdict TEXT NOT NULL, comparison_json TEXT NOT NULL, comparison_markdown TEXT NOT NULL, checklist_markdown TEXT NOT NULL, checklist_items_json TEXT NOT NULL DEFAULT '[]', created_by_uid TEXT NOT NULL, created_at TEXT NOT NULL );

-- Table: f20_source_references
CREATE TABLE IF NOT EXISTS f20_source_references ( id TEXT PRIMARY KEY, pilot_id TEXT NOT NULL REFERENCES f20_pilot_projects(id) ON DELETE CASCADE, source_module TEXT NOT NULL, source_record_id TEXT NOT NULL, source_record_type TEXT NOT NULL DEFAULT '', title TEXT NOT NULL DEFAULT '', observed_at TEXT, updated_at TEXT, quality_status TEXT NOT NULL DEFAULT 'UNVERIFIED', availability TEXT NOT NULL DEFAULT 'AVAILABLE', summary TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL, UNIQUE(pilot_id, source_module, source_record_id) );

-- Table: hydrology_analysis_audit
CREATE TABLE IF NOT EXISTS hydrology_analysis_audit ( id TEXT PRIMARY KEY, analysis_run_id TEXT, actor_uid TEXT NOT NULL, action TEXT NOT NULL, detail_json TEXT NOT NULL, created_at TEXT NOT NULL );

-- Table: hydrology_analysis_runs
CREATE TABLE IF NOT EXISTS hydrology_analysis_runs ( id TEXT PRIMARY KEY, owner_uid TEXT NOT NULL, owner_display TEXT NOT NULL, title TEXT NOT NULL, aoi_label TEXT NOT NULL, bbox_json TEXT NOT NULL, crs_epsg BIGINT NOT NULL, area_km2 DOUBLE PRECISION NOT NULL, provider_id TEXT NOT NULL, dataset_id TEXT, status TEXT NOT NULL, confidence_category TEXT NOT NULL, payload_json TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL );

-- Table: hydrology_artifacts
CREATE TABLE IF NOT EXISTS hydrology_artifacts ( id TEXT PRIMARY KEY, analysis_run_id TEXT NOT NULL, kind TEXT NOT NULL, label TEXT NOT NULL, file_name TEXT NOT NULL, safe_storage_name TEXT NOT NULL, mime_type TEXT NOT NULL, size_bytes BIGINT NOT NULL, sha256 TEXT NOT NULL, bbox_json TEXT, crs_epsg BIGINT, created_at TEXT NOT NULL, FOREIGN KEY (analysis_run_id) REFERENCES hydrology_analysis_runs(id) ON DELETE CASCADE );

-- Table: hydrology_connectivity_results
CREATE TABLE IF NOT EXISTS hydrology_connectivity_results ( connectivity_id TEXT PRIMARY KEY, analysis_run_id TEXT NOT NULL, owner_uid TEXT NOT NULL, status TEXT NOT NULL, confidence_category TEXT NOT NULL, payload_json TEXT NOT NULL, created_at TEXT NOT NULL, FOREIGN KEY (analysis_run_id) REFERENCES hydrology_analysis_runs(id) ON DELETE CASCADE );

-- Table: hydrology_dem_sources
CREATE TABLE IF NOT EXISTS hydrology_dem_sources ( dataset_id TEXT PRIMARY KEY, owner_uid TEXT, provider_id TEXT NOT NULL, product_name TEXT NOT NULL, resolution_m DOUBLE PRECISION NOT NULL, bbox_json TEXT NOT NULL, sha256 TEXT NOT NULL, is_user_upload BIGINT NOT NULL DEFAULT 0, metadata_json TEXT NOT NULL, created_at TEXT NOT NULL );

-- Table: hydrology_dem_artifacts
CREATE TABLE IF NOT EXISTS hydrology_dem_artifacts ( id TEXT PRIMARY KEY, dataset_id TEXT NOT NULL, safe_storage_name TEXT NOT NULL, mime_type TEXT NOT NULL, size_bytes BIGINT NOT NULL, sha256 TEXT NOT NULL, created_at TEXT NOT NULL, FOREIGN KEY (dataset_id) REFERENCES hydrology_dem_sources(dataset_id) ON DELETE CASCADE );

-- Table: hydrology_jobs
CREATE TABLE IF NOT EXISTS hydrology_jobs ( id TEXT PRIMARY KEY, owner_uid TEXT NOT NULL, job_type TEXT NOT NULL, status TEXT NOT NULL, progress_pct BIGINT NOT NULL DEFAULT 0, current_stage_message TEXT NOT NULL DEFAULT '', analysis_run_id TEXT, idempotency_key TEXT, parameters_json TEXT NOT NULL DEFAULT '{}', error_json TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL );

-- Table: hydrology_job_events
CREATE TABLE IF NOT EXISTS hydrology_job_events ( id TEXT PRIMARY KEY, job_id TEXT NOT NULL, status TEXT NOT NULL, progress_pct BIGINT NOT NULL, message TEXT NOT NULL, created_at TEXT NOT NULL, FOREIGN KEY (job_id) REFERENCES hydrology_jobs(id) ON DELETE CASCADE );

-- Table: hydrology_stream_networks
CREATE TABLE IF NOT EXISTS hydrology_stream_networks ( network_id TEXT PRIMARY KEY, analysis_run_id TEXT NOT NULL, origin TEXT NOT NULL, threshold_km2 DOUBLE PRECISION NOT NULL, reach_count BIGINT NOT NULL, max_strahler_order BIGINT NOT NULL, payload_json TEXT NOT NULL, created_at TEXT NOT NULL, FOREIGN KEY (analysis_run_id) REFERENCES hydrology_analysis_runs(id) ON DELETE CASCADE );

-- Table: hydrology_terrain_products
CREATE TABLE IF NOT EXISTS hydrology_terrain_products ( id TEXT PRIMARY KEY, analysis_run_id TEXT NOT NULL, conditioning_method TEXT NOT NULL, flow_algorithm TEXT NOT NULL, stats_json TEXT NOT NULL, quality_json TEXT NOT NULL, created_at TEXT NOT NULL, FOREIGN KEY (analysis_run_id) REFERENCES hydrology_analysis_runs(id) ON DELETE CASCADE );

-- Table: hydrology_watersheds
CREATE TABLE IF NOT EXISTS hydrology_watersheds ( watershed_id TEXT PRIMARY KEY, analysis_run_id TEXT NOT NULL, owner_uid TEXT NOT NULL, label TEXT NOT NULL, area_km2 DOUBLE PRECISION NOT NULL, touches_dem_edge BIGINT NOT NULL DEFAULT 0, payload_json TEXT NOT NULL, created_at TEXT NOT NULL, FOREIGN KEY (analysis_run_id) REFERENCES hydrology_analysis_runs(id) ON DELETE CASCADE );

-- Table: interventions
CREATE TABLE IF NOT EXISTS interventions ( id TEXT PRIMARY KEY, owner_uid TEXT NOT NULL, owner_display TEXT NOT NULL, workspace_id TEXT NOT NULL DEFAULT 'default', title TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', intervention_type TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'DRAFT', implementation_start_at TEXT, implementation_end_at TEXT, location_label TEXT NOT NULL DEFAULT '', lat DOUBLE PRECISION, lng DOUBLE PRECISION, crs_epsg BIGINT NOT NULL DEFAULT 4326, boundary_geojson_json TEXT, f04_watershed_id TEXT, f04_analysis_run_id TEXT, f03_analysis_run_id TEXT, target_parameters_json TEXT NOT NULL DEFAULT '[]', expected_outcomes_json TEXT NOT NULL DEFAULT '[]', evidence_metadata_json TEXT NOT NULL DEFAULT '{}', version BIGINT NOT NULL DEFAULT 1, is_archived BIGINT NOT NULL DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT NOT NULL , category TEXT NOT NULL DEFAULT 'other', problem TEXT NOT NULL DEFAULT '', action TEXT NOT NULL DEFAULT '', expected_outcome TEXT NOT NULL DEFAULT '', safety_permissions TEXT NOT NULL DEFAULT '', area_code TEXT, location_precision_m BIGINT, location_is_approximate BIGINT NOT NULL DEFAULT 0, stage TEXT NOT NULL DEFAULT 'DRAFT', verification_state TEXT NOT NULL DEFAULT 'NOT_SUBMITTED', lead_uid TEXT, lead_display TEXT, linked_evidence_json TEXT NOT NULL DEFAULT '[]', linked_recommendation_id TEXT, cancel_reason TEXT, lessons_learned TEXT NOT NULL DEFAULT '', unmeasurable_notes TEXT NOT NULL DEFAULT '', limitations_notes TEXT NOT NULL DEFAULT '', origin TEXT NOT NULL DEFAULT 'COMMUNITY_REPORTED', is_demo BIGINT NOT NULL DEFAULT 0, is_simulated BIGINT NOT NULL DEFAULT 0, quality TEXT NOT NULL DEFAULT 'NOT_ASSESSED', published_impact_record_id TEXT);

-- Table: impact_evaluations
CREATE TABLE IF NOT EXISTS impact_evaluations ( id TEXT PRIMARY KEY, intervention_id TEXT NOT NULL, owner_uid TEXT NOT NULL, owner_display TEXT NOT NULL, workspace_id TEXT NOT NULL DEFAULT 'default', title TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', parameter_code TEXT NOT NULL, canonical_unit TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'DRAFT', version BIGINT NOT NULL DEFAULT 1, parent_evaluation_id TEXT, study_design_json TEXT NOT NULL, model_config_json TEXT NOT NULL, data_origin_summary TEXT NOT NULL DEFAULT 'UNKNOWN', is_synthetic_test_data BIGINT NOT NULL DEFAULT 0, input_snapshot_sha256 TEXT NOT NULL DEFAULT '', input_snapshot_json TEXT NOT NULL DEFAULT '{}', random_seed BIGINT NOT NULL DEFAULT 42, engine_name TEXT NOT NULL DEFAULT 'ecosphere-baci-python', engine_version TEXT NOT NULL DEFAULT '1.0.0', f04_connectivity_id TEXT, f03_analysis_run_id TEXT, latest_result_id TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, FOREIGN KEY (intervention_id) REFERENCES interventions(id) ON DELETE CASCADE );

-- Table: impact_assumption_assessments
CREATE TABLE IF NOT EXISTS impact_assumption_assessments ( id TEXT PRIMARY KEY, evaluation_id TEXT NOT NULL, result_id TEXT, assumption_code TEXT NOT NULL, title TEXT NOT NULL, status TEXT NOT NULL, evidence_summary TEXT NOT NULL, metrics_json TEXT NOT NULL DEFAULT '{}', limitations_json TEXT NOT NULL DEFAULT '[]', assessed_by TEXT NOT NULL, created_at TEXT NOT NULL, FOREIGN KEY (evaluation_id) REFERENCES impact_evaluations(id) ON DELETE CASCADE );

-- Table: impact_audit_events
CREATE TABLE IF NOT EXISTS impact_audit_events ( id TEXT PRIMARY KEY, evaluation_id TEXT, intervention_id TEXT, actor_uid TEXT NOT NULL, actor_display TEXT NOT NULL, action TEXT NOT NULL, detail_json TEXT NOT NULL, created_at TEXT NOT NULL );

-- Table: impact_evaluation_history
CREATE TABLE IF NOT EXISTS impact_evaluation_history ( id TEXT PRIMARY KEY, evaluation_id TEXT NOT NULL, version BIGINT NOT NULL, event_type TEXT NOT NULL, actor_uid TEXT NOT NULL, actor_display TEXT NOT NULL, summary TEXT NOT NULL, snapshot_sha256 TEXT NOT NULL DEFAULT '', result_id TEXT, metadata_json TEXT NOT NULL DEFAULT '{}', created_at TEXT NOT NULL, FOREIGN KEY (evaluation_id) REFERENCES impact_evaluations(id) ON DELETE CASCADE );

-- Table: impact_evaluation_results
CREATE TABLE IF NOT EXISTS impact_evaluation_results ( id TEXT PRIMARY KEY, evaluation_id TEXT NOT NULL, version BIGINT NOT NULL, input_snapshot_sha256 TEXT NOT NULL, baci_estimate DOUBLE PRECISION, baci_standard_error DOUBLE PRECISION, ci_lower_95 DOUBLE PRECISION, ci_upper_95 DOUBLE PRECISION, test_statistic DOUBLE PRECISION, degrees_of_freedom DOUBLE PRECISION, p_value DOUBLE PRECISION, relative_change_pct DOUBLE PRECISION, primary_model_type TEXT NOT NULL, ecological_direction TEXT NOT NULL, interpretation_category TEXT NOT NULL, interpretation_summary TEXT NOT NULL, causal_qualification TEXT NOT NULL, group_summaries_json TEXT NOT NULL, models_json TEXT NOT NULL, diagnostics_json TEXT NOT NULL, time_series_json TEXT NOT NULL, warnings_json TEXT NOT NULL DEFAULT '[]', limitations_json TEXT NOT NULL DEFAULT '[]', provenance_json TEXT NOT NULL, created_at TEXT NOT NULL, FOREIGN KEY (evaluation_id) REFERENCES impact_evaluations(id) ON DELETE CASCADE );

-- Table: impact_exclusions
CREATE TABLE IF NOT EXISTS impact_exclusions ( id TEXT PRIMARY KEY, evaluation_id TEXT NOT NULL, target_type TEXT NOT NULL, target_id TEXT NOT NULL, reason_code TEXT NOT NULL, reason_detail TEXT NOT NULL, recorded_by_uid TEXT NOT NULL, created_at TEXT NOT NULL, FOREIGN KEY (evaluation_id) REFERENCES impact_evaluations(id) ON DELETE CASCADE );

-- Table: impact_observation_datasets
CREATE TABLE IF NOT EXISTS impact_observation_datasets ( id TEXT PRIMARY KEY, owner_uid TEXT NOT NULL, workspace_id TEXT NOT NULL DEFAULT 'default', name TEXT NOT NULL, source_type TEXT NOT NULL, data_origin_label TEXT NOT NULL, is_synthetic_test_data BIGINT NOT NULL DEFAULT 0, parameter_code TEXT NOT NULL, original_unit TEXT NOT NULL, canonical_unit TEXT NOT NULL, record_count BIGINT NOT NULL DEFAULT 0, sha256 TEXT NOT NULL, records_json TEXT NOT NULL, metadata_json TEXT NOT NULL DEFAULT '{}', created_at TEXT NOT NULL );

-- Table: impact_observation_selections
CREATE TABLE IF NOT EXISTS impact_observation_selections ( id TEXT PRIMARY KEY, evaluation_id TEXT NOT NULL, result_id TEXT, source_table TEXT NOT NULL, source_record_id TEXT NOT NULL, site_id TEXT NOT NULL, site_group TEXT NOT NULL, period_role TEXT NOT NULL, measured_at_utc TEXT NOT NULL, original_value DOUBLE PRECISION, original_unit TEXT, canonical_value DOUBLE PRECISION, canonical_unit TEXT, uncertainty_sd DOUBLE PRECISION, qa_status TEXT NOT NULL DEFAULT 'UNKNOWN', calibration_status TEXT NOT NULL DEFAULT 'UNKNOWN', is_synthetic_test_data BIGINT NOT NULL DEFAULT 0, status TEXT NOT NULL, exclusion_reason TEXT, flags_json TEXT NOT NULL DEFAULT '[]', created_at TEXT NOT NULL, FOREIGN KEY (evaluation_id) REFERENCES impact_evaluations(id) ON DELETE CASCADE );

-- Table: impact_records
CREATE TABLE IF NOT EXISTS impact_records ( id TEXT PRIMARY KEY, intervention_id TEXT, title TEXT NOT NULL, category TEXT NOT NULL DEFAULT 'other', indicator TEXT NOT NULL, unit TEXT NOT NULL, evidence_type TEXT NOT NULL DEFAULT 'MEASURED', before_value DOUBLE PRECISION, after_value DOUBLE PRECISION, period TEXT NOT NULL, contributors_count BIGINT, verification_state TEXT NOT NULL DEFAULT 'NOT_SUBMITTED', limitations TEXT NOT NULL DEFAULT '', origin TEXT NOT NULL DEFAULT 'COMMUNITY_REPORTED', source_name TEXT, observed_at TEXT NOT NULL, lat DOUBLE PRECISION, lng DOUBLE PRECISION, area_code TEXT, location_label TEXT NOT NULL DEFAULT '', is_demo BIGINT NOT NULL DEFAULT 0, is_simulated BIGINT NOT NULL DEFAULT 0, quality TEXT NOT NULL DEFAULT 'NOT_ASSESSED', published_by_uid TEXT, created_at TEXT NOT NULL, FOREIGN KEY (intervention_id) REFERENCES interventions(id) ON DELETE SET NULL );

-- Table: impact_report_artifacts
CREATE TABLE IF NOT EXISTS impact_report_artifacts ( id TEXT PRIMARY KEY, evaluation_id TEXT NOT NULL, result_id TEXT, owner_uid TEXT NOT NULL, format TEXT NOT NULL, file_name TEXT NOT NULL, safe_storage_name TEXT NOT NULL, mime_type TEXT NOT NULL, size_bytes BIGINT NOT NULL, sha256 TEXT NOT NULL, metadata_json TEXT NOT NULL DEFAULT '{}', created_at TEXT NOT NULL, FOREIGN KEY (evaluation_id) REFERENCES impact_evaluations(id) ON DELETE CASCADE );

-- Table: impact_sensitivity_runs
CREATE TABLE IF NOT EXISTS impact_sensitivity_runs ( id TEXT PRIMARY KEY, evaluation_id TEXT NOT NULL, owner_uid TEXT NOT NULL, scenario_label TEXT NOT NULL, scenario_type TEXT NOT NULL, config_json TEXT NOT NULL, estimate DOUBLE PRECISION, standard_error DOUBLE PRECISION, ci_lower_95 DOUBLE PRECISION, ci_upper_95 DOUBLE PRECISION, p_value DOUBLE PRECISION, delta_from_primary DOUBLE PRECISION, direction_consistent BIGINT, included_n BIGINT NOT NULL DEFAULT 0, status TEXT NOT NULL, details_json TEXT NOT NULL, created_at TEXT NOT NULL, FOREIGN KEY (evaluation_id) REFERENCES impact_evaluations(id) ON DELETE CASCADE );

-- Table: impact_sites
CREATE TABLE IF NOT EXISTS impact_sites ( id TEXT PRIMARY KEY, owner_uid TEXT NOT NULL, workspace_id TEXT NOT NULL DEFAULT 'default', site_code TEXT NOT NULL, name TEXT NOT NULL, role_hint TEXT NOT NULL DEFAULT 'UNASSIGNED', lat DOUBLE PRECISION, lng DOUBLE PRECISION, crs_epsg BIGINT NOT NULL DEFAULT 4326, watershed_id TEXT, f04_connectivity_id TEXT, hydrological_position TEXT NOT NULL DEFAULT 'UNKNOWN', baseline_characteristics_json TEXT NOT NULL DEFAULT '{}', land_cover_summary TEXT NOT NULL DEFAULT '', notes TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL, updated_at TEXT NOT NULL, UNIQUE(owner_uid, site_code) );

-- Table: impact_site_assignments
CREATE TABLE IF NOT EXISTS impact_site_assignments ( id TEXT PRIMARY KEY, evaluation_id TEXT NOT NULL, site_id TEXT NOT NULL, site_group TEXT NOT NULL, is_paired BIGINT NOT NULL DEFAULT 0, pair_group_key TEXT, comparability_score DOUBLE PRECISION, comparability_notes_json TEXT NOT NULL DEFAULT '{}', spillover_risk TEXT NOT NULL DEFAULT 'UNKNOWN', f04_relationship TEXT NOT NULL DEFAULT 'UNASSESSED', created_at TEXT NOT NULL, UNIQUE(evaluation_id, site_id), FOREIGN KEY (evaluation_id) REFERENCES impact_evaluations(id) ON DELETE CASCADE, FOREIGN KEY (site_id) REFERENCES impact_sites(id) ON DELETE CASCADE );

-- Table: impact_statistical_models
CREATE TABLE IF NOT EXISTS impact_statistical_models ( id TEXT PRIMARY KEY, evaluation_id TEXT NOT NULL, result_id TEXT NOT NULL, model_type TEXT NOT NULL, is_primary BIGINT NOT NULL DEFAULT 0, status TEXT NOT NULL, estimate DOUBLE PRECISION, standard_error DOUBLE PRECISION, ci_lower_95 DOUBLE PRECISION, ci_upper_95 DOUBLE PRECISION, test_statistic DOUBLE PRECISION, p_value DOUBLE PRECISION, details_json TEXT NOT NULL, created_at TEXT NOT NULL, FOREIGN KEY (evaluation_id) REFERENCES impact_evaluations(id) ON DELETE CASCADE, FOREIGN KEY (result_id) REFERENCES impact_evaluation_results(id) ON DELETE CASCADE );

-- Table: impact_study_periods
CREATE TABLE IF NOT EXISTS impact_study_periods ( id TEXT PRIMARY KEY, evaluation_id TEXT NOT NULL, period_role TEXT NOT NULL, label TEXT NOT NULL, start_at TEXT NOT NULL, end_at TEXT NOT NULL, timezone TEXT NOT NULL DEFAULT 'UTC', season_tag TEXT NOT NULL DEFAULT '', is_excluded BIGINT NOT NULL DEFAULT 0, exclusion_reason TEXT, created_at TEXT NOT NULL, FOREIGN KEY (evaluation_id) REFERENCES impact_evaluations(id) ON DELETE CASCADE );

-- Table: intervention_evidence
CREATE TABLE IF NOT EXISTS intervention_evidence ( id TEXT PRIMARY KEY, intervention_id TEXT NOT NULL, owner_uid TEXT NOT NULL, evidence_type TEXT NOT NULL, title TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', source_ref TEXT, captured_at TEXT, sha256 TEXT, metadata_json TEXT NOT NULL DEFAULT '{}', created_at TEXT NOT NULL, FOREIGN KEY (intervention_id) REFERENCES interventions(id) ON DELETE CASCADE );

-- Table: intervention_indicators
CREATE TABLE IF NOT EXISTS intervention_indicators ( id TEXT PRIMARY KEY, intervention_id TEXT NOT NULL, name TEXT NOT NULL, unit TEXT NOT NULL, method TEXT NOT NULL, before_value DOUBLE PRECISION, after_value DOUBLE PRECISION, measured_before_at TEXT, measured_after_at TEXT, origin TEXT NOT NULL DEFAULT 'COMMUNITY_REPORTED', is_demo BIGINT NOT NULL DEFAULT 0, is_simulated BIGINT NOT NULL DEFAULT 0, notes TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL, updated_at TEXT NOT NULL, FOREIGN KEY (intervention_id) REFERENCES interventions(id) ON DELETE CASCADE );

-- Table: intervention_milestones
CREATE TABLE IF NOT EXISTS intervention_milestones ( id TEXT PRIMARY KEY, intervention_id TEXT NOT NULL, title TEXT NOT NULL, due_date TEXT NOT NULL, owner_uid TEXT, owner_display TEXT NOT NULL, completed BIGINT NOT NULL DEFAULT 0, completed_at TEXT, sort_order BIGINT NOT NULL DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, FOREIGN KEY (intervention_id) REFERENCES interventions(id) ON DELETE CASCADE );

-- Table: intervention_participants
CREATE TABLE IF NOT EXISTS intervention_participants ( id TEXT PRIMARY KEY, intervention_id TEXT NOT NULL, user_uid TEXT NOT NULL, display_name TEXT NOT NULL, role_label TEXT NOT NULL DEFAULT 'PARTICIPANT', joined_at TEXT NOT NULL, UNIQUE(intervention_id, user_uid), FOREIGN KEY (intervention_id) REFERENCES interventions(id) ON DELETE CASCADE );

-- Table: intervention_resources
CREATE TABLE IF NOT EXISTS intervention_resources ( id TEXT PRIMARY KEY, intervention_id TEXT NOT NULL, item TEXT NOT NULL, quantity_planned TEXT NOT NULL, quantity_used TEXT, status TEXT NOT NULL DEFAULT 'ESTIMATED', notes TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL, updated_at TEXT NOT NULL, FOREIGN KEY (intervention_id) REFERENCES interventions(id) ON DELETE CASCADE );

-- Table: intervention_updates
CREATE TABLE IF NOT EXISTS intervention_updates ( id TEXT PRIMARY KEY, intervention_id TEXT NOT NULL, author_uid TEXT NOT NULL, author_display TEXT NOT NULL, entry_type TEXT NOT NULL DEFAULT 'UPDATE', message TEXT NOT NULL, origin TEXT NOT NULL DEFAULT 'COMMUNITY_REPORTED', created_at TEXT NOT NULL, FOREIGN KEY (intervention_id) REFERENCES interventions(id) ON DELETE CASCADE );

-- Table: intervention_verifications
CREATE TABLE IF NOT EXISTS intervention_verifications ( id TEXT PRIMARY KEY, intervention_id TEXT NOT NULL, reviewer_uid TEXT NOT NULL, reviewer_display TEXT NOT NULL, decision TEXT NOT NULL, notes TEXT NOT NULL, created_at TEXT NOT NULL, FOREIGN KEY (intervention_id) REFERENCES interventions(id) ON DELETE CASCADE );

-- Table: measurement_audit_events
CREATE TABLE IF NOT EXISTS measurement_audit_events ( id TEXT PRIMARY KEY, measurement_id TEXT, entity_type TEXT NOT NULL, entity_id TEXT NOT NULL, actor_uid TEXT NOT NULL, actor_display TEXT NOT NULL, action TEXT NOT NULL, detail_json TEXT NOT NULL, created_at TEXT NOT NULL );

-- Table: measurement_duplicate_reviews
CREATE TABLE IF NOT EXISTS measurement_duplicate_reviews ( id TEXT PRIMARY KEY, primary_measurement_id TEXT NOT NULL, suspected_duplicate_id TEXT NOT NULL, classification TEXT NOT NULL, match_score DOUBLE PRECISION NOT NULL, match_reason TEXT NOT NULL, status TEXT NOT NULL, resolved_by_uid TEXT, resolution_notes TEXT, payload_json TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, UNIQUE(primary_measurement_id, suspected_duplicate_id) );

-- Table: measurement_exports
CREATE TABLE IF NOT EXISTS measurement_exports ( id TEXT PRIMARY KEY, owner_uid TEXT NOT NULL, export_type TEXT NOT NULL, format TEXT NOT NULL, file_name TEXT NOT NULL, safe_storage_name TEXT NOT NULL, mime_type TEXT NOT NULL, size_bytes BIGINT NOT NULL, sha256 TEXT NOT NULL, record_count BIGINT NOT NULL, metadata_json TEXT NOT NULL, created_at TEXT NOT NULL );

-- Table: measurement_import_batches
CREATE TABLE IF NOT EXISTS measurement_import_batches ( id TEXT PRIMARY KEY, owner_uid TEXT NOT NULL, idempotency_key TEXT, filename TEXT NOT NULL, total_rows BIGINT NOT NULL, valid_rows BIGINT NOT NULL, rejected_rows BIGINT NOT NULL, duplicate_rows BIGINT NOT NULL DEFAULT 0, status TEXT NOT NULL, summary_json TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, UNIQUE(owner_uid, idempotency_key) );

-- Table: measurement_import_rows
CREATE TABLE IF NOT EXISTS measurement_import_rows ( id TEXT PRIMARY KEY, batch_id TEXT NOT NULL, row_number BIGINT NOT NULL, measurement_id TEXT, status TEXT NOT NULL, rejection_reason TEXT, raw_row_json TEXT NOT NULL, normalized_json TEXT, FOREIGN KEY (batch_id) REFERENCES measurement_import_batches(id) ON DELETE CASCADE );

-- Table: measurement_instruments
CREATE TABLE IF NOT EXISTS measurement_instruments ( id TEXT PRIMARY KEY, owner_uid TEXT NOT NULL, name TEXT NOT NULL, manufacturer TEXT NOT NULL, model TEXT NOT NULL, serial_number TEXT NOT NULL, supported_parameters_json TEXT NOT NULL, measurement_range_json TEXT NOT NULL, resolution TEXT NOT NULL, accuracy_spec TEXT NOT NULL, calibration_interval_days BIGINT NOT NULL DEFAULT 90, responsible_org TEXT NOT NULL DEFAULT '', documentation_ref TEXT NOT NULL DEFAULT '', is_active BIGINT NOT NULL DEFAULT 1, payload_json TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, UNIQUE(serial_number) );

-- Table: measurement_parameter_definitions
CREATE TABLE IF NOT EXISTS measurement_parameter_definitions ( code TEXT PRIMARY KEY, name TEXT NOT NULL, canonical_unit TEXT NOT NULL, version BIGINT NOT NULL DEFAULT 1, min_valid DOUBLE PRECISION NOT NULL, max_valid DOUBLE PRECISION NOT NULL, warn_min DOUBLE PRECISION NOT NULL, warn_max DOUBLE PRECISION NOT NULL, supported_units_json TEXT NOT NULL, metadata_json TEXT NOT NULL, updated_by_uid TEXT NOT NULL, updated_at TEXT NOT NULL );

-- Table: measurement_qa_results
CREATE TABLE IF NOT EXISTS measurement_qa_results ( id TEXT PRIMARY KEY, measurement_id TEXT NOT NULL UNIQUE, overall_status TEXT NOT NULL, rule_version TEXT NOT NULL, flags_json TEXT NOT NULL, payload_json TEXT NOT NULL, evaluated_at TEXT NOT NULL, FOREIGN KEY (measurement_id) REFERENCES environmental_measurements(id) ON DELETE CASCADE );

-- Table: measurement_replicates
CREATE TABLE IF NOT EXISTS measurement_replicates ( id TEXT PRIMARY KEY, sample_id TEXT NOT NULL, parameter TEXT NOT NULL, site_id TEXT NOT NULL DEFAULT '', total_count BIGINT NOT NULL, valid_count BIGINT NOT NULL, excluded_count BIGINT NOT NULL, payload_json TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, UNIQUE(sample_id, parameter) );

-- Table: measurement_uncertainty
CREATE TABLE IF NOT EXISTS measurement_uncertainty ( id TEXT PRIMARY KEY, measurement_id TEXT NOT NULL UNIQUE, combined_standard_uncertainty DOUBLE PRECISION, expanded_uncertainty DOUBLE PRECISION, coverage_factor DOUBLE PRECISION NOT NULL DEFAULT 2, is_complete BIGINT NOT NULL DEFAULT 0, method TEXT NOT NULL, version TEXT NOT NULL, payload_json TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, FOREIGN KEY (measurement_id) REFERENCES environmental_measurements(id) ON DELETE CASCADE );

-- Table: measurement_validation_history
CREATE TABLE IF NOT EXISTS measurement_validation_history ( id TEXT PRIMARY KEY, measurement_id TEXT NOT NULL, overall_status TEXT NOT NULL, rule_version TEXT NOT NULL, actor_uid TEXT NOT NULL, flags_json TEXT NOT NULL, payload_json TEXT NOT NULL, evaluated_at TEXT NOT NULL, FOREIGN KEY (measurement_id) REFERENCES environmental_measurements(id) ON DELETE CASCADE );

-- Table: migration_batches
CREATE TABLE IF NOT EXISTS migration_batches ( id TEXT PRIMARY KEY, owner_uid TEXT NOT NULL, summary_json TEXT NOT NULL, created_at TEXT NOT NULL );

-- Table: model_audit_events
CREATE TABLE IF NOT EXISTS model_audit_events ( id TEXT PRIMARY KEY, model_id TEXT, run_id TEXT, actor_uid TEXT NOT NULL, actor_display TEXT NOT NULL, action TEXT NOT NULL, detail_json TEXT NOT NULL, created_at TEXT NOT NULL );

-- Table: model_calibration_runs
CREATE TABLE IF NOT EXISTS model_calibration_runs ( id TEXT PRIMARY KEY, model_id TEXT NOT NULL, scenario_id TEXT NOT NULL, owner_uid TEXT NOT NULL, observation_dataset_id TEXT NOT NULL, target_variable TEXT NOT NULL, calibrated_parameters_json TEXT NOT NULL, initial_parameters_json TEXT NOT NULL, optimized_parameters_json TEXT NOT NULL, iterations_json TEXT NOT NULL, metrics_json TEXT NOT NULL, calibration_period_json TEXT NOT NULL, status TEXT NOT NULL, limitations_json TEXT NOT NULL, created_at TEXT NOT NULL, FOREIGN KEY (model_id) REFERENCES watershed_models(id) ON DELETE CASCADE );

-- Table: model_comparisons
CREATE TABLE IF NOT EXISTS model_comparisons ( id TEXT PRIMARY KEY, model_id TEXT NOT NULL, owner_uid TEXT NOT NULL, title TEXT NOT NULL, baseline_run_id TEXT NOT NULL, compared_run_ids_json TEXT NOT NULL, comparison_json TEXT NOT NULL, created_at TEXT NOT NULL, FOREIGN KEY (model_id) REFERENCES watershed_models(id) ON DELETE CASCADE );

-- Table: model_input_datasets
CREATE TABLE IF NOT EXISTS model_input_datasets ( id TEXT PRIMARY KEY, model_id TEXT NOT NULL, owner_uid TEXT NOT NULL, kind TEXT NOT NULL, name TEXT NOT NULL, data_origin_label TEXT NOT NULL, source_description TEXT NOT NULL, parameter_code TEXT, unit TEXT NOT NULL, canonical_unit TEXT NOT NULL, temporal_resolution_min DOUBLE PRECISION, timezone TEXT NOT NULL DEFAULT 'UTC', completeness_pct DOUBLE PRECISION NOT NULL DEFAULT 100, sha256 TEXT NOT NULL, records_json TEXT NOT NULL, quality_summary_json TEXT NOT NULL, provenance_json TEXT NOT NULL, created_at TEXT NOT NULL, FOREIGN KEY (model_id) REFERENCES watershed_models(id) ON DELETE CASCADE );

-- Table: model_output_artifacts
CREATE TABLE IF NOT EXISTS model_output_artifacts ( id TEXT PRIMARY KEY, model_id TEXT NOT NULL, run_id TEXT, owner_uid TEXT NOT NULL, kind TEXT NOT NULL, format TEXT NOT NULL, file_name TEXT NOT NULL, safe_storage_name TEXT NOT NULL, mime_type TEXT NOT NULL, size_bytes BIGINT NOT NULL, sha256 TEXT NOT NULL, metadata_json TEXT NOT NULL DEFAULT '{}', created_at TEXT NOT NULL, FOREIGN KEY (model_id) REFERENCES watershed_models(id) ON DELETE CASCADE );

-- Table: model_scenarios
CREATE TABLE IF NOT EXISTS model_scenarios ( id TEXT PRIMARY KEY, model_id TEXT NOT NULL, owner_uid TEXT NOT NULL, name TEXT NOT NULL, scenario_type TEXT NOT NULL, parent_scenario_id TEXT, description TEXT NOT NULL DEFAULT '', rainfall_dataset_id TEXT, pollutant_dataset_id TEXT, parameter_overrides_json TEXT NOT NULL DEFAULT '{}', interventions_json TEXT NOT NULL DEFAULT '[]', hypothetical_rainfall_json TEXT, pollutant_config_json TEXT, assumptions_json TEXT NOT NULL DEFAULT '[]', validation_json TEXT NOT NULL DEFAULT '{}', created_at TEXT NOT NULL, updated_at TEXT NOT NULL, FOREIGN KEY (model_id) REFERENCES watershed_models(id) ON DELETE CASCADE );

-- Table: model_runs
CREATE TABLE IF NOT EXISTS model_runs ( id TEXT PRIMARY KEY, model_id TEXT NOT NULL, scenario_id TEXT NOT NULL, owner_uid TEXT NOT NULL, owner_display TEXT NOT NULL, model_version BIGINT NOT NULL, status TEXT NOT NULL, engine_name TEXT NOT NULL, engine_version TEXT NOT NULL, input_checksum TEXT NOT NULL, random_seed BIGINT, cloned_from_run_id TEXT, config_snapshot_json TEXT NOT NULL, results_json TEXT, mass_balance_json TEXT, warnings_json TEXT NOT NULL DEFAULT '[]', limitations_json TEXT NOT NULL DEFAULT '[]', provenance_json TEXT NOT NULL, error_json TEXT, started_at TEXT NOT NULL, completed_at TEXT, created_at TEXT NOT NULL, FOREIGN KEY (model_id) REFERENCES watershed_models(id) ON DELETE CASCADE, FOREIGN KEY (scenario_id) REFERENCES model_scenarios(id) ON DELETE CASCADE );

-- Table: model_run_events
CREATE TABLE IF NOT EXISTS model_run_events ( id TEXT PRIMARY KEY, run_id TEXT NOT NULL, stage TEXT NOT NULL, level TEXT NOT NULL DEFAULT 'INFO', message TEXT NOT NULL, created_at TEXT NOT NULL, FOREIGN KEY (run_id) REFERENCES model_runs(id) ON DELETE CASCADE );

-- Table: model_subcatchments
CREATE TABLE IF NOT EXISTS model_subcatchments ( id TEXT PRIMARY KEY, model_id TEXT NOT NULL, subcatchment_code TEXT NOT NULL, outlet_node_code TEXT NOT NULL, area_ha DOUBLE PRECISION NOT NULL, impervious_pct DOUBLE PRECISION NOT NULL, width_m DOUBLE PRECISION NOT NULL, slope_pct DOUBLE PRECISION NOT NULL, infiltration_method TEXT NOT NULL DEFAULT 'CURVE_NUMBER', curve_number DOUBLE PRECISION NOT NULL DEFAULT 75, depression_storage_imperv_mm DOUBLE PRECISION NOT NULL DEFAULT 1.5, depression_storage_perv_mm DOUBLE PRECISION NOT NULL DEFAULT 4.0, land_cover_source TEXT NOT NULL DEFAULT 'ASSUMED_MODEL_PARAMETER', soil_source TEXT NOT NULL DEFAULT 'ASSUMED_MODEL_PARAMETER', geometry_geojson_json TEXT, metadata_json TEXT NOT NULL DEFAULT '{}', UNIQUE(model_id, subcatchment_code), FOREIGN KEY (model_id) REFERENCES watershed_models(id) ON DELETE CASCADE );

-- Table: model_validation_results
CREATE TABLE IF NOT EXISTS model_validation_results ( id TEXT PRIMARY KEY, model_id TEXT NOT NULL, scenario_id TEXT NOT NULL, calibration_run_id TEXT, owner_uid TEXT NOT NULL, observation_dataset_id TEXT NOT NULL, calibration_period_json TEXT, validation_period_json TEXT NOT NULL, is_disjoint_from_calibration BIGINT NOT NULL DEFAULT 0, metrics_json TEXT NOT NULL, status TEXT NOT NULL, limitations_json TEXT NOT NULL, created_at TEXT NOT NULL, FOREIGN KEY (model_id) REFERENCES watershed_models(id) ON DELETE CASCADE );

-- Table: monitoring_stations
CREATE TABLE IF NOT EXISTS monitoring_stations ( id TEXT PRIMARY KEY, name TEXT NOT NULL, code TEXT NOT NULL UNIQUE, region TEXT NOT NULL, lat DOUBLE PRECISION NOT NULL CHECK (lat >= -90 AND lat <= 90), lng DOUBLE PRECISION NOT NULL CHECK (lng >= -180 AND lng <= 180), precision_m DOUBLE PRECISION NOT NULL DEFAULT 250 CHECK (precision_m >= 0), privacy_mode TEXT NOT NULL DEFAULT 'public_approximate' CHECK (privacy_mode IN ('public_exact', 'public_approximate', 'restricted_organization')), organization TEXT NOT NULL DEFAULT 'Community Monitoring Network', description TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'MAINTENANCE', 'RETIRED')), created_by_uid TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL );

-- Table: notifications
CREATE TABLE IF NOT EXISTS notifications ( id TEXT PRIMARY KEY, recipient_uid TEXT NOT NULL, type TEXT NOT NULL, title TEXT NOT NULL, summary TEXT NOT NULL, link TEXT NOT NULL, created_at TEXT NOT NULL, read_at TEXT );

-- Table: recommendation_requests
CREATE TABLE IF NOT EXISTS recommendation_requests ( id TEXT PRIMARY KEY, user_uid TEXT NOT NULL, location_name TEXT NOT NULL, issue TEXT NOT NULL, budget_level TEXT NOT NULL, people_available TEXT NOT NULL, timeframe TEXT NOT NULL, created_at TEXT NOT NULL );

-- Table: recommendations
CREATE TABLE IF NOT EXISTS recommendations ( id TEXT PRIMARY KEY, request_id TEXT NOT NULL REFERENCES recommendation_requests(id) ON DELETE CASCADE, title TEXT NOT NULL, evidence_class TEXT NOT NULL, priority TEXT NOT NULL, priority_reason TEXT NOT NULL, resources_json TEXT NOT NULL DEFAULT '{}', expected_outcomes TEXT NOT NULL DEFAULT '', limitations_risks TEXT NOT NULL DEFAULT '', explanation_json TEXT NOT NULL DEFAULT '{}', is_safety_warning BIGINT NOT NULL DEFAULT 0, safety_message TEXT, status TEXT NOT NULL DEFAULT 'ACTIVE', created_at TEXT NOT NULL );

-- Table: recommendation_feedback
CREATE TABLE IF NOT EXISTS recommendation_feedback ( id TEXT PRIMARY KEY, recommendation_id TEXT NOT NULL REFERENCES recommendations(id) ON DELETE CASCADE, user_uid TEXT NOT NULL, is_helpful BIGINT NOT NULL, reason TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL );

-- Table: reports
CREATE TABLE IF NOT EXISTS reports ( id TEXT PRIMARY KEY, owner_uid TEXT NOT NULL, status TEXT NOT NULL, category TEXT NOT NULL, title TEXT NOT NULL, version BIGINT NOT NULL DEFAULT 1, payload_json TEXT NOT NULL, private_json TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL );

-- Table: research_broken_link_reports
CREATE TABLE IF NOT EXISTS research_broken_link_reports ( id TEXT PRIMARY KEY, item_id TEXT NOT NULL, reporter_uid TEXT, notes TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'OPEN', created_at TEXT NOT NULL );

-- Table: research_items
CREATE TABLE IF NOT EXISTS research_items ( id TEXT PRIMARY KEY, type TEXT NOT NULL, title TEXT NOT NULL, authors_json TEXT NOT NULL DEFAULT '[]', published_on TEXT, peer_review_status TEXT NOT NULL DEFAULT 'Platform sample — not peer-reviewed', licence TEXT NOT NULL DEFAULT 'CC-BY-4.0', abstract TEXT NOT NULL DEFAULT '', research_category TEXT, region TEXT, year BIGINT, availability TEXT NOT NULL DEFAULT 'Metadata only', source_url TEXT, has_broken_source_link BIGINT NOT NULL DEFAULT 0, doi TEXT, collection_method TEXT, update_frequency TEXT, last_updated TEXT, limitations TEXT, payload_json TEXT NOT NULL DEFAULT '{}', is_demo BIGINT NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'PUBLISHED', submitter_uid TEXT, reviewer_notes TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL );

-- Table: researcher_profiles
CREATE TABLE IF NOT EXISTS researcher_profiles ( id TEXT PRIMARY KEY, user_uid TEXT, name TEXT NOT NULL, self_declared_affiliation TEXT NOT NULL DEFAULT '', expertise_json TEXT NOT NULL DEFAULT '[]', bio TEXT NOT NULL DEFAULT '', region_focus TEXT NOT NULL DEFAULT '', authored_item_ids_json TEXT NOT NULL DEFAULT '[]', is_demo BIGINT NOT NULL DEFAULT 0, note TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL );

-- Table: role_access_requests
CREATE TABLE IF NOT EXISTS role_access_requests ( id TEXT PRIMARY KEY, requester_uid TEXT NOT NULL, requester_display TEXT NOT NULL, requested_role TEXT NOT NULL, rationale TEXT NOT NULL, status TEXT NOT NULL, decided_by_uid TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL );

-- Table: satellite_analysis_runs
CREATE TABLE IF NOT EXISTS satellite_analysis_runs ( id TEXT PRIMARY KEY, owner_uid TEXT NOT NULL, owner_display TEXT NOT NULL, analysis_type TEXT NOT NULL, title TEXT NOT NULL, aoi_label TEXT NOT NULL, aoi_geojson_json TEXT NOT NULL, bbox_json TEXT NOT NULL, crs_epsg BIGINT NOT NULL, area_km2 DOUBLE PRECISION NOT NULL, status TEXT NOT NULL, availability_status TEXT NOT NULL, scene_ids_json TEXT NOT NULL, parameters_json TEXT NOT NULL, summary_json TEXT NOT NULL, limitations_json TEXT NOT NULL, is_saved BIGINT NOT NULL DEFAULT 1, is_restricted BIGINT NOT NULL DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT NOT NULL );

-- Table: satellite_artifacts
CREATE TABLE IF NOT EXISTS satellite_artifacts ( id TEXT PRIMARY KEY, analysis_run_id TEXT NOT NULL, kind TEXT NOT NULL, label TEXT NOT NULL, file_name TEXT NOT NULL, safe_storage_name TEXT NOT NULL, mime_type TEXT NOT NULL, size_bytes BIGINT NOT NULL, sha256 TEXT NOT NULL, bbox_json TEXT, created_at TEXT NOT NULL, FOREIGN KEY (analysis_run_id) REFERENCES satellite_analysis_runs(id) ON DELETE CASCADE );

-- Table: satellite_change_results
CREATE TABLE IF NOT EXISTS satellite_change_results ( id TEXT PRIMARY KEY, analysis_run_id TEXT NOT NULL, category TEXT NOT NULL, pixel_count BIGINT NOT NULL, area_m2 DOUBLE PRECISION NOT NULL, area_ha DOUBLE PRECISION NOT NULL, area_km2 DOUBLE PRECISION NOT NULL, pct_valid_paired DOUBLE PRECISION, pct_total_aoi DOUBLE PRECISION NOT NULL, mean_delta DOUBLE PRECISION, classification_type TEXT NOT NULL, payload_json TEXT NOT NULL, FOREIGN KEY (analysis_run_id) REFERENCES satellite_analysis_runs(id) ON DELETE CASCADE );

-- Table: satellite_jobs
CREATE TABLE IF NOT EXISTS satellite_jobs ( id TEXT PRIMARY KEY, owner_uid TEXT NOT NULL, job_type TEXT NOT NULL, status TEXT NOT NULL, progress_pct BIGINT NOT NULL DEFAULT 0, analysis_run_id TEXT, error_json TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL );

-- Table: satellite_scenes
CREATE TABLE IF NOT EXISTS satellite_scenes ( scene_id TEXT PRIMARY KEY, acquisition_datetime TEXT NOT NULL, cloud_cover_pct DOUBLE PRECISION, mgrs_tile TEXT, bbox_json TEXT NOT NULL, quicklook_href TEXT, payload_json TEXT NOT NULL, cached_at TEXT NOT NULL );

-- Table: schema_migrations
CREATE TABLE IF NOT EXISTS schema_migrations ( version TEXT PRIMARY KEY, description TEXT NOT NULL, applied_at TEXT NOT NULL );

-- Table: soil_sites
CREATE TABLE IF NOT EXISTS soil_sites ( id TEXT PRIMARY KEY, name TEXT NOT NULL, region TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', lat DOUBLE PRECISION NOT NULL, lng DOUBLE PRECISION NOT NULL, precision_m BIGINT NOT NULL DEFAULT 50, elevation_m DOUBLE PRECISION, land_use TEXT NOT NULL DEFAULT '', soil_texture TEXT NOT NULL DEFAULT '', privacy_mode TEXT NOT NULL DEFAULT 'public_approximate' CHECK (privacy_mode IN ('public_approximate', 'restricted_organization')), linked_device_id TEXT, owner_uid TEXT NOT NULL, is_active BIGINT NOT NULL DEFAULT 1, is_demo BIGINT NOT NULL DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT NOT NULL );

-- Table: soil_import_batches
CREATE TABLE IF NOT EXISTS soil_import_batches ( id TEXT PRIMARY KEY, site_id TEXT NOT NULL REFERENCES soil_sites(id) ON DELETE CASCADE, provider_name TEXT NOT NULL, file_name TEXT NOT NULL, sha256 TEXT NOT NULL, row_count BIGINT NOT NULL, accepted_count BIGINT NOT NULL, rejected_count BIGINT NOT NULL, errors_json TEXT NOT NULL DEFAULT '[]', imported_by_uid TEXT NOT NULL, created_at TEXT NOT NULL );

-- Table: soil_parameter_ranges
CREATE TABLE IF NOT EXISTS soil_parameter_ranges ( id TEXT PRIMARY KEY, site_id TEXT REFERENCES soil_sites(id) ON DELETE CASCADE, parameter TEXT NOT NULL CHECK (parameter IN ('moisture', 'ph', 'temperature', 'ec', 'nitrogen', 'phosphorus', 'potassium', 'organic_carbon')), unit TEXT NOT NULL, moisture_basis TEXT CHECK (moisture_basis IS NULL OR moisture_basis IN ('VOLUMETRIC', 'GRAVIMETRIC')), depth_cm DOUBLE PRECISION, min_value DOUBLE PRECISION NOT NULL, max_value DOUBLE PRECISION NOT NULL, reference_standard TEXT NOT NULL DEFAULT '', configured_by_uid TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, CHECK (max_value >= min_value) );

-- Table: soil_samples
CREATE TABLE IF NOT EXISTS soil_samples ( id TEXT PRIMARY KEY, site_id TEXT NOT NULL REFERENCES soil_sites(id) ON DELETE CASCADE, sampled_at TEXT NOT NULL, depth_cm DOUBLE PRECISION NOT NULL CHECK (depth_cm >= 0 AND depth_cm <= 500), depth_label TEXT NOT NULL, parameter TEXT NOT NULL CHECK (parameter IN ('moisture', 'ph', 'temperature', 'ec', 'nitrogen', 'phosphorus', 'potassium', 'organic_carbon')), value DOUBLE PRECISION NOT NULL, unit TEXT NOT NULL, moisture_basis TEXT CHECK (moisture_basis IS NULL OR moisture_basis IN ('VOLUMETRIC', 'GRAVIMETRIC')), method TEXT NOT NULL, extract_method TEXT NOT NULL DEFAULT '', instrument_or_lab TEXT NOT NULL DEFAULT '', data_origin TEXT NOT NULL DEFAULT 'MEASURED' CHECK (data_origin IN ('MEASURED', 'IMPORTED', 'SIMULATED', 'DEMO')), provider_name TEXT NOT NULL DEFAULT '', quality_status TEXT NOT NULL DEFAULT 'NOT_ASSESSED' CHECK (quality_status IN ('NOT_ASSESSED', 'VALIDATED', 'SUSPECT', 'INVALID', 'POOR')), quality_flags_json TEXT NOT NULL DEFAULT '[]', note TEXT NOT NULL DEFAULT '', attachment_name TEXT, attachment_mime TEXT, attachment_size_bytes BIGINT, attachment_sha256 TEXT, attachment_storage_name TEXT, import_batch_id TEXT REFERENCES soil_import_batches(id) ON DELETE SET NULL, idempotency_key TEXT UNIQUE, supersedes_sample_id TEXT REFERENCES soil_samples(id) ON DELETE SET NULL, recorded_by_uid TEXT NOT NULL, recorded_by_role TEXT NOT NULL, is_demo BIGINT NOT NULL DEFAULT 0, is_simulated BIGINT NOT NULL DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT NOT NULL );

-- Table: spatial_analysis_runs
CREATE TABLE IF NOT EXISTS spatial_analysis_runs ( id TEXT PRIMARY KEY, requested_by_uid TEXT NOT NULL, algorithm TEXT NOT NULL, parameters_json TEXT NOT NULL, input_count BIGINT NOT NULL, eligible_count BIGINT NOT NULL, cluster_count BIGINT NOT NULL, noise_count BIGINT NOT NULL, result_summary_json TEXT NOT NULL, created_at TEXT NOT NULL );

-- Table: spatial_entity_index
CREATE TABLE IF NOT EXISTS spatial_entity_index ( id TEXT PRIMARY KEY, source_type TEXT NOT NULL, source_id TEXT NOT NULL, owner_uid TEXT NOT NULL DEFAULT '', latitude DOUBLE PRECISION NOT NULL, longitude DOUBLE PRECISION NOT NULL, geometry_type TEXT NOT NULL DEFAULT 'Point', geometry_json TEXT NOT NULL DEFAULT '{}', domain TEXT NOT NULL DEFAULT 'other', layer_id TEXT NOT NULL DEFAULT 'reports', visibility TEXT NOT NULL DEFAULT 'public', origin TEXT NOT NULL DEFAULT 'COMMUNITY_REPORTED', review_state TEXT NOT NULL DEFAULT 'SUBMITTED', quality TEXT NOT NULL DEFAULT 'GOOD', confidence TEXT NOT NULL DEFAULT 'MEDIUM', observed_at TEXT NOT NULL, is_demo BIGINT NOT NULL DEFAULT 0, is_simulated BIGINT NOT NULL DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT NOT NULL );

-- Table: spatial_features
CREATE TABLE IF NOT EXISTS spatial_features ( id TEXT PRIMARY KEY, owner_uid TEXT NOT NULL, title TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', domain TEXT NOT NULL, layer_id TEXT NOT NULL, geometry_type TEXT NOT NULL, geometry_json TEXT NOT NULL, centroid_lat DOUBLE PRECISION NOT NULL, centroid_lng DOUBLE PRECISION NOT NULL, visibility TEXT NOT NULL DEFAULT 'public', origin TEXT NOT NULL DEFAULT 'IMPORTED', review_state TEXT NOT NULL DEFAULT 'VERIFIED', quality TEXT NOT NULL DEFAULT 'GOOD', confidence TEXT NOT NULL DEFAULT 'HIGH', observed_at TEXT NOT NULL, is_demo BIGINT NOT NULL DEFAULT 0, is_simulated BIGINT NOT NULL DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT NOT NULL );

-- Table: spatial_import_batches
CREATE TABLE IF NOT EXISTS spatial_import_batches ( id TEXT PRIMARY KEY, owner_uid TEXT NOT NULL, source_name TEXT NOT NULL, file_format TEXT NOT NULL, total_records BIGINT NOT NULL, accepted_records BIGINT NOT NULL, rejected_records BIGINT NOT NULL, status TEXT NOT NULL, validation_summary_json TEXT NOT NULL, created_at TEXT NOT NULL );

-- Table: telemetry_dead_letters
CREATE TABLE IF NOT EXISTS telemetry_dead_letters ( id TEXT PRIMARY KEY, device_id TEXT, measurement_id TEXT, reason TEXT NOT NULL, raw_payload_json TEXT NOT NULL, retry_count BIGINT NOT NULL DEFAULT 0, created_at TEXT NOT NULL );

-- Table: tree_audit_events
CREATE TABLE IF NOT EXISTS tree_audit_events ( id TEXT PRIMARY KEY, tree_id TEXT, actor_uid TEXT NOT NULL, action TEXT NOT NULL, details_json TEXT NOT NULL DEFAULT '{}', created_at TEXT NOT NULL );

-- Table: tree_records
CREATE TABLE IF NOT EXISTS tree_records ( id TEXT PRIMARY KEY, system_id TEXT NOT NULL UNIQUE, common_name TEXT NOT NULL, scientific_name TEXT NOT NULL, identification_confidence TEXT NOT NULL CHECK (identification_confidence IN ('Certain', 'Probable', 'Unknown')), physical_tag TEXT, planting_date TEXT NOT NULL, planting_campaign TEXT, planter_display TEXT NOT NULL, owner_uid TEXT NOT NULL, latitude DOUBLE PRECISION NOT NULL, longitude DOUBLE PRECISION NOT NULL, site_note TEXT NOT NULL DEFAULT '', condition TEXT NOT NULL CHECK (condition IN ('Healthy-looking', 'Stressed', 'Damaged', 'Dead', 'Not found')), provenance TEXT NOT NULL CHECK (provenance IN ('COMMUNITY-REPORTED', 'MEASURED')), photo_url TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL );

-- Table: tree_maintenance
CREATE TABLE IF NOT EXISTS tree_maintenance ( id TEXT PRIMARY KEY, tree_id TEXT NOT NULL REFERENCES tree_records(id) ON DELETE CASCADE, maintainer_uid TEXT NOT NULL, maintenance_date TEXT NOT NULL, activity TEXT NOT NULL CHECK (activity IN ('watering', 'mulching', 'protection', 'pruning', 'other')), notes TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL );

-- Table: tree_observations
CREATE TABLE IF NOT EXISTS tree_observations ( id TEXT PRIMARY KEY, tree_id TEXT NOT NULL REFERENCES tree_records(id) ON DELETE CASCADE, observer_uid TEXT NOT NULL, observation_date TEXT NOT NULL, condition TEXT NOT NULL CHECK (condition IN ('Healthy-looking', 'Stressed', 'Damaged', 'Dead', 'Not found')), height_m DOUBLE PRECISION, stem_diameter_cm DOUBLE PRECISION, notes TEXT NOT NULL DEFAULT '', photo_url TEXT, created_at TEXT NOT NULL );

-- Table: trust_score_history
CREATE TABLE IF NOT EXISTS trust_score_history ( id TEXT PRIMARY KEY, report_id TEXT NOT NULL, version_number BIGINT NOT NULL, payload_json TEXT NOT NULL, calculated_at TEXT NOT NULL );

-- Table: trust_scores
CREATE TABLE IF NOT EXISTS trust_scores ( report_id TEXT PRIMARY KEY, version_number BIGINT NOT NULL, payload_json TEXT NOT NULL, updated_at TEXT NOT NULL );

-- Table: user_roles
CREATE TABLE IF NOT EXISTS user_roles ( uid TEXT NOT NULL, role TEXT NOT NULL, granted_by TEXT NOT NULL, granted_at TEXT NOT NULL, PRIMARY KEY (uid, role) );

-- Table: user_saved_research_items
CREATE TABLE IF NOT EXISTS user_saved_research_items ( id TEXT PRIMARY KEY, user_uid TEXT NOT NULL, item_id TEXT NOT NULL REFERENCES research_items(id) ON DELETE CASCADE, created_at TEXT NOT NULL, UNIQUE(user_uid, item_id) );

-- Table: user_saved_research_searches
CREATE TABLE IF NOT EXISTS user_saved_research_searches ( id TEXT PRIMARY KEY, user_uid TEXT NOT NULL, title TEXT NOT NULL, query_json TEXT NOT NULL, created_at TEXT NOT NULL );

-- Table: users
CREATE TABLE IF NOT EXISTS users ( uid TEXT PRIMARY KEY, email TEXT NOT NULL, display_name TEXT NOT NULL, bio TEXT NOT NULL DEFAULT '', area_of_interest TEXT NOT NULL DEFAULT '', affiliation TEXT NOT NULL DEFAULT '', preferences_json TEXT NOT NULL DEFAULT '{}', onboarding_status TEXT NOT NULL DEFAULT 'not_started', is_active BIGINT NOT NULL DEFAULT 1, created_at TEXT NOT NULL, updated_at TEXT NOT NULL );

-- Table: verification_cases
CREATE TABLE IF NOT EXISTS verification_cases ( report_id TEXT PRIMARY KEY, case_id TEXT NOT NULL UNIQUE, status TEXT NOT NULL, payload_json TEXT NOT NULL, updated_at TEXT NOT NULL );

-- Table: verification_reviews
CREATE TABLE IF NOT EXISTS verification_reviews ( id TEXT PRIMARY KEY, report_id TEXT NOT NULL, reviewer_uid TEXT NOT NULL, decision TEXT NOT NULL, payload_json TEXT NOT NULL, created_at TEXT NOT NULL, UNIQUE(report_id, reviewer_uid) );

-- Table: waste_collection_requests
CREATE TABLE IF NOT EXISTS waste_collection_requests ( id TEXT PRIMARY KEY, report_id TEXT, reporter_uid TEXT NOT NULL, category TEXT NOT NULL, estimated_size TEXT NOT NULL, location_name TEXT NOT NULL, latitude DOUBLE PRECISION, longitude DOUBLE PRECISION, status TEXT NOT NULL DEFAULT 'Reported', assigned_collector TEXT, scheduled_date TEXT, collected_at TEXT, notes TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL, updated_at TEXT NOT NULL );

-- Table: waste_guidance_rules
CREATE TABLE IF NOT EXISTS waste_guidance_rules ( id TEXT PRIMARY KEY, category TEXT NOT NULL UNIQUE, title TEXT NOT NULL, handling_steps_json TEXT NOT NULL DEFAULT '[]', do_not_touch_warning BIGINT NOT NULL DEFAULT 0, warning_text TEXT, local_rules_text TEXT, source_reference TEXT, updated_at TEXT NOT NULL );

-- Table: waste_reduction_logs
CREATE TABLE IF NOT EXISTS waste_reduction_logs ( id TEXT PRIMARY KEY, user_uid TEXT NOT NULL, intervention_id TEXT, category TEXT NOT NULL, weight_kg DOUBLE PRECISION NOT NULL, activity_type TEXT NOT NULL, logged_date TEXT NOT NULL, provenance TEXT NOT NULL DEFAULT 'SELF_REPORTED', notes TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL );

-- ============================================================
-- INDEXES
-- ============================================================

-- Index on comparison_assessments
CREATE INDEX IF NOT EXISTS idx_cmp_assessments_group_site ON comparison_assessments(group_id, site_id, is_current DESC, assessment_version DESC);

-- Index on comparison_audit_events
CREATE INDEX IF NOT EXISTS idx_cmp_audit_group ON comparison_audit_events(group_id, created_at DESC);

-- Index on comparison_datasets
CREATE INDEX IF NOT EXISTS idx_cmp_datasets_group_status ON comparison_datasets(group_id, status, version DESC);

-- Index on comparison_group_sites
CREATE INDEX IF NOT EXISTS idx_cmp_group_sites_group ON comparison_group_sites(group_id, site_role);

-- Index on comparison_groups
CREATE INDEX IF NOT EXISTS idx_cmp_groups_intervention ON comparison_groups(intervention_id);

-- Index on comparison_groups
CREATE INDEX IF NOT EXISTS idx_cmp_groups_owner_status ON comparison_groups(owner_uid, status, updated_at DESC);

-- Index on comparison_reviews
CREATE INDEX IF NOT EXISTS idx_cmp_reviews_group ON comparison_reviews(group_id, created_at DESC);

-- Index on device_lifecycle_events
CREATE INDEX IF NOT EXISTS idx_device_lifecycle_device_time ON device_lifecycle_events(device_id, occurred_at DESC);

-- Index on environmental_anomaly_events
CREATE INDEX IF NOT EXISTS idx_anomaly_device ON environmental_anomaly_events(device_id, measurement_type);

-- Index on environmental_anomaly_events
CREATE INDEX IF NOT EXISTS idx_anomaly_fingerprint ON environmental_anomaly_events(event_fingerprint, event_status);

-- Index on environmental_anomaly_events
CREATE INDEX IF NOT EXISTS idx_anomaly_priority ON environmental_anomaly_events(review_priority, event_status);

-- Index on environmental_measurements
CREATE INDEX IF NOT EXISTS idx_meas_owner_time ON environmental_measurements(owner_uid, measured_at DESC);

-- Index on environmental_measurements
CREATE INDEX IF NOT EXISTS idx_meas_type_time ON environmental_measurements(measurement_type, measured_at DESC);

-- Index on evidence_ledger
CREATE INDEX IF NOT EXISTS idx_f08_ledger_actor ON evidence_ledger(actor_id, recorded_at DESC);

-- Index on evidence_ledger
CREATE INDEX IF NOT EXISTS idx_f08_ledger_event_type ON evidence_ledger(event_type, recorded_at DESC);

-- Index on evidence_ledger
CREATE INDEX IF NOT EXISTS idx_f08_ledger_hash ON evidence_ledger(current_hash);

-- Index on evidence_ledger
CREATE INDEX IF NOT EXISTS idx_f08_ledger_recorded ON evidence_ledger(recorded_at DESC);

-- Index on evidence_ledger
CREATE INDEX IF NOT EXISTS idx_f08_ledger_seq ON evidence_ledger(sequence_number ASC);

-- Index on evidence_ledger
CREATE INDEX IF NOT EXISTS idx_f08_ledger_source ON evidence_ledger(source_type, source_record_id, sequence_number ASC);

-- Index on evidence_ledger_checkpoints
CREATE INDEX IF NOT EXISTS idx_f08_checkpoints_seq ON evidence_ledger_checkpoints(highest_sequence_number DESC, created_at DESC);

-- Index on evidence_ledger_outbox
CREATE INDEX IF NOT EXISTS idx_f08_outbox_status ON evidence_ledger_outbox(status, updated_at ASC);

-- Index on evidence_ledger_security_events
CREATE INDEX IF NOT EXISTS idx_f08_sec_events_at ON evidence_ledger_security_events(created_at DESC);

-- Index on evidence_ledger_verifications
CREATE INDEX IF NOT EXISTS idx_f08_verifications_at ON evidence_ledger_verifications(verified_at DESC);

-- Index on f20_audit_events
CREATE INDEX IF NOT EXISTS idx_f20_audit_pilot ON f20_audit_events(pilot_id, created_at DESC);

-- Index on f20_env_observations
CREATE INDEX IF NOT EXISTS idx_f20_obs_pilot ON f20_env_observations(pilot_id);

-- Index on f20_pilot_projects
CREATE INDEX IF NOT EXISTS idx_f20_pilots_owner ON f20_pilot_projects(owner_uid, updated_at DESC);

-- Index on hydrology_analysis_runs
CREATE INDEX IF NOT EXISTS idx_hydro_runs_owner ON hydrology_analysis_runs(owner_uid, created_at DESC);

-- Index on hydrology_artifacts
CREATE INDEX IF NOT EXISTS idx_hydro_artifacts_run ON hydrology_artifacts(analysis_run_id);

-- Index on hydrology_connectivity_results
CREATE INDEX IF NOT EXISTS idx_hydro_conn_run ON hydrology_connectivity_results(analysis_run_id);

-- Index on hydrology_jobs
CREATE INDEX IF NOT EXISTS idx_hydro_jobs_owner ON hydrology_jobs(owner_uid, created_at DESC);

-- Index on hydrology_watersheds
CREATE INDEX IF NOT EXISTS idx_hydro_ws_run ON hydrology_watersheds(analysis_run_id);

-- Index on impact_assumption_assessments
CREATE INDEX IF NOT EXISTS idx_f07_assump_eval ON impact_assumption_assessments(evaluation_id, created_at DESC);

-- Index on impact_evaluation_history
CREATE INDEX IF NOT EXISTS idx_f07_hist_eval ON impact_evaluation_history(evaluation_id, version DESC);

-- Index on impact_evaluation_results
CREATE INDEX IF NOT EXISTS idx_f07_results_eval ON impact_evaluation_results(evaluation_id, version DESC);

-- Index on impact_evaluations
CREATE INDEX IF NOT EXISTS idx_f07_evals_intervention ON impact_evaluations(intervention_id, created_at DESC);

-- Index on impact_evaluations
CREATE INDEX IF NOT EXISTS idx_f07_evals_owner ON impact_evaluations(owner_uid, updated_at DESC);

-- Index on impact_observation_selections
CREATE INDEX IF NOT EXISTS idx_f07_obs_sel_eval ON impact_observation_selections(evaluation_id, status);

-- Index on impact_records
CREATE INDEX IF NOT EXISTS idx_impact_records_int ON impact_records(intervention_id);

-- Index on impact_report_artifacts
CREATE INDEX IF NOT EXISTS idx_f07_artifacts_eval ON impact_report_artifacts(evaluation_id, created_at DESC);

-- Index on impact_sensitivity_runs
CREATE INDEX IF NOT EXISTS idx_f07_sens_eval ON impact_sensitivity_runs(evaluation_id, created_at DESC);

-- Index on impact_sites
CREATE INDEX IF NOT EXISTS idx_f07_sites_owner ON impact_sites(owner_uid, site_code);

-- Index on intervention_indicators
CREATE INDEX IF NOT EXISTS idx_int_indicators_int ON intervention_indicators(intervention_id);

-- Index on intervention_milestones
CREATE INDEX IF NOT EXISTS idx_int_milestones_int ON intervention_milestones(intervention_id, sort_order, due_date);

-- Index on intervention_participants
CREATE INDEX IF NOT EXISTS idx_int_participants_user ON intervention_participants(user_uid);

-- Index on intervention_resources
CREATE INDEX IF NOT EXISTS idx_int_resources_int ON intervention_resources(intervention_id);

-- Index on intervention_updates
CREATE INDEX IF NOT EXISTS idx_int_updates_int ON intervention_updates(intervention_id, created_at DESC);

-- Index on intervention_verifications
CREATE INDEX IF NOT EXISTS idx_int_verifications_int ON intervention_verifications(intervention_id, created_at DESC);

-- Index on interventions
CREATE INDEX IF NOT EXISTS idx_f07_interventions_owner ON interventions(owner_uid, updated_at DESC);

-- Index on interventions
CREATE INDEX IF NOT EXISTS idx_interventions_category ON interventions(category);

-- Index on interventions
CREATE INDEX IF NOT EXISTS idx_interventions_lead ON interventions(lead_uid);

-- Index on interventions
CREATE INDEX IF NOT EXISTS idx_interventions_stage ON interventions(stage);

-- Index on measurement_audit_events
CREATE INDEX IF NOT EXISTS idx_sci_aud_entity ON measurement_audit_events(entity_type, entity_id, created_at DESC);

-- Index on measurement_duplicate_reviews
CREATE INDEX IF NOT EXISTS idx_sci_dup_status ON measurement_duplicate_reviews(status, created_at DESC);

-- Index on measurement_exports
CREATE INDEX IF NOT EXISTS idx_sci_exp_owner ON measurement_exports(owner_uid, created_at DESC);

-- Index on measurement_import_batches
CREATE INDEX IF NOT EXISTS idx_sci_imp_owner ON measurement_import_batches(owner_uid, created_at DESC);

-- Index on measurement_qa_results
CREATE INDEX IF NOT EXISTS idx_sci_qa_meas ON measurement_qa_results(measurement_id);

-- Index on measurement_validation_history
CREATE INDEX IF NOT EXISTS idx_sci_hist_meas ON measurement_validation_history(measurement_id, evaluated_at DESC);

-- Index on model_input_datasets
CREATE INDEX IF NOT EXISTS idx_dt_inputs_model ON model_input_datasets(model_id, kind);

-- Index on model_output_artifacts
CREATE INDEX IF NOT EXISTS idx_dt_artifacts_model ON model_output_artifacts(model_id, created_at DESC);

-- Index on model_run_events
CREATE INDEX IF NOT EXISTS idx_dt_run_events ON model_run_events(run_id, created_at ASC);

-- Index on model_runs
CREATE INDEX IF NOT EXISTS idx_dt_runs_model ON model_runs(model_id, created_at DESC);

-- Index on model_runs
CREATE INDEX IF NOT EXISTS idx_dt_runs_owner ON model_runs(owner_uid, created_at DESC);

-- Index on model_scenarios
CREATE INDEX IF NOT EXISTS idx_dt_scenarios_model ON model_scenarios(model_id, created_at DESC);

-- Index on monitoring_stations
CREATE INDEX IF NOT EXISTS idx_monitoring_stations_region_status ON monitoring_stations(region, status);

-- Index on recommendation_requests
CREATE INDEX IF NOT EXISTS idx_rec_req_user ON recommendation_requests(user_uid, created_at DESC);

-- Index on recommendations
CREATE INDEX IF NOT EXISTS idx_recs_request ON recommendations(request_id);

-- Index on research_items
CREATE INDEX IF NOT EXISTS idx_research_category ON research_items(research_category);

-- Index on research_items
CREATE INDEX IF NOT EXISTS idx_research_status ON research_items(status);

-- Index on research_items
CREATE INDEX IF NOT EXISTS idx_research_submitter ON research_items(submitter_uid);

-- Index on research_items
CREATE INDEX IF NOT EXISTS idx_research_type ON research_items(type);

-- Index on soil_import_batches
CREATE INDEX IF NOT EXISTS idx_soil_import_batches_site ON soil_import_batches(site_id, created_at DESC);

-- Index on soil_parameter_ranges
CREATE INDEX IF NOT EXISTS idx_soil_ranges_site_param ON soil_parameter_ranges(site_id, parameter);

-- Index on soil_samples
CREATE INDEX IF NOT EXISTS idx_soil_samples_batch ON soil_samples(import_batch_id);

-- Index on soil_samples
CREATE INDEX IF NOT EXISTS idx_soil_samples_site_param ON soil_samples(site_id, parameter, depth_cm, sampled_at DESC);

-- Index on soil_samples
CREATE INDEX IF NOT EXISTS idx_soil_samples_site_time ON soil_samples(site_id, sampled_at DESC);

-- Index on soil_sites
CREATE INDEX IF NOT EXISTS idx_soil_sites_owner ON soil_sites(owner_uid);

-- Index on soil_sites
CREATE INDEX IF NOT EXISTS idx_soil_sites_region ON soil_sites(region, is_active);

-- Index on spatial_entity_index
CREATE INDEX IF NOT EXISTS idx_spatial_domain ON spatial_entity_index(domain);

-- Index on spatial_entity_index
CREATE INDEX IF NOT EXISTS idx_spatial_lat_lng ON spatial_entity_index(latitude, longitude);

-- Index on spatial_entity_index
CREATE INDEX IF NOT EXISTS idx_spatial_layer ON spatial_entity_index(layer_id);

-- Index on tree_audit_events
CREATE INDEX IF NOT EXISTS idx_tree_audit_tree ON tree_audit_events(tree_id, created_at DESC);

-- Index on tree_maintenance
CREATE INDEX IF NOT EXISTS idx_tree_maint_tree ON tree_maintenance(tree_id, maintenance_date DESC);

-- Index on tree_observations
CREATE INDEX IF NOT EXISTS idx_tree_obs_tree ON tree_observations(tree_id, observation_date DESC);

-- Index on tree_records
CREATE INDEX IF NOT EXISTS idx_tree_records_condition ON tree_records(condition);

-- Index on tree_records
CREATE INDEX IF NOT EXISTS idx_tree_records_coords ON tree_records(latitude, longitude);

-- Index on user_saved_research_items
CREATE INDEX IF NOT EXISTS idx_saved_items_user ON user_saved_research_items(user_uid);

-- Index on user_saved_research_searches
CREATE INDEX IF NOT EXISTS idx_saved_searches_user ON user_saved_research_searches(user_uid);

-- Index on waste_collection_requests
CREATE INDEX IF NOT EXISTS idx_waste_col_reporter ON waste_collection_requests(reporter_uid);

-- Index on waste_collection_requests
CREATE INDEX IF NOT EXISTS idx_waste_col_status ON waste_collection_requests(status);

-- Index on waste_reduction_logs
CREATE INDEX IF NOT EXISTS idx_waste_red_cat ON waste_reduction_logs(category);

-- Index on watershed_models
CREATE INDEX IF NOT EXISTS idx_dt_models_owner ON watershed_models(owner_uid, updated_at DESC);
