import { demoAwareFetch } from '../../services/demoTransport';
import { apiRequest, getAuthTokenOrNull } from '../../services/apiClient';
import type {
  SoilConditionItem,
  SoilConditionStatus,
  SoilDataOrigin,
  SoilDiscreteSeries,
  SoilImportBatchRecord,
  SoilMoistureBasis,
  SoilParameter,
  SoilParameterDefinition,
  SoilParameterRangeRecord,
  SoilQualityStatus,
  SoilSampleRecord,
  SoilSiteRecord,
} from '../../server/soil/soilTypes';

export interface SoilMetaResponse {
  ok: true;
  moduleNumber: string;
  featureName: string;
  coreParameters: SoilParameterDefinition[];
  nutrientParameters: SoilParameterDefinition[];
  allParameters: Record<SoilParameter, SoilParameterDefinition>;
  copy: {
    emptySites: string;
    singleSampleTrend: string;
    nutrientsUnavailable: string;
    conditionLabels: Record<SoilConditionStatus, string>;
    noCompositeScoreNotice: string;
  };
  allowedAttachmentMimes: string[];
  maxAttachmentBytes: number;
}

export interface SoilSitesListResponse {
  ok: true;
  sites: SoilSiteRecord[];
  regions: string[];
  total: number;
  emptyMessage: string | null;
}

export interface SoilSiteDetailResponse {
  ok: true;
  site: SoilSiteRecord;
  filters: {
    depthCm: number | null;
    method: string | null;
    moistureBasis: SoilMoistureBasis | null;
    fromIso: string | null;
    toIso: string | null;
    parameter: SoilParameter;
  };
  availableDepths: number[];
  availableMethods: string[];
  availableMoistureBases: SoilMoistureBasis[];
  conditionOverview: SoilConditionItem[];
  hasNutrients: boolean;
  nutrientMessage: string | null;
  noCompositeScoreNotice: string;
  chart: {
    parameter: SoilParameter;
    mixedMethodsWarning: boolean;
    series: SoilDiscreteSeries[];
    singleSampleMessage: string | null;
  };
  ranges: SoilParameterRangeRecord[];
  totalSamples: number;
  filteredSampleCount: number;
}

export interface SoilSamplesListResponse {
  ok: true;
  samples: SoilSampleRecord[];
  pagination: { total: number; limit: number; offset: number };
}

export function fetchSoilMeta() {
  return apiRequest<SoilMetaResponse>('/monitoring/soil/meta');
}

export function fetchSoilSites(params?: { region?: string; search?: string }) {
  const qs = new URLSearchParams();
  if (params?.region) qs.set('region', params.region);
  if (params?.search) qs.set('search', params.search);
  const query = qs.toString() ? `?${qs.toString()}` : '';
  return apiRequest<SoilSitesListResponse>(`/monitoring/soil/sites${query}`);
}

export function createSoilSite(payload: {
  name: string;
  region: string;
  description?: string;
  lat: number;
  lng: number;
  precisionM?: number;
  elevationM?: number | null;
  landUse?: string;
  soilTexture?: string;
  privacyMode?: 'public_approximate' | 'restricted_organization';
  linkedDeviceId?: string | null;
}) {
  return apiRequest<{ ok: true; site: SoilSiteRecord }>('/monitoring/soil/sites', {
    method: 'POST',
    body: payload,
    requireAuth: true,
  });
}

export function fetchSoilSiteDetail(
  siteId: string,
  params?: {
    depthCm?: string;
    method?: string;
    moistureBasis?: string;
    fromIso?: string;
    toIso?: string;
    parameter?: SoilParameter;
  },
) {
  const qs = new URLSearchParams();
  if (params?.depthCm) qs.set('depthCm', params.depthCm);
  if (params?.method) qs.set('method', params.method);
  if (params?.moistureBasis) qs.set('moistureBasis', params.moistureBasis);
  if (params?.fromIso) qs.set('fromIso', params.fromIso);
  if (params?.toIso) qs.set('toIso', params.toIso);
  if (params?.parameter) qs.set('parameter', params.parameter);
  const query = qs.toString() ? `?${qs.toString()}` : '';
  return apiRequest<SoilSiteDetailResponse>(`/monitoring/soil/sites/${encodeURIComponent(siteId)}${query}`);
}

export function fetchSoilSamples(
  siteId: string,
  params?: {
    parameter?: string;
    depthCm?: string;
    method?: string;
    moistureBasis?: string;
    qualityStatus?: string;
    fromIso?: string;
    toIso?: string;
    order?: 'asc' | 'desc';
    limit?: number;
    offset?: number;
  },
) {
  const qs = new URLSearchParams();
  if (params?.parameter) qs.set('parameter', params.parameter);
  if (params?.depthCm) qs.set('depthCm', params.depthCm);
  if (params?.method) qs.set('method', params.method);
  if (params?.moistureBasis) qs.set('moistureBasis', params.moistureBasis);
  if (params?.qualityStatus) qs.set('qualityStatus', params.qualityStatus);
  if (params?.fromIso) qs.set('fromIso', params.fromIso);
  if (params?.toIso) qs.set('toIso', params.toIso);
  if (params?.order) qs.set('order', params.order);
  if (params?.limit) qs.set('limit', String(params.limit));
  if (params?.offset !== undefined) qs.set('offset', String(params.offset));
  const query = qs.toString() ? `?${qs.toString()}` : '';
  return apiRequest<SoilSamplesListResponse>(
    `/monitoring/soil/sites/${encodeURIComponent(siteId)}/samples${query}`,
  );
}

export function createSoilSample(
  siteId: string,
  payload: {
    sampledAt: string;
    depthCm: number;
    parameter: SoilParameter;
    value: number;
    unit?: string;
    moistureBasis?: SoilMoistureBasis | null;
    method: string;
    extractMethod?: string;
    instrumentOrLab?: string;
    dataOrigin?: SoilDataOrigin;
    providerName?: string;
    note?: string;
    idempotencyKey?: string;
  },
) {
  return apiRequest<{
    ok: true;
    message: string;
    sample: SoilSampleRecord;
    samples: SoilSampleRecord[];
  }>(`/monitoring/soil/sites/${encodeURIComponent(siteId)}/samples`, {
    method: 'POST',
    body: payload,
    requireAuth: true,
  });
}

export function assessSoilSampleQuality(
  siteId: string,
  sampleId: string,
  payload: { qualityStatus: SoilQualityStatus; qualityFlags: string[] },
) {
  return apiRequest<{ ok: true; sample: SoilSampleRecord }>(
    `/monitoring/soil/sites/${encodeURIComponent(siteId)}/samples/${encodeURIComponent(sampleId)}/quality`,
    {
      method: 'POST',
      body: payload,
      requireAuth: true,
    },
  );
}

export function correctSoilSample(
  siteId: string,
  sampleId: string,
  payload: {
    value: number;
    method?: string;
    note?: string;
  },
) {
  return apiRequest<{ ok: true; sample: SoilSampleRecord; supersededSampleId: string }>(
    `/monitoring/soil/sites/${encodeURIComponent(siteId)}/samples/${encodeURIComponent(sampleId)}/correct`,
    {
      method: 'POST',
      body: payload,
      requireAuth: true,
    },
  );
}

export function uploadSoilSampleAttachment(
  siteId: string,
  sampleId: string,
  payload: { fileName: string; mimeType: string; contentBase64: string },
) {
  return apiRequest<{ ok: true; sample: SoilSampleRecord }>(
    `/monitoring/soil/sites/${encodeURIComponent(siteId)}/samples/${encodeURIComponent(sampleId)}/attachment`,
    {
      method: 'POST',
      body: payload,
      requireAuth: true,
    },
  );
}

export function importSoilCsv(
  siteId: string,
  payload: { providerName: string; fileName: string; csvText: string },
) {
  return apiRequest<{
    ok: boolean;
    batch: SoilImportBatchRecord;
    createdCount: number;
    deduplicatedCount: number;
    errors: Array<{ row: number; message: string }>;
  }>(`/monitoring/soil/sites/${encodeURIComponent(siteId)}/import-csv`, {
    method: 'POST',
    body: payload,
    requireAuth: true,
  });
}

export function fetchSoilImportBatches(siteId: string) {
  return apiRequest<{ ok: true; imports: SoilImportBatchRecord[] }>(
    `/monitoring/soil/sites/${encodeURIComponent(siteId)}/imports`,
  );
}

export function upsertSoilRange(payload: {
  siteId: string | null;
  parameter: SoilParameter;
  unit: string;
  moistureBasis?: SoilMoistureBasis | null;
  depthCm?: number | null;
  minValue: number;
  maxValue: number;
  referenceStandard?: string;
}) {
  return apiRequest<{ ok: true; range: SoilParameterRangeRecord }>('/monitoring/soil/ranges', {
    method: 'POST',
    body: payload,
    requireAuth: true,
  });
}

export function deleteSoilRange(rangeId: string) {
  return apiRequest<{ ok: true; deletedId: string }>(
    `/monitoring/soil/ranges/${encodeURIComponent(rangeId)}`,
    { method: 'DELETE', requireAuth: true },
  );
}

export async function downloadSoilExport(
  siteId: string,
  format: 'csv' | 'json',
  filters?: { depthCm?: string; method?: string },
): Promise<void> {
  const qs = new URLSearchParams({ format });
  if (filters?.depthCm) qs.set('depthCm', filters.depthCm);
  if (filters?.method) qs.set('method', filters.method);
  const token = await getAuthTokenOrNull();
  const headers: Record<string, string> = {};
  if (token) headers.Authorization = `Bearer ${token}`;

  const resp = await demoAwareFetch(
    `/api/v1/monitoring/soil/sites/${encodeURIComponent(siteId)}/export?${qs.toString()}`,
    { headers },
  );
  if (!resp.ok) {
    throw new Error(`Export failed (HTTP ${resp.status}).`);
  }
  const blob = await resp.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${siteId}-soil-samples.${format}`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function mapConditionBadgeTone(
  status: SoilConditionStatus,
): 'success' | 'warning' | 'neutral' {
  switch (status) {
    case 'WITHIN_RANGE':
      return 'success';
    case 'OUTSIDE_RANGE':
      return 'warning';
    case 'NO_RANGE_CONFIGURED':
    case 'NO_DATA':
    default:
      return 'neutral';
  }
}

export function mapQualityBadgeTone(
  status: SoilQualityStatus,
): 'success' | 'warning' | 'error' | 'neutral' {
  switch (status) {
    case 'VALIDATED':
      return 'success';
    case 'SUSPECT':
    case 'POOR':
      return 'warning';
    case 'INVALID':
      return 'error';
    case 'NOT_ASSESSED':
    default:
      return 'neutral';
  }
}

export function formatQualityLabel(status: SoilQualityStatus): string {
  switch (status) {
    case 'NOT_ASSESSED':
      return 'Not assessed';
    case 'VALIDATED':
      return 'Validated';
    case 'SUSPECT':
      return 'Suspect';
    case 'POOR':
      return 'Poor';
    case 'INVALID':
      return 'Invalid';
  }
}
