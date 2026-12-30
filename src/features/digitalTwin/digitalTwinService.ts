import { demoAwareFetch } from '../../services/demoTransport';
import { apiRequest, getAuthTokenOrNull } from '../../services/apiClient';
import type {
  DataClassificationLabel,
  DigitalTwinDependencyStatus,
  DrainageConduitInput,
  DrainageNodeInput,
  DrainageOriginType,
  DrainageValidationResult,
  HypotheticalRainfallDefinition,
  InputDatasetKind,
  InterventionDefinition,
  ModelCalibrationRecord,
  ModelInputDatasetRecord,
  ModelRunRecord,
  ModelScenarioRecord,
  ModelSimulationConfig,
  ModelValidationRecord,
  PollutantScenarioConfig,
  ScenarioComparisonResult,
  ScenarioType,
  SubcatchmentInput,
  WatershedModelRecord,
} from '../../server/digitalTwin/digitalTwinTypes';
import type {
  DrainageNetworkBundle,
  F03RunOption,
  F04WatershedOption,
  F05MeasurementOption,
  ModelAuditEventRecord,
  ModelOutputArtifactRecord,
  ModelRunEventRecord,
} from '../../server/digitalTwin/digitalTwinRepository';

export interface DigitalTwinStatusResponse {
  ok: boolean;
  service: string;
  version: string;
  disclaimer: string;
  presets: Array<{
    id: string;
    label: string;
    region: string;
    studyArea: string;
    drainageOrigin: DrainageOriginType;
    description: string;
  }>;
  dependencies: DigitalTwinDependencyStatus;
  timestamp: string;
}

export interface DigitalTwinDependenciesResponse {
  ok: boolean;
  f04Watersheds: F04WatershedOption[];
  f03Runs: F03RunOption[];
  f05Measurements: F05MeasurementOption[];
}

export interface ModelDetailBundleResponse {
  ok: boolean;
  model: WatershedModelRecord;
  drainage: DrainageNetworkBundle;
  datasets: ModelInputDatasetRecord[];
  scenarios: ModelScenarioRecord[];
  runs: ModelRunRecord[];
  calibrations: ModelCalibrationRecord[];
  validations: ModelValidationRecord[];
  comparisons: ScenarioComparisonResult[];
  artifacts: ModelOutputArtifactRecord[];
  auditEvents: ModelAuditEventRecord[];
}

export async function fetchDigitalTwinStatus() {
  return apiRequest<DigitalTwinStatusResponse>('/models/status');
}

export async function fetchDigitalTwinDependencies(parameter?: string) {
  const qs = parameter ? `?parameter=${encodeURIComponent(parameter)}` : '';
  return apiRequest<DigitalTwinDependenciesResponse>(`/models/dependencies${qs}`, { requireAuth: true });
}

export async function listWatershedModels(includeArchived = false) {
  return apiRequest<{ ok: boolean; models: WatershedModelRecord[] }>(
    `/models?includeArchived=${includeArchived ? 'true' : 'false'}`,
    { requireAuth: true },
  );
}

export async function listRecentDigitalTwinRuns() {
  return apiRequest<{ ok: boolean; runs: ModelRunRecord[] }>('/models/runs/recent', { requireAuth: true });
}

export async function getWatershedModelDetail(modelId: string) {
  return apiRequest<ModelDetailBundleResponse>(`/models/${encodeURIComponent(modelId)}`, { requireAuth: true });
}

export async function createWatershedModel(payload: {
  name: string;
  description?: string;
  studyArea: string;
  crsEpsg?: number;
  presetId?: string;
  f04AnalysisRunId?: string | null;
  f04WatershedId?: string | null;
  demDatasetId?: string | null;
  f03AnalysisRunId?: string | null;
  boundaryGeoJson?: GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon> | null;
  config?: Partial<ModelSimulationConfig>;
}) {
  return apiRequest<{
    ok: boolean;
    model: WatershedModelRecord;
    drainage: DrainageNetworkBundle;
    scenarios: ModelScenarioRecord[];
  }>('/models', {
    method: 'POST',
    requireAuth: true,
    body: payload,
  });
}

export async function linkF04WatershedToModel(modelId: string, f04WatershedId: string) {
  return apiRequest<{ ok: boolean; model: WatershedModelRecord; drainage: DrainageNetworkBundle }>(
    `/models/${encodeURIComponent(modelId)}/watershed`,
    {
      method: 'POST',
      requireAuth: true,
      body: { f04WatershedId },
    },
  );
}

export async function saveModelDrainage(
  modelId: string,
  payload: {
    originType: DrainageOriginType;
    name: string;
    nodes: DrainageNodeInput[];
    conduits: DrainageConduitInput[];
    subcatchments: SubcatchmentInput[];
  },
) {
  return apiRequest<{
    ok: boolean;
    model: WatershedModelRecord;
    drainage: DrainageNetworkBundle;
    validation: DrainageValidationResult;
  }>(`/models/${encodeURIComponent(modelId)}/drainage`, {
    method: 'POST',
    requireAuth: true,
    body: payload,
  });
}

export async function importRainfallCsvOrSeries(
  modelId: string,
  payload: {
    name: string;
    dataOriginLabel: DataClassificationLabel;
    sourceDescription: string;
    unit: string;
    temporalResolutionMin?: number | null;
    timezone?: string;
    allowInterpolation?: boolean;
    csvText?: string;
  },
) {
  return apiRequest<{ ok: boolean; dataset: ModelInputDatasetRecord }>(
    `/models/${encodeURIComponent(modelId)}/rainfall/import`,
    {
      method: 'POST',
      requireAuth: true,
      body: payload,
    },
  );
}

export async function importObservationsOrPollutant(
  modelId: string,
  payload: {
    kind: Exclude<InputDatasetKind, 'RAINFALL'>;
    name: string;
    dataOriginLabel: DataClassificationLabel;
    sourceDescription: string;
    parameterCode: string;
    unit: string;
    csvText?: string;
    f05MeasurementIds?: string[];
  },
) {
  return apiRequest<{ ok: boolean; dataset: ModelInputDatasetRecord }>(
    `/models/${encodeURIComponent(modelId)}/observations/import`,
    {
      method: 'POST',
      requireAuth: true,
      body: payload,
    },
  );
}

export async function saveModelScenario(
  modelId: string,
  payload: {
    scenarioId?: string;
    name: string;
    scenarioType: ScenarioType;
    parentScenarioId?: string | null;
    description?: string;
    rainfallDatasetId?: string | null;
    pollutantDatasetId?: string | null;
    parameterOverrides?: ModelScenarioRecord['parameterOverrides'];
    interventions?: InterventionDefinition[];
    hypotheticalRainfall?: HypotheticalRainfallDefinition | null;
    pollutantConfig?: PollutantScenarioConfig | null;
    assumptions?: string[];
  },
) {
  return apiRequest<{ ok: boolean; scenario: ModelScenarioRecord }>(
    `/models/${encodeURIComponent(modelId)}/scenarios`,
    {
      method: 'POST',
      requireAuth: true,
      body: payload,
    },
  );
}

export async function cloneModelScenario(modelId: string, scenarioId: string, name: string) {
  return apiRequest<{ ok: boolean; scenario: ModelScenarioRecord }>(
    `/models/${encodeURIComponent(modelId)}/scenarios/${encodeURIComponent(scenarioId)}/clone`,
    {
      method: 'POST',
      requireAuth: true,
      body: { name },
    },
  );
}

export async function runDigitalTwinSimulation(payload: {
  modelId: string;
  scenarioId: string;
  randomSeed?: number;
}) {
  return apiRequest<{ ok: boolean; run: ModelRunRecord }>('/models/digital-twin/run', {
    method: 'POST',
    requireAuth: true,
    body: payload,
  });
}

export async function getDigitalTwinRunDetail(runId: string) {
  return apiRequest<{
    ok: boolean;
    run: ModelRunRecord;
    events: ModelRunEventRecord[];
    artifacts: ModelOutputArtifactRecord[];
  }>(`/models/runs/${encodeURIComponent(runId)}`, { requireAuth: true });
}

export async function cancelDigitalTwinRun(runId: string) {
  return apiRequest<{ ok: boolean; run: ModelRunRecord }>(`/models/runs/${encodeURIComponent(runId)}/cancel`, {
    method: 'POST',
    requireAuth: true,
  });
}

export async function compareScenarioRuns(payload: {
  modelId: string;
  title?: string;
  baselineRunId: string;
  compareRunIds: string[];
}) {
  return apiRequest<{ ok: boolean; comparison: ScenarioComparisonResult }>('/models/compare', {
    method: 'POST',
    requireAuth: true,
    body: payload,
  });
}

export async function runModelCalibration(
  modelId: string,
  payload: {
    scenarioId: string;
    observationDatasetId: string;
    targetVariable: 'OUTFALL_FLOW_CMS' | 'MAX_NODE_DEPTH_M';
    calibrateParameters: string[];
    calibrationPeriod: { startIso: string; endIso: string };
  },
) {
  return apiRequest<{ ok: boolean; calibration: ModelCalibrationRecord }>(
    `/models/${encodeURIComponent(modelId)}/calibration`,
    {
      method: 'POST',
      requireAuth: true,
      body: payload,
    },
  );
}

export async function runModelIndependentValidation(
  modelId: string,
  payload: {
    scenarioId: string;
    calibrationRunId?: string | null;
    observationDatasetId: string;
    targetVariable: 'OUTFALL_FLOW_CMS' | 'MAX_NODE_DEPTH_M';
    validationPeriod: { startIso: string; endIso: string };
  },
) {
  return apiRequest<{ ok: boolean; validation: ModelValidationRecord }>(
    `/models/${encodeURIComponent(modelId)}/validation`,
    {
      method: 'POST',
      requireAuth: true,
      body: payload,
    },
  );
}

export async function exportDigitalTwinRun(runId: string, format: 'CSV' | 'JSON' | 'GEOJSON' | 'PDF') {
  return apiRequest<{ ok: boolean; artifact: ModelOutputArtifactRecord; downloadUrl: string }>(
    `/models/runs/${encodeURIComponent(runId)}/export`,
    {
      method: 'POST',
      requireAuth: true,
      body: { format },
    },
  );
}

export async function deleteOrArchiveModel(modelId: string) {
  return apiRequest<{ ok: boolean; archived?: boolean; deleted?: boolean }>(
    `/models/${encodeURIComponent(modelId)}`,
    {
      method: 'DELETE',
      requireAuth: true,
    },
  );
}

export async function downloadAuthenticatedModelArtifact(artifact: ModelOutputArtifactRecord): Promise<void> {
  const token = await getAuthTokenOrNull();
  const headers: Record<string, string> = {};
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await demoAwareFetch(`/api/v1/models/exports/${encodeURIComponent(artifact.id)}`, { headers });
  if (!res.ok) {
    throw new Error(`Artifact download failed (HTTP ${res.status})`);
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = artifact.fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
