import { demoAwareFetch } from '../../services/demoTransport';
import { apiRequest, getAuthTokenOrNull } from '../../services/apiClient';
import type {
  CanonicalMeasurementView,
  CanonicalSiteSummary,
  ComparabilityThresholds,
  ComparisonAssessmentRecord,
  ComparisonAuditEventRecord,
  ComparisonDatasetRecord,
  ComparisonGroupRecord,
  ComparisonGroupSiteRecord,
  ComparisonReviewRecord,
} from '../../server/comparison/comparisonTypes';

export interface ComparisonStatusResponse {
  ok: boolean;
  service: string;
  version: string;
  officialRoadmapRef: string;
  notice: string;
  defaults: {
    thresholds: ComparabilityThresholds;
    weights: Record<string, number>;
  };
  dependencies: {
    canonicalSites: { available: boolean; publicCount: number };
    f05Measurements: { available: boolean; total: number; validated: number; rejected: number };
    f04Watersheds: { available: boolean; count: number };
    f04Connectivity: { available: boolean; count: number };
    f07BaciIntegration: { available: boolean; route: string };
    f08EvidenceLedger: { available: boolean; sourceType: string };
  };
}

export interface ComparisonDashboardResponse {
  ok: boolean;
  summary: {
    totalAvailableSites: number;
    sitesWithCoordinates: number;
    totalGroups: number;
    approvedGroupsCount: number;
    candidateSitesCount: number;
    approvedSitesCount: number;
    pendingAssessmentsCount: number;
    approvedDatasetsCount: number;
    baciReadyDatasetsCount: number;
    handedOffCount: number;
    incompleteDatasetsCount: number;
    warningCount: number;
    recentActivity: ComparisonAuditEventRecord[];
  };
  dependencies: {
    f05: { total: number; validated: number; rejected: number };
    f04Watersheds: Array<{ watershedId: string; label: string; areaKm2: number | null; analysisRunId: string }>;
    f04ConnectivityRuns: Array<{ connectivityId: string; analysisRunId: string; status: string; confidenceCategory: string }>;
    interventions: Array<{ id: string; title: string; status: string; f04WatershedId: string | null }>;
  };
}

export interface GroupDetailResponse {
  ok: boolean;
  group: ComparisonGroupRecord;
  sites: ComparisonGroupSiteRecord[];
  currentAssessments: ComparisonAssessmentRecord[];
  assessmentHistoryCount: number;
  datasets: Array<ComparisonDatasetRecord & { includedCount: number; excludedCount: number }>;
  reviews: ComparisonReviewRecord[];
}

export function fetchComparisonStatus() {
  return apiRequest<ComparisonStatusResponse>('/comparison/status');
}

export function fetchComparisonDashboard() {
  return apiRequest<ComparisonDashboardResponse>('/comparison/dashboard', { requireAuth: true });
}

export function listCanonicalSites(params?: {
  search?: string;
  region?: string;
  category?: string;
  watershedId?: string;
  parameter?: string;
}) {
  const qs = new URLSearchParams();
  if (params?.search) qs.set('search', params.search);
  if (params?.region) qs.set('region', params.region);
  if (params?.category && params.category !== 'all') qs.set('category', params.category);
  if (params?.watershedId) qs.set('watershedId', params.watershedId);
  if (params?.parameter) qs.set('parameter', params.parameter);
  const query = qs.toString();
  return apiRequest<{
    ok: boolean;
    sites: CanonicalSiteSummary[];
    total: number;
    missingCoordinatesCount: number;
  }>(`/comparison/sites${query ? `?${query}` : ''}`, { requireAuth: true });
}

export function fetchSiteMeasurements(siteId: string, parameter?: string) {
  const qs = parameter ? `?parameter=${encodeURIComponent(parameter)}` : '';
  return apiRequest<{
    ok: boolean;
    siteId: string;
    count: number;
    measurements: CanonicalMeasurementView[];
  }>(`/comparison/sites/${encodeURIComponent(siteId)}/measurements${qs}`, { requireAuth: true });
}

export function listComparisonGroups() {
  return apiRequest<{
    ok: boolean;
    groups: Array<ComparisonGroupRecord & { siteCount: number; datasetCount: number; latestDatasetStatus: string | null }>;
  }>('/comparison/groups', { requireAuth: true });
}

export function createComparisonGroup(payload: {
  name: string;
  description?: string;
  studyRef?: string;
  objective?: string;
  interventionId?: string | null;
  parameterCode: string;
  canonicalUnit?: string;
  beforeStart: string;
  beforeEnd: string;
  afterStart: string;
  afterEnd: string;
  f04ConnectivityId?: string | null;
  thresholds?: Partial<ComparabilityThresholds>;
}) {
  return apiRequest<{ ok: boolean; group: ComparisonGroupRecord }>('/comparison/groups', {
    method: 'POST',
    requireAuth: true,
    body: payload,
  });
}

export function fetchComparisonGroupDetail(groupId: string) {
  return apiRequest<GroupDetailResponse>(`/comparison/groups/${encodeURIComponent(groupId)}`, { requireAuth: true });
}

export function addSiteToGroup(groupId: string, siteId: string, siteRole: 'TREATMENT' | 'CANDIDATE_COMPARISON', notes = '') {
  return apiRequest<{ ok: boolean; groupSite: ComparisonGroupSiteRecord }>(
    `/comparison/groups/${encodeURIComponent(groupId)}/sites`,
    {
      method: 'POST',
      requireAuth: true,
      body: { siteId, siteRole, notes },
    },
  );
}

export function removeSiteFromGroup(groupId: string, siteId: string) {
  return apiRequest<{ ok: boolean; removedSiteId: string }>(
    `/comparison/groups/${encodeURIComponent(groupId)}/sites/${encodeURIComponent(siteId)}`,
    { method: 'DELETE', requireAuth: true },
  );
}

export function runComparabilityAssessment(groupId: string) {
  return apiRequest<{ ok: boolean; assessments: ComparisonAssessmentRecord[] }>(
    `/comparison/groups/${encodeURIComponent(groupId)}/assess`,
    { method: 'POST', requireAuth: true, body: {} },
  );
}

export function assembleDataset(groupId: string, payload?: { name?: string; excludeWarnings?: boolean; includeSimulated?: boolean }) {
  return apiRequest<{ ok: boolean; dataset: ComparisonDatasetRecord }>(
    `/comparison/groups/${encodeURIComponent(groupId)}/datasets/assemble`,
    { method: 'POST', requireAuth: true, body: payload ?? {} },
  );
}

export function submitDatasetForReview(datasetId: string, reason?: string) {
  return apiRequest<{ ok: boolean; dataset: ComparisonDatasetRecord }>(
    `/comparison/datasets/${encodeURIComponent(datasetId)}/submit`,
    { method: 'POST', requireAuth: true, body: { reason } },
  );
}

export function reviewComparisonDataset(datasetId: string, decision: 'APPROVE' | 'REJECT' | 'REQUEST_CHANGES', reason: string) {
  return apiRequest<{ ok: boolean; dataset: ComparisonDatasetRecord }>(
    `/comparison/datasets/${encodeURIComponent(datasetId)}/review`,
    { method: 'POST', requireAuth: true, body: { decision, reason } },
  );
}

export function handoffDatasetToF07(datasetId: string) {
  return apiRequest<{
    ok: boolean;
    alreadyHandedOff?: boolean;
    f07DatasetId: string;
    recordCount?: number;
    dataset: ComparisonDatasetRecord;
    openBaciUrl: string;
  }>(`/comparison/datasets/${encodeURIComponent(datasetId)}/handoff-f07`, {
    method: 'POST',
    requireAuth: true,
    body: {},
  });
}

export async function exportComparisonDatasetFile(
  datasetId: string,
  version: number,
  format: 'csv' | 'json',
): Promise<{ ok: boolean; sha256?: string; error?: string }> {
  const token = await getAuthTokenOrNull();
  const res = await demoAwareFetch(
    `/api/v1/comparison/datasets/${encodeURIComponent(datasetId)}/export?format=${format}`,
    { headers: token ? { Authorization: `Bearer ${token}` } : {} },
  );
  if (!res.ok) {
    return { ok: false, error: `Export failed (HTTP ${res.status})` };
  }
  const sha256 = res.headers.get('X-Artifact-SHA256') || undefined;
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `ecosphere-f11-${datasetId}-v${version}.${format}`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
  return { ok: true, sha256 };
}
