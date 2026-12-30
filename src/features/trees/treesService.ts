import { apiRequest } from '../../services/apiClient';
import type {
  TreeRecordServer,
  TreeObservationRecord,
  TreeMaintenanceRecord,
  TreeSummaryStats,
  TreeCondition,
  IdentificationConfidence,
  TreeProvenance,
  MaintenanceActivity,
} from '../../server/trees/treeTypes';

export async function fetchTreeSummary(): Promise<TreeSummaryStats> {
  const res = await apiRequest<{ ok: boolean; stats: TreeSummaryStats }>('/trees/summary', { requireAuth: true });
  if (!res.ok || !res.data) throw new Error(res.error?.message || 'Failed to fetch tree summary');
  return res.data.stats;
}

export async function fetchTrees(filters?: {
  species?: string;
  campaign?: string;
  condition?: TreeCondition;
  planter?: string;
  search?: string;
}): Promise<TreeRecordServer[]> {
  const params = new URLSearchParams();
  if (filters?.species) params.set('species', filters.species);
  if (filters?.campaign) params.set('campaign', filters.campaign);
  if (filters?.condition) params.set('condition', filters.condition);
  if (filters?.planter) params.set('planter', filters.planter);
  if (filters?.search) params.set('search', filters.search);

  const query = params.toString() ? `?${params.toString()}` : '';
  const res = await apiRequest<{ ok: boolean; trees: TreeRecordServer[] }>(`/trees${query}`, { requireAuth: true });
  if (!res.ok || !res.data) throw new Error(res.error?.message || 'Failed to list trees');
  return res.data.trees;
}

export async function fetchTreeDetail(treeId: string): Promise<{
  tree: TreeRecordServer;
  observations: TreeObservationRecord[];
  maintenance: TreeMaintenanceRecord[];
}> {
  const res = await apiRequest<{
    ok: boolean;
    tree: TreeRecordServer;
    observations: TreeObservationRecord[];
    maintenance: TreeMaintenanceRecord[];
  }>(`/trees/${treeId}`, { requireAuth: true });
  if (!res.ok || !res.data) throw new Error(res.error?.message || 'Failed to fetch tree detail');
  return {
    tree: res.data.tree,
    observations: res.data.observations,
    maintenance: res.data.maintenance,
  };
}

export async function registerTree(input: {
  commonName: string;
  scientificName: string;
  identificationConfidence: IdentificationConfidence;
  physicalTag?: string;
  plantingDate: string;
  plantingCampaign?: string;
  planterDisplay: string;
  latitude: number;
  longitude: number;
  siteNote: string;
  condition: TreeCondition;
  provenance: TreeProvenance;
  photoUrl?: string;
  allowDuplicateOverride?: boolean;
}): Promise<{ tree?: TreeRecordServer; nearbyTrees?: TreeRecordServer[]; duplicateError?: boolean }> {
  const res = await apiRequest<{
    ok: boolean;
    tree: TreeRecordServer;
    nearbyTrees?: TreeRecordServer[];
    error?: any;
  }>('/trees', {
    method: 'POST',
    requireAuth: true,
    body: input,
  });

  if (!res.ok) {
    if (res.status === 409 || res.error?.code === 'POTENTIAL_DUPLICATE_TREE' || Array.isArray(res.error?.nearbyTrees)) {
      return { duplicateError: true, nearbyTrees: (res.error?.nearbyTrees as TreeRecordServer[] | undefined) || [] };
    }
    throw new Error(res.error?.message || 'Failed to register tree');
  }

  return { tree: res.data?.tree };
}

export async function addTreeObservation(
  treeId: string,
  input: {
    observationDate: string;
    condition: TreeCondition;
    heightM?: number;
    stemDiameterCm?: number;
    notes: string;
    photoUrl?: string;
  },
): Promise<TreeObservationRecord> {
  const res = await apiRequest<{ ok: boolean; observation: TreeObservationRecord }>(
    `/trees/${treeId}/observations`,
    {
      method: 'POST',
      requireAuth: true,
      body: input,
    },
  );
  if (!res.ok || !res.data) throw new Error(res.error?.message || 'Failed to add observation');
  return res.data.observation;
}

export async function addTreeMaintenance(
  treeId: string,
  input: {
    maintenanceDate: string;
    activity: MaintenanceActivity;
    notes: string;
  },
): Promise<TreeMaintenanceRecord> {
  const res = await apiRequest<{ ok: boolean; maintenance: TreeMaintenanceRecord }>(
    `/trees/${treeId}/maintenance`,
    {
      method: 'POST',
      requireAuth: true,
      body: input,
    },
  );
  if (!res.ok || !res.data) throw new Error(res.error?.message || 'Failed to add maintenance record');
  return res.data.maintenance;
}

export async function mergeDuplicateTree(primaryTreeId: string, duplicateTreeId: string): Promise<void> {
  const res = await apiRequest(`/trees/${primaryTreeId}/merge`, {
    method: 'POST',
    requireAuth: true,
    body: { duplicateTreeId },
  });
  if (!res.ok) throw new Error(res.error?.message || 'Failed to merge trees');
}
