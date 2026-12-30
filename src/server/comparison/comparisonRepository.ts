import crypto from 'node:crypto';
import type { BackendDatabase } from '../db';
import {
  DEFAULT_COMPARABILITY_THRESHOLDS,
  DEFAULT_COMPARABILITY_WEIGHTS,
  type CanonicalMeasurementView,
  type CanonicalSiteSummary,
  type ComparisonAssessmentRecord,
  type ComparisonAuditEventRecord,
  type ComparisonDatasetRecord,
  type ComparisonGroupRecord,
  type ComparisonGroupSiteRecord,
  type ComparisonReviewRecord,
} from './comparisonTypes';
import { normalizeParameterCode } from './comparisonEngine';

function safeJsonParse<T>(raw: unknown, fallback: T): T {
  if (typeof raw !== 'string' || !raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export class ComparisonRepository {
  constructor(readonly db: BackendDatabase) {}

  // --------------------------------------------------------------------------
  // Canonical Monitoring-Site Discovery (Zero duplication!)
  // Aggregates impact_sites, monitoring_stations, environmental_devices, soil_sites
  // --------------------------------------------------------------------------
  listCanonicalSites(filters?: {
    search?: string;
    region?: string;
    category?: string;
    watershedId?: string;
    parameter?: string;
    includeRestricted?: boolean;
  }): CanonicalSiteSummary[] {
    const sites: CanonicalSiteSummary[] = [];
    const seenIds = new Set<string>();

    // Measurement aggregates keyed by site_id AND device_id
    const measStats = new Map<
      string,
      { params: Set<string>; count: number; validated: number; minAt: string | null; maxAt: string | null }
    >();
    const addMeasStat = (key: string, param: string, status: string, measuredAt: string) => {
      if (!key) return;
      let st = measStats.get(key);
      if (!st) {
        st = { params: new Set(), count: 0, validated: 0, minAt: null, maxAt: null };
        measStats.set(key, st);
      }
      st.params.add(normalizeParameterCode(param));
      st.count += 1;
      if (['VALIDATED', 'ACCEPTED', 'APPROVED'].includes(status.toUpperCase())) st.validated += 1;
      if (measuredAt && (!st.minAt || measuredAt < st.minAt)) st.minAt = measuredAt;
      if (measuredAt && (!st.maxAt || measuredAt > st.maxAt)) st.maxAt = measuredAt;
    };

    try {
      const mRows = this.db.db
        .prepare(
          `SELECT site_id, device_id, measurement_type, validation_status, measured_at
           FROM environmental_measurements`,
        )
        .all() as Array<Record<string, unknown>>;
      for (const r of mRows) {
        const sid = String(r.site_id || '');
        const did = String(r.device_id || '');
        const param = String(r.measurement_type || '');
        const valStatus = String(r.validation_status || '');
        const at = String(r.measured_at || '');
        if (sid) addMeasStat(sid, param, valStatus, at);
        if (did && did !== sid) addMeasStat(did, param, valStatus, at);
      }
    } catch {
      // Table guaranteed by schema, guard for isolated unit tests
    }

    const enrich = (base: Omit<CanonicalSiteSummary, 'availableParameters' | 'measurementCount' | 'validatedCount' | 'earliestMeasuredAt' | 'latestMeasuredAt'>): CanonicalSiteSummary => {
      const st = measStats.get(base.siteId) || measStats.get(base.siteCode);
      return {
        ...base,
        availableParameters: st ? Array.from(st.params).sort() : [],
        measurementCount: st?.count ?? 0,
        validatedCount: st?.validated ?? 0,
        earliestMeasuredAt: st?.minAt ?? null,
        latestMeasuredAt: st?.maxAt ?? null,
      };
    };

    // 1. F07 impact_sites
    try {
      const rows = this.db.db.prepare('SELECT * FROM impact_sites ORDER BY created_at DESC').all() as Array<Record<string, unknown>>;
      for (const r of rows) {
        const id = String(r.id);
        if (seenIds.has(id)) continue;
        seenIds.add(id);
        sites.push(
          enrich({
            siteId: id,
            sourceEntity: 'impact_sites',
            siteCode: String(r.site_code || id),
            name: String(r.name || id),
            category: 'impact',
            region: String(safeJsonParse<Record<string, unknown>>(r.baseline_characteristics_json, {}).region || ''),
            lat: r.lat === null || r.lat === undefined ? null : Number(r.lat),
            lng: r.lng === null || r.lng === undefined ? null : Number(r.lng),
            watershedId: r.watershed_id ? String(r.watershed_id) : null,
            f04ConnectivityId: r.f04_connectivity_id ? String(r.f04_connectivity_id) : null,
            hydrologicalPosition: String(r.hydrological_position || 'UNKNOWN'),
            roleHint: String(r.role_hint || 'UNASSIGNED'),
            landCoverSummary: String(r.land_cover_summary || ''),
            privacyMode: 'public_exact',
            notes: String(r.notes || ''),
          }),
        );
      }
    } catch { /* ignore */ }

    // 2. F10 monitoring_stations
    try {
      const rows = this.db.db.prepare('SELECT * FROM monitoring_stations ORDER BY created_at DESC').all() as Array<Record<string, unknown>>;
      for (const r of rows) {
        const privacyMode = String(r.privacy_mode || 'public_approximate');
        if (privacyMode === 'restricted_organization' && !filters?.includeRestricted) continue;
        const id = String(r.id);
        if (seenIds.has(id)) continue;
        seenIds.add(id);
        sites.push(
          enrich({
            siteId: id,
            sourceEntity: 'monitoring_stations',
            siteCode: String(r.code || id),
            name: String(r.name || id),
            category: 'multi',
            region: String(r.region || ''),
            lat: r.lat === null || r.lat === undefined ? null : Number(r.lat),
            lng: r.lng === null || r.lng === undefined ? null : Number(r.lng),
            watershedId: null,
            f04ConnectivityId: null,
            hydrologicalPosition: 'UNKNOWN',
            roleHint: 'UNASSIGNED',
            landCoverSummary: '',
            privacyMode,
            notes: String(r.description || ''),
          }),
        );
      }
    } catch { /* ignore */ }

    // 3. F09 soil_sites
    try {
      const rows = this.db.db.prepare('SELECT * FROM soil_sites WHERE is_active = 1 ORDER BY created_at DESC').all() as Array<Record<string, unknown>>;
      for (const r of rows) {
        const privacyMode = String(r.privacy_mode || 'public_approximate');
        if (privacyMode === 'restricted_organization' && !filters?.includeRestricted) continue;
        const id = String(r.id);
        if (seenIds.has(id)) continue;
        seenIds.add(id);
        sites.push(
          enrich({
            siteId: id,
            sourceEntity: 'soil_sites',
            siteCode: id,
            name: String(r.name || id),
            category: 'soil',
            region: String(r.region || ''),
            lat: r.lat === null || r.lat === undefined ? null : Number(r.lat),
            lng: r.lng === null || r.lng === undefined ? null : Number(r.lng),
            watershedId: null,
            f04ConnectivityId: null,
            hydrologicalPosition: 'UNKNOWN',
            roleHint: 'UNASSIGNED',
            landCoverSummary: String(r.land_use || ''),
            privacyMode,
            notes: String(r.description || ''),
          }),
        );
      }
    } catch { /* ignore */ }

    // 4. F10 environmental_devices (excluding retired or simulated-only unless listed)
    try {
      const rows = this.db.db.prepare('SELECT device_id, category, payload_json, mode FROM environmental_devices').all() as Array<Record<string, unknown>>;
      for (const r of rows) {
        const payload = safeJsonParse<Record<string, unknown>>(r.payload_json, {});
        const privacyMode = String(payload.privacyMode || 'public_approximate');
        if (privacyMode === 'restricted_organization' && !filters?.includeRestricted) continue;
        const id = String(r.device_id);
        if (seenIds.has(id)) continue;
        seenIds.add(id);
        const loc = (payload.location ?? {}) as Record<string, unknown>;
        const mode = String(r.mode || payload.mode || 'PHYSICAL');
        const dtype = String(payload.deviceType || r.category || '').toLowerCase();
        const deviceName = String(payload.deviceName || payload.name || id);
        const category: CanonicalSiteSummary['category'] =
          dtype.includes('air') ? 'air' : dtype.includes('soil') ? 'soil' : 'water';
        sites.push(
          enrich({
            siteId: id,
            sourceEntity: 'environmental_devices',
            siteCode: id,
            name: `${deviceName}${mode === 'SIMULATED' ? ' (SIMULATED)' : ''}`,
            category,
            region: String(loc.label || ''),
            lat: typeof loc.lat === 'number' && Number.isFinite(loc.lat) ? loc.lat : null,
            lng: typeof loc.lng === 'number' && Number.isFinite(loc.lng) ? loc.lng : null,
            watershedId: null,
            f04ConnectivityId: null,
            hydrologicalPosition: 'UNKNOWN',
            roleHint: 'UNASSIGNED',
            landCoverSummary: '',
            privacyMode,
            notes: mode === 'SIMULATED' ? 'Simulated device — excluded from real comparison datasets by default.' : '',
          }),
        );
      }
    } catch { /* ignore */ }

    const search = (filters?.search || '').trim().toLowerCase();
    const region = (filters?.region || '').trim().toLowerCase();
    const category = (filters?.category || '').trim().toLowerCase();
    const watershedId = (filters?.watershedId || '').trim().toLowerCase();
    const parameter = filters?.parameter ? normalizeParameterCode(filters.parameter) : '';

    return sites.filter((s) => {
      if (search && !`${s.siteId} ${s.siteCode} ${s.name} ${s.region}`.toLowerCase().includes(search)) return false;
      if (region && !s.region.toLowerCase().includes(region)) return false;
      if (category && category !== 'all' && s.category !== category) return false;
      if (watershedId && (s.watershedId || '').toLowerCase() !== watershedId) return false;
      if (parameter && !s.availableParameters.includes(parameter)) return false;
      return true;
    });
  }

  getCanonicalSiteById(siteId: string, includeRestricted = true): CanonicalSiteSummary | null {
    return this.listCanonicalSites({ includeRestricted }).find((s) => s.siteId === siteId || s.siteCode === siteId) ?? null;
  }

  queryCanonicalMeasurements(filters: {
    siteIds: string[];
    parameter?: string;
    fromIso?: string;
    toIso?: string;
    limit?: number;
  }): CanonicalMeasurementView[] {
    if (filters.siteIds.length === 0) return [];
    const placeholders = filters.siteIds.map(() => '?').join(',');
    const clauses: string[] = [`(m.site_id IN (${placeholders}) OR m.device_id IN (${placeholders}))`];
    const args: Array<string | number> = [...filters.siteIds, ...filters.siteIds];

    if (filters.parameter) {
      clauses.push('LOWER(m.measurement_type) = ?');
      args.push(normalizeParameterCode(filters.parameter));
    }
    if (filters.fromIso) {
      clauses.push('m.measured_at >= ?');
      args.push(filters.fromIso);
    }
    if (filters.toIso) {
      clauses.push('m.measured_at <= ?');
      args.push(filters.toIso);
    }

    const limit = Math.min(5000, Math.max(1, filters.limit ?? 2000));
    const rows = this.db.db
      .prepare(
        `SELECT m.id, m.device_id, m.site_id, m.sample_id, m.measurement_type, m.measured_at,
                m.validation_status, m.data_origin, m.source_system,
                m.canonical_value, m.canonical_unit, m.original_value, m.original_unit, m.payload_json,
                q.overall_status AS qa_overall_status, q.flags_json AS qa_flags_json,
                u.combined_standard_uncertainty AS unc_sd
         FROM environmental_measurements m
         LEFT JOIN measurement_qa_results q ON q.measurement_id = m.id
         LEFT JOIN measurement_uncertainty u ON u.measurement_id = m.id
         WHERE ${clauses.join(' AND ')}
         ORDER BY m.measured_at ASC
         LIMIT ?`,
      )
      .all(...args, limit) as Array<Record<string, unknown>>;

    return rows.map((r) => {
      const payload = safeJsonParse<Record<string, unknown>>(r.payload_json, {});
      const meta = (payload.metadata ?? {}) as Record<string, unknown>;
      const rawOrig = r.original_value ?? payload.value;
      const origVal = rawOrig === null || rawOrig === undefined || rawOrig === '' ? null : Number(rawOrig);
      const rawCanon = r.canonical_value ?? rawOrig;
      const canonVal = rawCanon === null || rawCanon === undefined || rawCanon === '' ? null : Number(rawCanon);
      const origUnit = String(r.original_unit || payload.unit || '');
      const canonUnit = String(r.canonical_unit || origUnit);
      const effectiveSiteId = String(r.site_id || r.device_id || '');
      const qaStatus = String(r.qa_overall_status || r.validation_status || 'UNVALIDATED').toUpperCase();
      const calStatus = String(payload.calibrationStatus || meta.calibrationStatus || 'UNKNOWN').toUpperCase();
      const flags = safeJsonParse<string[]>(r.qa_flags_json, []);

      return {
        id: String(r.id),
        deviceId: String(r.device_id || ''),
        siteId: effectiveSiteId,
        sampleId: String(r.sample_id || ''),
        parameter: normalizeParameterCode(String(r.measurement_type || '')),
        measuredAtUtc: String(r.measured_at || ''),
        originalValue: origVal !== null && Number.isFinite(origVal) ? origVal : null,
        originalUnit: origUnit,
        canonicalValue: canonVal !== null && Number.isFinite(canonVal) ? canonVal : null,
        canonicalUnit: canonUnit,
        conversionApplied: false,
        conversionFormula: 'raw',
        qaStatus,
        calibrationStatus: calStatus,
        uncertaintySd: r.unc_sd === null || r.unc_sd === undefined ? null : Number(r.unc_sd),
        dataOrigin: String(r.data_origin || payload.dataOrigin || 'UNKNOWN'),
        sourceSystem: String(r.source_system || 'TELEMETRY'),
        flags: Array.isArray(flags) ? flags : [],
      };
    });
  }

  // --------------------------------------------------------------------------
  // Comparison Groups & Site Associations
  // --------------------------------------------------------------------------
  private mapGroupRow(r: Record<string, unknown>): ComparisonGroupRecord {
    return {
      id: String(r.id),
      ownerUid: String(r.owner_uid),
      ownerDisplay: String(r.owner_display),
      name: String(r.name),
      description: String(r.description || ''),
      studyRef: String(r.study_ref || ''),
      interventionId: r.intervention_id ? String(r.intervention_id) : null,
      objective: String(r.objective || ''),
      parameterCode: String(r.parameter_code),
      canonicalUnit: String(r.canonical_unit || ''),
      beforeStart: String(r.before_start),
      beforeEnd: String(r.before_end),
      afterStart: String(r.after_start),
      afterEnd: String(r.after_end),
      timezone: String(r.timezone || 'UTC'),
      f04ConnectivityId: r.f04_connectivity_id ? String(r.f04_connectivity_id) : null,
      inclusionCriteria: safeJsonParse(r.inclusion_criteria_json, {}),
      thresholds: safeJsonParse(r.thresholds_json, DEFAULT_COMPARABILITY_THRESHOLDS),
      weights: safeJsonParse(r.weights_json, DEFAULT_COMPARABILITY_WEIGHTS),
      status: String(r.status || 'DRAFT') as ComparisonGroupRecord['status'],
      version: Number(r.version ?? 1),
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    };
  }

  saveGroup(g: ComparisonGroupRecord): void {
    this.db.db
      .prepare(
        `INSERT INTO comparison_groups (
           id, owner_uid, owner_display, name, description, study_ref, intervention_id,
           objective, parameter_code, canonical_unit, before_start, before_end, after_start, after_end,
           timezone, f04_connectivity_id, inclusion_criteria_json, thresholds_json, weights_json,
           status, version, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           name=excluded.name,
           description=excluded.description,
           study_ref=excluded.study_ref,
           intervention_id=excluded.intervention_id,
           objective=excluded.objective,
           parameter_code=excluded.parameter_code,
           canonical_unit=excluded.canonical_unit,
           before_start=excluded.before_start,
           before_end=excluded.before_end,
           after_start=excluded.after_start,
           after_end=excluded.after_end,
           timezone=excluded.timezone,
           f04_connectivity_id=excluded.f04_connectivity_id,
           inclusion_criteria_json=excluded.inclusion_criteria_json,
           thresholds_json=excluded.thresholds_json,
           weights_json=excluded.weights_json,
           status=excluded.status,
           version=excluded.version,
           updated_at=excluded.updated_at`,
      )
      .run(
        g.id,
        g.ownerUid,
        g.ownerDisplay,
        g.name,
        g.description,
        g.studyRef,
        g.interventionId,
        g.objective,
        g.parameterCode,
        g.canonicalUnit,
        g.beforeStart,
        g.beforeEnd,
        g.afterStart,
        g.afterEnd,
        g.timezone,
        g.f04ConnectivityId,
        JSON.stringify(g.inclusionCriteria),
        JSON.stringify(g.thresholds),
        JSON.stringify(g.weights),
        g.status,
        g.version,
        g.createdAt,
        g.updatedAt,
      );
  }

  getGroup(id: string): ComparisonGroupRecord | null {
    const r = this.db.db.prepare('SELECT * FROM comparison_groups WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    return r ? this.mapGroupRow(r) : null;
  }

  listGroups(ownerUid: string, includeAll: boolean): ComparisonGroupRecord[] {
    const rows = includeAll
      ? (this.db.db.prepare('SELECT * FROM comparison_groups ORDER BY updated_at DESC').all() as Array<Record<string, unknown>>)
      : (this.db.db.prepare('SELECT * FROM comparison_groups WHERE owner_uid = ? ORDER BY updated_at DESC').all(ownerUid) as Array<Record<string, unknown>>);
    return rows.map((r) => this.mapGroupRow(r));
  }

  upsertGroupSite(s: ComparisonGroupSiteRecord): void {
    this.db.db
      .prepare(
        `INSERT INTO comparison_group_sites (
           id, group_id, site_id, source_entity, site_name, site_role, added_by_uid, notes, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(group_id, site_id) DO UPDATE SET
           source_entity=excluded.source_entity,
           site_name=excluded.site_name,
           site_role=excluded.site_role,
           notes=excluded.notes,
           updated_at=excluded.updated_at`,
      )
      .run(s.id, s.groupId, s.siteId, s.sourceEntity, s.siteName, s.siteRole, s.addedByUid, s.notes, s.createdAt, s.updatedAt);
  }

  removeGroupSite(groupId: string, siteId: string): boolean {
    const info = this.db.db
      .prepare('DELETE FROM comparison_group_sites WHERE group_id = ? AND site_id = ?')
      .run(groupId, siteId);
    return Number(info.changes ?? 0) > 0;
  }

  listGroupSites(groupId: string): ComparisonGroupSiteRecord[] {
    const rows = this.db.db
      .prepare('SELECT * FROM comparison_group_sites WHERE group_id = ? ORDER BY site_role ASC, created_at ASC')
      .all(groupId) as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: String(r.id),
      groupId: String(r.group_id),
      siteId: String(r.site_id),
      sourceEntity: String(r.source_entity) as ComparisonGroupSiteRecord['sourceEntity'],
      siteName: String(r.site_name),
      siteRole: String(r.site_role) as ComparisonGroupSiteRecord['siteRole'],
      addedByUid: String(r.added_by_uid),
      notes: String(r.notes || ''),
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    }));
  }

  // --------------------------------------------------------------------------
  // Assessments (versioned; historical approved versions preserved)
  // --------------------------------------------------------------------------
  private mapAssessmentRow(r: Record<string, unknown>): ComparisonAssessmentRecord {
    return {
      id: String(r.id),
      groupId: String(r.group_id),
      siteId: String(r.site_id),
      treatmentSiteId: r.treatment_site_id ? String(r.treatment_site_id) : null,
      assessmentVersion: Number(r.assessment_version ?? 1),
      scoringModelVersion: String(r.scoring_model_version),
      aggregateScore: r.aggregate_score === null || r.aggregate_score === undefined ? null : Number(r.aggregate_score),
      effectiveWeightSum: Number(r.effective_weight_sum ?? 0),
      eligibilityStatus: String(r.eligibility_status) as ComparisonAssessmentRecord['eligibilityStatus'],
      baselineEvidenceStatus: String(r.baseline_evidence_status) as ComparisonAssessmentRecord['baselineEvidenceStatus'],
      disqualifiers: safeJsonParse(r.disqualifiers_json, []),
      dimensions: safeJsonParse(r.dimensions_json, []),
      thresholds: safeJsonParse(r.thresholds_json, DEFAULT_COMPARABILITY_THRESHOLDS),
      weights: safeJsonParse(r.weights_json, DEFAULT_COMPARABILITY_WEIGHTS),
      warnings: safeJsonParse(r.warnings_json, []),
      missingInformation: safeJsonParse(r.missing_info_json, []),
      assessedByUid: String(r.assessed_by_uid),
      assessedAt: String(r.assessed_at),
      isCurrent: Boolean(r.is_current),
    };
  }

  saveAssessment(a: ComparisonAssessmentRecord): void {
    this.db.db
      .prepare('UPDATE comparison_assessments SET is_current = 0 WHERE group_id = ? AND site_id = ?')
      .run(a.groupId, a.siteId);
    this.db.db
      .prepare(
        `INSERT INTO comparison_assessments (
           id, group_id, site_id, treatment_site_id, assessment_version, scoring_model_version,
           aggregate_score, effective_weight_sum, eligibility_status, baseline_evidence_status,
           disqualifiers_json, dimensions_json, thresholds_json, weights_json,
           warnings_json, missing_info_json, assessed_by_uid, assessed_at, is_current
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
      )
      .run(
        a.id,
        a.groupId,
        a.siteId,
        a.treatmentSiteId,
        a.assessmentVersion,
        a.scoringModelVersion,
        a.aggregateScore,
        a.effectiveWeightSum,
        a.eligibilityStatus,
        a.baselineEvidenceStatus,
        JSON.stringify(a.disqualifiers),
        JSON.stringify(a.dimensions),
        JSON.stringify(a.thresholds),
        JSON.stringify(a.weights),
        JSON.stringify(a.warnings),
        JSON.stringify(a.missingInformation),
        a.assessedByUid,
        a.assessedAt,
      );
  }

  getNextAssessmentVersion(groupId: string, siteId: string): number {
    const row = this.db.db
      .prepare('SELECT MAX(assessment_version) AS max_v FROM comparison_assessments WHERE group_id = ? AND site_id = ?')
      .get(groupId, siteId) as { max_v: number | null } | undefined;
    return Number(row?.max_v ?? 0) + 1;
  }

  listAssessments(groupId: string, currentOnly = false): ComparisonAssessmentRecord[] {
    const sql = currentOnly
      ? 'SELECT * FROM comparison_assessments WHERE group_id = ? AND is_current = 1 ORDER BY assessed_at DESC'
      : 'SELECT * FROM comparison_assessments WHERE group_id = ? ORDER BY assessed_at DESC, assessment_version DESC';
    const rows = this.db.db.prepare(sql).all(groupId) as Array<Record<string, unknown>>;
    return rows.map((r) => this.mapAssessmentRow(r));
  }

  // --------------------------------------------------------------------------
  // Comparison Datasets (versioned & reproducible)
  // --------------------------------------------------------------------------
  private mapDatasetRow(r: Record<string, unknown>): ComparisonDatasetRecord {
    return {
      id: String(r.id),
      groupId: String(r.group_id),
      version: Number(r.version ?? 1),
      name: String(r.name),
      parameterCode: String(r.parameter_code),
      canonicalUnit: String(r.canonical_unit),
      beforeStart: String(r.before_start),
      beforeEnd: String(r.before_end),
      afterStart: String(r.after_start),
      afterEnd: String(r.after_end),
      treatmentSiteIds: safeJsonParse(r.treatment_site_ids_json, []),
      comparisonSiteIds: safeJsonParse(r.comparison_site_ids_json, []),
      sourceAssessmentIds: safeJsonParse(r.source_assessment_ids_json, []),
      appliedFilters: safeJsonParse(r.applied_filters_json, {}),
      coverageSummary: safeJsonParse(r.coverage_summary_json, {} as ComparisonDatasetRecord['coverageSummary']),
      qualityStatus: String(r.quality_status) as ComparisonDatasetRecord['qualityStatus'],
      status: String(r.status) as ComparisonDatasetRecord['status'],
      sha256: String(r.sha256),
      includedRefs: safeJsonParse(r.included_refs_json, []),
      excludedRefs: safeJsonParse(r.excluded_refs_json, []),
      provenance: safeJsonParse(r.provenance_json, {}),
      f07HandoffStatus: String(r.f07_handoff_status || 'NOT_SENT') as ComparisonDatasetRecord['f07HandoffStatus'],
      f07DatasetId: r.f07_dataset_id ? String(r.f07_dataset_id) : null,
      f07EvaluationId: r.f07_evaluation_id ? String(r.f07_evaluation_id) : null,
      f07HandedOffAt: r.f07_handed_off_at ? String(r.f07_handed_off_at) : null,
      reviewedByUid: r.reviewed_by_uid ? String(r.reviewed_by_uid) : null,
      reviewedAt: r.reviewed_at ? String(r.reviewed_at) : null,
      reviewReason: r.review_reason ? String(r.review_reason) : null,
      createdByUid: String(r.created_by_uid),
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    };
  }

  getNextDatasetVersion(groupId: string): number {
    const row = this.db.db
      .prepare('SELECT MAX(version) AS max_v FROM comparison_datasets WHERE group_id = ?')
      .get(groupId) as { max_v: number | null } | undefined;
    return Number(row?.max_v ?? 0) + 1;
  }

  saveDataset(d: ComparisonDatasetRecord): void {
    this.db.db
      .prepare(
        `INSERT INTO comparison_datasets (
           id, group_id, version, name, parameter_code, canonical_unit,
           before_start, before_end, after_start, after_end,
           treatment_site_ids_json, comparison_site_ids_json, source_assessment_ids_json,
           applied_filters_json, coverage_summary_json, quality_status, status, sha256,
           included_refs_json, excluded_refs_json, provenance_json,
           f07_handoff_status, f07_dataset_id, f07_evaluation_id, f07_handed_off_at,
           reviewed_by_uid, reviewed_at, review_reason, created_by_uid, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           status=excluded.status,
           f07_handoff_status=excluded.f07_handoff_status,
           f07_dataset_id=excluded.f07_dataset_id,
           f07_evaluation_id=excluded.f07_evaluation_id,
           f07_handed_off_at=excluded.f07_handed_off_at,
           reviewed_by_uid=excluded.reviewed_by_uid,
           reviewed_at=excluded.reviewed_at,
           review_reason=excluded.review_reason,
           updated_at=excluded.updated_at`,
      )
      .run(
        d.id,
        d.groupId,
        d.version,
        d.name,
        d.parameterCode,
        d.canonicalUnit,
        d.beforeStart,
        d.beforeEnd,
        d.afterStart,
        d.afterEnd,
        JSON.stringify(d.treatmentSiteIds),
        JSON.stringify(d.comparisonSiteIds),
        JSON.stringify(d.sourceAssessmentIds),
        JSON.stringify(d.appliedFilters),
        JSON.stringify(d.coverageSummary),
        d.qualityStatus,
        d.status,
        d.sha256,
        JSON.stringify(d.includedRefs),
        JSON.stringify(d.excludedRefs),
        JSON.stringify(d.provenance),
        d.f07HandoffStatus,
        d.f07DatasetId,
        d.f07EvaluationId,
        d.f07HandedOffAt,
        d.reviewedByUid,
        d.reviewedAt,
        d.reviewReason,
        d.createdByUid,
        d.createdAt,
        d.updatedAt,
      );
  }

  getDataset(id: string): ComparisonDatasetRecord | null {
    const r = this.db.db.prepare('SELECT * FROM comparison_datasets WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    return r ? this.mapDatasetRow(r) : null;
  }

  listDatasets(groupId: string): ComparisonDatasetRecord[] {
    const rows = this.db.db
      .prepare('SELECT * FROM comparison_datasets WHERE group_id = ? ORDER BY version DESC')
      .all(groupId) as Array<Record<string, unknown>>;
    return rows.map((r) => this.mapDatasetRow(r));
  }

  // --------------------------------------------------------------------------
  // Reviews & Audit Events
  // --------------------------------------------------------------------------
  appendReview(r: ComparisonReviewRecord): void {
    this.db.db
      .prepare(
        `INSERT INTO comparison_reviews (
           id, group_id, dataset_id, action, decision, reason,
           actor_uid, actor_display, actor_role, metadata_json, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        r.id,
        r.groupId,
        r.datasetId,
        r.action,
        r.decision,
        r.reason,
        r.actorUid,
        r.actorDisplay,
        r.actorRole,
        JSON.stringify(r.metadata),
        r.createdAt,
      );
  }

  listReviews(groupId: string): ComparisonReviewRecord[] {
    const rows = this.db.db
      .prepare('SELECT * FROM comparison_reviews WHERE group_id = ? ORDER BY created_at DESC')
      .all(groupId) as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: String(r.id),
      groupId: String(r.group_id),
      datasetId: r.dataset_id ? String(r.dataset_id) : null,
      action: String(r.action) as ComparisonReviewRecord['action'],
      decision: String(r.decision),
      reason: String(r.reason || ''),
      actorUid: String(r.actor_uid),
      actorDisplay: String(r.actor_display),
      actorRole: String(r.actor_role),
      metadata: safeJsonParse(r.metadata_json, {}),
      createdAt: String(r.created_at),
    }));
  }

  appendAuditEvent(ev: Omit<ComparisonAuditEventRecord, 'id'> & { id?: string }): void {
    this.db.db
      .prepare(
        `INSERT INTO comparison_audit_events (
           id, group_id, dataset_id, actor_uid, actor_display, action, detail_json, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        ev.id || `cmpaud-${crypto.randomUUID().slice(0, 10)}`,
        ev.groupId,
        ev.datasetId,
        ev.actorUid,
        ev.actorDisplay,
        ev.action,
        JSON.stringify(ev.detail),
        ev.createdAt,
      );
  }

  listAuditEvents(limit = 100): ComparisonAuditEventRecord[] {
    const rows = this.db.db
      .prepare('SELECT * FROM comparison_audit_events ORDER BY created_at DESC LIMIT ?')
      .all(Math.min(500, Math.max(1, limit))) as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: String(r.id),
      groupId: r.group_id ? String(r.group_id) : null,
      datasetId: r.dataset_id ? String(r.dataset_id) : null,
      actorUid: String(r.actor_uid),
      actorDisplay: String(r.actor_display),
      action: String(r.action),
      detail: safeJsonParse(r.detail_json, {}),
      createdAt: String(r.created_at),
    }));
  }

  getDashboardSummary(ownerUid: string, includeAll: boolean) {
    const sites = this.listCanonicalSites({ includeRestricted: includeAll });
    const groups = this.listGroups(ownerUid, includeAll);
    const groupIds = groups.map((g) => g.id);
    let candidateSitesCount = 0;
    let approvedSitesCount = 0;
    let pendingAssessmentsCount = 0;
    let approvedDatasetsCount = 0;
    let baciReadyDatasetsCount = 0;
    let handedOffCount = 0;
    let incompleteDatasetsCount = 0;
    let warningCount = 0;

    for (const gid of groupIds) {
      const gs = this.listGroupSites(gid);
      candidateSitesCount += gs.filter((s) => s.siteRole === 'CANDIDATE_COMPARISON').length;
      approvedSitesCount += gs.filter((s) => s.siteRole === 'APPROVED_COMPARISON').length;
      const assess = this.listAssessments(gid, true);
      pendingAssessmentsCount += assess.filter((a) => a.eligibilityStatus === 'REQUIRES_REVIEW').length;
      warningCount += assess.reduce((acc, a) => acc + a.warnings.length + a.disqualifiers.length, 0);
      const dss = this.listDatasets(gid);
      approvedDatasetsCount += dss.filter((d) => d.status === 'APPROVED').length;
      baciReadyDatasetsCount += dss.filter((d) => d.status === 'APPROVED' && d.f07HandoffStatus !== 'BLOCKED').length;
      handedOffCount += dss.filter((d) => d.f07HandoffStatus === 'HANDED_OFF').length;
      incompleteDatasetsCount += dss.filter((d) => d.qualityStatus === 'INCOMPLETE' || d.qualityStatus === 'INELIGIBLE').length;
    }

    return {
      totalAvailableSites: sites.length,
      sitesWithCoordinates: sites.filter((s) => s.lat !== null && s.lng !== null).length,
      totalGroups: groups.length,
      approvedGroupsCount: groups.filter((g) => g.status === 'APPROVED').length,
      candidateSitesCount,
      approvedSitesCount,
      pendingAssessmentsCount,
      approvedDatasetsCount,
      baciReadyDatasetsCount,
      handedOffCount,
      incompleteDatasetsCount,
      warningCount,
      recentActivity: this.listAuditEvents(12).filter((e) => includeAll || (e.groupId && groupIds.includes(e.groupId))),
    };
  }
}
