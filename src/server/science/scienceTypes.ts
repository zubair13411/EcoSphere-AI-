export type WaterParameterCode = 'PH' | 'DO' | 'EC' | 'TURBIDITY' | 'WATER_TEMPERATURE';

export type CanonicalUnit = 'dimensionless' | 'mg/L' | 'µS/cm' | 'NTU' | '°C';

export type QcFlagCode =
  | 'QC_PASS'
  | 'QC_WARNING'
  | 'QC_REVIEW_REQUIRED'
  | 'QC_REJECTED'
  | 'UNIT_INVALID'
  | 'CALIBRATION_EXPIRED'
  | 'CALIBRATION_MISSING'
  | 'INSTRUMENT_MISMATCH'
  | 'OUT_OF_RANGE'
  | 'DUPLICATE_SUSPECTED'
  | 'DUPLICATE_CONFIRMED'
  | 'TIMESTAMP_INVALID'
  | 'LOCATION_UNCERTAIN'
  | 'PROVENANCE_INCOMPLETE'
  | 'UNCERTAINTY_MISSING'
  | 'REPLICATE_INCONSISTENT'
  | 'METHOD_INCOMPATIBLE'
  | 'PRECISION_WARNING';

export type QcSeverity = 'INFO' | 'WARNING' | 'REVIEW_REQUIRED' | 'REJECTED';

export type CalibrationStatus =
  | 'VALID'
  | 'EXPIRING_SOON'
  | 'EXPIRED'
  | 'NOT_CALIBRATED'
  | 'OUT_OF_TOLERANCE'
  | 'UNKNOWN';

export type DuplicateClassification =
  | 'EXACT_DUPLICATE'
  | 'LIKELY_DUPLICATE'
  | 'LEGITIMATE_REPLICATE'
  | 'INDEPENDENT_OBSERVATION';

export type MeasurementDataSource =
  | 'FIELD_MANUAL'
  | 'LAB_IMPORT'
  | 'CSV_IMPORT'
  | 'INSTRUMENT_EXPORT'
  | 'API_INGEST'
  | 'ECOSPHERE_TELEMETRY';

export type MeasurementDesignation = 'FIELD' | 'LABORATORY' | 'CONTROL' | 'BLANK';

export type ValidationOverallStatus = 'PENDING' | 'VALIDATED' | 'WARNING' | 'REVIEW_REQUIRED' | 'REJECTED';

export interface ParameterDefinition {
  code: WaterParameterCode;
  name: string;
  canonicalUnit: CanonicalUnit;
  description: string;
  version: number;
  minValid: number;
  maxValid: number;
  warnMin: number;
  warnMax: number;
  supportedUnits: string[];
  scientificNotes: string;
  updatedByUid?: string;
  updatedAt?: string;
}

export interface ScienceInstrumentRecord {
  id: string;
  name: string;
  manufacturer: string;
  model: string;
  serialNumber: string;
  supportedParameters: WaterParameterCode[];
  measurementRangeByParam: Partial<Record<WaterParameterCode, { min: number; max: number; unit: CanonicalUnit }>>;
  accuracySpec: string;
  accuracyNumeric?: number | null;
  accuracyUnit?: string;
  resolution: string;
  resolutionNumeric?: number | null;
  calibrationIntervalDays: number;
  currentCalibrationStatus: CalibrationStatus;
  lastCalibrationAt: string | null;
  nextCalibrationDueAt: string | null;
  responsibleOrganization: string;
  documentationRef: string;
  ownerUid: string;
  isActive: boolean;
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export interface ScienceCalibrationRecord {
  id: string;
  instrumentId: string;
  parameter: WaterParameterCode;
  calibrationDate: string;
  expirationDate: string;
  calibrationMethod: string;
  referenceStandard: string;
  referenceValue: number;
  observedValue: number;
  calibrationErrorAbs: number;
  calibrationErrorPct: number;
  acceptanceTolerancePct: number;
  outcome: 'PASS' | 'FAIL' | 'CONDITIONAL';
  technician: string;
  documentRef: string;
  ownerUid: string;
  auditHistory: Array<{
    timestamp: string;
    actorUid: string;
    action: string;
    note: string;
  }>;
  createdAt: string;
}

export interface MeasurementScientificMetadata {
  isSyntheticTestData?: boolean;
  temperatureC?: number | null;
  barometricPressureHpa?: number | null;
  salinityPpt?: number | null;
  isDoSaturationCalculated?: boolean;
  doSaturationPct?: number | null;
  referenceTemperatureC?: number | null;
  isTemperatureCompensated?: boolean;
  turbidityOpticalConvention?: 'NTU_EPA_180_1' | 'FNU_ISO_7027' | 'FTU' | 'FAU' | 'UNKNOWN';
  instrumentResolution?: number | null;
  precisionDecimalPlaces?: number | null;
  notes?: string;
  [key: string]: unknown;
}

export interface WatershedAssociation {
  status: 'CONFIRMED_INTERSECTION' | 'APPROXIMATE_BBOX' | 'NONE';
  watershedId?: string;
  watershedLabel?: string;
  analysisRunId?: string;
  spatialMethod: 'TURF_BOOLEAN_POINT_IN_POLYGON' | 'BBOX_CONTAINS' | 'NONE';
  crs: string;
  note: string;
}

export interface MeasurementProvenance {
  source: MeasurementDataSource;
  importBatchId?: string | null;
  originalFilename?: string | null;
  originalRowNumber?: number | null;
  importedAt?: string | null;
  operatorUid: string;
  operatorDisplay: string;
  transformationHistory: Array<{
    timestamp: string;
    step: string;
    detail: string;
  }>;
  recordVersion: number;
}

export interface ScienceMeasurementRecord {
  id: string;
  parameter: WaterParameterCode;
  value: number;
  originalValue: number;
  originalUnit: string;
  canonicalValue: number;
  canonicalUnit: CanonicalUnit;
  measuredAt: string; // normalized UTC ISO
  originalTimestamp: string;
  originalTimezone: string;
  timezoneKnown: boolean;
  sampleCollectedAt: string;
  sampleId: string;
  campaignId: string;
  siteId: string;
  siteLabel: string;
  lat: number | null;
  lng: number | null;
  crs: string;
  horizontalUncertaintyM: number | null;
  coordinatePrecisionDecimals: number | null;
  instrumentId: string;
  instrumentModel: string;
  calibrationRef: string;
  observerId: string;
  dataSource: MeasurementDataSource;
  samplingMethod: string;
  measurementMethod: string;
  designation: MeasurementDesignation;
  replicateNumber: number;
  ownerUid: string;
  dataEntryAt: string;
  validationStatus: ValidationOverallStatus;
  qualityFlags: QcFlagCode[];
  metadata: MeasurementScientificMetadata;
  provenance: MeasurementProvenance;
  watershedAssociation?: WatershedAssociation;
  createdAt: string;
  updatedAt: string;
}

export interface QaFlagDetail {
  code: QcFlagCode;
  severity: QcSeverity;
  category: string;
  explanation: string;
  affectedField: string;
  detectionRule: string;
  ruleVersion: string;
  evaluatedAt: string;
  suggestedAction: string;
}

export interface MeasurementQaResult {
  id: string;
  measurementId: string;
  overallStatus: 'PASS' | 'WARNING' | 'REVIEW_REQUIRED' | 'REJECTED';
  ruleVersion: string;
  flags: QaFlagDetail[];
  calibrationStatusAtMeasurement: CalibrationStatus;
  duplicateClassification: DuplicateClassification;
  evaluatedAt: string;
}

export interface ValidationHistoryEntry {
  id: string;
  measurementId: string;
  overallStatus: 'PASS' | 'WARNING' | 'REVIEW_REQUIRED' | 'REJECTED';
  ruleVersion: string;
  actorUid: string;
  flags: QaFlagDetail[];
  evaluatedAt: string;
}

export interface UncertaintyInputComponents {
  instrumentUncertainty?: number | null;
  calibrationUncertainty?: number | null;
  resolutionUncertainty?: number | null;
  repeatabilityUncertainty?: number | null;
  samplingUncertainty?: number | null;
  analyticalUncertainty?: number | null;
  coverageFactor?: number;
  covariancePairs?: Array<{
    componentA: string;
    componentB: string;
    correlationRho: number;
  }>;
  method?: string;
}

export interface MeasurementUncertaintyRecord {
  id: string;
  measurementId: string;
  instrumentUncertainty: number | null;
  calibrationUncertainty: number | null;
  resolutionUncertainty: number | null;
  repeatabilityUncertainty: number | null;
  samplingUncertainty: number | null;
  analyticalUncertainty: number | null;
  covarianceAdjustment: number;
  combinedStandardUncertainty: number | null;
  expandedUncertainty: number | null;
  coverageFactor: number;
  coverageInterpretation: string;
  method: string;
  version: string;
  inputProvenance: string;
  isComplete: boolean;
  missingComponents: string[];
  createdAt: string;
  updatedAt: string;
}

export interface ReplicateGroupStatistics {
  id: string;
  sampleId: string;
  parameter: WaterParameterCode;
  canonicalUnit: CanonicalUnit;
  siteId: string;
  totalCount: number;
  validCount: number;
  excludedCount: number;
  mean: number | null;
  median: number | null;
  min: number | null;
  max: number | null;
  range: number | null;
  sampleStdDev: number | null;
  populationStdDev: number | null;
  standardError: number | null;
  coefficientOfVariationPct: number | null;
  cvMeaningful: boolean;
  cvNote: string;
  confidenceInterval95: {
    lower: number;
    upper: number;
    tCritical: number;
    assumptions: string;
  } | null;
  insufficientDataReason: string | null;
  replicateConsistencyStatus: 'CONSISTENT' | 'INCONSISTENT' | 'INSUFFICIENT_DATA';
  measurementIds: string[];
  createdAt: string;
  updatedAt: string;
}

export interface MeasurementDuplicateReviewRecord {
  id: string;
  primaryMeasurementId: string;
  suspectedDuplicateId: string;
  classification: DuplicateClassification;
  matchScore: number;
  matchReason: string;
  status: 'PENDING' | 'CONFIRMED_DUPLICATE' | 'LEGITIMATE_REPLICATE' | 'DISMISSED';
  resolvedByUid?: string;
  resolutionNotes?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ImportRowPreview {
  rowNumber: number;
  status: 'ACCEPTED' | 'WARNING' | 'REVIEW_REQUIRED' | 'REJECTED' | 'DUPLICATE_SUSPECTED';
  rejectionReason: string | null;
  rawRow: Record<string, string>;
  normalizedInput?: Record<string, unknown>;
  qaPreview?: MeasurementQaResult;
  duplicateClassification?: DuplicateClassification;
  matchedExistingId?: string | null;
}

export interface ImportBatchRecord {
  id: string;
  ownerUid: string;
  idempotencyKey?: string;
  filename: string;
  totalRows: number;
  validRows: number;
  rejectedRows: number;
  duplicateRows: number;
  status: 'PREVIEWING' | 'COMMITTED' | 'FAILED' | 'ROLLED_BACK';
  columnMapping: Record<string, string>;
  committedMeasurementIds: string[];
  rows?: ImportRowPreview[];
  createdAt: string;
  updatedAt: string;
}

export interface ScienceExportRecord {
  id: string;
  ownerUid: string;
  exportType:
    | 'MEASUREMENTS_CSV'
    | 'MEASUREMENTS_JSON'
    | 'MEASUREMENTS_GEOJSON'
    | 'QA_REPORT'
    | 'CALIBRATION_REPORT'
    | 'UNCERTAINTY_REPORT'
    | 'REPLICATE_REPORT'
    | 'LAB_PDF_REPORT';
  format: 'CSV' | 'JSON' | 'GEOJSON' | 'MD' | 'PDF';
  fileName: string;
  safeStorageName: string;
  mimeType: string;
  sizeBytes: number;
  sha256: string;
  recordCount: number;
  metadata: Record<string, unknown>;
  createdAt: string;
}
