/**
 * Environmental Report Domain Catalog, Subcategories, Measurement Templates & Privacy Presets.
 * Single source of truth shared across Composer, Explorer, Detail, Reviewer Queue & Dashboard.
 */

import type {
  EnvironmentalCategory,
  ObservationFrequency,
  PublicLocationPrecisionMode,
  VerificationChecklistItem,
} from '../../data/types';

export interface ReportCategoryMeta {
  id: EnvironmentalCategory;
  label: string;
  shortLabel: string;
  description: string;
  subcategories: string[];
}

export const REPORT_CATEGORIES: ReportCategoryMeta[] = [
  {
    id: 'water',
    label: 'Water pollution / quality',
    shortLabel: 'Water',
    description: 'Sediment plumes, algal blooms, odour, foam, discolouration, culvert discharge, or low flow.',
    subcategories: [
      'Visible sediment or turbidity',
      'Foam, sheen, or surface film',
      'Algal bloom or discolouration',
      'Unusual odour or outfall discharge',
      'Blocked culvert or bank erosion',
      'Other water observation',
    ],
  },
  {
    id: 'air',
    label: 'Air quality / odour / smoke',
    shortLabel: 'Air',
    description: 'Smoke plumes, burning debris, chemical/solvent odours, dust clouds, or exhaust buildup.',
    subcategories: [
      'Smoke or open burning',
      'Chemical or solvent odour',
      'Excessive construction or road dust',
      'Localized exhaust or idling plume',
      'Other air observation',
    ],
  },
  {
    id: 'soil',
    label: 'Soil contamination / erosion',
    shortLabel: 'Soil',
    description: 'Soil staining, chemical spills on ground, compaction, washout gullies, or bare slope loss.',
    subcategories: [
      'Surface staining or suspected spill',
      'Sheet or gully erosion',
      'Compaction or bare ground runoff',
      'Suspicious buried debris',
      'Other soil observation',
    ],
  },
  {
    id: 'waste',
    label: 'Waste / illegal dumping',
    shortLabel: 'Waste',
    description: 'Dumped rubble, plastics, tyres, overflowing public bins, or litter near waterways.',
    subcategories: [
      'Construction rubble or inert waste',
      'Household or bulky dumping',
      'Suspected hazardous containers (do not open)',
      'Riparian litter accumulation',
      'Overflowing collection point',
    ],
  },
  {
    id: 'trees',
    label: 'Deforestation / tree loss',
    shortLabel: 'Trees',
    description: 'Unexplained felling, damaged young plantings, canopy dieback, or root-zone disturbance.',
    subcategories: [
      'Tree felling or clearing',
      'Stressed or damaged sapling',
      'Canopy dieback or pest damage',
      'Root-zone soil compaction',
      'Other tree observation',
    ],
  },
  {
    id: 'biodiversity',
    label: 'Biodiversity / wildlife / invasive species',
    shortLabel: 'Biodiversity',
    description: 'Habitat disruption, fish or bird distress, invasive plant spread, or notable indicator species.',
    subcategories: [
      'Suspected invasive plant spread',
      'Aquatic or riparian wildlife distress',
      'Habitat disturbance near nesting area',
      'Unusual species sighting',
      'Other biodiversity observation',
    ],
  },
  {
    id: 'noise',
    label: 'Noise / industrial disturbance',
    shortLabel: 'Noise',
    description: 'Sustained generator noise, heavy machinery outside hours, or persistent acoustic disturbance.',
    subcategories: [
      'Sustained generator or pump noise',
      'Heavy machinery or haulage noise',
      'Night-time industrial disturbance',
      'Other noise observation',
    ],
  },
  {
    id: 'land',
    label: 'Land cover / drainage change',
    shortLabel: 'Land',
    description: 'Unpermitted grading, altered surface drainage, wetland infilling, or boundary encroachment.',
    subcategories: [
      'Altered surface drainage or pooling',
      'Bank or slope excavation',
      'Wetland verge disturbance',
      'Other land observation',
    ],
  },
  {
    id: 'other',
    label: 'Other environmental observation',
    shortLabel: 'Other',
    description: 'Environmental concerns that span multiple categories or do not fit cleanly above.',
    subcategories: ['Cross-domain issue', 'Safety hazard near monitoring site', 'General field note'],
  },
];

export const OBSERVATION_FREQUENCY_OPTIONS: Array<{
  value: ObservationFrequency;
  label: string;
  description: string;
}> = [
  { value: 'ONE_TIME', label: 'One-time event', description: 'Observed on a single occasion.' },
  { value: 'REPEATED', label: 'Repeated', description: 'Observed multiple times over recent days or weeks.' },
  { value: 'ONGOING', label: 'Ongoing / continuous', description: 'Persists across multiple hours or visits.' },
  { value: 'UNKNOWN', label: 'Unknown', description: 'Cannot determine whether this happened before.' },
];

export interface AreaPresetOption {
  areaCode: string;
  label: string;
  lat: number;
  lng: number;
  description: string;
}

export const REPORT_AREA_PRESETS: AreaPresetOption[] = [
  {
    areaCode: 'demo-area-1',
    label: 'Area 1 — Sample Creek Basin',
    lat: 51.462,
    lng: -0.922,
    description: 'Watershed creek reach, culvert outfall, and simulated urban air zone.',
  },
  {
    areaCode: 'demo-area-2',
    label: 'Area 2 — Ridge Sample Plot',
    lat: 51.446,
    lng: -0.903,
    description: 'Terraced agricultural ridge, soil plot, and young sapling rows.',
  },
  {
    areaCode: 'demo-area-3',
    label: 'Area 3 — North Woodland',
    lat: 51.48,
    lng: -0.95,
    description: 'Riparian buffer and mixed woodland canopy transect.',
  },
];

export const PUBLIC_PRECISION_OPTIONS: Array<{
  value: PublicLocationPrecisionMode;
  label: string;
  description: string;
}> = [
  {
    value: 'area_only',
    label: 'Area only (±1000 m)',
    description: 'Shows only the broad basin or woodland area publicly.',
  },
  {
    value: 'approximate_500m',
    label: 'Approximate 500 m zone',
    description: 'Snaps public markers to a ~500 m privacy grid (recommended default).',
  },
  {
    value: 'approximate_250m',
    label: 'Approximate 250 m zone',
    description: 'Snaps public markers to a ~250 m zone while hiding exact street/home pins.',
  },
];

export interface MeasurementParameterPreset {
  id: string;
  label: string;
  unit: string;
  suggestedMin?: number;
  suggestedMax?: number;
  note: string;
}

export const MEASUREMENT_PARAMETER_PRESETS: MeasurementParameterPreset[] = [
  { id: 'pH', label: 'Water or Soil pH', unit: 'pH', suggestedMin: 0, suggestedMax: 14, note: '0–14 scale' },
  { id: 'Turbidity', label: 'Turbidity', unit: 'NTU', suggestedMin: 0, suggestedMax: 4000, note: 'Handheld sonde or Secchi estimate' },
  { id: 'Dissolved oxygen', label: 'Dissolved oxygen', unit: 'mg/L', suggestedMin: 0, suggestedMax: 25, note: 'Field probe reading' },
  { id: 'Temperature', label: 'Temperature', unit: '°C', suggestedMin: -30, suggestedMax: 60, note: 'Ambient or water temperature' },
  { id: 'Conductivity', label: 'Electrical conductivity', unit: 'µS/cm', suggestedMin: 0, suggestedMax: 100000, note: 'Handheld EC meter' },
  { id: 'PM2.5', label: 'PM2.5 particulates', unit: 'µg/m³', suggestedMin: 0, suggestedMax: 1000, note: 'Portable optical counter' },
  { id: 'PM10', label: 'PM10 particulates', unit: 'µg/m³', suggestedMin: 0, suggestedMax: 2000, note: 'Portable optical counter' },
  { id: 'Noise', label: 'Sound pressure level', unit: 'dBA', suggestedMin: 20, suggestedMax: 140, note: 'Calibrated or phone meter (state method)' },
  { id: 'Custom', label: 'Other custom parameter', unit: '', note: 'Specify parameter name and unit explicitly' },
];

export const DEFAULT_REVIEWER_CHECKLIST: VerificationChecklistItem[] = [
  { criterion: 'Observation date, location zone, and description are internally consistent', met: false },
  { criterion: 'No identifiable faces, licence plates, or private home interiors appear in evidence', met: false },
  { criterion: 'Evidence matches stated category and potential duplicates have been checked', met: false },
  { criterion: 'Claims and optional readings avoid presenting citizen estimates as lab certification', met: false },
];

export function getReportCategoryMeta(category: EnvironmentalCategory): ReportCategoryMeta {
  return REPORT_CATEGORIES.find((c) => c.id === category) ?? REPORT_CATEGORIES[REPORT_CATEGORIES.length - 1];
}
