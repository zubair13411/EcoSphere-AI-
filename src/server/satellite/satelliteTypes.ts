export type SpectralIndexType = 'NDVI' | 'NDWI' | 'MNDWI' | 'NDBI' | 'NDMI';

export type ImageryProductMode =
  | 'TRUE_COLOR'
  | 'FALSE_COLOR'
  | 'NDVI'
  | 'NDWI'
  | 'MNDWI'
  | 'NDBI'
  | 'NDMI'
  | 'SCL_MASK'
  | 'CHANGE_MAP';

export type CompositeStrategy = 'SINGLE_SCENE' | 'MEDIAN' | 'LEAST_CLOUDY';

export type CopernicusCatalogStatus =
  | 'CATALOG_AVAILABLE'
  | 'RATE_LIMITED'
  | 'UPSTREAM_UNAVAILABLE';

export type CopernicusProcessingStatus =
  | 'PROCESSING_READY'
  | 'CONFIGURATION_REQUIRED'
  | 'AUTHENTICATION_FAILED'
  | 'RATE_LIMITED'
  | 'UPSTREAM_UNAVAILABLE'
  | 'PROCESSING_FAILED';

export type SatelliteRunStatus =
  | 'COMPLETED'
  | 'INSUFFICIENT_CLEAR_OBSERVATIONS'
  | 'CONFIGURATION_REQUIRED'
  | 'AUTHENTICATION_FAILED'
  | 'RATE_LIMITED'
  | 'UPSTREAM_UNAVAILABLE'
  | 'PROCESSING_FAILED';

export type SatelliteJobStatus = 'QUEUED' | 'RUNNING' | 'COMPLETED' | 'FAILED' | 'CANCELLED';

export interface Sentinel2BandMeta {
  code: string;
  commonName: string;
  centralWavelengthNm: number;
  nativeResolutionM: 10 | 20 | 60;
  description: string;
}

export interface AoiPolygonGeometry {
  type: 'Polygon';
  coordinates: number[][][];
}

export interface NormalizedAoi {
  label: string;
  bbox: [number, number, number, number]; // [minLon, minLat, maxLon, maxLat]
  geometry: AoiPolygonGeometry;
  centroid: { lat: number; lng: number };
  geodesicAreaM2: number;
  geodesicAreaHa: number;
  geodesicAreaKm2: number;
  utmEpsg: number;
  utmZoneLabel: string;
}

export interface SclClassBreakdown {
  nodata: number | null;
  saturatedDefective: number | null;
  darkArea: number | null;
  cloudShadow: number | null;
  vegetation: number | null;
  notVegetated: number | null;
  water: number | null;
  unclassified: number | null;
  mediumProbaClouds: number | null;
  highProbaClouds: number | null;
  thinCirrus: number | null;
  snowIce: number | null;
}

export interface SatelliteSceneRecord {
  sceneId: string;
  collection: 'sentinel-2-l2a';
  acquisitionDatetimeUtc: string;
  acquisitionDate: string;
  platform: string;
  constellation: string;
  productType: string;
  processingLevel: string;
  processingBaseline: string | null;
  mgrsTile: string | null;
  relativeOrbit: number | null;
  absoluteOrbit: number | null;
  orbitState: string | null;
  cloudCoverPercent: number | null;
  snowCoverPercent: number | null;
  sunElevationDeg: number | null;
  sunAzimuthDeg: number | null;
  incidenceAngleDeg: number | null;
  gsdMeters: number;
  productSizeBytes: number | null;
  bbox: [number, number, number, number];
  geometry: Record<string, unknown>;
  sclStatisticsPct: SclClassBreakdown | null;
  quicklookAvailable: boolean;
  quicklookProxyUrl: string | null;
  stacSelfUrl: string | null;
  origin: 'OFFICIAL_EXTERNAL_DATA';
  attribution: string;
  cachedAt: string;
}

export interface SceneSearchRequest {
  bbox?: [number, number, number, number];
  aoiGeoJson?: unknown;
  dateFrom: string;
  dateTo: string;
  maxCloudCover?: number;
  limit?: number;
  paginationToken?: string | null;
}

export interface SceneSearchResponse {
  ok: boolean;
  catalogStatus: CopernicusCatalogStatus;
  scenes: SatelliteSceneRecord[];
  nextPaginationToken: string | null;
  totalReturned: number;
  query: {
    bbox: [number, number, number, number];
    dateFrom: string;
    dateTo: string;
    maxCloudCover: number;
    limit: number;
  };
  attribution: string;
  message: string;
}

export interface CloudMaskPolicy {
  excludeDarkAreaPixels?: boolean; // SCL 2
  excludeUnclassifiedPixels?: boolean; // SCL 7
  minValidCoveragePercent?: number; // Default 15%
}

export interface HistogramBin {
  binStart: number;
  binEnd: number;
  count: number;
  percentOfValid: number;
}

export interface SpectralIndexStatistics {
  indexType: SpectralIndexType;
  formula: string;
  bandsUsed: string[];
  nativeBandResolutionsM: Record<string, number>;
  effectiveResolutionM: number;
  unit: 'dimensionless_index';
  validPixelCount: number;
  min: number | null;
  max: number | null;
  mean: number | null;
  median: number | null;
  stdDev: number | null;
  p10: number | null;
  p25: number | null;
  p75: number | null;
  p90: number | null;
  histogram: HistogramBin[];
}

export interface CloudMaskCoverageStats {
  totalAoiPixels: number;
  validPixels: number;
  maskedCloudShadowPixels: number;
  maskedSnowIcePixels: number;
  noDataPixels: number;
  validCoveragePercent: number;
  aoiCloudShadowPercent: number;
  insufficientClearObservations: boolean;
  minValidCoverageThresholdPercent: number;
  excludedSclClasses: number[];
}

export interface SurfaceCoverProxyCategory {
  category:
    | 'SURFACE_WATER_CANDIDATE'
    | 'DENSE_VEGETATION_CANDIDATE'
    | 'MODERATE_VEGETATION_CANDIDATE'
    | 'BARE_OR_BUILT_UP_PROXY'
    | 'OTHER_CLEAR_SURFACE';
  label: string;
  classificationMethod: 'SPECTRAL_LAND_COVER_PROXY';
  pixelCount: number;
  areaM2: number;
  areaHa: number;
  areaKm2: number;
  percentOfValidPixels: number;
  ruleSummary: string;
}

export interface SinglePeriodIndexAnalysis {
  analysisId: string;
  runStatus: SatelliteRunStatus;
  dataOrigin: 'OFFICIAL_EXTERNAL_DATA' | 'CALCULATED_DATA';
  processingStatus: CopernicusProcessingStatus;
  aoi: NormalizedAoi;
  dateFrom: string;
  dateTo: string;
  targetSceneId: string | null;
  compositeStrategy: CompositeStrategy;
  requestedIndices: SpectralIndexType[];
  effectiveResolutionM: number;
  cloudMask: CloudMaskCoverageStats;
  indices: SpectralIndexStatistics[];
  surfaceCoverProxies: SurfaceCoverProxyCategory[];
  waterQualityDisclaimer: {
    status: 'NOT_VALIDATED';
    message: string;
    unmeasuredChemicalParameters: string[];
  };
  limitations: string[];
  methodologySummary: string;
  attribution: string;
  createdAt: string;
  artifacts: SatelliteArtifactSummary[];
}

export interface TemporalChangeCategoryStat {
  category:
    | 'WATER_GAIN_CANDIDATE'
    | 'WATER_LOSS_CANDIDATE'
    | 'VEGETATION_GAIN_CANDIDATE'
    | 'VEGETATION_LOSS_CANDIDATE'
    | 'BUILT_UP_INCREASE_CANDIDATE'
    | 'STABLE_SURFACE'
    | 'MASKED_EITHER_PERIOD';
  label: string;
  classificationType: 'OBSERVED_SURFACE_COVER_CHANGE' | 'MASKED_EXCLUDED';
  pixelCount: number;
  areaM2: number;
  areaHa: number;
  areaKm2: number;
  percentOfValidPairedPixels: number | null;
  percentOfTotalAoiPixels: number;
  meanDeltaPrimaryIndex: number | null;
}

export interface TemporalIndexDeltaSummary {
  indexType: SpectralIndexType;
  referenceMean: number | null;
  comparisonMean: number | null;
  meanDelta: number | null;
  medianDelta: number | null;
  p10Delta: number | null;
  p90Delta: number | null;
  validPairedPixels: number;
}

export interface TemporalChangeAnalysisResult {
  analysisId: string;
  runStatus: SatelliteRunStatus;
  processingStatus: CopernicusProcessingStatus;
  aoi: NormalizedAoi;
  referencePeriod: {
    dateFrom: string;
    dateTo: string;
    sceneId: string | null;
    compositeStrategy: CompositeStrategy;
    validCoveragePercent: number;
    sunElevationDeg: number | null;
  };
  comparisonPeriod: {
    dateFrom: string;
    dateTo: string;
    sceneId: string | null;
    compositeStrategy: CompositeStrategy;
    validCoveragePercent: number;
    sunElevationDeg: number | null;
  };
  daysBetweenMidpoints: number;
  effectiveResolutionM: number;
  pairedValidPixels: number;
  maskedEitherPeriodPixels: number;
  totalAoiPixels: number;
  pairedValidCoveragePercent: number;
  thresholdsUsed: {
    waterIndex: 'NDWI' | 'MNDWI';
    waterThreshold: number;
    waterDeltaThreshold: number;
    vegetationDeltaThreshold: number;
    builtUpDeltaThreshold: number;
  };
  indexDeltas: TemporalIndexDeltaSummary[];
  changeCategories: TemporalChangeCategoryStat[];
  confoundersAndLimitations: string[];
  methodologySummary: string;
  attribution: string;
  createdAt: string;
  artifacts: SatelliteArtifactSummary[];
}

export interface SatelliteArtifactSummary {
  id: string;
  analysisRunId: string;
  kind: 'PNG' | 'GEOTIFF' | 'CSV' | 'GEOJSON' | 'JSON';
  label: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  sha256: string;
  bbox: [number, number, number, number] | null;
  downloadUrl: string;
  createdAt: string;
}

export interface SavedSatelliteAnalysisRecord {
  id: string;
  ownerUid: string;
  ownerDisplay: string;
  analysisType: 'SINGLE_INDEX' | 'TEMPORAL_CHANGE' | 'PREVIEW';
  title: string;
  aoiLabel: string;
  aoiGeoJson: AoiPolygonGeometry;
  bbox: [number, number, number, number];
  crsEpsg: number;
  areaKm2: number;
  status: SatelliteRunStatus;
  availabilityStatus: string;
  sceneIds: string[];
  parameters: Record<string, unknown>;
  summary: Record<string, unknown>;
  limitations: string[];
  isSaved: boolean;
  isRestricted: boolean;
  artifacts: SatelliteArtifactSummary[];
  changeResults: TemporalChangeCategoryStat[];
  createdAt: string;
  updatedAt: string;
}

export interface SatelliteJobRecord {
  id: string;
  ownerUid: string;
  jobType: 'INDEX_ANALYSIS' | 'TEMPORAL_CHANGE' | 'PREVIEW_RENDER';
  status: SatelliteJobStatus;
  progressPct: number;
  analysisRunId: string | null;
  error: { code: string; message: string } | null;
  createdAt: string;
  updatedAt: string;
}

export interface SatelliteProviderStatusSummary {
  ok: boolean;
  service: 'ecosphere-satellite-intelligence-engine';
  feature: 'F03_SATELLITE_INTELLIGENCE';
  primaryMission: 'Copernicus Sentinel-2';
  primaryProduct: 'Sentinel-2 Level-2A (sentinel-2-l2a)';
  catalogStatus: CopernicusCatalogStatus;
  processingStatus: CopernicusProcessingStatus;
  catalogEndpoint: string;
  processingEndpoint: string;
  statisticsEndpoint: string;
  oauthConfigured: boolean;
  message: string;
  supportedIndices: Array<{
    id: SpectralIndexType;
    formula: string;
    bands: string[];
    effectiveResolutionM: number;
    useCase: string;
  }>;
  limits: {
    maxAoiAreaKm2: number;
    minAoiAreaKm2: number;
    maxRasterDimensionPx: number;
    defaultMinValidCoveragePercent: number;
  };
  activeJobsCount: number;
  checkedAt: string;
}
