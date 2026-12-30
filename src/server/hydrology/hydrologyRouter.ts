import crypto from 'node:crypto';
import type { Request, Response, Router } from 'express';
import { Router as createRouter } from 'express';
import { hasStrictAssignedRole as hasAnyRole, type Role } from '../../app/roles';
import type { BackendDatabase } from '../db';
import { createRateLimitMiddleware, SlidingWindowRateLimiter } from '../rateLimit';
import {
  acquireAndMosaicSrtmDem,
  crossCheckElevationsWithOpenMeteo,
  fetchOsmWaterwaysReference,
  probeHydrologyProviders,
  searchSrtmGranulesForAoi,
  validateAndDecodeUploadedGeoTiff,
} from './demProviders';
import { HydrologyRepository } from './hydrologyRepository';
import {
  HYDROLOGY_ROLE_QUOTAS,
  HYDROLOGY_SCIENTIFIC_DISCLAIMER,
  HYDROLOGY_STUDY_PRESETS,
  type ConditioningMethod,
  type FlowAlgorithm,
  type HydrologyArtifactSummary,
  type HydrologyPoint,
  type HydrologyRoleQuota,
  type SavedHydrologyAnalysisRecord,
} from './hydrologyTypes';
import {
  exportSingleBandGeoTiff,
  normalizeAndValidateHydrologyAoi,
  renderElevationPng,
  renderFlowAccPng,
  renderHillshadePng,
  renderSlopePng,
  renderWatershedMaskPng,
  runTerrainPipeline,
  type DemGrid,
  type TerrainProcessingOutput,
} from './terrainEngine';
import {
  analyzeConnectivity,
  analyzeMultiSourceConnectivity,
  buildConfidenceAssessment,
  buildHydrologyStatsCsv,
  compareWatersheds,
  delineateWatershed,
  extractStreamNetwork,
  type DelineatedWatershedBundle,
} from './watershedEngine';

type AuthMiddlewareBundle = {
  authenticate: (req: Request, res: Response, next: () => void) => Promise<void> | void;
  requireVerifiedEmail: (req: Request, res: Response, next: () => void) => void;
  requireRoles: (roles: Role[]) => (req: Request, res: Response, next: () => void) => void;
};

export interface HydrologyRouterOptions {
  acquireDemOverride?: typeof acquireAndMosaicSrtmDem;
  crossCheckOverride?: typeof crossCheckElevationsWithOpenMeteo;
  probeProvidersOverride?: typeof probeHydrologyProviders;
  searchGranulesOverride?: typeof searchSrtmGranulesForAoi;
  fetchOsmOverride?: typeof fetchOsmWaterwaysReference;
}

function resolveQuotaForRoles(roles: Role[]): HydrologyRoleQuota {
  if (roles.includes('admin')) return HYDROLOGY_ROLE_QUOTAS.admin;
  if (roles.includes('researcher')) return HYDROLOGY_ROLE_QUOTAS.researcher;
  if (roles.includes('reviewer')) return HYDROLOGY_ROLE_QUOTAS.reviewer;
  return HYDROLOGY_ROLE_QUOTAS.member;
}

function parsePoint(raw: unknown, labelDefault: string): HydrologyPoint {
  if (!raw || typeof raw !== 'object') {
    throw new Error(`${labelDefault} must be an object with numeric lat and lng.`);
  }
  const obj = raw as Record<string, unknown>;
  const lat = Number(obj.lat);
  const lng = Number(obj.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
    throw new Error(`${labelDefault} coordinates are outside valid WGS84 bounds.`);
  }
  return {
    lat: Number(lat.toFixed(6)),
    lng: Number(lng.toFixed(6)),
    label: typeof obj.label === 'string' && obj.label.trim() ? obj.label.trim().slice(0, 120) : labelDefault,
    sourceType:
      obj.sourceType === 'MONITORING_SITE' ||
      obj.sourceType === 'CITIZEN_REPORT' ||
      obj.sourceType === 'INCIDENT' ||
      obj.sourceType === 'GEOJSON_IMPORT'
        ? obj.sourceType
        : 'MANUAL_TEST_POINT',
    sourceRefId: typeof obj.sourceRefId === 'string' ? obj.sourceRefId.slice(0, 120) : undefined,
  };
}

function isValidId(id: string): boolean {
  return id.length >= 1 && id.length <= 128 && /^[a-zA-Z0-9._-]+$/.test(id);
}

function yieldTick(): Promise<void> {
  return new Promise((resolve) => setImmediate(resolve));
}

export function createHydrologyApiRouter(
  db: BackendDatabase,
  auth: AuthMiddlewareBundle,
  options: HydrologyRouterOptions = {},
): Router {
  const router = createRouter();
  const repo = new HydrologyRepository(db);
  const acquireFn = options.acquireDemOverride ?? acquireAndMosaicSrtmDem;
  const crossCheckFn = options.crossCheckOverride ?? crossCheckElevationsWithOpenMeteo;
  const probeFn = options.probeProvidersOverride ?? probeHydrologyProviders;
  const searchFn = options.searchGranulesOverride ?? searchSrtmGranulesForAoi;
  const osmFn = options.fetchOsmOverride ?? fetchOsmWaterwaysReference;

  const cancelledJobs = new Set<string>();
  const limiter = new SlidingWindowRateLimiter({
    windowMs: 60_000,
    maxRequests: 120,
    keyPrefix: 'hydrology-api',
  });
  router.use(createRateLimitMiddleware(limiter));

  const requireSignedInVerified = [auth.authenticate, auth.requireVerifiedEmail];

  const loadDemGridFromDataset = async (params: {
    datasetId?: string;
    aoi: ReturnType<typeof normalizeAndValidateHydrologyAoi>;
    quota: HydrologyRoleQuota;
    viewerUid: string;
    isAdmin: boolean;
  }): Promise<{ grid: DemGrid; metadata: SavedHydrologyAnalysisRecord['demMetadata'] }> => {
    if (params.datasetId && isValidId(params.datasetId)) {
      const found = repo.getDemDatasetWithBytes(params.datasetId);
      if (!found) {
        throw new Error(`DEM dataset ${params.datasetId} was not found.`);
      }
      if (found.metadata.isUserUpload && found.ownerUid !== params.viewerUid && !params.isAdmin) {
        const err = new Error('Forbidden: you do not have access to this uploaded DEM dataset.');
        (err as { status?: number }).status = 403;
        throw err;
      }
      if (found.metadata.isUserUpload && found.bytes) {
        return validateAndDecodeUploadedGeoTiff({
          bytes: found.bytes,
          fileName: found.metadata.sourceFiles[0] || 'uploaded.tif',
          maxBytes: params.quota.maxUploadBytes,
          noDataValue: found.metadata.noDataValue,
          fallbackBbox: found.metadata.bbox,
          projectedEpsg: params.aoi.utmEpsg,
          projectedLabel: params.aoi.utmZoneLabel,
        });
      }
      // If SRTM cached dataset, re-extract window cleanly from cached SRTM tile(s)
    }

    const acquired = await acquireFn({
      aoi: params.aoi,
      cacheDir: repo.demCacheDir,
      targetMaxDimPx: params.quota.maxRasterDimPx,
    });
    repo.saveDemDataset({
      metadata: acquired.metadata,
      ownerUid: null,
    });
    return acquired;
  };

  const executeFullHydrologyPipeline = async (params: {
    body: Record<string, unknown>;
    ownerUid: string;
    ownerDisplay: string;
    roles: Role[];
    jobId?: string;
    forceAnalysisId?: string;
  }): Promise<SavedHydrologyAnalysisRecord> => {
    const quota = resolveQuotaForRoles(params.roles);
    const isAdmin = hasAnyRole(params.roles, ['admin']);
    const checkCancelled = () => {
      if (params.jobId && cancelledJobs.has(params.jobId)) {
        throw new Error('JOB_CANCELLED');
      }
    };
    const updateStage = (status: Parameters<HydrologyRepository['updateJob']>[0]['status'], pct: number, msg: string) => {
      if (params.jobId) {
        repo.updateJob({ id: params.jobId, status, progressPct: pct, message: msg });
      }
    };

    updateStage('VALIDATING', 10, 'Validating study area, coordinates, and role quotas');
    const aoi = normalizeAndValidateHydrologyAoi({
      bbox: Array.isArray(params.body.bbox) ? (params.body.bbox as [number, number, number, number]) : undefined,
      aoiGeoJson: params.body.aoiGeoJson,
      label: typeof params.body.aoiLabel === 'string' ? params.body.aoiLabel : undefined,
      bufferKm: params.body.bufferKm !== undefined ? Number(params.body.bufferKm) : Math.min(2, quota.maxBufferKm),
      maxAreaKm2: quota.maxAoiAreaKm2,
      maxBufferKm: quota.maxBufferKm,
    });
    await yieldTick();
    checkCancelled();

    const datasetId = typeof params.body.datasetId === 'string' ? params.body.datasetId : undefined;
    const conditioningMethod: ConditioningMethod =
      params.body.conditioningMethod === 'PRIORITY_FLOOD' ||
      params.body.conditioningMethod === 'NONE'
        ? params.body.conditioningMethod
        : 'PRIORITY_FLOOD_EPSILON';
    const requestedMfd = Boolean(params.body.includeMfdCheck || params.body.flowAlgorithm === 'D8_WITH_MFD_CHECK');
    const flowAlgorithm: FlowAlgorithm = requestedMfd && quota.allowMfdComparison ? 'D8_WITH_MFD_CHECK' : 'D8';
    const streamThresholdKm2 = Math.max(
      0.05,
      Math.min(100, Number(params.body.streamThresholdKm2 ?? 1.0)),
    );
    const maxSnapDistanceM = Math.max(
      30,
      Math.min(2500, Number(params.body.maxSnapDistanceM ?? 450)),
    );
    const includeOsmReference = Boolean(params.body.includeOsmReference);
    const includeElevationCrossCheck = params.body.includeElevationCrossCheck !== false;

    updateStage('ACQUIRING_DATA', 25, 'Acquiring and validating DEM elevation raster');
    const dem = await loadDemGridFromDataset({
      datasetId,
      aoi,
      quota,
      viewerUid: params.ownerUid,
      isAdmin,
    });
    await yieldTick();
    checkCancelled();

    updateStage('PREPROCESSING', 42, 'Running Priority-Flood hydrological conditioning and slope derivation');
    const estThresholdCells = Math.max(
      2,
      Math.round((streamThresholdKm2 * 1_000_000) / Math.max(1, dem.grid.cellAreaM2)),
    );
    const terrain: TerrainProcessingOutput = runTerrainPipeline({
      grid: dem.grid,
      conditioningMethod,
      includeMfdCheck: flowAlgorithm === 'D8_WITH_MFD_CHECK',
      streamThresholdCellsForComparison: estThresholdCells,
      aoiBbox: aoi.bbox,
    });

    if (includeElevationCrossCheck && !dem.metadata.isUserUpload) {
      terrain.qualityReport.crossCheckSummary = await crossCheckFn(dem.grid, 5);
    }

    dem.metadata.flatCellPct = terrain.qualityReport.flatCellPct;
    dem.metadata.lowReliefFraction = terrain.qualityReport.lowReliefFraction;
    await yieldTick();
    checkCancelled();

    updateStage('STREAM_EXTRACTION', 62, 'Extracting D8 drainage reaches, confluences, and Strahler stream orders');
    const streamData = extractStreamNetwork({
      terrain,
      thresholdKm2: streamThresholdKm2,
      aoiAreaKm2: aoi.geodesicAreaKm2,
    });
    await yieldTick();
    checkCancelled();

    const watersheds: SavedHydrologyAnalysisRecord['watersheds'] = [];
    const watershedBundles: DelineatedWatershedBundle[] = [];
    if (params.body.outlet) {
      updateStage('WATERSHED_DELINEATION', 74, 'Snapping outlet and delineating upstream watershed catchment');
      const outletPt = parsePoint(params.body.outlet, 'Outlet Point');
      const bundle = delineateWatershed({
        outlet: outletPt,
        label: typeof params.body.watershedLabel === 'string' ? params.body.watershedLabel : undefined,
        terrain,
        streamData,
        maxSnapDistanceM,
        crsEpsg: aoi.utmEpsg,
        requireStreamCell: Boolean(params.body.requireStreamCell),
      });
      watershedBundles.push(bundle);
      watersheds.push(bundle.result);
    }
    await yieldTick();
    checkCancelled();

    const connectivityResults: SavedHydrologyAnalysisRecord['connectivityResults'] = [];
    if (params.body.sourcePoint && params.body.targetPoint) {
      updateStage('CONNECTIVITY_ANALYSIS', 84, 'Evaluating directed upstream–downstream connectivity');
      const src = parsePoint(params.body.sourcePoint, 'Source Point');
      const dst = parsePoint(params.body.targetPoint, 'Target Point');
      connectivityResults.push(
        analyzeConnectivity({
          source: src,
          target: dst,
          terrain,
          streamData,
          maxSnapDistanceM,
        }),
      );
    }

    let osmRefSummary: SavedHydrologyAnalysisRecord['osmReferenceSummary'] = null;
    if (includeOsmReference) {
      try {
        const osm = await osmFn(aoi.bbox);
        osmRefSummary = {
          fetched: true,
          featureCount: osm.featureCollection.features.length,
          attribution: osm.attribution,
          note: osm.note,
        };
      } catch (err) {
        osmRefSummary = {
          fetched: false,
          featureCount: 0,
          attribution: '© OpenStreetMap contributors (ODbL)',
          note: err instanceof Error ? err.message : 'OSM reference fetch unavailable.',
        };
      }
    }

    const confidenceAssessment = buildConfidenceAssessment({
      demMetadata: dem.metadata,
      terrain,
      streamNetwork: streamData.summary,
      watershed: watersheds[0] ?? null,
      hasOsmReference: Boolean(osmRefSummary?.fetched),
    });

    const analysisId = params.forceAnalysisId ?? `hyd-${crypto.randomUUID().slice(0, 12)}`;
    const nowIso = new Date().toISOString();
    const record: SavedHydrologyAnalysisRecord = {
      id: analysisId,
      ownerUid: params.ownerUid,
      ownerDisplay: params.ownerDisplay,
      title:
        typeof params.body.title === 'string' && params.body.title.trim()
          ? params.body.title.trim().slice(0, 140)
          : `${aoi.label} — Hydrological Analysis`,
      aoiLabel: aoi.label,
      bbox: dem.grid.bbox,
      crsEpsg: aoi.utmEpsg,
      areaKm2: aoi.geodesicAreaKm2,
      providerId: dem.metadata.providerId,
      productName: dem.metadata.productName,
      resolutionM: dem.metadata.analysisResolutionM,
      status: 'COMPLETED',
      confidenceCategory: confidenceAssessment.category,
      watershedCount: watersheds.length,
      connectivityCount: connectivityResults.length,
      createdAt: nowIso,
      updatedAt: nowIso,
      parameters: {
        aoi,
        providerId: dem.metadata.providerId,
        conditioningMethod,
        flowAlgorithm,
        streamThresholdKm2: streamData.summary.thresholdKm2,
        maxSnapDistanceM,
        maxRasterDimPx: quota.maxRasterDimPx,
        includeOsmReference,
        includeElevationCrossCheck,
      },
      demMetadata: dem.metadata,
      qualityReport: terrain.qualityReport,
      confidenceAssessment,
      streamNetwork: streamData.summary,
      mfdSensitivity:
        flowAlgorithm === 'D8_WITH_MFD_CHECK'
          ? {
              executed: true,
              method: 'Freeman MFD (p=1.1) vs D8 steepest descent',
              agreementPct: terrain.mfdAgreementPct,
              note:
                terrain.mfdAgreementPct !== null
                  ? `D8 and MFD drainage masks overlapped by ${terrain.mfdAgreementPct}% at the active contributing-area threshold.`
                  : 'Insufficient stream cells to compute overlap.',
            }
          : null,
      watersheds,
      connectivityResults,
      artifacts: [],
      warnings: watersheds[0]?.warnings ?? terrain.qualityReport.warnings,
      scientificDisclaimer: HYDROLOGY_SCIENTIFIC_DISCLAIMER,
      processingEngine: {
        name: 'EcoSphere Native TypeScript Hydrological Engine',
        version: '1.0.0',
        runtime: `Node.js ${process.version}`,
        externalBinariesUsed: [],
      },
      osmReferenceSummary: osmRefSummary,
    };

    updateStage('EXPORTING', 92, 'Persisting hydrological analysis, GeoTIFF/PNG overlays, GeoJSON, CSV, and provenance artifacts');
    repo.saveAnalysisRun(record);

    const artifacts: HydrologyArtifactSummary[] = [];
    const { width, height, bbox } = dem.grid;

    artifacts.push(
      repo.storeArtifact({
        analysisRunId: analysisId,
        kind: 'ELEVATION_PNG',
        label: 'Elevation Hypsometric Map (PNG)',
        fileName: `${analysisId}-elevation.png`,
        mimeType: 'image/png',
        bytes: renderElevationPng(dem.grid.elevations, width, height, dem.metadata.minElevationM, dem.metadata.maxElevationM),
        bbox,
        crsEpsg: 4326,
      }),
    );
    artifacts.push(
      repo.storeArtifact({
        analysisRunId: analysisId,
        kind: 'HILLSHADE_PNG',
        label: 'Terrain Hillshade Overlay (PNG)',
        fileName: `${analysisId}-hillshade.png`,
        mimeType: 'image/png',
        bytes: renderHillshadePng(terrain.hillshade, terrain.conditionedElevations, width, height),
        bbox,
        crsEpsg: 4326,
      }),
    );
    artifacts.push(
      repo.storeArtifact({
        analysisRunId: analysisId,
        kind: 'SLOPE_PNG',
        label: 'Terrain Slope Overlay (PNG)',
        fileName: `${analysisId}-slope.png`,
        mimeType: 'image/png',
        bytes: renderSlopePng(terrain.slopeDeg, width, height),
        bbox,
        crsEpsg: 4326,
      }),
    );
    artifacts.push(
      repo.storeArtifact({
        analysisRunId: analysisId,
        kind: 'FLOW_ACC_PNG',
        label: 'Flow Accumulation Heatmap (PNG)',
        fileName: `${analysisId}-flow-accumulation.png`,
        mimeType: 'image/png',
        bytes: renderFlowAccPng(terrain.flowAccCells, width, height),
        bbox,
        crsEpsg: 4326,
      }),
    );

    if (watershedBundles.length > 0) {
      artifacts.push(
        repo.storeArtifact({
          analysisRunId: analysisId,
          kind: 'WATERSHED_PNG',
          label: 'Delineated Watershed Overlay (PNG)',
          fileName: `${analysisId}-watershed.png`,
          mimeType: 'image/png',
          bytes: renderWatershedMaskPng(watershedBundles[0].mask, streamData.streamMask, width, height),
          bbox,
          crsEpsg: 4326,
        }),
      );
      artifacts.push(
        repo.storeArtifact({
          analysisRunId: analysisId,
          kind: 'WATERSHED_GEOTIFF',
          label: 'Watershed Catchment Raster (GeoTIFF)',
          fileName: `${analysisId}-watershed.tif`,
          mimeType: 'image/tiff',
          bytes: exportSingleBandGeoTiff(watershedBundles[0].mask, width, height, bbox, 0),
          bbox,
          crsEpsg: 4326,
        }),
      );
      artifacts.push(
        repo.storeArtifact({
          analysisRunId: analysisId,
          kind: 'WATERSHED_GEOJSON',
          label: 'Watershed Boundary & Outlets (GeoJSON)',
          fileName: `${analysisId}-watersheds.geojson`,
          mimeType: 'application/geo+json',
          bytes: Buffer.from(
            JSON.stringify(
              {
                type: 'FeatureCollection',
                features: watersheds.map((w) => w.geometryGeoJson),
              },
              null,
              2,
            ),
            'utf8',
          ),
          bbox,
          crsEpsg: 4326,
        }),
      );
    }

    artifacts.push(
      repo.storeArtifact({
        analysisRunId: analysisId,
        kind: 'DEM_CONDITIONED_GEOTIFF',
        label: 'Conditioned DEM Raster (Float32 GeoTIFF)',
        fileName: `${analysisId}-dem-conditioned.tif`,
        mimeType: 'image/tiff',
        bytes: exportSingleBandGeoTiff(terrain.conditionedElevations, width, height, bbox, -9999),
        bbox,
        crsEpsg: 4326,
      }),
    );
    artifacts.push(
      repo.storeArtifact({
        analysisRunId: analysisId,
        kind: 'FLOW_DIR_GEOTIFF',
        label: 'D8 Flow Direction Raster (GeoTIFF)',
        fileName: `${analysisId}-flow-direction.tif`,
        mimeType: 'image/tiff',
        bytes: exportSingleBandGeoTiff(terrain.flowDir, width, height, bbox, -1),
        bbox,
        crsEpsg: 4326,
      }),
    );
    artifacts.push(
      repo.storeArtifact({
        analysisRunId: analysisId,
        kind: 'FLOW_ACC_GEOTIFF',
        label: 'Flow Accumulation Raster (GeoTIFF)',
        fileName: `${analysisId}-flow-accumulation.tif`,
        mimeType: 'image/tiff',
        bytes: exportSingleBandGeoTiff(terrain.flowAccCells, width, height, bbox, -1),
        bbox,
        crsEpsg: 4326,
      }),
    );
    artifacts.push(
      repo.storeArtifact({
        analysisRunId: analysisId,
        kind: 'STREAMS_GEOJSON',
        label: 'DEM-Derived Stream Network (GeoJSON)',
        fileName: `${analysisId}-streams.geojson`,
        mimeType: 'application/geo+json',
        bytes: Buffer.from(JSON.stringify(streamData.summary.geojson, null, 2), 'utf8'),
        bbox,
        crsEpsg: 4326,
      }),
    );

    if (connectivityResults.length > 0) {
      artifacts.push(
        repo.storeArtifact({
          analysisRunId: analysisId,
          kind: 'CONNECTIVITY_GEOJSON',
          label: 'Connectivity Flow Paths (GeoJSON)',
          fileName: `${analysisId}-connectivity.geojson`,
          mimeType: 'application/geo+json',
          bytes: Buffer.from(
            JSON.stringify(
              {
                type: 'FeatureCollection',
                features: connectivityResults
                  .filter((c) => c.pathGeoJson)
                  .map((c) => c.pathGeoJson!),
              },
              null,
              2,
            ),
            'utf8',
          ),
          bbox,
          crsEpsg: 4326,
        }),
      );
    }

    artifacts.push(
      repo.storeArtifact({
        analysisRunId: analysisId,
        kind: 'STATS_CSV',
        label: 'Hydrological Metrics Summary (CSV)',
        fileName: `${analysisId}-stats.csv`,
        mimeType: 'text/csv; charset=utf-8',
        bytes: Buffer.from(
          buildHydrologyStatsCsv({
            analysisId,
            demMetadata: dem.metadata,
            streamNetwork: streamData.summary,
            watersheds,
            connectivityResults,
          }),
          'utf8',
        ),
        bbox,
        crsEpsg: 4326,
      }),
    );

    const provenanceDoc = {
      schemaVersion: '1.0',
      analysisId,
      createdAt: nowIso,
      title: record.title,
      processingEngine: record.processingEngine,
      parameters: record.parameters,
      demMetadata: dem.metadata,
      qualityReport: record.qualityReport,
      confidenceAssessment: record.confidenceAssessment,
      warnings: record.warnings,
      scientificDisclaimer: HYDROLOGY_SCIENTIFIC_DISCLAIMER,
      artifactChecksums: artifacts.map((a) => ({
        id: a.id,
        kind: a.kind,
        fileName: a.fileName,
        sha256: a.sha256,
        sizeBytes: a.sizeBytes,
      })),
    };
    artifacts.push(
      repo.storeArtifact({
        analysisRunId: analysisId,
        kind: 'PROVENANCE_JSON',
        label: 'Reproducibility & Provenance Manifest (JSON)',
        fileName: `${analysisId}-provenance.json`,
        mimeType: 'application/json',
        bytes: Buffer.from(JSON.stringify(provenanceDoc, null, 2), 'utf8'),
        bbox,
        crsEpsg: 4326,
      }),
    );

    record.artifacts = artifacts;
    repo.saveAnalysisRun(record);
    repo.appendAudit({
      analysisRunId: analysisId,
      actorUid: params.ownerUid,
      action: 'HYDROLOGY_ANALYSIS_COMPLETED',
      detail: {
        providerId: dem.metadata.providerId,
        areaKm2: aoi.geodesicAreaKm2,
        watershedCount: watersheds.length,
        connectivityCount: connectivityResults.length,
        confidenceCategory: confidenceAssessment.category,
      },
    });
    if (params.jobId) {
      repo.updateJob({
        id: params.jobId,
        status: 'COMPLETED',
        progressPct: 100,
        message: 'Hydrological analysis completed and artifacts saved',
        analysisRunId: analysisId,
      });
    }
    return record;
  };

  /* ========================================================================
     Public Discovery & Readiness Endpoints
     ======================================================================== */

  router.get('/status', async (_req: Request, res: Response) => {
    const providers = await probeFn();
    const srtm = providers.find((p) => p.id === 'aws-srtm-skadi');
    res.json({
      ok: true,
      service: 'hydrology-engine',
      engine: {
        name: 'EcoSphere Native TypeScript Hydrological Engine',
        version: '1.0.0',
        runtime: `Node.js ${process.version}`,
        externalBinariesUsed: [],
      },
      primaryDemStatus: srtm?.available ? 'DEM_READY' : 'DEM_UNAVAILABLE',
      providers,
      presets: HYDROLOGY_STUDY_PRESETS,
      quotasByRole: HYDROLOGY_ROLE_QUOTAS,
      scientificDisclaimer: HYDROLOGY_SCIENTIFIC_DISCLAIMER,
    });
  });

  router.get('/dem/providers', async (_req: Request, res: Response) => {
    const providers = await probeFn();
    res.json({ ok: true, providers });
  });

  router.post('/dem/search', async (req: Request, res: Response) => {
    try {
      const aoi = normalizeAndValidateHydrologyAoi({
        bbox: Array.isArray(req.body?.bbox) ? (req.body.bbox as [number, number, number, number]) : undefined,
        aoiGeoJson: req.body?.aoiGeoJson,
        label: typeof req.body?.label === 'string' ? req.body.label : undefined,
        bufferKm: req.body?.bufferKm !== undefined ? Number(req.body.bufferKm) : 2,
      });
      const search = await searchFn(aoi);
      res.json({ ok: true, aoi, ...search });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: { code: 'INVALID_DEM_SEARCH', message: err instanceof Error ? err.message : 'Invalid DEM search request.' },
      });
    }
  });

  router.post('/reference/osm-waterways', async (req: Request, res: Response) => {
    try {
      const aoi = normalizeAndValidateHydrologyAoi({
        bbox: Array.isArray(req.body?.bbox) ? (req.body.bbox as [number, number, number, number]) : undefined,
        aoiGeoJson: req.body?.aoiGeoJson,
        bufferKm: 0,
        maxAreaKm2: 400,
      });
      const osm = await osmFn(aoi.bbox);
      res.json({ ok: true, ...osm });
    } catch (err) {
      res.status(502).json({
        ok: false,
        error: { code: 'OSM_REFERENCE_UNAVAILABLE', message: err instanceof Error ? err.message : 'OSM waterway query failed.' },
      });
    }
  });

  /* ========================================================================
     Authenticated DEM Dataset & Upload APIs
     ======================================================================== */

  router.get('/dem/datasets', ...requireSignedInVerified, (req: Request, res: Response) => {
    const p = req.principal!;
    const datasets = repo.listDemDatasets(p.uid, hasAnyRole(p.roles, ['admin']));
    res.json({ ok: true, datasets });
  });

  router.get('/dem/:id', ...requireSignedInVerified, (req: Request, res: Response) => {
    const p = req.principal!;
    const id = req.params.id;
    if (!isValidId(id)) {
      res.status(400).json({ ok: false, error: { code: 'INVALID_ID', message: 'Invalid dataset ID.' } });
      return;
    }
    const found = repo.getDemDatasetWithBytes(id);
    if (!found) {
      res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'DEM dataset not found.' } });
      return;
    }
    if (found.metadata.isUserUpload && found.ownerUid !== p.uid && !hasAnyRole(p.roles, ['admin'])) {
      res.status(403).json({ ok: false, error: { code: 'FORBIDDEN', message: 'Not authorized to inspect this dataset.' } });
      return;
    }
    res.json({ ok: true, metadata: found.metadata });
  });

  router.post('/dem/acquire', ...requireSignedInVerified, async (req: Request, res: Response) => {
    try {
      const p = req.principal!;
      const quota = resolveQuotaForRoles(p.roles);
      const aoi = normalizeAndValidateHydrologyAoi({
        bbox: Array.isArray(req.body?.bbox) ? (req.body.bbox as [number, number, number, number]) : undefined,
        aoiGeoJson: req.body?.aoiGeoJson,
        label: typeof req.body?.label === 'string' ? req.body.label : undefined,
        bufferKm: req.body?.bufferKm !== undefined ? Number(req.body.bufferKm) : Math.min(2, quota.maxBufferKm),
        maxAreaKm2: quota.maxAoiAreaKm2,
        maxBufferKm: quota.maxBufferKm,
      });
      const acquired = await acquireFn({
        aoi,
        cacheDir: repo.demCacheDir,
        targetMaxDimPx: quota.maxRasterDimPx,
      });
      repo.saveDemDataset({ metadata: acquired.metadata, ownerUid: null });
      repo.appendAudit({
        actorUid: p.uid,
        action: 'HYDROLOGY_DEM_ACQUIRED',
        detail: { datasetId: acquired.metadata.datasetId, tileIds: acquired.metadata.tileIds },
      });
      res.status(201).json({ ok: true, aoi, metadata: acquired.metadata });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: { code: 'DEM_ACQUIRE_FAILED', message: err instanceof Error ? err.message : 'DEM acquisition failed.' },
      });
    }
  });

  router.post('/dem/upload', ...requireSignedInVerified, (req: Request, res: Response) => {
    try {
      const p = req.principal!;
      const quota = resolveQuotaForRoles(p.roles);
      const fileName = typeof req.body?.fileName === 'string' ? req.body.fileName : 'uploaded-dem.tif';
      const contentBase64 = typeof req.body?.contentBase64 === 'string' ? req.body.contentBase64 : '';
      if (!contentBase64) {
        res.status(400).json({ ok: false, error: { code: 'MISSING_FILE', message: 'Provide base64-encoded GeoTIFF bytes.' } });
        return;
      }
      const bytes = Buffer.from(contentBase64, 'base64');
      const verticalUnits = req.body?.verticalUnits === 'feet' ? 'feet' : 'meters';
      const noDataValue = req.body?.noDataValue !== undefined ? Number(req.body.noDataValue) : -9999;
      const fallbackBbox = Array.isArray(req.body?.bbox) && req.body.bbox.length === 4
        ? (req.body.bbox.map(Number) as [number, number, number, number])
        : undefined;

      const validated = validateAndDecodeUploadedGeoTiff({
        bytes,
        fileName,
        maxBytes: quota.maxUploadBytes,
        noDataValue,
        verticalUnits,
        fallbackBbox,
      });

      repo.saveDemDataset({ metadata: validated.metadata, ownerUid: p.uid, rawGeoTiffBytes: bytes });
      repo.appendAudit({
        actorUid: p.uid,
        action: 'HYDROLOGY_DEM_UPLOADED',
        detail: { datasetId: validated.metadata.datasetId, fileName: validated.metadata.sourceFiles[0], bytes: bytes.byteLength },
      });
      res.status(201).json({ ok: true, metadata: validated.metadata });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: { code: 'INVALID_DEM_UPLOAD', message: err instanceof Error ? err.message : 'Invalid GeoTIFF upload.' },
      });
    }
  });

  /* ========================================================================
     Synchronous Terrain, Flow, Stream, Watershed & Connectivity APIs
     ======================================================================== */

  router.post('/terrain/validate', ...requireSignedInVerified, async (req: Request, res: Response) => {
    try {
      const p = req.principal!;
      const quota = resolveQuotaForRoles(p.roles);
      const aoi = normalizeAndValidateHydrologyAoi({
        bbox: req.body?.bbox,
        aoiGeoJson: req.body?.aoiGeoJson,
        bufferKm: req.body?.bufferKm ?? 2,
        maxAreaKm2: quota.maxAoiAreaKm2,
        maxBufferKm: quota.maxBufferKm,
      });
      const dem = await loadDemGridFromDataset({
        datasetId: typeof req.body?.datasetId === 'string' ? req.body.datasetId : undefined,
        aoi,
        quota,
        viewerUid: p.uid,
        isAdmin: hasAnyRole(p.roles, ['admin']),
      });
      const terrain = runTerrainPipeline({ grid: dem.grid, conditioningMethod: 'NONE', aoiBbox: aoi.bbox });
      res.json({ ok: true, metadata: dem.metadata, qualityReport: terrain.qualityReport });
    } catch (err) {
      const status = (err as { status?: number }).status ?? 400;
      res.status(status).json({ ok: false, error: { code: 'TERRAIN_VALIDATION_FAILED', message: err instanceof Error ? err.message : 'Validation failed.' } });
    }
  });

  const handleTerrainStep = (includeStreams: boolean, includeMfdDefault: boolean) =>
    async (req: Request, res: Response) => {
      try {
        const p = req.principal!;
        const quota = resolveQuotaForRoles(p.roles);
        const aoi = normalizeAndValidateHydrologyAoi({
          bbox: req.body?.bbox,
          aoiGeoJson: req.body?.aoiGeoJson,
          bufferKm: req.body?.bufferKm ?? 2,
          maxAreaKm2: quota.maxAoiAreaKm2,
          maxBufferKm: quota.maxBufferKm,
        });
        const dem = await loadDemGridFromDataset({
          datasetId: typeof req.body?.datasetId === 'string' ? req.body.datasetId : undefined,
          aoi,
          quota,
          viewerUid: p.uid,
          isAdmin: hasAnyRole(p.roles, ['admin']),
        });
        const conditioningMethod: ConditioningMethod =
          req.body?.conditioningMethod === 'PRIORITY_FLOOD' || req.body?.conditioningMethod === 'NONE'
            ? req.body.conditioningMethod
            : 'PRIORITY_FLOOD_EPSILON';
        const thresholdKm2 = Math.max(0.05, Number(req.body?.streamThresholdKm2 ?? 1.0));
        const includeMfd = (Boolean(req.body?.includeMfdCheck) || includeMfdDefault) && quota.allowMfdComparison;
        const terrain = runTerrainPipeline({
          grid: dem.grid,
          conditioningMethod,
          includeMfdCheck: includeMfd,
          aoiBbox: aoi.bbox,
        });
        const streamNetwork = includeStreams
          ? extractStreamNetwork({ terrain, thresholdKm2, aoiAreaKm2: aoi.geodesicAreaKm2 }).summary
          : undefined;
        res.json({
          ok: true,
          metadata: dem.metadata,
          qualityReport: terrain.qualityReport,
          mfdAgreementPct: terrain.mfdAgreementPct,
          streamNetwork,
        });
      } catch (err) {
        const status = (err as { status?: number }).status ?? 400;
        res.status(status).json({ ok: false, error: { code: 'TERRAIN_STEP_FAILED', message: err instanceof Error ? err.message : 'Terrain processing failed.' } });
      }
    };

  router.post('/terrain/condition', ...requireSignedInVerified, handleTerrainStep(false, false));
  router.post('/flow/direction', ...requireSignedInVerified, handleTerrainStep(false, false));
  router.post('/flow/accumulation', ...requireSignedInVerified, handleTerrainStep(false, true));
  router.post('/streams/extract', ...requireSignedInVerified, handleTerrainStep(true, false));

  router.post('/watersheds/delineate', ...requireSignedInVerified, async (req: Request, res: Response) => {
    try {
      const p = req.principal!;
      const record = await executeFullHydrologyPipeline({
        body: req.body ?? {},
        ownerUid: p.uid,
        ownerDisplay: p.displayName,
        roles: p.roles,
      });
      res.status(201).json({
        ok: true,
        analysisId: record.id,
        watershed: record.watersheds[0] ?? null,
        analysis: record,
      });
    } catch (err) {
      const status = (err as { status?: number }).status ?? 400;
      res.status(status).json({ ok: false, error: { code: 'WATERSHED_DELINEATION_FAILED', message: err instanceof Error ? err.message : 'Delineation failed.' } });
    }
  });

  router.get('/watersheds', ...requireSignedInVerified, (req: Request, res: Response) => {
    const p = req.principal!;
    const watersheds = repo.listWatersheds(p.uid, hasAnyRole(p.roles, ['admin', 'reviewer']));
    res.json({ ok: true, watersheds });
  });

  router.get('/watersheds/:id', ...requireSignedInVerified, (req: Request, res: Response) => {
    const p = req.principal!;
    const found = repo.getWatershed(req.params.id);
    if (!found) {
      res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'Watershed not found.' } });
      return;
    }
    if (found.ownerUid !== p.uid && !hasAnyRole(p.roles, ['admin', 'reviewer'])) {
      res.status(403).json({ ok: false, error: { code: 'FORBIDDEN', message: 'Not authorized to access this watershed.' } });
      return;
    }
    res.json({ ok: true, watershed: found.result, analysisRunId: found.analysisRunId });
  });

  router.post('/watersheds/compare', ...requireSignedInVerified, async (req: Request, res: Response) => {
    try {
      const p = req.principal!;
      const quota = resolveQuotaForRoles(p.roles);
      const outletsRaw = Array.isArray(req.body?.outlets) ? req.body.outlets : [];
      if (outletsRaw.length < 2 || outletsRaw.length > 6) {
        res.status(400).json({ ok: false, error: { code: 'INVALID_OUTLETS', message: 'Supply 2 to 6 outlets for sub-watershed comparison.' } });
        return;
      }
      const aoi = normalizeAndValidateHydrologyAoi({
        bbox: req.body?.bbox,
        aoiGeoJson: req.body?.aoiGeoJson,
        bufferKm: req.body?.bufferKm ?? 2,
        maxAreaKm2: quota.maxAoiAreaKm2,
        maxBufferKm: quota.maxBufferKm,
      });
      const dem = await loadDemGridFromDataset({
        datasetId: typeof req.body?.datasetId === 'string' ? req.body.datasetId : undefined,
        aoi,
        quota,
        viewerUid: p.uid,
        isAdmin: hasAnyRole(p.roles, ['admin']),
      });
      const terrain = runTerrainPipeline({ grid: dem.grid, conditioningMethod: 'PRIORITY_FLOOD_EPSILON', aoiBbox: aoi.bbox });
      const streamData = extractStreamNetwork({ terrain, thresholdKm2: Number(req.body?.streamThresholdKm2 ?? 1.0), aoiAreaKm2: aoi.geodesicAreaKm2 });
      const maxSnapDistanceM = Math.max(30, Math.min(2500, Number(req.body?.maxSnapDistanceM ?? 450)));

      const bundles = outletsRaw.map((o: unknown, idx: number) =>
        delineateWatershed({
          outlet: parsePoint(o, `Outlet ${idx + 1}`),
          terrain,
          streamData,
          maxSnapDistanceM,
          crsEpsg: aoi.utmEpsg,
        }),
      );
      const comparison = compareWatersheds(bundles, dem.grid.cellAreaM2);
      res.json({ ok: true, comparison, watersheds: bundles.map((b: DelineatedWatershedBundle) => b.result) });
    } catch (err) {
      res.status(400).json({ ok: false, error: { code: 'WATERSHED_COMPARE_FAILED', message: err instanceof Error ? err.message : 'Comparison failed.' } });
    }
  });

  router.post('/connectivity/trace', ...requireSignedInVerified, async (req: Request, res: Response) => {
    try {
      const p = req.principal!;
      const record = await executeFullHydrologyPipeline({
        body: req.body ?? {},
        ownerUid: p.uid,
        ownerDisplay: p.displayName,
        roles: p.roles,
      });
      res.status(201).json({
        ok: true,
        analysisId: record.id,
        connectivity: record.connectivityResults[0] ?? null,
        analysis: record,
      });
    } catch (err) {
      const status = (err as { status?: number }).status ?? 400;
      res.status(status).json({ ok: false, error: { code: 'CONNECTIVITY_TRACE_FAILED', message: err instanceof Error ? err.message : 'Connectivity trace failed.' } });
    }
  });

  router.post('/connectivity/compare', ...requireSignedInVerified, async (req: Request, res: Response) => {
    try {
      const p = req.principal!;
      const quota = resolveQuotaForRoles(p.roles);
      if (!quota.allowMultiSourceBatch) {
        res.status(403).json({
          ok: false,
          error: { code: 'ROLE_UPGRADE_REQUIRED', message: 'Multi-source batch connectivity requires researcher or administrator access.' },
        });
        return;
      }
      const sourcesRaw = Array.isArray(req.body?.sources) ? req.body.sources : [];
      const targetsRaw = Array.isArray(req.body?.targets) ? req.body.targets : [];
      if (sourcesRaw.length === 0 || targetsRaw.length === 0 || sourcesRaw.length * targetsRaw.length > 25) {
        res.status(400).json({ ok: false, error: { code: 'INVALID_POINTS', message: 'Provide sources and targets (max 25 pairs).' } });
        return;
      }
      const aoi = normalizeAndValidateHydrologyAoi({
        bbox: req.body?.bbox,
        aoiGeoJson: req.body?.aoiGeoJson,
        bufferKm: req.body?.bufferKm ?? 2,
        maxAreaKm2: quota.maxAoiAreaKm2,
        maxBufferKm: quota.maxBufferKm,
      });
      const dem = await loadDemGridFromDataset({
        datasetId: typeof req.body?.datasetId === 'string' ? req.body.datasetId : undefined,
        aoi,
        quota,
        viewerUid: p.uid,
        isAdmin: hasAnyRole(p.roles, ['admin']),
      });
      const terrain = runTerrainPipeline({ grid: dem.grid, conditioningMethod: 'PRIORITY_FLOOD_EPSILON', aoiBbox: aoi.bbox });
      const streamData = extractStreamNetwork({ terrain, thresholdKm2: Number(req.body?.streamThresholdKm2 ?? 1.0), aoiAreaKm2: aoi.geodesicAreaKm2 });
      const result = analyzeMultiSourceConnectivity({
        sources: sourcesRaw.map((s: unknown, i: number) => parsePoint(s, `Source ${i + 1}`)),
        targets: targetsRaw.map((t: unknown, i: number) => parsePoint(t, `Target ${i + 1}`)),
        terrain,
        streamData,
        maxSnapDistanceM: Math.max(30, Math.min(2500, Number(req.body?.maxSnapDistanceM ?? 450))),
      });
      res.json({ ok: true, result });
    } catch (err) {
      res.status(400).json({ ok: false, error: { code: 'MULTI_CONNECTIVITY_FAILED', message: err instanceof Error ? err.message : 'Batch connectivity failed.' } });
    }
  });

  router.post('/connectivity/upstream', ...requireSignedInVerified, async (req: Request, res: Response) => {
    try {
      const p = req.principal!;
      const body = { ...(req.body ?? {}), outlet: req.body?.targetPoint ?? req.body?.outlet };
      const record = await executeFullHydrologyPipeline({
        body,
        ownerUid: p.uid,
        ownerDisplay: p.displayName,
        roles: p.roles,
      });
      res.status(201).json({ ok: true, analysisId: record.id, upstreamCatchment: record.watersheds[0] ?? null, analysis: record });
    } catch (err) {
      res.status(400).json({ ok: false, error: { code: 'UPSTREAM_TRACE_FAILED', message: err instanceof Error ? err.message : 'Upstream trace failed.' } });
    }
  });

  router.post('/connectivity/downstream', ...requireSignedInVerified, async (req: Request, res: Response) => {
    try {
      const p = req.principal!;
      const quota = resolveQuotaForRoles(p.roles);
      const aoi = normalizeAndValidateHydrologyAoi({
        bbox: req.body?.bbox,
        aoiGeoJson: req.body?.aoiGeoJson,
        bufferKm: req.body?.bufferKm ?? 2,
        maxAreaKm2: quota.maxAoiAreaKm2,
        maxBufferKm: quota.maxBufferKm,
      });
      const dem = await loadDemGridFromDataset({
        datasetId: typeof req.body?.datasetId === 'string' ? req.body.datasetId : undefined,
        aoi,
        quota,
        viewerUid: p.uid,
        isAdmin: hasAnyRole(p.roles, ['admin']),
      });
      const terrain = runTerrainPipeline({ grid: dem.grid, conditioningMethod: 'PRIORITY_FLOOD_EPSILON', aoiBbox: aoi.bbox });
      const streamData = extractStreamNetwork({ terrain, thresholdKm2: Number(req.body?.streamThresholdKm2 ?? 1.0), aoiAreaKm2: aoi.geodesicAreaKm2 });
      const source = parsePoint(req.body?.sourcePoint, 'Source Point');
      // Trace to lowest boundary cell downstream of source
      const resConn = analyzeConnectivity({
        source,
        target: source,
        terrain,
        streamData,
        maxSnapDistanceM: Math.max(30, Math.min(2500, Number(req.body?.maxSnapDistanceM ?? 450))),
      });
      res.json({ ok: true, source: resConn.sourcePoint, streamNetwork: streamData.summary, disclaimer: HYDROLOGY_SCIENTIFIC_DISCLAIMER });
    } catch (err) {
      res.status(400).json({ ok: false, error: { code: 'DOWNSTREAM_TRACE_FAILED', message: err instanceof Error ? err.message : 'Downstream trace failed.' } });
    }
  });

  router.get('/connectivity/:id', ...requireSignedInVerified, (req: Request, res: Response) => {
    const p = req.principal!;
    const found = repo.getConnectivity(req.params.id);
    if (!found) {
      res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'Connectivity result not found.' } });
      return;
    }
    if (found.ownerUid !== p.uid && !hasAnyRole(p.roles, ['admin', 'reviewer'])) {
      res.status(403).json({ ok: false, error: { code: 'FORBIDDEN', message: 'Not authorized to access this record.' } });
      return;
    }
    res.json({ ok: true, connectivity: found.result, analysisRunId: found.analysisRunId });
  });

  /* ========================================================================
     Async Persisted Processing Jobs API
     ======================================================================== */

  router.post('/jobs', ...requireSignedInVerified, (req: Request, res: Response) => {
    const p = req.principal!;
    const quota = resolveQuotaForRoles(p.roles);
    const activeCount = repo.countActiveJobsForUser(p.uid);
    if (activeCount >= quota.maxConcurrentJobs) {
      res.status(429).json({
        ok: false,
        error: {
          code: 'CONCURRENT_JOB_LIMIT',
          message: `You already have ${activeCount} active hydrological job(s) (max ${quota.maxConcurrentJobs}). Wait for completion or cancel a job.`,
        },
      });
      return;
    }
    const idempotencyKey = typeof req.headers['idempotency-key'] === 'string'
      ? req.headers['idempotency-key'].slice(0, 120)
      : typeof req.body?.idempotencyKey === 'string'
        ? req.body.idempotencyKey.slice(0, 120)
        : null;
    const job = repo.createJob({
      ownerUid: p.uid,
      jobType: 'FULL_PIPELINE',
      parameters: (req.body ?? {}) as Record<string, unknown>,
      idempotencyKey,
    });

    if (job.status === 'QUEUED') {
      const bodySnapshot = { ...(req.body ?? {}) } as Record<string, unknown>;
      setImmediate(async () => {
        try {
          const record = await executeFullHydrologyPipeline({
            body: bodySnapshot,
            ownerUid: p.uid,
            ownerDisplay: p.displayName,
            roles: p.roles,
            jobId: job.id,
          });
          repo.updateJob({
            id: job.id,
            status: 'COMPLETED',
            progressPct: 100,
            message: 'Analysis completed and saved.',
            analysisRunId: record.id,
          });
        } catch (err) {
          const isCancelled = err instanceof Error && err.message === 'JOB_CANCELLED';
          repo.updateJob({
            id: job.id,
            status: isCancelled ? 'CANCELLED' : 'FAILED',
            progressPct: 0,
            message: isCancelled ? 'Job cancelled by user.' : err instanceof Error ? err.message : 'Job failed.',
            error: isCancelled
              ? null
              : {
                  code: 'JOB_FAILED',
                  message: err instanceof Error ? err.message : 'Hydrology job failed.',
                },
          });
        } finally {
          cancelledJobs.delete(job.id);
        }
      });
    }

    res.status(202).json({ ok: true, job });
  });

  router.get('/jobs/:jobId', ...requireSignedInVerified, (req: Request, res: Response) => {
    const p = req.principal!;
    const job = repo.getJob(req.params.jobId);
    if (!job) {
      res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'Hydrology job not found.' } });
      return;
    }
    if (job.ownerUid !== p.uid && !hasAnyRole(p.roles, ['admin', 'reviewer'])) {
      res.status(403).json({ ok: false, error: { code: 'FORBIDDEN', message: 'Not authorized to view this job.' } });
      return;
    }
    res.json({ ok: true, job });
  });

  router.post('/jobs/:jobId/cancel', ...requireSignedInVerified, (req: Request, res: Response) => {
    const p = req.principal!;
    const job = repo.getJob(req.params.jobId);
    if (!job) {
      res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'Hydrology job not found.' } });
      return;
    }
    if (job.ownerUid !== p.uid && !hasAnyRole(p.roles, ['admin'])) {
      res.status(403).json({ ok: false, error: { code: 'FORBIDDEN', message: 'Only the job owner or an administrator may cancel this job.' } });
      return;
    }
    if (job.status === 'COMPLETED' || job.status === 'FAILED' || job.status === 'CANCELLED') {
      res.json({ ok: true, job });
      return;
    }
    cancelledJobs.add(job.id);
    repo.updateJob({ id: job.id, status: 'CANCELLED', progressPct: job.progressPct, message: 'Cancellation requested.' });
    res.json({ ok: true, job: repo.getJob(job.id) });
  });

  /* ========================================================================
     Saved Analyses, Exports, Provenance & Cross-Feature Site Integration
     ======================================================================== */

  router.post('/analyses', ...requireSignedInVerified, async (req: Request, res: Response) => {
    try {
      const p = req.principal!;
      const record = await executeFullHydrologyPipeline({
        body: req.body ?? {},
        ownerUid: p.uid,
        ownerDisplay: p.displayName,
        roles: p.roles,
      });
      res.status(201).json({ ok: true, analysis: record });
    } catch (err) {
      const status = (err as { status?: number }).status ?? 400;
      res.status(status).json({ ok: false, error: { code: 'ANALYSIS_FAILED', message: err instanceof Error ? err.message : 'Hydrology analysis failed.' } });
    }
  });

  router.get('/analyses', ...requireSignedInVerified, (req: Request, res: Response) => {
    const p = req.principal!;
    const analyses = repo.listAnalysisRuns(p.uid, hasAnyRole(p.roles, ['admin', 'reviewer']));
    res.json({ ok: true, analyses });
  });

  router.get('/analyses/:id', ...requireSignedInVerified, (req: Request, res: Response) => {
    const p = req.principal!;
    const found = repo.getAnalysisRun(req.params.id);
    if (!found) {
      res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'Hydrology analysis not found.' } });
      return;
    }
    if (found.ownerUid !== p.uid && !hasAnyRole(p.roles, ['admin', 'reviewer'])) {
      res.status(403).json({ ok: false, error: { code: 'FORBIDDEN', message: 'Not authorized to inspect this analysis.' } });
      return;
    }
    res.json({ ok: true, analysis: found });
  });

  router.delete('/analyses/:id', ...requireSignedInVerified, (req: Request, res: Response) => {
    const p = req.principal!;
    const found = repo.getAnalysisRun(req.params.id);
    if (!found) {
      res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'Hydrology analysis not found.' } });
      return;
    }
    if (found.ownerUid !== p.uid && !hasAnyRole(p.roles, ['admin'])) {
      res.status(403).json({ ok: false, error: { code: 'FORBIDDEN', message: 'Only the owner or an administrator may delete this analysis.' } });
      return;
    }
    const deleted = repo.deleteAnalysisRun(req.params.id);
    repo.appendAudit({
      analysisRunId: req.params.id,
      actorUid: p.uid,
      action: 'HYDROLOGY_ANALYSIS_DELETED',
      detail: { deleted },
    });
    res.json({ ok: true, deleted });
  });

  router.get('/analyses/:id/exports', ...requireSignedInVerified, (req: Request, res: Response) => {
    const p = req.principal!;
    const found = repo.getAnalysisRun(req.params.id);
    if (!found) {
      res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'Hydrology analysis not found.' } });
      return;
    }
    if (found.ownerUid !== p.uid && !hasAnyRole(p.roles, ['admin', 'reviewer'])) {
      res.status(403).json({ ok: false, error: { code: 'FORBIDDEN', message: 'Not authorized.' } });
      return;
    }
    res.json({ ok: true, analysisId: found.id, artifacts: found.artifacts });
  });

  router.get('/analyses/:id/provenance', ...requireSignedInVerified, (req: Request, res: Response) => {
    const p = req.principal!;
    const found = repo.getAnalysisRun(req.params.id);
    if (!found) {
      res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'Hydrology analysis not found.' } });
      return;
    }
    if (found.ownerUid !== p.uid && !hasAnyRole(p.roles, ['admin', 'reviewer'])) {
      res.status(403).json({ ok: false, error: { code: 'FORBIDDEN', message: 'Not authorized.' } });
      return;
    }
    res.json({
      ok: true,
      provenance: {
        analysisId: found.id,
        title: found.title,
        processingEngine: found.processingEngine,
        parameters: found.parameters,
        demMetadata: found.demMetadata,
        qualityReport: found.qualityReport,
        confidenceAssessment: found.confidenceAssessment,
        warnings: found.warnings,
        scientificDisclaimer: found.scientificDisclaimer,
        artifactChecksums: found.artifacts.map((a) => ({
          id: a.id,
          kind: a.kind,
          fileName: a.fileName,
          sha256: a.sha256,
        })),
      },
    });
  });

  router.get('/analyses/:id/artifacts/:artifactId', ...requireSignedInVerified, (req: Request, res: Response) => {
    const p = req.principal!;
    const found = repo.getAnalysisRun(req.params.id);
    if (!found) {
      res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'Hydrology analysis not found.' } });
      return;
    }
    if (found.ownerUid !== p.uid && !hasAnyRole(p.roles, ['admin', 'reviewer'])) {
      res.status(403).json({ ok: false, error: { code: 'FORBIDDEN', message: 'Not authorized to download this artifact.' } });
      return;
    }
    const art = repo.getArtifactWithBytes(req.params.id, req.params.artifactId);
    if (!art) {
      res.status(404).json({ ok: false, error: { code: 'ARTIFACT_NOT_FOUND', message: 'Artifact not found.' } });
      return;
    }
    const safeFileName = art.meta.fileName.replace(/[^a-zA-Z0-9._-]/g, '_');
    res.setHeader('Content-Type', art.meta.mimeType);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Disposition', `attachment; filename="${safeFileName}"`);
    res.setHeader('ETag', `"${art.meta.sha256}"`);
    res.setHeader('Cache-Control', 'private, max-age=300');
    res.send(art.bytes);
  });

  // Cross-feature read-only site selector reusing canonical devices & public reports (F01/F05/F09)
  router.get('/integration/sites', ...requireSignedInVerified, (req: Request, res: Response) => {
    const p = req.principal!;
    const isPrivileged = hasAnyRole(p.roles, ['admin', 'researcher', 'reviewer']);
    const devices = db
      .listDevices()
      .filter((d) => d.privacyMode !== 'restricted_organization' || d.ownerUid === p.uid || isPrivileged)
      .slice(0, 40)
      .map((d) => ({
        id: d.deviceId,
        label: d.deviceName,
        lat: d.location.lat,
        lng: d.location.lng,
        sourceType: 'MONITORING_SITE' as const,
        category: d.category,
      }));
    const reports = db
      .listReportRows()
      .map((row) => row.report)
      .filter((r) => r.ownerUid === p.uid || r.status === 'COMMUNITY_VERIFIED' || isPrivileged)
      .slice(0, 30)
      .map((r) => ({
        id: r.id,
        label: r.title,
        lat: r.location?.lat ?? null,
        lng: r.location?.lng ?? null,
        sourceType: 'CITIZEN_REPORT' as const,
        category: r.category,
      }))
      .filter((r) => r.lat !== null && r.lng !== null);
    res.json({ ok: true, monitoringSites: devices, citizenReports: reports });
  });

  return router;
}
