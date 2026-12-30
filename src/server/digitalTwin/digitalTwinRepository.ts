import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { BackendDatabase } from '../db';
import type {
  DrainageConduitInput,
  DrainageNodeInput,
  DrainageOriginType,
  DrainageValidationResult,
  ModelCalibrationRecord,
  ModelInputDatasetRecord,
  ModelLifecycleState,
  ModelRunRecord,
  ModelScenarioRecord,
  ModelValidationRecord,
  ScenarioComparisonResult,
  SubcatchmentInput,
  WatershedModelRecord,
} from './digitalTwinTypes';

export interface DrainageNetworkBundle {
  network: {
    id: string;
    modelId: string;
    originType: DrainageOriginType;
    name: string;
    crsEpsg: number;
    isVerified: boolean;
    validation: DrainageValidationResult | Record<string, unknown>;
    metadata: Record<string, unknown>;
    createdAt: string;
    updatedAt: string;
  } | null;
  nodes: DrainageNodeInput[];
  conduits: DrainageConduitInput[];
  subcatchments: SubcatchmentInput[];
}

export interface ModelOutputArtifactRecord {
  id: string;
  modelId: string;
  runId: string | null;
  ownerUid: string;
  kind: string;
  format: string;
  fileName: string;
  safeStorageName: string;
  mimeType: string;
  sizeBytes: number;
  sha256: string;
  metadata: Record<string, unknown>;
  createdAt: string;
}

export interface ModelRunEventRecord {
  id: string;
  runId: string;
  stage: string;
  level: string;
  message: string;
  createdAt: string;
}

export interface ModelAuditEventRecord {
  id: string;
  modelId: string | null;
  runId: string | null;
  actorUid: string;
  actorDisplay: string;
  action: string;
  detail: Record<string, unknown>;
  createdAt: string;
}

export interface F04WatershedOption {
  analysisRunId: string;
  watershedId: string;
  label: string;
  aoiLabel: string;
  areaKm2: number;
  crsEpsg: number;
  demDatasetId: string | null;
  demProviderId: string;
  demResolutionM: number | null;
  demPath: string | null;
  boundaryGeoJson: GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon> | null;
  streamNetwork: {
    networkId: string;
    reachCount: number;
    maxStrahlerOrder: number;
    reaches: Array<Record<string, unknown>>;
  } | null;
  createdAt: string;
}

export interface F03RunOption {
  id: string;
  title: string;
  aoiLabel: string;
  analysisType: string;
  areaKm2: number;
  status: string;
  summary: Record<string, unknown>;
  createdAt: string;
}

export interface F05MeasurementOption {
  id: string;
  parameter: string;
  canonicalValue: number;
  canonicalUnit: string;
  measuredAt: string;
  siteId: string;
  siteLabel: string;
  lat: number | null;
  lng: number | null;
  validationStatus: string;
  dataSource: string;
  isSyntheticTestData: boolean;
}

function safeJsonParse<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export class DigitalTwinRepository {
  private readonly memoryArtifacts = new Map<string, Buffer>();

  constructor(private readonly db: BackendDatabase) {}

  // --------------------------------------------------------------------------
  // Dependency Read Helpers (F03, F04, F05)
  // --------------------------------------------------------------------------
  getDependencyCounts(): {
    f03RunsCount: number;
    f04RunsCount: number;
    f04WatershedsCount: number;
    f05ValidatedWaterCount: number;
  } {
    const f03RunsCount = Number(
      (this.db.db.prepare('SELECT COUNT(*) AS c FROM satellite_analysis_runs').get() as { c: number }).c,
    );
    const f04RunsCount = Number(
      (this.db.db.prepare('SELECT COUNT(*) AS c FROM hydrology_analysis_runs').get() as { c: number }).c,
    );
    const f04WatershedsCount = Number(
      (this.db.db.prepare('SELECT COUNT(*) AS c FROM hydrology_watersheds').get() as { c: number }).c,
    );
    const f05ValidatedWaterCount = Number(
      (
        this.db.db
          .prepare(
            `SELECT COUNT(*) AS c
             FROM environmental_measurements em
             LEFT JOIN measurement_qa_results qa ON qa.measurement_id = em.id
             WHERE COALESCE(qa.overall_status, em.validation_status) != 'REJECTED'`,
          )
          .get() as { c: number }
      ).c,
    );
    return { f03RunsCount, f04RunsCount, f04WatershedsCount, f05ValidatedWaterCount };
  }

  listF04WatershedOptions(limit = 50): F04WatershedOption[] {
    const rows = this.db.db
      .prepare(
        `SELECT hw.watershed_id, hw.analysis_run_id, hw.label, hw.area_km2, hw.payload_json, hw.created_at,
                har.aoi_label, har.crs_epsg, har.dataset_id, har.provider_id
         FROM hydrology_watersheds hw
         JOIN hydrology_analysis_runs har ON har.id = hw.analysis_run_id
         ORDER BY hw.created_at DESC
         LIMIT ?`,
      )
      .all(limit) as Array<{
      watershed_id: string;
      analysis_run_id: string;
      label: string;
      area_km2: number;
      payload_json: string;
      created_at: string;
      aoi_label: string;
      crs_epsg: number;
      dataset_id: string | null;
      provider_id: string;
    }>;

    return rows.map((row) => {
      const payload = safeJsonParse<Record<string, unknown>>(row.payload_json, {});
      const demInfo = this.getF04DemSource(row.dataset_id);
      const streamRow = this.db.db
        .prepare(
          `SELECT network_id, reach_count, max_strahler_order, payload_json
           FROM hydrology_stream_networks
           WHERE analysis_run_id = ?
           ORDER BY created_at DESC LIMIT 1`,
        )
        .get(row.analysis_run_id) as
        | { network_id: string; reach_count: number; max_strahler_order: number; payload_json: string }
        | undefined;

      const streamPayload = streamRow ? safeJsonParse<Record<string, unknown>>(streamRow.payload_json, {}) : {};
      const reaches = Array.isArray(streamPayload.reaches) ? (streamPayload.reaches as Array<Record<string, unknown>>) : [];

      return {
        analysisRunId: row.analysis_run_id,
        watershedId: row.watershed_id,
        label: row.label,
        aoiLabel: row.aoi_label,
        areaKm2: Number(row.area_km2),
        crsEpsg: Number(row.crs_epsg || 4326),
        demDatasetId: row.dataset_id,
        demProviderId: row.provider_id,
        demResolutionM: demInfo?.resolutionM ?? null,
        demPath: demInfo?.demPath ?? null,
        boundaryGeoJson:
          (payload.boundaryGeoJson as GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon> | undefined) ??
          (payload.geojson as GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon> | undefined) ??
          null,
        streamNetwork: streamRow
          ? {
              networkId: streamRow.network_id,
              reachCount: streamRow.reach_count,
              maxStrahlerOrder: streamRow.max_strahler_order,
              reaches,
            }
          : null,
        createdAt: row.created_at,
      };
    });
  }

  getF04DemSource(datasetId: string | null): { resolutionM: number | null; demPath: string | null; providerId: string } | null {
    if (!datasetId) return null;
    const src = this.db.db
      .prepare('SELECT provider_id, resolution_m FROM hydrology_dem_sources WHERE dataset_id = ?')
      .get(datasetId) as { provider_id: string; resolution_m: number } | undefined;
    if (!src) return null;
    const art = this.db.db
      .prepare('SELECT safe_storage_name FROM hydrology_dem_artifacts WHERE dataset_id = ? ORDER BY created_at DESC LIMIT 1')
      .get(datasetId) as { safe_storage_name: string } | undefined;
    let demPath: string | null = null;
    if (art && this.db.dbPath !== ':memory:') {
      const candidate = path.resolve(this.db.hydrologyArtifactsDir, path.basename(art.safe_storage_name));
      if (fs.existsSync(candidate)) {
        demPath = candidate;
      }
    }
    return {
      resolutionM: Number(src.resolution_m),
      demPath,
      providerId: src.provider_id,
    };
  }

  listF03RunOptions(limit = 50): F03RunOption[] {
    const rows = this.db.db
      .prepare(
        `SELECT id, title, aoi_label, analysis_type, area_km2, status, summary_json, created_at
         FROM satellite_analysis_runs
         ORDER BY created_at DESC
         LIMIT ?`,
      )
      .all(limit) as Array<{
      id: string;
      title: string;
      aoi_label: string;
      analysis_type: string;
      area_km2: number;
      status: string;
      summary_json: string;
      created_at: string;
    }>;
    return rows.map((r) => ({
      id: r.id,
      title: r.title,
      aoiLabel: r.aoi_label,
      analysisType: r.analysis_type,
      areaKm2: Number(r.area_km2),
      status: r.status,
      summary: safeJsonParse<Record<string, unknown>>(r.summary_json, {}),
      createdAt: r.created_at,
    }));
  }

  listF05NonRejectedWaterMeasurements(filters?: {
    parameter?: string;
    siteId?: string;
    limit?: number;
  }): F05MeasurementOption[] {
    const params: Array<string | number> = [];
    const where: string[] = ["COALESCE(qa.overall_status, em.validation_status) != 'REJECTED'"];
    if (filters?.parameter) {
      where.push('UPPER(em.measurement_type) = UPPER(?)');
      params.push(filters.parameter);
    }
    if (filters?.siteId) {
      where.push('em.site_id = ?');
      params.push(filters.siteId);
    }
    const limit = Math.min(500, Math.max(1, filters?.limit ?? 200));
    params.push(limit);

    const rows = this.db.db
      .prepare(
        `SELECT em.id, em.measurement_type, em.canonical_value, em.canonical_unit, em.measured_at,
                em.site_id, em.validation_status, em.payload_json, qa.overall_status AS qa_status
         FROM environmental_measurements em
         LEFT JOIN measurement_qa_results qa ON qa.measurement_id = em.id
         WHERE ${where.join(' AND ')}
         ORDER BY em.measured_at ASC
         LIMIT ?`,
      )
      .all(...params) as Array<{
      id: string;
      measurement_type: string;
      canonical_value: number | null;
      canonical_unit: string;
      measured_at: string;
      site_id: string;
      validation_status: string;
      payload_json: string;
      qa_status: string | null;
    }>;

    const out: F05MeasurementOption[] = [];
    for (const r of rows) {
      const p = safeJsonParse<Record<string, unknown>>(r.payload_json, {});
      const val = r.canonical_value ?? (typeof p.canonicalValue === 'number' ? p.canonicalValue : Number(p.value));
      if (!Number.isFinite(val)) continue;
      const meta = (p.metadata as Record<string, unknown> | undefined) ?? {};
      out.push({
        id: r.id,
        parameter: String(p.parameter || r.measurement_type),
        canonicalValue: Number(val),
        canonicalUnit: String(r.canonical_unit || p.canonicalUnit || p.unit || ''),
        measuredAt: r.measured_at,
        siteId: r.site_id || String(p.siteId || ''),
        siteLabel: String(p.siteLabel || r.site_id || 'EcoSphere Site'),
        lat: typeof p.lat === 'number' ? p.lat : null,
        lng: typeof p.lng === 'number' ? p.lng : null,
        validationStatus: r.qa_status || r.validation_status,
        dataSource: String(p.dataSource || 'F05_MEASUREMENT'),
        isSyntheticTestData: Boolean(meta.isSyntheticTestData),
      });
    }
    return out;
  }

  // --------------------------------------------------------------------------
  // Watershed Models CRUD
  // --------------------------------------------------------------------------
  createModel(record: WatershedModelRecord): void {
    this.db.db
      .prepare(
        `INSERT INTO watershed_models (
           id, owner_uid, owner_display, workspace_id, name, description, study_area, crs_epsg,
           f04_analysis_run_id, f04_watershed_id, dem_dataset_id, f03_analysis_run_id,
           status, calibration_status, validation_status, model_version, is_archived,
           boundary_geojson_json, config_json, provenance_json, validation_summary_json,
           created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        record.id,
        record.ownerUid,
        record.ownerDisplay,
        record.workspaceId,
        record.name,
        record.description,
        record.studyArea,
        record.crsEpsg,
        record.f04AnalysisRunId,
        record.f04WatershedId,
        record.demDatasetId,
        record.f03AnalysisRunId,
        record.status,
        record.calibrationStatus,
        record.validationStatus,
        record.modelVersion,
        record.isArchived ? 1 : 0,
        record.boundaryGeoJson ? JSON.stringify(record.boundaryGeoJson) : null,
        JSON.stringify(record.config),
        JSON.stringify(record.provenance),
        JSON.stringify(record.validationSummary),
        record.createdAt,
        record.updatedAt,
      );
  }

  updateModel(record: WatershedModelRecord): void {
    this.db.db
      .prepare(
        `UPDATE watershed_models
         SET name = ?, description = ?, study_area = ?, crs_epsg = ?,
             f04_analysis_run_id = ?, f04_watershed_id = ?, dem_dataset_id = ?, f03_analysis_run_id = ?,
             status = ?, calibration_status = ?, validation_status = ?, model_version = ?, is_archived = ?,
             boundary_geojson_json = ?, config_json = ?, provenance_json = ?, validation_summary_json = ?,
             updated_at = ?
         WHERE id = ?`,
      )
      .run(
        record.name,
        record.description,
        record.studyArea,
        record.crsEpsg,
        record.f04AnalysisRunId,
        record.f04WatershedId,
        record.demDatasetId,
        record.f03AnalysisRunId,
        record.status,
        record.calibrationStatus,
        record.validationStatus,
        record.modelVersion,
        record.isArchived ? 1 : 0,
        record.boundaryGeoJson ? JSON.stringify(record.boundaryGeoJson) : null,
        JSON.stringify(record.config),
        JSON.stringify(record.provenance),
        JSON.stringify(record.validationSummary),
        record.updatedAt,
        record.id,
      );
  }

  getModel(id: string): WatershedModelRecord | null {
    const row = this.db.db.prepare('SELECT * FROM watershed_models WHERE id = ?').get(id) as
      | Record<string, unknown>
      | undefined;
    return row ? this.mapModelRow(row) : null;
  }

  listModels(options: { ownerUid?: string; includeArchived?: boolean; includeAll?: boolean }): WatershedModelRecord[] {
    const where: string[] = [];
    const params: Array<string | number> = [];
    if (!options.includeAll && options.ownerUid) {
      where.push('owner_uid = ?');
      params.push(options.ownerUid);
    }
    if (!options.includeArchived) {
      where.push('is_archived = 0');
    }
    const whereClause = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
    const rows = this.db.db
      .prepare(`SELECT * FROM watershed_models ${whereClause} ORDER BY updated_at DESC`)
      .all(...params) as Array<Record<string, unknown>>;
    return rows.map((r) => this.mapModelRow(r));
  }

  deleteModel(id: string): void {
    this.db.db.prepare('DELETE FROM watershed_models WHERE id = ?').run(id);
  }

  private mapModelRow(row: Record<string, unknown>): WatershedModelRecord {
    return {
      id: String(row.id),
      ownerUid: String(row.owner_uid),
      ownerDisplay: String(row.owner_display),
      workspaceId: String(row.workspace_id),
      name: String(row.name),
      description: String(row.description || ''),
      studyArea: String(row.study_area),
      crsEpsg: Number(row.crs_epsg),
      f04AnalysisRunId: row.f04_analysis_run_id ? String(row.f04_analysis_run_id) : null,
      f04WatershedId: row.f04_watershed_id ? String(row.f04_watershed_id) : null,
      demDatasetId: row.dem_dataset_id ? String(row.dem_dataset_id) : null,
      f03AnalysisRunId: row.f03_analysis_run_id ? String(row.f03_analysis_run_id) : null,
      status: String(row.status) as ModelLifecycleState,
      calibrationStatus: String(row.calibration_status) as WatershedModelRecord['calibrationStatus'],
      validationStatus: String(row.validation_status) as WatershedModelRecord['validationStatus'],
      modelVersion: Number(row.model_version),
      isArchived: Boolean(row.is_archived),
      boundaryGeoJson: row.boundary_geojson_json
        ? safeJsonParse<GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon> | null>(
            String(row.boundary_geojson_json),
            null,
          )
        : null,
      config: safeJsonParse(String(row.config_json), {} as WatershedModelRecord['config']),
      provenance: safeJsonParse(String(row.provenance_json), {} as WatershedModelRecord['provenance']),
      validationSummary: safeJsonParse(
        String(row.validation_summary_json),
        { readyToRun: false, missingRequirements: [] } as WatershedModelRecord['validationSummary'],
      ),
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    };
  }

  // --------------------------------------------------------------------------
  // Drainage Network, Nodes, Conduits & Subcatchments
  // --------------------------------------------------------------------------
  saveDrainageAndSubcatchments(params: {
    modelId: string;
    originType: DrainageOriginType;
    name: string;
    crsEpsg: number;
    isVerified: boolean;
    validation: DrainageValidationResult | Record<string, unknown>;
    nodes: DrainageNodeInput[];
    conduits: DrainageConduitInput[];
    subcatchments: SubcatchmentInput[];
    nowIso: string;
  }): DrainageNetworkBundle {
    const existing = this.db.db
      .prepare('SELECT id, created_at FROM drainage_networks WHERE model_id = ?')
      .get(params.modelId) as { id: string; created_at: string } | undefined;

    const networkId = existing?.id || `net-${crypto.randomUUID().slice(0, 10)}`;
    const createdAt = existing?.created_at || params.nowIso;

    this.db.runTransaction(() => {
      if (existing) {
        this.db.db
          .prepare(
            `UPDATE drainage_networks
             SET origin_type = ?, name = ?, crs_epsg = ?, is_verified = ?, validation_json = ?, updated_at = ?
             WHERE id = ?`,
          )
          .run(
            params.originType,
            params.name,
            params.crsEpsg,
            params.isVerified ? 1 : 0,
            JSON.stringify(params.validation),
            params.nowIso,
            networkId,
          );
      } else {
        this.db.db
          .prepare(
            `INSERT INTO drainage_networks (id, model_id, origin_type, name, crs_epsg, is_verified, validation_json, metadata_json, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, '{}', ?, ?)`,
          )
          .run(
            networkId,
            params.modelId,
            params.originType,
            params.name,
            params.crsEpsg,
            params.isVerified ? 1 : 0,
            JSON.stringify(params.validation),
            createdAt,
            params.nowIso,
          );
      }

      this.db.db.prepare('DELETE FROM drainage_conduits WHERE model_id = ?').run(params.modelId);
      this.db.db.prepare('DELETE FROM drainage_nodes WHERE model_id = ?').run(params.modelId);
      this.db.db.prepare('DELETE FROM model_subcatchments WHERE model_id = ?').run(params.modelId);

      const insNode = this.db.db.prepare(
        `INSERT INTO drainage_nodes (id, model_id, network_id, node_code, node_type, lat, lng, invert_elev_m, max_depth_m, init_depth_m, storage_area_m2, boundary_condition, provenance_label, metadata_json)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '{}')`,
      );
      for (const n of params.nodes) {
        insNode.run(
          `nd-${crypto.randomUUID().slice(0, 10)}`,
          params.modelId,
          networkId,
          n.nodeCode,
          n.nodeType,
          n.lat,
          n.lng,
          n.invertElevM,
          n.maxDepthM,
          n.initDepthM ?? 0,
          n.storageAreaM2 ?? null,
          n.boundaryCondition ?? 'FREE',
          n.provenanceLabel,
        );
      }

      const insCond = this.db.db.prepare(
        `INSERT INTO drainage_conduits (id, model_id, network_id, conduit_code, from_node_code, to_node_code, length_m, shape, geom1_m, geom2_m, roughness, slope_pct, provenance_label, metadata_json)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '{}')`,
      );
      for (const c of params.conduits) {
        insCond.run(
          `cd-${crypto.randomUUID().slice(0, 10)}`,
          params.modelId,
          networkId,
          c.conduitCode,
          c.fromNodeCode,
          c.toNodeCode,
          c.lengthM,
          c.shape || 'CIRCULAR',
          c.geom1M,
          c.geom2M ?? 0,
          c.roughness,
          c.slopePct ?? null,
          c.provenanceLabel,
        );
      }

      const insSub = this.db.db.prepare(
        `INSERT INTO model_subcatchments (id, model_id, subcatchment_code, outlet_node_code, area_ha, impervious_pct, width_m, slope_pct, infiltration_method, curve_number, depression_storage_imperv_mm, depression_storage_perv_mm, land_cover_source, soil_source, geometry_geojson_json, metadata_json)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'CURVE_NUMBER', ?, ?, ?, ?, ?, ?, '{}')`,
      );
      for (const s of params.subcatchments) {
        insSub.run(
          `sub-${crypto.randomUUID().slice(0, 10)}`,
          params.modelId,
          s.subcatchmentCode,
          s.outletNodeCode,
          s.areaHa,
          s.imperviousPct,
          s.widthM,
          s.slopePct,
          s.curveNumber,
          s.depressionStorageImpervMm ?? 1.5,
          s.depressionStoragePervMm ?? 4.0,
          s.landCoverSource,
          s.soilSource,
          s.geometryGeoJson ? JSON.stringify(s.geometryGeoJson) : null,
        );
      }
    });

    return this.getDrainageBundle(params.modelId);
  }

  getDrainageBundle(modelId: string): DrainageNetworkBundle {
    const netRow = this.db.db
      .prepare('SELECT * FROM drainage_networks WHERE model_id = ?')
      .get(modelId) as Record<string, unknown> | undefined;

    const nodeRows = this.db.db
      .prepare('SELECT * FROM drainage_nodes WHERE model_id = ? ORDER BY rowid ASC')
      .all(modelId) as Array<Record<string, unknown>>;

    const conduitRows = this.db.db
      .prepare('SELECT * FROM drainage_conduits WHERE model_id = ? ORDER BY rowid ASC')
      .all(modelId) as Array<Record<string, unknown>>;

    const subRows = this.db.db
      .prepare('SELECT * FROM model_subcatchments WHERE model_id = ? ORDER BY rowid ASC')
      .all(modelId) as Array<Record<string, unknown>>;

    return {
      network: netRow
        ? {
            id: String(netRow.id),
            modelId: String(netRow.model_id),
            originType: String(netRow.origin_type) as DrainageOriginType,
            name: String(netRow.name),
            crsEpsg: Number(netRow.crs_epsg),
            isVerified: Boolean(netRow.is_verified),
            validation: safeJsonParse(String(netRow.validation_json), {}),
            metadata: safeJsonParse(String(netRow.metadata_json), {}),
            createdAt: String(netRow.created_at),
            updatedAt: String(netRow.updated_at),
          }
        : null,
      nodes: nodeRows.map((r) => ({
        nodeCode: String(r.node_code),
        nodeType: String(r.node_type) as DrainageNodeInput['nodeType'],
        lat: Number(r.lat),
        lng: Number(r.lng),
        invertElevM: Number(r.invert_elev_m),
        maxDepthM: Number(r.max_depth_m),
        initDepthM: Number(r.init_depth_m),
        storageAreaM2: r.storage_area_m2 !== null && r.storage_area_m2 !== undefined ? Number(r.storage_area_m2) : null,
        boundaryCondition: (r.boundary_condition ? String(r.boundary_condition) : 'FREE') as DrainageNodeInput['boundaryCondition'],
        provenanceLabel: String(r.provenance_label) as DrainageNodeInput['provenanceLabel'],
      })),
      conduits: conduitRows.map((r) => ({
        conduitCode: String(r.conduit_code),
        fromNodeCode: String(r.from_node_code),
        toNodeCode: String(r.to_node_code),
        lengthM: Number(r.length_m),
        shape: String(r.shape) as DrainageConduitInput['shape'],
        geom1M: Number(r.geom1_m),
        geom2M: Number(r.geom2_m),
        roughness: Number(r.roughness),
        slopePct: r.slope_pct !== null && r.slope_pct !== undefined ? Number(r.slope_pct) : null,
        provenanceLabel: String(r.provenance_label) as DrainageConduitInput['provenanceLabel'],
      })),
      subcatchments: subRows.map((r) => ({
        subcatchmentCode: String(r.subcatchment_code),
        outletNodeCode: String(r.outlet_node_code),
        areaHa: Number(r.area_ha),
        imperviousPct: Number(r.impervious_pct),
        widthM: Number(r.width_m),
        slopePct: Number(r.slope_pct),
        curveNumber: Number(r.curve_number),
        depressionStorageImpervMm: Number(r.depression_storage_imperv_mm),
        depressionStoragePervMm: Number(r.depression_storage_perv_mm),
        landCoverSource: String(r.land_cover_source) as SubcatchmentInput['landCoverSource'],
        soilSource: String(r.soil_source) as SubcatchmentInput['soilSource'],
        geometryGeoJson: r.geometry_geojson_json
          ? safeJsonParse<GeoJSON.Feature<GeoJSON.Polygon> | null>(String(r.geometry_geojson_json), null)
          : null,
      })),
    };
  }

  // --------------------------------------------------------------------------
  // Input Datasets (Rainfall, Observations, Pollutant Series)
  // --------------------------------------------------------------------------
  saveInputDataset(record: ModelInputDatasetRecord): void {
    this.db.db
      .prepare(
        `INSERT INTO model_input_datasets (
           id, model_id, owner_uid, kind, name, data_origin_label, source_description,
           parameter_code, unit, canonical_unit, temporal_resolution_min, timezone,
           completeness_pct, sha256, records_json, quality_summary_json, provenance_json, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        record.id,
        record.modelId,
        record.ownerUid,
        record.kind,
        record.name,
        record.dataOriginLabel,
        record.sourceDescription,
        record.parameterCode,
        record.unit,
        record.canonicalUnit,
        record.temporalResolutionMin,
        record.timezone,
        record.completenessPct,
        record.sha256,
        JSON.stringify(record.records),
        JSON.stringify(record.qualitySummary),
        JSON.stringify(record.provenance),
        record.createdAt,
      );
  }

  getInputDataset(id: string): ModelInputDatasetRecord | null {
    const row = this.db.db.prepare('SELECT * FROM model_input_datasets WHERE id = ?').get(id) as
      | Record<string, unknown>
      | undefined;
    return row ? this.mapInputDatasetRow(row) : null;
  }

  listInputDatasets(modelId: string): ModelInputDatasetRecord[] {
    const rows = this.db.db
      .prepare('SELECT * FROM model_input_datasets WHERE model_id = ? ORDER BY created_at DESC')
      .all(modelId) as Array<Record<string, unknown>>;
    return rows.map((r) => this.mapInputDatasetRow(r));
  }

  private mapInputDatasetRow(row: Record<string, unknown>): ModelInputDatasetRecord {
    return {
      id: String(row.id),
      modelId: String(row.model_id),
      ownerUid: String(row.owner_uid),
      kind: String(row.kind) as ModelInputDatasetRecord['kind'],
      name: String(row.name),
      dataOriginLabel: String(row.data_origin_label) as ModelInputDatasetRecord['dataOriginLabel'],
      sourceDescription: String(row.source_description),
      parameterCode: row.parameter_code ? String(row.parameter_code) : null,
      unit: String(row.unit),
      canonicalUnit: String(row.canonical_unit),
      temporalResolutionMin:
        row.temporal_resolution_min !== null && row.temporal_resolution_min !== undefined
          ? Number(row.temporal_resolution_min)
          : null,
      timezone: String(row.timezone),
      completenessPct: Number(row.completeness_pct),
      sha256: String(row.sha256),
      records: safeJsonParse(String(row.records_json), []),
      qualitySummary: safeJsonParse(String(row.quality_summary_json), {}),
      provenance: safeJsonParse(String(row.provenance_json), {}),
      createdAt: String(row.created_at),
    };
  }

  // --------------------------------------------------------------------------
  // Scenarios
  // --------------------------------------------------------------------------
  saveScenario(record: ModelScenarioRecord): void {
    this.db.db
      .prepare(
        `INSERT INTO model_scenarios (
           id, model_id, owner_uid, name, scenario_type, parent_scenario_id, description,
           rainfall_dataset_id, pollutant_dataset_id, parameter_overrides_json, interventions_json,
           hypothetical_rainfall_json, pollutant_config_json, assumptions_json, validation_json,
           created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           name = excluded.name,
           scenario_type = excluded.scenario_type,
           description = excluded.description,
           rainfall_dataset_id = excluded.rainfall_dataset_id,
           pollutant_dataset_id = excluded.pollutant_dataset_id,
           parameter_overrides_json = excluded.parameter_overrides_json,
           interventions_json = excluded.interventions_json,
           hypothetical_rainfall_json = excluded.hypothetical_rainfall_json,
           pollutant_config_json = excluded.pollutant_config_json,
           assumptions_json = excluded.assumptions_json,
           validation_json = excluded.validation_json,
           updated_at = excluded.updated_at`,
      )
      .run(
        record.id,
        record.modelId,
        record.ownerUid,
        record.name,
        record.scenarioType,
        record.parentScenarioId,
        record.description,
        record.rainfallDatasetId,
        record.pollutantDatasetId,
        JSON.stringify(record.parameterOverrides),
        JSON.stringify(record.interventions),
        record.hypotheticalRainfall ? JSON.stringify(record.hypotheticalRainfall) : null,
        record.pollutantConfig ? JSON.stringify(record.pollutantConfig) : null,
        JSON.stringify(record.assumptions),
        JSON.stringify(record.validation),
        record.createdAt,
        record.updatedAt,
      );
  }

  getScenario(id: string): ModelScenarioRecord | null {
    const row = this.db.db.prepare('SELECT * FROM model_scenarios WHERE id = ?').get(id) as
      | Record<string, unknown>
      | undefined;
    return row ? this.mapScenarioRow(row) : null;
  }

  listScenarios(modelId: string): ModelScenarioRecord[] {
    const rows = this.db.db
      .prepare('SELECT * FROM model_scenarios WHERE model_id = ? ORDER BY created_at ASC')
      .all(modelId) as Array<Record<string, unknown>>;
    return rows.map((r) => this.mapScenarioRow(r));
  }

  private mapScenarioRow(row: Record<string, unknown>): ModelScenarioRecord {
    return {
      id: String(row.id),
      modelId: String(row.model_id),
      ownerUid: String(row.owner_uid),
      name: String(row.name),
      scenarioType: String(row.scenario_type) as ModelScenarioRecord['scenarioType'],
      parentScenarioId: row.parent_scenario_id ? String(row.parent_scenario_id) : null,
      description: String(row.description || ''),
      rainfallDatasetId: row.rainfall_dataset_id ? String(row.rainfall_dataset_id) : null,
      pollutantDatasetId: row.pollutant_dataset_id ? String(row.pollutant_dataset_id) : null,
      parameterOverrides: safeJsonParse(String(row.parameter_overrides_json), {}),
      interventions: safeJsonParse(String(row.interventions_json), []),
      hypotheticalRainfall: row.hypothetical_rainfall_json
        ? safeJsonParse(String(row.hypothetical_rainfall_json), null)
        : null,
      pollutantConfig: row.pollutant_config_json ? safeJsonParse(String(row.pollutant_config_json), null) : null,
      assumptions: safeJsonParse(String(row.assumptions_json), []),
      validation: safeJsonParse(String(row.validation_json), {
        valid: false,
        errors: [],
        warnings: [],
        differencesFromBaseline: [],
      }),
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    };
  }

  // --------------------------------------------------------------------------
  // Model Runs & Events
  // --------------------------------------------------------------------------
  saveRun(record: ModelRunRecord): void {
    this.db.db
      .prepare(
        `INSERT INTO model_runs (
           id, model_id, scenario_id, owner_uid, owner_display, model_version, status,
           engine_name, engine_version, input_checksum, random_seed, cloned_from_run_id,
           config_snapshot_json, results_json, mass_balance_json, warnings_json, limitations_json,
           provenance_json, error_json, started_at, completed_at, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           status = excluded.status,
           engine_name = excluded.engine_name,
           engine_version = excluded.engine_version,
           results_json = excluded.results_json,
           mass_balance_json = excluded.mass_balance_json,
           warnings_json = excluded.warnings_json,
           limitations_json = excluded.limitations_json,
           provenance_json = excluded.provenance_json,
           error_json = excluded.error_json,
           completed_at = excluded.completed_at`,
      )
      .run(
        record.id,
        record.modelId,
        record.scenarioId,
        record.ownerUid,
        record.ownerDisplay,
        record.modelVersion,
        record.status,
        record.engineName,
        record.engineVersion,
        record.inputChecksum,
        record.randomSeed,
        record.clonedFromRunId,
        JSON.stringify(record.configSnapshot),
        record.results ? JSON.stringify(record.results) : null,
        record.massBalance ? JSON.stringify(record.massBalance) : null,
        JSON.stringify(record.warnings),
        JSON.stringify(record.limitations),
        JSON.stringify(record.provenance),
        record.error ? JSON.stringify(record.error) : null,
        record.startedAt,
        record.completedAt,
        record.createdAt,
      );
  }

  getRun(id: string): ModelRunRecord | null {
    const row = this.db.db.prepare('SELECT * FROM model_runs WHERE id = ?').get(id) as
      | Record<string, unknown>
      | undefined;
    return row ? this.mapRunRow(row) : null;
  }

  listRunsForModel(modelId: string): ModelRunRecord[] {
    const rows = this.db.db
      .prepare('SELECT * FROM model_runs WHERE model_id = ? ORDER BY created_at DESC')
      .all(modelId) as Array<Record<string, unknown>>;
    return rows.map((r) => this.mapRunRow(r));
  }

  listRecentRuns(ownerUid?: string, includeAll = false, limit = 25): ModelRunRecord[] {
    const rows =
      !includeAll && ownerUid
        ? (this.db.db
            .prepare('SELECT * FROM model_runs WHERE owner_uid = ? ORDER BY created_at DESC LIMIT ?')
            .all(ownerUid, limit) as Array<Record<string, unknown>>)
        : (this.db.db
            .prepare('SELECT * FROM model_runs ORDER BY created_at DESC LIMIT ?')
            .all(limit) as Array<Record<string, unknown>>);
    return rows.map((r) => this.mapRunRow(r));
  }

  countRunsForModel(modelId: string): number {
    return Number(
      (this.db.db.prepare('SELECT COUNT(*) AS c FROM model_runs WHERE model_id = ?').get(modelId) as { c: number }).c,
    );
  }

  appendRunEvent(runId: string, stage: string, message: string, level: 'INFO' | 'WARN' | 'ERROR' = 'INFO'): void {
    this.db.db
      .prepare(
        `INSERT INTO model_run_events (id, run_id, stage, level, message, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(`re-${crypto.randomUUID().slice(0, 10)}`, runId, stage, level, message, new Date().toISOString());
  }

  listRunEvents(runId: string): ModelRunEventRecord[] {
    const rows = this.db.db
      .prepare('SELECT * FROM model_run_events WHERE run_id = ? ORDER BY created_at ASC')
      .all(runId) as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: String(r.id),
      runId: String(r.run_id),
      stage: String(r.stage),
      level: String(r.level),
      message: String(r.message),
      createdAt: String(r.created_at),
    }));
  }

  private mapRunRow(row: Record<string, unknown>): ModelRunRecord {
    return {
      id: String(row.id),
      modelId: String(row.model_id),
      scenarioId: String(row.scenario_id),
      ownerUid: String(row.owner_uid),
      ownerDisplay: String(row.owner_display),
      modelVersion: Number(row.model_version),
      status: String(row.status) as ModelLifecycleState,
      engineName: String(row.engine_name),
      engineVersion: String(row.engine_version),
      inputChecksum: String(row.input_checksum),
      randomSeed: row.random_seed !== null && row.random_seed !== undefined ? Number(row.random_seed) : null,
      clonedFromRunId: row.cloned_from_run_id ? String(row.cloned_from_run_id) : null,
      configSnapshot: safeJsonParse(String(row.config_snapshot_json), {}),
      results: row.results_json ? safeJsonParse(String(row.results_json), null) : null,
      massBalance: row.mass_balance_json ? safeJsonParse(String(row.mass_balance_json), null) : null,
      warnings: safeJsonParse(String(row.warnings_json), []),
      limitations: safeJsonParse(String(row.limitations_json), []),
      provenance: safeJsonParse(String(row.provenance_json), {} as ModelRunRecord['provenance']),
      error: row.error_json ? safeJsonParse(String(row.error_json), null) : null,
      startedAt: String(row.started_at),
      completedAt: row.completed_at ? String(row.completed_at) : null,
      createdAt: String(row.created_at),
    };
  }

  // --------------------------------------------------------------------------
  // Calibration, Validation & Comparisons
  // --------------------------------------------------------------------------
  saveCalibrationRun(record: ModelCalibrationRecord): void {
    this.db.db
      .prepare(
        `INSERT INTO model_calibration_runs (
           id, model_id, scenario_id, owner_uid, observation_dataset_id, target_variable,
           calibrated_parameters_json, initial_parameters_json, optimized_parameters_json,
           iterations_json, metrics_json, calibration_period_json, status, limitations_json, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        record.id,
        record.modelId,
        record.scenarioId,
        record.ownerUid,
        record.observationDatasetId,
        record.targetVariable,
        JSON.stringify(record.calibratedParameters),
        JSON.stringify(record.initialParameters),
        JSON.stringify(record.optimizedParameters),
        JSON.stringify(record.iterations),
        JSON.stringify(record.metrics),
        JSON.stringify(record.calibrationPeriod),
        record.status,
        JSON.stringify(record.limitations),
        record.createdAt,
      );
  }

  getCalibrationRun(id: string): ModelCalibrationRecord | null {
    const r = this.db.db.prepare('SELECT * FROM model_calibration_runs WHERE id = ?').get(id) as
      | Record<string, unknown>
      | undefined;
    return r ? this.mapCalibrationRow(r) : null;
  }

  listCalibrationRuns(modelId: string): ModelCalibrationRecord[] {
    const rows = this.db.db
      .prepare('SELECT * FROM model_calibration_runs WHERE model_id = ? ORDER BY created_at DESC')
      .all(modelId) as Array<Record<string, unknown>>;
    return rows.map((r) => this.mapCalibrationRow(r));
  }

  private mapCalibrationRow(r: Record<string, unknown>): ModelCalibrationRecord {
    return {
      id: String(r.id),
      modelId: String(r.model_id),
      scenarioId: String(r.scenario_id),
      ownerUid: String(r.owner_uid),
      observationDatasetId: String(r.observation_dataset_id),
      targetVariable: String(r.target_variable),
      calibratedParameters: safeJsonParse(String(r.calibrated_parameters_json), []),
      initialParameters: safeJsonParse(String(r.initial_parameters_json), {}),
      optimizedParameters: safeJsonParse(String(r.optimized_parameters_json), {}),
      iterations: safeJsonParse(String(r.iterations_json), []),
      metrics: safeJsonParse(String(r.metrics_json), {} as ModelCalibrationRecord['metrics']),
      calibrationPeriod: safeJsonParse(String(r.calibration_period_json), { startIso: '', endIso: '' }),
      status: String(r.status) as ModelCalibrationRecord['status'],
      limitations: safeJsonParse(String(r.limitations_json), []),
      createdAt: String(r.created_at),
    };
  }

  saveValidationResult(record: ModelValidationRecord): void {
    this.db.db
      .prepare(
        `INSERT INTO model_validation_results (
           id, model_id, scenario_id, calibration_run_id, owner_uid, observation_dataset_id,
           calibration_period_json, validation_period_json, is_disjoint_from_calibration,
           metrics_json, status, limitations_json, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        record.id,
        record.modelId,
        record.scenarioId,
        record.calibrationRunId,
        record.ownerUid,
        record.observationDatasetId,
        record.calibrationPeriod ? JSON.stringify(record.calibrationPeriod) : null,
        JSON.stringify(record.validationPeriod),
        record.isDisjointFromCalibration ? 1 : 0,
        JSON.stringify(record.metrics),
        record.status,
        JSON.stringify(record.limitations),
        record.createdAt,
      );
  }

  listValidationResults(modelId: string): ModelValidationRecord[] {
    const rows = this.db.db
      .prepare('SELECT * FROM model_validation_results WHERE model_id = ? ORDER BY created_at DESC')
      .all(modelId) as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: String(r.id),
      modelId: String(r.model_id),
      scenarioId: String(r.scenario_id),
      calibrationRunId: r.calibration_run_id ? String(r.calibration_run_id) : null,
      ownerUid: String(r.owner_uid),
      observationDatasetId: String(r.observation_dataset_id),
      calibrationPeriod: r.calibration_period_json ? safeJsonParse(String(r.calibration_period_json), null) : null,
      validationPeriod: safeJsonParse(String(r.validation_period_json), { startIso: '', endIso: '' }),
      isDisjointFromCalibration: Boolean(r.is_disjoint_from_calibration),
      metrics: safeJsonParse(String(r.metrics_json), {} as ModelValidationRecord['metrics']),
      status: String(r.status) as ModelValidationRecord['status'],
      limitations: safeJsonParse(String(r.limitations_json), []),
      createdAt: String(r.created_at),
    }));
  }

  saveComparison(record: ScenarioComparisonResult): void {
    this.db.db
      .prepare(
        `INSERT INTO model_comparisons (
           id, model_id, owner_uid, title, baseline_run_id, compared_run_ids_json, comparison_json, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        record.id,
        record.modelId,
        record.ownerUid,
        record.title,
        record.baselineRunId,
        JSON.stringify(record.comparedRunIds),
        JSON.stringify(record),
        record.createdAt,
      );
  }

  listComparisons(modelId: string): ScenarioComparisonResult[] {
    const rows = this.db.db
      .prepare('SELECT comparison_json FROM model_comparisons WHERE model_id = ? ORDER BY created_at DESC')
      .all(modelId) as Array<{ comparison_json: string }>;
    return rows.map((r) => safeJsonParse<ScenarioComparisonResult>(r.comparison_json, {} as ScenarioComparisonResult));
  }

  // --------------------------------------------------------------------------
  // SHA-256 Output Artifacts & Audit Trail
  // --------------------------------------------------------------------------
  saveOutputArtifact(
    meta: Omit<ModelOutputArtifactRecord, 'sizeBytes' | 'sha256'>,
    content: Buffer | string,
  ): ModelOutputArtifactRecord {
    const buf = typeof content === 'string' ? Buffer.from(content, 'utf8') : content;
    const sha256 = crypto.createHash('sha256').update(buf).digest('hex');
    const safeName = path.basename(meta.safeStorageName).replace(/[^a-zA-Z0-9._-]/g, '_');

    const full: ModelOutputArtifactRecord = {
      ...meta,
      safeStorageName: safeName,
      sizeBytes: buf.byteLength,
      sha256,
    };

    if (this.db.dbPath === ':memory:') {
      this.memoryArtifacts.set(safeName, buf);
    } else {
      fs.mkdirSync(this.db.digitalTwinArtifactsDir, { recursive: true });
      const baseDir = path.resolve(this.db.digitalTwinArtifactsDir);
      const absPath = path.resolve(baseDir, safeName);
      if (!absPath.startsWith(`${baseDir}${path.sep}`)) {
        throw new Error('Forbidden artifact storage path.');
      }
      fs.writeFileSync(absPath, buf);
    }

    this.db.db
      .prepare(
        `INSERT INTO model_output_artifacts (
           id, model_id, run_id, owner_uid, kind, format, file_name, safe_storage_name,
           mime_type, size_bytes, sha256, metadata_json, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        full.id,
        full.modelId,
        full.runId,
        full.ownerUid,
        full.kind,
        full.format,
        full.fileName,
        full.safeStorageName,
        full.mimeType,
        full.sizeBytes,
        full.sha256,
        JSON.stringify(full.metadata),
        full.createdAt,
      );

    return full;
  }

  getOutputArtifact(id: string): ModelOutputArtifactRecord | null {
    const r = this.db.db.prepare('SELECT * FROM model_output_artifacts WHERE id = ?').get(id) as
      | Record<string, unknown>
      | undefined;
    return r ? this.mapArtifactRow(r) : null;
  }

  listOutputArtifacts(modelId: string): ModelOutputArtifactRecord[] {
    const rows = this.db.db
      .prepare('SELECT * FROM model_output_artifacts WHERE model_id = ? ORDER BY created_at DESC')
      .all(modelId) as Array<Record<string, unknown>>;
    return rows.map((r) => this.mapArtifactRow(r));
  }

  readArtifactBytesVerified(artifact: ModelOutputArtifactRecord): Buffer {
    const safeName = path.basename(artifact.safeStorageName);
    let buf: Buffer;
    if (this.db.dbPath === ':memory:') {
      const mem = this.memoryArtifacts.get(safeName);
      if (!mem) throw new Error('Artifact content missing in memory store.');
      buf = mem;
    } else {
      const baseDir = path.resolve(this.db.digitalTwinArtifactsDir);
      const absPath = path.resolve(baseDir, safeName);
      if (!absPath.startsWith(`${baseDir}${path.sep}`)) {
        throw new Error('Forbidden artifact path traversal attempt.');
      }
      if (!fs.existsSync(absPath)) {
        throw new Error('Artifact file missing on disk.');
      }
      buf = fs.readFileSync(absPath);
    }

    const actualHash = crypto.createHash('sha256').update(buf).digest('hex');
    if (actualHash !== artifact.sha256) {
      throw new Error('Artifact SHA-256 integrity check failed.');
    }
    return buf;
  }

  private mapArtifactRow(r: Record<string, unknown>): ModelOutputArtifactRecord {
    return {
      id: String(r.id),
      modelId: String(r.model_id),
      runId: r.run_id ? String(r.run_id) : null,
      ownerUid: String(r.owner_uid),
      kind: String(r.kind),
      format: String(r.format),
      fileName: String(r.file_name),
      safeStorageName: String(r.safe_storage_name),
      mimeType: String(r.mime_type),
      sizeBytes: Number(r.size_bytes),
      sha256: String(r.sha256),
      metadata: safeJsonParse(String(r.metadata_json), {}),
      createdAt: String(r.created_at),
    };
  }

  appendAuditEvent(params: {
    modelId?: string | null;
    runId?: string | null;
    actorUid: string;
    actorDisplay: string;
    action: string;
    detail: Record<string, unknown>;
  }): void {
    this.db.db
      .prepare(
        `INSERT INTO model_audit_events (id, model_id, run_id, actor_uid, actor_display, action, detail_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        `auddt-${crypto.randomUUID().slice(0, 10)}`,
        params.modelId ?? null,
        params.runId ?? null,
        params.actorUid,
        params.actorDisplay,
        params.action,
        JSON.stringify(params.detail),
        new Date().toISOString(),
      );
  }

  listAuditEvents(modelId?: string, limit = 100): ModelAuditEventRecord[] {
    const rows = modelId
      ? (this.db.db
          .prepare('SELECT * FROM model_audit_events WHERE model_id = ? ORDER BY created_at DESC LIMIT ?')
          .all(modelId, limit) as Array<Record<string, unknown>>)
      : (this.db.db
          .prepare('SELECT * FROM model_audit_events ORDER BY created_at DESC LIMIT ?')
          .all(limit) as Array<Record<string, unknown>>);
    return rows.map((r) => ({
      id: String(r.id),
      modelId: r.model_id ? String(r.model_id) : null,
      runId: r.run_id ? String(r.run_id) : null,
      actorUid: String(r.actor_uid),
      actorDisplay: String(r.actor_display),
      action: String(r.action),
      detail: safeJsonParse(String(r.detail_json), {}),
      createdAt: String(r.created_at),
    }));
  }
}
