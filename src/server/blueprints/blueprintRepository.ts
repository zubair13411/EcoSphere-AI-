import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import type {
  AuditEventRecord,
  BlueprintRecord,
  BlueprintStatus,
  BlueprintVersionRecord,
  BudgetItemRecord,
  BudgetProfileRecord,
  DocumentExportRecord,
  EnvironmentalObservationRecord,
  GenerationJobRecord,
  InfrastructureItemRecord,
  MonitoringLocationRecord,
  MonitoringRequirementRecord,
  PilotProjectRecord,
  ReplicationProjectRecord,
  SiteProfileRecord,
  SourceReferenceRecord,
} from './blueprintTypes';

function parseJson<T>(raw: unknown, fallback: T): T {
  if (typeof raw !== 'string' || !raw.trim()) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function resolveExportsDir(): string {
  const base = process.env.ECOSPHERE_DATA_DIR?.trim()
    ? path.resolve(process.env.ECOSPHERE_DATA_DIR.trim())
    : path.resolve(process.cwd(), '.ecosphere-data');
  const dir = path.join(base, 'f20-exports');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function initBlueprintSchema(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS f20_pilot_projects (
      id TEXT PRIMARY KEY,
      owner_uid TEXT NOT NULL,
      owner_name TEXT NOT NULL DEFAULT '',
      organization TEXT NOT NULL DEFAULT '',
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      environmental_domain TEXT NOT NULL DEFAULT 'Water',
      objectives_json TEXT NOT NULL DEFAULT '[]',
      research_questions_json TEXT NOT NULL DEFAULT '[]',
      intended_outcomes_json TEXT NOT NULL DEFAULT '[]',
      deployment_scope TEXT NOT NULL DEFAULT 'PILOT',
      start_date TEXT,
      monitoring_duration_months INTEGER NOT NULL DEFAULT 6,
      visibility TEXT NOT NULL DEFAULT 'PRIVATE' CHECK (visibility IN ('PRIVATE', 'ORGANIZATION', 'PUBLIC')),
      collaborator_uids_json TEXT NOT NULL DEFAULT '[]',
      status TEXT NOT NULL DEFAULT 'DRAFT',
      source_pilot_id TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_f20_pilots_owner ON f20_pilot_projects(owner_uid, updated_at DESC);

    CREATE TABLE IF NOT EXISTS f20_pilot_sites (
      id TEXT PRIMARY KEY,
      pilot_id TEXT NOT NULL UNIQUE REFERENCES f20_pilot_projects(id) ON DELETE CASCADE,
      site_name TEXT NOT NULL,
      country TEXT NOT NULL DEFAULT '',
      region TEXT NOT NULL DEFAULT '',
      district TEXT NOT NULL DEFAULT '',
      locality TEXT NOT NULL DEFAULT '',
      description TEXT NOT NULL DEFAULT '',
      site_category TEXT NOT NULL DEFAULT 'RIVER',
      environmental_domain TEXT NOT NULL DEFAULT 'Water',
      owner_institution TEXT NOT NULL DEFAULT '',
      access_conditions TEXT NOT NULL DEFAULT '',
      collection_date TEXT,
      latitude REAL,
      longitude REAL,
      source_crs TEXT,
      boundary_geojson_json TEXT,
      spatial_summary_json TEXT,
      boundary_file_name TEXT,
      boundary_sha256 TEXT,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS f20_env_observations (
      id TEXT PRIMARY KEY,
      pilot_id TEXT NOT NULL REFERENCES f20_pilot_projects(id) ON DELETE CASCADE,
      parameter_name TEXT NOT NULL,
      domain TEXT NOT NULL DEFAULT 'water',
      value REAL,
      text_value TEXT,
      unit TEXT NOT NULL DEFAULT '',
      observed_at TEXT,
      sampling_location TEXT NOT NULL DEFAULT '',
      measurement_method TEXT NOT NULL DEFAULT '',
      data_source TEXT NOT NULL DEFAULT 'manual_input',
      source_module TEXT,
      source_record_id TEXT,
      instrument_ref TEXT,
      qa_qc_status TEXT NOT NULL DEFAULT 'UNVERIFIED',
      uncertainty TEXT,
      reference_min REAL,
      reference_max REAL,
      reference_source TEXT,
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_f20_obs_pilot ON f20_env_observations(pilot_id);

    CREATE TABLE IF NOT EXISTS f20_source_references (
      id TEXT PRIMARY KEY,
      pilot_id TEXT NOT NULL REFERENCES f20_pilot_projects(id) ON DELETE CASCADE,
      source_module TEXT NOT NULL,
      source_record_id TEXT NOT NULL,
      source_record_type TEXT NOT NULL DEFAULT '',
      title TEXT NOT NULL DEFAULT '',
      observed_at TEXT,
      updated_at TEXT,
      quality_status TEXT NOT NULL DEFAULT 'UNVERIFIED',
      availability TEXT NOT NULL DEFAULT 'AVAILABLE',
      summary TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      UNIQUE(pilot_id, source_module, source_record_id)
    );

    CREATE TABLE IF NOT EXISTS f20_monitoring_locations (
      id TEXT PRIMARY KEY,
      pilot_id TEXT NOT NULL REFERENCES f20_pilot_projects(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      latitude REAL NOT NULL,
      longitude REAL NOT NULL,
      purpose TEXT NOT NULL DEFAULT '',
      parameters_json TEXT NOT NULL DEFAULT '[]',
      access_requirements TEXT NOT NULL DEFAULT '',
      existing_infrastructure TEXT NOT NULL DEFAULT '',
      station_status TEXT NOT NULL DEFAULT 'USER_PROPOSED',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS f20_monitoring_requirements (
      id TEXT PRIMARY KEY,
      pilot_id TEXT NOT NULL REFERENCES f20_pilot_projects(id) ON DELETE CASCADE,
      parameter_id TEXT NOT NULL DEFAULT '',
      parameter_name TEXT NOT NULL,
      domain TEXT NOT NULL DEFAULT 'water',
      unit TEXT NOT NULL DEFAULT '',
      objective TEXT NOT NULL DEFAULT '',
      measurement_method TEXT NOT NULL DEFAULT '',
      sampling_method TEXT NOT NULL DEFAULT '',
      frequency_per_month REAL,
      frequency_label TEXT NOT NULL DEFAULT '',
      location_ids_json TEXT NOT NULL DEFAULT '[]',
      instrument_category TEXT NOT NULL DEFAULT '',
      requires_lab INTEGER NOT NULL DEFAULT 0,
      qa_qc_notes TEXT NOT NULL DEFAULT '',
      responsible_role TEXT NOT NULL DEFAULT 'Monitoring Coordinator',
      method_reference_status TEXT NOT NULL DEFAULT 'EXPERT_CONFIRMATION_REQUIRED',
      method_reference TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS f20_infrastructure_inventory (
      id TEXT PRIMARY KEY,
      pilot_id TEXT NOT NULL REFERENCES f20_pilot_projects(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      category TEXT NOT NULL,
      quantity_available REAL NOT NULL DEFAULT 0,
      quantity_required REAL NOT NULL DEFAULT 0,
      unit TEXT NOT NULL DEFAULT 'unit',
      status TEXT NOT NULL DEFAULT 'UNKNOWN',
      condition TEXT NOT NULL DEFAULT '',
      capacity TEXT NOT NULL DEFAULT '',
      location TEXT NOT NULL DEFAULT '',
      owner TEXT NOT NULL DEFAULT '',
      maintenance_notes TEXT NOT NULL DEFAULT '',
      unit_cost REAL,
      currency TEXT,
      cost_source TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS f20_budget_profiles (
      pilot_id TEXT PRIMARY KEY REFERENCES f20_pilot_projects(id) ON DELETE CASCADE,
      currency TEXT NOT NULL DEFAULT 'USD',
      total_available_budget REAL,
      funding_source TEXT NOT NULL DEFAULT '',
      budget_period_months INTEGER NOT NULL DEFAULT 6,
      contingency_percent REAL NOT NULL DEFAULT 0,
      tax_percent REAL NOT NULL DEFAULT 0,
      exchange_rates_json TEXT NOT NULL DEFAULT '{}',
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS f20_budget_items (
      id TEXT PRIMARY KEY,
      pilot_id TEXT NOT NULL REFERENCES f20_pilot_projects(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      category TEXT NOT NULL,
      expense_type TEXT NOT NULL DEFAULT 'OPEX',
      recurrence TEXT NOT NULL DEFAULT 'INITIAL',
      quantity REAL NOT NULL DEFAULT 1,
      unit TEXT NOT NULL DEFAULT 'unit',
      unit_price REAL,
      currency TEXT NOT NULL DEFAULT 'USD',
      supplier_or_source TEXT NOT NULL DEFAULT '',
      price_date TEXT,
      cost_confidence TEXT NOT NULL DEFAULT 'USER_ESTIMATE',
      phase TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '',
      scenario_tier TEXT NOT NULL DEFAULT 'STANDARD',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS f20_blueprints (
      id TEXT PRIMARY KEY,
      pilot_id TEXT NOT NULL UNIQUE REFERENCES f20_pilot_projects(id) ON DELETE CASCADE,
      current_version INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'DRAFT',
      title TEXT NOT NULL,
      approved_by_uid TEXT,
      approved_by_name TEXT,
      approved_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS f20_blueprint_versions (
      id TEXT PRIMARY KEY,
      blueprint_id TEXT NOT NULL REFERENCES f20_blueprints(id) ON DELETE CASCADE,
      pilot_id TEXT NOT NULL REFERENCES f20_pilot_projects(id) ON DELETE CASCADE,
      version INTEGER NOT NULL,
      status TEXT NOT NULL,
      template_version TEXT NOT NULL,
      generator_version TEXT NOT NULL,
      change_summary TEXT NOT NULL DEFAULT '',
      author_uid TEXT NOT NULL,
      author_name TEXT NOT NULL DEFAULT '',
      package_json TEXT NOT NULL,
      blueprint_markdown TEXT NOT NULL,
      monitoring_protocol_markdown TEXT NOT NULL,
      markdown_sha256 TEXT NOT NULL,
      section_overrides_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL,
      UNIQUE(blueprint_id, version)
    );

    CREATE TABLE IF NOT EXISTS f20_generation_jobs (
      id TEXT PRIMARY KEY,
      pilot_id TEXT NOT NULL REFERENCES f20_pilot_projects(id) ON DELETE CASCADE,
      blueprint_id TEXT,
      idempotency_key TEXT,
      status TEXT NOT NULL,
      requested_by_uid TEXT NOT NULL,
      error_message TEXT,
      resulting_version INTEGER,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(pilot_id, idempotency_key)
    );

    CREATE TABLE IF NOT EXISTS f20_replication_projects (
      id TEXT PRIMARY KEY,
      source_pilot_id TEXT NOT NULL REFERENCES f20_pilot_projects(id) ON DELETE CASCADE,
      source_blueprint_id TEXT NOT NULL,
      source_blueprint_version INTEGER NOT NULL,
      target_pilot_id TEXT NOT NULL REFERENCES f20_pilot_projects(id) ON DELETE CASCADE,
      target_blueprint_id TEXT,
      compatibility_verdict TEXT NOT NULL,
      comparison_json TEXT NOT NULL,
      comparison_markdown TEXT NOT NULL,
      checklist_markdown TEXT NOT NULL,
      checklist_items_json TEXT NOT NULL DEFAULT '[]',
      created_by_uid TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS f20_document_exports (
      id TEXT PRIMARY KEY,
      pilot_id TEXT NOT NULL REFERENCES f20_pilot_projects(id) ON DELETE CASCADE,
      blueprint_id TEXT NOT NULL,
      version INTEGER NOT NULL,
      export_type TEXT NOT NULL,
      file_name TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      size_bytes INTEGER NOT NULL,
      sha256 TEXT NOT NULL,
      storage_path TEXT NOT NULL,
      created_by_uid TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS f20_audit_events (
      id TEXT PRIMARY KEY,
      pilot_id TEXT,
      actor_uid TEXT NOT NULL,
      actor_name TEXT NOT NULL DEFAULT '',
      action TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id TEXT NOT NULL,
      detail_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_f20_audit_pilot ON f20_audit_events(pilot_id, created_at DESC);
  `);
}

function mapPilot(row: Record<string, unknown>): PilotProjectRecord {
  return {
    id: String(row.id),
    ownerUid: String(row.owner_uid),
    ownerName: String(row.owner_name || ''),
    organization: String(row.organization || ''),
    title: String(row.title),
    description: String(row.description || ''),
    environmentalDomain: String(row.environmental_domain || 'Water'),
    objectives: parseJson<string[]>(row.objectives_json, []),
    researchQuestions: parseJson<string[]>(row.research_questions_json, []),
    intendedOutcomes: parseJson<string[]>(row.intended_outcomes_json, []),
    deploymentScope: String(row.deployment_scope || 'PILOT'),
    startDate: row.start_date ? String(row.start_date) : null,
    monitoringDurationMonths: Number(row.monitoring_duration_months || 6),
    visibility: String(row.visibility || 'PRIVATE') as PilotProjectRecord['visibility'],
    collaboratorUids: parseJson<string[]>(row.collaborator_uids_json, []),
    status: String(row.status || 'DRAFT'),
    sourcePilotId: row.source_pilot_id ? String(row.source_pilot_id) : null,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

function mapSite(row: Record<string, unknown>): SiteProfileRecord {
  return {
    id: String(row.id),
    pilotId: String(row.pilot_id),
    siteName: String(row.site_name),
    country: String(row.country || ''),
    region: String(row.region || ''),
    district: String(row.district || ''),
    locality: String(row.locality || ''),
    description: String(row.description || ''),
    siteCategory: String(row.site_category || 'RIVER') as SiteProfileRecord['siteCategory'],
    environmentalDomain: String(row.environmental_domain || 'Water'),
    ownerInstitution: String(row.owner_institution || ''),
    accessConditions: String(row.access_conditions || ''),
    collectionDate: row.collection_date ? String(row.collection_date) : null,
    latitude: row.latitude === null || row.latitude === undefined ? null : Number(row.latitude),
    longitude: row.longitude === null || row.longitude === undefined ? null : Number(row.longitude),
    sourceCrs: row.source_crs ? String(row.source_crs) : null,
    boundaryGeoJson: parseJson<Record<string, unknown> | null>(row.boundary_geojson_json, null),
    spatialSummary: parseJson<Record<string, unknown> | null>(row.spatial_summary_json, null),
    boundaryFileName: row.boundary_file_name ? String(row.boundary_file_name) : null,
    boundarySha256: row.boundary_sha256 ? String(row.boundary_sha256) : null,
    updatedAt: String(row.updated_at),
  };
}

function mapBlueprint(row: Record<string, unknown>): BlueprintRecord {
  return {
    id: String(row.id),
    pilotId: String(row.pilot_id),
    currentVersion: Number(row.current_version || 0),
    status: String(row.status || 'DRAFT') as BlueprintStatus,
    title: String(row.title),
    approvedByUid: row.approved_by_uid ? String(row.approved_by_uid) : null,
    approvedByName: row.approved_by_name ? String(row.approved_by_name) : null,
    approvedAt: row.approved_at ? String(row.approved_at) : null,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

function mapVersion(row: Record<string, unknown>): BlueprintVersionRecord {
  return {
    id: String(row.id),
    blueprintId: String(row.blueprint_id),
    pilotId: String(row.pilot_id),
    version: Number(row.version),
    status: String(row.status) as BlueprintStatus,
    templateVersion: String(row.template_version),
    generatorVersion: String(row.generator_version),
    changeSummary: String(row.change_summary || ''),
    authorUid: String(row.author_uid),
    authorName: String(row.author_name || ''),
    packageJson: parseJson<Record<string, unknown>>(row.package_json, {}),
    blueprintMarkdown: String(row.blueprint_markdown),
    monitoringProtocolMarkdown: String(row.monitoring_protocol_markdown),
    markdownSha256: String(row.markdown_sha256),
    sectionOverrides: parseJson<Record<string, string>>(row.section_overrides_json, {}),
    createdAt: String(row.created_at),
  };
}

export class BlueprintRepository {
  readonly exportsDir: string;

  constructor(
    private readonly db: DatabaseSync,
    options?: { exportsDir?: string },
  ) {
    this.exportsDir = options?.exportsDir ? path.resolve(options.exportsDir) : resolveExportsDir();
    fs.mkdirSync(this.exportsDir, { recursive: true });
    initBlueprintSchema(this.db);
  }

  logAudit(entry: {
    pilotId: string | null;
    actorUid: string;
    actorName: string;
    action: string;
    entityType: string;
    entityId: string;
    detail?: Record<string, unknown>;
  }): void {
    const id = `f20-aud-${crypto.randomUUID()}`;
    this.db
      .prepare(
        `INSERT INTO f20_audit_events (id, pilot_id, actor_uid, actor_name, action, entity_type, entity_id, detail_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        entry.pilotId,
        entry.actorUid,
        entry.actorName,
        entry.action,
        entry.entityType,
        entry.entityId,
        JSON.stringify(entry.detail || {}),
        new Date().toISOString(),
      );
  }

  listAuditEvents(pilotId?: string, limit = 80): AuditEventRecord[] {
    const rows = pilotId
      ? this.db
          .prepare('SELECT * FROM f20_audit_events WHERE pilot_id = ? ORDER BY created_at DESC LIMIT ?')
          .all(pilotId, limit)
      : this.db
          .prepare('SELECT * FROM f20_audit_events ORDER BY created_at DESC LIMIT ?')
          .all(limit);
    return (rows as Array<Record<string, unknown>>).map((r) => ({
      id: String(r.id),
      pilotId: r.pilot_id ? String(r.pilot_id) : null,
      actorUid: String(r.actor_uid),
      actorName: String(r.actor_name || ''),
      action: String(r.action),
      entityType: String(r.entity_type),
      entityId: String(r.entity_id),
      detailJson: parseJson<Record<string, unknown>>(r.detail_json, {}),
      createdAt: String(r.created_at),
    }));
  }

  listPilots(uid: string, privileged: boolean): PilotProjectRecord[] {
    const rows = this.db.prepare('SELECT * FROM f20_pilot_projects ORDER BY updated_at DESC').all() as Array<Record<string, unknown>>;
    const pilots = rows.map(mapPilot);
    if (privileged) return pilots;
    return pilots.filter(
      (p) => p.ownerUid === uid || p.collaboratorUids.includes(uid) || p.visibility === 'PUBLIC',
    );
  }

  getPilot(pilotId: string): PilotProjectRecord | null {
    const row = this.db.prepare('SELECT * FROM f20_pilot_projects WHERE id = ?').get(pilotId) as Record<string, unknown> | undefined;
    return row ? mapPilot(row) : null;
  }

  createPilot(input: {
    ownerUid: string;
    ownerName: string;
    organization?: string;
    title: string;
    description?: string;
    environmentalDomain?: string;
    objectives?: string[];
    researchQuestions?: string[];
    intendedOutcomes?: string[];
    deploymentScope?: string;
    startDate?: string | null;
    monitoringDurationMonths?: number;
    visibility?: 'PRIVATE' | 'ORGANIZATION' | 'PUBLIC';
    sourcePilotId?: string | null;
  }): PilotProjectRecord {
    const id = `pilot-${crypto.randomUUID().slice(0, 8)}`;
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO f20_pilot_projects (
          id, owner_uid, owner_name, organization, title, description,
          environmental_domain, objectives_json, research_questions_json, intended_outcomes_json,
          deployment_scope, start_date, monitoring_duration_months, visibility,
          collaborator_uids_json, status, source_pilot_id, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '[]', 'DRAFT', ?, ?, ?)`,
      )
      .run(
        id,
        input.ownerUid,
        input.ownerName,
        input.organization || '',
        input.title,
        input.description || '',
        input.environmentalDomain || 'Water',
        JSON.stringify(input.objectives || []),
        JSON.stringify(input.researchQuestions || []),
        JSON.stringify(input.intendedOutcomes || []),
        input.deploymentScope || 'PILOT',
        input.startDate || null,
        input.monitoringDurationMonths ?? 6,
        input.visibility || 'PRIVATE',
        input.sourcePilotId || null,
        now,
        now,
      );

    // Initialize default budget profile
    this.db
      .prepare(
        `INSERT OR IGNORE INTO f20_budget_profiles (
          pilot_id, currency, total_available_budget, funding_source, budget_period_months,
          contingency_percent, tax_percent, exchange_rates_json, updated_at
        ) VALUES (?, 'USD', NULL, '', ?, 10, 0, '{}', ?)`,
      )
      .run(id, input.monitoringDurationMonths ?? 6, now);

    return this.getPilot(id)!;
  }

  updatePilot(
    pilotId: string,
    patch: Partial<{
      title: string;
      description: string;
      organization: string;
      environmentalDomain: string;
      objectives: string[];
      researchQuestions: string[];
      intendedOutcomes: string[];
      deploymentScope: string;
      startDate: string | null;
      monitoringDurationMonths: number;
      visibility: 'PRIVATE' | 'ORGANIZATION' | 'PUBLIC';
      status: string;
    }>,
  ): PilotProjectRecord | null {
    const existing = this.getPilot(pilotId);
    if (!existing) return null;
    const now = new Date().toISOString();
    this.db
      .prepare(
        `UPDATE f20_pilot_projects SET
          title = ?, description = ?, organization = ?, environmental_domain = ?,
          objectives_json = ?, research_questions_json = ?, intended_outcomes_json = ?,
          deployment_scope = ?, start_date = ?, monitoring_duration_months = ?,
          visibility = ?, status = ?, updated_at = ?
         WHERE id = ?`,
      )
      .run(
        patch.title ?? existing.title,
        patch.description ?? existing.description,
        patch.organization ?? existing.organization,
        patch.environmentalDomain ?? existing.environmentalDomain,
        JSON.stringify(patch.objectives ?? existing.objectives),
        JSON.stringify(patch.researchQuestions ?? existing.researchQuestions),
        JSON.stringify(patch.intendedOutcomes ?? existing.intendedOutcomes),
        patch.deploymentScope ?? existing.deploymentScope,
        patch.startDate !== undefined ? patch.startDate : existing.startDate,
        patch.monitoringDurationMonths ?? existing.monitoringDurationMonths,
        patch.visibility ?? existing.visibility,
        patch.status ?? existing.status,
        now,
        pilotId,
      );
    return this.getPilot(pilotId);
  }

  getSite(pilotId: string): SiteProfileRecord | null {
    const row = this.db.prepare('SELECT * FROM f20_pilot_sites WHERE pilot_id = ?').get(pilotId) as Record<string, unknown> | undefined;
    return row ? mapSite(row) : null;
  }

  upsertSite(
    pilotId: string,
    input: Omit<SiteProfileRecord, 'id' | 'pilotId' | 'updatedAt'>,
  ): SiteProfileRecord {
    const existing = this.getSite(pilotId);
    const id = existing?.id || `site-${crypto.randomUUID().slice(0, 8)}`;
    const now = new Date().toISOString();
    if (existing) {
      this.db
        .prepare(
          `UPDATE f20_pilot_sites SET
            site_name = ?, country = ?, region = ?, district = ?, locality = ?,
            description = ?, site_category = ?, environmental_domain = ?,
            owner_institution = ?, access_conditions = ?, collection_date = ?,
            latitude = ?, longitude = ?, source_crs = ?, boundary_geojson_json = ?,
            spatial_summary_json = ?, boundary_file_name = ?, boundary_sha256 = ?, updated_at = ?
           WHERE pilot_id = ?`,
        )
        .run(
          input.siteName,
          input.country,
          input.region,
          input.district,
          input.locality,
          input.description,
          input.siteCategory,
          input.environmentalDomain,
          input.ownerInstitution,
          input.accessConditions,
          input.collectionDate,
          input.latitude,
          input.longitude,
          input.sourceCrs,
          input.boundaryGeoJson ? JSON.stringify(input.boundaryGeoJson) : null,
          input.spatialSummary ? JSON.stringify(input.spatialSummary) : null,
          input.boundaryFileName,
          input.boundarySha256,
          now,
          pilotId,
        );
    } else {
      this.db
        .prepare(
          `INSERT INTO f20_pilot_sites (
            id, pilot_id, site_name, country, region, district, locality,
            description, site_category, environmental_domain, owner_institution,
            access_conditions, collection_date, latitude, longitude, source_crs,
            boundary_geojson_json, spatial_summary_json, boundary_file_name,
            boundary_sha256, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          id,
          pilotId,
          input.siteName,
          input.country,
          input.region,
          input.district,
          input.locality,
          input.description,
          input.siteCategory,
          input.environmentalDomain,
          input.ownerInstitution,
          input.accessConditions,
          input.collectionDate,
          input.latitude,
          input.longitude,
          input.sourceCrs,
          input.boundaryGeoJson ? JSON.stringify(input.boundaryGeoJson) : null,
          input.spatialSummary ? JSON.stringify(input.spatialSummary) : null,
          input.boundaryFileName,
          input.boundarySha256,
          now,
        );
    }
    this.db.prepare('UPDATE f20_pilot_projects SET updated_at = ? WHERE id = ?').run(now, pilotId);
    return this.getSite(pilotId)!;
  }

  listObservations(pilotId: string): EnvironmentalObservationRecord[] {
    const rows = this.db
      .prepare('SELECT * FROM f20_env_observations WHERE pilot_id = ? ORDER BY created_at DESC')
      .all(pilotId) as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: String(r.id),
      pilotId: String(r.pilot_id),
      parameterName: String(r.parameter_name),
      domain: String(r.domain || 'water'),
      value: r.value === null || r.value === undefined ? null : Number(r.value),
      textValue: r.text_value === null || r.text_value === undefined ? null : String(r.text_value),
      unit: String(r.unit || ''),
      observedAt: r.observed_at ? String(r.observed_at) : null,
      samplingLocation: String(r.sampling_location || ''),
      measurementMethod: String(r.measurement_method || ''),
      dataSource: String(r.data_source || 'manual_input'),
      sourceModule: r.source_module ? String(r.source_module) : null,
      sourceRecordId: r.source_record_id ? String(r.source_record_id) : null,
      instrumentRef: r.instrument_ref ? String(r.instrument_ref) : null,
      qaQcStatus: String(r.qa_qc_status || 'UNVERIFIED'),
      uncertainty: r.uncertainty ? String(r.uncertainty) : null,
      referenceMin: r.reference_min === null || r.reference_min === undefined ? null : Number(r.reference_min),
      referenceMax: r.reference_max === null || r.reference_max === undefined ? null : Number(r.reference_max),
      referenceSource: r.reference_source ? String(r.reference_source) : null,
      notes: String(r.notes || ''),
      createdAt: String(r.created_at),
    }));
  }

  addObservation(pilotId: string, obs: Omit<EnvironmentalObservationRecord, 'id' | 'pilotId' | 'createdAt'>): EnvironmentalObservationRecord {
    const id = `obs-${crypto.randomUUID().slice(0, 8)}`;
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO f20_env_observations (
          id, pilot_id, parameter_name, domain, value, text_value, unit, observed_at,
          sampling_location, measurement_method, data_source, source_module, source_record_id,
          instrument_ref, qa_qc_status, uncertainty, reference_min, reference_max, reference_source,
          notes, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        pilotId,
        obs.parameterName,
        obs.domain,
        obs.value,
        obs.textValue,
        obs.unit,
        obs.observedAt,
        obs.samplingLocation,
        obs.measurementMethod,
        obs.dataSource,
        obs.sourceModule,
        obs.sourceRecordId,
        obs.instrumentRef,
        obs.qaQcStatus,
        obs.uncertainty,
        obs.referenceMin,
        obs.referenceMax,
        obs.referenceSource,
        obs.notes,
        now,
      );
    return this.listObservations(pilotId).find((o) => o.id === id)!;
  }

  deleteObservation(pilotId: string, obsId: string): boolean {
    const info = this.db.prepare('DELETE FROM f20_env_observations WHERE pilot_id = ? AND id = ?').run(pilotId, obsId);
    return info.changes > 0;
  }

  listSourceReferences(pilotId: string): SourceReferenceRecord[] {
    const rows = this.db
      .prepare('SELECT * FROM f20_source_references WHERE pilot_id = ? ORDER BY created_at DESC')
      .all(pilotId) as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: String(r.id),
      pilotId: String(r.pilot_id),
      sourceModule: String(r.source_module),
      sourceRecordId: String(r.source_record_id),
      sourceRecordType: String(r.source_record_type || ''),
      title: String(r.title || ''),
      observedAt: r.observed_at ? String(r.observed_at) : null,
      updatedAt: r.updated_at ? String(r.updated_at) : null,
      qualityStatus: String(r.quality_status || 'UNVERIFIED'),
      availability: (String(r.availability || 'AVAILABLE') === 'UNAVAILABLE' ? 'UNAVAILABLE' : 'AVAILABLE'),
      summary: String(r.summary || ''),
      createdAt: String(r.created_at),
    }));
  }

  addSourceReference(pilotId: string, ref: Omit<SourceReferenceRecord, 'id' | 'pilotId' | 'createdAt'>): SourceReferenceRecord {
    const id = `ref-${crypto.randomUUID().slice(0, 8)}`;
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT OR REPLACE INTO f20_source_references (
          id, pilot_id, source_module, source_record_id, source_record_type,
          title, observed_at, updated_at, quality_status, availability, summary, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        pilotId,
        ref.sourceModule,
        ref.sourceRecordId,
        ref.sourceRecordType,
        ref.title,
        ref.observedAt,
        ref.updatedAt,
        ref.qualityStatus,
        ref.availability,
        ref.summary,
        now,
      );
    return this.listSourceReferences(pilotId).find(
      (r) => r.sourceModule === ref.sourceModule && r.sourceRecordId === ref.sourceRecordId,
    )!;
  }

  listMonitoringLocations(pilotId: string): MonitoringLocationRecord[] {
    const rows = this.db
      .prepare('SELECT * FROM f20_monitoring_locations WHERE pilot_id = ? ORDER BY created_at ASC')
      .all(pilotId) as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: String(r.id),
      pilotId: String(r.pilot_id),
      name: String(r.name),
      latitude: Number(r.latitude),
      longitude: Number(r.longitude),
      purpose: String(r.purpose || ''),
      parameters: parseJson<string[]>(r.parameters_json, []),
      accessRequirements: String(r.access_requirements || ''),
      existingInfrastructure: String(r.existing_infrastructure || ''),
      stationStatus: String(r.station_status || 'USER_PROPOSED') as MonitoringLocationRecord['stationStatus'],
      createdAt: String(r.created_at),
    }));
  }

  addMonitoringLocation(pilotId: string, loc: Omit<MonitoringLocationRecord, 'id' | 'pilotId' | 'createdAt'>): MonitoringLocationRecord {
    const id = `loc-${crypto.randomUUID().slice(0, 8)}`;
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO f20_monitoring_locations (
          id, pilot_id, name, latitude, longitude, purpose, parameters_json,
          access_requirements, existing_infrastructure, station_status, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        pilotId,
        loc.name,
        loc.latitude,
        loc.longitude,
        loc.purpose,
        JSON.stringify(loc.parameters),
        loc.accessRequirements,
        loc.existingInfrastructure,
        loc.stationStatus,
        now,
      );
    return this.listMonitoringLocations(pilotId).find((l) => l.id === id)!;
  }

  deleteMonitoringLocation(pilotId: string, locId: string): boolean {
    const info = this.db.prepare('DELETE FROM f20_monitoring_locations WHERE pilot_id = ? AND id = ?').run(pilotId, locId);
    return info.changes > 0;
  }

  listMonitoringRequirements(pilotId: string): MonitoringRequirementRecord[] {
    const rows = this.db
      .prepare('SELECT * FROM f20_monitoring_requirements WHERE pilot_id = ? ORDER BY created_at ASC')
      .all(pilotId) as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: String(r.id),
      pilotId: String(r.pilot_id),
      parameterId: String(r.parameter_id || ''),
      parameterName: String(r.parameter_name),
      domain: String(r.domain || 'water'),
      unit: String(r.unit || ''),
      objective: String(r.objective || ''),
      measurementMethod: String(r.measurement_method || ''),
      samplingMethod: String(r.sampling_method || ''),
      frequencyPerMonth: r.frequency_per_month === null || r.frequency_per_month === undefined ? null : Number(r.frequency_per_month),
      frequencyLabel: String(r.frequency_label || ''),
      locationIds: parseJson<string[]>(r.location_ids_json, []),
      instrumentCategory: String(r.instrument_category || ''),
      requiresLab: Boolean(r.requires_lab),
      qaQcNotes: String(r.qa_qc_notes || ''),
      responsibleRole: String(r.responsible_role || 'Monitoring Coordinator'),
      methodReferenceStatus: (String(r.method_reference_status) === 'VERIFIED' ? 'VERIFIED' : 'EXPERT_CONFIRMATION_REQUIRED'),
      methodReference: String(r.method_reference || ''),
      createdAt: String(r.created_at),
    }));
  }

  addMonitoringRequirement(
    pilotId: string,
    req: Omit<MonitoringRequirementRecord, 'id' | 'pilotId' | 'createdAt'>,
  ): MonitoringRequirementRecord {
    const id = `mreq-${crypto.randomUUID().slice(0, 8)}`;
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO f20_monitoring_requirements (
          id, pilot_id, parameter_id, parameter_name, domain, unit, objective,
          measurement_method, sampling_method, frequency_per_month, frequency_label,
          location_ids_json, instrument_category, requires_lab, qa_qc_notes,
          responsible_role, method_reference_status, method_reference, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        pilotId,
        req.parameterId,
        req.parameterName,
        req.domain,
        req.unit,
        req.objective,
        req.measurementMethod,
        req.samplingMethod,
        req.frequencyPerMonth,
        req.frequencyLabel,
        JSON.stringify(req.locationIds),
        req.instrumentCategory,
        req.requiresLab ? 1 : 0,
        req.qaQcNotes,
        req.responsibleRole,
        req.methodReferenceStatus,
        req.methodReference,
        now,
      );
    return this.listMonitoringRequirements(pilotId).find((m) => m.id === id)!;
  }

  deleteMonitoringRequirement(pilotId: string, reqId: string): boolean {
    const info = this.db.prepare('DELETE FROM f20_monitoring_requirements WHERE pilot_id = ? AND id = ?').run(pilotId, reqId);
    return info.changes > 0;
  }

  listInfrastructure(pilotId: string): InfrastructureItemRecord[] {
    const rows = this.db
      .prepare('SELECT * FROM f20_infrastructure_inventory WHERE pilot_id = ? ORDER BY created_at ASC')
      .all(pilotId) as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: String(r.id),
      pilotId: String(r.pilot_id),
      name: String(r.name),
      category: String(r.category) as InfrastructureItemRecord['category'],
      quantityAvailable: Number(r.quantity_available || 0),
      quantityRequired: Number(r.quantity_required || 0),
      unit: String(r.unit || 'unit'),
      status: String(r.status || 'UNKNOWN') as InfrastructureItemRecord['status'],
      condition: String(r.condition || ''),
      capacity: String(r.capacity || ''),
      location: String(r.location || ''),
      owner: String(r.owner || ''),
      maintenanceNotes: String(r.maintenance_notes || ''),
      unitCost: r.unit_cost === null || r.unit_cost === undefined ? null : Number(r.unit_cost),
      currency: r.currency ? String(r.currency) : null,
      costSource: String(r.cost_source || ''),
      createdAt: String(r.created_at),
    }));
  }

  addInfrastructure(
    pilotId: string,
    item: Omit<InfrastructureItemRecord, 'id' | 'pilotId' | 'createdAt'>,
  ): InfrastructureItemRecord {
    const id = `inf-${crypto.randomUUID().slice(0, 8)}`;
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO f20_infrastructure_inventory (
          id, pilot_id, name, category, quantity_available, quantity_required,
          unit, status, condition, capacity, location, owner, maintenance_notes,
          unit_cost, currency, cost_source, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        pilotId,
        item.name,
        item.category,
        item.quantityAvailable,
        item.quantityRequired,
        item.unit,
        item.status,
        item.condition,
        item.capacity,
        item.location,
        item.owner,
        item.maintenanceNotes,
        item.unitCost,
        item.currency,
        item.costSource,
        now,
      );
    return this.listInfrastructure(pilotId).find((i) => i.id === id)!;
  }

  deleteInfrastructure(pilotId: string, itemId: string): boolean {
    const info = this.db.prepare('DELETE FROM f20_infrastructure_inventory WHERE pilot_id = ? AND id = ?').run(pilotId, itemId);
    return info.changes > 0;
  }

  getBudgetProfile(pilotId: string): BudgetProfileRecord {
    const row = this.db.prepare('SELECT * FROM f20_budget_profiles WHERE pilot_id = ?').get(pilotId) as Record<string, unknown> | undefined;
    if (!row) {
      return {
        pilotId,
        currency: 'USD',
        totalAvailableBudget: null,
        fundingSource: '',
        budgetPeriodMonths: 6,
        contingencyPercent: 10,
        taxPercent: 0,
        exchangeRates: {},
        updatedAt: new Date().toISOString(),
      };
    }
    return {
      pilotId: String(row.pilot_id),
      currency: String(row.currency || 'USD'),
      totalAvailableBudget: row.total_available_budget === null || row.total_available_budget === undefined ? null : Number(row.total_available_budget),
      fundingSource: String(row.funding_source || ''),
      budgetPeriodMonths: Number(row.budget_period_months || 6),
      contingencyPercent: Number(row.contingency_percent || 0),
      taxPercent: Number(row.tax_percent || 0),
      exchangeRates: parseJson<Record<string, number>>(row.exchange_rates_json, {}),
      updatedAt: String(row.updated_at),
    };
  }

  upsertBudgetProfile(pilotId: string, profile: Omit<BudgetProfileRecord, 'pilotId' | 'updatedAt'>): BudgetProfileRecord {
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO f20_budget_profiles (
          pilot_id, currency, total_available_budget, funding_source, budget_period_months,
          contingency_percent, tax_percent, exchange_rates_json, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(pilot_id) DO UPDATE SET
          currency = excluded.currency,
          total_available_budget = excluded.total_available_budget,
          funding_source = excluded.funding_source,
          budget_period_months = excluded.budget_period_months,
          contingency_percent = excluded.contingency_percent,
          tax_percent = excluded.tax_percent,
          exchange_rates_json = excluded.exchange_rates_json,
          updated_at = excluded.updated_at`,
      )
      .run(
        pilotId,
        profile.currency.toUpperCase(),
        profile.totalAvailableBudget,
        profile.fundingSource,
        profile.budgetPeriodMonths,
        profile.contingencyPercent,
        profile.taxPercent,
        JSON.stringify(profile.exchangeRates || {}),
        now,
      );
    return this.getBudgetProfile(pilotId);
  }

  listBudgetItems(pilotId: string): BudgetItemRecord[] {
    const rows = this.db
      .prepare('SELECT * FROM f20_budget_items WHERE pilot_id = ? ORDER BY created_at ASC')
      .all(pilotId) as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: String(r.id),
      pilotId: String(r.pilot_id),
      name: String(r.name),
      category: String(r.category) as BudgetItemRecord['category'],
      expenseType: String(r.expense_type || 'OPEX') as BudgetItemRecord['expenseType'],
      recurrence: String(r.recurrence || 'INITIAL') as BudgetItemRecord['recurrence'],
      quantity: Number(r.quantity || 1),
      unit: String(r.unit || 'unit'),
      unitPrice: r.unit_price === null || r.unit_price === undefined ? null : Number(r.unit_price),
      currency: String(r.currency || 'USD'),
      supplierOrSource: String(r.supplier_or_source || ''),
      priceDate: r.price_date ? String(r.price_date) : null,
      costConfidence: String(r.cost_confidence || 'USER_ESTIMATE') as BudgetItemRecord['costConfidence'],
      phase: String(r.phase || ''),
      notes: String(r.notes || ''),
      scenarioTier: String(r.scenario_tier || 'STANDARD') as BudgetItemRecord['scenarioTier'],
      createdAt: String(r.created_at),
    }));
  }

  addBudgetItem(pilotId: string, item: Omit<BudgetItemRecord, 'id' | 'pilotId' | 'createdAt'>): BudgetItemRecord {
    const id = `bgt-${crypto.randomUUID().slice(0, 8)}`;
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO f20_budget_items (
          id, pilot_id, name, category, expense_type, recurrence, quantity, unit,
          unit_price, currency, supplier_or_source, price_date, cost_confidence,
          phase, notes, scenario_tier, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        pilotId,
        item.name,
        item.category,
        item.expenseType,
        item.recurrence,
        item.quantity,
        item.unit,
        item.unitPrice,
        item.currency.toUpperCase(),
        item.supplierOrSource,
        item.priceDate,
        item.costConfidence,
        item.phase,
        item.notes,
        item.scenarioTier,
        now,
      );
    return this.listBudgetItems(pilotId).find((b) => b.id === id)!;
  }

  deleteBudgetItem(pilotId: string, itemId: string): boolean {
    const info = this.db.prepare('DELETE FROM f20_budget_items WHERE pilot_id = ? AND id = ?').run(pilotId, itemId);
    return info.changes > 0;
  }

  getBlueprintByPilot(pilotId: string): BlueprintRecord | null {
    const row = this.db.prepare('SELECT * FROM f20_blueprints WHERE pilot_id = ?').get(pilotId) as Record<string, unknown> | undefined;
    return row ? mapBlueprint(row) : null;
  }

  getBlueprintById(blueprintId: string): BlueprintRecord | null {
    const row = this.db.prepare('SELECT * FROM f20_blueprints WHERE id = ?').get(blueprintId) as Record<string, unknown> | undefined;
    return row ? mapBlueprint(row) : null;
  }

  listBlueprintsForUser(uid: string, privileged: boolean): Array<BlueprintRecord & { pilotTitle: string; environmentalDomain: string; visibility: string; ownerUid: string }> {
    const pilots = this.listPilots(uid, privileged);
    const pilotMap = new Map(pilots.map((p) => [p.id, p]));
    const rows = this.db.prepare('SELECT * FROM f20_blueprints ORDER BY updated_at DESC').all() as Array<Record<string, unknown>>;
    return rows
      .map(mapBlueprint)
      .filter((bp) => pilotMap.has(bp.pilotId))
      .map((bp) => {
        const p = pilotMap.get(bp.pilotId)!;
        return {
          ...bp,
          pilotTitle: p.title,
          environmentalDomain: p.environmentalDomain,
          visibility: p.visibility,
          ownerUid: p.ownerUid,
        };
      });
  }

  listVersions(blueprintId: string): BlueprintVersionRecord[] {
    const rows = this.db
      .prepare('SELECT * FROM f20_blueprint_versions WHERE blueprint_id = ? ORDER BY version DESC')
      .all(blueprintId) as Array<Record<string, unknown>>;
    return rows.map(mapVersion);
  }

  getVersion(blueprintId: string, version: number): BlueprintVersionRecord | null {
    const row = this.db
      .prepare('SELECT * FROM f20_blueprint_versions WHERE blueprint_id = ? AND version = ?')
      .get(blueprintId, version) as Record<string, unknown> | undefined;
    return row ? mapVersion(row) : null;
  }

  createJob(input: { pilotId: string; idempotencyKey?: string | null; requestedByUid: string }): GenerationJobRecord {
    const id = `job-${crypto.randomUUID().slice(0, 8)}`;
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO f20_generation_jobs (
          id, pilot_id, blueprint_id, idempotency_key, status, requested_by_uid, error_message, resulting_version, created_at, updated_at
        ) VALUES (?, ?, NULL, ?, 'RUNNING', ?, NULL, NULL, ?, ?)`,
      )
      .run(id, input.pilotId, input.idempotencyKey || null, input.requestedByUid, now, now);
    return this.getJob(id)!;
  }

  getJob(jobId: string): GenerationJobRecord | null {
    const row = this.db.prepare('SELECT * FROM f20_generation_jobs WHERE id = ?').get(jobId) as Record<string, unknown> | undefined;
    if (!row) return null;
    return {
      id: String(row.id),
      pilotId: String(row.pilot_id),
      blueprintId: row.blueprint_id ? String(row.blueprint_id) : null,
      idempotencyKey: row.idempotency_key ? String(row.idempotency_key) : null,
      status: String(row.status) as GenerationJobRecord['status'],
      requestedByUid: String(row.requested_by_uid),
      errorMessage: row.error_message ? String(row.error_message) : null,
      resultingVersion: row.resulting_version === null || row.resulting_version === undefined ? null : Number(row.resulting_version),
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    };
  }

  findJobByIdempotencyKey(pilotId: string, key: string): GenerationJobRecord | null {
    const row = this.db
      .prepare('SELECT id FROM f20_generation_jobs WHERE pilot_id = ? AND idempotency_key = ?')
      .get(pilotId, key) as { id?: string } | undefined;
    return row?.id ? this.getJob(row.id) : null;
  }

  completeJob(jobId: string, blueprintId: string, version: number): void {
    this.db
      .prepare(
        "UPDATE f20_generation_jobs SET status = 'COMPLETED', blueprint_id = ?, resulting_version = ?, updated_at = ? WHERE id = ?",
      )
      .run(blueprintId, version, new Date().toISOString(), jobId);
  }

  failJob(jobId: string, errorMessage: string): void {
    this.db
      .prepare(
        "UPDATE f20_generation_jobs SET status = 'FAILED', error_message = ?, updated_at = ? WHERE id = ?",
      )
      .run(errorMessage.slice(0, 1200), new Date().toISOString(), jobId);
  }

  /**
   * Transactionally persist a new blueprint version without overwriting historical versions.
   */
  commitBlueprintVersion(input: {
    pilotId: string;
    title: string;
    templateVersion: string;
    generatorVersion: string;
    changeSummary: string;
    authorUid: string;
    authorName: string;
    packageJson: Record<string, unknown>;
    blueprintMarkdown: string;
    monitoringProtocolMarkdown: string;
    markdownSha256: string;
    sectionOverrides?: Record<string, string>;
    status?: BlueprintStatus;
  }): { blueprint: BlueprintRecord; version: BlueprintVersionRecord } {
    const now = new Date().toISOString();
    const status: BlueprintStatus = input.status || 'GENERATED';
    let bp = this.getBlueprintByPilot(input.pilotId);

    this.db.exec('BEGIN IMMEDIATE');
    try {
      if (!bp) {
        const bpId = `bp-${crypto.randomUUID().slice(0, 8)}`;
        this.db
          .prepare(
            `INSERT INTO f20_blueprints (id, pilot_id, current_version, status, title, created_at, updated_at)
             VALUES (?, ?, 1, ?, ?, ?, ?)`,
          )
          .run(bpId, input.pilotId, status, input.title, now, now);
        bp = this.getBlueprintById(bpId)!;
      } else {
        const nextVer = bp.currentVersion + 1;
        this.db
          .prepare('UPDATE f20_blueprints SET current_version = ?, status = ?, title = ?, updated_at = ? WHERE id = ?')
          .run(nextVer, status, input.title, now, bp.id);
        bp = this.getBlueprintById(bp.id)!;
      }

      const verId = `bpv-${crypto.randomUUID().slice(0, 8)}`;
      this.db
        .prepare(
          `INSERT INTO f20_blueprint_versions (
            id, blueprint_id, pilot_id, version, status, template_version, generator_version,
            change_summary, author_uid, author_name, package_json, blueprint_markdown,
            monitoring_protocol_markdown, markdown_sha256, section_overrides_json, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          verId,
          bp.id,
          input.pilotId,
          bp.currentVersion,
          status,
          input.templateVersion,
          input.generatorVersion,
          input.changeSummary,
          input.authorUid,
          input.authorName,
          JSON.stringify(input.packageJson),
          input.blueprintMarkdown,
          input.monitoringProtocolMarkdown,
          input.markdownSha256,
          JSON.stringify(input.sectionOverrides || {}),
          now,
        );

      this.db.prepare('UPDATE f20_pilot_projects SET status = ?, updated_at = ? WHERE id = ?').run('BLUEPRINT_GENERATED', now, input.pilotId);
      this.db.exec('COMMIT');
      return {
        blueprint: bp,
        version: this.getVersion(bp.id, bp.currentVersion)!,
      };
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  updateBlueprintStatus(
    blueprintId: string,
    status: BlueprintStatus,
    approver?: { uid: string; name: string },
  ): BlueprintRecord | null {
    const bp = this.getBlueprintById(blueprintId);
    if (!bp) return null;
    const now = new Date().toISOString();
    if (status === 'APPROVED_FOR_PLANNING' && approver) {
      this.db
        .prepare(
          'UPDATE f20_blueprints SET status = ?, approved_by_uid = ?, approved_by_name = ?, approved_at = ?, updated_at = ? WHERE id = ?',
        )
        .run(status, approver.uid, approver.name, now, now, blueprintId);
    } else {
      this.db
        .prepare('UPDATE f20_blueprints SET status = ?, updated_at = ? WHERE id = ?')
        .run(status, now, blueprintId);
    }
    this.db
      .prepare('UPDATE f20_blueprint_versions SET status = ? WHERE blueprint_id = ? AND version = ?')
      .run(status, blueprintId, bp.currentVersion);
    return this.getBlueprintById(blueprintId);
  }

  createReplication(input: {
    sourcePilotId: string;
    sourceBlueprintId: string;
    sourceBlueprintVersion: number;
    targetPilotId: string;
    targetBlueprintId: string | null;
    compatibilityVerdict: string;
    comparisonJson: Record<string, unknown>;
    comparisonMarkdown: string;
    checklistMarkdown: string;
    checklistItems: ReplicationProjectRecord['checklistItems'];
    createdByUid: string;
  }): ReplicationProjectRecord {
    const id = `rep-${crypto.randomUUID().slice(0, 8)}`;
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO f20_replication_projects (
          id, source_pilot_id, source_blueprint_id, source_blueprint_version,
          target_pilot_id, target_blueprint_id, compatibility_verdict,
          comparison_json, comparison_markdown, checklist_markdown,
          checklist_items_json, created_by_uid, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.sourcePilotId,
        input.sourceBlueprintId,
        input.sourceBlueprintVersion,
        input.targetPilotId,
        input.targetBlueprintId,
        input.compatibilityVerdict,
        JSON.stringify(input.comparisonJson),
        input.comparisonMarkdown,
        input.checklistMarkdown,
        JSON.stringify(input.checklistItems),
        input.createdByUid,
        now,
      );
    return this.getReplication(id)!;
  }

  getReplication(id: string): ReplicationProjectRecord | null {
    const r = this.db.prepare('SELECT * FROM f20_replication_projects WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    if (!r) return null;
    return {
      id: String(r.id),
      sourcePilotId: String(r.source_pilot_id),
      sourceBlueprintId: String(r.source_blueprint_id),
      sourceBlueprintVersion: Number(r.source_blueprint_version),
      targetPilotId: String(r.target_pilot_id),
      targetBlueprintId: r.target_blueprint_id ? String(r.target_blueprint_id) : null,
      compatibilityVerdict: String(r.compatibility_verdict),
      comparisonJson: parseJson<Record<string, unknown>>(r.comparison_json, {}),
      comparisonMarkdown: String(r.comparison_markdown),
      checklistMarkdown: String(r.checklist_markdown),
      checklistItems: parseJson<ReplicationProjectRecord['checklistItems']>(r.checklist_items_json, []),
      createdByUid: String(r.created_by_uid),
      createdAt: String(r.created_at),
    };
  }

  listReplicationsForUser(uid: string, privileged: boolean): ReplicationProjectRecord[] {
    const allowedPilots = new Set(this.listPilots(uid, privileged).map((p) => p.id));
    const rows = this.db.prepare('SELECT * FROM f20_replication_projects ORDER BY created_at DESC').all() as Array<Record<string, unknown>>;
    return rows
      .map((r) => this.getReplication(String(r.id))!)
      .filter((rep) => allowedPilots.has(rep.sourcePilotId) || allowedPilots.has(rep.targetPilotId));
  }

  updateChecklistItemStatus(
    replicationId: string,
    itemId: string,
    status: 'PENDING' | 'IN_PROGRESS' | 'COMPLETE' | 'NOT_APPLICABLE',
  ): ReplicationProjectRecord | null {
    const rep = this.getReplication(replicationId);
    if (!rep) return null;
    const now = new Date().toISOString();
    const updated = rep.checklistItems.map((it) =>
      it.id === itemId ? { ...it, status, updatedAt: now } : it,
    );
    this.db
      .prepare('UPDATE f20_replication_projects SET checklist_items_json = ? WHERE id = ?')
      .run(JSON.stringify(updated), replicationId);
    return this.getReplication(replicationId);
  }

  saveExportFile(input: {
    pilotId: string;
    blueprintId: string;
    version: number;
    exportType: DocumentExportRecord['exportType'];
    fileName: string;
    mimeType: string;
    content: Buffer;
    createdByUid: string;
  }): DocumentExportRecord {
    const id = `exp-${crypto.randomUUID().slice(0, 8)}`;
    const safeName = input.fileName.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 120);
    const sha256 = crypto.createHash('sha256').update(input.content).digest('hex');
    const storagePath = path.join(this.exportsDir, `${id}-${safeName}`);
    fs.mkdirSync(this.exportsDir, { recursive: true });
    fs.writeFileSync(storagePath, input.content);
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO f20_document_exports (
          id, pilot_id, blueprint_id, version, export_type, file_name, mime_type,
          size_bytes, sha256, storage_path, created_by_uid, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.pilotId,
        input.blueprintId,
        input.version,
        input.exportType,
        safeName,
        input.mimeType,
        input.content.byteLength,
        sha256,
        storagePath,
        input.createdByUid,
        now,
      );
    return this.getExport(id)!;
  }

  getExport(exportId: string): DocumentExportRecord | null {
    const r = this.db.prepare('SELECT * FROM f20_document_exports WHERE id = ?').get(exportId) as Record<string, unknown> | undefined;
    if (!r) return null;
    return {
      id: String(r.id),
      pilotId: String(r.pilot_id),
      blueprintId: String(r.blueprint_id),
      version: Number(r.version),
      exportType: String(r.export_type) as DocumentExportRecord['exportType'],
      fileName: String(r.file_name),
      mimeType: String(r.mime_type),
      sizeBytes: Number(r.size_bytes),
      sha256: String(r.sha256),
      storagePath: String(r.storage_path),
      createdByUid: String(r.created_by_uid),
      createdAt: String(r.created_at),
    };
  }

  listExportsForUser(uid: string, privileged: boolean, pilotId?: string): DocumentExportRecord[] {
    const allowedPilots = new Set(this.listPilots(uid, privileged).map((p) => p.id));
    const rows = pilotId
      ? this.db
          .prepare('SELECT * FROM f20_document_exports WHERE pilot_id = ? ORDER BY created_at DESC')
          .all(pilotId)
      : this.db.prepare('SELECT * FROM f20_document_exports ORDER BY created_at DESC').all();
    return (rows as Array<Record<string, unknown>>)
      .filter((r) => allowedPilots.has(String(r.pilot_id)))
      .map((r) => this.getExport(String(r.id))!);
  }

  getPilotBundle(pilotId: string) {
    const pilot = this.getPilot(pilotId);
    if (!pilot) return null;
    const site = this.getSite(pilotId);
    const observations = this.listObservations(pilotId);
    const sourceReferences = this.listSourceReferences(pilotId);
    const monitoringLocations = this.listMonitoringLocations(pilotId);
    const monitoringRequirements = this.listMonitoringRequirements(pilotId);
    const infrastructure = this.listInfrastructure(pilotId);
    const budgetProfile = this.getBudgetProfile(pilotId);
    const budgetItems = this.listBudgetItems(pilotId);
    const blueprint = this.getBlueprintByPilot(pilotId);
    const versions = blueprint ? this.listVersions(blueprint.id) : [];
    const exportsList = this.listExportsForUser(pilot.ownerUid, true, pilotId);
    return {
      pilot,
      site,
      observations,
      sourceReferences,
      monitoringLocations,
      monitoringRequirements,
      infrastructure,
      budgetProfile,
      budgetItems,
      blueprint,
      versions,
      exports: exportsList,
    };
  }
}
