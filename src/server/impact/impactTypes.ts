export const BACI_SCIENTIFIC_DISCLAIMER =
  'BACI / Difference-in-Differences estimates represent quasi-experimental associations conditional on parallel trends, ' +
  'no spillover (SUTVA), comparable monitoring sites, and absence of concurrent unobserved confounders. ' +
  'Non-significant pre-trend tests never prove parallel trends, and synthetic test data must never be cited as real-world impact.';

export type InterventionStatus =
  | 'DRAFT'
  | 'PLANNED'
  | 'IMPLEMENTED'
  | 'MONITORING'
  | 'EVALUATED'
  | 'ARCHIVED';

export type InterventionType =
  | 'WASTEWATER_TREATMENT'
  | 'RIPARIAN_BUFFER'
  | 'DETENTION_BASIN'
  | 'SOLID_WASTE_CLEANUP'
  | 'INDUSTRIAL_DISCHARGE_CONTROL'
  | 'WETLAND_RESTORATION'
  | 'AIR_EMISSION_CONTROL'
  | 'SOIL_REMEDIATION'
  | 'POLICY_REGULATION'
  | 'OTHER';

export interface InterventionRecord {
  id: string;
  ownerUid: string;
  ownerDisplay: string;
  workspaceId: string;
  title: string;
  description: string;
  interventionType: InterventionType;
  status: InterventionStatus;
  implementationStartAt: string | null;
  implementationEndAt: string | null;
  locationLabel: string;
  lat: number | null;
  lng: number | null;
  crsEpsg: number;
  boundaryGeoJson: Record<string, unknown> | null;
  f04WatershedId: string | null;
  f04AnalysisRunId: string | null;
  f03AnalysisRunId: string | null;
  targetParameters: string[];
  expectedOutcomes: string[];
  evidenceMetadata: Record<string, unknown>;
  version: number;
  isArchived: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface InterventionEvidenceRecord {
  id: string;
  interventionId: string;
  ownerUid: string;
  evidenceType: string;
  title: string;
  description: string;
  sourceRef: string | null;
  capturedAt: string | null;
  sha256: string | null;
  metadata: Record<string, unknown>;
  createdAt: string;
}

export type SiteRoleHint = 'TREATMENT' | 'CONTROL' | 'REFERENCE' | 'UNASSIGNED';
export type HydrologicalPosition =
  | 'UPSTREAM'
  | 'DOWNSTREAM'
  | 'PAIRED_TRIBUTARY'
  | 'INDEPENDENT_WATERSHED'
  | 'WITHIN_INTERVENTION_ZONE'
  | 'UNKNOWN';

export interface ImpactSiteRecord {
  id: string;
  ownerUid: string;
  workspaceId: string;
  siteCode: string;
  name: string;
  roleHint: SiteRoleHint;
  lat: number | null;
  lng: number | null;
  crsEpsg: number;
  watershedId: string | null;
  f04ConnectivityId: string | null;
  hydrologicalPosition: HydrologicalPosition;
  baselineCharacteristics: Record<string, unknown>;
  landCoverSummary: string;
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export interface ObservationInputRecord {
  id: string;
  sourceTable: string;
  siteId: string;
  sampleId?: string;
  parameter: string;
  measuredAtUtc: string;
  value: number | null;
  unit: string;
  uncertaintySd?: number | null;
  qaStatus?: string;
  calibrationStatus?: string;
  flags?: string[];
  isSyntheticTestData?: boolean;
}

export interface ImpactObservationDatasetRecord {
  id: string;
  ownerUid: string;
  workspaceId: string;
  name: string;
  sourceType: 'CSV_IMPORT' | 'MANUAL_ENTRY' | 'SYNTHETIC_FIXTURE' | 'F05_SNAPSHOT';
  dataOriginLabel: string;
  isSyntheticTestData: boolean;
  parameterCode: string;
  originalUnit: string;
  canonicalUnit: string;
  recordCount: number;
  sha256: string;
  records: ObservationInputRecord[];
  metadata: Record<string, unknown>;
  createdAt: string;
}

export interface StudyPeriodInput {
  beforeStart: string;
  beforeEnd: string;
  afterStart: string;
  afterEnd: string;
  timezone?: string;
  seasonTag?: string;
  transitionPeriods?: Array<{
    startAt: string;
    endAt: string;
    label: string;
    reason?: string;
  }>;
}

export interface SiteAssignmentRecord {
  id: string;
  evaluationId: string;
  siteId: string;
  siteGroup: 'TREATMENT' | 'CONTROL';
  isPaired: boolean;
  pairGroupKey: string | null;
  comparabilityScore: number | null;
  comparabilityNotes: Record<string, unknown>;
  spilloverRisk: string;
  f04Relationship: string;
  createdAt: string;
}

export interface ImpactEvaluationRecord {
  id: string;
  interventionId: string;
  ownerUid: string;
  ownerDisplay: string;
  workspaceId: string;
  title: string;
  description: string;
  parameterCode: string;
  canonicalUnit: string;
  status: 'DRAFT' | 'COMPLETED' | 'INSUFFICIENT_DATA' | 'FAILED';
  version: number;
  parentEvaluationId: string | null;
  studyDesign: {
    studyPeriods: StudyPeriodInput;
    datasetIds: string[];
    includeF05Canonical: boolean;
    f05SiteFilter?: string[];
    confounders?: Array<{ category: string; note: string; period?: string }>;
  };
  modelConfig: {
    preferredModel: string;
    alpha: number;
    excludeWarnings: boolean;
    excludeExpiredCalibration: boolean;
    outlierMethod: 'NONE' | 'IQR' | 'ZSCORE';
    outlierThreshold: number;
    timeSeriesFrequency: 'D' | 'W' | 'M' | 'Q';
    nPermutations: number;
    nBootstrap: number;
    runSensitivity: boolean;
    manualExcludeIds?: string[];
  };
  dataOriginSummary: string;
  isSyntheticTestData: boolean;
  inputSnapshotSha256: string;
  randomSeed: number;
  engineName: string;
  engineVersion: string;
  f04ConnectivityId: string | null;
  f03AnalysisRunId: string | null;
  latestResultId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ImpactEvaluationResultRecord {
  id: string;
  evaluationId: string;
  version: number;
  inputSnapshotSha256: string;
  baciEstimate: number | null;
  baciStandardError: number | null;
  ciLower95: number | null;
  ciUpper95: number | null;
  testStatistic: number | null;
  degreesOfFreedom: number | null;
  pValue: number | null;
  relativeChangePct: number | null;
  primaryModelType: string;
  ecologicalDirection: string;
  interpretationCategory: string;
  interpretationSummary: string;
  causalQualification: string;
  groupSummaries: Record<string, unknown>;
  models: Record<string, Record<string, unknown>>;
  diagnostics: Record<string, unknown>;
  timeSeries: Record<string, unknown>;
  warnings: string[];
  limitations: string[];
  provenance: Record<string, unknown>;
  createdAt: string;
}

export interface ImpactAssumptionRecord {
  id: string;
  evaluationId: string;
  resultId: string | null;
  assumptionCode: string;
  title: string;
  status: string;
  evidenceSummary: string;
  metrics: Record<string, unknown>;
  limitations: string[];
  assessedBy: string;
  createdAt: string;
}

export interface ImpactSensitivityRunRecord {
  id: string;
  evaluationId: string;
  ownerUid: string;
  scenarioLabel: string;
  scenarioType: string;
  config: Record<string, unknown>;
  estimate: number | null;
  standardError: number | null;
  ciLower95: number | null;
  ciUpper95: number | null;
  pValue: number | null;
  deltaFromPrimary: number | null;
  directionConsistent: boolean | null;
  includedN: number;
  status: string;
  details: Record<string, unknown>;
  createdAt: string;
}

export interface ImpactHistoryEventRecord {
  id: string;
  evaluationId: string;
  version: number;
  eventType: string;
  actorUid: string;
  actorDisplay: string;
  summary: string;
  snapshotSha256: string;
  resultId: string | null;
  metadata: Record<string, unknown>;
  createdAt: string;
}

export interface ImpactReportArtifactRecord {
  id: string;
  evaluationId: string;
  resultId: string | null;
  ownerUid: string;
  format: 'CSV' | 'JSON' | 'PDF';
  fileName: string;
  safeStorageName: string;
  mimeType: string;
  sizeBytes: number;
  sha256: string;
  metadata: Record<string, unknown>;
  createdAt: string;
}

export interface ImpactAuditEventRecord {
  id: string;
  evaluationId: string | null;
  interventionId: string | null;
  actorUid: string;
  actorDisplay: string;
  action: string;
  detail: Record<string, unknown>;
  createdAt: string;
}

export interface BaciObservationSelectionRecord {
  id: string;
  evaluationId: string;
  resultId: string | null;
  sourceTable: string;
  sourceRecordId: string;
  siteId: string;
  siteGroup: string;
  periodRole: string;
  measuredAtUtc: string;
  originalValue: number | null;
  originalUnit: string | null;
  canonicalValue: number | null;
  canonicalUnit: string | null;
  uncertaintySd: number | null;
  qaStatus: string;
  calibrationStatus: string;
  isSyntheticTestData: boolean;
  status: 'INCLUDED' | 'EXCLUDED';
  exclusionReason: string | null;
  flags: string[];
  createdAt: string;
}
