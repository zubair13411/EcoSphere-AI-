import crypto from 'node:crypto';
import type { Request, Response, Router } from 'express';
import { Router as createRouter } from 'express';
import { hasStrictAssignedRole as hasAnyRole, type Role } from '../../app/roles';
import type { BackendDatabase } from '../db';
import { verifyFirebaseIdToken, type TokenVerifierFn } from '../authMiddleware';
import {
  COPERNICUS_ATTRIBUTION,
  COPERNICUS_PROCESS_URL,
  COPERNICUS_STAC_BASE_URL,
  COPERNICUS_STATISTICS_URL,
  CopernicusClient,
  CopernicusUpstreamError,
} from './copernicusClient';
import {
  MAX_AOI_AREA_KM2,
  MAX_RASTER_DIM_PX,
  MIN_AOI_AREA_KM2,
  computeTargetRasterDimensions,
  decodeGeoTiff,
  normalizeAndValidateAoi,
} from './rasterGeoUtils';
import {
  aggregateMultiBandRasters,
  buildSingleAnalysisCsv,
  buildValidatedPixelGrid,
  renderProductPng,
  runSinglePeriodSpectralAnalysis,
  SPECTRAL_INDEX_SPECS,
} from './spectralEngine';
import {
  buildTemporalChangeCsv,
  buildTemporalChangeGeoJson,
  runTemporalChangeAnalysis,
} from './changeDetectionEngine';
import { SatelliteRepository } from './satelliteRepository';
import type {
  CompositeStrategy,
  ImageryProductMode,
  NormalizedAoi,
  SatelliteProviderStatusSummary,
  SpectralIndexType,
} from './satelliteTypes';

export interface SatelliteRouterOptions {
  copernicusClient?: CopernicusClient;
  verifyToken?: TokenVerifierFn;
}

const VALID_INDICES = new Set<SpectralIndexType>(['NDVI', 'NDWI', 'MNDWI', 'NDBI', 'NDMI']);
const VALID_MODES = new Set<Exclude<ImageryProductMode, 'CHANGE_MAP'>>([
  'TRUE_COLOR',
  'FALSE_COLOR',
  'NDVI',
  'NDWI',
  'MNDWI',
  'NDBI',
  'NDMI',
  'SCL_MASK',
]);

function isValidIsoDateStr(s: unknown): s is string {
  if (typeof s !== 'string') return false;
  const trimmed = s.trim();
  if (!/^\d{4}-\d{2}-\d{2}(T.+)?$/.test(trimmed)) return false;
  return Number.isFinite(Date.parse(trimmed));
}

function handleUpstreamError(res: Response, err: unknown): void {
  if (err instanceof CopernicusUpstreamError) {
    const httpStatus =
      err.code === 'CONFIGURATION_REQUIRED'
        ? 424
        : err.code === 'AUTHENTICATION_FAILED'
          ? 502
          : err.code === 'RATE_LIMITED'
            ? 429
            : err.code === 'UPSTREAM_UNAVAILABLE'
              ? 503
              : 422;
    if (err.retryAfterSec) {
      res.setHeader('Retry-After', String(err.retryAfterSec));
    }
    res.status(httpStatus).json({
      ok: false,
      processingStatus: err.code,
      error: {
        code: err.code,
        message: err.message,
      },
    });
    return;
  }

  const msg = err instanceof Error ? err.message : 'Satellite processing failed.';
  res.status(400).json({
    ok: false,
    processingStatus: 'PROCESSING_FAILED',
    error: {
      code: 'PROCESSING_FAILED',
      message: msg,
    },
  });
}

function buildCompositeDateWindows(
  dateFrom: string,
  dateTo: string,
  strategy: CompositeStrategy,
): Array<{ from: string; to: string }> {
  if (strategy === 'SINGLE_SCENE') {
    return [{ from: dateFrom, to: dateTo }];
  }
  const t1 = Date.parse(dateFrom);
  const t2 = Date.parse(dateTo);
  if (!Number.isFinite(t1) || !Number.isFinite(t2) || t2 - t1 < 5 * 86_400_000) {
    return [{ from: dateFrom, to: dateTo }];
  }
  const slices = 3;
  const span = (t2 - t1) / slices;
  const out: Array<{ from: string; to: string }> = [];
  for (let i = 0; i < slices; i++) {
    const start = new Date(t1 + span * i).toISOString().slice(0, 10);
    const end = new Date(i === slices - 1 ? t2 : t1 + span * (i + 1)).toISOString().slice(0, 10);
    out.push({ from: start, to: end });
  }
  return out;
}

export function createSatelliteApiRouter(
  db: BackendDatabase,
  auth: {
    authenticate: any;
    requireVerifiedEmail: any;
    requireRoles: (roles: Role[]) => any;
  },
  options?: SatelliteRouterOptions,
): Router {
  const router = createRouter();
  const repo = new SatelliteRepository(db);
  const client = options?.copernicusClient ?? new CopernicusClient();

  const resolveOptionalViewer = async (
    req: Request,
  ): Promise<{ uid: string; roles: Role[] } | null> => {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
    const token = authHeader.slice('Bearer '.length).trim();
    if (!token) return null;
    try {
      const verifier = options?.verifyToken ?? ((t: string) => verifyFirebaseIdToken(t));
      const claims = await verifier(token);
      return {
        uid: claims.uid,
        roles: db.resolveUserRoles(claims.uid, claims.email, claims.emailVerified),
      };
    } catch {
      return null;
    }
  };

  /* ------------------------------------------------------------------------
     1. Live Copernicus Status & Capabilities
     ------------------------------------------------------------------------ */
  router.get('/status', async (_req: Request, res: Response) => {
    try {
      const probe = await client.probeStatus();
      const summary: SatelliteProviderStatusSummary = {
        ok: true,
        service: 'ecosphere-satellite-intelligence-engine',
        feature: 'F03_SATELLITE_INTELLIGENCE',
        primaryMission: 'Copernicus Sentinel-2',
        primaryProduct: 'Sentinel-2 Level-2A (sentinel-2-l2a)',
        catalogStatus: probe.catalogStatus,
        processingStatus: probe.processingStatus,
        catalogEndpoint: COPERNICUS_STAC_BASE_URL,
        processingEndpoint: COPERNICUS_PROCESS_URL,
        statisticsEndpoint: COPERNICUS_STATISTICS_URL,
        oauthConfigured: probe.oauthConfigured,
        message: probe.message,
        supportedIndices: Object.values(SPECTRAL_INDEX_SPECS).map((s) => ({
          id: s.id,
          formula: s.formula,
          bands: s.bands,
          effectiveResolutionM: s.effectiveResolutionM,
          useCase: s.useCase,
        })),
        limits: {
          maxAoiAreaKm2: MAX_AOI_AREA_KM2,
          minAoiAreaKm2: MIN_AOI_AREA_KM2,
          maxRasterDimensionPx: MAX_RASTER_DIM_PX,
          defaultMinValidCoveragePercent: 15,
        },
        activeJobsCount: repo.countActiveJobs(),
        checkedAt: new Date().toISOString(),
      };
      res.json(summary);
    } catch (err) {
      handleUpstreamError(res, err);
    }
  });

  /* ------------------------------------------------------------------------
     2. STAC Scene Discovery & Pagination
     ------------------------------------------------------------------------ */
  router.post('/scenes/search', async (req: Request, res: Response) => {
    try {
      const body = req.body ?? {};
      const aoi = normalizeAndValidateAoi({
        bbox: Array.isArray(body.bbox) ? (body.bbox as [number, number, number, number]) : undefined,
        aoiGeoJson: body.aoiGeoJson,
        label: typeof body.aoiLabel === 'string' ? body.aoiLabel : undefined,
      });

      const dateFrom = isValidIsoDateStr(body.dateFrom)
        ? body.dateFrom.trim()
        : new Date(Date.now() - 30 * 86_400_000).toISOString().slice(0, 10);
      const dateTo = isValidIsoDateStr(body.dateTo)
        ? body.dateTo.trim()
        : new Date().toISOString().slice(0, 10);

      if (Date.parse(dateFrom) > Date.parse(dateTo)) {
        res.status(400).json({
          ok: false,
          error: { code: 'INVALID_DATE_RANGE', message: 'dateFrom must be earlier than or equal to dateTo.' },
        });
        return;
      }

      const maxCloudCover =
        body.maxCloudCover !== undefined ? Number(body.maxCloudCover) : 45;
      if (!Number.isFinite(maxCloudCover) || maxCloudCover < 0 || maxCloudCover > 100) {
        res.status(400).json({
          ok: false,
          error: { code: 'INVALID_CLOUD_LIMIT', message: 'maxCloudCover must be between 0 and 100.' },
        });
        return;
      }

      const limit = body.limit !== undefined ? Number(body.limit) : 15;
      const paginationToken =
        typeof body.paginationToken === 'string' && body.paginationToken.trim()
          ? body.paginationToken.trim()
          : null;

      const result = await client.searchSentinel2Scenes({
        bbox: aoi.bbox,
        geometry: aoi.geometry as unknown as Record<string, unknown>,
        dateFrom,
        dateTo,
        maxCloudCover,
        limit,
        paginationToken,
      });

      if (result.scenes.length > 0) {
        repo.upsertScenes(result.scenes, result.rawAssetThumbnailUrls);
      }

      res.json({
        ok: result.ok,
        catalogStatus: result.catalogStatus,
        aoi,
        scenes: result.scenes,
        nextPaginationToken: result.nextPaginationToken,
        totalReturned: result.totalReturned,
        query: result.query,
        attribution: result.attribution,
        message: result.message,
      });
    } catch (err) {
      handleUpstreamError(res, err);
    }
  });

  router.get('/scenes/:sceneId', async (req: Request, res: Response) => {
    try {
      const sceneId = req.params.sceneId.trim();
      const cached = repo.getCachedSceneWithThumbnail(sceneId);
      if (cached) {
        res.json({ ok: true, scene: cached.scene, source: 'cache' });
        return;
      }
      const detail = await client.getSentinel2SceneDetail(sceneId);
      if (!detail) {
        res.status(404).json({
          ok: false,
          error: { code: 'SCENE_NOT_FOUND', message: `Sentinel-2 scene "${sceneId}" not found.` },
        });
        return;
      }
      const map = new Map<string, string>();
      if (detail.thumbnailHref) map.set(detail.scene.sceneId, detail.thumbnailHref);
      repo.upsertScenes([detail.scene], map);
      res.json({ ok: true, scene: detail.scene, source: 'copernicus-stac' });
    } catch (err) {
      handleUpstreamError(res, err);
    }
  });

  /* ------------------------------------------------------------------------
     3. Safe Quicklook Imagery Proxy (Allowlisted + JPEG/PNG magic-byte verified)
     ------------------------------------------------------------------------ */
  router.get('/scenes/:sceneId/quicklook', async (req: Request, res: Response) => {
    try {
      const sceneId = req.params.sceneId.trim();
      let thumbnailHref = repo.getCachedSceneWithThumbnail(sceneId)?.thumbnailHref ?? null;
      if (!thumbnailHref) {
        const detail = await client.getSentinel2SceneDetail(sceneId);
        if (detail) {
          const map = new Map<string, string>();
          if (detail.thumbnailHref) map.set(detail.scene.sceneId, detail.thumbnailHref);
          repo.upsertScenes([detail.scene], map);
          thumbnailHref = detail.thumbnailHref;
        }
      }

      if (!thumbnailHref) {
        res.status(404).json({
          ok: false,
          error: { code: 'QUICKLOOK_UNAVAILABLE', message: `No quicklook asset registered for ${sceneId}.` },
        });
        return;
      }

      const { bytes, mimeType } = await client.fetchQuicklookBytes(thumbnailHref);
      res.setHeader('Content-Type', mimeType);
      res.setHeader('Cache-Control', 'public, max-age=3600');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.send(bytes);
    } catch (err) {
      handleUpstreamError(res, err);
    }
  });

  /* ------------------------------------------------------------------------
     4. On-Demand Imagery Preview (True Color / False Color / Index / SCL Mask)
     ------------------------------------------------------------------------ */
  router.post(
    '/preview',
    auth.authenticate,
    auth.requireVerifiedEmail,
    auth.requireRoles(['researcher', 'reviewer', 'admin']),
    async (req: Request, res: Response) => {
      try {
        const body = req.body ?? {};
        const aoi = normalizeAndValidateAoi({
          bbox: Array.isArray(body.bbox) ? (body.bbox as [number, number, number, number]) : undefined,
          aoiGeoJson: body.aoiGeoJson,
          label: typeof body.aoiLabel === 'string' ? body.aoiLabel : undefined,
        });

        const mode = (typeof body.mode === 'string' ? body.mode.toUpperCase() : 'TRUE_COLOR') as Exclude<
          ImageryProductMode,
          'CHANGE_MAP'
        >;
        if (!VALID_MODES.has(mode)) {
          res.status(400).json({
            ok: false,
            error: { code: 'INVALID_PRODUCT_MODE', message: `Unsupported imagery preview mode: ${mode}` },
          });
          return;
        }

        const dateFrom = isValidIsoDateStr(body.dateFrom) ? body.dateFrom.trim() : '';
        const dateTo = isValidIsoDateStr(body.dateTo) ? body.dateTo.trim() : dateFrom;
        if (!dateFrom || !dateTo) {
          res.status(400).json({
            ok: false,
            error: { code: 'MISSING_DATE_RANGE', message: 'Valid ISO dateFrom and dateTo are required.' },
          });
          return;
        }

        const resM =
          mode === 'MNDWI' || mode === 'NDBI' || mode === 'NDMI' || mode === 'SCL_MASK' ? 20 : 10;
        const dims = computeTargetRasterDimensions(aoi, resM, 384);

        const tiffBytes = await client.fetchSentinel2MultiBandGeoTiff({
          bbox: aoi.bbox,
          geometry: aoi.geometry as unknown as Record<string, unknown>,
          dateFrom,
          dateTo,
          width: dims.width,
          height: dims.height,
          mosaickingOrder: body.mosaickingOrder === 'mostRecent' ? 'mostRecent' : 'leastCC',
        });

        const decoded = decodeGeoTiff(tiffBytes);
        const grid = buildValidatedPixelGrid(decoded, aoi, body.cloudMaskPolicy);
        const pngBytes = renderProductPng(grid, mode);

        res.json({
          ok: true,
          mode,
          aoi,
          effectiveResolutionM: resM,
          cloudMask: grid.coverage,
          width: grid.width,
          height: grid.height,
          mimeType: 'image/png',
          imageBase64: pngBytes.toString('base64'),
          attribution: COPERNICUS_ATTRIBUTION,
        });
      } catch (err) {
        handleUpstreamError(res, err);
      }
    },
  );

  /* ------------------------------------------------------------------------
     5. Single-Period Spectral Indices & Surface Cover Analysis
     ------------------------------------------------------------------------ */
  const executeSinglePeriodAnalysis = async (params: {
    body: Record<string, unknown>;
    ownerUid: string;
    ownerDisplay: string;
    aoi: NormalizedAoi;
  }) => {
    const { body, ownerUid, ownerDisplay, aoi } = params;
    const dateFrom = isValidIsoDateStr(body.dateFrom) ? body.dateFrom.trim() : '';
    const dateTo = isValidIsoDateStr(body.dateTo) ? body.dateTo.trim() : dateFrom;
    if (!dateFrom || !dateTo || Date.parse(dateFrom) > Date.parse(dateTo)) {
      throw new Error('Provide a valid dateFrom and dateTo where dateFrom <= dateTo.');
    }

    const rawIndices = Array.isArray(body.indices) ? body.indices : ['NDVI', 'NDWI', 'MNDWI', 'NDBI', 'NDMI'];
    const requestedIndices = rawIndices
      .map((x) => String(x).toUpperCase() as SpectralIndexType)
      .filter((x) => VALID_INDICES.has(x));
    if (requestedIndices.length === 0) {
      throw new Error('Specify at least one valid index from NDVI, NDWI, MNDWI, NDBI, NDMI.');
    }

    const strategy: CompositeStrategy =
      body.compositeStrategy === 'MEDIAN' || body.compositeStrategy === 'LEAST_CLOUDY'
        ? body.compositeStrategy
        : 'SINGLE_SCENE';

    const dims = computeTargetRasterDimensions(
      aoi,
      requestedIndices.some((i) => SPECTRAL_INDEX_SPECS[i].effectiveResolutionM === 20) ? 20 : 10,
      384,
    );

    const windows = buildCompositeDateWindows(dateFrom, dateTo, strategy);
    const stacks = [];
    for (const w of windows) {
      const tiffBytes = await client.fetchSentinel2MultiBandGeoTiff({
        bbox: aoi.bbox,
        geometry: aoi.geometry as unknown as Record<string, unknown>,
        dateFrom: w.from,
        dateTo: w.to,
        width: dims.width,
        height: dims.height,
        mosaickingOrder: strategy === 'LEAST_CLOUDY' ? 'leastCC' : 'mostRecent',
      });
      stacks.push(decodeGeoTiff(tiffBytes));
    }

    const mergedRaster = aggregateMultiBandRasters(stacks, aoi, strategy, body.cloudMaskPolicy as any);
    const analysisId = `sat-${crypto.randomUUID().slice(0, 12)}`;
    const targetSceneId = typeof body.sceneId === 'string' && body.sceneId.trim() ? body.sceneId.trim() : null;

    const { analysis, pngBuffers, indexGeoTiffBuffer } = runSinglePeriodSpectralAnalysis({
      analysisId,
      raster: mergedRaster,
      aoi,
      dateFrom: dateFrom.slice(0, 10),
      dateTo: dateTo.slice(0, 10),
      targetSceneId,
      compositeStrategy: strategy,
      requestedIndices,
      cloudMaskPolicy: body.cloudMaskPolicy as any,
    });

    const saveResult = body.save !== false;
    let savedRecord = null;
    if (saveResult) {
      const title =
        typeof body.title === 'string' && body.title.trim()
          ? body.title.trim().slice(0, 160)
          : `${aoi.label} · ${requestedIndices.join('/')} (${dateFrom.slice(0, 10)})`;

      savedRecord = repo.saveAnalysisRun({
        id: analysisId,
        ownerUid,
        ownerDisplay,
        analysisType: 'SINGLE_INDEX',
        title,
        aoiLabel: aoi.label,
        aoiGeoJson: aoi.geometry,
        bbox: aoi.bbox,
        crsEpsg: aoi.utmEpsg,
        areaKm2: aoi.geodesicAreaKm2,
        status: analysis.runStatus,
        availabilityStatus: analysis.processingStatus,
        sceneIds: targetSceneId ? [targetSceneId] : [],
        parameters: {
          dateFrom: analysis.dateFrom,
          dateTo: analysis.dateTo,
          compositeStrategy: strategy,
          requestedIndices,
        },
        summary: {
          cloudMask: analysis.cloudMask,
          indices: analysis.indices,
          surfaceCoverProxies: analysis.surfaceCoverProxies,
          effectiveResolutionM: analysis.effectiveResolutionM,
          waterQualityDisclaimer: analysis.waterQualityDisclaimer,
        },
        limitations: analysis.limitations,
        isSaved: true,
        isRestricted: Boolean(body.isRestricted),
      });

      const artifacts = [];
      for (const [mode, buf] of Object.entries(pngBuffers)) {
        if (!buf) continue;
        artifacts.push(
          repo.storeArtifact({
            analysisRunId: analysisId,
            kind: 'PNG',
            label: `${mode} Visualization PNG`,
            fileName: `${analysisId}-${mode.toLowerCase()}.png`,
            mimeType: 'image/png',
            bytes: buf,
            bbox: aoi.bbox,
          }),
        );
      }
      artifacts.push(
        repo.storeArtifact({
          analysisRunId: analysisId,
          kind: 'GEOTIFF',
          label: 'Spectral Indices Stack GeoTIFF (FLOAT32)',
          fileName: `${analysisId}-indices.tif`,
          mimeType: 'image/tiff',
          bytes: indexGeoTiffBuffer,
          bbox: aoi.bbox,
        }),
      );
      artifacts.push(
        repo.storeArtifact({
          analysisRunId: analysisId,
          kind: 'CSV',
          label: 'Spectral & Surface Cover Summary CSV',
          fileName: `${analysisId}-summary.csv`,
          mimeType: 'text/csv; charset=utf-8',
          bytes: Buffer.from(buildSingleAnalysisCsv(analysis), 'utf8'),
          bbox: null,
        }),
      );
      artifacts.push(
        repo.storeArtifact({
          analysisRunId: analysisId,
          kind: 'JSON',
          label: 'Full Scientific Analysis Metadata JSON',
          fileName: `${analysisId}-metadata.json`,
          mimeType: 'application/json',
          bytes: Buffer.from(JSON.stringify(analysis, null, 2), 'utf8'),
          bbox: null,
        }),
      );
      analysis.artifacts = artifacts;
      savedRecord = repo.getAnalysisRun(analysisId);

      db.appendAuditEvent({
        id: `aud-${crypto.randomUUID().slice(0, 10)}`,
        actorUid: ownerUid,
        actorDisplay: ownerDisplay,
        action: 'SATELLITE_INDEX_ANALYSIS_RUN',
        targetType: 'satellite_analysis',
        targetId: analysisId,
        reason: `Computed ${requestedIndices.join(', ')} (${analysis.runStatus}) over ${aoi.geodesicAreaKm2} km2`,
        metadata: {
          utmEpsg: aoi.utmEpsg,
          validCoveragePct: analysis.cloudMask.validCoveragePercent,
          compositeStrategy: strategy,
        },
        createdAt: new Date().toISOString(),
      });
    }

    const previewImagesBase64: Record<string, string> = {};
    for (const [mode, buf] of Object.entries(pngBuffers)) {
      if (buf) previewImagesBase64[mode] = buf.toString('base64');
    }

    return { analysis, savedRecord, previewImagesBase64 };
  };

  router.post(
    '/indices/analyze',
    auth.authenticate,
    auth.requireVerifiedEmail,
    auth.requireRoles(['researcher', 'reviewer', 'admin']),
    async (req: Request, res: Response) => {
      try {
        const body = (req.body ?? {}) as Record<string, unknown>;
        const aoi = normalizeAndValidateAoi({
          bbox: Array.isArray(body.bbox) ? (body.bbox as [number, number, number, number]) : undefined,
          aoiGeoJson: body.aoiGeoJson,
          label: typeof body.aoiLabel === 'string' ? body.aoiLabel : undefined,
        });
        const p = req.principal!;
        const out = await executeSinglePeriodAnalysis({
          body,
          ownerUid: p.uid,
          ownerDisplay: p.displayName,
          aoi,
        });
        res.status(201).json({
          ok: true,
          analysis: out.analysis,
          savedRecord: out.savedRecord,
          previewImagesBase64: out.previewImagesBase64,
        });
      } catch (err) {
        handleUpstreamError(res, err);
      }
    },
  );

  /* ------------------------------------------------------------------------
     6. Two-Period Temporal Land-Cover & Water-Extent Change Detection
     ------------------------------------------------------------------------ */
  const executeTemporalChange = async (params: {
    body: Record<string, unknown>;
    ownerUid: string;
    ownerDisplay: string;
    aoi: NormalizedAoi;
  }) => {
    const { body, ownerUid, ownerDisplay, aoi } = params;
    const ref = (body.referencePeriod ?? {}) as Record<string, unknown>;
    const comp = (body.comparisonPeriod ?? {}) as Record<string, unknown>;

    if (
      !isValidIsoDateStr(ref.dateFrom) ||
      !isValidIsoDateStr(ref.dateTo) ||
      !isValidIsoDateStr(comp.dateFrom) ||
      !isValidIsoDateStr(comp.dateTo)
    ) {
      throw new Error('Both referencePeriod and comparisonPeriod require valid ISO dateFrom and dateTo.');
    }

    const refStrategy: CompositeStrategy =
      ref.compositeStrategy === 'MEDIAN' || ref.compositeStrategy === 'LEAST_CLOUDY'
        ? ref.compositeStrategy
        : 'SINGLE_SCENE';
    const compStrategy: CompositeStrategy =
      comp.compositeStrategy === 'MEDIAN' || comp.compositeStrategy === 'LEAST_CLOUDY'
        ? comp.compositeStrategy
        : 'SINGLE_SCENE';

    const dims = computeTargetRasterDimensions(aoi, 20, 384);

    const fetchPeriodRaster = async (period: Record<string, unknown>, strat: CompositeStrategy) => {
      const windows = buildCompositeDateWindows(
        String(period.dateFrom),
        String(period.dateTo),
        strat,
      );
      const stacks = [];
      for (const w of windows) {
        const buf = await client.fetchSentinel2MultiBandGeoTiff({
          bbox: aoi.bbox,
          geometry: aoi.geometry as unknown as Record<string, unknown>,
          dateFrom: w.from,
          dateTo: w.to,
          width: dims.width,
          height: dims.height,
          mosaickingOrder: strat === 'LEAST_CLOUDY' ? 'leastCC' : 'mostRecent',
        });
        stacks.push(decodeGeoTiff(buf));
      }
      return aggregateMultiBandRasters(stacks, aoi, strat, body.cloudMaskPolicy as any);
    };

    const [referenceRaster, comparisonRaster] = await Promise.all([
      fetchPeriodRaster(ref, refStrategy),
      fetchPeriodRaster(comp, compStrategy),
    ]);

    const analysisId = `satchg-${crypto.randomUUID().slice(0, 12)}`;
    const { result, changePngBuffer, deltaGeoTiffBuffer } = runTemporalChangeAnalysis({
      analysisId,
      aoi,
      referenceRaster,
      comparisonRaster,
      referencePeriod: {
        dateFrom: String(ref.dateFrom).slice(0, 10),
        dateTo: String(ref.dateTo).slice(0, 10),
        sceneId: typeof ref.sceneId === 'string' && ref.sceneId.trim() ? ref.sceneId.trim() : null,
        compositeStrategy: refStrategy,
        sunElevationDeg: typeof ref.sunElevationDeg === 'number' ? ref.sunElevationDeg : null,
      },
      comparisonPeriod: {
        dateFrom: String(comp.dateFrom).slice(0, 10),
        dateTo: String(comp.dateTo).slice(0, 10),
        sceneId: typeof comp.sceneId === 'string' && comp.sceneId.trim() ? comp.sceneId.trim() : null,
        compositeStrategy: compStrategy,
        sunElevationDeg: typeof comp.sunElevationDeg === 'number' ? comp.sunElevationDeg : null,
      },
      cloudMaskPolicy: body.cloudMaskPolicy as any,
      thresholds: body.thresholds as any,
    });

    const refGrid = buildValidatedPixelGrid(referenceRaster, aoi, body.cloudMaskPolicy as any);
    const compGrid = buildValidatedPixelGrid(comparisonRaster, aoi, body.cloudMaskPolicy as any);
    const refTruePng = renderProductPng(refGrid, 'TRUE_COLOR');
    const compTruePng = renderProductPng(compGrid, 'TRUE_COLOR');

    const saveResult = body.save !== false;
    let savedRecord = null;
    if (saveResult) {
      const title =
        typeof body.title === 'string' && body.title.trim()
          ? body.title.trim().slice(0, 160)
          : `${aoi.label} · Change ${result.referencePeriod.dateFrom} → ${result.comparisonPeriod.dateFrom}`;

      const sceneIds = [result.referencePeriod.sceneId, result.comparisonPeriod.sceneId].filter(
        (x): x is string => Boolean(x),
      );

      repo.saveAnalysisRun({
        id: analysisId,
        ownerUid,
        ownerDisplay,
        analysisType: 'TEMPORAL_CHANGE',
        title,
        aoiLabel: aoi.label,
        aoiGeoJson: aoi.geometry,
        bbox: aoi.bbox,
        crsEpsg: aoi.utmEpsg,
        areaKm2: aoi.geodesicAreaKm2,
        status: result.runStatus,
        availabilityStatus: result.processingStatus,
        sceneIds,
        parameters: {
          referencePeriod: result.referencePeriod,
          comparisonPeriod: result.comparisonPeriod,
          thresholdsUsed: result.thresholdsUsed,
        },
        summary: {
          daysBetweenMidpoints: result.daysBetweenMidpoints,
          effectiveResolutionM: result.effectiveResolutionM,
          pairedValidPixels: result.pairedValidPixels,
          maskedEitherPeriodPixels: result.maskedEitherPeriodPixels,
          pairedValidCoveragePercent: result.pairedValidCoveragePercent,
          indexDeltas: result.indexDeltas,
          referencePeriod: result.referencePeriod,
          comparisonPeriod: result.comparisonPeriod,
        },
        limitations: result.confoundersAndLimitations,
        isSaved: true,
        isRestricted: Boolean(body.isRestricted),
        changeResults: result.changeCategories,
      });

      const artifacts = [
        repo.storeArtifact({
          analysisRunId: analysisId,
          kind: 'PNG',
          label: 'Temporal Change Classification Map PNG',
          fileName: `${analysisId}-change-map.png`,
          mimeType: 'image/png',
          bytes: changePngBuffer,
          bbox: aoi.bbox,
        }),
        repo.storeArtifact({
          analysisRunId: analysisId,
          kind: 'PNG',
          label: 'Reference Period True-Color PNG',
          fileName: `${analysisId}-period-a-true.png`,
          mimeType: 'image/png',
          bytes: refTruePng,
          bbox: aoi.bbox,
        }),
        repo.storeArtifact({
          analysisRunId: analysisId,
          kind: 'PNG',
          label: 'Comparison Period True-Color PNG',
          fileName: `${analysisId}-period-b-true.png`,
          mimeType: 'image/png',
          bytes: compTruePng,
          bbox: aoi.bbox,
        }),
        repo.storeArtifact({
          analysisRunId: analysisId,
          kind: 'GEOTIFF',
          label: 'Delta Stack GeoTIFF (ΔNDVI, ΔWater, ΔNDBI, ValidMask)',
          fileName: `${analysisId}-deltas.tif`,
          mimeType: 'image/tiff',
          bytes: deltaGeoTiffBuffer,
          bbox: aoi.bbox,
        }),
        repo.storeArtifact({
          analysisRunId: analysisId,
          kind: 'CSV',
          label: 'Projected Area Change Summary CSV',
          fileName: `${analysisId}-change-summary.csv`,
          mimeType: 'text/csv; charset=utf-8',
          bytes: Buffer.from(buildTemporalChangeCsv(result), 'utf8'),
          bbox: null,
        }),
        repo.storeArtifact({
          analysisRunId: analysisId,
          kind: 'GEOJSON',
          label: 'Change Analysis AOI & Statistics GeoJSON',
          fileName: `${analysisId}-change.geojson`,
          mimeType: 'application/geo+json',
          bytes: Buffer.from(JSON.stringify(buildTemporalChangeGeoJson(result), null, 2), 'utf8'),
          bbox: aoi.bbox,
        }),
        repo.storeArtifact({
          analysisRunId: analysisId,
          kind: 'JSON',
          label: 'Full Temporal Change Report JSON',
          fileName: `${analysisId}-change.json`,
          mimeType: 'application/json',
          bytes: Buffer.from(JSON.stringify(result, null, 2), 'utf8'),
          bbox: null,
        }),
      ];
      result.artifacts = artifacts;
      savedRecord = repo.getAnalysisRun(analysisId);

      db.appendAuditEvent({
        id: `aud-${crypto.randomUUID().slice(0, 10)}`,
        actorUid: ownerUid,
        actorDisplay: ownerDisplay,
        action: 'SATELLITE_TEMPORAL_CHANGE_RUN',
        targetType: 'satellite_analysis',
        targetId: analysisId,
        reason: `Temporal change analysis (${result.referencePeriod.dateFrom} -> ${result.comparisonPeriod.dateFrom})`,
        metadata: {
          pairedValidCoveragePercent: result.pairedValidCoveragePercent,
          utmEpsg: aoi.utmEpsg,
        },
        createdAt: new Date().toISOString(),
      });
    }

    return {
      result,
      savedRecord,
      imagesBase64: {
        CHANGE_MAP: changePngBuffer.toString('base64'),
        PERIOD_A_TRUE_COLOR: refTruePng.toString('base64'),
        PERIOD_B_TRUE_COLOR: compTruePng.toString('base64'),
      },
    };
  };

  router.post(
    '/change/analyze',
    auth.authenticate,
    auth.requireVerifiedEmail,
    auth.requireRoles(['researcher', 'reviewer', 'admin']),
    async (req: Request, res: Response) => {
      try {
        const body = (req.body ?? {}) as Record<string, unknown>;
        const aoi = normalizeAndValidateAoi({
          bbox: Array.isArray(body.bbox) ? (body.bbox as [number, number, number, number]) : undefined,
          aoiGeoJson: body.aoiGeoJson,
          label: typeof body.aoiLabel === 'string' ? body.aoiLabel : undefined,
        });
        const p = req.principal!;
        const out = await executeTemporalChange({
          body,
          ownerUid: p.uid,
          ownerDisplay: p.displayName,
          aoi,
        });
        res.status(201).json({
          ok: true,
          changeResult: out.result,
          savedRecord: out.savedRecord,
          imagesBase64: out.imagesBase64,
        });
      } catch (err) {
        handleUpstreamError(res, err);
      }
    },
  );

  /* ------------------------------------------------------------------------
     7. Async Job Queue for Heavy Processing + Cancellation
     ------------------------------------------------------------------------ */
  router.post(
    '/jobs',
    auth.authenticate,
    auth.requireVerifiedEmail,
    auth.requireRoles(['researcher', 'reviewer', 'admin']),
    async (req: Request, res: Response) => {
      try {
        const body = (req.body ?? {}) as Record<string, unknown>;
        const jobType = body.jobType === 'TEMPORAL_CHANGE' ? 'TEMPORAL_CHANGE' : 'INDEX_ANALYSIS';
        const aoi = normalizeAndValidateAoi({
          bbox: Array.isArray(body.bbox) ? (body.bbox as [number, number, number, number]) : undefined,
          aoiGeoJson: body.aoiGeoJson,
          label: typeof body.aoiLabel === 'string' ? body.aoiLabel : undefined,
        });
        const p = req.principal!;
        const job = repo.createJob({ ownerUid: p.uid, jobType });

        setImmediate(async () => {
          const latest = repo.getJob(job.id);
          if (!latest || latest.status === 'CANCELLED') return;
          repo.updateJob(job.id, { status: 'RUNNING', progressPct: 25 });
          try {
            if (jobType === 'TEMPORAL_CHANGE') {
              const out = await executeTemporalChange({
                body,
                ownerUid: p.uid,
                ownerDisplay: p.displayName,
                aoi,
              });
              repo.updateJob(job.id, {
                status: 'COMPLETED',
                progressPct: 100,
                analysisRunId: out.result.analysisId,
              });
            } else {
              const out = await executeSinglePeriodAnalysis({
                body,
                ownerUid: p.uid,
                ownerDisplay: p.displayName,
                aoi,
              });
              repo.updateJob(job.id, {
                status: 'COMPLETED',
                progressPct: 100,
                analysisRunId: out.analysis.analysisId,
              });
            }
          } catch (err) {
            repo.updateJob(job.id, {
              status: 'FAILED',
              progressPct: 100,
              error: {
                code: err instanceof CopernicusUpstreamError ? err.code : 'JOB_FAILED',
                message: err instanceof Error ? err.message : 'Async satellite job failed.',
              },
            });
          }
        });

        res.status(202).json({ ok: true, job });
      } catch (err) {
        handleUpstreamError(res, err);
      }
    },
  );

  router.get('/jobs/:jobId', auth.authenticate, (req: Request, res: Response) => {
    const job = repo.getJob(req.params.jobId);
    if (!job) {
      res.status(404).json({ ok: false, error: { code: 'JOB_NOT_FOUND', message: 'Job not found.' } });
      return;
    }
    const isPrivileged = hasAnyRole(req.principal!.roles, ['admin', 'researcher']);
    if (job.ownerUid !== req.principal!.uid && !isPrivileged) {
      res.status(403).json({ ok: false, error: { code: 'FORBIDDEN', message: 'Access denied for this job.' } });
      return;
    }
    res.json({ ok: true, job });
  });

  router.post('/jobs/:jobId/cancel', auth.authenticate, (req: Request, res: Response) => {
    const job = repo.getJob(req.params.jobId);
    if (!job) {
      res.status(404).json({ ok: false, error: { code: 'JOB_NOT_FOUND', message: 'Job not found.' } });
      return;
    }
    if (job.ownerUid !== req.principal!.uid && !hasAnyRole(req.principal!.roles, ['admin'])) {
      res.status(403).json({ ok: false, error: { code: 'FORBIDDEN', message: 'Only owner or admin can cancel job.' } });
      return;
    }
    const updated = repo.updateJob(job.id, { status: 'CANCELLED', progressPct: job.progressPct });
    res.json({ ok: true, job: updated });
  });

  /* ------------------------------------------------------------------------
     8. Saved Analyses CRUD & Export Artifacts
     ------------------------------------------------------------------------ */
  router.get('/analyses', async (req: Request, res: Response) => {
    const viewer = await resolveOptionalViewer(req);
    const isPrivileged = viewer ? hasAnyRole(viewer.roles, ['admin', 'researcher', 'reviewer']) : false;
    const savedOnly = req.query.savedOnly === 'true';
    const limit = req.query.limit ? Number(req.query.limit) : 50;
    const analyses = repo.listAnalysisRuns({
      viewerUid: viewer?.uid ?? null,
      isPrivileged,
      savedOnly,
      limit,
    });
    res.json({ ok: true, analyses });
  });

  router.get('/analyses/:analysisId', async (req: Request, res: Response) => {
    const rec = repo.getAnalysisRun(req.params.analysisId);
    if (!rec) {
      res.status(404).json({ ok: false, error: { code: 'ANALYSIS_NOT_FOUND', message: 'Saved analysis not found.' } });
      return;
    }
    if (rec.isRestricted) {
      const viewer = await resolveOptionalViewer(req);
      const allowed =
        viewer && (rec.ownerUid === viewer.uid || hasAnyRole(viewer.roles, ['admin', 'researcher']));
      if (!allowed) {
        res.status(403).json({ ok: false, error: { code: 'FORBIDDEN', message: 'Restricted satellite analysis.' } });
        return;
      }
    }
    res.json({ ok: true, analysis: rec });
  });

  router.delete(
    '/analyses/:analysisId',
    auth.authenticate,
    auth.requireVerifiedEmail,
    auth.requireRoles(['researcher', 'reviewer', 'admin']),
    (req: Request, res: Response) => {
      const rec = repo.getAnalysisRun(req.params.analysisId);
      if (!rec) {
        res.status(404).json({ ok: false, error: { code: 'ANALYSIS_NOT_FOUND', message: 'Saved analysis not found.' } });
        return;
      }
      const isAdmin = hasAnyRole(req.principal!.roles, ['admin']);
      if (rec.ownerUid !== req.principal!.uid && !isAdmin) {
        res.status(403).json({
          ok: false,
          error: { code: 'FORBIDDEN', message: 'Only the analysis owner or an admin can delete this analysis.' },
        });
        return;
      }
      repo.deleteAnalysisRun(rec.id);
      db.appendAuditEvent({
        id: `aud-${crypto.randomUUID().slice(0, 10)}`,
        actorUid: req.principal!.uid,
        actorDisplay: req.principal!.displayName,
        action: 'SATELLITE_ANALYSIS_DELETED',
        targetType: 'satellite_analysis',
        targetId: rec.id,
        reason: `Deleted satellite analysis "${rec.title}" and artifacts`,
        metadata: { areaKm2: rec.areaKm2 },
        createdAt: new Date().toISOString(),
      });
      res.json({ ok: true, deletedId: rec.id });
    },
  );

  router.get('/analyses/:analysisId/artifacts/:artifactId', async (req: Request, res: Response) => {
    const rec = repo.getAnalysisRun(req.params.analysisId);
    if (!rec) {
      res.status(404).json({ ok: false, error: { code: 'ANALYSIS_NOT_FOUND', message: 'Analysis not found.' } });
      return;
    }
    if (rec.isRestricted) {
      const viewer = await resolveOptionalViewer(req);
      const allowed =
        viewer && (rec.ownerUid === viewer.uid || hasAnyRole(viewer.roles, ['admin', 'researcher']));
      if (!allowed) {
        res.status(403).json({ ok: false, error: { code: 'FORBIDDEN', message: 'Restricted artifact.' } });
        return;
      }
    }
    const found = repo.getArtifactBytes(req.params.analysisId, req.params.artifactId);
    if (!found) {
      res.status(404).json({ ok: false, error: { code: 'ARTIFACT_NOT_FOUND', message: 'Artifact not found.' } });
      return;
    }
    const safeName = found.meta.fileName.replace(/["\\\r\n]/g, '_');
    res.setHeader('Content-Type', found.meta.mimeType);
    res.setHeader('Content-Disposition', `attachment; filename="${safeName}"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('ETag', `"${found.meta.sha256}"`);
    res.send(found.bytes);
  });

  return router;
}
