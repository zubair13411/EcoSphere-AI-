import { demoAwareFetch } from '../../services/demoTransport';
import { apiRequest, getAuthTokenOrNull } from '../../services/apiClient';
import type {
  AuditEventRecord,
  BlueprintRecord,
  BlueprintStatus,
  BlueprintVersionRecord,
  BudgetItemRecord,
  BudgetProfileRecord,
  DocumentExportRecord,
  EnvironmentalObservationRecord,
  GenerationJobRecord,
  InfrastructureItemRecord,
  MonitoringLocationRecord,
  MonitoringRequirementRecord,
  PilotProjectRecord,
  PythonEngineHealth,
  ReplicationProjectRecord,
  SiteProfileRecord,
  SourceReferenceRecord,
} from '../../server/blueprints/blueprintTypes';

export interface EcoSphereModuleStatus {
  moduleId: string;
  label: string;
  table: string;
  available: boolean;
  accessibleCount: number;
  note: string;
}

export interface EcoSphereSourceRecord {
  sourceModule: string;
  sourceRecordId: string;
  sourceRecordType: string;
  title: string;
  observedAt: string | null;
  updatedAt: string | null;
  qualityStatus: string;
  availability: 'AVAILABLE' | 'UNAVAILABLE';
  summary: string;
}

export interface BlueprintSummary extends BlueprintRecord {
  pilotTitle: string;
  environmentalDomain: string;
  visibility: string;
  ownerUid: string;
}

export interface BlueprintOverviewResponse {
  ok: true;
  counts: {
    pilots: number;
    blueprints: number;
    approvedForPlanning: number;
    replications: number;
    exports: number;
  };
  engine: PythonEngineHealth;
  integration: {
    modules: EcoSphereModuleStatus[];
    unavailableModules: string[];
  };
  recentPilots: PilotProjectRecord[];
  recentBlueprints: BlueprintSummary[];
  recentReplications: ReplicationProjectRecord[];
  recentAudit: AuditEventRecord[];
}

export interface PilotBundleResponse {
  ok: true;
  pilot: PilotProjectRecord;
  site: SiteProfileRecord | null;
  observations: EnvironmentalObservationRecord[];
  sourceReferences: SourceReferenceRecord[];
  monitoringLocations: MonitoringLocationRecord[];
  monitoringRequirements: MonitoringRequirementRecord[];
  infrastructure: InfrastructureItemRecord[];
  budgetProfile: BudgetProfileRecord;
  budgetItems: BudgetItemRecord[];
  blueprint: BlueprintRecord | null;
  versions: BlueprintVersionRecord[];
  exports: DocumentExportRecord[];
  audit: AuditEventRecord[];
}

function unwrap<T>(res: { ok: boolean; data?: T; error?: { message?: string } }, fallback: string): T {
  if (!res.ok || !res.data) {
    throw new Error(res.error?.message || fallback);
  }
  return res.data;
}

export async function fetchBlueprintHealth(): Promise<PythonEngineHealth> {
  const res = await apiRequest<{ ok: boolean; engine?: PythonEngineHealth } & PythonEngineHealth>('/blueprints/health');
  if (!res.ok || !res.data) {
    return { ok: false, error: res.error?.message || 'Python GIS & PDF engine health check failed.' };
  }
  return res.data.engine ?? res.data;
}

export async function fetchBlueprintOverview(): Promise<BlueprintOverviewResponse> {
  const res = await apiRequest<BlueprintOverviewResponse>('/blueprints/overview', { requireAuth: true });
  return unwrap(res, 'Failed to load blueprint workspace overview.');
}

export async function fetchEcoSphereSources(): Promise<{
  snapshot: { modules: EcoSphereModuleStatus[]; unavailableModules: string[] };
  records: EcoSphereSourceRecord[];
}> {
  const res = await apiRequest<{
    ok: true;
    snapshot: { modules: EcoSphereModuleStatus[]; unavailableModules: string[] };
    records: EcoSphereSourceRecord[];
  }>('/blueprints/ecosphere-sources', { requireAuth: true });
  const data = unwrap(res, 'Failed to load EcoSphere source records.');
  return { snapshot: data.snapshot, records: data.records };
}

export async function fetchPilots(): Promise<PilotProjectRecord[]> {
  const res = await apiRequest<{ ok: true; pilots: PilotProjectRecord[] }>('/blueprints/pilots', {
    requireAuth: true,
  });
  return unwrap(res, 'Failed to load pilot projects.').pilots;
}

export async function createPilot(input: {
  title: string;
  description?: string;
  organization?: string;
  environmentalDomain?: string;
  objectives?: string[];
  researchQuestions?: string[];
  intendedOutcomes?: string[];
  deploymentScope?: string;
  startDate?: string | null;
  monitoringDurationMonths?: number;
  visibility?: 'PRIVATE' | 'ORGANIZATION' | 'PUBLIC';
}): Promise<PilotProjectRecord> {
  const res = await apiRequest<{ ok: true; pilot: PilotProjectRecord }>('/blueprints/pilots', {
    method: 'POST',
    requireAuth: true,
    body: input,
  });
  return unwrap(res, 'Failed to create pilot project.').pilot;
}

export async function fetchPilotBundle(pilotId: string): Promise<PilotBundleResponse> {
  const res = await apiRequest<PilotBundleResponse>(`/blueprints/pilots/${pilotId}`, {
    requireAuth: true,
  });
  return unwrap(res, 'Failed to load pilot project details.');
}

export async function savePilotSite(
  pilotId: string,
  payload: Record<string, unknown>,
): Promise<{ site: SiteProfileRecord; spatial: Record<string, unknown> }> {
  const res = await apiRequest<{ ok: true; site: SiteProfileRecord; spatial: Record<string, unknown> }>(
    `/blueprints/pilots/${pilotId}/site`,
    {
      method: 'PUT',
      requireAuth: true,
      body: payload,
    },
  );
  const data = unwrap(res, 'Site profile and GIS validation failed.');
  return { site: data.site, spatial: data.spatial };
}

export async function addPilotObservation(
  pilotId: string,
  payload: Record<string, unknown>,
): Promise<EnvironmentalObservationRecord> {
  const res = await apiRequest<{ ok: true; observation: EnvironmentalObservationRecord }>(
    `/blueprints/pilots/${pilotId}/observations`,
    { method: 'POST', requireAuth: true, body: payload },
  );
  return unwrap(res, 'Failed to add observation.').observation;
}

export async function deletePilotObservation(pilotId: string, obsId: string): Promise<void> {
  const res = await apiRequest<{ ok: boolean }>(`/blueprints/pilots/${pilotId}/observations/${obsId}`, {
    method: 'DELETE',
    requireAuth: true,
  });
  unwrap(res, 'Failed to remove observation.');
}

export async function linkEcoSphereSource(
  pilotId: string,
  source: EcoSphereSourceRecord,
): Promise<SourceReferenceRecord> {
  const res = await apiRequest<{ ok: true; sourceReference: SourceReferenceRecord }>(
    `/blueprints/pilots/${pilotId}/source-references`,
    { method: 'POST', requireAuth: true, body: source },
  );
  return unwrap(res, 'Failed to link source reference.').sourceReference;
}

export async function addMonitoringLocation(
  pilotId: string,
  payload: Record<string, unknown>,
): Promise<MonitoringLocationRecord> {
  const res = await apiRequest<{ ok: true; location: MonitoringLocationRecord }>(
    `/blueprints/pilots/${pilotId}/locations`,
    { method: 'POST', requireAuth: true, body: payload },
  );
  return unwrap(res, 'Failed to add monitoring station.').location;
}

export async function deleteMonitoringLocation(pilotId: string, locId: string): Promise<void> {
  const res = await apiRequest<{ ok: boolean }>(`/blueprints/pilots/${pilotId}/locations/${locId}`, {
    method: 'DELETE',
    requireAuth: true,
  });
  unwrap(res, 'Failed to remove monitoring station.');
}

export async function addMonitoringRequirement(
  pilotId: string,
  payload: Record<string, unknown>,
): Promise<MonitoringRequirementRecord> {
  const res = await apiRequest<{ ok: true; requirement: MonitoringRequirementRecord }>(
    `/blueprints/pilots/${pilotId}/monitoring-requirements`,
    { method: 'POST', requireAuth: true, body: payload },
  );
  return unwrap(res, 'Failed to add monitoring requirement.').requirement;
}

export async function deleteMonitoringRequirement(pilotId: string, reqId: string): Promise<void> {
  const res = await apiRequest<{ ok: boolean }>(
    `/blueprints/pilots/${pilotId}/monitoring-requirements/${reqId}`,
    { method: 'DELETE', requireAuth: true },
  );
  unwrap(res, 'Failed to remove monitoring requirement.');
}

export async function addInfrastructureItem(
  pilotId: string,
  payload: Record<string, unknown>,
): Promise<InfrastructureItemRecord> {
  const res = await apiRequest<{ ok: true; item: InfrastructureItemRecord }>(
    `/blueprints/pilots/${pilotId}/infrastructure`,
    { method: 'POST', requireAuth: true, body: payload },
  );
  return unwrap(res, 'Failed to add infrastructure item.').item;
}

export async function deleteInfrastructureItem(pilotId: string, itemId: string): Promise<void> {
  const res = await apiRequest<{ ok: boolean }>(`/blueprints/pilots/${pilotId}/infrastructure/${itemId}`, {
    method: 'DELETE',
    requireAuth: true,
  });
  unwrap(res, 'Failed to remove infrastructure item.');
}

export async function saveBudgetProfile(
  pilotId: string,
  payload: Record<string, unknown>,
): Promise<BudgetProfileRecord> {
  const res = await apiRequest<{ ok: true; budgetProfile: BudgetProfileRecord }>(
    `/blueprints/pilots/${pilotId}/budget-profile`,
    { method: 'PUT', requireAuth: true, body: payload },
  );
  return unwrap(res, 'Failed to save budget profile.').budgetProfile;
}

export async function addBudgetItem(
  pilotId: string,
  payload: Record<string, unknown>,
): Promise<BudgetItemRecord> {
  const res = await apiRequest<{ ok: true; item: BudgetItemRecord }>(
    `/blueprints/pilots/${pilotId}/budget-items`,
    { method: 'POST', requireAuth: true, body: payload },
  );
  return unwrap(res, 'Failed to add budget item.').item;
}

export async function deleteBudgetItem(pilotId: string, itemId: string): Promise<void> {
  const res = await apiRequest<{ ok: boolean }>(`/blueprints/pilots/${pilotId}/budget-items/${itemId}`, {
    method: 'DELETE',
    requireAuth: true,
  });
  unwrap(res, 'Failed to remove budget item.');
}

export async function generateBlueprint(
  pilotId: string,
  input?: { changeSummary?: string; idempotencyKey?: string; sectionOverrides?: Record<string, string> },
): Promise<{
  job: GenerationJobRecord;
  blueprint: BlueprintRecord;
  version: BlueprintVersionRecord;
  exports: DocumentExportRecord[];
}> {
  const res = await apiRequest<{
    ok: true;
    job: GenerationJobRecord;
    blueprint: BlueprintRecord;
    version: BlueprintVersionRecord;
    exports: DocumentExportRecord[];
  }>(`/blueprints/pilots/${pilotId}/generate`, {
    method: 'POST',
    requireAuth: true,
    body: input || {},
  });
  return unwrap(res, 'Blueprint generation failed.');
}

export async function fetchBlueprints(): Promise<BlueprintSummary[]> {
  const res = await apiRequest<{ ok: true; blueprints: BlueprintSummary[] }>('/blueprints/blueprints', {
    requireAuth: true,
  });
  return unwrap(res, 'Failed to load blueprints.').blueprints;
}

export async function updateBlueprintStatus(
  blueprintId: string,
  status: BlueprintStatus,
): Promise<BlueprintRecord> {
  const res = await apiRequest<{ ok: true; blueprint: BlueprintRecord }>(
    `/blueprints/blueprints/${blueprintId}/status`,
    { method: 'POST', requireAuth: true, body: { status } },
  );
  return unwrap(res, 'Failed to update blueprint status.').blueprint;
}

export async function createBlueprintPdfExport(
  blueprintId: string,
  version?: number,
): Promise<DocumentExportRecord> {
  const res = await apiRequest<{ ok: true; export: DocumentExportRecord }>(
    `/blueprints/blueprints/${blueprintId}/export/pdf`,
    { method: 'POST', requireAuth: true, body: { version } },
  );
  return unwrap(res, 'Failed to generate PDF export.').export;
}

export async function fetchExports(pilotId?: string): Promise<DocumentExportRecord[]> {
  const q = pilotId ? `?pilotId=${encodeURIComponent(pilotId)}` : '';
  const res = await apiRequest<{ ok: true; exports: DocumentExportRecord[] }>(`/blueprints/exports${q}`, {
    requireAuth: true,
  });
  return unwrap(res, 'Failed to load exports.').exports;
}

export async function downloadExportFile(exp: DocumentExportRecord): Promise<void> {
  const token = await getAuthTokenOrNull();
  const resp = await demoAwareFetch(`/api/v1/blueprints/exports/${exp.id}/download`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (!resp.ok) {
    throw new Error(`Download failed (HTTP ${resp.status}).`);
  }
  const blob = await resp.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = exp.fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export async function createReplication(
  sourceBlueprintId: string,
  payload: Record<string, unknown>,
): Promise<{
  replication: ReplicationProjectRecord;
  targetPilot: PilotProjectRecord;
  targetBlueprint: BlueprintRecord;
  targetVersion: BlueprintVersionRecord;
}> {
  const res = await apiRequest<{
    ok: true;
    replication: ReplicationProjectRecord;
    targetPilot: PilotProjectRecord;
    targetBlueprint: BlueprintRecord;
    targetVersion: BlueprintVersionRecord;
  }>(`/blueprints/blueprints/${sourceBlueprintId}/replicate`, {
    method: 'POST',
    requireAuth: true,
    body: payload,
  });
  return unwrap(res, 'Failed to replicate blueprint.');
}

export async function fetchReplications(): Promise<ReplicationProjectRecord[]> {
  const res = await apiRequest<{ ok: true; replications: ReplicationProjectRecord[] }>(
    '/blueprints/replications',
    { requireAuth: true },
  );
  return unwrap(res, 'Failed to load replication projects.').replications;
}

export async function updateChecklistStatus(
  replicationId: string,
  itemId: string,
  status: 'PENDING' | 'IN_PROGRESS' | 'COMPLETE' | 'NOT_APPLICABLE',
): Promise<ReplicationProjectRecord> {
  const res = await apiRequest<{ ok: true; replication: ReplicationProjectRecord }>(
    `/blueprints/replications/${replicationId}/checklist/${itemId}`,
    { method: 'PATCH', requireAuth: true, body: { status } },
  );
  return unwrap(res, 'Failed to update checklist item.').replication;
}
