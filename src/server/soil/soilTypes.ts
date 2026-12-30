export type SoilParameter =
  | 'moisture'
  | 'ph'
  | 'temperature'
  | 'ec'
  | 'nitrogen'
  | 'phosphorus'
  | 'potassium'
  | 'organic_carbon';

export type SoilMoistureBasis = 'VOLUMETRIC' | 'GRAVIMETRIC';

export type SoilDataOrigin = 'MEASURED' | 'IMPORTED' | 'SIMULATED' | 'DEMO';

export type SoilQualityStatus =
  | 'NOT_ASSESSED'
  | 'VALIDATED'
  | 'SUSPECT'
  | 'INVALID'
  | 'POOR';

export type SoilConditionStatus =
  | 'WITHIN_RANGE'
  | 'OUTSIDE_RANGE'
  | 'NO_RANGE_CONFIGURED'
  | 'NO_DATA';

export interface SoilParameterDefinition {
  key: SoilParameter;
  label: string;
  shortLabel: string;
  isNutrient: boolean;
  allowedUnits: readonly string[];
  defaultUnit: string;
  minPhysical: number;
  maxPhysical: number;
  requiresMoistureBasis?: boolean;
  requiresMethodNote: string;
  suggestedMethods: readonly string[];
  validationRule: string;
  helpNote: string;
}

export const SOIL_PARAMETER_DEFINITIONS: Record<SoilParameter, SoilParameterDefinition> = {
  moisture: {
    key: 'moisture',
    label: 'Soil moisture',
    shortLabel: 'Moisture',
    isNutrient: false,
    allowedUnits: ['%'],
    defaultUnit: '%',
    minPhysical: 0,
    maxPhysical: 100,
    requiresMoistureBasis: true,
    requiresMethodNote: 'State whether volumetric (% v/v) or gravimetric (% w/w). Never mix both in one series.',
    suggestedMethods: [
      'TDR probe (volumetric)',
      'Capacitance probe (volumetric)',
      'Oven-dry 105°C (gravimetric)',
      'Field tensiometer',
    ],
    validationRule: 'Moisture must be between 0 and 100%.',
    helpNote: 'Volumetric moisture measures water volume per soil volume; gravimetric measures water mass per dry soil mass.',
  },
  ph: {
    key: 'ph',
    label: 'Soil pH',
    shortLabel: 'pH',
    isNutrient: false,
    allowedUnits: ['pH'],
    defaultUnit: 'pH',
    minPhysical: 0,
    maxPhysical: 14,
    requiresMethodNote: 'State suspension method (e.g., 1:1 water, 1:2.5 water, or 0.01M CaCl₂).',
    suggestedMethods: [
      '1:2.5 soil:water suspension',
      '1:1 soil:water suspension',
      '1:2 soil:0.01M CaCl₂',
      'Saturated paste',
    ],
    validationRule: 'pH must be between 0 and 14.',
    helpNote: 'Soil pH measured in CaCl₂ is typically 0.3–0.8 units lower than pH measured in deionized water.',
  },
  temperature: {
    key: 'temperature',
    label: 'Soil temperature',
    shortLabel: 'Temperature',
    isNutrient: false,
    allowedUnits: ['°C'],
    defaultUnit: '°C',
    minPhysical: -50,
    maxPhysical: 80,
    requiresMethodNote: 'State exact measurement depth (cm) and sensor/thermometer type.',
    suggestedMethods: [
      'Digital probe thermometer',
      'PT100 RTD thermistor',
      'Thermocouple needle',
    ],
    validationRule: 'Soil temperature must be between -50 and 80 °C.',
    helpNote: 'Temperature fluctuates strongly by depth and time of day; always compare readings at matching depths.',
  },
  ec: {
    key: 'ec',
    label: 'Electrical conductivity',
    shortLabel: 'EC',
    isNutrient: false,
    allowedUnits: ['dS/m'],
    defaultUnit: 'dS/m',
    minPhysical: 0,
    maxPhysical: 200,
    requiresMethodNote: 'State extract method (e.g., 1:5 soil:water or saturated paste ECe).',
    suggestedMethods: [
      '1:5 soil:water extract',
      '1:2 soil:water extract',
      'Saturated paste extract (ECe)',
      'Bulk pore-water probe',
    ],
    validationRule: 'Electrical conductivity must be between 0 and 200 dS/m.',
    helpNote: 'EC reflects soluble salt concentration; ECe and 1:5 extracts yield different numeric values.',
  },
  nitrogen: {
    key: 'nitrogen',
    label: 'Total / available nitrogen (N)',
    shortLabel: 'Nitrogen (N)',
    isNutrient: true,
    allowedUnits: ['mg/kg', '%'],
    defaultUnit: 'mg/kg',
    minPhysical: 0,
    maxPhysical: 100000,
    requiresMethodNote: 'State analytical extraction method (e.g., Kjeldahl, Dumas, KCl extract).',
    suggestedMethods: ['Kjeldahl digestion', 'Dumas combustion', '2M KCl extract (mineral N)', 'Colorimetric lab assay'],
    validationRule: 'Nitrogen must be a non-negative finite number.',
    helpNote: 'Total N and plant-available mineral N (NH₄⁺/NO₃⁻) are not directly interchangeable.',
  },
  phosphorus: {
    key: 'phosphorus',
    label: 'Available phosphorus (P)',
    shortLabel: 'Phosphorus (P)',
    isNutrient: true,
    allowedUnits: ['mg/kg', '%'],
    defaultUnit: 'mg/kg',
    minPhysical: 0,
    maxPhysical: 100000,
    requiresMethodNote: 'State extraction method (e.g., Olsen, Bray-1, Mehlich-3).',
    suggestedMethods: ['Olsen (NaHCO₃)', 'Bray-1', 'Mehlich-3', 'ICP-OES total digest'],
    validationRule: 'Phosphorus must be a non-negative finite number.',
    helpNote: 'Olsen and Bray extractions target different soil pH regimes and cannot be pooled directly.',
  },
  potassium: {
    key: 'potassium',
    label: 'Exchangeable potassium (K)',
    shortLabel: 'Potassium (K)',
    isNutrient: true,
    allowedUnits: ['mg/kg', '%'],
    defaultUnit: 'mg/kg',
    minPhysical: 0,
    maxPhysical: 100000,
    requiresMethodNote: 'State extraction method (e.g., Ammonium acetate 1M pH 7, Mehlich-3).',
    suggestedMethods: ['1M Ammonium acetate (pH 7)', 'Mehlich-3', 'Flame photometry lab assay'],
    validationRule: 'Potassium must be a non-negative finite number.',
    helpNote: 'Report extraction reagent and units explicitly so seasonal comparisons remain scientifically valid.',
  },
  organic_carbon: {
    key: 'organic_carbon',
    label: 'Soil organic carbon (SOC)',
    shortLabel: 'Organic Carbon',
    isNutrient: true,
    allowedUnits: ['%', 'mg/kg'],
    defaultUnit: '%',
    minPhysical: 0,
    maxPhysical: 1000000,
    requiresMethodNote: 'State analytical method (e.g., Walkley–Black or dry combustion).',
    suggestedMethods: ['Dry combustion (CN analyzer)', 'Walkley–Black wet oxidation', 'Loss on ignition (LOI estimate)'],
    validationRule: 'Organic carbon must be a non-negative finite number (≤ 100 if unit is %).',
    helpNote: 'Walkley–Black recoveries vary by soil type and should not be mixed with dry combustion without calibration.',
  },
};

export const CORE_SOIL_PARAMETERS: readonly SoilParameter[] = ['moisture', 'ph', 'temperature', 'ec'] as const;
export const NUTRIENT_SOIL_PARAMETERS: readonly SoilParameter[] = [
  'nitrogen',
  'phosphorus',
  'potassium',
  'organic_carbon',
] as const;
export const ALL_SOIL_PARAMETERS: readonly SoilParameter[] = [
  ...CORE_SOIL_PARAMETERS,
  ...NUTRIENT_SOIL_PARAMETERS,
] as const;

export const SOIL_COPY = {
  emptySites: 'No soil monitoring sites yet.',
  singleSampleTrend: 'At least two samples are needed to show change.',
  nutrientsUnavailable: 'Nutrient data not collected at this site',
  conditionLabels: {
    WITHIN_RANGE: 'Within configured range',
    OUTSIDE_RANGE: 'Outside configured range',
    NO_RANGE_CONFIGURED: 'No range configured',
    NO_DATA: 'No data',
  } as Record<SoilConditionStatus, string>,
  noCompositeScoreNotice:
    'Condition overview evaluates each parameter individually against configured reference ranges. EcoSphere AI does not emit a single composite "soil health score" in version 1.',
} as const;

export interface SoilSiteRecord {
  id: string;
  name: string;
  region: string;
  description: string;
  lat: number;
  lng: number;
  precisionM: number;
  elevationM: number | null;
  landUse: string;
  soilTexture: string;
  privacyMode: 'public_approximate' | 'restricted_organization';
  linkedDeviceId: string | null;
  ownerUid: string;
  isActive: boolean;
  isDemo: boolean;
  createdAt: string;
  updatedAt: string;
  sampleCount?: number;
  latestSampledAt?: string | null;
  depthsCm?: number[];
  methods?: string[];
  hasNutrients?: boolean;
}

export interface SoilSampleRecord {
  id: string;
  siteId: string;
  sampledAt: string;
  depthCm: number;
  depthLabel: string;
  parameter: SoilParameter;
  value: number;
  unit: string;
  moistureBasis: SoilMoistureBasis | null;
  method: string;
  extractMethod: string;
  instrumentOrLab: string;
  dataOrigin: SoilDataOrigin;
  providerName: string;
  qualityStatus: SoilQualityStatus;
  qualityFlags: string[];
  note: string;
  attachmentName: string | null;
  attachmentMime: string | null;
  attachmentSizeBytes: number | null;
  attachmentSha256: string | null;
  attachmentStorageName: string | null;
  importBatchId: string | null;
  idempotencyKey: string | null;
  supersedesSampleId: string | null;
  recordedByUid: string;
  recordedByRole: string;
  isDemo: boolean;
  isSimulated: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface SoilParameterRangeRecord {
  id: string;
  siteId: string | null;
  parameter: SoilParameter;
  unit: string;
  moistureBasis: SoilMoistureBasis | null;
  depthCm: number | null;
  minValue: number;
  maxValue: number;
  referenceStandard: string;
  configuredByUid: string;
  createdAt: string;
  updatedAt: string;
}

export interface SoilImportBatchRecord {
  id: string;
  siteId: string;
  providerName: string;
  fileName: string;
  sha256: string;
  rowCount: number;
  acceptedCount: number;
  rejectedCount: number;
  errors: Array<{ row: number; message: string }>;
  importedByUid: string;
  createdAt: string;
}

export interface SoilConditionItem {
  parameter: SoilParameter;
  label: string;
  isNutrient: boolean;
  status: SoilConditionStatus;
  statusLabel: string;
  latestValue: number | null;
  unit: string | null;
  moistureBasis: SoilMoistureBasis | null;
  method: string | null;
  depthCm: number | null;
  sampledAt: string | null;
  dataOrigin: SoilDataOrigin | null;
  qualityStatus: SoilQualityStatus | null;
  sampleCount: number;
  trendAvailable: boolean;
  trendMessage: string | null;
  mixedMethodsWarning: boolean;
  distinctMethods: string[];
  distinctMoistureBases: SoilMoistureBasis[];
  range: {
    id: string;
    minValue: number;
    maxValue: number;
    unit: string;
    referenceStandard: string;
    scope: 'site' | 'global';
  } | null;
}

export interface SoilDiscreteSeries {
  seriesId: string;
  parameter: SoilParameter;
  label: string;
  unit: string;
  method: string;
  moistureBasis: SoilMoistureBasis | null;
  depthCm: number | null;
  dataOrigin: SoilDataOrigin;
  points: Array<{
    sampleId: string;
    sampledAt: string;
    value: number;
    depthCm: number;
    qualityStatus: SoilQualityStatus;
    instrumentOrLab: string;
    gapFromPreviousDays: number | null;
  }>;
}

export interface CreateSoilSiteInput {
  name: string;
  region: string;
  description?: string;
  lat: number;
  lng: number;
  precisionM?: number;
  elevationM?: number | null;
  landUse?: string;
  soilTexture?: string;
  privacyMode?: 'public_approximate' | 'restricted_organization';
  linkedDeviceId?: string | null;
  isDemo?: boolean;
}

export interface CreateSoilSampleInput {
  sampledAt: string;
  depthCm: number;
  parameter: SoilParameter;
  value: number;
  unit?: string;
  moistureBasis?: SoilMoistureBasis | null;
  method: string;
  extractMethod?: string;
  instrumentOrLab?: string;
  dataOrigin?: SoilDataOrigin;
  providerName?: string;
  note?: string;
  idempotencyKey?: string | null;
  supersedesSampleId?: string | null;
  importBatchId?: string | null;
  isDemo?: boolean;
  isSimulated?: boolean;
}
