import { apiRequest } from '../../services/apiClient';
import type {
  WasteCategory,
  CollectionStatus,
  WasteGuidanceRecord,
  WasteClassificationResult,
  WasteCollectionRequestRecord,
  WasteReductionLogRecord,
  WasteInsightsSummary,
} from '../../server/waste/wasteTypes';

export async function fetchGuidanceRules(): Promise<WasteGuidanceRecord[]> {
  const res = await apiRequest<{ ok: boolean; rules: WasteGuidanceRecord[] }>('/waste/guidance');
  if (!res.ok || !res.data) throw new Error(res.error?.message || 'Failed to fetch guidance rules');
  return res.data.rules;
}

export async function fetchGuidanceByCategory(category: WasteCategory): Promise<WasteGuidanceRecord> {
  const res = await apiRequest<{ ok: boolean; rule: WasteGuidanceRecord }>(`/waste/guidance/${encodeURIComponent(category)}`);
  if (!res.ok || !res.data) throw new Error(res.error?.message || 'Failed to fetch guidance rule');
  return res.data.rule;
}

export async function identifyWaste(input: {
  text?: string;
  isPhotoUpload?: boolean;
  photoBase64?: string;
  photoMimeType?: string;
}): Promise<WasteClassificationResult> {
  const res = await apiRequest<{ ok: boolean; result: WasteClassificationResult }>('/waste/identify', {
    method: 'POST',
    body: input,
  });
  if (!res.ok || !res.data) throw new Error(res.error?.message || 'Failed to classify waste');
  return res.data.result;
}

export async function fetchCollectionRequests(filters?: {
  status?: CollectionStatus;
  category?: WasteCategory;
  ownOnly?: boolean;
}): Promise<WasteCollectionRequestRecord[]> {
  const params = new URLSearchParams();
  if (filters?.status) params.set('status', filters.status);
  if (filters?.category) params.set('category', filters.category);
  if (filters?.ownOnly) params.set('ownOnly', 'true');

  const queryString = params.toString() ? `?${params.toString()}` : '';
  const res = await apiRequest<{ ok: boolean; collections: WasteCollectionRequestRecord[] }>(`/waste/collections${queryString}`, {
    requireAuth: true,
  });
  if (!res.ok || !res.data) throw new Error(res.error?.message || 'Failed to fetch collection requests');
  return res.data.collections;
}

export async function fetchCollectionRequest(id: string): Promise<WasteCollectionRequestRecord> {
  const res = await apiRequest<{ ok: boolean; collection: WasteCollectionRequestRecord }>(`/waste/collections/${id}`, {
    requireAuth: true,
  });
  if (!res.ok || !res.data) throw new Error(res.error?.message || 'Failed to fetch collection request');
  return res.data.collection;
}

export async function createCollectionRequest(input: {
  category: WasteCategory;
  estimatedSize: string;
  locationName: string;
  latitude?: number | null;
  longitude?: number | null;
  notes?: string;
  reportId?: string | null;
}): Promise<WasteCollectionRequestRecord> {
  const res = await apiRequest<{ ok: boolean; request: WasteCollectionRequestRecord }>('/waste/collections', {
    method: 'POST',
    requireAuth: true,
    body: input,
  });
  if (!res.ok || !res.data) throw new Error(res.error?.message || 'Failed to create collection request');
  return res.data.request;
}

export async function updateCollectionStatus(
  id: string,
  status: CollectionStatus,
  opts?: {
    assignedCollector?: string;
    scheduledDate?: string;
    notes?: string;
  },
): Promise<WasteCollectionRequestRecord> {
  const res = await apiRequest<{ ok: boolean; request: WasteCollectionRequestRecord }>(`/waste/collections/${id}/status`, {
    method: 'PATCH',
    requireAuth: true,
    body: { status, ...opts },
  });
  if (!res.ok || !res.data) throw new Error(res.error?.message || 'Failed to update collection status');
  return res.data.request;
}

export async function createReductionLog(input: {
  category: WasteCategory;
  weightKg: number;
  activityType: string;
  loggedDate?: string;
  notes?: string;
  interventionId?: string | null;
}): Promise<WasteReductionLogRecord> {
  const res = await apiRequest<{ ok: boolean; log: WasteReductionLogRecord }>('/waste/reduction-logs', {
    method: 'POST',
    requireAuth: true,
    body: input,
  });
  if (!res.ok || !res.data) throw new Error(res.error?.message || 'Failed to log waste reduction');
  return res.data.log;
}

export async function fetchReductionLogs(filters?: {
  category?: WasteCategory;
  ownOnly?: boolean;
}): Promise<WasteReductionLogRecord[]> {
  const params = new URLSearchParams();
  if (filters?.category) params.set('category', filters.category);
  if (filters?.ownOnly) params.set('ownOnly', 'true');

  const queryString = params.toString() ? `?${params.toString()}` : '';
  const res = await apiRequest<{ ok: boolean; logs: WasteReductionLogRecord[] }>(`/waste/reduction-logs${queryString}`, {
    requireAuth: true,
  });
  if (!res.ok || !res.data) throw new Error(res.error?.message || 'Failed to fetch reduction logs');
  return res.data.logs;
}

export async function fetchWasteInsights(): Promise<WasteInsightsSummary> {
  const res = await apiRequest<{ ok: boolean; summary: WasteInsightsSummary }>('/waste/insights');
  if (!res.ok || !res.data) throw new Error(res.error?.message || 'Failed to fetch waste insights');
  return res.data.summary;
}
