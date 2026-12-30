import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { BackendDatabase } from '../db';
import type {
  ConnectivityAnalysisResult,
  DemDatasetMetadata,
  HydrologyAnalysisRunSummary,
  HydrologyArtifactSummary,
  HydrologyJobEvent,
  HydrologyJobRecord,
  HydrologyJobStatus,
  SavedHydrologyAnalysisRecord,
  WatershedDelineationResult,
} from './hydrologyTypes';

export class HydrologyRepository {
  private readonly memoryBlobs = new Map<string, Buffer>();

  constructor(private readonly db: BackendDatabase) {}

  get demCacheDir(): string {
    return path.join(this.db.hydrologyArtifactsDir, 'dem-cache');
  }

  private resolveSafePath(safeStorageName: string): string {
    const baseDir = path.resolve(this.db.hydrologyArtifactsDir);
    const cleaned = path.basename(safeStorageName).replace(/[^a-zA-Z0-9._-]/g, '_');
    const resolved = path.resolve(baseDir, cleaned);
    if (!resolved.startsWith(`${baseDir}${path.sep}`)) {
      throw new Error('Rejected invalid hydrology artifact path outside confined directory.');
    }
    return resolved;
  }

  /* ========================================================================
     DEM Sources & Binary Raster Storage
     ======================================================================== */

  saveDemDataset(options: {
    metadata: DemDatasetMetadata;
    ownerUid: string | null;
    rawGeoTiffBytes?: Buffer;
  }): void {
    const { metadata, ownerUid, rawGeoTiffBytes } = options;
    this.db.runTransaction(() => {
      this.db.db
        .prepare(
          `INSERT OR REPLACE INTO hydrology_dem_sources
           (dataset_id, owner_uid, provider_id, product_name, resolution_m, bbox_json, sha256, is_user_upload, metadata_json, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          metadata.datasetId,
          ownerUid,
          metadata.providerId,
          metadata.productName,
          metadata.analysisResolutionM,
          JSON.stringify(metadata.bbox),
          metadata.sha256,
          metadata.isUserUpload ? 1 : 0,
          JSON.stringify(metadata),
          metadata.createdAt,
        );

      if (rawGeoTiffBytes && rawGeoTiffBytes.byteLength > 0) {
        const artId = `hdem-${crypto.randomUUID().slice(0, 10)}`;
        const safeName = `${artId}.tif`;
        if (this.db.dbPath === ':memory:') {
          this.memoryBlobs.set(safeName, Buffer.from(rawGeoTiffBytes));
        } else {
          fs.mkdirSync(this.db.hydrologyArtifactsDir, { recursive: true });
          fs.writeFileSync(this.resolveSafePath(safeName), rawGeoTiffBytes);
        }
        const sha = crypto.createHash('sha256').update(rawGeoTiffBytes).digest('hex');
        this.db.db
          .prepare(
            `INSERT INTO hydrology_dem_artifacts
             (id, dataset_id, safe_storage_name, mime_type, size_bytes, sha256, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?)`,
          )
          .run(artId, metadata.datasetId, safeName, 'image/tiff', rawGeoTiffBytes.byteLength, sha, metadata.createdAt);
      }
    });
    this.db.flushDurably();
  }

  listDemDatasets(viewerUid: string | null, isAdmin: boolean): DemDatasetMetadata[] {
    const rows = (
      isAdmin
        ? this.db.db
            .prepare('SELECT metadata_json FROM hydrology_dem_sources ORDER BY created_at DESC LIMIT 50')
            .all()
        : viewerUid
          ? this.db.db
              .prepare(
                'SELECT metadata_json FROM hydrology_dem_sources WHERE is_user_upload = 0 OR owner_uid = ? ORDER BY created_at DESC LIMIT 50',
              )
              .all(viewerUid)
          : this.db.db
              .prepare('SELECT metadata_json FROM hydrology_dem_sources WHERE is_user_upload = 0 ORDER BY created_at DESC LIMIT 50')
              .all()
    ) as Array<{ metadata_json: string }>;
    return rows.map((r) => JSON.parse(r.metadata_json) as DemDatasetMetadata);
  }

  getDemDatasetWithBytes(
    datasetId: string,
  ): { metadata: DemDatasetMetadata; ownerUid: string | null; bytes: Buffer | null } | null {
    const row = this.db.db
      .prepare('SELECT owner_uid, metadata_json FROM hydrology_dem_sources WHERE dataset_id = ?')
      .get(datasetId) as { owner_uid: string | null; metadata_json: string } | undefined;
    if (!row) return null;
    const art = this.db.db
      .prepare('SELECT safe_storage_name FROM hydrology_dem_artifacts WHERE dataset_id = ? ORDER BY created_at DESC LIMIT 1')
      .get(datasetId) as { safe_storage_name: string } | undefined;
    let bytes: Buffer | null = null;
    if (art) {
      if (this.db.dbPath === ':memory:') {
        bytes = this.memoryBlobs.get(art.safe_storage_name) ?? null;
      } else {
        const target = this.resolveSafePath(art.safe_storage_name);
        if (fs.existsSync(target)) bytes = fs.readFileSync(target);
      }
    }
    return {
      metadata: JSON.parse(row.metadata_json) as DemDatasetMetadata,
      ownerUid: row.owner_uid,
      bytes,
    };
  }

  /* ========================================================================
     Artifact Storage (Path-confined + SHA-256)
     ======================================================================== */

  storeArtifact(params: {
    analysisRunId: string;
    kind: HydrologyArtifactSummary['kind'];
    label: string;
    fileName: string;
    mimeType: string;
    bytes: Buffer;
    bbox: [number, number, number, number] | null;
    crsEpsg: number | null;
  }): HydrologyArtifactSummary {
    const id = `hart-${crypto.randomUUID().slice(0, 12)}`;
    const ext = path.extname(params.fileName).replace(/[^a-zA-Z0-9.]/g, '') || '.bin';
    const safeStorageName = `${id}${ext}`;
    const sha256 = crypto.createHash('sha256').update(params.bytes).digest('hex');
    const nowIso = new Date().toISOString();

    if (this.db.dbPath === ':memory:') {
      this.memoryBlobs.set(safeStorageName, Buffer.from(params.bytes));
    } else {
      fs.mkdirSync(this.db.hydrologyArtifactsDir, { recursive: true });
      fs.writeFileSync(this.resolveSafePath(safeStorageName), params.bytes);
    }

    this.db.db
      .prepare(
        `INSERT INTO hydrology_artifacts
         (id, analysis_run_id, kind, label, file_name, safe_storage_name, mime_type, size_bytes, sha256, bbox_json, crs_epsg, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        params.analysisRunId,
        params.kind,
        params.label,
        path.basename(params.fileName).replace(/[^a-zA-Z0-9._-]/g, '_'),
        safeStorageName,
        params.mimeType,
        params.bytes.byteLength,
        sha256,
        params.bbox ? JSON.stringify(params.bbox) : null,
        params.crsEpsg,
        nowIso,
      );
    this.db.flushDurably();

    return {
      id,
      analysisRunId: params.analysisRunId,
      kind: params.kind,
      label: params.label,
      fileName: params.fileName,
      mimeType: params.mimeType,
      sizeBytes: params.bytes.byteLength,
      sha256,
      bbox: params.bbox,
      crsEpsg: params.crsEpsg,
      createdAt: nowIso,
      downloadUrl: `/api/v1/hydrology/analyses/${params.analysisRunId}/artifacts/${id}`,
    };
  }

  getArtifactWithBytes(
    analysisRunId: string,
    artifactId: string,
  ): { meta: HydrologyArtifactSummary; bytes: Buffer } | null {
    const row = this.db.db
      .prepare(
        `SELECT id, analysis_run_id, kind, label, file_name, safe_storage_name, mime_type, size_bytes, sha256, bbox_json, crs_epsg, created_at
         FROM hydrology_artifacts WHERE id = ? AND analysis_run_id = ?`,
      )
      .get(artifactId, analysisRunId) as
      | {
          id: string;
          analysis_run_id: string;
          kind: HydrologyArtifactSummary['kind'];
          label: string;
          file_name: string;
          safe_storage_name: string;
          mime_type: string;
          size_bytes: number;
          sha256: string;
          bbox_json: string | null;
          crs_epsg: number | null;
          created_at: string;
        }
      | undefined;
    if (!row) return null;

    let bytes: Buffer | undefined;
    if (this.db.dbPath === ':memory:') {
      bytes = this.memoryBlobs.get(row.safe_storage_name);
    } else {
      const target = this.resolveSafePath(row.safe_storage_name);
      if (fs.existsSync(target)) bytes = fs.readFileSync(target);
    }
    if (!bytes) return null;

    return {
      meta: {
        id: row.id,
        analysisRunId: row.analysis_run_id,
        kind: row.kind,
        label: row.label,
        fileName: row.file_name,
        mimeType: row.mime_type,
        sizeBytes: row.size_bytes,
        sha256: row.sha256,
        bbox: row.bbox_json ? (JSON.parse(row.bbox_json) as [number, number, number, number]) : null,
        crsEpsg: row.crs_epsg,
        createdAt: row.created_at,
        downloadUrl: `/api/v1/hydrology/analyses/${row.analysis_run_id}/artifacts/${row.id}`,
      },
      bytes,
    };
  }

  /* ========================================================================
     Analysis Runs, Watersheds & Connectivity Persistence
     ======================================================================== */

  saveAnalysisRun(record: SavedHydrologyAnalysisRecord): void {
    this.db.runTransaction(() => {
      this.db.db
        .prepare(
          `INSERT INTO hydrology_analysis_runs
           (id, owner_uid, owner_display, title, aoi_label, bbox_json, crs_epsg, area_km2, provider_id, dataset_id, status, confidence_category, payload_json, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET
             owner_display = excluded.owner_display,
             title = excluded.title,
             aoi_label = excluded.aoi_label,
             bbox_json = excluded.bbox_json,
             crs_epsg = excluded.crs_epsg,
             area_km2 = excluded.area_km2,
             provider_id = excluded.provider_id,
             dataset_id = excluded.dataset_id,
             status = excluded.status,
             confidence_category = excluded.confidence_category,
             payload_json = excluded.payload_json,
             updated_at = excluded.updated_at`,
        )
        .run(
          record.id,
          record.ownerUid,
          record.ownerDisplay,
          record.title,
          record.aoiLabel,
          JSON.stringify(record.bbox),
          record.crsEpsg,
          record.areaKm2,
          record.providerId,
          record.demMetadata.datasetId,
          record.status,
          record.confidenceCategory,
          JSON.stringify(record),
          record.createdAt,
          record.updatedAt,
        );

      this.db.db
        .prepare(
          `INSERT OR REPLACE INTO hydrology_terrain_products
           (id, analysis_run_id, conditioning_method, flow_algorithm, stats_json, quality_json, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          `tp-${record.id}`,
          record.id,
          record.parameters.conditioningMethod,
          record.parameters.flowAlgorithm,
          JSON.stringify(record.demMetadata),
          JSON.stringify(record.qualityReport),
          record.createdAt,
        );

      this.db.db
        .prepare(
          `INSERT OR REPLACE INTO hydrology_stream_networks
           (network_id, analysis_run_id, origin, threshold_km2, reach_count, max_strahler_order, payload_json, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          record.streamNetwork.networkId,
          record.id,
          record.streamNetwork.origin,
          record.streamNetwork.thresholdKm2,
          record.streamNetwork.reachCount,
          record.streamNetwork.maxStrahlerOrder,
          JSON.stringify(record.streamNetwork),
          record.createdAt,
        );

      for (const ws of record.watersheds) {
        this.db.db
          .prepare(
            `INSERT OR REPLACE INTO hydrology_watersheds
             (watershed_id, analysis_run_id, owner_uid, label, area_km2, touches_dem_edge, payload_json, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          )
          .run(
            ws.watershedId,
            record.id,
            record.ownerUid,
            ws.label,
            ws.areaKm2,
            ws.touchesDemEdge ? 1 : 0,
            JSON.stringify(ws),
            record.createdAt,
          );
      }

      for (const conn of record.connectivityResults) {
        this.db.db
          .prepare(
            `INSERT OR REPLACE INTO hydrology_connectivity_results
             (connectivity_id, analysis_run_id, owner_uid, status, confidence_category, payload_json, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?)`,
          )
          .run(
            conn.connectivityId,
            record.id,
            record.ownerUid,
            conn.status,
            conn.confidenceCategory,
            JSON.stringify(conn),
            record.createdAt,
          );
      }
    });
    this.db.flushDurably();
  }

  getAnalysisRun(id: string): SavedHydrologyAnalysisRecord | null {
    const row = this.db.db
      .prepare('SELECT payload_json FROM hydrology_analysis_runs WHERE id = ?')
      .get(id) as { payload_json: string } | undefined;
    if (!row) return null;
    const parsed = JSON.parse(row.payload_json) as SavedHydrologyAnalysisRecord;
    const artRows = this.db.db
      .prepare(
        `SELECT id, analysis_run_id, kind, label, file_name, mime_type, size_bytes, sha256, bbox_json, crs_epsg, created_at
         FROM hydrology_artifacts WHERE analysis_run_id = ? ORDER BY created_at ASC`,
      )
      .all(id) as Array<{
      id: string;
      analysis_run_id: string;
      kind: HydrologyArtifactSummary['kind'];
      label: string;
      file_name: string;
      mime_type: string;
      size_bytes: number;
      sha256: string;
      bbox_json: string | null;
      crs_epsg: number | null;
      created_at: string;
    }>;
    parsed.artifacts = artRows.map((a) => ({
      id: a.id,
      analysisRunId: a.analysis_run_id,
      kind: a.kind,
      label: a.label,
      fileName: a.file_name,
      mimeType: a.mime_type,
      sizeBytes: a.size_bytes,
      sha256: a.sha256,
      bbox: a.bbox_json ? (JSON.parse(a.bbox_json) as [number, number, number, number]) : null,
      crsEpsg: a.crs_epsg,
      createdAt: a.created_at,
      downloadUrl: `/api/v1/hydrology/analyses/${a.analysis_run_id}/artifacts/${a.id}`,
    }));
    return parsed;
  }

  listAnalysisRuns(viewerUid: string, isPrivileged: boolean): HydrologyAnalysisRunSummary[] {
    const rows = (
      isPrivileged
        ? this.db.db
            .prepare('SELECT payload_json FROM hydrology_analysis_runs ORDER BY created_at DESC LIMIT 60')
            .all()
        : this.db.db
            .prepare(
              'SELECT payload_json FROM hydrology_analysis_runs WHERE owner_uid = ? ORDER BY created_at DESC LIMIT 60',
            )
            .all(viewerUid)
    ) as Array<{ payload_json: string }>;
    return rows.map((r) => {
      const full = JSON.parse(r.payload_json) as SavedHydrologyAnalysisRecord;
      return {
        id: full.id,
        ownerUid: full.ownerUid,
        ownerDisplay: full.ownerDisplay,
        title: full.title,
        aoiLabel: full.aoiLabel,
        bbox: full.bbox,
        crsEpsg: full.crsEpsg,
        areaKm2: full.areaKm2,
        providerId: full.providerId,
        productName: full.productName,
        resolutionM: full.resolutionM,
        status: full.status,
        confidenceCategory: full.confidenceCategory,
        watershedCount: full.watersheds.length,
        connectivityCount: full.connectivityResults.length,
        createdAt: full.createdAt,
        updatedAt: full.updatedAt,
      };
    });
  }

  deleteAnalysisRun(id: string): boolean {
    const artRows = this.db.db
      .prepare('SELECT safe_storage_name FROM hydrology_artifacts WHERE analysis_run_id = ?')
      .all(id) as Array<{ safe_storage_name: string }>;
    let deleted = false;
    this.db.runTransaction(() => {
      const res = this.db.db.prepare('DELETE FROM hydrology_analysis_runs WHERE id = ?').run(id);
      deleted = Number(res.changes) > 0;
    });
    if (deleted) {
      for (const a of artRows) {
        if (this.db.dbPath === ':memory:') {
          this.memoryBlobs.delete(a.safe_storage_name);
        } else {
          try {
            fs.rmSync(this.resolveSafePath(a.safe_storage_name), { force: true });
          } catch {
            // Best-effort cleanup
          }
        }
      }
      this.db.flushDurably();
    }
    return deleted;
  }

  listWatersheds(viewerUid: string, isPrivileged: boolean): Array<WatershedDelineationResult & { analysisRunId: string; ownerUid: string }> {
    const rows = (
      isPrivileged
        ? this.db.db
            .prepare('SELECT analysis_run_id, owner_uid, payload_json FROM hydrology_watersheds ORDER BY created_at DESC LIMIT 60')
            .all()
        : this.db.db
            .prepare(
              'SELECT analysis_run_id, owner_uid, payload_json FROM hydrology_watersheds WHERE owner_uid = ? ORDER BY created_at DESC LIMIT 60',
            )
            .all(viewerUid)
    ) as Array<{ analysis_run_id: string; owner_uid: string; payload_json: string }>;
    return rows.map((r) => ({
      ...(JSON.parse(r.payload_json) as WatershedDelineationResult),
      analysisRunId: r.analysis_run_id,
      ownerUid: r.owner_uid,
    }));
  }

  getWatershed(watershedId: string): { analysisRunId: string; ownerUid: string; result: WatershedDelineationResult } | null {
    const row = this.db.db
      .prepare('SELECT analysis_run_id, owner_uid, payload_json FROM hydrology_watersheds WHERE watershed_id = ?')
      .get(watershedId) as { analysis_run_id: string; owner_uid: string; payload_json: string } | undefined;
    if (!row) return null;
    return {
      analysisRunId: row.analysis_run_id,
      ownerUid: row.owner_uid,
      result: JSON.parse(row.payload_json) as WatershedDelineationResult,
    };
  }

  getConnectivity(connectivityId: string): { analysisRunId: string; ownerUid: string; result: ConnectivityAnalysisResult } | null {
    const row = this.db.db
      .prepare('SELECT analysis_run_id, owner_uid, payload_json FROM hydrology_connectivity_results WHERE connectivity_id = ?')
      .get(connectivityId) as { analysis_run_id: string; owner_uid: string; payload_json: string } | undefined;
    if (!row) return null;
    return {
      analysisRunId: row.analysis_run_id,
      ownerUid: row.owner_uid,
      result: JSON.parse(row.payload_json) as ConnectivityAnalysisResult,
    };
  }

  /* ========================================================================
     Jobs & Audit Trail
     ======================================================================== */

  createJob(params: {
    ownerUid: string;
    jobType: HydrologyJobRecord['jobType'];
    parameters: Record<string, unknown>;
    idempotencyKey?: string | null;
  }): HydrologyJobRecord {
    if (params.idempotencyKey) {
      const existing = this.db.db
        .prepare('SELECT id FROM hydrology_jobs WHERE owner_uid = ? AND idempotency_key = ? LIMIT 1')
        .get(params.ownerUid, params.idempotencyKey) as { id: string } | undefined;
      if (existing) {
        const found = this.getJob(existing.id);
        if (found) return found;
      }
    }
    const id = `hjob-${crypto.randomUUID().slice(0, 12)}`;
    const nowIso = new Date().toISOString();
    this.db.runTransaction(() => {
      this.db.db
        .prepare(
          `INSERT INTO hydrology_jobs
           (id, owner_uid, job_type, status, progress_pct, current_stage_message, analysis_run_id, idempotency_key, parameters_json, error_json, created_at, updated_at)
           VALUES (?, ?, ?, 'QUEUED', 0, 'Queued for hydrological processing', NULL, ?, ?, NULL, ?, ?)`,
        )
        .run(
          id,
          params.ownerUid,
          params.jobType,
          params.idempotencyKey ?? null,
          JSON.stringify(params.parameters),
          nowIso,
          nowIso,
        );
      this.db.db
        .prepare(
          `INSERT INTO hydrology_job_events (id, job_id, status, progress_pct, message, created_at)
           VALUES (?, ?, 'QUEUED', 0, 'Queued for hydrological processing', ?)`,
        )
        .run(`hje-${crypto.randomUUID().slice(0, 10)}`, id, nowIso);
    });
    this.db.flushDurably();
    return this.getJob(id)!;
  }

  updateJob(params: {
    id: string;
    status: HydrologyJobStatus;
    progressPct: number;
    message: string;
    analysisRunId?: string | null;
    error?: { code: string; message: string } | null;
  }): void {
    const nowIso = new Date().toISOString();
    this.db.runTransaction(() => {
      this.db.db
        .prepare(
          `UPDATE hydrology_jobs
           SET status = ?, progress_pct = ?, current_stage_message = ?, analysis_run_id = COALESCE(?, analysis_run_id), error_json = ?, updated_at = ?
           WHERE id = ?`,
        )
        .run(
          params.status,
          Math.max(0, Math.min(100, Math.round(params.progressPct))),
          params.message,
          params.analysisRunId ?? null,
          params.error ? JSON.stringify(params.error) : null,
          nowIso,
          params.id,
        );
      this.db.db
        .prepare(
          `INSERT INTO hydrology_job_events (id, job_id, status, progress_pct, message, created_at)
           VALUES (?, ?, ?, ?, ?, ?)`,
        )
        .run(
          `hje-${crypto.randomUUID().slice(0, 10)}`,
          params.id,
          params.status,
          Math.max(0, Math.min(100, Math.round(params.progressPct))),
          params.message,
          nowIso,
        );
    });
    this.db.flushDurably();
  }

  getJob(id: string): HydrologyJobRecord | null {
    const row = this.db.db
      .prepare('SELECT * FROM hydrology_jobs WHERE id = ?')
      .get(id) as
      | {
          id: string;
          owner_uid: string;
          job_type: HydrologyJobRecord['jobType'];
          status: HydrologyJobStatus;
          progress_pct: number;
          current_stage_message: string;
          analysis_run_id: string | null;
          idempotency_key: string | null;
          parameters_json: string;
          error_json: string | null;
          created_at: string;
          updated_at: string;
        }
      | undefined;
    if (!row) return null;
    const events = this.db.db
      .prepare('SELECT id, job_id, status, progress_pct, message, created_at FROM hydrology_job_events WHERE job_id = ? ORDER BY created_at ASC')
      .all(id) as Array<{
      id: string;
      job_id: string;
      status: HydrologyJobStatus;
      progress_pct: number;
      message: string;
      created_at: string;
    }>;

    return {
      id: row.id,
      ownerUid: row.owner_uid,
      jobType: row.job_type,
      status: row.status,
      progressPct: row.progress_pct,
      currentStageMessage: row.current_stage_message,
      analysisRunId: row.analysis_run_id,
      idempotencyKey: row.idempotency_key,
      parameters: JSON.parse(row.parameters_json || '{}') as Record<string, unknown>,
      error: row.error_json ? (JSON.parse(row.error_json) as { code: string; message: string }) : null,
      events: events.map((e): HydrologyJobEvent => ({
        id: e.id,
        jobId: e.job_id,
        status: e.status,
        progressPct: e.progress_pct,
        message: e.message,
        createdAt: e.created_at,
      })),
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  countActiveJobsForUser(ownerUid: string): number {
    const row = this.db.db
      .prepare(
        `SELECT COUNT(*) AS cnt FROM hydrology_jobs
         WHERE owner_uid = ? AND status NOT IN ('COMPLETED', 'FAILED', 'CANCELLED')`,
      )
      .get(ownerUid) as { cnt: number } | undefined;
    return Number(row?.cnt ?? 0);
  }

  appendAudit(params: {
    analysisRunId?: string | null;
    actorUid: string;
    action: string;
    detail: Record<string, unknown>;
  }): void {
    const nowIso = new Date().toISOString();
    this.db.db
      .prepare(
        `INSERT INTO hydrology_analysis_audit (id, analysis_run_id, actor_uid, action, detail_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(
        `haud-${crypto.randomUUID().slice(0, 10)}`,
        params.analysisRunId ?? null,
        params.actorUid,
        params.action,
        JSON.stringify(params.detail),
        nowIso,
      );
    this.db.flushDurably();
  }
}
