export type SiteCategory =
  | 'RIVER'
  | 'LAKE'
  | 'WETLAND'
  | 'COASTAL'
  | 'URBAN_DRAINAGE'
  | 'INDUSTRIAL_ADJACENT'
  | 'AGRICULTURAL'
  | 'FOREST'
  | 'URBAN'
  | 'GROUNDWATER'
  | 'OTHER';

export type InfraCategory =
  | 'EQUIPMENT'
  | 'LAB'
  | 'UTILITIES'
  | 'FACILITIES'
  | 'LOGISTICS'
  | 'PERSONNEL';

export type InfraStatus =
  | 'OPERATIONAL'
  | 'NEEDS_MAINTENANCE'
  | 'INSUFFICIENT_CAPACITY'
  | 'UNAVAILABLE'
  | 'PLANNED_PROCUREMENT'
  | 'UNKNOWN';

export type BudgetCategory =
  | 'EQUIPMENT'
  | 'INSTALLATION'
  | 'PERSONNEL'
  | 'FIELDWORK'
  | 'LABORATORY'
  | 'TRANSPORT'
  | 'SOFTWARE'
  | 'OPERATING'
  | 'MAINTENANCE'
  | 'CONSUMABLES'
  | 'TRAINING'
  | 'OTHER';

export type CostConfidence =
  | 'USER_ESTIMATE'
  | 'INSTITUTION_PRICE'
  | 'VERIFIED_QUOTE'
  | 'HISTORICAL_COST'
  | 'UNKNOWN';

export type BlueprintStatus =
  | 'DRAFT'
  | 'GENERATED'
  | 'IN_REVIEW'
  | 'APPROVED_FOR_PLANNING'
  | 'ARCHIVED';

export type GenerationJobStatus = 'PENDING' | 'RUNNING' | 'COMPLETED' | 'FAILED';

export interface PilotProjectRecord {
  id: string;
  ownerUid: string;
  ownerName: string;
  organization: string;
  title: string;
  description: string;
  environmentalDomain: string;
  objectives: string[];
  researchQuestions: string[];
  intendedOutcomes: string[];
  deploymentScope: string;
  startDate: string | null;
  monitoringDurationMonths: number;
  visibility: 'PRIVATE' | 'ORGANIZATION' | 'PUBLIC';
  collaboratorUids: string[];
  status: string;
  sourcePilotId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SiteProfileRecord {
  id: string;
  pilotId: string;
  siteName: string;
  country: string;
  region: string;
  district: string;
  locality: string;
  description: string;
  siteCategory: SiteCategory;
  environmentalDomain: string;
  ownerInstitution: string;
  accessConditions: string;
  collectionDate: string | null;
  latitude: number | null;
  longitude: number | null;
  sourceCrs: string | null;
  boundaryGeoJson: Record<string, unknown> | null;
  spatialSummary: Record<string, unknown> | null;
  boundaryFileName: string | null;
  boundarySha256: string | null;
  updatedAt: string;
}

export interface EnvironmentalObservationRecord {
  id: string;
  pilotId: string;
  parameterName: string;
  domain: string;
  value: number | null;
  textValue: string | null;
  unit: string;
  observedAt: string | null;
  samplingLocation: string;
  measurementMethod: string;
  dataSource: string;
  sourceModule: string | null;
  sourceRecordId: string | null;
  instrumentRef: string | null;
  qaQcStatus: string;
  uncertainty: string | null;
  referenceMin: number | null;
  referenceMax: number | null;
  referenceSource: string | null;
  notes: string;
  createdAt: string;
}

export interface SourceReferenceRecord {
  id: string;
  pilotId: string;
  sourceModule: string;
  sourceRecordId: string;
  sourceRecordType: string;
  title: string;
  observedAt: string | null;
  updatedAt: string | null;
  qualityStatus: string;
  availability: 'AVAILABLE' | 'UNAVAILABLE';
  summary: string;
  createdAt: string;
}

export interface MonitoringLocationRecord {
  id: string;
  pilotId: string;
  name: string;
  latitude: number;
  longitude: number;
  purpose: string;
  parameters: string[];
  accessRequirements: string;
  existingInfrastructure: string;
  stationStatus: 'EXISTING' | 'USER_PROPOSED' | 'SYSTEM_CANDIDATE' | 'FIELD_VERIFIED';
  createdAt: string;
}

export interface MonitoringRequirementRecord {
  id: string;
  pilotId: string;
  parameterId: string;
  parameterName: string;
  domain: string;
  unit: string;
  objective: string;
  measurementMethod: string;
  samplingMethod: string;
  frequencyPerMonth: number | null;
  frequencyLabel: string;
  locationIds: string[];
  instrumentCategory: string;
  requiresLab: boolean;
  qaQcNotes: string;
  responsibleRole: string;
  methodReferenceStatus: 'VERIFIED' | 'EXPERT_CONFIRMATION_REQUIRED';
  methodReference: string;
  createdAt: string;
}

export interface InfrastructureItemRecord {
  id: string;
  pilotId: string;
  name: string;
  category: InfraCategory;
  quantityAvailable: number;
  quantityRequired: number;
  unit: string;
  status: InfraStatus;
  condition: string;
  capacity: string;
  location: string;
  owner: string;
  maintenanceNotes: string;
  unitCost: number | null;
  currency: string | null;
  costSource: string;
  createdAt: string;
}

export interface BudgetProfileRecord {
  pilotId: string;
  currency: string;
  totalAvailableBudget: number | null;
  fundingSource: string;
  budgetPeriodMonths: number;
  contingencyPercent: number;
  taxPercent: number;
  exchangeRates: Record<string, number>;
  updatedAt: string;
}

export interface BudgetItemRecord {
  id: string;
  pilotId: string;
  name: string;
  category: BudgetCategory;
  expenseType: 'CAPEX' | 'OPEX' | 'MAINTENANCE';
  recurrence: 'INITIAL' | 'MONTHLY' | 'ANNUAL';
  quantity: number;
  unit: string;
  unitPrice: number | null;
  currency: string;
  supplierOrSource: string;
  priceDate: string | null;
  costConfidence: CostConfidence;
  phase: string;
  notes: string;
  scenarioTier: 'MINIMUM' | 'STANDARD' | 'EXPANDED';
  createdAt: string;
}

export interface BlueprintRecord {
  id: string;
  pilotId: string;
  currentVersion: number;
  status: BlueprintStatus;
  title: string;
  approvedByUid: string | null;
  approvedByName: string | null;
  approvedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface BlueprintVersionRecord {
  id: string;
  blueprintId: string;
  pilotId: string;
  version: number;
  status: BlueprintStatus;
  templateVersion: string;
  generatorVersion: string;
  changeSummary: string;
  authorUid: string;
  authorName: string;
  packageJson: Record<string, unknown>;
  blueprintMarkdown: string;
  monitoringProtocolMarkdown: string;
  markdownSha256: string;
  sectionOverrides: Record<string, string>;
  createdAt: string;
}

export interface GenerationJobRecord {
  id: string;
  pilotId: string;
  blueprintId: string | null;
  idempotencyKey: string | null;
  status: GenerationJobStatus;
  requestedByUid: string;
  errorMessage: string | null;
  resultingVersion: number | null;
  createdAt: string;
  updatedAt: string;
}

export interface ReplicationProjectRecord {
  id: string;
  sourcePilotId: string;
  sourceBlueprintId: string;
  sourceBlueprintVersion: number;
  targetPilotId: string;
  targetBlueprintId: string | null;
  compatibilityVerdict: string;
  comparisonJson: Record<string, unknown>;
  comparisonMarkdown: string;
  checklistMarkdown: string;
  checklistItems: Array<{
    id: string;
    category: string;
    item: string;
    responsibleRole: string;
    evidenceRequired: string;
    status: 'PENDING' | 'IN_PROGRESS' | 'COMPLETE' | 'NOT_APPLICABLE';
    updatedAt: string;
  }>;
  createdByUid: string;
  createdAt: string;
}

export interface DocumentExportRecord {
  id: string;
  pilotId: string;
  blueprintId: string;
  version: number;
  exportType: 'BLUEPRINT_MD' | 'PROTOCOL_MD' | 'BLUEPRINT_PDF' | 'REPLICATION_MD' | 'CHECKLIST_MD';
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  sha256: string;
  storagePath: string;
  createdByUid: string;
  createdAt: string;
}

export interface AuditEventRecord {
  id: string;
  pilotId: string | null;
  actorUid: string;
  actorName: string;
  action: string;
  entityType: string;
  entityId: string;
  detailJson: Record<string, unknown>;
  createdAt: string;
}

export interface PythonEngineHealth {
  ok: boolean;
  pythonVersion?: string;
  generatorVersion?: string;
  templateVersion?: string;
  libraries?: Record<string, string>;
  supportedGisFormats?: string[];
  pdfEngine?: string;
  error?: string;
}
