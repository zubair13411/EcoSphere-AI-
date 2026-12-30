import * as turf from '@turf/turf';
import { apiRequest, type ApiResult } from '../../services/apiClient';
import type {
  AoiPolygonGeometry,
  CompositeStrategy,
  ImageryProductMode,
  NormalizedAoi,
  SatelliteProviderStatusSummary,
  SatelliteSceneRecord,
  SavedSatelliteAnalysisRecord,
  SceneSearchResponse,
  SinglePeriodIndexAnalysis,
  SpectralIndexType,
  TemporalChangeAnalysisResult,
} from '../../server/satellite/satelliteTypes';

export interface AoiPreset {
  id: string;
  label: string;
  region: string;
  description: string;
  bbox: [number, number, number, number];
}

export const AOI_PRESETS: AoiPreset[] = [
  {
    id: 'dhaka-buriganga-turag',
    label: 'Buriganga–Turag Basin (Dhaka)',
    region: 'Bangladesh',
    description: 'Urban river corridor combining open water, monsoon wetlands, and dense industrial/built-up banks.',
    bbox: [90.33, 23.68, 90.44, 23.79],
  },
  {
    id: 'sundarbans-estuary',
    label: 'Sundarbans Mangrove Estuary',
    region: 'Bangladesh',
    description: 'Tidal river network and dense mangrove canopy ideal for MNDWI water channels and NDVI vigor.',
    bbox: [89.45, 21.88, 89.62, 22.02],
  },
  {
    id: 'chalan-beel-wetland',
    label: 'Chalan Beel Seasonal Wetland',
    region: 'Bangladesh',
    description: 'Seasonal floodplain showing strong dry-to-wet monsoon surface-water and agricultural cycles.',
    bbox: [89.18, 24.30, 89.32, 24.44],
  },
  {
    id: 'sacramento-delta',
    label: 'Sacramento–San Joaquin Delta',
    region: 'United States',
    description: 'Channelized estuarine waterways adjacent to irrigated levee agriculture.',
    bbox: [-121.62, 38.02, -121.48, 38.14],
  },
];

export function bboxToPolygonGeometry(bbox: [number, number, number, number]): AoiPolygonGeometry {
  const [minLon, minLat, maxLon, maxLat] = bbox;
  return {
    type: 'Polygon',
    coordinates: [
      [
        [minLon, minLat],
        [maxLon, minLat],
        [maxLon, maxLat],
        [minLon, maxLat],
        [minLon, minLat],
      ],
    ],
  };
}

export function computeClientAoiPreview(
  geometry: AoiPolygonGeometry,
  label: string,
): NormalizedAoi | null {
  try {
    const poly = turf.polygon(geometry.coordinates);
    const kinks = turf.kinks(poly);
    if (kinks.features.length > 0) return null;
    const rawBbox = turf.bbox(poly);
    const bbox: [number, number, number, number] = [
      Number(rawBbox[0].toFixed(6)),
      Number(rawBbox[1].toFixed(6)),
      Number(rawBbox[2].toFixed(6)),
      Number(rawBbox[3].toFixed(6)),
    ];
    const areaM2 = turf.area(poly);
    if (!Number.isFinite(areaM2) || areaM2 <= 0) return null;
    const centroid = turf.centroid(poly).geometry.coordinates;
    const lon = centroid[0];
    const lat = centroid[1];
    const normLon = ((((lon + 180) % 360) + 360) % 360) - 180;
    const zone = Math.min(60, Math.max(1, Math.floor((normLon + 180) / 6) + 1));
    const isNorth = lat >= 0;
    const utmEpsg = (isNorth ? 32600 : 32700) + zone;

    return {
      label: label.trim() || `Custom AOI (${lat.toFixed(4)}, ${lon.toFixed(4)})`,
      bbox,
      geometry,
      centroid: { lat: Number(lat.toFixed(6)), lng: Number(lon.toFixed(6)) },
      geodesicAreaM2: Number(areaM2.toFixed(2)),
      geodesicAreaHa: Number((areaM2 / 10_000).toFixed(4)),
      geodesicAreaKm2: Number((areaM2 / 1_000_000).toFixed(4)),
      utmEpsg,
      utmZoneLabel: `WGS 84 / UTM zone ${zone}${isNorth ? 'N' : 'S'} (EPSG:${utmEpsg})`,
    };
  } catch {
    return null;
  }
}

export async function fetchSatelliteStatus(): Promise<ApiResult<SatelliteProviderStatusSummary>> {
  return apiRequest<SatelliteProviderStatusSummary>('/monitoring/satellite/status');
}

export async function searchSatelliteScenes(params: {
  bbox?: [number, number, number, number];
  aoiGeoJson?: AoiPolygonGeometry;
  aoiLabel?: string;
  dateFrom: string;
  dateTo: string;
  maxCloudCover: number;
  limit?: number;
  paginationToken?: string | null;
}): Promise<ApiResult<SceneSearchResponse & { aoi: NormalizedAoi }>> {
  return apiRequest<SceneSearchResponse & { aoi: NormalizedAoi }>('/monitoring/satellite/scenes/search', {
    method: 'POST',
    body: params,
  });
}

export async function fetchSceneDetail(
  sceneId: string,
): Promise<ApiResult<{ ok: boolean; scene: SatelliteSceneRecord }>> {
  return apiRequest<{ ok: boolean; scene: SatelliteSceneRecord }>(
    `/monitoring/satellite/scenes/${encodeURIComponent(sceneId)}`,
  );
}

export async function renderSatellitePreview(params: {
  bbox: [number, number, number, number];
  aoiGeoJson: AoiPolygonGeometry;
  aoiLabel: string;
  mode: Exclude<ImageryProductMode, 'CHANGE_MAP'>;
  dateFrom: string;
  dateTo: string;
}): Promise<
  ApiResult<{
    ok: boolean;
    mode: ImageryProductMode;
    aoi: NormalizedAoi;
    effectiveResolutionM: number;
    mimeType: string;
    imageBase64: string;
  }>
> {
  return apiRequest('/monitoring/satellite/preview', {
    method: 'POST',
    body: params,
    requireAuth: true,
  });
}

export async function runSpectralIndexAnalysis(params: {
  title?: string;
  bbox: [number, number, number, number];
  aoiGeoJson: AoiPolygonGeometry;
  aoiLabel: string;
  dateFrom: string;
  dateTo: string;
  sceneId?: string | null;
  compositeStrategy: CompositeStrategy;
  indices: SpectralIndexType[];
  cloudMaskPolicy?: {
    excludeDarkAreaPixels?: boolean;
    excludeUnclassifiedPixels?: boolean;
    minValidCoveragePercent?: number;
  };
  save?: boolean;
}): Promise<
  ApiResult<{
    ok: boolean;
    analysis: SinglePeriodIndexAnalysis;
    savedRecord: SavedSatelliteAnalysisRecord | null;
    previewImagesBase64: Record<string, string>;
  }>
> {
  return apiRequest('/monitoring/satellite/indices/analyze', {
    method: 'POST',
    body: params,
    requireAuth: true,
  });
}

export async function runTemporalChangeAnalysisApi(params: {
  title?: string;
  bbox: [number, number, number, number];
  aoiGeoJson: AoiPolygonGeometry;
  aoiLabel: string;
  referencePeriod: {
    dateFrom: string;
    dateTo: string;
    sceneId?: string | null;
    compositeStrategy: CompositeStrategy;
  };
  comparisonPeriod: {
    dateFrom: string;
    dateTo: string;
    sceneId?: string | null;
    compositeStrategy: CompositeStrategy;
  };
  thresholds?: {
    waterIndex?: 'NDWI' | 'MNDWI';
    waterThreshold?: number;
    waterDeltaThreshold?: number;
    vegetationDeltaThreshold?: number;
    builtUpDeltaThreshold?: number;
  };
  cloudMaskPolicy?: {
    excludeDarkAreaPixels?: boolean;
    excludeUnclassifiedPixels?: boolean;
    minValidCoveragePercent?: number;
  };
  save?: boolean;
}): Promise<
  ApiResult<{
    ok: boolean;
    changeResult: TemporalChangeAnalysisResult;
    savedRecord: SavedSatelliteAnalysisRecord | null;
    imagesBase64: {
      CHANGE_MAP: string;
      PERIOD_A_TRUE_COLOR: string;
      PERIOD_B_TRUE_COLOR: string;
    };
  }>
> {
  return apiRequest('/monitoring/satellite/change/analyze', {
    method: 'POST',
    body: params,
    requireAuth: true,
  });
}

export async function listSavedSatelliteAnalyses(): Promise<
  ApiResult<{ ok: boolean; analyses: SavedSatelliteAnalysisRecord[] }>
> {
  return apiRequest('/monitoring/satellite/analyses');
}

export async function deleteSavedSatelliteAnalysis(
  analysisId: string,
): Promise<ApiResult<{ ok: boolean; deletedId: string }>> {
  return apiRequest(`/monitoring/satellite/analyses/${encodeURIComponent(analysisId)}`, {
    method: 'DELETE',
    requireAuth: true,
  });
}
