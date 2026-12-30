import type { Role } from '../app/roles';
import type {
  CommunityReportRecord,
  EnvironmentalCategory,
  ReportStatus,
} from '../data/types';
import type {
  DisputeRecord,
  EvidenceAssessmentRecord,
  ReviewDecisionChoice,
  TrustScoreRecord,
  VerificationCaseRecord,
  VerificationReviewRecord,
} from '../features/verification/verificationTypes';

export type AuthoritativeDataOrigin =
  | 'REAL_SENSOR_DATA'
  | 'OFFICIAL_EXTERNAL_DATA'
  | 'COMMUNITY_REPORTED_DATA'
  | 'MANUAL_OBSERVATION'
  | 'CALCULATED_DATA'
  | 'SIMULATED_DATA'
  | 'DEMO_DATA'
  | 'UNAVAILABLE_DATA';

export type MeasurementValidationStatus =
  | 'VALIDATED'
  | 'PENDING_VALIDATION'
  | 'SUSPECT'
  | 'INVALID'
  | 'UNCALIBRATED'
  | 'UNAVAILABLE';

export type CalibrationStatus =
  | 'VALIDATED'
  | 'EXPIRED'
  | 'UNCALIBRATED'
  | 'PENDING_VALIDATION';

export type DeviceProtocol = 'HTTPS_REST' | 'MQTT' | 'MANUAL' | 'PROVIDER_ADAPTER';

export type DeviceMode = 'PHYSICAL' | 'SIMULATED';

export type DeviceOperationalStatus =
  | 'ONLINE'
  | 'DELAYED'
  | 'OFFLINE'
  | 'NEVER_CONNECTED'
  | 'DISABLED'
  | 'MANUAL'
  | 'SIMULATING';

export interface AuthenticatedPrincipal {
  uid: string;
  email: string;
  emailVerified: boolean;
  displayName: string;
  roles: Role[];
  authSource: 'firebase-jwt' | 'test-harness';
}

export interface EnvironmentalDeviceRecord {
  deviceId: string;
  deviceName: string;
  deviceType: string;
  manufacturer: string;
  model: string;
  ownerUid: string;
  ownerDisplay: string;
  deploymentOrganization: string;
  category: EnvironmentalCategory | 'temperature' | 'humidity';
  mode?: DeviceMode;
  stationId?: string | null;
  stationName?: string | null;
  location: {
    lat: number;
    lng: number;
    precisionM: number;
    label: string;
    isApproximate: boolean;
  };
  privacyMode: 'public_approximate' | 'restricted_organization';
  installedAt: string;
  operationalStatus: DeviceOperationalStatus;
  lastCommunicationAt: string | null;
  firmwareVersion: string | null;
  batteryPct?: number | null;
  signalRssiDbm?: number | null;
  supportedMeasurements: Array<{
    measurementType: string;
    unit: string;
    minValid?: number;
    maxValid?: number;
    alertHighThreshold?: number;
    alertLowThreshold?: number;
    standardReference?: string;
  }>;
  parameterMappings?: Record<string, string>;
  unitMappings?: Record<string, string>;
  calibrationStatus: CalibrationStatus;
  activeCalibrationId: string | null;
  dataQualityStatus: MeasurementValidationStatus;
  protocol: DeviceProtocol;
  topicPattern: string | null;
  qos?: 0 | 1 | 2;
  credentialReference: string;
  expectedIntervalS: number;
  delayedMultiplier?: number;
  offlineMultiplier?: number;
  retiredAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CalibrationRecordInput {
  deviceId: string;
  calibrationDate: string;
  validUntil: string | null;
  method: string;
  referenceStandard: string;
  responsibleEntity: string;
  result: 'PASSED' | 'ADJUSTED' | 'FAILED' | 'UNVERIFIED';
  notes?: string;
  supportingDocumentRef?: string;
}

export interface CalibrationRecord extends CalibrationRecordInput {
  id: string;
  ownerUid: string;
  createdAt: string;
}

export interface TelemetryIngestPayload {
  deviceId: string;
  measurementId: string;
  measuredAt: string;
  measurementType: string;
  value: number | null;
  unit: string;
  sensorMetadata?: Record<string, string | number | boolean | null>;
  calibrationReference?: string | null;
  geographicReference?: {
    lat?: number;
    lng?: number;
    label?: string;
  };
  dataOrigin?: AuthoritativeDataOrigin;
  qualityFlags?: string[];
}

export interface StoredMeasurementRecord {
  id: string;
  deviceId: string;
  measurementId: string;
  ownerUid: string;
  measuredAt: string;
  receivedAt: string;
  measurementType: string;
  rawValue: number | null;
  unit: string;
  calibrationStatus: CalibrationStatus;
  calibrationReference: string | null;
  validationStatus: MeasurementValidationStatus;
  qualityFlags: string[];
  dataOrigin: AuthoritativeDataOrigin;
  sensorMetadata: Record<string, string | number | boolean | null>;
  geographicReference: {
    lat: number;
    lng: number;
    label: string;
  } | null;
  validationNotes: string[];
}

export type AlertConditionType =
  | 'THRESHOLD_EXCEEDANCE'
  | 'SUDDEN_CHANGE'
  | 'REPEATED_ABNORMAL'
  | 'COMM_FAILURE'
  | 'MISSING_TELEMETRY'
  | 'CALIBRATION_EXPIRED'
  | 'QUALITY_DEGRADATION'
  | 'ANOMALY_DETECTED'
  | 'SENSOR_DRIFT';

export type AlertSeverity = 'INFO' | 'WARNING' | 'HIGH';
export type AlertLifecycleStatus = 'OPEN' | 'ACKNOWLEDGED' | 'RESOLVED';

export interface EnvironmentalAlertRecord {
  id: string;
  deviceId: string;
  ownerUid: string;
  conditionType: AlertConditionType;
  severity: AlertSeverity;
  status: AlertLifecycleStatus;
  title: string;
  summary: string;
  standardReference: string;
  sourceMeasurementId: string | null;
  createdAt: string;
  updatedAt: string;
  acknowledgedByUid?: string;
  acknowledgedAt?: string;
  resolvedByUid?: string;
  resolvedAt?: string;
  resolutionNote?: string;
}

export interface ServerNotificationRecord {
  id: string;
  recipientUid: string;
  type: 'verification' | 'station' | 'intervention' | 'system' | 'report' | 'alert';
  title: string;
  summary: string;
  link: string;
  createdAt: string;
  readAt: string | null;
}

export interface ServerAuditEvent {
  id: string;
  actorUid: string;
  actorDisplay: string;
  action: string;
  targetType: string;
  targetId: string;
  reason: string;
  metadata: Record<string, unknown>;
  createdAt: string;
}

export interface BackendVerificationBundle {
  caseRecord: VerificationCaseRecord | null;
  reviews: VerificationReviewRecord[];
  assessment: EvidenceAssessmentRecord | null;
  trustScore: TrustScoreRecord | null;
  trustScoreHistory: TrustScoreRecord[];
  disputes: DisputeRecord[];
}

export interface BackendReportCreateInput {
  id?: string;
  title: string;
  category: EnvironmentalCategory;
  description: string;
  observedAt: string;
  publicPrecisionM?: number;
  publicLocationLabel: string;
  publicLat: number;
  publicLng: number;
  exactLat?: number;
  exactLng?: number;
  measurements?: CommunityReportRecord['measurements'];
  evidence?: CommunityReportRecord['evidence'];
  submitImmediately?: boolean;
}

export interface BackendReviewInput {
  decision: ReviewDecisionChoice;
  explanation: string;
  criteriaResults?: VerificationReviewRecord['criteriaResults'];
  publicFeedback?: string;
  internalNotes?: string;
}

export interface ApiReportSummary extends CommunityReportRecord {
  ownerUid: string;
  serverVersion: number;
  status: ReportStatus;
}
