import { demoAwareFetch } from '../../services/demoTransport';
import { apiRequest, getAuthTokenOrNull } from '../../services/apiClient';
import type {
  CheckpointRecord,
  EvidenceLedgerRecord,
  IntegrityVerificationStatus,
  LedgerBackupRecord,
  LedgerExportArtifactRecord,
  LedgerSecurityEventRecord,
  OutboxRecord,
  VerificationMode,
  VerificationResult,
} from '../../server/ledger/ledgerTypes';

export interface LedgerStatusResponse {
  ok: boolean;
  service: string;
  ledgerId: string;
  schemaVersion: string;
  canonicalizationVersion: string;
  hashChainVersion: string;
  checkpointSchemaVersion: string;
  hashAlgorithm: string;
  genesisPreviousHash: string;
  supportedEventTypes: string[];
  supportedSourceTypes: string[];
  checkpointSigning: {
    configured: boolean;
    algorithm: string | null;
    publicKeyFingerprint: string | null;
    status: 'SIGNED_CAPABLE' | 'UNSIGNED_ONLY';
  };
  summary: {
    totalEvents: number;
    latestSequenceNumber: number;
    latestCheckpointId: string | null;
    latestCheckpointSignatureStatus: string | null;
    lastVerificationStatus: IntegrityVerificationStatus;
    lastVerifiedAt: string | null;
  };
  securityNotice: string;
  timestamp: string;
}

export interface LedgerDashboardResponse {
  ok: boolean;
  counts: {
    totalEvents: number;
    citizenReportEvents: number;
    measurementEvents: number;
    verificationEvents: number;
    interventionEvents: number;
    otherEvents: number;
    pendingOutboxCount: number;
    failedOutboxCount: number;
    checkpointsCount: number;
    unsignedCheckpointsCount: number;
  };
  latestEvent: {
    id: string;
    sequenceNumber: number;
    eventType: string;
    sourceType: string;
    sourceRecordId: string;
    recordedAt: string;
    currentHash: string;
  } | null;
  latestCheckpoint: CheckpointRecord | null;
  latestVerification: {
    id?: string;
    mode: VerificationMode;
    status: IntegrityVerificationStatus;
    verifiedAt: string;
    totalExamined: number;
    validCount: number;
    invalidCount: number;
    unsupportedCount: number;
    firstInvalidSequence: number | null;
    affectedEventId: string | null;
    failureCategory: string | null;
    summaryMessage: string;
  } | null;
  signingConfigured: boolean;
  signingAlgorithm: string | null;
  reconciliationSummary: {
    reportsMissing: number;
    reviewsMissing: number;
    measurementsMissing: number;
    interventionsMissing: number;
  };
  securityNotice: string;
}

export interface ReconciliationResponse {
  ok: boolean;
  reconciliation: {
    reports: { totalCanonical: number; ledgeredCount: number; missingIds: string[] };
    verificationReviews: { totalCanonical: number; ledgeredCount: number; missingIds: string[] };
    scientificMeasurements: { totalCanonical: number; ledgeredCount: number; missingIds: string[] };
    interventions: { totalCanonical: number; ledgeredCount: number; missingIds: string[] };
    pendingOutboxCount: number;
    failedOutboxCount: number;
  };
}

export function fetchLedgerStatus() {
  return apiRequest<LedgerStatusResponse>('/evidence/ledger/status');
}

export function fetchLedgerDashboard() {
  return apiRequest<LedgerDashboardResponse>('/evidence/ledger/dashboard', { requireAuth: true });
}

export function listLedgerEvents(filters: {
  eventType?: string;
  sourceType?: string;
  sourceRecordId?: string;
  actorId?: string;
  search?: string;
  fromIso?: string;
  toIso?: string;
  order?: 'asc' | 'desc';
  limit?: number;
  offset?: number;
}) {
  const qs = new URLSearchParams();
  Object.entries(filters).forEach(([k, v]) => {
    if (v !== undefined && v !== null && String(v).trim() !== '') {
      qs.set(k, String(v));
    }
  });
  return apiRequest<{
    ok: boolean;
    events: EvidenceLedgerRecord[];
    pagination: { total: number; limit: number; offset: number; order: 'asc' | 'desc'; hasMore: boolean };
  }>(`/evidence/ledger/events?${qs.toString()}`, { requireAuth: true });
}

export function getLedgerEventDetail(eventId: string) {
  return apiRequest<{
    ok: boolean;
    event: EvidenceLedgerRecord;
    verification: VerificationResult;
    relatedEvents: Array<{
      id: string;
      sequenceNumber: number;
      eventType: string;
      recordedAt: string;
      currentHash: string;
    }>;
    sourceExists: boolean;
  }>(`/evidence/ledger/events/${encodeURIComponent(eventId)}`, { requireAuth: true });
}

export function runLedgerVerification(params: {
  mode: VerificationMode;
  eventId?: string;
  startSeq?: number;
  endSeq?: number;
  sourceType?: string;
  sourceRecordId?: string;
  checkpointId?: string;
}) {
  const qs = new URLSearchParams({ mode: params.mode });
  if (params.eventId) qs.set('eventId', params.eventId);
  if (params.startSeq !== undefined) qs.set('startSeq', String(params.startSeq));
  if (params.endSeq !== undefined) qs.set('endSeq', String(params.endSeq));
  if (params.sourceType) qs.set('sourceType', params.sourceType);
  if (params.sourceRecordId) qs.set('sourceRecordId', params.sourceRecordId);
  if (params.checkpointId) qs.set('checkpointId', params.checkpointId);
  return apiRequest<{ ok: boolean; verification: VerificationResult }>(
    `/evidence/ledger/verify?${qs.toString()}`,
    { requireAuth: true },
  );
}

export function listLedgerVerifications(limit = 20) {
  return apiRequest<{
    ok: boolean;
    verifications: Array<Omit<VerificationResult, 'findings'> & { triggeredByUid: string }>;
  }>(`/evidence/ledger/verifications?limit=${limit}`, { requireAuth: true });
}

export function listLedgerCheckpoints() {
  return apiRequest<{
    ok: boolean;
    signingConfigured: boolean;
    signingAlgorithm: string | null;
    publicKeyFingerprint: string | null;
    checkpoints: CheckpointRecord[];
  }>('/evidence/ledger/checkpoints', { requireAuth: true });
}

export function createLedgerCheckpoint() {
  return apiRequest<{
    ok: boolean;
    checkpoint: CheckpointRecord;
    verification: VerificationResult;
    signingConfigured: boolean;
  }>('/evidence/ledger/checkpoints', { method: 'POST', requireAuth: true });
}

export function verifyLedgerCheckpoint(checkpointId: string) {
  return apiRequest<{
    ok: boolean;
    checkpoint: CheckpointRecord;
    signature: { valid: boolean; status: string; message: string };
    chainVerification: VerificationResult;
    overallStatus: string;
  }>(`/evidence/ledger/checkpoints/${encodeURIComponent(checkpointId)}/verify`, {
    method: 'POST',
    requireAuth: true,
  });
}

export function fetchLedgerReconciliation() {
  return apiRequest<ReconciliationResponse>('/evidence/ledger/reconciliation', { requireAuth: true });
}

export function listLedgerBackups() {
  return apiRequest<{ ok: boolean; backups: LedgerBackupRecord[] }>('/evidence/ledger/backups', {
    requireAuth: true,
  });
}

export function createLedgerBackup() {
  return apiRequest<{ ok: boolean; backup: LedgerBackupRecord }>('/evidence/ledger/backups', {
    method: 'POST',
    requireAuth: true,
  });
}

export function verifyLedgerBackup(backupId: string) {
  return apiRequest<{
    ok: boolean;
    backup: LedgerBackupRecord;
    fileExists: boolean;
    sha256Matches: boolean;
    actualSha256: string | null;
    sqliteIntegrityOk: boolean;
    ledgerVerification: VerificationResult | null;
    okVerify?: boolean;
  }>(`/evidence/ledger/backups/${encodeURIComponent(backupId)}/verify`, {
    method: 'POST',
    requireAuth: true,
  });
}

export function listLedgerOutbox() {
  return apiRequest<{ ok: boolean; items: OutboxRecord[] }>('/evidence/ledger/outbox', {
    requireAuth: true,
  });
}

export function retryLedgerOutbox() {
  return apiRequest<{ ok: boolean; processed: number; committed: number; failed: number }>(
    '/evidence/ledger/outbox/retry',
    { method: 'POST', requireAuth: true },
  );
}

export function listLedgerSecurityEvents() {
  return apiRequest<{ ok: boolean; events: LedgerSecurityEventRecord[] }>(
    '/evidence/ledger/security-events?limit=100',
    { requireAuth: true },
  );
}

export function listLedgerExports() {
  return apiRequest<{ ok: boolean; exports: LedgerExportArtifactRecord[] }>(
    '/evidence/ledger/exports',
    { requireAuth: true },
  );
}

export function createLedgerExport(payload: {
  format: 'JSON' | 'CSV' | 'REPORT_TXT';
  startSeq?: number;
  endSeq?: number;
  sourceType?: string;
  sourceRecordId?: string;
}) {
  return apiRequest<{ ok: boolean; artifact: LedgerExportArtifactRecord }>('/evidence/ledger/export', {
    method: 'POST',
    body: payload,
    requireAuth: true,
  });
}

export async function downloadLedgerExport(artifact: LedgerExportArtifactRecord): Promise<void> {
  const token = await getAuthTokenOrNull();
  const headers: Record<string, string> = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await demoAwareFetch(`/api/v1/evidence/ledger/exports/${encodeURIComponent(artifact.id)}/download`, {
    method: 'GET',
    headers,
  });
  if (!res.ok) {
    throw new Error(`Export download failed (HTTP ${res.status}).`);
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = artifact.fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function getSourceRouteLink(sourceType: string, sourceRecordId: string): string | null {
  switch (sourceType) {
    case 'citizen_report':
      return `/app/reports/${encodeURIComponent(sourceRecordId)}`;
    case 'scientific_measurement':
      return `/app/science/measurements`;
    case 'verification_decision':
      return `/app/verification`;
    case 'intervention':
      return `/app/impact/baci`;
    case 'hydrology_analysis':
      return `/app/monitoring/hydrology`;
    case 'satellite_analysis':
      return `/app/monitoring/satellite`;
    case 'soil_sample':
      return `/app/monitoring/soil`;
    case 'sensor_device':
      return `/app/monitoring/sensors`;
    case 'comparison_dataset':
      return `/app/impact/comparison`;
    default:
      return null;
  }
}

export function mapVerificationBadgeTone(
  status: string,
): 'success' | 'error' | 'warning' | 'info' | 'neutral' {
  switch (status) {
    case 'VERIFIED':
      return 'success';
    case 'TAMPER_DETECTED':
    case 'VERIFICATION_ERROR':
      return 'error';
    case 'UNSIGNED_CHECKPOINT':
    case 'VERIFICATION_INCOMPLETE':
    case 'UNSUPPORTED_SCHEMA':
      return 'warning';
    case 'UNVERIFIED':
      return 'neutral';
    default:
      return 'info';
  }
}

export function formatVerificationStatusLabel(status: string): string {
  return status.replace(/_/g, ' ');
}

export function truncateHash(hash: string | null | undefined, head = 12, tail = 8): string {
  if (!hash) return '—';
  if (hash.length <= head + tail + 3) return hash;
  return `${hash.slice(0, head)}…${hash.slice(-tail)}`;
}
