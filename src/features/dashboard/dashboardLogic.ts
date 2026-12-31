/**
 * Pure Dashboard Domain Logic, Aggregation, Provenance & Privacy Rules.
 * Blueprint §11, §12.0, §15, §16, §20.6–§20.9.
 * Decoupled from React/DOM for deterministic node:test verification.
 */

import { type Role, hasStrictAssignedRole } from '../../app/roles';
import {
  type AuthProviderCapabilities,
  ENVIRONMENTAL_TOPIC_OPTIONS,
  type OnboardingState,
  type PrivacySettings,
  type UserAccountProfile,
  type UserSettings,
} from '../../app/auth/authLogic';
import {
  formatTimestampPair,
  resolveStationStatusDisplay,
  summarizeAggregateOrigins,
} from '../../data/provenance';
import type {
  BaseDataRecord,
  CommunityReportRecord,
  DataProvenanceContext,
  DeviceRecord,
  EnvironmentalCategory,
  ForecastSeriesRecord,
  GeoLocation,
  InterventionRecord,
  MapFeatureMarker,
  MeasurementRecord,
  MonitoringDomain,
  NotificationRecord,
  ObservationRecord,
  Quality,
  ResearchItemRecord,
  RiskAssessmentRecord,
  RiskLevel,
  StationRecord,
  TreeRecord,
  VerificationRecord,
} from '../../data/types';
import type { ChartSeries } from '../../components/data/ChartFrame';

/* ==========================================================================
   1. Shared Dashboard Filter & Source Contracts
   ========================================================================== */

export type DashboardDataSourceMode = 'DEMO' | 'REAL' | 'UNAVAILABLE' | 'INSUFFICIENT_DATA';

export type DashboardTimeRange = '24h' | '7d' | '30d' | 'all';

export type DashboardDatasetKey =
  | 'water_do'
  | 'water_readings'
  | 'air_readings'
  | 'soil_readings'
  | 'reports_by_category';

export interface DashboardFilterState {
  areaCode: string; // 'all' | 'demo-area-1' | 'demo-area-2' | 'demo-area-3'
  timeRange: DashboardTimeRange;
  category: 'all' | EnvironmentalCategory;
  includeSimulated: boolean;
  dataset: DashboardDatasetKey;
  chartType: 'line' | 'bar';
}

export const DEFAULT_DASHBOARD_FILTERS: DashboardFilterState = {
  areaCode: 'all',
  timeRange: '7d',
  category: 'all',
  includeSimulated: true,
  dataset: 'water_do',
  chartType: 'line',
};

export interface DashboardAreaOption {
  code: string;
  label: string;
}

export const DASHBOARD_AREA_OPTIONS: DashboardAreaOption[] = [
  { code: 'all', label: 'All recorded areas' },
  { code: 'demo-area-1', label: 'Area 1 — Sample Creek Basin' },
  { code: 'demo-area-2', label: 'Area 2 — Ridge Sample Plot' },
  { code: 'demo-area-3', label: 'Area 3 — North Woodland' },
];

export const DASHBOARD_TIME_RANGE_OPTIONS: Array<{ value: DashboardTimeRange; label: string }> = [
  { value: '24h', label: '24h' },
  { value: '7d', label: '7d' },
  { value: '30d', label: '30d' },
  { value: 'all', label: 'All recorded' },
];

export const DASHBOARD_CATEGORY_OPTIONS: Array<{
  value: 'all' | EnvironmentalCategory;
  label: string;
}> = [
  { value: 'all', label: 'All categories' },
  { value: 'water', label: 'Water quality' },
  { value: 'air', label: 'Air quality' },
  { value: 'soil', label: 'Soil health' },
  { value: 'waste', label: 'Waste & dumping' },
  { value: 'trees', label: 'Trees & planting' },
  { value: 'biodiversity', label: 'Biodiversity & wildlife' },
  { value: 'noise', label: 'Noise & disturbance' },
  { value: 'land', label: 'Land cover' },
];

export interface SavedDashboardView {
  id: string;
  name: string;
  filters: DashboardFilterState;
  savedAt: string;
}

export interface SystemIntegrationReadiness {
  id: string;
  label: string;
  mode: DashboardDataSourceMode;
  statusLabel: string;
  detail: string;
  requiredConfig?: readonly string[];
}

export interface RawDashboardDatasetBundle {
  measurements: MeasurementRecord[];
  stations: StationRecord[];
  devices: DeviceRecord[];
  observations: ObservationRecord[];
  riskAssessments: RiskAssessmentRecord[];
  forecasts: ForecastSeriesRecord[];
  reports: CommunityReportRecord[];
  verifications: VerificationRecord[];
  trees: TreeRecord[];
  interventions: InterventionRecord[];
  researchItems: ResearchItemRecord[];
  notifications: NotificationRecord[];
  mapMarkers: MapFeatureMarker[];
}

/* ==========================================================================
   2. Resilient Parsing & Normalization Helpers
   ========================================================================== */

export function parseTimestampMs(iso: string | null | undefined): number | null {
  if (!iso || typeof iso !== 'string') return null;
  const ms = new Date(iso).getTime();
  return Number.isFinite(ms) ? ms : null;
}

export function sanitizeFiniteNumber(value: unknown): number | null {
  if (typeof value !== 'number') return null;
  return Number.isFinite(value) ? value : null;
}

export function resolveGreeting(displayName: string, nowDate: Date = new Date()): string {
  const hour = nowDate.getHours();
  const part = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
  const safeName = displayName.trim() || 'Participant';
  return `${part}, ${safeName}`;
}

/**
 * Resolves time-range cutoff deterministically against the latest timestamp present
 * in the active dataset (or wall-clock when newer), avoiding stale demo fixtures
 * accidentally showing zero rows in 24h/7d filters months later.
 */
export function resolveReferenceNowMs(
  records: ReadonlyArray<{ observedAt?: string; createdAt?: string; generatedAt?: string }>,
  explicitReferenceMs?: number,
): number {
  if (typeof explicitReferenceMs === 'number' && Number.isFinite(explicitReferenceMs)) {
    return explicitReferenceMs;
  }
  let latest = 0;
  for (const r of records) {
    const ms =
      parseTimestampMs(r.observedAt) ??
      parseTimestampMs(r.generatedAt) ??
      parseTimestampMs(r.createdAt);
    if (ms !== null && ms > latest) {
      latest = ms;
    }
  }
  return latest > 0 ? latest : Date.now();
}

export function resolveTimeRangeCutoffMs(
  timeRange: DashboardTimeRange,
  referenceNowMs: number,
): number | null {
  const hourMs = 3600 * 1000;
  switch (timeRange) {
    case '24h':
      return referenceNowMs - 26 * hourMs; // 24h window + 2h grace for latest batch alignment
    case '7d':
      return referenceNowMs - 7 * 24 * hourMs;
    case '30d':
      return referenceNowMs - 30 * 24 * hourMs;
    case 'all':
    default:
      return null;
  }
}

export function isRecordWithinTimeWindow(
  iso: string | null | undefined,
  cutoffMs: number | null,
): boolean {
  if (cutoffMs === null) return true;
  const ms = parseTimestampMs(iso);
  if (ms === null) return false;
  return ms >= cutoffMs;
}

export function parseDashboardFiltersFromSearch(search: string): DashboardFilterState {
  const params = new URLSearchParams(search);
  const rawArea = params.get('area');
  const validArea = DASHBOARD_AREA_OPTIONS.some((a) => a.code === rawArea) ? rawArea! : 'all';

  const rawRange = params.get('range');
  const validRange: DashboardTimeRange =
    rawRange === '24h' || rawRange === '7d' || rawRange === '30d' || rawRange === 'all'
      ? rawRange
      : DEFAULT_DASHBOARD_FILTERS.timeRange;

  const rawCat = params.get('category');
  const validCat = DASHBOARD_CATEGORY_OPTIONS.some((c) => c.value === rawCat)
    ? (rawCat as DashboardFilterState['category'])
    : 'all';

  const simParam = params.get('sim');
  const includeSimulated = simParam === '0' || simParam === 'false' ? false : true;

  const rawDataset = params.get('dataset');
  const validDatasets: DashboardDatasetKey[] = [
    'water_do',
    'water_readings',
    'air_readings',
    'soil_readings',
    'reports_by_category',
  ];
  const dataset = validDatasets.includes(rawDataset as DashboardDatasetKey)
    ? (rawDataset as DashboardDatasetKey)
    : DEFAULT_DASHBOARD_FILTERS.dataset;

  const rawChartType = params.get('chart');
  const chartType = rawChartType === 'bar' ? 'bar' : 'line';

  return {
    areaCode: validArea,
    timeRange: validRange,
    category: validCat,
    includeSimulated,
    dataset,
    chartType,
  };
}

export function buildSearchFromDashboardFilters(filters: DashboardFilterState): string {
  const params = new URLSearchParams();
  if (filters.areaCode !== DEFAULT_DASHBOARD_FILTERS.areaCode) {
    params.set('area', filters.areaCode);
  }
  if (filters.timeRange !== DEFAULT_DASHBOARD_FILTERS.timeRange) {
    params.set('range', filters.timeRange);
  }
  if (filters.category !== DEFAULT_DASHBOARD_FILTERS.category) {
    params.set('category', filters.category);
  }
  if (filters.includeSimulated !== DEFAULT_DASHBOARD_FILTERS.includeSimulated) {
    params.set('sim', filters.includeSimulated ? '1' : '0');
  }
  if (filters.dataset !== DEFAULT_DASHBOARD_FILTERS.dataset) {
    params.set('dataset', filters.dataset);
  }
  if (filters.chartType !== DEFAULT_DASHBOARD_FILTERS.chartType) {
    params.set('chart', filters.chartType);
  }
  const str = params.toString();
  return str ? `?${str}` : '';
}

export function countActiveDashboardFilters(filters: DashboardFilterState): number {
  let count = 0;
  if (filters.areaCode !== DEFAULT_DASHBOARD_FILTERS.areaCode) count += 1;
  if (filters.timeRange !== DEFAULT_DASHBOARD_FILTERS.timeRange) count += 1;
  if (filters.category !== DEFAULT_DASHBOARD_FILTERS.category) count += 1;
  if (filters.includeSimulated !== DEFAULT_DASHBOARD_FILTERS.includeSimulated) count += 1;
  return count;
}

/* ==========================================================================
   3. Geographic Privacy Masking & Area Summaries
   ========================================================================== */

const AREA_COORDINATE_CENTROIDS: Record<string, { lat: number; lng: number; areaName: string }> = {
  'demo-area-1': { lat: 51.462, lng: -0.922, areaName: 'Area 1 — Sample Creek Basin' },
  'demo-area-2': { lat: 51.446, lng: -0.903, areaName: 'Area 2 — Ridge Sample Plot' },
  'demo-area-3': { lat: 51.48, lng: -0.95, areaName: 'Area 3 — North Woodland' },
};

function sanitizePublicAreaLabel(rawLabel: string | undefined, areaCode: string | undefined, isAreaOnly: boolean): string {
  const knownArea = areaCode ? AREA_COORDINATE_CENTROIDS[areaCode]?.areaName : undefined;
  if (isAreaOnly) {
    return knownArea ?? 'Approximate monitoring zone (area only)';
  }
  const base = rawLabel && rawLabel.trim().length > 0 ? rawLabel.trim() : knownArea ?? 'Sample Area';
  // Strip any street/house/unit-like specifics if somehow injected
  const cleaned = base.replace(/\b\d+\s+[A-Za-z]+\s+(Street|St|Road|Rd|Avenue|Ave|Lane|Ln)\b/gi, 'local track');
  return cleaned;
}

/**
 * Masks marker or record coordinates according to user privacy setting and public-zone rules:
 * - Never leaks raw street addresses or exact private pins for community reports.
 * - area_only collapses to coarse area centroid with ±1000 m precision.
 * - approximate_500m rounds coordinates to ~500 m grid (0.0045 deg) and enforces >=500 m precision.
 * - approximate_250m rounds coordinates to ~250 m grid (0.0022 deg) and enforces >=250 m precision.
 */
export function applyGeographicPrivacyMask(
  location: GeoLocation | undefined,
  precisionSetting: PrivacySettings['publicLocationPrecision'] = 'approximate_500m',
  options?: { isPublicStation?: boolean },
): GeoLocation {
  const areaCode = location?.areaCode;
  const centroid = areaCode ? AREA_COORDINATE_CENTROIDS[areaCode] : undefined;

  if (!location || !Number.isFinite(location.lat) || !Number.isFinite(location.lng)) {
    return {
      lat: centroid?.lat ?? 51.46,
      lng: centroid?.lng ?? -0.92,
      precisionM: 1000,
      label: sanitizePublicAreaLabel(location?.label, areaCode, true),
      isApproximate: true,
      areaCode,
    };
  }

  // Public physical monitoring stations keep station precision unless user masks everything to area_only
  if (options?.isPublicStation && precisionSetting !== 'area_only') {
    return {
      ...location,
      label: sanitizePublicAreaLabel(location.label, areaCode, false),
    };
  }

  if (precisionSetting === 'area_only') {
    return {
      lat: centroid?.lat ?? Number(location.lat.toFixed(2)),
      lng: centroid?.lng ?? Number(location.lng.toFixed(2)),
      precisionM: Math.max(location.precisionM || 0, 1000),
      label: `${sanitizePublicAreaLabel(location.label, areaCode, true)} (Area only)`,
      isApproximate: true,
      areaCode,
    };
  }

  const gridDeg = precisionSetting === 'approximate_500m' ? 0.0045 : 0.0022;
  const minPrecisionM = precisionSetting === 'approximate_500m' ? 500 : 250;
  const roundToGrid = (n: number) => Number((Math.round(n / gridDeg) * gridDeg).toFixed(4));

  return {
    lat: roundToGrid(location.lat),
    lng: roundToGrid(location.lng),
    precisionM: Math.max(location.precisionM || 0, minPrecisionM),
    label: sanitizePublicAreaLabel(location.label, areaCode, false),
    isApproximate: true,
    areaCode,
  };
}

export function maskMapMarkersForPrivacy(
  markers: readonly MapFeatureMarker[],
  precisionSetting: PrivacySettings['publicLocationPrecision'],
): MapFeatureMarker[] {
  return markers.map((marker) => ({
    ...marker,
    location: applyGeographicPrivacyMask(marker.location, precisionSetting, {
      isPublicStation: marker.layer === 'stations' || marker.layer === 'water' || marker.layer === 'soil',
    }),
  }));
}

export interface AreaGeographicSummary {
  areaCode: string;
  areaLabel: string;
  totalCount: number;
  verifiedCount: number;
  unverifiedCount: number;
  rejectedOrPoorCount: number;
  simulatedCount: number;
  openReportsCount: number;
}

export function buildGeographicAreaSummaries(params: {
  observations: readonly ObservationRecord[];
  reports: readonly CommunityReportRecord[];
  stations: readonly StationRecord[];
  riskAssessments: readonly RiskAssessmentRecord[];
}): AreaGeographicSummary[] {
  const buckets = new Map<string, AreaGeographicSummary>();

  const ensureArea = (areaCode?: string, fallbackLabel?: string): AreaGeographicSummary => {
    const code = areaCode || 'unspecified-area';
    const existing = buckets.get(code);
    if (existing) return existing;
    const knownLabel = AREA_COORDINATE_CENTROIDS[code]?.areaName;
    const created: AreaGeographicSummary = {
      areaCode: code,
      areaLabel: knownLabel ?? fallbackLabel ?? 'Area not tagged',
      totalCount: 0,
      verifiedCount: 0,
      unverifiedCount: 0,
      rejectedOrPoorCount: 0,
      simulatedCount: 0,
      openReportsCount: 0,
    };
    buckets.set(code, created);
    return created;
  };

  const countRecord = (record: BaseDataRecord, isOpenReport = false) => {
    const bucket = ensureArea(record.location?.areaCode, record.location?.label);
    bucket.totalCount += 1;
    if (record.isSimulated) {
      bucket.simulatedCount += 1;
    }
    if (record.reviewState === 'COMMUNITY_VERIFIED') {
      bucket.verifiedCount += 1;
    } else if (record.reviewState === 'NOT_VERIFIED' || record.quality === 'POOR') {
      bucket.rejectedOrPoorCount += 1;
    } else {
      bucket.unverifiedCount += 1;
    }
    if (isOpenReport) {
      bucket.openReportsCount += 1;
    }
  };

  for (const obs of params.observations) {
    countRecord(obs, false);
  }
  for (const rep of params.reports) {
    if (rep.status === 'DRAFT') continue;
    const isOpen =
      rep.status === 'SUBMITTED' ||
      rep.status === 'UNDER_REVIEW' ||
      rep.status === 'NEEDS_INFORMATION' ||
      rep.status === 'ADDITIONAL_INFORMATION_REQUESTED' ||
      rep.status === 'RESUBMITTED';
    countRecord(rep, isOpen);
  }
  for (const st of params.stations) {
    ensureArea(st.location?.areaCode, st.location?.label);
  }
  for (const risk of params.riskAssessments) {
    ensureArea(risk.location?.areaCode, risk.location?.label);
  }

  return Array.from(buckets.values()).sort((a, b) => a.areaCode.localeCompare(b.areaCode));
}

/* ==========================================================================
   4. Environmental Overview & Provenance Summary
   ========================================================================== */

export interface CategoryIssueCount {
  category: EnvironmentalCategory;
  label: string;
  count: number;
  verifiedCount: number;
}

export interface IntelligenceSentence {
  id: string;
  text: string;
  linkTo: string;
  linkLabel: string;
}

export interface DashboardOverviewSummary {
  dataMode: DashboardDataSourceMode;
  anchorTimestampUtc: string;
  observationsAndMeasurementsCount: number | null;
  physicalObservationsCount: number;
  simulatedReadingsCount: number;
  missingValuesCount: number;
  activeStationsReportingCount: number | null;
  totalPhysicalStationsCount: number;
  simulatedStationsCount: number;
  openReportsCount: number | null;
  reportsTotalCount: number;
  reportsVerifiedCount: number;
  verifiedReportsAndObsCount: number;
  unverifiedReportsAndObsCount: number;
  rejectedReportsAndObsCount: number;
  activeInterventionsCount: number | null;
  milestoneProgressLabel: string;
  issuesByCategory: CategoryIssueCount[];
  sentences: IntelligenceSentence[];
  provenanceAvailabilityBadge: string;
  provenanceSummaryText: string;
  provenanceContext: DataProvenanceContext;
}

function getCategoryLabel(category: EnvironmentalCategory): string {
  const match = ENVIRONMENTAL_TOPIC_OPTIONS.find((opt) => opt.id === category);
  if (match) return match.label;
  switch (category) {
    case 'biodiversity':
      return 'Biodiversity & wildlife';
    case 'noise':
      return 'Noise & disturbance';
    case 'other':
      return 'Other observations';
    default:
      return category;
  }
}

export function buildOverviewIntelligence(params: {
  measurements: readonly MeasurementRecord[];
  stations: readonly StationRecord[];
  observations: readonly ObservationRecord[];
  reports: readonly CommunityReportRecord[];
  interventions: readonly InterventionRecord[];
  riskAssessments: readonly RiskAssessmentRecord[];
  anchorTimestampUtc: string;
  isDemoMode: boolean;
}): DashboardOverviewSummary {
  const {
    measurements,
    stations,
    observations,
    reports,
    interventions,
    riskAssessments,
    anchorTimestampUtc,
    isDemoMode,
  } = params;

  const physicalMeasurements = measurements.filter((m) => !m.isSimulated);
  const simulatedMeasurements = measurements.filter((m) => m.isSimulated);
  const numericPhysicalMeasurements = physicalMeasurements.filter(
    (m) => sanitizeFiniteNumber(m.value) !== null && m.quality !== 'MISSING' && m.origin !== 'UNAVAILABLE',
  );
  const missingValuesCount = measurements.filter(
    (m) => sanitizeFiniteNumber(m.value) === null || m.quality === 'MISSING' || m.origin === 'UNAVAILABLE',
  ).length;

  const totalCombinedRecords = numericPhysicalMeasurements.length + observations.filter((o) => !o.isSimulated).length;
  const observationsAndMeasurementsCount =
    measurements.length === 0 && observations.length === 0 ? null : totalCombinedRecords;

  const physicalStations = stations.filter((s) => s.mode !== 'SIMULATED' && !s.isSimulated);
  const simulatedStations = stations.filter((s) => s.mode === 'SIMULATED' || s.isSimulated);
  const reportingPhysicalStations = physicalStations.filter(
    (s) => s.status === 'ONLINE' || s.status === 'MANUAL' || s.status === 'DELAYED',
  );
  const activeStationsReportingCount =
    stations.length === 0 ? null : reportingPhysicalStations.length;

  const nonDraftReports = reports.filter((r) => r.status !== 'DRAFT');
  const openReports = nonDraftReports.filter(
    (r) =>
      r.status === 'SUBMITTED' ||
      r.status === 'UNDER_REVIEW' ||
      r.status === 'NEEDS_INFORMATION' ||
      r.status === 'ADDITIONAL_INFORMATION_REQUESTED' ||
      r.status === 'RESUBMITTED',
  );
  const openReportsCount = nonDraftReports.length === 0 ? null : openReports.length;
  const reportsTotalCount = nonDraftReports.length;
  const reportsVerifiedCount = nonDraftReports.filter(
    (r) => r.reviewState === 'COMMUNITY_VERIFIED' || r.status === 'VERIFIED',
  ).length;

  const reviewable = [...observations.filter((o) => !o.isSimulated), ...reports];
  const verifiedReportsAndObsCount = reviewable.filter(
    (r) => r.reviewState === 'COMMUNITY_VERIFIED',
  ).length;
  const rejectedReportsAndObsCount = reviewable.filter(
    (r) => r.reviewState === 'NOT_VERIFIED' || r.quality === 'POOR',
  ).length;
  const unverifiedReportsAndObsCount = Math.max(
    0,
    reviewable.length - verifiedReportsAndObsCount - rejectedReportsAndObsCount,
  );

  const activeInterventions = interventions.filter(
    (i) => i.stage === 'IN_PROGRESS' || i.stage === 'APPROVED' || i.stage === 'PROPOSED',
  );
  const activeInterventionsCount =
    interventions.length === 0 ? null : activeInterventions.length;

  let completedMilestones = 0;
  let totalMilestones = 0;
  for (const item of interventions) {
    for (const ms of item.milestones) {
      totalMilestones += 1;
      if (ms.completed) completedMilestones += 1;
    }
  }
  const milestoneProgressLabel =
    totalMilestones > 0
      ? `${completedMilestones} of ${totalMilestones} milestones completed`
      : 'No intervention milestones in filter';

  // Category aggregation across observations + reports
  const categoryMap = new Map<EnvironmentalCategory, { count: number; verifiedCount: number }>();
  for (const item of reviewable) {
    const prev = categoryMap.get(item.category) ?? { count: 0, verifiedCount: 0 };
    categoryMap.set(item.category, {
      count: prev.count + 1,
      verifiedCount: prev.verifiedCount + (item.reviewState === 'COMMUNITY_VERIFIED' ? 1 : 0),
    });
  }
  const issuesByCategory: CategoryIssueCount[] = Array.from(categoryMap.entries())
    .map(([category, counts]) => ({
      category,
      label: getCategoryLabel(category),
      count: counts.count,
      verifiedCount: counts.verifiedCount,
    }))
    .sort((a, b) => b.count - a.count);

  // Grounded plain-language sentences (never invent numbers!)
  const sentences: IntelligenceSentence[] = [];
  if (totalCombinedRecords === 0 && simulatedMeasurements.length === 0) {
    sentences.push({
      id: 'summary-empty',
      text: 'No recorded physical or community observations match the active area and time filters.',
      linkTo: '/app/reports/new',
      linkLabel: 'Report an observation',
    });
  } else {
    sentences.push({
      id: 'summary-evidence',
      text: `${numericPhysicalMeasurements.length} physical numeric readings and ${observations.filter((o) => !o.isSimulated).length} community field observations were recorded in the active window${missingValuesCount > 0 ? ` (${missingValuesCount} missing reading excluded rather than converted to zero)` : ''}${simulatedMeasurements.length > 0 ? `; ${simulatedMeasurements.length} simulated air records are tracked separately` : ''}.`,
      linkTo: '/app/monitoring/water',
      linkLabel: 'Open water monitoring',
    });
  }

  const elevatedRisk = riskAssessments.find(
    (r) => r.level === 'MODERATE' || r.level === 'HIGH' || r.level === 'VERY_HIGH',
  );
  const insufficientRisk = riskAssessments.find((r) => r.level === 'INSUFFICIENT_DATA');
  if (elevatedRisk || insufficientRisk) {
    const parts: string[] = [];
    if (elevatedRisk) {
      parts.push(
        `${elevatedRisk.title} is at ${elevatedRisk.level.toLowerCase()} indication (${elevatedRisk.confidence.toLowerCase()} confidence)`,
      );
    }
    if (insufficientRisk) {
      parts.push(`${insufficientRisk.title} remains at Insufficient data`);
    }
    sentences.push({
      id: 'summary-risk',
      text: `${parts.join('; ')}.`,
      linkTo: '/app/intelligence/risk',
      linkLabel: 'Review risk rationale',
    });
  }

  if (reports.length > 0 || interventions.length > 0) {
    sentences.push({
      id: 'summary-actions',
      text: `${openReports.length} open community ${openReports.length === 1 ? 'report awaits' : 'reports await'} verification alongside ${activeInterventions.length} active local ${activeInterventions.length === 1 ? 'intervention' : 'interventions'} (${milestoneProgressLabel}).`,
      linkTo: '/app/interventions',
      linkLabel: 'View interventions',
    });
  }

  const aggregate = summarizeAggregateOrigins([
    ...physicalMeasurements,
    ...observations.filter((o) => !o.isSimulated),
  ]);

  const dataMode: DashboardDataSourceMode =
    measurements.length === 0 &&
    stations.length === 0 &&
    observations.length === 0 &&
    reports.length === 0
      ? 'INSUFFICIENT_DATA'
      : isDemoMode
        ? 'DEMO'
        : 'REAL';

  const provenanceAvailabilityBadge =
    aggregate.totalCount === 0
      ? '0 records'
      : `${aggregate.availableCount} of ${aggregate.totalCount} available (${aggregate.completenessPct}%)`;

  return {
    dataMode,
    anchorTimestampUtc,
    observationsAndMeasurementsCount,
    physicalObservationsCount: totalCombinedRecords,
    simulatedReadingsCount: simulatedMeasurements.length,
    missingValuesCount,
    activeStationsReportingCount,
    totalPhysicalStationsCount: physicalStations.length,
    simulatedStationsCount: simulatedStations.length,
    openReportsCount,
    reportsTotalCount,
    reportsVerifiedCount,
    verifiedReportsAndObsCount,
    unverifiedReportsAndObsCount,
    rejectedReportsAndObsCount,
    activeInterventionsCount,
    milestoneProgressLabel,
    issuesByCategory,
    sentences,
    provenanceAvailabilityBadge,
    provenanceSummaryText: aggregate.summaryText,
    provenanceContext: {
      origin: aggregate.totalCount === 0 ? 'UNAVAILABLE' : 'MEASURED',
      sourceName: isDemoMode ? 'Environmental Repository' : 'EcoSphere Repository',
      observedAt: anchorTimestampUtc,
      isDemo: isDemoMode,
      isSimulated: false,
      quality: aggregate.missingCount > 0 ? 'SUSPECT' : 'GOOD',
    },
  };
}

/* ==========================================================================
   5. Chart Series Builder (Strictly Grounded in Records, Null Gaps Preserved)
   ========================================================================== */

export interface TrendsChartBundle {
  datasetKey: DashboardDatasetKey;
  title: string;
  description: string;
  metric: string;
  unit: string;
  locationLabel: string;
  timeRangeLabel: string;
  lastUpdatedAt: string;
  provenance: DataProvenanceContext;
  series: ChartSeries[];
  referenceBand?: { min: number; max: number; label: string };
  status: 'ready' | 'empty' | 'unavailable';
  emptyTitle: string;
  emptyReason: string;
  comparisonNote: string;
}

export const DASHBOARD_DATASET_OPTIONS: Array<{
  value: DashboardDatasetKey;
  label: string;
}> = [
  { value: 'water_do', label: 'Dissolved Oxygen 24h & Forecast' },
  { value: 'water_readings', label: 'Water Metrics Snapshot (pH / DO / Turbidity)' },
  { value: 'air_readings', label: 'Air Quality Readings (Simulated)' },
  { value: 'soil_readings', label: 'Soil Moisture & Carbon Checks' },
  { value: 'reports_by_category', label: 'Reports & Field Observations by Category' },
];

export function buildTrendsDataset(params: {
  datasetKey: DashboardDatasetKey;
  filters: DashboardFilterState;
  measurements: readonly MeasurementRecord[];
  forecasts: readonly ForecastSeriesRecord[];
  reports: readonly CommunityReportRecord[];
  observations: readonly ObservationRecord[];
  cutoffMs: number | null;
  anchorTimestampUtc: string;
  isDemoMode: boolean;
}): TrendsChartBundle {
  const {
    datasetKey,
    filters,
    measurements,
    forecasts,
    reports,
    observations,
    cutoffMs,
    anchorTimestampUtc,
    isDemoMode,
  } = params;

  const selectedAreaLabel =
    DASHBOARD_AREA_OPTIONS.find((a) => a.code === filters.areaCode)?.label ?? filters.areaCode;
  const timeRangeLabel =
    DASHBOARD_TIME_RANGE_OPTIONS.find((t) => t.value === filters.timeRange)?.label ?? filters.timeRange;

  if (datasetKey === 'water_do') {
    const forecast = forecasts[0];
    if (!forecast) {
      return {
        datasetKey,
        title: 'Dissolved Oxygen Observations & 24h Forecast',
        description: 'No dissolved oxygen forecast series recorded for the active area filter.',
        metric: 'Dissolved oxygen',
        unit: 'mg/L',
        locationLabel: selectedAreaLabel,
        timeRangeLabel,
        lastUpdatedAt: anchorTimestampUtc,
        provenance: {
          origin: 'UNAVAILABLE',
          sourceName: null,
          observedAt: anchorTimestampUtc,
          isDemo: isDemoMode,
          isSimulated: false,
          quality: 'MISSING',
        },
        series: [],
        status: 'empty',
        emptyTitle: 'No dissolved oxygen trend series for this area',
        emptyReason:
          'Select Area 1 or All recorded areas, or clear active filters to inspect recorded DO trends.',
        comparisonNote: 'Zero matching forecast records; no synthetic baseline generated.',
      };
    }

    const filteredPoints = forecast.points.filter((pt) => {
      if (!filters.includeSimulated && pt.predicted !== null && pt.observed === null) {
        return false;
      }
      return isRecordWithinTimeWindow(pt.timestamp, cutoffMs);
    });

    if (filteredPoints.length === 0) {
      return {
        datasetKey,
        title: 'Dissolved Oxygen Observations & 24h Forecast',
        description: 'No points match the current time and simulation filters.',
        metric: forecast.parameter,
        unit: forecast.unit,
        locationLabel: selectedAreaLabel,
        timeRangeLabel,
        lastUpdatedAt: forecast.observedAt,
        provenance: {
          origin: 'UNAVAILABLE',
          sourceName: forecast.sourceName,
          observedAt: forecast.observedAt,
          isDemo: forecast.isDemo,
          isSimulated: forecast.isSimulated,
          quality: 'MISSING',
        },
        series: [],
        status: 'empty',
        emptyTitle: 'No trend points match this filter combination',
        emptyReason: 'Missing intervals are never backfilled automatically. Widen the time window or enable simulated forecast bands.',
        comparisonNote: 'Filter matched 0 points.',
      };
    }

    const isWaterDoSeries = forecast.parameter.toLowerCase().includes('oxygen') || forecast.parameter.toLowerCase() === 'do';
    const obsSeries: ChartSeries = {
      id: 'do-observed',
      label: forecast.isDemo ? 'Station A Observed' : `${forecast.location?.label ?? 'Live Feed'} Observed`,
      origin: 'MEASURED',
      isSimulated: false,
      strokeKind: 'solid',
      points: filteredPoints.map((pt) => ({
        timestamp: pt.timestamp,
        label: formatTimestampPair(pt.timestamp).utc.slice(5, 16),
        value: sanitizeFiniteNumber(pt.observed),
        quality: pt.quality ?? (pt.observed === null ? 'MISSING' : 'GOOD'),
      })),
    };

    const series: ChartSeries[] = [obsSeries];
    if (filters.includeSimulated && filteredPoints.some((pt) => pt.predicted !== null)) {
      series.push({
        id: 'do-predicted',
        label: `${forecast.modelName} Forecast`,
        origin: 'INFERRED',
        isInferred: true,
        isSimulated: forecast.isSimulated,
        strokeKind: 'dashed',
        points: filteredPoints.map((pt) => ({
          timestamp: pt.timestamp,
          label: formatTimestampPair(pt.timestamp).utc.slice(5, 16),
          value: sanitizeFiniteNumber(pt.predicted),
          lowerBand: sanitizeFiniteNumber(pt.lower80),
          upperBand: sanitizeFiniteNumber(pt.upper80),
          quality: pt.predicted === null ? undefined : 'NOT_ASSESSED',
        })),
      });
    }

    const numericObs = obsSeries.points.filter((p) => p.value !== null).map((p) => p.value as number);
    const gapCount = obsSeries.points.filter((p) => p.value === null).length;
    const metricShort = isWaterDoSeries ? 'DO' : forecast.parameter;
    const comparisonNote =
      numericObs.length >= 2
        ? `Observed ${metricShort} moved from ${numericObs[0]} to ${numericObs[numericObs.length - 1]} ${forecast.unit} across ${numericObs.length} valid points (${gapCount} null gap preserved).`
        : `${numericObs.length} valid observed points shown (${gapCount} gaps preserved).`;

    return {
      datasetKey,
      title: isWaterDoSeries
        ? 'Dissolved Oxygen Observations & 24h Forecast'
        : `${forecast.indicator} (${forecast.horizon} Forecast)`,
      description: forecast.limitations,
      metric: forecast.parameter,
      unit: forecast.unit,
      locationLabel: forecast.location?.label ?? selectedAreaLabel,
      timeRangeLabel,
      lastUpdatedAt: forecast.observedAt,
      provenance: {
        origin: filters.includeSimulated ? 'INFERRED' : 'MEASURED',
        sourceName: forecast.sourceName,
        observedAt: forecast.observedAt,
        isDemo: forecast.isDemo,
        isSimulated: filters.includeSimulated && forecast.isSimulated,
        quality: 'GOOD',
        confidence: forecast.confidence,
        confidenceReason: forecast.confidenceReason,
      },
      series,
      referenceBand: isWaterDoSeries
        ? { min: 6.0, max: 9.0, label: 'Healthy DO target (>= 6.0)' }
        : undefined,
      status: 'ready',
      emptyTitle: 'No trend points',
      emptyReason: 'No records found.',
      comparisonNote,
    };
  }

  if (datasetKey === 'water_readings') {
    const waterList = measurements.filter(
      (m) => m.domain === 'water' && isRecordWithinTimeWindow(m.observedAt, cutoffMs),
    );
    if (waterList.length === 0) {
      return {
        datasetKey,
        title: 'Water Measurements by Parameter',
        description: 'Latest physical and imported water measurements.',
        metric: 'Water parameters',
        unit: 'mixed units',
        locationLabel: selectedAreaLabel,
        timeRangeLabel,
        lastUpdatedAt: anchorTimestampUtc,
        provenance: {
          origin: 'UNAVAILABLE',
          sourceName: null,
          observedAt: anchorTimestampUtc,
          isDemo: isDemoMode,
          isSimulated: false,
          quality: 'MISSING',
        },
        series: [],
        status: 'empty',
        emptyTitle: 'No water measurements in this area/window',
        emptyReason: 'Switch area back to Area 1 or widen the time range.',
        comparisonNote: 'Zero matching water measurements.',
      };
    }

    const points = waterList.map((m) => ({
      timestamp: m.observedAt,
      label: `${m.parameter} (${m.unit})`,
      value: sanitizeFiniteNumber(m.value),
      quality: m.quality,
    }));

    const waterSourceName =
      Array.from(new Set(waterList.map((m) => m.sourceName).filter(Boolean))).join(', ') ||
      (isDemoMode ? 'Water Stations A & C' : 'Water Monitoring Feeds');

    return {
      datasetKey,
      title: isDemoMode ? 'Water Measurements Snapshot by Parameter' : 'Live Water Measurements by Parameter',
      description: isDemoMode
        ? 'Includes GOOD, SUSPECT turbidity, and MISSING conductivity (omitted cleanly, never 0).'
        : 'Latest physical sensor and official external water quality measurements.',
      metric: 'Water indicators',
      unit: 'recorded unit per row',
      locationLabel: waterList[0].location?.label ?? selectedAreaLabel,
      timeRangeLabel,
      lastUpdatedAt: waterList[0].observedAt,
      provenance: {
        origin: waterList.some((m) => m.origin === 'MEASURED') ? 'MEASURED' : 'IMPORTED',
        sourceName: waterSourceName,
        observedAt: waterList[0].observedAt,
        isDemo: isDemoMode,
        isSimulated: false,
        quality: waterList.some((m) => m.quality === 'SUSPECT') ? 'SUSPECT' : 'GOOD',
      },
      series: [
        {
          id: 'water-params',
          label: 'Recorded water values',
          origin: waterList.some((m) => m.origin === 'MEASURED') ? 'MEASURED' : 'IMPORTED',
          isSimulated: false,
          points,
        },
      ],
      status: 'ready',
      emptyTitle: 'No water measurements',
      emptyReason: 'None available.',
      comparisonNote: `${waterList.filter((m) => m.value !== null).length} numeric readings and ${waterList.filter((m) => m.value === null).length} unavailable station-offline gap.`,
    };
  }

  if (datasetKey === 'air_readings') {
    if (!filters.includeSimulated) {
      return {
        datasetKey,
        title: 'Air Quality Telemetry (Simulated)',
        description: 'Simulated air readings are excluded by the current filter.',
        metric: 'PM2.5 / NO2',
        unit: 'µg/m³',
        locationLabel: selectedAreaLabel,
        timeRangeLabel,
        lastUpdatedAt: anchorTimestampUtc,
        provenance: {
          origin: 'UNAVAILABLE',
          sourceName: 'SIMULATED Air Node S1 (filtered off)',
          observedAt: anchorTimestampUtc,
          isDemo: isDemoMode,
          isSimulated: false,
          quality: 'MISSING',
        },
        series: [],
        status: 'empty',
        emptyTitle: 'Simulated air records are hidden',
        emptyReason: 'No physical air stations exist in this basin yet. Turn on "Include simulated" to inspect SIMULATED Air Node S1.',
        comparisonNote: 'Physical air monitoring not yet connected; simulated node hidden.',
      };
    }

    const airList = measurements.filter(
      (m) => m.domain === 'air' && isRecordWithinTimeWindow(m.observedAt, cutoffMs),
    );
    if (airList.length === 0) {
      return {
        datasetKey,
        title: 'Air Quality Readings (Simulated)',
        description: 'Synthetic urban particulate and estimated NO2 feed.',
        metric: 'Air concentration',
        unit: 'µg/m³',
        locationLabel: selectedAreaLabel,
        timeRangeLabel,
        lastUpdatedAt: anchorTimestampUtc,
        provenance: {
          origin: 'UNAVAILABLE',
          sourceName: null,
          observedAt: anchorTimestampUtc,
          isDemo: isDemoMode,
          isSimulated: true,
          quality: 'MISSING',
        },
        series: [],
        status: 'empty',
        emptyTitle: 'No air quality readings for this area',
        emptyReason: 'SIMULATED Air Node S1 is located in Area 1.',
        comparisonNote: 'Zero matching air readings.',
      };
    }

    const hasRealAir = airList.some((m) => !m.isSimulated);
    const allSimulatedAir = airList.every((m) => m.isSimulated);
    const airSourceName =
      Array.from(new Set(airList.map((m) => m.sourceName).filter(Boolean))).join(', ') ||
      (allSimulatedAir ? 'SIMULATED Air Node S1 & Spatial Model' : 'Air Quality Feeds');

    return {
      datasetKey,
      title: allSimulatedAir
        ? 'Air Quality Readings (SIMULATED Node S1)'
        : 'Live Air Quality Readings',
      description: allSimulatedAir
        ? 'Software-generated particulate values and model NO2 interpolation; excluded from physical advisories.'
        : 'Official external and registered station atmospheric quality measurements.',
      metric: 'Particulate & gases',
      unit: 'µg/m³',
      locationLabel: airList[0].location?.label ?? selectedAreaLabel,
      timeRangeLabel,
      lastUpdatedAt: airList[0].observedAt,
      provenance: {
        origin: allSimulatedAir ? 'INFERRED' : 'IMPORTED',
        sourceName: airSourceName,
        observedAt: airList[0].observedAt,
        isDemo: isDemoMode,
        isSimulated: allSimulatedAir,
        quality: airList.some((m) => m.quality === 'POOR')
          ? 'POOR'
          : airList.some((m) => m.quality === 'SUSPECT')
            ? 'SUSPECT'
            : 'GOOD',
        confidence: hasRealAir ? 'HIGH' : 'MEDIUM',
        confidenceReason: allSimulatedAir
          ? 'Purely synthetic waveform plus coarse interpolation.'
          : 'Retrieved from connected official atmospheric feeds.',
      },
      series: [
        {
          id: allSimulatedAir ? 'air-sim-values' : 'air-live-values',
          label: allSimulatedAir ? 'Simulated Air Readings' : 'Live Air Readings',
          origin: allSimulatedAir ? 'INFERRED' : 'IMPORTED',
          isInferred: allSimulatedAir,
          isSimulated: allSimulatedAir,
          points: airList.map((m) => ({
            timestamp: m.observedAt,
            label: m.parameter,
            value: sanitizeFiniteNumber(m.value),
            quality: m.quality,
          })),
        },
      ],
      status: 'ready',
      emptyTitle: 'No air readings',
      emptyReason: 'None available.',
      comparisonNote: allSimulatedAir
        ? `${airList.length} simulated air records shown (clearly segregated from physical water/soil observations).`
        : `${airList.length} live air quality readings from ${airSourceName}.`,
    };
  }

  if (datasetKey === 'soil_readings') {
    const soilList = measurements.filter(
      (m) => m.domain === 'soil' && isRecordWithinTimeWindow(m.observedAt, cutoffMs),
    );
    if (soilList.length === 0) {
      return {
        datasetKey,
        title: 'Soil Moisture & Organic Carbon Checks',
        description: 'Imported soil batch results from Ridge Plot.',
        metric: 'Soil checks',
        unit: '%',
        locationLabel: selectedAreaLabel,
        timeRangeLabel,
        lastUpdatedAt: anchorTimestampUtc,
        provenance: {
          origin: 'UNAVAILABLE',
          sourceName: null,
          observedAt: anchorTimestampUtc,
          isDemo: isDemoMode,
          isSimulated: false,
          quality: 'MISSING',
        },
        series: [],
        status: 'empty',
        emptyTitle: 'No soil measurements match this area/window',
        emptyReason: 'Soil Terrace B is located in Area 2.',
        comparisonNote: 'Zero soil records in selected slice.',
      };
    }

    const soilSourceName =
      Array.from(new Set(soilList.map((m) => m.sourceName).filter(Boolean))).join(', ') ||
      (isDemoMode ? 'Soil Plot B Import' : 'Soil Monitoring Feeds');

    return {
      datasetKey,
      title: isDemoMode ? 'Soil Moisture & Organic Carbon Checks' : 'Live Soil Health Readings',
      description: isDemoMode
        ? 'Imported plot tests showing GOOD moisture vs POOR organic carbon tray deviation.'
        : 'Recorded sensor and imported soil measurements.',
      metric: 'Soil indicators',
      unit: '% / % vol',
      locationLabel: soilList[0].location?.label ?? selectedAreaLabel,
      timeRangeLabel,
      lastUpdatedAt: soilList[0].observedAt,
      provenance: {
        origin: soilList.some((m) => m.origin === 'MEASURED') ? 'MEASURED' : 'IMPORTED',
        sourceName: soilSourceName,
        observedAt: soilList[0].observedAt,
        isDemo: isDemoMode,
        isSimulated: false,
        quality: soilList.some((m) => m.quality === 'POOR') ? 'POOR' : 'GOOD',
      },
      series: [
        {
          id: 'soil-checks',
          label: isDemoMode ? 'Imported Soil Metrics' : 'Recorded Soil Metrics',
          origin: soilList.some((m) => m.origin === 'MEASURED') ? 'MEASURED' : 'IMPORTED',
          isSimulated: false,
          points: soilList.map((m) => ({
            timestamp: m.observedAt,
            label: m.depthCm != null ? `${m.parameter} (${m.depthCm} cm)` : m.parameter,
            value: sanitizeFiniteNumber(m.value),
            quality: m.quality,
          })),
        },
      ],
      status: 'ready',
      emptyTitle: 'No soil measurements',
      emptyReason: 'None available.',
      comparisonNote: `${soilList.length} soil records (${soilList.filter((m) => m.quality === 'POOR').length} flagged POOR).`,
    };
  }

  // datasetKey === 'reports_by_category'
  const combinedReportsAndObs = [...reports, ...observations.filter((o) => !o.reportId)].filter((r) =>
    isRecordWithinTimeWindow(r.observedAt, cutoffMs),
  );
  if (combinedReportsAndObs.length === 0) {
    return {
      datasetKey,
      title: 'Community Reports & Observations by Category',
      description: 'Verified vs unverified count across environmental categories.',
      metric: 'Submissions count',
      unit: 'records',
      locationLabel: selectedAreaLabel,
      timeRangeLabel,
      lastUpdatedAt: anchorTimestampUtc,
      provenance: {
        origin: 'COMMUNITY_REPORTED',
        sourceName: 'Community Records',
        observedAt: anchorTimestampUtc,
        isDemo: isDemoMode,
        isSimulated: false,
        quality: 'NOT_ASSESSED',
      },
      series: [],
      status: 'empty',
      emptyTitle: 'No community reports match this area/window',
      emptyReason: 'Clear area or time filters to view recorded community submissions.',
      comparisonNote: 'Zero community reports in selected slice.',
    };
  }

  const catBuckets = new Map<EnvironmentalCategory, { verified: number; unverified: number }>();
  for (const item of combinedReportsAndObs) {
    const cur = catBuckets.get(item.category) ?? { verified: 0, unverified: 0 };
    if (item.reviewState === 'COMMUNITY_VERIFIED') {
      cur.verified += 1;
    } else {
      cur.unverified += 1;
    }
    catBuckets.set(item.category, cur);
  }
  const categories = Array.from(catBuckets.keys()).sort();

  return {
    datasetKey,
    title: 'Community Reports & Field Observations by Category',
    description: 'Compares community-verified submissions separately from pending/unverified items.',
    metric: 'Record count',
    unit: 'records',
    locationLabel: selectedAreaLabel,
    timeRangeLabel,
    lastUpdatedAt: anchorTimestampUtc,
    provenance: {
      origin: 'COMMUNITY_REPORTED',
      sourceName: 'Community Registry',
      observedAt: anchorTimestampUtc,
      isDemo: isDemoMode,
      isSimulated: false,
      quality: 'GOOD',
    },
    series: [
      {
        id: 'cat-verified',
        label: 'Community-verified',
        origin: 'COMMUNITY_REPORTED',
        isSimulated: false,
        points: categories.map((cat) => ({
          timestamp: anchorTimestampUtc,
          label: getCategoryLabel(cat),
          value: catBuckets.get(cat)?.verified ?? 0,
          quality: 'GOOD',
        })),
      },
      {
        id: 'cat-unverified',
        label: 'Awaiting / unverified',
        origin: 'COMMUNITY_REPORTED',
        isSimulated: false,
        strokeKind: 'dashed',
        points: categories.map((cat) => ({
          timestamp: anchorTimestampUtc,
          label: getCategoryLabel(cat),
          value: catBuckets.get(cat)?.unverified ?? 0,
          quality: 'NOT_ASSESSED',
        })),
      },
    ],
    status: 'ready',
    emptyTitle: 'No reports in window',
    emptyReason: 'None available.',
    comparisonNote: `${combinedReportsAndObs.length} total community records grouped across ${categories.length} categories.`,
  };
}

/* ==========================================================================
   6. Coverage, Data Quality, Risk & Activity Summaries
   ========================================================================== */

export interface DomainCoverageSummary {
  domain: MonitoringDomain;
  label: string;
  stations: Array<{
    id: string;
    name: string;
    status: StationRecord['status'];
    mode: StationRecord['mode'];
    displayLabel: string;
    tone: ReturnType<typeof resolveStationStatusDisplay>['tone'];
    lastSeenUtc: string;
    areaLabel: string;
    linkedRoute: string;
  }>;
  status: 'ready' | 'unavailable';
  unavailableReason?: string;
}

export function buildCoverageSummary(stations: readonly StationRecord[]): DomainCoverageSummary[] {
  const domains: Array<{ domain: MonitoringDomain; label: string }> = [
    { domain: 'water', label: 'Water monitoring' },
    { domain: 'air', label: 'Air quality' },
    { domain: 'soil', label: 'Soil health' },
  ];

  return domains.map(({ domain, label }) => {
    const matched = stations.filter((s) => s.domain === domain);
    if (matched.length === 0) {
      return {
        domain,
        label,
        stations: [],
        status: 'unavailable',
        unavailableReason: `No ${domain} monitoring stations connected or matching the current filter.`,
      };
    }
    return {
      domain,
      label,
      status: 'ready',
      stations: matched.map((st) => {
        const display = resolveStationStatusDisplay(st.status, st.mode);
        return {
          id: st.id,
          name: st.name,
          status: st.status,
          mode: st.mode,
          displayLabel: display.label,
          tone: display.tone,
          lastSeenUtc: formatTimestampPair(st.lastSeenAt ?? st.observedAt).utc,
          areaLabel: st.location?.label ?? 'Area unspecified',
          linkedRoute: `/app/monitoring/${st.domain}/${st.id}`,
        };
      }),
    };
  });
}

export interface DataQualitySummary {
  totalEvaluatedRecords: number;
  countsByQuality: Record<Quality, number>;
  offlineOrDelayedStationsCount: number;
  incompleteOrMissingCount: number;
  suspectOrPoorIds: string[];
  hasQualityWarnings: boolean;
}

export function buildDataQualitySummary(params: {
  measurements: readonly MeasurementRecord[];
  stations: readonly StationRecord[];
  reports: readonly CommunityReportRecord[];
}): DataQualitySummary {
  const countsByQuality: Record<Quality, number> = {
    GOOD: 0,
    SUSPECT: 0,
    POOR: 0,
    MISSING: 0,
    NOT_ASSESSED: 0,
  };
  const suspectOrPoorIds: string[] = [];

  for (const m of params.measurements) {
    countsByQuality[m.quality] = (countsByQuality[m.quality] ?? 0) + 1;
    if (m.quality === 'SUSPECT' || m.quality === 'POOR') {
      suspectOrPoorIds.push(m.id);
    }
  }

  const offlineOrDelayedStationsCount = params.stations.filter(
    (s) => s.status === 'OFFLINE' || s.status === 'DELAYED' || s.status === 'NEVER_CONNECTED',
  ).length;

  const missingMeasurements = params.measurements.filter(
    (m) => sanitizeFiniteNumber(m.value) === null || m.quality === 'MISSING' || m.origin === 'UNAVAILABLE',
  ).length;
  const incompleteReports = params.reports.filter(
    (r) =>
      r.status !== 'DRAFT' &&
      (r.evidence.length === 0 ||
        r.status === 'NEEDS_INFORMATION' ||
        r.status === 'ADDITIONAL_INFORMATION_REQUESTED'),
  ).length;

  return {
    totalEvaluatedRecords: params.measurements.length,
    countsByQuality,
    offlineOrDelayedStationsCount,
    incompleteOrMissingCount: missingMeasurements + incompleteReports,
    suspectOrPoorIds,
    hasQualityWarnings:
      countsByQuality.SUSPECT > 0 ||
      countsByQuality.POOR > 0 ||
      countsByQuality.MISSING > 0 ||
      offlineOrDelayedStationsCount > 0,
  };
}

export interface ActivityFeedEntry {
  id: string;
  kind: 'report' | 'verification' | 'observation' | 'intervention' | 'tree';
  title: string;
  detail: string;
  timestampIso: string;
  timestampUtc: string;
  statusLabel: string;
  tone: 'success' | 'info' | 'warning' | 'error' | 'neutral';
  linkTo: string;
  isDemo: boolean;
  isSimulated: boolean;
}

export function buildRecentActivityFeed(params: {
  reports: readonly CommunityReportRecord[];
  verifications: readonly VerificationRecord[];
  observations: readonly ObservationRecord[];
  interventions: readonly InterventionRecord[];
  trees: readonly TreeRecord[];
  limit?: number;
}): ActivityFeedEntry[] {
  const entries: ActivityFeedEntry[] = [];

  for (const r of params.reports) {
    if (r.status === 'DRAFT') continue;
    entries.push({
      id: `act-rpt-${r.id}`,
      kind: 'report',
      title: r.title,
      detail: `${r.category} · ${r.location?.label ?? 'Area masked'}`,
      timestampIso: r.updatedAt ?? r.receivedAt ?? r.observedAt,
      timestampUtc: formatTimestampPair(r.updatedAt ?? r.receivedAt ?? r.observedAt).utc,
      statusLabel: r.status.replace(/_/g, ' '),
      tone:
        r.status === 'COMMUNITY_VERIFIED' || r.status === 'VERIFIED'
          ? 'success'
          : r.status === 'NEEDS_INFORMATION' ||
              r.status === 'ADDITIONAL_INFORMATION_REQUESTED' ||
              r.status === 'NOT_VERIFIED' ||
              r.status === 'REJECTED'
            ? 'warning'
            : 'info',
      linkTo: `/app/reports/${r.id}`,
      isDemo: r.isDemo,
      isSimulated: r.isSimulated,
    });
  }

  for (const v of params.verifications) {
    entries.push({
      id: `act-ver-${v.id}`,
      kind: 'verification',
      title: `Verification: ${v.targetTitle}`,
      detail: v.reason ?? 'Completed community checklist evaluation',
      timestampIso: v.decidedAt,
      timestampUtc: formatTimestampPair(v.decidedAt).utc,
      statusLabel: v.decision.replace(/_/g, ' '),
      tone: v.decision === 'COMMUNITY_VERIFIED' ? 'success' : 'neutral',
      linkTo: `/app/verification/${v.targetId}`,
      isDemo: v.isDemo,
      isSimulated: v.isSimulated,
    });
  }

  for (const intv of params.interventions) {
    const done = intv.milestones.filter((m) => m.completed).length;
    entries.push({
      id: `act-int-${intv.id}`,
      kind: 'intervention',
      title: intv.title,
      detail: `${done} of ${intv.milestones.length} milestones completed · Verification: ${intv.verificationState.replace(/_/g, ' ')}`,
      timestampIso: intv.observedAt,
      timestampUtc: formatTimestampPair(intv.observedAt).utc,
      statusLabel: intv.stage.replace(/_/g, ' '),
      tone: intv.stage === 'COMPLETED' ? 'success' : 'info',
      linkTo: `/app/interventions/${intv.id}`,
      isDemo: intv.isDemo,
      isSimulated: intv.isSimulated,
    });
  }

  for (const tree of params.trees) {
    entries.push({
      id: `act-tree-${tree.id}`,
      kind: 'tree',
      title: `${tree.treeCode} · ${tree.speciesCommon ?? 'Species certainty: Unknown'}`,
      detail: `Condition: ${tree.condition.replace(/_/g, ' ')} · ${tree.location?.label ?? 'Ridge plot'}`,
      timestampIso: tree.observedAt,
      timestampUtc: formatTimestampPair(tree.observedAt).utc,
      statusLabel: tree.condition.replace(/_/g, ' '),
      tone: tree.condition === 'STRESSED' || tree.condition === 'DAMAGED' ? 'warning' : 'success',
      linkTo: `/app/trees/${tree.id}`,
      isDemo: tree.isDemo,
      isSimulated: tree.isSimulated,
    });
  }

  const sorted = entries.sort((a, b) => {
    const ta = parseTimestampMs(a.timestampIso) ?? 0;
    const tb = parseTimestampMs(b.timestampIso) ?? 0;
    return tb - ta;
  });

  return typeof params.limit === 'number' ? sorted.slice(0, params.limit) : sorted;
}

/* ==========================================================================
   7. Service-Level Role Sanitization, Tasks & Personal Workspace Slice
   ========================================================================== */

export interface RoleTaskItem {
  id: string;
  roleOwner: Role;
  title: string;
  detail: string;
  priorityLabel: string;
  tone: 'info' | 'warning' | 'error' | 'neutral' | 'success';
  linkTo: string;
  linkLabel: string;
}

export interface QuickActionLink {
  id: string;
  label: string;
  description: string;
  to: string;
  isPlaceholderRoute: boolean;
  availabilityNote?: string;
}

export interface ReviewerQueueSlice {
  pendingReportsCount: number;
  oldestWaitingUtc: string | null;
  interventionsAwaitingVerification: number;
  rubricVersion: string;
}

export interface AdminDiagnosticsSlice {
  offlineOrAlertStationsCount: number;
  rejectedTelemetryPacketsCount: number;
  flaggedDevices: Array<{ id: string; name: string; status: StationRecord['status']; rejectedCount: number }>;
  localRoleAccessRequestsCount: number;
  integrations: SystemIntegrationReadiness[];
}

export interface PersonalWorkspaceSlice {
  displayName: string;
  areaOfInterest: string;
  environmentalInterests: Array<{ id: string; label: string }>;
  onboardingStatus: OnboardingState['status'];
  onboardingCompletedSteps: number;
  personalReportsCount: number;
  personalReportsNote: string;
  roleAccessRequest: UserAccountProfile['roleAccessRequest'];
  verificationDecisionsNotice: string | null;
}

export interface RoleAwareDashboardSlices {
  emphasizedLayout: 'member' | 'researcher' | 'reviewer' | 'admin';
  tasks: RoleTaskItem[];
  quickActions: QuickActionLink[];
  personalWorkspace: PersonalWorkspaceSlice;
  /** Strictly null unless authenticated user has 'reviewer' or 'admin' role. */
  reviewerQueue: ReviewerQueueSlice | null;
  /** Strictly null unless authenticated user has 'admin' role. */
  adminDiagnostics: AdminDiagnosticsSlice | null;
}

export function buildSystemIntegrationStatuses(
  providerCapabilities: AuthProviderCapabilities,
  isDemoMode: boolean,
): SystemIntegrationReadiness[] {
  return [
    {
      id: 'repository',
      label: 'Environmental Repository Adapter',
      mode: isDemoMode ? 'DEMO' : 'REAL',
      statusLabel: isDemoMode ? 'LOCAL ADAPTER ACTIVE' : 'CONNECTED',
      detail: isDemoMode
        ? 'Reads deterministic sample fixtures via local repository. No live watershed telemetry stream attached.'
        : 'Connected to operational repository.',
    },
    {
      id: 'firebase-auth',
      label: 'Firebase Authentication',
      mode: providerCapabilities.isConfigured ? 'REAL' : 'UNAVAILABLE',
      statusLabel: providerCapabilities.isConfigured ? 'CONFIGURED' : 'NOT CONNECTED',
      detail: providerCapabilities.statusNotice,
      requiredConfig: providerCapabilities.requiredConfigKeys,
    },
    {
      id: 'firestore',
      label: 'Cloud Firestore Persistence',
      mode: 'UNAVAILABLE',
      statusLabel: 'NOT CONNECTED',
      detail: 'No Firestore client configured; dashboard preferences and read states stay in local browser storage.',
    },
    {
      id: 'satellite',
      label: 'Satellite / NDVI Raster Feed',
      mode: 'UNAVAILABLE',
      statusLabel: 'NOT CONNECTED',
      detail: 'Sample imagery placeholders only; live Earth observation API keys are absent.',
    },
    {
      id: 'email',
      label: 'Outbound Email Delivery',
      mode: 'UNAVAILABLE',
      statusLabel: 'NOT CONNECTED',
      detail: 'Email verification, password reset, and alert digests are disabled until backend mail transport is provisioned.',
    },
  ];
}

export function buildRoleAwareDashboardSlices(params: {
  roles: readonly Role[];
  profile: UserAccountProfile;
  onboarding: OnboardingState;
  settings: UserSettings;
  providerCapabilities: AuthProviderCapabilities;
  isDemoMode: boolean;
  reports: readonly CommunityReportRecord[];
  interventions: readonly InterventionRecord[];
  stations: readonly StationRecord[];
  devices: readonly DeviceRecord[];
  measurements: readonly MeasurementRecord[];
  trees: readonly TreeRecord[];
  researchItems: readonly ResearchItemRecord[];
  localUserReportsCount: number;
}): RoleAwareDashboardSlices {
  const {
    roles,
    profile,
    onboarding,
    providerCapabilities,
    isDemoMode,
    reports,
    interventions,
    stations,
    devices,
    measurements,
    trees,
    researchItems,
    localUserReportsCount,
  } = params;

  const isMember = hasStrictAssignedRole([...roles], ['member']);
  const isResearcher = hasStrictAssignedRole([...roles], ['researcher']);
  const isReviewer = hasStrictAssignedRole([...roles], ['reviewer']);
  const isAdmin = hasStrictAssignedRole([...roles], ['admin']);

  const emphasizedLayout: RoleAwareDashboardSlices['emphasizedLayout'] = isAdmin
    ? 'admin'
    : isReviewer
      ? 'reviewer'
      : isResearcher
        ? 'researcher'
        : 'member';

  const tasks: RoleTaskItem[] = [];

  if (onboarding.status !== 'completed') {
    tasks.push({
      id: 'task-onboarding',
      roleOwner: 'member',
      title: 'Finish personal workspace onboarding',
      detail: `Step ${Math.min(4, onboarding.currentStep + 1)} of 4 saved locally; complete area & privacy preferences.`,
      priorityLabel: 'Setup',
      tone: 'info',
      linkTo: '/app/onboarding',
      linkLabel: 'Resume onboarding',
    });
  }

  if (isReviewer || isAdmin) {
    const pendingReports = reports.filter(
      (r) =>
        r.status === 'SUBMITTED' ||
        r.status === 'UNDER_REVIEW' ||
        r.status === 'NEEDS_INFORMATION' ||
        r.status === 'ADDITIONAL_INFORMATION_REQUESTED' ||
        r.status === 'RESUBMITTED',
    );
    const oldestTime = pendingReports
      .map((r) => parseTimestampMs(r.receivedAt ?? r.observedAt))
      .filter((t): t is number => t !== null)
      .sort((a, b) => a - b)[0];

    tasks.push({
      id: 'task-reviewer-queue',
      roleOwner: 'reviewer',
      title: `${pendingReports.length} community reports in review queue`,
      detail: oldestTime
        ? `Oldest queued submission: ${formatTimestampPair(new Date(oldestTime).toISOString()).utc} · TS-1 checklist`
        : 'No pending submissions in queue.',
      priorityLabel: pendingReports.length > 0 ? 'Queue active' : 'Clear',
      tone: pendingReports.length > 0 ? 'warning' : 'success',
      linkTo: '/app/reports/review',
      linkLabel: 'Open review queue',
    });

    const unverifiedInterventions = interventions.filter(
      (i) => i.verificationState === 'NOT_SUBMITTED' || i.verificationState === 'UNDER_REVIEW',
    );
    if (unverifiedInterventions.length > 0) {
      tasks.push({
        id: 'task-reviewer-interventions',
        roleOwner: 'reviewer',
        title: `${unverifiedInterventions.length} intervention awaits evidence check`,
        detail: `${unverifiedInterventions[0].title} — lifecycle stage stays separate from verification.`,
        priorityLabel: 'Follow-up',
        tone: 'info',
        linkTo: `/app/interventions/${unverifiedInterventions[0].id}`,
        linkLabel: 'Inspect record',
      });
    }
  }

  if (isAdmin) {
    const offlineStations = stations.filter((s) => s.status === 'OFFLINE' || s.status === 'DELAYED');
    const rejectedDevices = devices.filter((d) => d.rejectedCount > 0 || d.status === 'OFFLINE');
    if (offlineStations.length > 0 || rejectedDevices.length > 0) {
      tasks.push({
        id: 'task-admin-devices',
        roleOwner: 'admin',
        title: `${offlineStations.length} station telemetry alert & ${rejectedDevices.length} flagged gateway`,
        detail: `${offlineStations.map((s) => s.name).join(', ')}`,
        priorityLabel: 'Telemetry alert',
        tone: 'error',
        linkTo: '/app/admin/stations',
        linkLabel: 'Station governance',
      });
    }
    if (profile.roleAccessRequest) {
      tasks.push({
        id: 'task-admin-role-request',
        roleOwner: 'admin',
        title: `Local role access note (${profile.roleAccessRequest.requestedRole})`,
        detail: `Status: ${profile.roleAccessRequest.status} — role changes require server admin verification.`,
        priorityLabel: 'Governance',
        tone: 'neutral',
        linkTo: '/app/admin/users',
        linkLabel: 'User & role console',
      });
    }
  }

  if (isResearcher || isAdmin) {
    const qualityFlags = measurements.filter((m) => m.quality === 'SUSPECT' || m.quality === 'POOR');
    if (qualityFlags.length > 0) {
      tasks.push({
        id: 'task-research-qc',
        roleOwner: 'researcher',
        title: `Inspect ${qualityFlags.length} SUSPECT / POOR data quality flags`,
        detail: qualityFlags.map((m) => `${m.parameter} (${m.quality})`).join(' · '),
        priorityLabel: 'Data quality',
        tone: 'warning',
        linkTo: '/app/monitoring/water',
        linkLabel: 'Audit measurements',
      });
    }
    const unavailableSchemas = researchItems.filter((item) => item.availability === 'Request required');
    if (unavailableSchemas.length > 0) {
      tasks.push({
        id: 'task-research-datasets',
        roleOwner: 'researcher',
        title: `${researchItems.length} open & template datasets indexed`,
        detail: `${unavailableSchemas.length} remote-sensing schema marked not connected.`,
        priorityLabel: 'Datasets',
        tone: 'info',
        linkTo: '/research',
        linkLabel: 'Browse Research Hub',
      });
    }
  }

  if (isMember || tasks.length === 0) {
    const stressedTree = trees.find((t) => t.condition === 'STRESSED' || t.condition === 'DAMAGED');
    if (stressedTree) {
      tasks.push({
        id: 'task-member-tree',
        roleOwner: 'member',
        title: `Check stressed sapling ${stressedTree.treeCode}`,
        detail: `${stressedTree.location?.label ?? 'Ridge plot'} · Species certainty: ${stressedTree.idCertainty}`,
        priorityLabel: 'Field care',
        tone: 'warning',
        linkTo: `/app/trees/${stressedTree.id}`,
        linkLabel: 'View tree record',
      });
    }
    const activeInt = interventions.find((i) => i.stage === 'IN_PROGRESS');
    if (activeInt) {
      const nextMs = activeInt.milestones.find((m) => !m.completed);
      if (nextMs) {
        tasks.push({
          id: 'task-member-milestone',
          roleOwner: 'member',
          title: `Next milestone: ${nextMs.title}`,
          detail: `${activeInt.title} · Due ${nextMs.dueDate}`,
          priorityLabel: 'Intervention',
          tone: 'info',
          linkTo: `/app/interventions/${activeInt.id}`,
          linkLabel: 'Open intervention',
        });
      }
    }
  }

  // Role-filtered Quick Actions (honestly noting remaining placeholder module routes!)
  const quickActions: QuickActionLink[] = [
    {
      id: 'qa-report',
      label: 'Report observation',
      description: 'Log water, air, soil, waste, biodiversity, or tree observations with EXIF & location privacy.',
      to: '/app/reports/new',
      isPlaceholderRoute: false,
    },
    {
      id: 'qa-map',
      label: 'Open map workspace',
      description: 'Explore environmental stations and reports with active filters preserved.',
      to: '/app/map',
      isPlaceholderRoute: true,
      availabilityNote: 'Interactive map shell active; full spatial module in Phase 8+',
    },
    {
      id: 'qa-water',
      label: 'Water quality monitoring',
      description: 'Inspect station parameters, reference bands, and telemetry gaps.',
      to: '/app/monitoring/water',
      isPlaceholderRoute: true,
      availabilityNote: 'Water quality monitoring workspace',
    },
  ];

  if (isReviewer || isAdmin) {
    quickActions.push({
      id: 'qa-review',
      label: 'Citizen report review queue',
      description: 'Inspect pending reports, EXIF-sanitized evidence, and checklist evaluations.',
      to: '/app/reports/review',
      isPlaceholderRoute: false,
    });
  }

  if (isResearcher || isAdmin) {
    quickActions.push({
      id: 'qa-research',
      label: 'Open Research Hub',
      description: 'Search live articles, variable dictionaries, and metadata schemas.',
      to: '/research',
      isPlaceholderRoute: false,
    });
  }

  if (isAdmin) {
    quickActions.push({
      id: 'qa-admin-users',
      label: 'Users & stations console',
      description: 'Review station profiles, audit logs, and access governance.',
      to: '/app/admin/users',
      isPlaceholderRoute: true,
      availabilityNote: 'Admin governance console',
    });
  }

  quickActions.push({
    id: 'qa-profile',
    label: 'Profile & activity',
    description: 'Manage your area of interest, topics, and privacy controls.',
    to: '/app/profile',
    isPlaceholderRoute: false,
  });

  // Authoritative service-layer RBAC slices (NEVER populated for unprivileged roles)
  let reviewerQueue: ReviewerQueueSlice | null = null;
  if (isReviewer || isAdmin) {
    const pending = reports.filter(
      (r) =>
        r.status === 'SUBMITTED' ||
        r.status === 'UNDER_REVIEW' ||
        r.status === 'NEEDS_INFORMATION' ||
        r.status === 'ADDITIONAL_INFORMATION_REQUESTED' ||
        r.status === 'RESUBMITTED',
    );
    const oldestMs = pending
      .map((r) => parseTimestampMs(r.receivedAt ?? r.observedAt))
      .filter((t): t is number => t !== null)
      .sort((a, b) => a - b)[0];
    reviewerQueue = {
      pendingReportsCount: pending.length,
      oldestWaitingUtc: oldestMs ? formatTimestampPair(new Date(oldestMs).toISOString()).utc : null,
      interventionsAwaitingVerification: interventions.filter(
        (i) => i.verificationState === 'NOT_SUBMITTED' || i.verificationState === 'UNDER_REVIEW',
      ).length,
      rubricVersion: 'TS-1',
    };
  }

  let adminDiagnostics: AdminDiagnosticsSlice | null = null;
  if (isAdmin) {
    const flaggedDevices = devices
      .filter((d) => d.status === 'OFFLINE' || d.status === 'DELAYED' || d.rejectedCount > 0)
      .map((d) => ({
        id: d.id,
        name: d.name,
        status: d.status,
        rejectedCount: d.rejectedCount,
      }));
    adminDiagnostics = {
      offlineOrAlertStationsCount: stations.filter(
        (s) => s.status === 'OFFLINE' || s.status === 'DELAYED',
      ).length,
      rejectedTelemetryPacketsCount: devices.reduce((acc, d) => acc + (d.rejectedCount || 0), 0),
      flaggedDevices,
      localRoleAccessRequestsCount: profile.roleAccessRequest ? 1 : 0,
      integrations: buildSystemIntegrationStatuses(providerCapabilities, isDemoMode),
    };
  }

  const topicLabels = profile.environmentalInterests.map((id) => ({
    id,
    label: ENVIRONMENTAL_TOPIC_OPTIONS.find((opt) => opt.id === id)?.label ?? id,
  }));

  const personalWorkspace: PersonalWorkspaceSlice = {
    displayName: profile.displayName,
    areaOfInterest: profile.areaOfInterest || 'No primary area saved yet',
    environmentalInterests: topicLabels,
    onboardingStatus: onboarding.status,
    onboardingCompletedSteps: onboarding.completedSteps.length,
    personalReportsCount: localUserReportsCount,
    personalReportsNote:
      localUserReportsCount === 0
        ? 'No personal observations submitted from this browser yet. Open Community Reporting to submit one.'
        : `${localUserReportsCount} locally saved submission(s) recorded in this browser.`,
    roleAccessRequest: profile.roleAccessRequest,
    verificationDecisionsNotice:
      isReviewer || isAdmin
        ? 'Reviewer actions and checklist evaluations are managed from the Citizen Report Review Queue.'
        : null,
  };

  return {
    emphasizedLayout,
    tasks,
    quickActions,
    personalWorkspace,
    reviewerQueue,
    adminDiagnostics,
  };
}

export function getRiskBadgeTone(
  level: RiskLevel,
): 'risk-low' | 'risk-moderate' | 'risk-high' | 'risk-very-high' | 'risk-unknown' {
  switch (level) {
    case 'LOW':
      return 'risk-low';
    case 'MODERATE':
      return 'risk-moderate';
    case 'HIGH':
      return 'risk-high';
    case 'VERY_HIGH':
      return 'risk-very-high';
    case 'INSUFFICIENT_DATA':
    default:
      return 'risk-unknown';
  }
}
