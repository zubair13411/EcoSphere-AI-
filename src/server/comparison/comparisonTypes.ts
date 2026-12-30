export type ComparisonGroupStatus =
  | 'DRAFT'
  | 'IN_REVIEW'
  | 'APPROVED'
  | 'REJECTED'
  | 'CHANGES_REQUESTED'
  | 'ARCHIVED';

export type ComparisonSiteRole = 'TREATMENT' | 'CANDIDATE_COMPARISON' | 'APPROVED_COMPARISON' | 'REJECTED_COMPARISON';

export type ComparabilityEligibility =
  | 'ELIGIBLE'
  | 'PROVISIONALLY_ELIGIBLE'
  | 'REQUIRES_REVIEW'
  | 'INSUFFICIENT_DATA'
  | 'INELIGIBLE'
  | 'ASSESSMENT_UNAVAILABLE';

export type DimensionKey =
  | 'geographic'
  | 'hydrological'
  | 'temporal'
  | 'parameter'
  | 'dataQuality'
  | 'environmental'
  | 'interventionExposure'
  | 'baselineTrend';

export type DimensionStatus =
  | 'PASS'
  | 'WARN'
  | 'FAIL'
  | 'INSUFFICIENT_DATA'
  | 'UNAVAILABLE';

export interface ComparabilityThresholds {
  minBeforeObservations: number;
  minAfterObservations: number;
  maxDistanceKm: number;
  minTemporalOverlapRatio: number;
  eligibleScoreThreshold: number;
  provisionalScoreThreshold: number;
  requireValidatedQa: boolean;
  excludeExpiredCalibration: boolean;
  minBaselineCorrelationPairs: number;
}

export interface ComparabilityWeights {
  geographic: number;
  hydrological: number;
  temporal: number;
  parameter: number;
  dataQuality: number;
  environmental: number;
  interventionExposure: number;
  baselineTrend: number;
}

export const DEFAULT_COMPARABILITY_THRESHOLDS: ComparabilityThresholds = {
  minBeforeObservations: 3,
  minAfterObservations: 3,
  maxDistanceKm: 100,
  minTemporalOverlapRatio: 0.5,
  eligibleScoreThreshold: 0.72,
  provisionalScoreThreshold: 0.55,
  requireValidatedQa: false,
  excludeExpiredCalibration: true,
  minBaselineCorrelationPairs: 4,
};

export const DEFAULT_COMPARABILITY_WEIGHTS: ComparabilityWeights = {
  geographic: 0.1,
  hydrological: 0.2,
  temporal: 0.18,
  parameter: 0.14,
  dataQuality: 0.14,
  environmental: 0.08,
  interventionExposure: 0.1,
  baselineTrend: 0.06,
};

export interface DisqualifierFlag {
  code:
    | 'HYDROLOGICAL_SPILLOVER'
    | 'INCOMPATIBLE_PARAMETER'
    | 'UNSUPPORTED_UNIT_CONVERSION'
    | 'INTERVENTION_EXPOSURE_CONFLICT'
    | 'ZERO_ELIGIBLE_OBSERVATIONS'
    | 'MISSING_TREATMENT_REFERENCE'
    | 'MISSING_PROVENANCE';
  dimension: DimensionKey;
  severity: 'HARD_DISQUALIFIER';
  message: string;
}

export interface ComparabilityDimensionResult {
  key: DimensionKey;
  label: string;
  score: number | null; // 0..1 when computable, null when unavailable/insufficient
  weight: number;
  status: DimensionStatus;
  method: string;
  sourceData: string;
  completeness: number; // 0..1
  reasoning: string;
  missingInformation: string[];
  disqualifyingCondition: string | null;
  metrics: Record<string, unknown>;
}

export interface CanonicalSiteSummary {
  siteId: string;
  sourceEntity: 'impact_sites' | 'monitoring_stations' | 'environmental_devices' | 'soil_sites';
  siteCode: string;
  name: string;
  category: 'water' | 'soil' | 'air' | 'multi' | 'impact';
  region: string;
  lat: number | null;
  lng: number | null;
  watershedId: string | null;
  f04ConnectivityId: string | null;
  hydrologicalPosition: string;
  roleHint: string;
  landCoverSummary: string;
  privacyMode: string;
  availableParameters: string[];
  measurementCount: number;
  validatedCount: number;
  earliestMeasuredAt: string | null;
  latestMeasuredAt: string | null;
  notes: string;
}

export interface CanonicalMeasurementView {
  id: string;
  deviceId: string;
  siteId: string;
  sampleId: string;
  parameter: string;
  measuredAtUtc: string;
  originalValue: number | null;
  originalUnit: string;
  canonicalValue: number | null;
  canonicalUnit: string;
  conversionApplied: boolean;
  conversionFormula: string;
  qaStatus: string;
  calibrationStatus: string;
  uncertaintySd: number | null;
  dataOrigin: string;
  sourceSystem: string;
  flags: string[];
  turbidityConventionWarning?: string;
}

export interface ComparisonGroupRecord {
  id: string;
  ownerUid: string;
  ownerDisplay: string;
  name: string;
  description: string;
  studyRef: string;
  interventionId: string | null;
  objective: string;
  parameterCode: string;
  canonicalUnit: string;
  beforeStart: string;
  beforeEnd: string;
  afterStart: string;
  afterEnd: string;
  timezone: string;
  f04ConnectivityId: string | null;
  inclusionCriteria: Record<string, unknown>;
  thresholds: ComparabilityThresholds;
  weights: ComparabilityWeights;
  status: ComparisonGroupStatus;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface ComparisonGroupSiteRecord {
  id: string;
  groupId: string;
  siteId: string;
  sourceEntity: CanonicalSiteSummary['sourceEntity'];
  siteName: string;
  siteRole: ComparisonSiteRole;
  addedByUid: string;
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export interface ComparisonAssessmentRecord {
  id: string;
  groupId: string;
  siteId: string;
  treatmentSiteId: string | null;
  assessmentVersion: number;
  scoringModelVersion: string;
  aggregateScore: number | null;
  effectiveWeightSum: number;
  eligibilityStatus: ComparabilityEligibility;
  baselineEvidenceStatus: 'EVALUATED' | 'INSUFFICIENT_BASELINE_EVIDENCE';
  disqualifiers: DisqualifierFlag[];
  dimensions: ComparabilityDimensionResult[];
  thresholds: ComparabilityThresholds;
  weights: ComparabilityWeights;
  warnings: string[];
  missingInformation: string[];
  assessedByUid: string;
  assessedAt: string;
  isCurrent: boolean;
}

export interface ObservationDecisionEntry {
  measurementId: string;
  siteId: string;
  siteRole: 'TREATMENT' | 'CONTROL';
  period: 'BEFORE' | 'AFTER' | 'OUTSIDE_WINDOW';
  measuredAtUtc: string;
  parameter: string;
  originalValue: number | null;
  originalUnit: string;
  canonicalValue: number | null;
  canonicalUnit: string;
  conversionApplied: boolean;
  conversionFormula: string;
  qaStatus: string;
  calibrationStatus: string;
  uncertaintySd: number | null;
  dataOrigin: string;
  decision: 'INCLUDED' | 'EXCLUDED';
  reasonCode: string | null;
  reasonDetail: string | null;
  ruleVersion: string;
}

export interface ComparisonCoverageSummary {
  totalDiscoveredRecords: number;
  includedRecords: number;
  excludedRecords: number;
  missingValueRecords: number;
  duplicateRecords: number;
  treatmentBeforeCount: number;
  treatmentAfterCount: number;
  controlBeforeCount: number;
  controlAfterCount: number;
  unitCompatibilityStatus: 'COMPATIBLE' | 'CONVERTED_WITH_RULES' | 'CONFLICT_DETECTED' | 'NO_DATA';
  qaStatusDistribution: Record<string, number>;
  exclusionReasonDistribution: Record<string, number>;
  dateCoverageStart: string | null;
  dateCoverageEnd: string | null;
  overallCompletenessRatio: number;
  siteCoverage: Array<{
    siteId: string;
    siteRole: 'TREATMENT' | 'CONTROL';
    total: number;
    included: number;
    excluded: number;
    beforeIncluded: number;
    afterIncluded: number;
  }>;
}

export type ComparisonDatasetStatus =
  | 'DRAFT'
  | 'IN_REVIEW'
  | 'APPROVED'
  | 'REJECTED'
  | 'CHANGES_REQUESTED'
  | 'SUPERSEDED';

export type F07HandoffStatus =
  | 'NOT_SENT'
  | 'READY'
  | 'HANDED_OFF'
  | 'BLOCKED';

export interface ComparisonDatasetRecord {
  id: string;
  groupId: string;
  version: number;
  name: string;
  parameterCode: string;
  canonicalUnit: string;
  beforeStart: string;
  beforeEnd: string;
  afterStart: string;
  afterEnd: string;
  treatmentSiteIds: string[];
  comparisonSiteIds: string[];
  sourceAssessmentIds: string[];
  appliedFilters: Record<string, unknown>;
  coverageSummary: ComparisonCoverageSummary;
  qualityStatus: 'VERIFIED' | 'WARNINGS_PRESENT' | 'INCOMPLETE' | 'INELIGIBLE';
  status: ComparisonDatasetStatus;
  sha256: string;
  includedRefs: ObservationDecisionEntry[];
  excludedRefs: ObservationDecisionEntry[];
  provenance: Record<string, unknown>;
  f07HandoffStatus: F07HandoffStatus;
  f07DatasetId: string | null;
  f07EvaluationId: string | null;
  f07HandedOffAt: string | null;
  reviewedByUid: string | null;
  reviewedAt: string | null;
  reviewReason: string | null;
  createdByUid: string;
  createdAt: string;
  updatedAt: string;
}

export interface ComparisonReviewRecord {
  id: string;
  groupId: string;
  datasetId: string | null;
  action: 'SUBMIT_REVIEW' | 'APPROVE' | 'REJECT' | 'REQUEST_CHANGES' | 'F07_HANDOFF';
  decision: string;
  reason: string;
  actorUid: string;
  actorDisplay: string;
  actorRole: string;
  metadata: Record<string, unknown>;
  createdAt: string;
}

export interface ComparisonAuditEventRecord {
  id: string;
  groupId: string | null;
  datasetId: string | null;
  actorUid: string;
  actorDisplay: string;
  action: string;
  detail: Record<string, unknown>;
  createdAt: string;
}

export const COMPARISON_RULE_VERSION = 'f11-comparability-v1.0.0' as const;
export const F11_SCIENTIFIC_NOTICE =
  'A comparison-site designation is a scientific and operational decision backed by explicit evidence, never a decorative label. ' +
  'Hard disqualifiers (hydrological spillover, incompatible parameters, unsupported unit conversions, or direct intervention exposure) ' +
  'always override aggregate similarity scores. Non-significant baseline differences never prove parallel trends.';
