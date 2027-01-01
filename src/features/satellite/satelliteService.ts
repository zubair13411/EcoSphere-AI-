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

type DrawnPolygonVertex = [number, number]; // [latitude, longitude]

const DRAWN_VERTEX_MIN_DISTANCE_M = 1.5;
const EARTH_MEAN_RADIUS_M = 6_371_008.8;

function drawnVertexDistanceM(a: DrawnPolygonVertex, b: DrawnPolygonVertex): number {
  const toRad = (degrees: number) => (degrees * Math.PI) / 180;
  const dLat = toRad(b[0] - a[0]);
  const dLon = toRad(b[1] - a[1]);
  const lat1 = toRad(a[0]);
  const lat2 = toRad(b[0]);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_MEAN_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

function drawnVertexToLngLat([lat, lon]: DrawnPolygonVertex): [number, number] {
  return [lon, lat];
}

/**
 * Validates the next click before it is added to an in-progress polygon.
 * Duplicate double-click events are ignored; intersections with non-adjacent
 * edges are rejected without discarding the user's existing vertices.
 */
export function validatePolygonVertexAddition(
  vertices: ReadonlyArray<DrawnPolygonVertex>,
  candidate: DrawnPolygonVertex,
): { valid: true; duplicate?: boolean } | { valid: false; message: string } {
  const [lat, lon] = candidate;
  if (
    !Number.isFinite(lat) ||
    !Number.isFinite(lon) ||
    lat < -90 ||
    lat > 90 ||
    lon < -180 ||
    lon > 180
  ) {
    return { valid: false, message: 'That map point is outside valid WGS84 coordinates.' };
  }

  if (vertices.length > 0) {
    const lastDistance = drawnVertexDistanceM(vertices[vertices.length - 1], candidate);
    if (lastDistance < DRAWN_VERTEX_MIN_DISTANCE_M) {
      return { valid: true, duplicate: true };
    }

    if (vertices.slice(0, -1).some((vertex) =>
      drawnVertexDistanceM(vertex, candidate) < DRAWN_VERTEX_MIN_DISTANCE_M,
    )) {
      return {
        valid: false,
        message: 'That point is too close to a previously marked corner. Choose a different point.',
      };
    }
  }

  if (vertices.length >= 3) {
    const newSegment = turf.lineString([
      drawnVertexToLngLat(vertices[vertices.length - 1]),
      drawnVertexToLngLat(candidate),
    ]);

    // The immediately preceding edge shares the new segment's start point;
    // all earlier edges are non-adjacent and must not be crossed.
    for (let i = 0; i < vertices.length - 2; i++) {
      const existingSegment = turf.lineString([
        drawnVertexToLngLat(vertices[i]),
        drawnVertexToLngLat(vertices[i + 1]),
      ]);
      if (turf.lineIntersect(newSegment, existingSegment).features.length > 0) {
        return {
          valid: false,
          message: 'That edge would cross an existing polygon edge. Choose another point.',
        };
      }
    }
  }

  return { valid: true };
}

/**
 * Checks the implicit final edge (last vertex -> first vertex) before the
 * polygon is closed. Keeps the sketch intact so the user can undo and adjust.
 */
export function validatePolygonClosure(
  vertices: ReadonlyArray<DrawnPolygonVertex>,
): { valid: true } | { valid: false; message: string } {
  if (vertices.length < 3) {
    return { valid: false, message: 'Add at least three different corners to define the area.' };
  }

  const closingSegment = turf.lineString([
    drawnVertexToLngLat(vertices[vertices.length - 1]),
    drawnVertexToLngLat(vertices[0]),
  ]);

  // Skip the first and last edges because they share endpoints with the
  // closing segment. Every edge between them must remain disjoint.
  for (let i = 1; i < vertices.length - 2; i++) {
    const existingSegment = turf.lineString([
      drawnVertexToLngLat(vertices[i]),
      drawnVertexToLngLat(vertices[i + 1]),
    ]);
    if (turf.lineIntersect(closingSegment, existingSegment).features.length > 0) {
      return {
        valid: false,
        message: 'The final edge would cross another polygon edge. Undo the last corner and adjust the outline.',
      };
    }
  }

  return { valid: true };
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
