/**
 * UI-Facing Data Model for EcoSphere AI.
 * Strictly aligned with Blueprint §12.0, §15, §20.6, §20.7, and §20.8.
 *
 * These types describe what the user interface displays and expects from any
 * repository adapter (demo today; Firebase / real APIs in future phases).
 * They are NOT a final backend database schema.
 */

import type { PersonaKey, Role } from '../app/roles';

export type { Role, PersonaKey };

/* ==========================================================================
   1. Shared Provenance & Domain Vocabulary (§20.6)
   ========================================================================== */

export type Origin =
  | 'MEASURED'
  | 'IMPORTED'
  | 'COMMUNITY_REPORTED'
  | 'CALCULATED'
  | 'INFERRED'
  | 'UNAVAILABLE';

export type ReviewState =
  | 'NOT_REVIEWED'
  | 'UNDER_REVIEW'
  | 'NEEDS_INFORMATION'
  | 'ADDITIONAL_INFORMATION_REQUESTED'
  | 'RESUBMITTED'
  | 'COMMUNITY_VERIFIED'
  | 'NOT_VERIFIED'
  | 'DUPLICATE'
  | 'WITHDRAWN';

export type Quality = 'GOOD' | 'SUSPECT' | 'POOR' | 'MISSING' | 'NOT_ASSESSED';

export type Confidence = 'LOW' | 'MEDIUM' | 'HIGH' | 'NOT_ASSESSED';

export type RiskLevel =
  | 'LOW'
  | 'MODERATE'
  | 'HIGH'
  | 'VERY_HIGH'
  | 'INSUFFICIENT_DATA';

export type StationStatus =
  | 'ONLINE'
  | 'DELAYED'
  | 'OFFLINE'
  | 'NEVER_CONNECTED'
  | 'DISABLED'
  | 'MANUAL';

export type DeviceMode = 'PHYSICAL' | 'SIMULATED';

export type ReportStatus =
  | 'DRAFT'
  | 'SUBMITTED'
  | 'UNDER_REVIEW'
  | 'NEEDS_INFORMATION'
  | 'ADDITIONAL_INFORMATION_REQUESTED'
  | 'RESUBMITTED'
  | 'VERIFIED'
  | 'COMMUNITY_VERIFIED'
  | 'REJECTED'
  | 'NOT_VERIFIED'
  | 'DUPLICATE'
  | 'WITHDRAWN';

export type InterventionStage =
  | 'DRAFT'
  | 'PROPOSED'
  | 'APPROVED'
  | 'IN_PROGRESS'
  | 'PAUSED'
  | 'COMPLETED'
  | 'CANCELLED';

export type InterventionVerification =
  | 'NOT_SUBMITTED'
  | 'UNDER_REVIEW'
  | 'NEEDS_INFORMATION'
  | 'COMMUNITY_VERIFIED'
  | 'NOT_VERIFIED';

export type MonitoringDomain = 'water' | 'air' | 'soil';

export type EnvironmentalCategory =
  | 'water'
  | 'air'
  | 'soil'
  | 'waste'
  | 'land'
  | 'trees'
  | 'biodiversity'
  | 'noise'
  | 'other';

export type MapLayerId =
  | 'water'
  | 'air'
  | 'soil'
  | 'reports'
  | 'stations'
  | 'trees'
  | 'interventions'
  | 'satellite';

/* ==========================================================================
   2. Location & Common Provenance Record Fields (§20.6)
   ========================================================================== */

export interface GeoLocation {
  lat: number;
  lng: number;
  precisionM: number;
  label: string;
  isApproximate?: boolean;
  areaCode?: string;
}

export interface DataProvenanceContext {
  origin: Origin;
  sourceName: string | null;
  observedAt: string;
  receivedAt?: string;
  isDemo: boolean;
  isSimulated: boolean;
  reviewState?: ReviewState;
  quality?: Quality;
  confidence?: Confidence;
  confidenceReason?: string;
  method?: string;
  instrument?: string;
  unavailableReason?: string;
}

export interface BaseDataRecord {
  id: string;
  origin: Origin;
  sourceName: string | null;
  observedAt: string;
  receivedAt?: string;
  location?: GeoLocation;
  isDemo: boolean;
  isSimulated: boolean;
  reviewState?: ReviewState;
  quality: Quality;
  confidence?: Confidence;
  confidenceReason?: string;
  method?: string;
  unavailableReason?: string;
}

/* ==========================================================================
   3. Domain Entity Records (§20.6 & §12.1–§12.16)
   ========================================================================== */

export interface MeasurementRecord extends BaseDataRecord {
  domain: MonitoringDomain;
  parameter: string;
  parameterCode: string;
  /** Explicitly null when missing or unavailable; NEVER coerced to 0. */
  value: number | null;
  unit: string;
  stationId: string;
  instrument?: string;
  averagingPeriod?: string;
  depthCm?: number;
  flagsReason?: string;
  referenceRangeLabel?: string;
  referenceMin?: number;
  referenceMax?: number;
}

export interface StationRecord extends BaseDataRecord {
  name: string;
  domain: MonitoringDomain;
  status: StationStatus;
  mode: DeviceMode;
  expectedIntervalS?: number;
  lastSeenAt?: string;
  parameters: string[];
  isPublic: boolean;
  calibrationDate?: string;
}

export interface DeviceRecord extends BaseDataRecord {
  name: string;
  type: string;
  mode: DeviceMode;
  stationId?: string;
  status: StationStatus;
  firmware?: string;
  batteryPct?: number | null;
  signalDbm?: number | null;
  lastMessageAt?: string;
  rejectedCount: number;
  protocol: 'MQTT' | 'HTTP' | 'MANUAL';
  topicPattern?: string;
}

export interface ObservationRecord extends BaseDataRecord {
  category: EnvironmentalCategory;
  title: string;
  summary: string;
  domain?: MonitoringDomain;
  measurementIds?: string[];
  reportId?: string;
}

export interface RiskIndicatorContribution {
  parameter: string;
  latestValue: number | null;
  unit: string;
  origin: Origin;
  quality: Quality;
  referenceRange: string | null;
  contribution: 'RAISES' | 'LOWERS' | 'NEUTRAL' | 'UNKNOWN';
  observedAt: string;
  isDemo: boolean;
  isSimulated: boolean;
}

export interface RiskAssessmentRecord extends BaseDataRecord {
  category: EnvironmentalCategory;
  title: string;
  level: RiskLevel;
  confidence: Confidence;
  confidenceReason: string;
  indicators: RiskIndicatorContribution[];
  inputsAvailable: string[];
  inputsUnavailable: string[];
  actions: string[];
  modelName?: string;
  modelVersion?: string;
  limitations: string;
  generatedAt: string;
}

export interface ForecastPoint {
  timestamp: string;
  observed: number | null;
  predicted: number | null;
  lower80?: number | null;
  upper80?: number | null;
  lower95?: number | null;
  upper95?: number | null;
  quality?: Quality;
}

export interface ForecastSeriesRecord extends BaseDataRecord {
  indicator: string;
  parameter: string;
  unit: string;
  horizon: '24h' | '7d' | '30d';
  points: ForecastPoint[];
  modelName: string;
  modelVersion: string;
  trainedThrough?: string;
  evaluation?: string;
  limitations: string;
}

export type ObservationFrequency = 'ONE_TIME' | 'REPEATED' | 'ONGOING' | 'UNKNOWN';

export type ReportLocationMethod =
  | 'manual_area'
  | 'map_pick'
  | 'browser_geolocation'
  | 'profile_area';

export type PublicLocationPrecisionMode =
  | 'area_only'
  | 'approximate_500m'
  | 'approximate_250m';

export interface ReportMeasurementEntry {
  id: string;
  parameter: string;
  /** Explicitly null when unknown or unmeasured; NEVER coerced to 0. */
  value: number | null;
  unit: string;
  source: 'manual_entry' | 'sensor_reference';
  isUnknown?: boolean;
  instrumentOrNote?: string;
}

export interface EvidenceItem {
  id: string;
  fileName: string;
  safeStorageName?: string;
  mimeType: string;
  sizeBytes: number;
  altText?: string;
  capturedAt?: string;
  uploadState: 'COMPLETE' | 'LOCAL_DEMO_ONLY' | 'FAILED';
  sha256?: string;
  validatedKind?: 'jpeg' | 'png' | 'webp' | 'pdf';
  exifStripped?: boolean;
  exifNotice?: string;
  originalBlobKey?: string;
  publicBlobKey?: string;
  uploadedByPersona?: PersonaKey;
}

export interface ReportHistoryEntry {
  id?: string;
  at: string;
  actorRole: Role | 'system';
  actorDisplay: string;
  action: string;
  fromStatus?: ReportStatus;
  toStatus?: ReportStatus;
  note?: string;
  internalOnly?: boolean;
}

export interface ReportReviewRecord {
  id: string;
  reportId: string;
  reviewerPersonaKey: PersonaKey;
  reviewerDisplay: string;
  decision: ReportStatus;
  publicFeedback?: string;
  internalNotes?: string;
  checklist: VerificationChecklistItem[];
  decidedAt: string;
}

export interface PotentialDuplicateCandidate {
  candidateReportId: string;
  candidateTitle: string;
  candidateStatus: ReportStatus;
  score: number;
  reasons: string[];
}

export interface CommunityReportRecord extends BaseDataRecord {
  title: string;
  category: EnvironmentalCategory;
  subcategory?: string;
  description: string;
  observationDate?: string;
  approximateTime?: string;
  frequency?: ObservationFrequency;
  observedImpact?: string;
  contextNotes?: string;
  measurements?: ReportMeasurementEntry[];
  evidence: EvidenceItem[];
  status: ReportStatus;
  ownerDisplay: string;
  ownerPersonaKey?: PersonaKey;
  publicPrecisionM: number;
  publicLocationPrecision?: PublicLocationPrecisionMode;
  locationMethod?: ReportLocationMethod;
  /**
   * Unmasked coordinates retained ONLY in internal storage for authorized owner / reviewer / admin views.
   * Must NEVER be exposed in public or sanitized community DTOs.
   */
  privateCoordinates?: GeoLocation;
  history: ReportHistoryEntry[];
  reviews?: ReportReviewRecord[];
  internalReviewerNotes?: string;
  publicFeedback?: string;
  rejectionReason?: string;
  withdrawalReason?: string;
  duplicateOf?: string;
  potentialDuplicates?: PotentialDuplicateCandidate[];
  interventionId?: string;
  updatedAt?: string;
  submittedAt?: string;
  resubmittedAt?: string;
  verifiedAt?: string;
  rejectedAt?: string;
  withdrawnAt?: string;
  lastAutosavedAt?: string;
}

export interface TrustScoreFactor {
  name: string;
  points: number;
  maxPoints: number;
  explanation: string;
}

export interface TrustScoreBreakdown {
  total: number;
  maxTotal: number;
  band: 'LOW' | 'MODERATE' | 'HIGH';
  factors: TrustScoreFactor[];
  rubricVersion: string;
}

export interface VerificationChecklistItem {
  criterion: string;
  met: boolean;
  note?: string;
}

export interface VerificationRecord extends BaseDataRecord {
  targetType: 'report' | 'observation' | 'intervention';
  targetId: string;
  targetTitle: string;
  decision: ReviewState;
  reason?: string;
  checklist: VerificationChecklistItem[];
  reviewerRole: Role;
  decidedAt: string;
  trustScore?: TrustScoreBreakdown;
}

export type TreeCondition =
  | 'HEALTHY_LOOKING'
  | 'STRESSED'
  | 'DAMAGED'
  | 'DEAD'
  | 'NOT_FOUND';

export interface TreeMaintenanceEntry {
  id: string;
  date: string;
  activity: 'watering' | 'mulching' | 'protection' | 'pruning' | 'other';
  notes: string;
  recordedBy: string;
}

export interface TreeRecord extends BaseDataRecord {
  treeCode: string;
  speciesCommon?: string;
  speciesScientific?: string;
  idCertainty: 'CERTAIN' | 'PROBABLE' | 'UNKNOWN';
  plantedOn?: string;
  condition: TreeCondition;
  heightM?: number | null;
  diameterCm?: number | null;
  maintenance: TreeMaintenanceEntry[];
}

export interface InterventionMilestone {
  id: string;
  title: string;
  dueDate: string;
  ownerDisplay: string;
  completed: boolean;
}

export interface InterventionIndicator {
  name: string;
  unit: string;
  method: string;
  before: number | null;
  after: number | null;
  origin: Origin;
  isDemo: boolean;
  isSimulated: boolean;
}

export interface InterventionRecord extends BaseDataRecord {
  title: string;
  category: EnvironmentalCategory;
  problem: string;
  action: string;
  linkedEvidence: string[];
  leadDisplay: string;
  participantsCount: number;
  resources: { item: string; quantity: string; status: 'ESTIMATED' | 'CONFIRMED' }[];
  start: string;
  end: string;
  milestones: InterventionMilestone[];
  stage: InterventionStage;
  verificationState: InterventionVerification;
  indicators: InterventionIndicator[];
}

export interface ImpactRecord extends BaseDataRecord {
  title: string;
  category?: EnvironmentalCategory;
  indicator: string;
  unit: string;
  evidenceType: 'MEASURED' | 'CALCULATED' | 'ESTIMATED';
  before: number | null;
  after: number | null;
  period: string;
  interventionId?: string;
  contributorsCount?: number;
  verificationState: InterventionVerification;
  limitations: string;
}

export interface ImagerySceneRecord extends BaseDataRecord {
  provider: string;
  mission?: string;
  acquiredAt: string;
  resolutionM: number;
  cloudPct?: number | null;
  licence: string;
  attribution: string;
  layerType: 'TRUE_COLOUR' | 'NDVI' | 'LAND_COVER' | 'CHANGE';
}

export type ResearchCategory =
  | 'Water Quality'
  | 'Air Pollution'
  | 'Soil Health'
  | 'Climate & Weather'
  | 'Biodiversity'
  | 'Deforestation & Land'
  | 'Waste Management'
  | 'Environmental Monitoring'
  | 'Remote Sensing'
  | 'Environmental AI & Predictive Analytics';

export interface ResearchVariableDefinition {
  name: string;
  description: string;
  unit: string;
  type: 'number' | 'string' | 'timestamp' | 'code';
  missingCode: string;
}

export interface ResearchFileAsset {
  name: string;
  format: string;
  sizeLabel: string;
  isAvailable: boolean;
}

export interface ResearchItemRecord extends BaseDataRecord {
  type: 'article' | 'report' | 'dataset' | 'project' | 'publication';
  title: string;
  authors: string[];
  publishedOn?: string;
  peerReviewStatus: 'Peer-reviewed' | 'Preprint' | 'Platform sample — not peer-reviewed';
  licence: string;
  abstract: string;
  variables?: string[];
  coverage?: string;
  researchCategory?: ResearchCategory;
  region?: string;
  year?: number;
  availability?: 'Metadata only' | 'Open sample' | 'Request required';
  sourceUrl?: string | null;
  hasBrokenSourceLink?: boolean;
  doi?: string | null;
  collectionMethod?: string;
  updateFrequency?: string;
  lastUpdated?: string;
  limitations?: string;
  versions?: Array<{ version: string; date: string; summary: string }>;
  variableDictionary?: ResearchVariableDefinition[];
  previewRows?: Array<Record<string, string | number | null>>;
  files?: ResearchFileAsset[];
  bodySections?: Array<{ id: string; heading: string; paragraphs: string[] }>;
  figures?: Array<{ caption: string; description: string; isIllustrative: boolean }>;
  references?: string[];
  relatedDatasetIds?: string[];
  relatedInterventionIds?: string[];
  researcherIds?: string[];
  projectAim?: string;
  projectStatus?: 'Planned' | 'Active' | 'Paused' | 'Completed';
  projectTeam?: Array<{ name: string; role: string; affiliation: string }>;
  projectMilestones?: Array<{ date: string; title: string; state: 'done' | 'in_progress' | 'planned' }>;
  projectOutputs?: Array<{ title: string; type: string; route: string }>;
}

export interface ResearcherProfileRecord {
  id: string;
  name: string;
  selfDeclaredAffiliation: string;
  expertise: string[];
  bio: string;
  regionFocus: string;
  authoredItemIds: string[];
  isDemo: boolean;
  note?: string;
}

export interface NotificationRecord {
  id: string;
  eventKey?: string;
  type: 'verification' | 'station' | 'intervention' | 'system' | 'report';
  title: string;
  summary: string;
  link: string;
  createdAt: string;
  readAt?: string;
  isDemo: boolean;
  recipientPersonaKey?: PersonaKey;
  reportId?: string;
  emailDeliveryStatus?: 'UNAVAILABLE' | 'NOT_SENT_PREFERENCE_OFF' | 'QUEUED';
}

/* ==========================================================================
   4. Repository Query & Result Types
   ========================================================================== */

export interface RepositoryQueryOptions {
  areaCode?: string;
  domain?: MonitoringDomain;
  category?: EnvironmentalCategory;
  origin?: Origin;
  quality?: Quality;
  reviewState?: ReviewState;
  includeSimulated?: boolean;
  simulateDelayMs?: number;
  simulateFailure?: 'network' | 'unavailable';
  forceEmpty?: boolean;
}

export interface MapFeatureMarker {
  id: string;
  layer: MapLayerId;
  title: string;
  subtitle?: string;
  location: GeoLocation;
  origin: Origin;
  reviewState?: ReviewState;
  quality: Quality;
  stationStatus?: StationStatus;
  deviceMode?: DeviceMode;
  isDemo: boolean;
  isSimulated: boolean;
  observedAt: string;
  sourceName: string | null;
  latestMetric?: {
    parameter: string;
    value: number | null;
    unit: string;
  };
  linkedRoute: string;
}
