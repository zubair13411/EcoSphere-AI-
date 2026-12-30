export type AnomalyType =
  | 'ENVIRONMENTAL_SIGNAL_ANOMALY'
  | 'SENSOR_STUCK'
  | 'SENSOR_DRIFT'
  | 'SENSOR_SPIKE'
  | 'SENSOR_NOISE'
  | 'COLLECTIVE_SHIFT'
  | 'MULTIVARIATE_ANOMALY'
  | 'DATA_QUALITY_ANOMALY'
  | 'TELEMETRY_GAP';

export type AnomalyDetectionMethod =
  | 'ROBUST_MAD'
  | 'EWMA'
  | 'CUSUM'
  | 'ISOLATION_FOREST'
  | 'MULTIVARIATE'
  | 'SENSOR_HEALTH';

export type AnomalyInterpretationStatus =
  | 'CANDIDATE'
  | 'UNDER_REVIEW'
  | 'LIKELY_ENVIRONMENTAL_SIGNAL'
  | 'LIKELY_SENSOR_ISSUE'
  | 'FALSE_POSITIVE'
  | 'INSUFFICIENT_EVIDENCE'
  | 'RESOLVED';

export type AnomalyEventStatus = 'OPEN' | 'ACKNOWLEDGED' | 'RESOLVED';

export type AnomalyReviewPriority = 'LOW' | 'MODERATE' | 'HIGH';

export type ModelBaselineStatus =
  | 'NOT_INITIALIZED'
  | 'COLLECTING_HISTORY'
  | 'INSUFFICIENT_DATA'
  | 'READY'
  | 'DEGRADED'
  | 'STALE'
  | 'REQUIRES_RECALIBRATION'
  | 'DISABLED';

export interface AnomalyEventRecord {
  id: string;
  eventFingerprint: string;
  deviceId: string;
  ownerUid: string;
  sourceMeasurementId: string;
  measurementType: string;
  unit: string;
  anomalyType: AnomalyType;
  detectionMethod: AnomalyDetectionMethod;
  anomalyScore: number;
  reviewPriority: AnomalyReviewPriority;
  interpretationStatus: AnomalyInterpretationStatus;
  eventStatus: AnomalyEventStatus;
  observedValue: number;
  baselineValue: number;
  deviation: number;
  baselineSampleCount: number;
  windowStart: string;
  windowEnd: string;
  firstDetectedAt: string;
  lastDetectedAt: string;
  linkedAlertId?: string | null;
  explanation: string;
  technicalDetails: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}

export interface AnomalyModelProfile {
  id: string;
  deviceId: string;
  measurementType: string;
  unit: string;
  baselineStatus: ModelBaselineStatus;
  baselineMedian: number;
  baselineMad: number;
  baselineSampleCount: number;
  baselineWindowStart: string;
  baselineWindowEnd: string;
  modelVersion: string;
  lastAnalysisAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface AnomalyAnalysisRunRecord {
  id: string;
  requestedByUid: string;
  deviceId: string;
  measurementType: string;
  analysisMode: 'REAL_TIME' | 'HISTORICAL_BATCH';
  algorithmsJson: string;
  parametersJson: string;
  inputSampleCount: number;
  eligibleSampleCount: number;
  excludedSampleCount: number;
  baselineStatus: ModelBaselineStatus;
  resultSummaryJson: string;
  modelVersion: string;
  executionStatus: 'COMPLETED' | 'FAILED' | 'INSUFFICIENT_DATA';
  startedAt: string;
  completedAt: string;
  errorCode?: string | null;
}

export interface AnomalyFeedbackRecord {
  id: string;
  eventId: string;
  actorUid: string;
  actorDisplay: string;
  decision: AnomalyInterpretationStatus;
  explanation: string;
  supportingMeasurementIds: string[];
  createdAt: string;
}

export interface RobustStatsResult {
  median: number;
  mad: number;
  iqr: number;
  sampleCount: number;
  min: number;
  max: number;
}
