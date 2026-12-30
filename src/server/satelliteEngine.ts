import crypto from 'node:crypto';
import { CopernicusClient, CopernicusUpstreamError, COPERNICUS_ATTRIBUTION } from './satellite/copernicusClient';
import { computeTargetRasterDimensions, decodeGeoTiff, normalizeAndValidateAoi } from './satellite/rasterGeoUtils';
import { runSinglePeriodSpectralAnalysis, SPECTRAL_INDEX_SPECS } from './satellite/spectralEngine';

export interface SatelliteAnalysisRequest {
  sceneId?: string;
  bbox?: [number, number, number, number]; // [minLon, minLat, maxLon, maxLat]
  date?: string;
  indexType?: 'NDWI' | 'MNDWI' | 'NDVI' | 'NDBI' | 'NDMI';
}

export interface SatelliteAnalysisResult {
  ok: boolean;
  status: 'LIVE_CONNECTED' | 'CONFIGURATION_REQUIRED' | 'AUTHENTICATION_FAILED' | 'UNAVAILABLE';
  sceneId: string | null;
  date: string;
  indexType: 'NDWI' | 'MNDWI' | 'NDVI' | 'NDBI' | 'NDMI';
  meanIndexValue: number | null;
  cloudCoverPercent: number | null;
  spatialResolutionM: number;
  bandsUsed: string[];
  algorithm: string;
  attribution: string;
  message: string;
  limitations: string[];
}

export function analyzeSatelliteScene(req: SatelliteAnalysisRequest): SatelliteAnalysisResult {
  const indexType =
    req.indexType && req.indexType in SPECTRAL_INDEX_SPECS ? req.indexType : 'NDWI';
  const spec = SPECTRAL_INDEX_SPECS[indexType];
  const date = req.date?.trim() || new Date().toISOString().split('T')[0];
  const client = new CopernicusClient();
  const { isConfigured } = client.getCredentials();

  if (!isConfigured) {
    return {
      ok: false,
      status: 'CONFIGURATION_REQUIRED',
      sceneId: req.sceneId?.trim() || null,
      date,
      indexType,
      meanIndexValue: null,
      cloudCoverPercent: null,
      spatialResolutionM: spec.effectiveResolutionM,
      bandsUsed: spec.bands,
      algorithm: `${spec.formula} [${spec.citation}]`,
      attribution: COPERNICUS_ATTRIBUTION,
      message:
        'Copernicus Data Space Processing API credentials (COPERNICUS_CLIENT_ID, COPERNICUS_CLIENT_SECRET) are not configured. Pixel-level spectral analysis cannot run.',
      limitations: [
        'Requires live Copernicus OAuth2 bearer token to retrieve Sentinel-2 L2A multi-band surface reflectance GeoTIFFs.',
        `Selected index ${indexType} operates at ${spec.effectiveResolutionM}m effective resolution.`,
        'Optical satellite indices estimate surface-water extent or vegetation cover only; never chemical water pollution.',
      ],
    };
  }

  return {
    ok: false,
    status: 'UNAVAILABLE',
    sceneId: req.sceneId?.trim() || null,
    date,
    indexType,
    meanIndexValue: null,
    cloudCoverPercent: null,
    spatialResolutionM: spec.effectiveResolutionM,
    bandsUsed: spec.bands,
    algorithm: `${spec.formula} [${spec.citation}]`,
    attribution: COPERNICUS_ATTRIBUTION,
    message:
      'Use async Copernicus processing endpoint (/api/v1/monitoring/satellite/indices/analyze) for authenticated GeoTIFF retrieval.',
    limitations: [
      'Synchronous analysis refuses fabricated placeholders; raster retrieval requires an active AOI and async fetch.',
    ],
  };
}

export async function analyzeSatelliteSceneAsync(
  req: SatelliteAnalysisRequest,
  client = new CopernicusClient(),
): Promise<SatelliteAnalysisResult> {
  const indexType =
    req.indexType && req.indexType in SPECTRAL_INDEX_SPECS ? req.indexType : 'NDWI';
  const spec = SPECTRAL_INDEX_SPECS[indexType];
  const date = req.date?.trim() || new Date().toISOString().split('T')[0];

  if (!client.getCredentials().isConfigured) {
    return analyzeSatelliteScene(req);
  }

  if (!Array.isArray(req.bbox) || req.bbox.length !== 4) {
    return {
      ok: false,
      status: 'UNAVAILABLE',
      sceneId: req.sceneId?.trim() || null,
      date,
      indexType,
      meanIndexValue: null,
      cloudCoverPercent: null,
      spatialResolutionM: spec.effectiveResolutionM,
      bandsUsed: spec.bands,
      algorithm: `${spec.formula} [${spec.citation}]`,
      attribution: COPERNICUS_ATTRIBUTION,
      message: 'A valid WGS84 AOI bbox [minLon, minLat, maxLon, maxLat] is required for Sentinel-2 processing.',
      limitations: [],
    };
  }

  try {
    const aoi = normalizeAndValidateAoi({ bbox: req.bbox });
    const dims = computeTargetRasterDimensions(aoi, spec.effectiveResolutionM, 256);
    const dateFrom = `${date.slice(0, 10)}T00:00:00Z`;
    const dateTo = `${date.slice(0, 10)}T23:59:59Z`;

    const tiffBuf = await client.fetchSentinel2MultiBandGeoTiff({
      bbox: aoi.bbox,
      geometry: aoi.geometry as unknown as Record<string, unknown>,
      dateFrom,
      dateTo,
      width: dims.width,
      height: dims.height,
    });
    const decoded = decodeGeoTiff(tiffBuf);
    const { analysis } = runSinglePeriodSpectralAnalysis({
      analysisId: `sat-quick-${crypto.randomUUID().slice(0, 8)}`,
      raster: decoded,
      aoi,
      dateFrom: date.slice(0, 10),
      dateTo: date.slice(0, 10),
      targetSceneId: req.sceneId?.trim() || null,
      compositeStrategy: 'SINGLE_SCENE',
      requestedIndices: [indexType],
    });

    const stat = analysis.indices[0];
    return {
      ok: analysis.runStatus === 'COMPLETED',
      status: 'LIVE_CONNECTED',
      sceneId: analysis.targetSceneId,
      date: date.slice(0, 10),
      indexType,
      meanIndexValue: stat?.mean ?? null,
      cloudCoverPercent: analysis.cloudMask.aoiCloudShadowPercent,
      spatialResolutionM: spec.effectiveResolutionM,
      bandsUsed: spec.bands,
      algorithm: `${spec.formula} [${spec.citation}]`,
      attribution: COPERNICUS_ATTRIBUTION,
      message:
        analysis.runStatus === 'INSUFFICIENT_CLEAR_OBSERVATIONS'
          ? `Insufficient clear pixels (${analysis.cloudMask.validCoveragePercent}%) after SCL cloud/shadow masking.`
          : `Computed genuine Sentinel-2 L2A ${indexType} (${stat?.validPixelCount ?? 0} clear pixels).`,
      limitations: analysis.limitations,
    };
  } catch (err) {
    const code =
      err instanceof CopernicusUpstreamError && err.code === 'AUTHENTICATION_FAILED'
        ? 'AUTHENTICATION_FAILED'
        : err instanceof CopernicusUpstreamError && err.code === 'CONFIGURATION_REQUIRED'
          ? 'CONFIGURATION_REQUIRED'
          : 'UNAVAILABLE';
    return {
      ok: false,
      status: code,
      sceneId: req.sceneId?.trim() || null,
      date,
      indexType,
      meanIndexValue: null,
      cloudCoverPercent: null,
      spatialResolutionM: spec.effectiveResolutionM,
      bandsUsed: spec.bands,
      algorithm: `${spec.formula} [${spec.citation}]`,
      attribution: COPERNICUS_ATTRIBUTION,
      message: err instanceof Error ? err.message : 'Satellite processing failed.',
      limitations: [],
    };
  }
}
