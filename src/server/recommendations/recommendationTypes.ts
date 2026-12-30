export type EvidenceClass = 'Evidence-supported guidance' | 'Experimental AI suggestion';

export type RecommendationPriority = 'Do first' | 'Plan' | 'Consider';

export type BudgetLevel = 'Low' | 'Moderate' | 'High';

export type PeopleAvailable = '1-5' | '6-20' | '20+';

export type Timeframe = 'Immediate' | '1-3 months' | '6+ months';

export type RecommendationStatus = 'ACTIVE' | 'SAVED' | 'DISMISSED' | 'WITHDRAWN';

export interface ResourceEstimate {
  people: string;
  time: string;
  costLevel: string;
  materials: string[];
}

export interface RecommendationExplanation {
  inputsUsed: {
    locationName: string;
    issue: string;
    budgetLevel: BudgetLevel;
    peopleAvailable: PeopleAvailable;
    timeframe: Timeframe;
    timestamp: string;
  };
  matchingRuleOrModel: string;
  references: Array<{ title: string; source: string; reviewedByHuman: boolean; url?: string }>;
  assumptions: string[];
  missingInformation: string[];
  whatWouldChangeSuggestion: string;
}

export interface RecommendationRecordServer {
  id: string;
  requestId: string;
  title: string;
  evidenceClass: EvidenceClass;
  priority: RecommendationPriority;
  priorityReason: string;
  resourcesJson: string; // JSON string of ResourceEstimate
  expectedOutcomes: string;
  limitationsRisks: string;
  explanationJson: string; // JSON string of RecommendationExplanation
  isSafetyWarning: boolean;
  safetyMessage: string | null;
  status: RecommendationStatus;
  createdAt: string;
}

export interface RecommendationRequestRecord {
  id: string;
  userUid: string;
  locationName: string;
  issue: string;
  budgetLevel: BudgetLevel;
  peopleAvailable: PeopleAvailable;
  timeframe: Timeframe;
  createdAt: string;
}
