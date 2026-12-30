import type { EnvironmentalCategory, InterventionStage, InterventionVerification, Origin, Quality } from '../../data/types';

export type F16Stage = InterventionStage;
export type F16VerificationState = InterventionVerification;

export interface InterventionMilestoneServer {
  id: string;
  interventionId: string;
  title: string;
  dueDate: string;
  ownerUid: string | null;
  ownerDisplay: string;
  completed: boolean;
  completedAt: string | null;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

export interface InterventionParticipantServer {
  id: string;
  interventionId: string;
  userUid: string;
  displayName: string;
  roleLabel: 'LEAD' | 'PARTICIPANT' | 'INVITED';
  joinedAt: string;
}

export interface InterventionResourceServer {
  id: string;
  interventionId: string;
  item: string;
  quantityPlanned: string;
  quantityUsed: string | null;
  status: 'ESTIMATED' | 'CONFIRMED';
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export interface InterventionIndicatorServer {
  id: string;
  interventionId: string;
  name: string;
  unit: string;
  method: string;
  before: number | null;
  after: number | null;
  measuredBeforeAt: string | null;
  measuredAfterAt: string | null;
  origin: Origin;
  isDemo: boolean;
  isSimulated: boolean;
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export type InterventionUpdateEntryType =
  | 'UPDATE'
  | 'STAGE_CHANGE'
  | 'MILESTONE'
  | 'VERIFICATION'
  | 'OUTCOME_SUBMITTED'
  | 'CANCELLED'
  | 'IMPACT_PUBLISHED'
  | 'EVIDENCE_ADDED';

export interface InterventionUpdateServer {
  id: string;
  interventionId: string;
  authorUid: string;
  authorDisplay: string;
  entryType: InterventionUpdateEntryType;
  message: string;
  origin: Origin;
  createdAt: string;
}

export interface InterventionVerificationEntry {
  id: string;
  interventionId: string;
  reviewerUid: string;
  reviewerDisplay: string;
  decision: F16VerificationState;
  notes: string;
  createdAt: string;
}

export interface InterventionEvidenceServer {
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

export interface PublishedImpactRecord {
  id: string;
  interventionId: string | null;
  title: string;
  category: EnvironmentalCategory;
  indicator: string;
  unit: string;
  evidenceType: 'MEASURED' | 'CALCULATED' | 'ESTIMATED';
  before: number | null;
  after: number | null;
  period: string;
  contributorsCount: number | null;
  verificationState: F16VerificationState;
  limitations: string;
  origin: Origin;
  sourceName: string | null;
  observedAt: string;
  lat: number | null;
  lng: number | null;
  areaCode: string | null;
  locationLabel: string;
  isDemo: boolean;
  isSimulated: boolean;
  quality: Quality;
  publishedByUid: string | null;
  createdAt: string;
}

export interface F16InterventionSummary {
  id: string;
  ownerUid: string;
  ownerDisplay: string;
  leadUid: string;
  leadDisplay: string;
  title: string;
  category: EnvironmentalCategory;
  problem: string;
  action: string;
  expectedOutcome: string;
  safetyPermissions: string;
  linkedEvidence: string[];
  linkedRecommendationId: string | null;
  f04WatershedId: string | null;
  f04AnalysisRunId: string | null;
  f03AnalysisRunId: string | null;
  stage: F16Stage;
  verificationState: F16VerificationState;
  cancelReason: string | null;
  lessonsLearned: string;
  unmeasurableNotes: string;
  limitationsNotes: string;
  start: string | null;
  end: string | null;
  locationLabel: string;
  areaCode: string | null;
  lat: number | null;
  lng: number | null;
  precisionM: number | null;
  isApproximate: boolean;
  origin: Origin;
  isDemo: boolean;
  isSimulated: boolean;
  quality: Quality;
  participantsCount: number;
  milestonesTotal: number;
  milestonesCompleted: number;
  milestonesOverdue: number;
  hasMissingBaseline: boolean;
  hasAfterData: boolean;
  publishedImpactRecordId: string | null;
  version: number;
  isInvolved: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface F16InterventionDetail extends F16InterventionSummary {
  milestones: InterventionMilestoneServer[];
  participants: InterventionParticipantServer[];
  resources: InterventionResourceServer[];
  indicators: InterventionIndicatorServer[];
  updates: InterventionUpdateServer[];
  evidence: InterventionEvidenceServer[];
  verifications: InterventionVerificationEntry[];
  publishedImpactRecords: PublishedImpactRecord[];
  baciEvaluationCount: number;
}

export interface CreateInterventionInput {
  title: string;
  category: EnvironmentalCategory;
  problem: string;
  action: string;
  expectedOutcome?: string;
  safetyPermissions: string;
  linkedEvidence?: string[];
  linkedRecommendationId?: string | null;
  f04WatershedId?: string | null;
  f04AnalysisRunId?: string | null;
  f03AnalysisRunId?: string | null;
  locationLabel: string;
  areaCode?: string | null;
  lat?: number | null;
  lng?: number | null;
  precisionM?: number | null;
  isApproximate?: boolean;
  leadUid?: string;
  leadDisplay?: string;
  participants?: Array<{ userUid?: string; displayName: string; roleLabel?: 'PARTICIPANT' | 'INVITED' }>;
  resources?: Array<{ item: string; quantityPlanned: string; status: 'ESTIMATED' | 'CONFIRMED'; notes?: string }>;
  start: string;
  end: string;
  milestones: Array<{ title: string; dueDate: string; ownerDisplay?: string; ownerUid?: string | null }>;
  indicators: Array<{
    name: string;
    unit: string;
    method: string;
    before: number | null;
    origin?: Origin;
    notes?: string;
  }>;
  submitProposal?: boolean;
  limitationsNotes?: string;
}

export const VALID_F16_CATEGORIES: EnvironmentalCategory[] = [
  'water',
  'air',
  'soil',
  'waste',
  'land',
  'trees',
  'biodiversity',
  'noise',
  'other',
];

export const VALID_F16_STAGES: F16Stage[] = [
  'DRAFT',
  'PROPOSED',
  'APPROVED',
  'IN_PROGRESS',
  'PAUSED',
  'COMPLETED',
  'CANCELLED',
];

export const VALID_F16_VERIFICATION_STATES: F16VerificationState[] = [
  'NOT_SUBMITTED',
  'UNDER_REVIEW',
  'NEEDS_INFORMATION',
  'COMMUNITY_VERIFIED',
  'NOT_VERIFIED',
];

export function mapStageToF07Status(stage: F16Stage): 'DRAFT' | 'PLANNED' | 'IMPLEMENTED' | 'MONITORING' | 'EVALUATED' | 'ARCHIVED' {
  switch (stage) {
    case 'DRAFT':
      return 'DRAFT';
    case 'PROPOSED':
    case 'APPROVED':
      return 'PLANNED';
    case 'IN_PROGRESS':
      return 'IMPLEMENTED';
    case 'PAUSED':
      return 'MONITORING';
    case 'COMPLETED':
      return 'EVALUATED';
    case 'CANCELLED':
      return 'ARCHIVED';
  }
}

export function mapCategoryToF07Type(category: EnvironmentalCategory): string {
  switch (category) {
    case 'water':
      return 'WASTEWATER_TREATMENT';
    case 'waste':
      return 'SOLID_WASTE_CLEANUP';
    case 'soil':
      return 'SOIL_REMEDIATION';
    case 'air':
      return 'AIR_EMISSION_CONTROL';
    case 'trees':
    case 'land':
    case 'biodiversity':
      return 'RIPARIAN_BUFFER';
    default:
      return 'OTHER';
  }
}
