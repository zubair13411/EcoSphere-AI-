export type HydrologyProviderId =
  | 'aws-srtm-skadi'
  | 'nasa-cmr-srtmgl1'
  | 'copernicus-dem-glo30'
  | 'open-meteo-elevation'
  | 'hydrosheds'
  | 'osm-overpass-hydrography'
  | 'user-upload-geotiff';

export type HydrologyJobStatus =
  | 'QUEUED'
  | 'VALIDATING'
  | 'ACQUIRING_DATA'
  | 'PREPROCESSING'
  | 'FLOW_DIRECTION'
  | 'FLOW_ACCUMULATION'
  | 'STREAM_EXTRACTION'
  | 'WATERSHED_DELINEATION'
  | 'CONNECTIVITY_ANALYSIS'
  | 'EXPORTING'
  | 'COMPLETED'
  | 'FAILED'
  | 'CANCELLED';

export type ConditioningMethod = 'PRIORITY_FLOOD' | 'PRIORITY_FLOOD_EPSILON' | 'NONE';
export type FlowAlgorithm = 'D8' | 'D8_WITH_MFD_CHECK';

export type ConnectivityStatus =
  | 'CONNECTED_UPSTREAM_TO_DOWNSTREAM'
  | 'CONNECTED_DOWNSTREAM_TO_UPSTREAM'
  | 'NOT_CONNECTED_IN_DERIVED_NETWORK'
  | 'INSUFFICIENT_DEM_COVERAGE'
  | 'UNRESOLVED_FLAT_TERRAIN'
  | 'OUTLET_NOT_ON_VALID_NETWORK'
  | 'LOW_CONFIDENCE_CONNECTIVITY'
  | 'MODEL_VALIDATION_REQUIRED';

export type ModelConfidenceCategory =
  | 'HIGH_MODEL_SUPPORT'
  | 'MODERATE_MODEL_SUPPORT'
  | 'LOW_MODEL_SUPPORT'
  | 'INSUFFICIENT_DATA';

export type StreamLayerOrigin =
  | 'DEM_DERIVED_DRAINAGE'
  | 'MAPPED_OSM_WATERWAY'
  | 'FIELD_SURVEYED_REFERENCE'
  | 'UNVERIFIED_INFERRED_PATHWAY';

export type HydrologyWarningCode =
  | 'LOW_RELIEF'
  | 'TIDAL_OR_MANAGED_WATERWAY_LIMITATION'
  | 'DEM_RESOLUTION_LIMITATION'
  | 'DEM_EDGE_CONTAMINATION'
  | 'HIGH_FLAT_TERRAIN_FRACTION'
  | 'HIGH_NODATA_FRACTION'
  | 'LARGE_SNAP_DISTANCE'
  | 'ALGORITHM_DISAGREEMENT'
  | 'NO_FIELD_VALIDATION'
  | 'SURFACE_DEM_NOT_BARE_EARTH'
  | 'URBAN_DRAINAGE_NOT_REPRESENTED';

export interface HydrologyWarning {
  code: HydrologyWarningCode;
  severity: 'info' | 'warning' | 'critical';
  title: string;
  detail: string;
}

export interface AoiPolygonGeometry {
  type: 'Polygon';
  coordinates: number[][][];
}

export interface NormalizedHydrologyAoi {
  label: string;
  bbox: [number, number, number, number]; // [minLon, minLat, maxLon, maxLat]
  bufferedBbox: [number, number, number, number];
  bufferKm: number;
  geometry: AoiPolygonGeometry;
  centroid: { lat: number; lng: number };
  geodesicAreaM2: number;
  geodesicAreaHa: number;
  geodesicAreaKm2: number;
  utmEpsg: number;
  utmZoneLabel: string;
}

export interface HydrologyPoint {
  lat: number;
  lng: number;
  label?: string;
  sourceType?: 'MANUAL_TEST_POINT' | 'MONITORING_SITE' | 'CITIZEN_REPORT' | 'INCIDENT' | 'GEOJSON_IMPORT';
  sourceRefId?: string;
}

export interface DemProviderStatus {
  id: HydrologyProviderId;
  name: string;
  role: 'PRIMARY_DEM' | 'METADATA_CATALOG' | 'SECONDARY_DEM' | 'POINT_CROSSCHECK' | 'HYDROGRAPHY_REF' | 'USER_UPLOAD';
  available: boolean;
  reachable: boolean;
  requiresAuth: boolean;
  authNote: string | null;
  supportedProducts: string[];
  nominalResolutionM: number | null;
  coverageDescription: string;
  license: string;
  attribution: string;
  officialUrl: string;
  lastCheckedAt: string;
  failureReason: string | null;
}

export interface DemDatasetMetadata {
  datasetId: string;
  providerId: HydrologyProviderId;
  productName: string;
  productVersion: string;
  tileIds: string[];
  bbox: [number, number, number, number];
  nativeResolutionM: number;
  analysisResolutionM: number;
  nativeCrs: string;
  projectedCrsEpsg: number;
  projectedCrsLabel: string;
  horizontalUnits: 'meters';
  verticalUnits: 'meters';
  acquisitionDate: string | null;
  width: number;
  height: number;
  cellWidthM: number;
  cellHeightM: number;
  cellAreaM2: number;
  validCellCount: number;
  totalCellCount: number;
  nodataPct: number;
  minElevationM: number;
  maxElevationM: number;
  meanElevationM: number;
  medianElevationM: number;
  rangeElevationM: number;
  stdDevElevationM: number;
  flatCellPct: number;
  lowReliefFraction: number;
  noDataValue: number;
  sha256: string;
  checksumVerified: boolean;
  sourceFiles: string[];
  attribution: string;
  license: string;
  isUserUpload: boolean;
  createdAt: string;
}

export interface DemQualityReport {
  overallRating: ModelConfidenceCategory;
  nodataPct: number;
  flatCellPct: number;
  lowReliefFraction: number;
  meanSlopeDeg: number;
  maxSlopeDeg: number;
  sinksDetectedBefore: number;
  sinksFilledCount: number;
  maxFillDepthM: number;
  meanFillDepthM: number;
  unresolvedSinksAfter: number;
  flowLoopsDetected: number;
  boundarySinkCells: number;
  edgeTouchesAoi: boolean;
  crossCheckSummary: {
    providerId: string;
    sampleCount: number;
    meanAbsDiffM: number | null;
    rmseM: number | null;
    maxAbsDiffM: number | null;
    status: 'VERIFIED' | 'UNAVAILABLE' | 'SKIPPED';
    note: string;
  } | null;
  warnings: HydrologyWarning[];
}

export interface StreamSegmentProperties {
  reachId: string;
  origin: StreamLayerOrigin;
  strahlerOrder: number;
  lengthM: number;
  lengthKm: number;
  upstreamAreaKm2: number;
  upstreamCellCount: number;
  startNodeId: string;
  endNodeId: string;
  startElevationM: number | null;
  endElevationM: number | null;
  elevationDropM: number | null;
  meanSlopePct: number | null;
  downstreamReachId: string | null;
  isHeadwater: boolean;
  isOutlet: boolean;
}

export interface StreamNetworkSummary {
  networkId: string;
  origin: StreamLayerOrigin;
  thresholdKm2: number;
  thresholdCells: number;
  reachCount: number;
  confluenceCount: number;
  headwaterCount: number;
  outletCount: number;
  maxStrahlerOrder: number;
  totalLengthKm: number;
  drainageDensityKmPerKm2: number | null;
  duplicateReachesRemoved: number;
  disconnectedComponents: number;
  topologyValid: boolean;
  orderCounts: Record<number, number>;
  geojson: GeoJSON.FeatureCollection<GeoJSON.LineString, StreamSegmentProperties>;
  confluencesGeoJson: GeoJSON.FeatureCollection<GeoJSON.Point, { nodeId: string; upstreamReaches: number; strahlerOrder: number; elevationM: number | null }>;
}

export interface SnappedOutletResult {
  originalPoint: HydrologyPoint;
  snappedPoint: HydrologyPoint;
  snapDistanceM: number;
  maxSnapDistanceM: number;
  snappedToStream: boolean;
  cellCol: number;
  cellRow: number;
  accumulatedCells: number;
  contributingAreaKm2: number;
  elevationM: number | null;
  associatedReachId: string | null;
  strahlerOrder: number | null;
}

export interface WatershedDelineationResult {
  watershedId: string;
  label: string;
  outlet: SnappedOutletResult;
  cellCount: number;
  areaM2: number;
  areaHa: number;
  areaKm2: number;
  polygonAreaKm2: number;
  rasterToPolygonDiffPct: number;
  perimeterKm: number;
  elevationMinM: number;
  elevationMaxM: number;
  elevationMeanM: number;
  reliefM: number;
  slopeMeanDeg: number;
  slopeMaxDeg: number;
  streamLengthKm: number | null;
  drainageDensityKmPerKm2: number | null;
  maxStrahlerOrder: number;
  touchesDemEdge: boolean;
  edgeCellCount: number;
  polygonValid: boolean;
  crsEpsg: number;
  geometryGeoJson: GeoJSON.Feature<GeoJSON.Polygon, Record<string, unknown>>;
  mainDrainagePathGeoJson: GeoJSON.Feature<GeoJSON.LineString, Record<string, unknown>> | null;
  warnings: HydrologyWarning[];
}

export interface WatershedComparisonResult {
  watersheds: Array<{ watershedId: string; label: string; areaKm2: number }>;
  relationships: Array<{
    watershedA: string;
    watershedB: string;
    relation: 'NESTED_A_IN_B' | 'NESTED_B_IN_A' | 'PARTIAL_OVERLAP' | 'DISJOINT';
    sharedAreaKm2: number;
    sharedDownstreamReach: boolean;
  }>;
  disclaimer: string;
}

export interface ConnectivityPathMetrics {
  directDistanceM: number;
  directDistanceKm: number;
  hydrologicalPathLengthM: number | null;
  hydrologicalPathLengthKm: number | null;
  sinuosityRatio: number | null;
  elevationStartM: number | null;
  elevationEndM: number | null;
  elevationDropM: number | null;
  meanPathSlopePct: number | null;
  interveningConfluences: number;
  sourceUpstreamAreaKm2: number | null;
  targetUpstreamAreaKm2: number | null;
  travelTimeNote: string;
}

export interface ConnectivityAnalysisResult {
  connectivityId: string;
  status: ConnectivityStatus;
  confidenceCategory: ModelConfidenceCategory;
  directionDescription: string;
  sourcePoint: SnappedOutletResult;
  targetPoint: SnappedOutletResult;
  sourceInTargetCatchment: boolean;
  metrics: ConnectivityPathMetrics;
  pathGeoJson: GeoJSON.Feature<GeoJSON.LineString, Record<string, unknown>> | null;
  confluencePointsGeoJson: GeoJSON.FeatureCollection<GeoJSON.Point, Record<string, unknown>>;
  upstreamReachIds: string[];
  downstreamReachIds: string[];
  warnings: HydrologyWarning[];
  scientificDisclaimer: string;
  provenanceNote: string;
}

export interface MultiSourceConnectivityResult {
  comparisonId: string;
  sources: HydrologyPoint[];
  targets: HydrologyPoint[];
  pairs: ConnectivityAnalysisResult[];
  sharedDownstreamReachIds: string[];
  connectedCount: number;
  disconnectedCount: number;
  scientificDisclaimer: string;
}

export interface ConfidenceFactorItem {
  factor: string;
  status: 'SUPPORTIVE' | 'CAUTION' | 'LIMITING' | 'UNAVAILABLE';
  value: string;
  explanation: string;
}

export interface ConfidenceAssessment {
  category: ModelConfidenceCategory;
  summary: string;
  isFieldValidated: false;
  factors: ConfidenceFactorItem[];
}

export interface HydrologyArtifactSummary {
  id: string;
  analysisRunId: string;
  kind:
    | 'DEM_RAW_GEOTIFF'
    | 'DEM_CONDITIONED_GEOTIFF'
    | 'SLOPE_GEOTIFF'
    | 'FLOW_DIR_GEOTIFF'
    | 'FLOW_ACC_GEOTIFF'
    | 'WATERSHED_GEOTIFF'
    | 'ELEVATION_PNG'
    | 'HILLSHADE_PNG'
    | 'SLOPE_PNG'
    | 'FLOW_ACC_PNG'
    | 'WATERSHED_PNG'
    | 'CONNECTIVITY_PNG'
    | 'WATERSHED_GEOJSON'
    | 'STREAMS_GEOJSON'
    | 'CONNECTIVITY_GEOJSON'
    | 'STATS_CSV'
    | 'PROVENANCE_JSON';
  label: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  sha256: string;
  bbox: [number, number, number, number] | null;
  crsEpsg: number | null;
  createdAt: string;
  downloadUrl: string;
}

export interface HydrologyJobEvent {
  id: string;
  jobId: string;
  status: HydrologyJobStatus;
  progressPct: number;
  message: string;
  createdAt: string;
}

export interface HydrologyJobRecord {
  id: string;
  ownerUid: string;
  jobType: 'FULL_PIPELINE' | 'DEM_ACQUIRE' | 'WATERSHED_DELINEATION' | 'CONNECTIVITY_TRACE';
  status: HydrologyJobStatus;
  progressPct: number;
  currentStageMessage: string;
  analysisRunId: string | null;
  idempotencyKey: string | null;
  parameters: Record<string, unknown>;
  error: { code: string; message: string } | null;
  events: HydrologyJobEvent[];
  createdAt: string;
  updatedAt: string;
}

export interface HydrologyAnalysisParameters {
  aoi: NormalizedHydrologyAoi;
  providerId: HydrologyProviderId;
  conditioningMethod: ConditioningMethod;
  flowAlgorithm: FlowAlgorithm;
  streamThresholdKm2: number;
  maxSnapDistanceM: number;
  maxRasterDimPx: number;
  includeOsmReference: boolean;
  includeElevationCrossCheck: boolean;
}

export interface HydrologyAnalysisRunSummary {
  id: string;
  ownerUid: string;
  ownerDisplay: string;
  title: string;
  aoiLabel: string;
  bbox: [number, number, number, number];
  crsEpsg: number;
  areaKm2: number;
  providerId: HydrologyProviderId;
  productName: string;
  resolutionM: number;
  status: HydrologyJobStatus;
  confidenceCategory: ModelConfidenceCategory;
  watershedCount: number;
  connectivityCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface SavedHydrologyAnalysisRecord extends HydrologyAnalysisRunSummary {
  parameters: HydrologyAnalysisParameters;
  demMetadata: DemDatasetMetadata;
  qualityReport: DemQualityReport;
  confidenceAssessment: ConfidenceAssessment;
  streamNetwork: StreamNetworkSummary;
  mfdSensitivity: {
    executed: boolean;
    method: string;
    agreementPct: number | null;
    note: string;
  } | null;
  watersheds: WatershedDelineationResult[];
  connectivityResults: ConnectivityAnalysisResult[];
  artifacts: HydrologyArtifactSummary[];
  warnings: HydrologyWarning[];
  scientificDisclaimer: string;
  processingEngine: {
    name: string;
    version: string;
    runtime: string;
    externalBinariesUsed: string[];
  };
  osmReferenceSummary: {
    fetched: boolean;
    featureCount: number;
    attribution: string;
    note: string;
  } | null;
}

export interface HydrologyRoleQuota {
  maxAoiAreaKm2: number;
  maxBufferKm: number;
  maxRasterDimPx: number;
  maxUploadBytes: number;
  maxConcurrentJobs: number;
  allowMultiSourceBatch: boolean;
  allowMfdComparison: boolean;
}

export const HYDROLOGY_ROLE_QUOTAS: Record<'member' | 'researcher' | 'reviewer' | 'admin', HydrologyRoleQuota> = {
  member: {
    maxAoiAreaKm2: 180,
    maxBufferKm: 4,
    maxRasterDimPx: 180,
    maxUploadBytes: 8 * 1024 * 1024,
    maxConcurrentJobs: 2,
    allowMultiSourceBatch: false,
    allowMfdComparison: false,
  },
  researcher: {
    maxAoiAreaKm2: 900,
    maxBufferKm: 8,
    maxRasterDimPx: 320,
    maxUploadBytes: 24 * 1024 * 1024,
    maxConcurrentJobs: 4,
    allowMultiSourceBatch: true,
    allowMfdComparison: true,
  },
  reviewer: {
    maxAoiAreaKm2: 400,
    maxBufferKm: 6,
    maxRasterDimPx: 240,
    maxUploadBytes: 12 * 1024 * 1024,
    maxConcurrentJobs: 2,
    allowMultiSourceBatch: true,
    allowMfdComparison: true,
  },
  admin: {
    maxAoiAreaKm2: 1600,
    maxBufferKm: 12,
    maxRasterDimPx: 360,
    maxUploadBytes: 32 * 1024 * 1024,
    maxConcurrentJobs: 6,
    allowMultiSourceBatch: true,
    allowMfdComparison: true,
  },
};

export interface HydrologyStudyPreset {
  id: string;
  label: string;
  region: string;
  description: string;
  bbox: [number, number, number, number];
  defaultStreamThresholdKm2: number;
  lowReliefExpected: boolean;
  suggestedOutlet?: HydrologyPoint;
  suggestedUpstream?: HydrologyPoint;
  suggestedDownstream?: HydrologyPoint;
}

export const HYDROLOGY_STUDY_PRESETS: HydrologyStudyPreset[] = [
  {
    id: 'dhaka-turag-buriganga',
    label: 'Buriganga–Turag Basin (Dhaka)',
    region: 'Bangladesh (Low-Relief Delta)',
    description:
      'Urban low-relief river corridor near Dhaka; demonstrates automatic LOW_RELIEF, urban drainage, and tidal/managed-waterway uncertainty warnings.',
    bbox: [90.30, 23.70, 90.44, 23.82],
    defaultStreamThresholdKm2: 1.5,
    lowReliefExpected: true,
    suggestedOutlet: { lat: 23.725, lng: 90.37, label: 'Selected Test Outlet (Manual)' },
  },
  {
    id: 'chittagong-rangamati-hills',
    label: 'Sitakunda–Chittagong Hill Range',
    region: 'Bangladesh (High-Relief Ridge)',
    description:
      'Higher-relief coastal hill catchments in southeastern Bangladesh with distinct ridge-to-valley drainage channels on SRTM 30 m terrain.',
    bbox: [91.64, 22.58, 91.78, 22.70],
    defaultStreamThresholdKm2: 0.8,
    lowReliefExpected: false,
    suggestedOutlet: { lat: 22.61, lng: 91.68, label: 'Selected Valley Outlet (Manual)' },
  },
  {
    id: 'santa-cruz-mountains-us',
    label: 'Santa Cruz Mountains / San Lorenzo',
    region: 'United States (Independent Basin)',
    description:
      'Steep forested watershed in northern California used to demonstrate reusable non-Bangladesh terrain routing, watershed delineation, and exports.',
    bbox: [-122.14, 37.06, -122.00, 37.18],
    defaultStreamThresholdKm2: 0.8,
    lowReliefExpected: false,
    suggestedOutlet: { lat: 37.08, lng: -122.07, label: 'Selected Basin Outlet (Manual)' },
  },
];

export const HYDROLOGY_SCIENTIFIC_DISCLAIMER =
  'Terrain-based hydrological connectivity and watershed analysis only. Outputs are model-derived from surface Digital Elevation Models and are NOT field-validated hydraulic simulations, real-time river-flow forecasts, chemical transport models, or confirmed pollution source attributions. Small urban drains, culverts, embankments, tidal reversals, and managed water infrastructure are not fully captured by surface DEMs.';
