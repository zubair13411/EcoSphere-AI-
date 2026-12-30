export const LEDGER_SCHEMA_VERSION = '1.0.0' as const;
export const CANONICALIZATION_VERSION = 'ecosphere-jcs-v1' as const;
export const HASH_CHAIN_VERSION = 'ecosphere-ledger-chain-v1' as const;
export const CHECKPOINT_SCHEMA_VERSION = '1.0.0' as const;
export const GENESIS_PREVIOUS_HASH = '0'.repeat(64);
export const LEDGER_IDENTIFIER = 'ecosphere-primary-evidence-ledger' as const;

export const SUPPORTED_SCHEMA_VERSIONS = new Set<string>([LEDGER_SCHEMA_VERSION]);
export const SUPPORTED_CANONICALIZATION_VERSIONS = new Set<string>([CANONICALIZATION_VERSION]);

export type LedgerSourceType =
  | 'citizen_report'
  | 'scientific_measurement'
  | 'verification_decision'
  | 'intervention'
  | 'hydrology_analysis'
  | 'satellite_analysis'
  | 'soil_sample'
  | 'sensor_device'
  | 'comparison_dataset'
  | 'evidence_ledger_correction';

export const ALLOWED_SOURCE_TYPES: readonly LedgerSourceType[] = [
  'citizen_report',
  'scientific_measurement',
  'verification_decision',
  'intervention',
  'hydrology_analysis',
  'satellite_analysis',
  'soil_sample',
  'sensor_device',
  'comparison_dataset',
  'evidence_ledger_correction',
] as const;

export type LedgerEventType =
  // Citizen reports
  | 'CITIZEN_REPORT_CREATED'
  | 'CITIZEN_REPORT_SUBMITTED'
  | 'CITIZEN_REPORT_UPDATED'
  | 'CITIZEN_REPORT_WITHDRAWN'
  | 'REPORT_EVIDENCE_UPLOADED'
  // Scientific measurements (F05)
  | 'MEASUREMENT_RECORDED'
  | 'MEASUREMENT_REVIEWED'
  | 'MEASUREMENT_VALIDATED'
  | 'MEASUREMENT_FLAGGED'
  | 'MEASUREMENT_REJECTED'
  | 'MEASUREMENT_CORRECTED'
  | 'MEASUREMENT_SUPERSEDED'
  // Verification decisions
  | 'VERIFICATION_DECISION_RECORDED'
  | 'VERIFICATION_DISPUTE_OPENED'
  | 'VERIFICATION_APPEAL_SUBMITTED'
  // Environmental interventions (F07)
  | 'INTERVENTION_CREATED'
  | 'INTERVENTION_APPROVED'
  | 'INTERVENTION_STARTED'
  | 'INTERVENTION_UPDATED'
  | 'INTERVENTION_COMPLETED'
  | 'INTERVENTION_EVALUATED'
  | 'INTERVENTION_CANCELLED'
  | 'INTERVENTION_SUPERSEDED'
  // Other supported EcoSphere evidence events
  | 'HYDROLOGY_ANALYSIS_RECORDED'
  | 'SATELLITE_ANALYSIS_RECORDED'
  | 'COMPARISON_DATASET_APPROVED'
  | 'COMPARISON_DATASET_REJECTED'
  // Explicit correction / superseding ledger event
  | 'LEDGER_EVENT_CORRECTED';

export const ALLOWED_EVENT_TYPES: readonly LedgerEventType[] = [
  'CITIZEN_REPORT_CREATED',
  'CITIZEN_REPORT_SUBMITTED',
  'CITIZEN_REPORT_UPDATED',
  'CITIZEN_REPORT_WITHDRAWN',
  'REPORT_EVIDENCE_UPLOADED',
  'MEASUREMENT_RECORDED',
  'MEASUREMENT_REVIEWED',
  'MEASUREMENT_VALIDATED',
  'MEASUREMENT_FLAGGED',
  'MEASUREMENT_REJECTED',
  'MEASUREMENT_CORRECTED',
  'MEASUREMENT_SUPERSEDED',
  'VERIFICATION_DECISION_RECORDED',
  'VERIFICATION_DISPUTE_OPENED',
  'VERIFICATION_APPEAL_SUBMITTED',
  'INTERVENTION_CREATED',
  'INTERVENTION_APPROVED',
  'INTERVENTION_STARTED',
  'INTERVENTION_UPDATED',
  'INTERVENTION_COMPLETED',
  'INTERVENTION_EVALUATED',
  'INTERVENTION_CANCELLED',
  'INTERVENTION_SUPERSEDED',
  'HYDROLOGY_ANALYSIS_RECORDED',
  'SATELLITE_ANALYSIS_RECORDED',
  'COMPARISON_DATASET_APPROVED',
  'COMPARISON_DATASET_REJECTED',
  'LEDGER_EVENT_CORRECTED',
] as const;

export const EVENT_TYPE_CATEGORY_MAP: Record<
  LedgerEventType,
  'citizen_reports' | 'measurements' | 'verifications' | 'interventions' | 'other'
> = {
  CITIZEN_REPORT_CREATED: 'citizen_reports',
  CITIZEN_REPORT_SUBMITTED: 'citizen_reports',
  CITIZEN_REPORT_UPDATED: 'citizen_reports',
  CITIZEN_REPORT_WITHDRAWN: 'citizen_reports',
  REPORT_EVIDENCE_UPLOADED: 'citizen_reports',
  MEASUREMENT_RECORDED: 'measurements',
  MEASUREMENT_REVIEWED: 'measurements',
  MEASUREMENT_VALIDATED: 'measurements',
  MEASUREMENT_FLAGGED: 'measurements',
  MEASUREMENT_REJECTED: 'measurements',
  MEASUREMENT_CORRECTED: 'measurements',
  MEASUREMENT_SUPERSEDED: 'measurements',
  VERIFICATION_DECISION_RECORDED: 'verifications',
  VERIFICATION_DISPUTE_OPENED: 'verifications',
  VERIFICATION_APPEAL_SUBMITTED: 'verifications',
  INTERVENTION_CREATED: 'interventions',
  INTERVENTION_APPROVED: 'interventions',
  INTERVENTION_STARTED: 'interventions',
  INTERVENTION_UPDATED: 'interventions',
  INTERVENTION_COMPLETED: 'interventions',
  INTERVENTION_EVALUATED: 'interventions',
  INTERVENTION_CANCELLED: 'interventions',
  INTERVENTION_SUPERSEDED: 'interventions',
  HYDROLOGY_ANALYSIS_RECORDED: 'other',
  SATELLITE_ANALYSIS_RECORDED: 'other',
  COMPARISON_DATASET_APPROVED: 'interventions',
  COMPARISON_DATASET_REJECTED: 'interventions',
  LEDGER_EVENT_CORRECTED: 'other',
};

export const LEDGER_TAMPER_EVIDENT_NOTICE =
  'EcoSphere AI Evidence Ledger is tamper-evident, not absolutely tamper-proof or a decentralized blockchain. Unauthorized edits, deletions, reordered rows, and hash mismatches are cryptographically detectable within the chain, and external signed checkpoint retention is required to defend against full-database rewrites by an attacker with unrestricted DB and key access.';

export interface EvidenceLedgerRecord {
  id: string;
  sequenceNumber: number;
  idempotencyKey: string | null;
  eventType: LedgerEventType;
  sourceType: LedgerSourceType;
  sourceRecordId: string;
  actorId: string;
  actorRole: string;
  occurredAt: string | null;
  recordedAt: string;
  schemaVersion: string;
  canonicalizationVersion: string;
  canonicalPayload: string;
  payloadHash: string;
  previousHash: string;
  currentHash: string;
  metadata: Record<string, unknown>;
  supersedesEventId: string | null;
}

export interface AppendEvidenceEventInput {
  id?: string;
  idempotencyKey?: string | null;
  eventType: LedgerEventType;
  sourceType: LedgerSourceType;
  sourceRecordId: string;
  actorId: string;
  actorRole: string;
  occurredAt?: string | null;
  payload: Record<string, unknown>;
  metadata?: Record<string, unknown>;
  supersedesEventId?: string | null;
}

export type IntegrityVerificationStatus =
  | 'VERIFIED'
  | 'TAMPER_DETECTED'
  | 'VERIFICATION_INCOMPLETE'
  | 'UNVERIFIED'
  | 'UNSUPPORTED_SCHEMA'
  | 'UNSIGNED_CHECKPOINT'
  | 'VERIFICATION_ERROR';

export type VerificationMode =
  | 'full'
  | 'single'
  | 'range'
  | 'source'
  | 'checkpoint'
  | 'post_restore';

export type FailureCategory =
  | 'INVALID_STRUCTURE'
  | 'UNSUPPORTED_SCHEMA_VERSION'
  | 'UNSUPPORTED_CANONICALIZATION_VERSION'
  | 'SEQUENCE_GAP_OR_ORDER'
  | 'DUPLICATE_SEQUENCE'
  | 'DUPLICATE_EVENT_ID'
  | 'INVALID_CANONICAL_PAYLOAD'
  | 'PAYLOAD_HASH_MISMATCH'
  | 'PREVIOUS_HASH_MISMATCH'
  | 'CURRENT_HASH_MISMATCH'
  | 'MISSING_TAIL_VS_CHECKPOINT'
  | 'CHECKPOINT_HASH_MISMATCH'
  | 'CHECKPOINT_SIGNATURE_INVALID'
  | 'ORPHANED_SOURCE_REFERENCE';

export interface EventVerificationFinding {
  sequenceNumber: number;
  eventId: string;
  status: 'VALID' | 'INVALID' | 'UNSUPPORTED';
  failureCategory?: FailureCategory;
  message?: string;
  expectedHash?: string | null;
  actualHash?: string | null;
}

export interface VerificationResult {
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
  expectedHash: string | null;
  actualHash: string | null;
  failureCategory: FailureCategory | null;
  summaryMessage: string;
  rangeStart: number | null;
  rangeEnd: number | null;
  sourceType: string | null;
  sourceRecordId: string | null;
  checkpointId: string | null;
  orphanedSourceReferences: Array<{
    eventId: string;
    sequenceNumber: number;
    sourceType: string;
    sourceRecordId: string;
  }>;
  findings: EventVerificationFinding[];
}

export interface CheckpointRecord {
  id: string;
  ledgerId: string;
  highestSequenceNumber: number;
  latestEventId: string | null;
  latestEventHash: string;
  eventCount: number;
  checkpointSchemaVersion: string;
  verificationStatus: IntegrityVerificationStatus;
  signatureStatus: 'SIGNED' | 'UNSIGNED';
  signatureAlgorithm: string | null;
  signatureB64: string | null;
  publicKeyFingerprint: string | null;
  storageFile: string | null;
  createdByUid: string;
  createdAt: string;
}

export interface OutboxRecord {
  id: string;
  idempotencyKey: string;
  eventType: LedgerEventType;
  sourceType: LedgerSourceType;
  sourceRecordId: string;
  payloadJson: string;
  actorId: string;
  actorRole: string;
  occurredAt: string | null;
  metadataJson: string;
  supersedesEventId: string | null;
  status: 'PENDING' | 'COMMITTED' | 'FAILED';
  attempts: number;
  lastError: string | null;
  committedEventId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface LedgerBackupRecord {
  id: string;
  snapshotDir: string;
  sqlitePath: string;
  sqliteSha256: string;
  sizeBytes: number;
  highestSequenceNumber: number;
  latestEventHash: string;
  sqliteIntegrityOk: boolean;
  ledgerVerificationStatus: IntegrityVerificationStatus;
  externalRetentionNote: string;
  createdByUid: string;
  createdAt: string;
}

export interface LedgerSecurityEventRecord {
  id: string;
  actorUid: string;
  actorRole: string;
  eventCategory: 'AUTH' | 'RBAC' | 'APPEND_ONLY' | 'TAMPER' | 'CHECKPOINT' | 'BACKUP' | 'EXPORT' | 'VALIDATION';
  action: string;
  outcome: 'ALLOWED' | 'REJECTED' | 'FAILED' | 'DETECTED';
  targetType: string | null;
  targetId: string | null;
  detail: Record<string, unknown>;
  createdAt: string;
}

export interface LedgerExportArtifactRecord {
  id: string;
  format: 'JSON' | 'CSV' | 'REPORT_TXT';
  fileName: string;
  safeStorageName: string;
  mimeType: string;
  sizeBytes: number;
  sha256: string;
  isCompleteLedger: boolean;
  eventCount: number;
  rangeStart: number | null;
  rangeEnd: number | null;
  checkpointId: string | null;
  createdByUid: string;
  createdAt: string;
}
