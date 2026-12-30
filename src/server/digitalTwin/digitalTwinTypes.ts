export type DataClassificationLabel =
  | 'REAL_OBSERVATIONAL_DATA'
  | 'REAL_REMOTE_SENSING_DATA'
  | 'USER_PROVIDED_DATA'
  | 'SYNTHETIC_TEST_DATA'
  | 'ASSUMED_MODEL_PARAMETER'
  | 'CALIBRATED_SIMULATION'
  | 'UNCALIBRATED_SIMULATION'
  | 'NOT_AVAILABLE';

export type DrainageOriginType =
  | 'SURVEYED_DRAINAGE_NETWORK'
  | 'IMPORTED_DRAINAGE_NETWORK'
  | 'DEM_DERIVED_DRAINAGE_NETWORK'
  | 'CONCEPTUAL_USER_NETWORK'
  | 'INCOMPLETE_NETWORK'
  | 'UNVERIFIED_NETWORK';

export type ModelLifecycleState =
  | 'DRAFT'
  | 'INPUT_VALIDATED'
  | 'READY_TO_RUN'
  | 'RUNNING'
  | 'COMPLETED_UNCALIBRATED'
  | 'CALIBRATED'
  | 'INDEPENDENTLY_VALIDATED'
  | 'FAILED'
  | 'CANCELLED';

export type InfiltrationMethod = 'CURVE_NUMBER' | 'HORTON' | 'GREEN_AMPT';
export type FlowRoutingMethod = 'KINWAVE' | 'DYNWAVE' | 'STEADY';
export type ScenarioType = 'BASELINE' | 'ALTERNATIVE' | 'INTERVENTION';
export type InputDatasetKind = 'RAINFALL' | 'OBSERVED_FLOW' | 'OBSERVED_LEVEL' | 'POLLUTANT_CONCENTRATION' | 'F05_WATER_QUALITY_IMPORT';

export interface ModelSimulationConfig {
  startIso: string;
  endIso: string;
  rainfallStepMin: number;
  routingStepSec: number;
  reportStepMin: number;
  infiltrationMethod: InfiltrationMethod;
  flowRoutingMethod: FlowRoutingMethod;
  allowPonding: boolean;
  massBalanceTolerancePct: number;
  evaporationMmPerDay: number;
}

export interface DrainageNodeInput {
  nodeCode: string;
  nodeType: 'JUNCTION' | 'OUTFALL' | 'STORAGE';
  lat: number;
  lng: number;
  invertElevM: number;
  maxDepthM: number;
  initDepthM?: number;
  storageAreaM2?: number | null;
  boundaryCondition?: 'FREE' | 'NORMAL' | 'FIXED';
  provenanceLabel: DataClassificationLabel;
}

export interface DrainageConduitInput {
  conduitCode: string;
  fromNodeCode: string;
  toNodeCode: string;
  lengthM: number;
  shape: 'CIRCULAR' | 'RECT_OPEN' | 'TRAPEZOIDAL';
  geom1M: number;
  geom2M?: number;
  roughness: number;
  slopePct?: number | null;
  provenanceLabel: DataClassificationLabel;
}

export interface SubcatchmentInput {
  subcatchmentCode: string;
  outletNodeCode: string;
  areaHa: number;
  imperviousPct: number;
  widthM: number;
  slopePct: number;
  curveNumber: number;
  depressionStorageImpervMm?: number;
  depressionStoragePervMm?: number;
  landCoverSource: DataClassificationLabel;
  soilSource: DataClassificationLabel;
  geometryGeoJson?: GeoJSON.Feature<GeoJSON.Polygon> | null;
}

export interface DrainageValidationResult {
  valid: boolean;
  errors: string[];
  warnings: string[];
  nodeCount: number;
  conduitCount: number;
  subcatchmentCount: number;
  outfallCount: number;
  hasCycles: boolean;
  orphanNodeCodes: string[];
  disconnectedSubcatchments: string[];
}

export interface SpatialValidationResult {
  valid: boolean;
  crsEpsg: number;
  areaKm2: number | null;
  demAligned: boolean;
  demResolutionM: number | null;
  demNoDataPct: number | null;
  f04WatershedLinked: boolean;
  f03RemoteSensingLinked: boolean;
  errors: string[];
  warnings: string[];
  transformationsRecorded: string[];
}

export interface WatershedModelRecord {
  id: string;
  ownerUid: string;
  ownerDisplay: string;
  workspaceId: string;
  name: string;
  description: string;
  studyArea: string;
  crsEpsg: number;
  f04AnalysisRunId: string | null;
  f04WatershedId: string | null;
  demDatasetId: string | null;
  f03AnalysisRunId: string | null;
  status: ModelLifecycleState;
  calibrationStatus: 'UNCALIBRATED' | 'CALIBRATED';
  validationStatus: 'NOT_VALIDATED' | 'INDEPENDENTLY_VALIDATED';
  modelVersion: number;
  isArchived: boolean;
  boundaryGeoJson: GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon> | null;
  config: ModelSimulationConfig;
  provenance: {
    watershedSource: DataClassificationLabel;
    demSource: DataClassificationLabel;
    drainageOrigin: DrainageOriginType;
    remoteSensingSource: DataClassificationLabel;
    notes: string[];
  };
  validationSummary: {
    spatial?: SpatialValidationResult;
    drainage?: DrainageValidationResult;
    readyToRun: boolean;
    missingRequirements: string[];
  };
  createdAt: string;
  updatedAt: string;
}

export interface TimeSeriesPoint {
  timestamp: string;
  value: number;
  unit?: string;
  qualityFlag?: string;
  uncertaintyAbs?: number | null;
}

export interface RainfallCompletenessReport {
  recordCount: number;
  expectedIntervals: number;
  missingIntervals: number;
  duplicateTimestamps: number;
  invalidValues: number;
  temporalGaps: Array<{ from: string; to: string; missingSteps: number }>;
  coverageDurationHours: number;
  completenessPct: number;
  detectedResolutionMin: number | null;
  interpolatedCount: number;
  interpolationMethod: string | null;
  interpolationUncertaintyNote: string | null;
  warnings: string[];
  validForSimulation: boolean;
}

export interface ModelInputDatasetRecord {
  id: string;
  modelId: string;
  ownerUid: string;
  kind: InputDatasetKind;
  name: string;
  dataOriginLabel: DataClassificationLabel;
  sourceDescription: string;
  parameterCode: string | null;
  unit: string;
  canonicalUnit: string;
  temporalResolutionMin: number | null;
  timezone: string;
  completenessPct: number;
  sha256: string;
  records: TimeSeriesPoint[];
  qualitySummary: RainfallCompletenessReport | Record<string, unknown>;
  provenance: Record<string, unknown>;
  createdAt: string;
}

export interface HypotheticalRainfallDefinition {
  label: string;
  isScenarioAssumption: true;
  durationMinutes: number;
  stepMinutes: number;
  peakIntensityMmHr: number;
  totalDepthMm: number;
  distributionProfile: 'TRIANGULAR_CHICAGO' | 'UNIFORM' | 'FRONT_LOADED' | 'BACK_LOADED';
  returnPeriodNote?: string | null;
  returnPeriodSupportedByEvidence: boolean;
}

export interface InterventionDefinition {
  id: string;
  interventionType:
    | 'DETENTION_STORAGE'
    | 'IMPERVIOUS_REDUCTION'
    | 'PERMEABLE_PAVEMENT'
    | 'VEGETATED_BUFFER'
    | 'DRAINAGE_CONDUIT_UPGRADE'
    | 'POLLUTANT_SOURCE_REDUCTION';
  label: string;
  targetId: string;
  isSimulatedIntervention: true;
  isPhysicallyImplemented: false;
  parameters: Record<string, number | string>;
  assumptions: string;
  expectedMechanism: string;
  limitations: string;
}

export interface PollutantScenarioConfig {
  pollutantCode: 'TSS' | 'BOD' | 'COD' | 'TN' | 'TP' | 'CUSTOM';
  pollutantName: string;
  concentrationDatasetId?: string | null;
  concentrationSource: DataClassificationLabel;
  assumedEmcMgL?: number | null;
  firstOrderDecayPerDay?: number;
  useSwmmQualityRouting: boolean;
  f05MeasurementIds?: string[];
}

export interface ModelScenarioRecord {
  id: string;
  modelId: string;
  ownerUid: string;
  name: string;
  scenarioType: ScenarioType;
  parentScenarioId: string | null;
  description: string;
  rainfallDatasetId: string | null;
  pollutantDatasetId: string | null;
  parameterOverrides: {
    imperviousPctDelta?: number;
    curveNumberDelta?: number;
    conduitRoughnessMultiplier?: number;
    conduitDiameterScale?: number;
    evaporationMmPerDay?: number;
    rainfallMultiplier?: number;
  };
  interventions: InterventionDefinition[];
  hypotheticalRainfall: HypotheticalRainfallDefinition | null;
  pollutantConfig: PollutantScenarioConfig | null;
  assumptions: string[];
  validation: {
    valid: boolean;
    errors: string[];
    warnings: string[];
    differencesFromBaseline: Array<{ field: string; baseline: unknown; scenario: unknown }>;
  };
  createdAt: string;
  updatedAt: string;
}

export interface MassBalanceTerm {
  label: string;
  value: number;
  unit: string;
}

export interface MassBalanceBlock {
  equation: string;
  terms: MassBalanceTerm[];
  residual: number;
  residualUnit: string;
  relativeErrorPct: number;
  tolerancePct: number;
  passed: boolean;
  explanation: string;
}

export interface SimulationResultsPayload {
  summary: {
    totalRainfallMm: number;
    totalInfiltrationMm: number;
    totalEvaporationMm: number;
    totalRunoffMm: number;
    totalRunoffVolumeM3: number;
    peakOutfallDischargeCms: number;
    peakRunoffRateCms: number;
    timeToPeakIso: string | null;
    timeToPeakMinutes: number | null;
    floodedNodesCount: number;
    totalFloodingVolumeM3: number;
    maxNodeDepthM: number;
    maxStorageVolumeM3: number;
    pollutantEvaluated: boolean;
    pollutantCode: string | null;
    totalPollutantLoadKg: number | null;
    peakPollutantConcentrationMgL: number | null;
    pollutantMissingReason: string | null;
  };
  timeSeries: {
    timestamps: string[];
    rainfallIntensityMmHr: number[];
    runoffCms: number[];
    outfallDischargeCms: number[];
    maxNodeDepthM: number[];
    storageVolumeM3: number[];
    pollutantConcentrationMgL: Array<number | null>;
    pollutantLoadKgPerStep: Array<number | null>;
  };
  nodesSummary: Array<{
    nodeCode: string;
    nodeType: string;
    maxDepthM: number;
    peakInflowCms: number;
    floodingHours: number;
    floodingVolumeM3: number;
    surcharged: boolean;
  }>;
  conduitsSummary: Array<{
    conduitCode: string;
    fromNodeCode: string;
    toNodeCode: string;
    maxFlowCms: number;
    maxVelocityMs: number;
    capacityRatio: number;
  }>;
  massBalance: {
    runoffWaterBalance: MassBalanceBlock;
    routingWaterBalance: MassBalanceBlock;
    pollutantMassBalance: MassBalanceBlock | null;
    overallVerified: boolean;
  };
  swmmReportExcerpt?: string;
}

export interface ModelRunRecord {
  id: string;
  modelId: string;
  scenarioId: string;
  ownerUid: string;
  ownerDisplay: string;
  modelVersion: number;
  status: ModelLifecycleState;
  engineName: string;
  engineVersion: string;
  inputChecksum: string;
  randomSeed: number | null;
  clonedFromRunId: string | null;
  configSnapshot: Record<string, unknown>;
  results: SimulationResultsPayload | null;
  massBalance: SimulationResultsPayload['massBalance'] | null;
  warnings: string[];
  limitations: string[];
  provenance: {
    resultClassification: DataClassificationLabel;
    rainfallClassification: DataClassificationLabel;
    drainageOrigin: DrainageOriginType;
    pollutantClassification: DataClassificationLabel;
    pythonVersion: string;
    swmmVersion: string;
    inputDatasetChecksums: Record<string, string>;
  };
  error: { code: string; message: string } | null;
  startedAt: string;
  completedAt: string | null;
  createdAt: string;
}

export interface CalibrationMetrics {
  observationCount: number;
  rmse: number | null;
  mae: number | null;
  nse: number | null;
  rSquared: number | null;
  percentBias: number | null;
  peakFlowErrorPct: number | null;
  timingErrorMinutes: number | null;
  applicabilityNotes: string[];
}

export interface ModelCalibrationRecord {
  id: string;
  modelId: string;
  scenarioId: string;
  ownerUid: string;
  observationDatasetId: string;
  targetVariable: string;
  calibratedParameters: string[];
  initialParameters: Record<string, number>;
  optimizedParameters: Record<string, number>;
  iterations: Array<{ iteration: number; objectiveRmse: number; params: Record<string, number> }>;
  metrics: CalibrationMetrics;
  calibrationPeriod: { startIso: string; endIso: string };
  status: 'COMPLETED' | 'INSUFFICIENT_DATA' | 'FAILED';
  limitations: string[];
  createdAt: string;
}

export interface ModelValidationRecord {
  id: string;
  modelId: string;
  scenarioId: string;
  calibrationRunId: string | null;
  ownerUid: string;
  observationDatasetId: string;
  calibrationPeriod: { startIso: string; endIso: string } | null;
  validationPeriod: { startIso: string; endIso: string };
  isDisjointFromCalibration: boolean;
  metrics: CalibrationMetrics;
  status: 'INDEPENDENTLY_VALIDATED' | 'INSUFFICIENT_OR_OVERLAPPING_DATA' | 'FAILED';
  limitations: string[];
  createdAt: string;
}

export interface ScenarioComparisonResult {
  id: string;
  modelId: string;
  ownerUid: string;
  title: string;
  baselineRunId: string;
  comparedRunIds: string[];
  rows: Array<{
    runId: string;
    scenarioId: string;
    scenarioName: string;
    scenarioType: ScenarioType;
    status: ModelLifecycleState;
    runoffVolumeM3: number;
    runoffVolumeDeltaPct: number | null;
    runoffVolumeDeltaNote: string;
    peakFlowCms: number;
    peakFlowDeltaPct: number | null;
    peakFlowDeltaNote: string;
    timeToPeakMinutes: number | null;
    floodingVolumeM3: number;
    maxStorageVolumeM3: number;
    pollutantLoadKg: number | null;
    pollutantLoadDeltaPct: number | null;
    pollutantLoadDeltaNote: string;
    massBalanceVerified: boolean;
    routingErrorPct: number;
    warningsCount: number;
    parameterDifferences: Array<{ field: string; baseline: unknown; scenario: unknown }>;
  }>;
  limitations: string[];
  createdAt: string;
}

export interface DigitalTwinDependencyStatus {
  f03: {
    status: 'OPERATIONAL' | 'PARTIAL';
    savedRunsCount: number;
    message: string;
  };
  f04: {
    status: 'OPERATIONAL' | 'NO_SAVED_RUNS_YET';
    savedRunsCount: number;
    watershedsCount: number;
    message: string;
  };
  f05: {
    status: 'OPERATIONAL' | 'NO_VALIDATED_RECORDS_YET';
    validatedWaterRecordsCount: number;
    message: string;
  };
  pythonEngine: {
    available: boolean;
    pythonVersion: string | null;
    swmmAvailable: boolean;
    swmmVersion: string | null;
    libraries: Record<string, string | null>;
  };
}

export const DIGITAL_TWIN_SCIENTIFIC_DISCLAIMER =
  'Environmental Digital Twin simulation outputs depend on input completeness, drainage representation, and calibration evidence. Uncalibrated runs (COMPLETED_UNCALIBRATED) represent scenario physics under stated assumptions and must NOT be cited as field-validated forecasts of real river or urban sewer conditions.';
