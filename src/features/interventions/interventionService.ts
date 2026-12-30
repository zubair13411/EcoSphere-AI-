import { demoAwareFetch } from '../../services/demoTransport';
import { apiRequest, getAuthTokenOrNull } from '../../services/apiClient';
import type {
  CreateInterventionInput,
  F16InterventionDetail,
  F16InterventionSummary,
  F16Stage,
  F16VerificationState,
  InterventionEvidenceServer,
  InterventionIndicatorServer,
  InterventionMilestoneServer,
  InterventionParticipantServer,
  InterventionResourceServer,
  InterventionUpdateServer,
  PublishedImpactRecord,
} from '../../server/interventions/interventionTypes';
import type { Origin } from '../../data/types';

export interface InterventionListResponse {
  ok: true;
  items: F16InterventionSummary[];
  total: number;
  page: number;
  totalPages: number;
  facets: {
    stages: Record<string, number>;
    categories: Record<string, number>;
    areas: string[];
    verifications: Record<string, number>;
  };
}

export interface EvidenceLinkOptions {
  reports: Array<{ id: string; title: string; category: string; status: string }>;
  recommendations: Array<{ id: string; title: string; priority: string }>;
  watersheds: Array<{ id: string; label: string }>;
  satelliteRuns: Array<{ id: string; status: string }>;
}

export interface ListInterventionsParams {
  q?: string;
  stage?: string;
  category?: string;
  area?: string;
  verification?: string;
  involvedOnly?: boolean;
  includeDemo?: boolean;
  page?: number;
  limit?: number;
}

function unwrapError(err?: { message?: string }, fallback = 'Request failed.'): Error {
  return new Error(err?.message || fallback);
}

export async function fetchEvidenceLinkOptions(): Promise<EvidenceLinkOptions> {
  const res = await apiRequest<{ ok: true; options: EvidenceLinkOptions }>('/interventions/evidence-options', {
    requireAuth: true,
  });
  if (!res.ok || !res.data) {
    throw unwrapError(res.error, 'Unable to load linkable evidence options.');
  }
  return res.data.options;
}

export async function listInterventions(params: ListInterventionsParams = {}): Promise<InterventionListResponse> {
  const qs = new URLSearchParams();
  if (params.q) qs.set('q', params.q);
  if (params.stage) qs.set('stage', params.stage);
  if (params.category) qs.set('category', params.category);
  if (params.area) qs.set('area', params.area);
  if (params.verification) qs.set('verification', params.verification);
  if (params.involvedOnly) qs.set('involvedOnly', 'true');
  if (params.includeDemo === false) qs.set('includeDemo', 'false');
  if (params.page) qs.set('page', String(params.page));
  if (params.limit) qs.set('limit', String(params.limit));
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  const res = await apiRequest<InterventionListResponse>(`/interventions${suffix}`, {
    requireAuth: true,
  });
  if (!res.ok || !res.data) {
    throw unwrapError(res.error, 'Unable to load interventions.');
  }
  return res.data;
}

export async function getIntervention(id: string): Promise<F16InterventionDetail> {
  const res = await apiRequest<{ ok: true; intervention: F16InterventionDetail }>(
    `/interventions/${encodeURIComponent(id)}`,
    { requireAuth: true },
  );
  if (!res.ok || !res.data) {
    throw unwrapError(res.error, 'Unable to load intervention details.');
  }
  return res.data.intervention;
}

export async function createIntervention(
  input: CreateInterventionInput,
): Promise<{ intervention: F16InterventionDetail; message: string }> {
  const res = await apiRequest<{ ok: true; message: string; intervention: F16InterventionDetail }>(
    '/interventions',
    {
      method: 'POST',
      body: input,
      requireAuth: true,
    },
  );
  if (!res.ok || !res.data) {
    throw unwrapError(res.error, 'Unable to save intervention.');
  }
  return { intervention: res.data.intervention, message: res.data.message };
}

export async function updateInterventionMeta(
  id: string,
  patch: Partial<{
    title: string;
    problem: string;
    action: string;
    expectedOutcome: string;
    safetyPermissions: string;
    locationLabel: string;
    areaCode: string | null;
    lat: number | null;
    lng: number | null;
    start: string;
    end: string;
    leadUid: string;
    leadDisplay: string;
    lessonsLearned: string;
    unmeasurableNotes: string;
    limitationsNotes: string;
    linkedEvidence: string[];
  }>,
): Promise<F16InterventionDetail> {
  const res = await apiRequest<{ ok: true; intervention: F16InterventionDetail }>(
    `/interventions/${encodeURIComponent(id)}`,
    { method: 'PATCH', body: patch, requireAuth: true },
  );
  if (!res.ok || !res.data) {
    throw unwrapError(res.error, 'Unable to update intervention.');
  }
  return res.data.intervention;
}

export async function transitionInterventionStage(
  id: string,
  stage: F16Stage,
  reason?: string,
): Promise<{ intervention: F16InterventionDetail; message: string }> {
  const res = await apiRequest<{ ok: true; message: string; intervention: F16InterventionDetail }>(
    `/interventions/${encodeURIComponent(id)}/stage`,
    { method: 'POST', body: { stage, reason }, requireAuth: true },
  );
  if (!res.ok || !res.data) {
    throw unwrapError(res.error, 'Unable to update lifecycle stage.');
  }
  return { intervention: res.data.intervention, message: res.data.message };
}

export async function addMilestone(
  id: string,
  payload: { title: string; dueDate: string; ownerDisplay?: string },
): Promise<{ milestone: InterventionMilestoneServer; intervention: F16InterventionDetail }> {
  const res = await apiRequest<{ ok: true; milestone: InterventionMilestoneServer; intervention: F16InterventionDetail }>(
    `/interventions/${encodeURIComponent(id)}/milestones`,
    { method: 'POST', body: payload, requireAuth: true },
  );
  if (!res.ok || !res.data) {
    throw unwrapError(res.error, 'Unable to add milestone.');
  }
  return { milestone: res.data.milestone, intervention: res.data.intervention };
}

export async function updateMilestone(
  id: string,
  msId: string,
  patch: Partial<{ title: string; dueDate: string; ownerDisplay: string; completed: boolean }>,
): Promise<F16InterventionDetail> {
  const res = await apiRequest<{ ok: true; intervention: F16InterventionDetail }>(
    `/interventions/${encodeURIComponent(id)}/milestones/${encodeURIComponent(msId)}`,
    { method: 'PATCH', body: patch, requireAuth: true },
  );
  if (!res.ok || !res.data) {
    throw unwrapError(res.error, 'Unable to update milestone.');
  }
  return res.data.intervention;
}

export async function deleteMilestone(id: string, msId: string): Promise<F16InterventionDetail> {
  const res = await apiRequest<{ ok: true; intervention: F16InterventionDetail }>(
    `/interventions/${encodeURIComponent(id)}/milestones/${encodeURIComponent(msId)}`,
    { method: 'DELETE', requireAuth: true },
  );
  if (!res.ok || !res.data) {
    throw unwrapError(res.error, 'Unable to delete milestone.');
  }
  return res.data.intervention;
}

export async function addParticipant(
  id: string,
  payload: { userUid?: string; displayName?: string } = {},
): Promise<{ participant: InterventionParticipantServer; intervention: F16InterventionDetail }> {
  const res = await apiRequest<{ ok: true; participant: InterventionParticipantServer; intervention: F16InterventionDetail }>(
    `/interventions/${encodeURIComponent(id)}/participants`,
    { method: 'POST', body: payload, requireAuth: true },
  );
  if (!res.ok || !res.data) {
    throw unwrapError(res.error, 'Unable to add participant.');
  }
  return { participant: res.data.participant, intervention: res.data.intervention };
}

export async function removeParticipant(id: string, userUid: string): Promise<F16InterventionDetail> {
  const res = await apiRequest<{ ok: true; intervention: F16InterventionDetail }>(
    `/interventions/${encodeURIComponent(id)}/participants/${encodeURIComponent(userUid)}`,
    { method: 'DELETE', requireAuth: true },
  );
  if (!res.ok || !res.data) {
    throw unwrapError(res.error, 'Unable to remove participant.');
  }
  return res.data.intervention;
}

export async function addResource(
  id: string,
  payload: { item: string; quantityPlanned: string; quantityUsed?: string | null; status: 'ESTIMATED' | 'CONFIRMED'; notes?: string },
): Promise<{ resource: InterventionResourceServer; intervention: F16InterventionDetail }> {
  const res = await apiRequest<{ ok: true; resource: InterventionResourceServer; intervention: F16InterventionDetail }>(
    `/interventions/${encodeURIComponent(id)}/resources`,
    { method: 'POST', body: payload, requireAuth: true },
  );
  if (!res.ok || !res.data) {
    throw unwrapError(res.error, 'Unable to add resource.');
  }
  return { resource: res.data.resource, intervention: res.data.intervention };
}

export async function updateResource(
  id: string,
  resId: string,
  patch: Partial<{ item: string; quantityPlanned: string; quantityUsed: string | null; status: 'ESTIMATED' | 'CONFIRMED'; notes: string }>,
): Promise<F16InterventionDetail> {
  const res = await apiRequest<{ ok: true; intervention: F16InterventionDetail }>(
    `/interventions/${encodeURIComponent(id)}/resources/${encodeURIComponent(resId)}`,
    { method: 'PATCH', body: patch, requireAuth: true },
  );
  if (!res.ok || !res.data) {
    throw unwrapError(res.error, 'Unable to update resource.');
  }
  return res.data.intervention;
}

export async function deleteResource(id: string, resId: string): Promise<F16InterventionDetail> {
  const res = await apiRequest<{ ok: true; intervention: F16InterventionDetail }>(
    `/interventions/${encodeURIComponent(id)}/resources/${encodeURIComponent(resId)}`,
    { method: 'DELETE', requireAuth: true },
  );
  if (!res.ok || !res.data) {
    throw unwrapError(res.error, 'Unable to delete resource.');
  }
  return res.data.intervention;
}

export async function addIndicator(
  id: string,
  payload: { name: string; unit: string; method: string; before: number | null; after?: number | null; origin?: Origin; notes?: string },
): Promise<{ indicator: InterventionIndicatorServer; intervention: F16InterventionDetail }> {
  const res = await apiRequest<{ ok: true; indicator: InterventionIndicatorServer; intervention: F16InterventionDetail }>(
    `/interventions/${encodeURIComponent(id)}/indicators`,
    { method: 'POST', body: payload, requireAuth: true },
  );
  if (!res.ok || !res.data) {
    throw unwrapError(res.error, 'Unable to add indicator.');
  }
  return { indicator: res.data.indicator, intervention: res.data.intervention };
}

export async function updateIndicator(
  id: string,
  indId: string,
  patch: Partial<{ name: string; unit: string; method: string; before: number | null; after: number | null; origin: Origin; notes: string }>,
): Promise<F16InterventionDetail> {
  const res = await apiRequest<{ ok: true; intervention: F16InterventionDetail }>(
    `/interventions/${encodeURIComponent(id)}/indicators/${encodeURIComponent(indId)}`,
    { method: 'PATCH', body: patch, requireAuth: true },
  );
  if (!res.ok || !res.data) {
    throw unwrapError(res.error, 'Unable to update indicator.');
  }
  return res.data.intervention;
}

export async function deleteIndicator(id: string, indId: string): Promise<F16InterventionDetail> {
  const res = await apiRequest<{ ok: true; intervention: F16InterventionDetail }>(
    `/interventions/${encodeURIComponent(id)}/indicators/${encodeURIComponent(indId)}`,
    { method: 'DELETE', requireAuth: true },
  );
  if (!res.ok || !res.data) {
    throw unwrapError(res.error, 'Unable to delete indicator.');
  }
  return res.data.intervention;
}

export async function postProgressUpdate(
  id: string,
  message: string,
): Promise<{ update: InterventionUpdateServer; intervention: F16InterventionDetail }> {
  const res = await apiRequest<{ ok: true; update: InterventionUpdateServer; intervention: F16InterventionDetail }>(
    `/interventions/${encodeURIComponent(id)}/updates`,
    { method: 'POST', body: { message }, requireAuth: true },
  );
  if (!res.ok || !res.data) {
    throw unwrapError(res.error, 'Unable to post progress update.');
  }
  return { update: res.data.update, intervention: res.data.intervention };
}

export async function attachEvidence(
  id: string,
  payload: { evidenceType: string; title: string; description?: string; sourceRef?: string | null; capturedAt?: string | null },
): Promise<{ evidence: InterventionEvidenceServer; intervention: F16InterventionDetail }> {
  const res = await apiRequest<{ ok: true; evidence: InterventionEvidenceServer; intervention: F16InterventionDetail }>(
    `/interventions/${encodeURIComponent(id)}/evidence`,
    { method: 'POST', body: payload, requireAuth: true },
  );
  if (!res.ok || !res.data) {
    throw unwrapError(res.error, 'Unable to attach evidence.');
  }
  return { evidence: res.data.evidence, intervention: res.data.intervention };
}

export async function submitOutcomeForVerification(
  id: string,
  payload: { lessonsLearned?: string; unmeasurableNotes?: string; limitationsNotes?: string },
): Promise<{ intervention: F16InterventionDetail; message: string }> {
  const res = await apiRequest<{ ok: true; message: string; intervention: F16InterventionDetail }>(
    `/interventions/${encodeURIComponent(id)}/submit-outcome`,
    { method: 'POST', body: payload, requireAuth: true },
  );
  if (!res.ok || !res.data) {
    throw unwrapError(res.error, 'Unable to submit outcome for verification.');
  }
  return { intervention: res.data.intervention, message: res.data.message };
}

export async function submitVerificationDecision(
  id: string,
  payload: { decision: Extract<F16VerificationState, 'COMMUNITY_VERIFIED' | 'NEEDS_INFORMATION' | 'NOT_VERIFIED'>; notes: string },
): Promise<F16InterventionDetail> {
  const res = await apiRequest<{ ok: true; intervention: F16InterventionDetail }>(
    `/interventions/${encodeURIComponent(id)}/verify`,
    { method: 'POST', body: payload, requireAuth: true },
  );
  if (!res.ok || !res.data) {
    throw unwrapError(res.error, 'Unable to record verification decision.');
  }
  return res.data.intervention;
}

export async function publishToImpactTracker(
  id: string,
): Promise<{ records: PublishedImpactRecord[]; intervention: F16InterventionDetail; alreadyPublished?: boolean }> {
  const res = await apiRequest<{
    ok: true;
    records: PublishedImpactRecord[];
    alreadyPublished?: boolean;
    intervention: F16InterventionDetail;
  }>(`/interventions/${encodeURIComponent(id)}/publish-impact`, {
    method: 'POST',
    requireAuth: true,
  });
  if (!res.ok || !res.data) {
    throw unwrapError(res.error, 'Unable to publish outcome to Impact Tracker.');
  }
  return {
    records: res.data.records,
    alreadyPublished: res.data.alreadyPublished,
    intervention: res.data.intervention,
  };
}

export async function fetchPublishedImpactRecords(): Promise<PublishedImpactRecord[]> {
  const res = await apiRequest<{ ok: true; records: PublishedImpactRecord[] }>('/interventions/impact-records');
  if (!res.ok || !res.data) {
    throw unwrapError(res.error, 'Unable to load published impact records.');
  }
  return res.data.records;
}

export async function downloadInterventionReport(id: string, format: 'json' | 'csv'): Promise<void> {
  const token = await getAuthTokenOrNull();
  if (!token) {
    throw new Error('Sign in with a verified Firebase account to export this report.');
  }
  const res = await demoAwareFetch(`/api/v1/interventions/${encodeURIComponent(id)}/report?format=${format}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) {
    const errJson = await res.json().catch(() => null);
    throw new Error(errJson?.error?.message || `Export failed with HTTP ${res.status}.`);
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${id}-impact-report.${format}`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
