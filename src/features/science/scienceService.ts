import { demoAwareFetch } from '../../services/demoTransport';
import { apiRequest, getAuthTokenOrNull } from '../../services/apiClient';
import type {
  ImportBatchRecord,
  ImportRowPreview,
  MeasurementDuplicateReviewRecord,
  MeasurementQaResult,
  MeasurementUncertaintyRecord,
  ParameterDefinition,
  ReplicateGroupStatistics,
  ScienceCalibrationRecord,
  ScienceExportRecord,
  ScienceInstrumentRecord,
  ScienceMeasurementRecord,
  ValidationHistoryEntry,
  WaterParameterCode,
} from '../../server/science/scienceTypes';

export interface ScienceStatusResponse {
  ok: boolean;
  service: string;
  version: string;
  qaRuleVersion: string;
  parameters: ParameterDefinition[];
  canonicalUnits: Record<WaterParameterCode, string>;
  timestamp: string;
}

export interface ScienceSummaryResponse {
  ok: boolean;
  kpis: {
    totalMeasurements: number;
    validatedMeasurements: number;
    reviewRequiredMeasurements: number;
    warningMeasurements: number;
    rejectedMeasurements: number;
    expiredOrOutOfTolInstruments: number;
    pendingDuplicateReviews: number;
    missingUncertaintyRecords: number;
    syntheticTestRecords: number;
  };
  parameterSummaries: ReplicateGroupStatistics[];
  replicates: ReplicateGroupStatistics[];
  recentImports: ImportBatchRecord[];
  recentExports: ScienceExportRecord[];
  recentAudit: Array<{
    id: string;
    measurementId: string | null;
    entityType: string;
    entityId: string;
    actorUid: string;
    actorDisplay: string;
    action: string;
    detail: Record<string, unknown>;
    createdAt: string;
  }>;
  calibrationsCount: number;
  instrumentsCount: number;
}

export async function fetchScienceStatus() {
  return apiRequest<ScienceStatusResponse>('/science/measurements/status');
}

export async function fetchScienceSummary() {
  return apiRequest<ScienceSummaryResponse>('/science/measurements/reports/summary', {
    requireAuth: true,
  });
}

export async function listScienceRecords(filters: {
  parameter?: string;
  siteId?: string;
  status?: string;
  instrumentId?: string;
  search?: string;
  fromIso?: string;
  toIso?: string;
  sortBy?: string;
  sortDir?: 'asc' | 'desc';
  limit?: number;
  offset?: number;
}) {
  const params = new URLSearchParams();
  Object.entries(filters).forEach(([k, v]) => {
    if (v !== undefined && v !== null && String(v).trim() !== '') {
      params.set(k, String(v));
    }
  });
  return apiRequest<{ ok: boolean; records: ScienceMeasurementRecord[]; total: number }>(
    `/science/measurements/records?${params.toString()}`,
    { requireAuth: true },
  );
}

export async function getScienceRecordDetail(id: string) {
  return apiRequest<{
    ok: boolean;
    record: ScienceMeasurementRecord;
    qaResult: MeasurementQaResult | null;
    uncertainty: MeasurementUncertaintyRecord | null;
    history: ValidationHistoryEntry[];
  }>(`/science/measurements/records/${encodeURIComponent(id)}`, { requireAuth: true });
}

export async function createScienceRecord(payload: Record<string, unknown>) {
  return apiRequest<{
    ok: boolean;
    record: ScienceMeasurementRecord;
    qaResult: MeasurementQaResult;
    uncertainty: MeasurementUncertaintyRecord;
    duplicateReview: MeasurementDuplicateReviewRecord | null;
  }>('/science/measurements/records', {
    method: 'POST',
    requireAuth: true,
    body: payload,
  });
}

export async function revalidateScienceRecord(id: string, uncertainty?: Record<string, unknown>) {
  return apiRequest<{
    ok: boolean;
    record: ScienceMeasurementRecord;
    qaResult: MeasurementQaResult;
    uncertainty: MeasurementUncertaintyRecord | null;
  }>(`/science/measurements/records/${encodeURIComponent(id)}/validate`, {
    method: 'POST',
    requireAuth: true,
    body: uncertainty ? { uncertainty } : {},
  });
}

export async function reviewScienceRecordDecision(
  id: string,
  reviewDecision: 'VALIDATED' | 'REJECTED' | 'REVIEW_REQUIRED',
  reviewNotes: string,
) {
  return apiRequest<{ ok: boolean; record: ScienceMeasurementRecord }>(
    `/science/measurements/records/${encodeURIComponent(id)}`,
    {
      method: 'PATCH',
      requireAuth: true,
      body: { reviewDecision, reviewNotes },
    },
  );
}

export async function listScienceInstruments() {
  return apiRequest<{ ok: boolean; instruments: ScienceInstrumentRecord[] }>(
    '/science/measurements/instruments',
    { requireAuth: true },
  );
}

export async function createScienceInstrument(payload: Record<string, unknown>) {
  return apiRequest<{ ok: boolean; instrument: ScienceInstrumentRecord }>(
    '/science/measurements/instruments',
    {
      method: 'POST',
      requireAuth: true,
      body: payload,
    },
  );
}

export async function listScienceCalibrations(instrumentId?: string) {
  const qs = instrumentId ? `?instrumentId=${encodeURIComponent(instrumentId)}` : '';
  return apiRequest<{ ok: boolean; calibrations: ScienceCalibrationRecord[] }>(
    `/science/measurements/calibrations${qs}`,
    { requireAuth: true },
  );
}

export async function createScienceCalibration(payload: Record<string, unknown>) {
  return apiRequest<{
    ok: boolean;
    calibration: ScienceCalibrationRecord;
    instrument: ScienceInstrumentRecord;
  }>('/science/measurements/calibrations', {
    method: 'POST',
    requireAuth: true,
    body: payload,
  });
}

export async function listScienceDuplicates(status?: string) {
  const qs = status ? `?status=${encodeURIComponent(status)}` : '';
  return apiRequest<{ ok: boolean; duplicates: MeasurementDuplicateReviewRecord[] }>(
    `/science/measurements/duplicates${qs}`,
    { requireAuth: true },
  );
}

export async function resolveScienceDuplicate(
  id: string,
  status: 'CONFIRMED_DUPLICATE' | 'LEGITIMATE_REPLICATE' | 'DISMISSED',
  resolutionNotes: string,
) {
  return apiRequest<{ ok: boolean; duplicateReview: MeasurementDuplicateReviewRecord }>(
    `/science/measurements/duplicates/${encodeURIComponent(id)}/resolve`,
    {
      method: 'POST',
      requireAuth: true,
      body: { status, resolutionNotes },
    },
  );
}

export async function previewScienceCsvImport(payload: {
  csvText: string;
  filename: string;
  columnMapping?: Record<string, string>;
  isSyntheticTestData?: boolean;
}) {
  return apiRequest<{
    ok: boolean;
    batch: ImportBatchRecord & { rows: ImportRowPreview[] };
    headers: string[];
  }>('/science/measurements/imports/preview', {
    method: 'POST',
    requireAuth: true,
    body: payload,
  });
}

export async function commitScienceCsvImport(payload: {
  batchId: string;
  idempotencyKey: string;
  includeSuspectedDuplicates?: boolean;
}) {
  return apiRequest<{
    ok: boolean;
    batch: ImportBatchRecord;
    rows: ImportRowPreview[];
    committedCount: number;
  }>('/science/measurements/imports/commit', {
    method: 'POST',
    requireAuth: true,
    body: payload,
  });
}

export async function generateScienceExport(payload: {
  exportType: ScienceExportRecord['exportType'];
  parameter?: string;
  siteId?: string;
  status?: string;
}) {
  return apiRequest<{ ok: boolean; exportRecord: ScienceExportRecord }>(
    '/science/measurements/exports',
    {
      method: 'POST',
      requireAuth: true,
      body: payload,
    },
  );
}

export async function downloadScienceExportBlob(exportId: string, fallbackFilename: string): Promise<void> {
  const token = await getAuthTokenOrNull();
  const res = await demoAwareFetch(`/api/v1/science/measurements/exports/${encodeURIComponent(exportId)}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (!res.ok) {
    throw new Error(`Export download failed (HTTP ${res.status}).`);
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fallbackFilename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export async function updateScienceParameter(
  code: WaterParameterCode,
  payload: {
    minValid: number;
    maxValid: number;
    warnMin: number;
    warnMax: number;
    scientificNotes?: string;
  },
) {
  return apiRequest<{ ok: boolean; parameter: ParameterDefinition }>(
    `/science/measurements/parameters/${encodeURIComponent(code)}`,
    {
      method: 'PATCH',
      requireAuth: true,
      body: payload,
    },
  );
}
