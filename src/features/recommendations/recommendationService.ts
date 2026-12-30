import { apiRequest } from '../../services/apiClient';
import type {
  RecommendationRecordServer,
  RecommendationRequestRecord,
  BudgetLevel,
  PeopleAvailable,
  Timeframe,
  RecommendationStatus,
} from '../../server/recommendations/recommendationTypes';

export async function generateRecommendations(input: {
  locationName: string;
  issue: string;
  budgetLevel: BudgetLevel;
  peopleAvailable: PeopleAvailable;
  timeframe: Timeframe;
}): Promise<{ request: RecommendationRequestRecord; recommendations: RecommendationRecordServer[] }> {
  const res = await apiRequest<{
    ok: boolean;
    request: RecommendationRequestRecord;
    recommendations: RecommendationRecordServer[];
  }>('/recommendations/generate', {
    method: 'POST',
    requireAuth: true,
    body: input,
  });
  if (!res.ok || !res.data) throw new Error(res.error?.message || 'Failed to generate recommendations');
  return {
    request: res.data.request,
    recommendations: res.data.recommendations,
  };
}

export async function fetchRecommendationHistory(): Promise<
  Array<{ request: RecommendationRequestRecord; recommendations: RecommendationRecordServer[] }>
> {
  const res = await apiRequest<{
    ok: boolean;
    history: Array<{ request: RecommendationRequestRecord; recommendations: RecommendationRecordServer[] }>;
  }>('/recommendations/history', { requireAuth: true });
  if (!res.ok || !res.data) throw new Error(res.error?.message || 'Failed to fetch recommendation history');
  return res.data.history;
}

export async function fetchRecommendationDetail(recommendationId: string): Promise<{
  recommendation: RecommendationRecordServer;
  request: RecommendationRequestRecord;
}> {
  const res = await apiRequest<{
    ok: boolean;
    recommendation: RecommendationRecordServer;
    request: RecommendationRequestRecord;
  }>(`/recommendations/${recommendationId}`, { requireAuth: true });
  if (!res.ok || !res.data) throw new Error(res.error?.message || 'Failed to fetch recommendation detail');
  return {
    recommendation: res.data.recommendation,
    request: res.data.request,
  };
}

export async function updateRecommendationStatus(recommendationId: string, status: RecommendationStatus): Promise<void> {
  const res = await apiRequest(`/recommendations/${recommendationId}/status`, {
    method: 'POST',
    requireAuth: true,
    body: { status },
  });
  if (!res.ok) throw new Error(res.error?.message || 'Failed to update recommendation status');
}

export async function submitRecommendationFeedback(
  recommendationId: string,
  isHelpful: boolean,
  reason: string,
): Promise<void> {
  const res = await apiRequest(`/recommendations/${recommendationId}/feedback`, {
    method: 'POST',
    requireAuth: true,
    body: { isHelpful, reason },
  });
  if (!res.ok) throw new Error(res.error?.message || 'Failed to submit feedback');
}
