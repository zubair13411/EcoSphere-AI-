import { apiRequest } from '../../services/apiClient';
import type {
  ResearchItemRecordServer,
  ResearcherProfileRecordServer,
  ResearchFacetsSummary,
  UserSavedItemRecord,
  UserSavedSearchRecord,
  ResearchSubmissionInput,
  SubmissionStatus,
} from '../../server/research/researchTypes';

export async function fetchResearchItems(params?: {
  q?: string;
  type?: string;
  category?: string;
  region?: string;
  year?: number;
  licence?: string;
  availability?: string;
  peerReviewStatus?: string;
  sort?: 'relevance' | 'newest';
  page?: number;
  limit?: number;
}): Promise<{ items: ResearchItemRecordServer[]; total: number; page: number; totalPages: number }> {
  const query = new URLSearchParams();
  if (params?.q) query.set('q', params.q);
  if (params?.type && params.type !== 'all') query.set('type', params.type);
  if (params?.category) query.set('category', params.category);
  if (params?.region) query.set('region', params.region);
  if (params?.year) query.set('year', String(params.year));
  if (params?.licence) query.set('licence', params.licence);
  if (params?.availability) query.set('availability', params.availability);
  if (params?.peerReviewStatus) query.set('peerReviewStatus', params.peerReviewStatus);
  if (params?.sort) query.set('sort', params.sort);
  if (params?.page) query.set('page', String(params.page));
  if (params?.limit) query.set('limit', String(params.limit));

  const qs = query.toString() ? `?${query.toString()}` : '';
  const res = await apiRequest<{
    ok: boolean;
    items: ResearchItemRecordServer[];
    total: number;
    page: number;
    totalPages: number;
  }>(`/research/items${qs}`);

  if (!res.ok || !res.data) throw new Error(res.error?.message || 'Failed to fetch research items');
  return {
    items: res.data.items,
    total: res.data.total,
    page: res.data.page,
    totalPages: res.data.totalPages,
  };
}

export async function fetchResearchItemDetail(id: string): Promise<ResearchItemRecordServer> {
  const res = await apiRequest<{ ok: boolean; item: ResearchItemRecordServer }>(`/research/items/${id}`);
  if (!res.ok || !res.data) throw new Error(res.error?.message || 'Failed to fetch research item detail');
  return res.data.item;
}

export async function fetchResearchFacets(): Promise<ResearchFacetsSummary> {
  const res = await apiRequest<{ ok: boolean; facets: ResearchFacetsSummary }>('/research/facets');
  if (!res.ok || !res.data) throw new Error(res.error?.message || 'Failed to fetch research facets');
  return res.data.facets;
}

export async function fetchResearcherProfiles(): Promise<ResearcherProfileRecordServer[]> {
  const res = await apiRequest<{ ok: boolean; profiles: ResearcherProfileRecordServer[] }>('/research/researchers');
  if (!res.ok || !res.data) throw new Error(res.error?.message || 'Failed to fetch researcher profiles');
  return res.data.profiles;
}

export async function fetchResearcherProfile(id: string): Promise<ResearcherProfileRecordServer> {
  const res = await apiRequest<{ ok: boolean; profile: ResearcherProfileRecordServer }>(`/research/researchers/${id}`);
  if (!res.ok || !res.data) throw new Error(res.error?.message || 'Failed to fetch researcher profile');
  return res.data.profile;
}

export async function reportBrokenLink(itemId: string, notes?: string): Promise<void> {
  const res = await apiRequest<{ ok: boolean }>(`/research/items/${itemId}/report-link`, {
    method: 'POST',
    body: { notes },
  });
  if (!res.ok) throw new Error(res.error?.message || 'Failed to report link issue');
}

export async function fetchSavedItems(): Promise<UserSavedItemRecord[]> {
  const res = await apiRequest<{ ok: boolean; saved: UserSavedItemRecord[] }>('/research/my/saved-items', {
    requireAuth: true,
  });
  if (!res.ok || !res.data) throw new Error(res.error?.message || 'Failed to fetch saved items');
  return res.data.saved;
}

export async function checkItemSaved(itemId: string): Promise<boolean> {
  const res = await apiRequest<{ ok: boolean; isSaved: boolean }>(`/research/my/saved-items/${itemId}/status`, {
    requireAuth: true,
  });
  if (!res.ok || !res.data) return false;
  return res.data.isSaved;
}

export async function saveItem(itemId: string): Promise<void> {
  const res = await apiRequest<{ ok: boolean }>(`/research/my/saved-items/${itemId}`, {
    method: 'POST',
    requireAuth: true,
  });
  if (!res.ok) throw new Error(res.error?.message || 'Failed to save item');
}

export async function unsaveItem(itemId: string): Promise<void> {
  const res = await apiRequest<{ ok: boolean }>(`/research/my/saved-items/${itemId}`, {
    method: 'DELETE',
    requireAuth: true,
  });
  if (!res.ok) throw new Error(res.error?.message || 'Failed to unsave item');
}

export async function fetchSavedSearches(): Promise<UserSavedSearchRecord[]> {
  const res = await apiRequest<{ ok: boolean; searches: UserSavedSearchRecord[] }>('/research/my/saved-searches', {
    requireAuth: true,
  });
  if (!res.ok || !res.data) throw new Error(res.error?.message || 'Failed to fetch saved searches');
  return res.data.searches;
}

export async function saveSearch(title: string, query: Record<string, any>): Promise<UserSavedSearchRecord> {
  const res = await apiRequest<{ ok: boolean; search: UserSavedSearchRecord }>('/research/my/saved-searches', {
    method: 'POST',
    body: { title, query },
    requireAuth: true,
  });
  if (!res.ok || !res.data) throw new Error(res.error?.message || 'Failed to save search');
  return res.data.search;
}

export async function deleteSavedSearch(id: string): Promise<void> {
  const res = await apiRequest<{ ok: boolean }>(`/research/my/saved-searches/${id}`, {
    method: 'DELETE',
    requireAuth: true,
  });
  if (!res.ok) throw new Error(res.error?.message || 'Failed to delete saved search');
}

export async function fetchMySubmissions(): Promise<ResearchItemRecordServer[]> {
  const res = await apiRequest<{ ok: boolean; submissions: ResearchItemRecordServer[] }>('/research/my/submissions', {
    requireAuth: true,
  });
  if (!res.ok || !res.data) throw new Error(res.error?.message || 'Failed to fetch submissions');
  return res.data.submissions;
}

export async function submitResource(input: ResearchSubmissionInput): Promise<ResearchItemRecordServer> {
  const res = await apiRequest<{ ok: boolean; submission: ResearchItemRecordServer }>('/research/submissions', {
    method: 'POST',
    body: input,
    requireAuth: true,
  });
  if (!res.ok || !res.data) throw new Error(res.error?.message || 'Failed to submit resource');
  return res.data.submission;
}

export async function fetchAdminSubmissions(statusFilter?: SubmissionStatus): Promise<ResearchItemRecordServer[]> {
  const qs = statusFilter ? `?status=${statusFilter}` : '';
  const res = await apiRequest<{ ok: boolean; submissions: ResearchItemRecordServer[] }>(`/research/admin/submissions${qs}`, {
    requireAuth: true,
  });
  if (!res.ok || !res.data) throw new Error(res.error?.message || 'Failed to fetch admin submissions');
  return res.data.submissions;
}

export async function reviewSubmission(
  id: string,
  decision: 'PUBLISHED' | 'REJECTED',
  reviewerNotes: string,
): Promise<ResearchItemRecordServer> {
  const res = await apiRequest<{ ok: boolean; submission: ResearchItemRecordServer }>(`/research/admin/submissions/${id}/review`, {
    method: 'PATCH',
    body: { decision, reviewerNotes },
    requireAuth: true,
  });
  if (!res.ok || !res.data) throw new Error(res.error?.message || 'Failed to review submission');
  return res.data.submission;
}
