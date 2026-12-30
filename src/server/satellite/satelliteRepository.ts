import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { BackendDatabase } from '../db';
import type {
  AoiPolygonGeometry,
  SatelliteArtifactSummary,
  SatelliteJobRecord,
  SatelliteJobStatus,
  SatelliteRunStatus,
  SatelliteSceneRecord,
  SavedSatelliteAnalysisRecord,
  TemporalChangeCategoryStat,
} from './satelliteTypes';

export class SatelliteRepository {
  private readonly memoryBlobs = new Map<string, Buffer>();

  constructor(private readonly db: BackendDatabase) {}

  /* ========================================================================
     Scene Cache & Quicklook URL Lookup
     ======================================================================== */

  upsertScenes(scenes: SatelliteSceneRecord[], thumbnailUrls: Map<string, string>): void {
    const stmt = this.db.db.prepare(
      `INSERT OR REPLACE INTO satellite_scenes
       (scene_id, acquisition_datetime, cloud_cover_pct, mgrs_tile, bbox_json, quicklook_href, payload_json, cached_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    this.db.runTransaction(() => {
      for (const s of scenes) {
        stmt.run(
          s.sceneId,
          s.acquisitionDatetimeUtc,
          s.cloudCoverPercent,
          s.mgrsTile,
          JSON.stringify(s.bbox),
          thumbnailUrls.get(s.sceneId) ?? null,
          JSON.stringify(s),
          s.cachedAt,
        );
      }
    });
    this.db.flushDurably();
  }

  getCachedSceneWithThumbnail(
    sceneId: string,
  ): { scene: SatelliteSceneRecord; thumbnailHref: string | null } | null {
    const row = this.db.db
      .prepare('SELECT payload_json, quicklook_href FROM satellite_scenes WHERE scene_id = ?')
      .get(sceneId) as { payload_json: string; quicklook_href: string | null } | undefined;
    if (!row) return null;
    return {
      scene: JSON.parse(row.payload_json) as SatelliteSceneRecord,
      thumbnailHref: row.quicklook_href,
    };
  }

  /* ========================================================================
     Artifact Storage (Path-confined + SHA-256 checksummed)
     ======================================================================== */

  private resolveSafeArtifactPath(safeStorageName: string): string {
    const baseDir = path.resolve(this.db.satelliteArtifactsDir);
    const cleaned = path.basename(safeStorageName).replace(/[^a-zA-Z0-9._-]/g, '_');
    const resolved = path.resolve(baseDir, cleaned);
    if (!resolved.startsWith(`${baseDir}${path.sep}`)) {
      throw new Error('Rejected invalid artifact storage path outside confined directory.');
    }
    return resolved;
  }

  storeArtifact(params: {
    analysisRunId: string;
    kind: SatelliteArtifactSummary['kind'];
    label: string;
    fileName: string;
    mimeType: string;
    bytes: Buffer;
    bbox: [number, number, number, number] | null;
  }): SatelliteArtifactSummary {
    const id = `art-${crypto.randomUUID().slice(0, 12)}`;
    const ext = path.extname(params.fileName).replace(/[^a-zA-Z0-9.]/g, '') || '.bin';
    const safeStorageName = `${id}${ext}`;
    const sha256 = crypto.createHash('sha256').update(params.bytes).digest('hex');
    const nowIso = new Date().toISOString();

    if (this.db.dbPath === ':memory:') {
      this.memoryBlobs.set(safeStorageName, Buffer.from(params.bytes));
    } else {
      fs.mkdirSync(this.db.satelliteArtifactsDir, { recursive: true });
      const targetPath = this.resolveSafeArtifactPath(safeStorageName);
      fs.writeFileSync(targetPath, params.bytes);
    }

    this.db.db
      .prepare(
        `INSERT INTO satellite_artifacts
         (id, analysis_run_id, kind, label, file_name, safe_storage_name, mime_type, size_bytes, sha256, bbox_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        params.analysisRunId,
        params.kind,
        params.label,
        params.fileName,
        safeStorageName,
        params.mimeType,
        params.bytes.byteLength,
        sha256,
        params.bbox ? JSON.stringify(params.bbox) : null,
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
      downloadUrl: `/api/v1/monitoring/satellite/analyses/${encodeURIComponent(params.analysisRunId)}/artifacts/${encodeURIComponent(id)}`,
      createdAt: nowIso,
    };
  }

  listArtifactsForAnalysis(analysisRunId: string): SatelliteArtifactSummary[] {
    const rows = this.db.db
      .prepare('SELECT * FROM satellite_artifacts WHERE analysis_run_id = ? ORDER BY created_at ASC')
      .all(analysisRunId) as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: String(r.id),
      analysisRunId: String(r.analysis_run_id),
      kind: String(r.kind) as SatelliteArtifactSummary['kind'],
      label: String(r.label),
      fileName: String(r.file_name),
      mimeType: String(r.mime_type),
      sizeBytes: Number(r.size_bytes),
      sha256: String(r.sha256),
      bbox: r.bbox_json ? (JSON.parse(String(r.bbox_json)) as [number, number, number, number]) : null,
      downloadUrl: `/api/v1/monitoring/satellite/analyses/${encodeURIComponent(String(r.analysis_run_id))}/artifacts/${encodeURIComponent(String(r.id))}`,
      createdAt: String(r.created_at),
    }));
  }

  getArtifactBytes(
    analysisRunId: string,
    artifactId: string,
  ): { meta: SatelliteArtifactSummary; bytes: Buffer } | null {
    const row = this.db.db
      .prepare('SELECT * FROM satellite_artifacts WHERE id = ? AND analysis_run_id = ?')
      .get(artifactId, analysisRunId) as Record<string, unknown> | undefined;
    if (!row) return null;
    const safeName = String(row.safe_storage_name);
    let bytes: Buffer;
    if (this.db.dbPath === ':memory:') {
      const mem = this.memoryBlobs.get(safeName);
      if (!mem) return null;
      bytes = mem;
    } else {
      const resolved = this.resolveSafeArtifactPath(safeName);
      if (!fs.existsSync(resolved)) return null;
      bytes = fs.readFileSync(resolved);
    }

    return {
      meta: {
        id: String(row.id),
        analysisRunId: String(row.analysis_run_id),
        kind: String(row.kind) as SatelliteArtifactSummary['kind'],
        label: String(row.label),
        fileName: String(row.file_name),
        mimeType: String(row.mime_type),
        sizeBytes: Number(row.size_bytes),
        sha256: String(row.sha256),
        bbox: row.bbox_json
          ? (JSON.parse(String(row.bbox_json)) as [number, number, number, number])
          : null,
        downloadUrl: `/api/v1/monitoring/satellite/analyses/${encodeURIComponent(analysisRunId)}/artifacts/${encodeURIComponent(artifactId)}`,
        createdAt: String(row.created_at),
      },
      bytes,
    };
  }

  /* ========================================================================
     Analysis Runs & Change Results Persistence
     ======================================================================== */

  saveAnalysisRun(params: {
    id: string;
    ownerUid: string;
    ownerDisplay: string;
    analysisType: 'SINGLE_INDEX' | 'TEMPORAL_CHANGE' | 'PREVIEW';
    title: string;
    aoiLabel: string;
    aoiGeoJson: AoiPolygonGeometry;
    bbox: [number, number, number, number];
    crsEpsg: number;
    areaKm2: number;
    status: SatelliteRunStatus;
    availabilityStatus: string;
    sceneIds: string[];
    parameters: Record<string, unknown>;
    summary: Record<string, unknown>;
    limitations: string[];
    isSaved?: boolean;
    isRestricted?: boolean;
    changeResults?: TemporalChangeCategoryStat[];
  }): SavedSatelliteAnalysisRecord {
    const nowIso = new Date().toISOString();
    const existing = this.db.db
      .prepare('SELECT created_at FROM satellite_analysis_runs WHERE id = ?')
      .get(params.id) as { created_at: string } | undefined;
    const createdAt = existing?.created_at ?? nowIso;

    this.db.runTransaction(() => {
      this.db.db
        .prepare(
          `INSERT OR REPLACE INTO satellite_analysis_runs
           (id, owner_uid, owner_display, analysis_type, title, aoi_label, aoi_geojson_json, bbox_json, crs_epsg, area_km2, status, availability_status, scene_ids_json, parameters_json, summary_json, limitations_json, is_saved, is_restricted, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          params.id,
          params.ownerUid,
          params.ownerDisplay,
          params.analysisType,
          params.title,
          params.aoiLabel,
          JSON.stringify(params.aoiGeoJson),
          JSON.stringify(params.bbox),
          params.crsEpsg,
          params.areaKm2,
          params.status,
          params.availabilityStatus,
          JSON.stringify(params.sceneIds),
          JSON.stringify(params.parameters),
          JSON.stringify(params.summary),
          JSON.stringify(params.limitations),
          params.isSaved === false ? 0 : 1,
          params.isRestricted ? 1 : 0,
          createdAt,
          nowIso,
        );

      if (params.changeResults) {
        this.db.db
          .prepare('DELETE FROM satellite_change_results WHERE analysis_run_id = ?')
          .run(params.id);
        const stmt = this.db.db.prepare(
          `INSERT INTO satellite_change_results
           (id, analysis_run_id, category, pixel_count, area_m2, area_ha, area_km2, pct_valid_paired, pct_total_aoi, mean_delta, classification_type, payload_json)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        );
        for (const cat of params.changeResults) {
          stmt.run(
            `chg-${crypto.randomUUID().slice(0, 10)}`,
            params.id,
            cat.category,
            cat.pixelCount,
            cat.areaM2,
            cat.areaHa,
            cat.areaKm2,
            cat.percentOfValidPairedPixels,
            cat.percentOfTotalAoiPixels,
            cat.meanDeltaPrimaryIndex,
            cat.classificationType,
            JSON.stringify(cat),
          );
        }
      }
    });
    this.db.flushDurably();

    return this.getAnalysisRun(params.id)!;
  }

  private mapAnalysisRow(row: Record<string, unknown>): SavedSatelliteAnalysisRecord {
    const id = String(row.id);
    const changeRows = this.db.db
      .prepare('SELECT payload_json FROM satellite_change_results WHERE analysis_run_id = ?')
      .all(id) as Array<{ payload_json: string }>;

    return {
      id,
      ownerUid: String(row.owner_uid),
      ownerDisplay: String(row.owner_display),
      analysisType: String(row.analysis_type) as SavedSatelliteAnalysisRecord['analysisType'],
      title: String(row.title),
      aoiLabel: String(row.aoi_label),
      aoiGeoJson: JSON.parse(String(row.aoi_geojson_json)) as AoiPolygonGeometry,
      bbox: JSON.parse(String(row.bbox_json)) as [number, number, number, number],
      crsEpsg: Number(row.crs_epsg),
      areaKm2: Number(row.area_km2),
      status: String(row.status) as SatelliteRunStatus,
      availabilityStatus: String(row.availability_status),
      sceneIds: JSON.parse(String(row.scene_ids_json)) as string[],
      parameters: JSON.parse(String(row.parameters_json)) as Record<string, unknown>,
      summary: JSON.parse(String(row.summary_json)) as Record<string, unknown>,
      limitations: JSON.parse(String(row.limitations_json)) as string[],
      isSaved: Boolean(row.is_saved),
      isRestricted: Boolean(row.is_restricted),
      artifacts: this.listArtifactsForAnalysis(id),
      changeResults: changeRows.map((c) => JSON.parse(c.payload_json) as TemporalChangeCategoryStat),
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    };
  }

  getAnalysisRun(id: string): SavedSatelliteAnalysisRecord | null {
    const row = this.db.db
      .prepare('SELECT * FROM satellite_analysis_runs WHERE id = ?')
      .get(id) as Record<string, unknown> | undefined;
    return row ? this.mapAnalysisRow(row) : null;
  }

  listAnalysisRuns(options?: {
    viewerUid?: string | null;
    isPrivileged?: boolean;
    savedOnly?: boolean;
    limit?: number;
  }): SavedSatelliteAnalysisRecord[] {
    const limit = Math.min(200, Math.max(1, options?.limit ?? 50));
    const rows = this.db.db
      .prepare('SELECT * FROM satellite_analysis_runs ORDER BY updated_at DESC LIMIT ?')
      .all(limit) as Array<Record<string, unknown>>;

    return rows
      .map((r) => this.mapAnalysisRow(r))
      .filter((rec) => {
        if (options?.savedOnly && !rec.isSaved) return false;
        if (rec.isRestricted) {
          if (!options?.viewerUid) return false;
          if (!options.isPrivileged && rec.ownerUid !== options.viewerUid) return false;
        }
        return true;
      });
  }

  deleteAnalysisRun(id: string): boolean {
    const existing = this.getAnalysisRun(id);
    if (!existing) return false;

    const artRows = this.db.db
      .prepare('SELECT safe_storage_name FROM satellite_artifacts WHERE analysis_run_id = ?')
      .all(id) as Array<{ safe_storage_name: string }>;

    this.db.db.prepare('DELETE FROM satellite_analysis_runs WHERE id = ?').run(id);

    for (const row of artRows) {
      const safeName = row.safe_storage_name;
      if (this.db.dbPath === ':memory:') {
        this.memoryBlobs.delete(safeName);
      } else {
        try {
          const resolved = this.resolveSafeArtifactPath(safeName);
          if (fs.existsSync(resolved)) {
            fs.rmSync(resolved, { force: true });
          }
        } catch {
          // Ignore already removed artifacts
        }
      }
    }
    this.db.flushDurably();
    return true;
  }

  /* ========================================================================
     Async Jobs Queue State
     ======================================================================== */

  createJob(params: {
    ownerUid: string;
    jobType: SatelliteJobRecord['jobType'];
  }): SatelliteJobRecord {
    const nowIso = new Date().toISOString();
    const job: SatelliteJobRecord = {
      id: `satjob-${crypto.randomUUID().slice(0, 10)}`,
      ownerUid: params.ownerUid,
      jobType: params.jobType,
      status: 'QUEUED',
      progressPct: 5,
      analysisRunId: null,
      error: null,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    this.db.db
      .prepare(
        `INSERT INTO satellite_jobs (id, owner_uid, job_type, status, progress_pct, analysis_run_id, error_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, NULL, NULL, ?, ?)`,
      )
      .run(job.id, job.ownerUid, job.jobType, job.status, job.progressPct, job.createdAt, job.updatedAt);
    this.db.flushDurably();
    return job;
  }

  updateJob(
    jobId: string,
    patch: Partial<{
      status: SatelliteJobStatus;
      progressPct: number;
      analysisRunId: string | null;
      error: { code: string; message: string } | null;
    }>,
  ): SatelliteJobRecord | null {
    const existing = this.getJob(jobId);
    if (!existing) return null;
    if (existing.status === 'CANCELLED' && patch.status && patch.status !== 'CANCELLED') {
      return existing; // Respect cancellation
    }
    const nowIso = new Date().toISOString();
    this.db.db
      .prepare(
        `UPDATE satellite_jobs SET status = ?, progress_pct = ?, analysis_run_id = ?, error_json = ?, updated_at = ? WHERE id = ?`,
      )
      .run(
        patch.status ?? existing.status,
        patch.progressPct ?? existing.progressPct,
        patch.analysisRunId !== undefined ? patch.analysisRunId : existing.analysisRunId,
        patch.error !== undefined ? (patch.error ? JSON.stringify(patch.error) : null) : (existing.error ? JSON.stringify(existing.error) : null),
        nowIso,
        jobId,
      );
    this.db.flushDurably();
    return this.getJob(jobId);
  }

  getJob(jobId: string): SatelliteJobRecord | null {
    const row = this.db.db.prepare('SELECT * FROM satellite_jobs WHERE id = ?').get(jobId) as
      | Record<string, unknown>
      | undefined;
    if (!row) return null;
    return {
      id: String(row.id),
      ownerUid: String(row.owner_uid),
      jobType: String(row.job_type) as SatelliteJobRecord['jobType'],
      status: String(row.status) as SatelliteJobStatus,
      progressPct: Number(row.progress_pct),
      analysisRunId: row.analysis_run_id ? String(row.analysis_run_id) : null,
      error: row.error_json ? (JSON.parse(String(row.error_json)) as { code: string; message: string }) : null,
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    };
  }

  countActiveJobs(): number {
    const row = this.db.db
      .prepare("SELECT COUNT(*) AS cnt FROM satellite_jobs WHERE status IN ('QUEUED', 'RUNNING')")
      .get() as { cnt: number } | undefined;
    return Number(row?.cnt ?? 0);
  }
}
