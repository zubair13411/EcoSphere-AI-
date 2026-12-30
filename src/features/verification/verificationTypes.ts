import type { Role, PersonaKey } from '../../app/roles';
import type { EnvironmentalCategory, ReportStatus, EvidenceItem } from '../../data/types';

export type VerificationPriority = 'URGENT' | 'HIGH' | 'NORMAL' | 'LOW';

export type ReviewDecisionChoice =
  | 'SUPPORT'
  | 'DO_NOT_SUPPORT'
  | 'INSUFFICIENT_EVIDENCE'
  | 'NEEDS_INFO'
  | 'DUPLICATE'
  | 'MISLEADING';

export interface VerificationCriterionResult {
  criterionKey: string;
  criterionLabel: string;
  passed: boolean;
  notes?: string;
}

export interface VerificationReviewRecord {
  id: string;
  verificationCaseId: string;
  reportId: string;
  reviewerId: string;
  reviewerPersonaKey: PersonaKey;
  reviewerRole: Role;
  reviewerDisplay: string;
  decision: ReviewDecisionChoice;
  criteriaResults: VerificationCriterionResult[];
  explanation: string;
  createdAt: string;
  isImmutable: boolean;
}

export interface EvidenceAssessmentDimension {
  dimensionKey: string;
  title: string;
  score: number; // 0 to 100
  status: 'EXCELLENT' | 'ADEQUATE' | 'LIMITED' | 'MISSING' | 'UNVERIFIABLE';
  detail: string;
}

export interface EvidenceAssessmentRecord {
  id: string;
  reportId: string;
  evidenceId: string;
  dimensions: EvidenceAssessmentDimension[];
  overallQuality: 'HIGH' | 'MEDIUM' | 'LOW' | 'INSUFFICIENT';
  limitations: string[];
  assessorId: string;
  assessorDisplay: string;
  createdAt: string;
}

export type TrustScoreConfidence = 'HIGH' | 'MEDIUM' | 'LOW' | 'INSUFFICIENT_DATA';
export type DataSufficiencyStatus = 'SUFFICIENT' | 'INSUFFICIENT' | 'PARTIAL';
export type TrustScoreBand = 'Limited' | 'Partial' | 'Strong' | 'Insufficient Data';

export interface TrustScoreComponentScores {
  evidenceCompleteness: number;
  sourceTraceability: number;
  measurementProvenance: number;
  independentCorroboration: number;
  temporalConsistency: number;
  geographicConsistency: number;
  reviewerQuality: number;
}

export interface TrustScoreRecord {
  id: string;
  reportId: string;
  score: number | null; // 0 to 100 or null if insufficient
  band?: TrustScoreBand;
  versionNumber?: number;
  confidence: TrustScoreConfidence;
  dataSufficiency: DataSufficiencyStatus;
  componentScores: TrustScoreComponentScores;
  explanation: string;
  algorithmVersion: string;
  calculatedAt: string;
  sourceRecordsCount: number;
}

export interface VerificationCaseRecord {
  id: string;
  reportId: string;
  reportVersion: number;
  status: 'QUEUED' | 'UNDER_REVIEW' | 'CONSENSUS_REACHED' | 'DISPUTED' | 'ESCALATED' | 'RESOLVED';
  assignedReviewerIds: string[];
  priority: VerificationPriority;
  category: EnvironmentalCategory;
  title: string;
  openedAt: string;
  updatedAt: string;
}

export interface VerificationAuditEventRecord {
  id: string;
  actorId: string;
  actorDisplay: string;
  action: string;
  targetId: string;
  previousState?: string;
  newState?: string;
  timestamp: string;
  reason: string;
  internalOnly?: boolean;
}

export interface DisputeRecord {
  id: string;
  reportId: string;
  submittedBy: string;
  submittedByDisplay: string;
  reason: string;
  additionalEvidenceIds: string[];
  status: 'OPEN' | 'UNDER_REVIEW' | 'RESOLVED_REOPENED' | 'DISMISSED';
  resolution?: string;
  createdAt: string;
  resolvedAt?: string;
}

export interface AnomalyFlagRecord {
  id: string;
  targetReportId: string;
  flagType:
    | 'REPEATED_EVIDENCE'
    | 'SUSPICIOUS_FREQUENCY'
    | 'COORDINATED_VOTING'
    | 'CONFLICT_OF_INTEREST'
    | 'DUPLICATE_PATTERN';
  severity: 'LOW' | 'MEDIUM' | 'HIGH';
  description: string;
  flaggedAt: string;
  resolved: boolean;
}
