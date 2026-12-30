import { demoAwareFetch } from '../../services/demoTransport';
import { apiRequest, getAuthTokenOrNull, type ApiResult } from '../../services/apiClient';
import type {
  ConditioningMethod,
  DemDatasetMetadata,
  DemProviderStatus,
  HydrologyAnalysisRunSummary,
  HydrologyJobRecord,
  HydrologyPoint,
  HydrologyRoleQuota,
  HydrologyStudyPreset,
  NormalizedHydrologyAoi,
  SavedHydrologyAnalysisRecord,
} from '../../server/hydrology/hydrologyTypes';
import type { DemSearchGranule } from '../../server/hydrology/demProviders';

export interface HydrologyStatusResponse {
  ok: boolean;
  service: string;
  primaryDemStatus: 'DEM_READY' | 'DEM_UNAVAILABLE';
  engine: {
    name: string;
    version: string;
    runtime: string;
    externalBinariesUsed: string[];
  };
  providers: DemProviderStatus[];
  presets: HydrologyStudyPreset[];
  quotasByRole: Record<'member' | 'researcher' | 'reviewer' | 'admin', HydrologyRoleQuota>;
  scientificDisclaimer: string;
}

export interface DemSearchResponse {
  ok: boolean;
  aoi: NormalizedHydrologyAoi;
  granules: DemSearchGranule[];
  cmrReachable: boolean;
  note: string;
}

export interface OsmWaterwaysResponse {
  ok: boolean;
  featureCollection: GeoJSON.FeatureCollection<
    GeoJSON.LineString,
    { name: string | null; waterway: string; origin: 'MAPPED_OSM_WATERWAY'; osmId: number }
  >;
  attribution: string;
  note: string;
}

export interface IntegrationSitesResponse {
  ok: boolean;
  monitoringSites: Array<{
    id: string;
    label: string;
    lat: number;
    lng: number;
    sourceType: 'MONITORING_SITE';
    category: string;
  }>;
  citizenReports: Array<{
    id: string;
    label: string;
    lat: number;
    lng: number;
    sourceType: 'CITIZEN_REPORT';
    category: string;
  }>;
}

export async function fetchHydrologyStatus(): Promise<ApiResult<HydrologyStatusResponse>> {
  return apiRequest<HydrologyStatusResponse>('/hydrology/status');
}

export async function searchDemGranules(params: {
  bbox: [number, number, number, number];
  label?: string;
  bufferKm?: number;
}): Promise<ApiResult<DemSearchResponse>> {
  return apiRequest<DemSearchResponse>('/hydrology/dem/search', {
    method: 'POST',
    body: params,
  });
}

export async function fetchOsmWaterways(
  bbox: [number, number, number, number],
): Promise<ApiResult<OsmWaterwaysResponse>> {
  return apiRequest<OsmWaterwaysResponse>('/hydrology/reference/osm-waterways', {
    method: 'POST',
    body: { bbox },
  });
}

export async function listDemDatasets(): Promise<ApiResult<{ ok: boolean; datasets: DemDatasetMetadata[] }>> {
  return apiRequest('/hydrology/dem/datasets', { requireAuth: true });
}

export async function uploadDemGeoTiff(params: {
  fileName: string;
  contentBase64: string;
  verticalUnits: 'meters' | 'feet';
  noDataValue?: number;
  bbox?: [number, number, number, number];
}): Promise<ApiResult<{ ok: boolean; metadata: DemDatasetMetadata }>> {
  return apiRequest('/hydrology/dem/upload', {
    method: 'POST',
    body: params,
    requireAuth: true,
  });
}

export interface SubmitHydrologyAnalysisPayload {
  title?: string;
  bbox: [number, number, number, number];
  aoiLabel: string;
  bufferKm: number;
  datasetId?: string;
  conditioningMethod: ConditioningMethod;
  flowAlgorithm: 'D8' | 'D8_WITH_MFD_CHECK';
  streamThresholdKm2: number;
  maxSnapDistanceM: number;
  includeOsmReference: boolean;
  includeElevationCrossCheck: boolean;
  outlet?: HydrologyPoint;
  watershedLabel?: string;
  sourcePoint?: HydrologyPoint;
  targetPoint?: HydrologyPoint;
}

export async function submitHydrologyJob(
  payload: SubmitHydrologyAnalysisPayload,
): Promise<ApiResult<{ ok: boolean; job: HydrologyJobRecord }>> {
  return apiRequest('/hydrology/jobs', {
    method: 'POST',
    body: payload,
    requireAuth: true,
  });
}

export async function pollHydrologyJob(
  jobId: string,
): Promise<ApiResult<{ ok: boolean; job: HydrologyJobRecord }>> {
  return apiRequest(`/hydrology/jobs/${encodeURIComponent(jobId)}`, { requireAuth: true });
}

export async function cancelHydrologyJob(
  jobId: string,
): Promise<ApiResult<{ ok: boolean; job: HydrologyJobRecord }>> {
  return apiRequest(`/hydrology/jobs/${encodeURIComponent(jobId)}/cancel`, {
    method: 'POST',
    requireAuth: true,
  });
}

export async function listHydrologyAnalyses(): Promise<
  ApiResult<{ ok: boolean; analyses: HydrologyAnalysisRunSummary[] }>
> {
  return apiRequest('/hydrology/analyses', { requireAuth: true });
}

export async function getHydrologyAnalysis(
  id: string,
): Promise<ApiResult<{ ok: boolean; analysis: SavedHydrologyAnalysisRecord }>> {
  return apiRequest(`/hydrology/analyses/${encodeURIComponent(id)}`, { requireAuth: true });
}

export async function deleteHydrologyAnalysis(id: string): Promise<ApiResult<{ ok: boolean; deleted: boolean }>> {
  return apiRequest(`/hydrology/analyses/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    requireAuth: true,
  });
}

export async function fetchIntegrationSites(): Promise<ApiResult<IntegrationSitesResponse>> {
  return apiRequest<IntegrationSitesResponse>('/hydrology/integration/sites', { requireAuth: true });
}

export async function fetchAuthenticatedArtifactBlob(downloadUrl: string): Promise<Blob | null> {
  const token = await getAuthTokenOrNull();
  if (!token) return null;
  try {
    const res = await demoAwareFetch(downloadUrl, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) return null;
    return await res.blob();
  } catch {
    return null;
  }
}

export async function triggerArtifactDownload(downloadUrl: string, fileName: string): Promise<boolean> {
  const blob = await fetchAuthenticatedArtifactBlob(downloadUrl);
  if (!blob) return false;
  const objUrl = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = objUrl;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(objUrl), 5000);
  return true;
}

export function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error('Failed to read selected file.'));
    reader.readAsDataURL(file);
  });
}
