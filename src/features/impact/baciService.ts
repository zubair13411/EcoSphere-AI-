import { demoAwareFetch } from '../../services/demoTransport';
import { apiRequest, getAuthTokenOrNull } from '../../services/apiClient';
import type {
  BaciObservationSelectionRecord,
  ImpactAssumptionRecord,
  ImpactEvaluationRecord,
  ImpactEvaluationResultRecord,
  ImpactHistoryEventRecord,
  ImpactObservationDatasetRecord,
  ImpactReportArtifactRecord,
  ImpactSensitivityRunRecord,
  ImpactSiteRecord,
  InterventionRecord,
  SiteAssignmentRecord,
  StudyPeriodInput,
} from '../../server/impact/impactTypes';

export interface BaciStatusResponse {
  ok: boolean;
  service: string;
  version: string;
  disclaimer: string;
  engine: {
    available: boolean;
    engineName?: string;
    engineVersion?: string;
    pythonVersion?: string;
    packages?: Record<string, string | boolean>;
    linearAlgebraBackend?: string;
  };
  dependencies: {
    f05Measurements: { available: boolean; total: number; validated: number; rejected: number };
    f04Watersheds: { available: boolean; count: number };
    f04Connectivity: { available: boolean; count: number };
    f03SatelliteRuns: { available: boolean; count: number };
    f11ComparisonEngine: { available: boolean; note: string };
  };
}

export interface BaciDashboardResponse {
  ok: boolean;
  summary: {
    interventionsCount: number;
    implementedInterventionsCount: number;
    sitesCount: number;
    datasetsCount: number;
    evaluationsCount: number;
    completedEvaluationsCount: number;
    syntheticEvaluationsCount: number;
  };
  dependencies: {
    f05: { total: number; validated: number; rejected: number };
    f04WatershedsCount: number;
    f04ConnectivityCount: number;
    f03RunsCount: number;
  };
}

export interface EvaluationBundleResponse {
  ok: boolean;
  evaluation: ImpactEvaluationRecord;
  intervention: InterventionRecord | null;
  siteAssignments: Array<SiteAssignmentRecord & { site: ImpactSiteRecord | null }>;
  result: ImpactEvaluationResultRecord | null;
  allResults: ImpactEvaluationResultRecord[];
  assumptions: ImpactAssumptionRecord[];
  sensitivityRuns: ImpactSensitivityRunRecord[];
  history: ImpactHistoryEventRecord[];
  artifacts: ImpactReportArtifactRecord[];
  observations: BaciObservationSelectionRecord[];
}

export function fetchBaciStatus() {
  return apiRequest<BaciStatusResponse>('/impact/status');
}

export function fetchBaciDashboard() {
  return apiRequest<BaciDashboardResponse>('/impact/dashboard', { requireAuth: true });
}

export function fetchBaciDependencies() {
  return apiRequest<{
    ok: boolean;
    f04Watersheds: Array<{ watershedId: string; label: string; areaKm2: number | null; analysisRunId: string }>;
    f04ConnectivityRuns: Array<{ connectivityId: string; analysisRunId: string; status: string; confidenceCategory: string }>;
    f03SatelliteRuns: Array<{ analysisRunId: string; createdAt: string; status: string }>;
    f05Summary: { total: number; validated: number; rejected: number };
  }>('/impact/dependencies', { requireAuth: true });
}

export function listInterventions() {
  return apiRequest<{ ok: boolean; interventions: InterventionRecord[] }>('/impact/interventions', { requireAuth: true });
}

export function createIntervention(payload: {
  title: string;
  description?: string;
  interventionType: string;
  status: string;
  locationLabel?: string;
  implementationStartAt?: string;
  implementationEndAt?: string;
  targetParameters?: string[];
  f04WatershedId?: string | null;
  f03AnalysisRunId?: string | null;
}) {
  return apiRequest<{ ok: boolean; intervention: InterventionRecord }>('/impact/interventions', {
    method: 'POST',
    requireAuth: true,
    body: payload,
  });
}

export function listImpactSites() {
  return apiRequest<{ ok: boolean; sites: ImpactSiteRecord[] }>('/impact/sites', { requireAuth: true });
}

export function createImpactSite(payload: {
  siteCode: string;
  name: string;
  roleHint: string;
  lat?: number | null;
  lng?: number | null;
  watershedId?: string | null;
  hydrologicalPosition?: string;
  landCoverSummary?: string;
  notes?: string;
}) {
  return apiRequest<{ ok: boolean; site: ImpactSiteRecord }>('/impact/sites', {
    method: 'POST',
    requireAuth: true,
    body: payload,
  });
}

export function listImpactDatasets() {
  return apiRequest<{ ok: boolean; datasets: Array<Omit<ImpactObservationDatasetRecord, 'records'>> }>(
    '/impact/datasets',
    { requireAuth: true },
  );
}

export function importImpactCsvDataset(payload: {
  name: string;
  parameterCode: string;
  originalUnit: string;
  canonicalUnit?: string;
  csvText: string;
  isSyntheticTestData?: boolean;
}) {
  return apiRequest<{ ok: boolean; dataset: Omit<ImpactObservationDatasetRecord, 'records'> }>(
    '/impact/datasets/import-csv',
    {
      method: 'POST',
      requireAuth: true,
      body: payload,
    },
  );
}

export function listBaciEvaluations() {
  return apiRequest<{
    ok: boolean;
    evaluations: Array<ImpactEvaluationRecord & { latestResult: ImpactEvaluationResultRecord | null }>;
  }>('/impact/evaluations', { requireAuth: true });
}

export function getBaciEvaluationDetail(id: string) {
  return apiRequest<EvaluationBundleResponse>(`/impact/evaluations/${encodeURIComponent(id)}`, { requireAuth: true });
}

export function runBaciEvaluation(payload: {
  interventionId: string;
  title: string;
  description?: string;
  parameterCode: string;
  canonicalUnit: string;
  studyPeriods: StudyPeriodInput;
  siteAssignments: Array<{ siteId: string; siteGroup: 'TREATMENT' | 'CONTROL' }>;
  datasetIds: string[];
  includeF05Canonical: boolean;
  preferredModel: string;
  alpha: number;
  outlierMethod: 'NONE' | 'IQR' | 'ZSCORE';
  outlierThreshold: number;
  excludeWarnings: boolean;
  excludeExpiredCalibration: boolean;
  timeSeriesFrequency: 'D' | 'W' | 'M' | 'Q';
  randomSeed: number;
  f04ConnectivityId?: string | null;
  confounders?: Array<{ category: string; note: string }>;
}) {
  return apiRequest<{
    ok: boolean;
    evaluation: ImpactEvaluationRecord;
    result: ImpactEvaluationResultRecord;
  }>('/impact/baci/evaluate', {
    method: 'POST',
    requireAuth: true,
    body: payload,
  });
}

export function recalculateBaciEvaluation(id: string, modelConfig?: Record<string, unknown>) {
  return apiRequest<{
    ok: boolean;
    evaluation: ImpactEvaluationRecord;
    result: ImpactEvaluationResultRecord;
  }>(`/impact/evaluations/${encodeURIComponent(id)}/recalculate`, {
    method: 'POST',
    requireAuth: true,
    body: { modelConfig },
  });
}

export function generateBaciReport(id: string, format: 'CSV' | 'JSON' | 'PDF') {
  return apiRequest<{ ok: boolean; artifact: ImpactReportArtifactRecord }>(
    `/impact/evaluations/${encodeURIComponent(id)}/report`,
    {
      method: 'POST',
      requireAuth: true,
      body: { format },
    },
  );
}

export async function downloadBaciArtifact(artifactId: string, fileName: string): Promise<{ ok: boolean; sha256?: string; error?: string }> {
  const token = await getAuthTokenOrNull();
  const res = await demoAwareFetch(`/api/v1/impact/artifacts/${encodeURIComponent(artifactId)}/download`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (!res.ok) {
    return { ok: false, error: `Download failed (${res.status})` };
  }
  const sha256 = res.headers.get('X-Artifact-Sha256') || undefined;
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
  return { ok: true, sha256 };
}
