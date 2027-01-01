export type WasteCategory =
  | 'Organic'
  | 'Paper and cardboard'
  | 'Plastic'
  | 'Glass'
  | 'Metal'
  | 'E-waste'
  | 'Hazardous'
  | 'Medical or sharps'
  | 'Construction'
  | 'Mixed or unknown';

export type CollectionStatus = 'Reported' | 'Acknowledged' | 'Scheduled' | 'Collected' | 'Closed';

export type WasteProvenance = 'USER_SELECTED' | 'INFERRED' | 'DEMO' | 'COMMUNITY-REPORTED' | 'SELF_REPORTED' | 'CALCULATED';

export interface WasteGuidanceRecord {
  id: string;
  category: WasteCategory;
  title: string;
  handlingSteps: string[];
  doNotTouchWarning: boolean;
  warningText: string | null;
  localRulesText: string | null;
  sourceReference: string | null;
  updatedAt: string;
}

export interface WasteClassificationResult {
  category: WasteCategory;
  confidence: number;
  provenance: 'USER_SELECTED' | 'INFERRED' | 'DEMO';
  isDemo: boolean;
  alternatives: Array<{ category: WasteCategory; confidence: number }>;
  message?: string;
  description?: string;
  visibleMaterials?: string[];
  materialBreakdown?: Array<{ material: string; percentage: number }>;
}

export interface WasteCollectionRequestRecord {
  id: string;
  reportId: string | null;
  reporterUid: string;
  reporterDisplay?: string;
  category: WasteCategory;
  estimatedSize: string;
  locationName: string;
  latitude: number | null;
  longitude: number | null;
  status: CollectionStatus;
  assignedCollector: string | null;
  scheduledDate: string | null;
  collectedAt: string | null;
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export interface WasteReductionLogRecord {
  id: string;
  userUid: string;
  interventionId: string | null;
  category: WasteCategory;
  weightKg: number;
  activityType: string;
  loggedDate: string;
  provenance: 'SELF_REPORTED';
  notes: string;
  createdAt: string;
}

export interface WasteInsightsSummary {
  totalReportsCount: number;
  totalCollectedCount: number;
  totalWeightDivertedKg: number;
  participationCount: number;
  reportsByCategory: Record<WasteCategory, number>;
  reductionByActivity: Record<string, number>;
  asOfDate: string;
}
