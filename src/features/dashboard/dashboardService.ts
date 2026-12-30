/**
 * Dashboard Repository Orchestration & Local Browser State Overlay.
 * Blueprint §11.5 (independent panel loading/error/empty recovery),
 * §20.7–§20.9 (repository adapter boundary & local demo persistence).
 */

import { type AuthProviderCapabilities, type OnboardingState, type UserAccountProfile, type UserSettings } from '../../app/auth/authLogic';
import type { PersonaKey, Role } from '../../app/roles';
import { defaultDemoRepository } from '../../data/demo/demoRepository';
import { type EcoSphereRepository, RepositoryError, type RepositoryEnvironmentInfo } from '../../data/repository';
import { defaultReportService } from '../reports/reportService';
import type {
  CommunityReportRecord,
  DeviceRecord,
  EnvironmentalCategory,
  ForecastSeriesRecord,
  InterventionRecord,
  MapFeatureMarker,
  MeasurementRecord,
  NotificationRecord,
  ObservationRecord,
  RepositoryQueryOptions,
  ResearchItemRecord,
  RiskAssessmentRecord,
  StationRecord,
  TreeRecord,
  VerificationRecord,
} from '../../data/types';
import {
  type ActivityFeedEntry,
  type AreaGeographicSummary,
  type DashboardDataSourceMode,
  type DashboardFilterState,
  type DashboardOverviewSummary,
  type DataQualitySummary,
  type DomainCoverageSummary,
  type RoleAwareDashboardSlices,
  type TrendsChartBundle,
  buildCoverageSummary,
  buildDataQualitySummary,
  buildGeographicAreaSummaries,
  buildOverviewIntelligence,
  buildRecentActivityFeed,
  buildRoleAwareDashboardSlices,
  buildTrendsDataset,
  isRecordWithinTimeWindow,
  maskMapMarkersForPrivacy,
  parseTimestampMs,
  resolveReferenceNowMs,
  resolveTimeRangeCutoffMs,
} from './dashboardLogic';
import type { ChartSeries } from '../../components/data/ChartFrame';

/* ==========================================================================
   1. Per-Panel Async State Types
   ========================================================================== */

export type PanelAsyncStatus = 'loading' | 'ready' | 'empty' | 'error' | 'unavailable';

export interface PanelAsyncState<T> {
  status: PanelAsyncStatus;
  data: T | null;
  errorMessage?: string;
  unavailableReason?: string;
  dataMode: DashboardDataSourceMode;
}

export interface GeographicPanelPayload {
  markers: MapFeatureMarker[];
  areaSummaries: AreaGeographicSummary[];
  precisionApplied: string;
}

export interface OperationsPanelPayload {
  observations: ObservationRecord[];
  totalObservationsCount: number;
  activityFeed: ActivityFeedEntry[];
  totalActivityCount: number;
  roleSlices: RoleAwareDashboardSlices;
}

export interface CoverageQualityPanelPayload {
  coverage: DomainCoverageSummary[];
  dataQuality: DataQualitySummary;
  interventions: InterventionRecord[];
  notifications: Array<NotificationRecord & { isRead: boolean }>;
  integrationsAvailable: boolean;
}

export interface DashboardFaultSimulation {
  overview?: 'network' | 'unavailable';
  trends?: 'network' | 'unavailable';
  geographic?: 'network' | 'unavailable';
  risk?: 'network' | 'unavailable';
  operations?: 'network' | 'unavailable';
  coverage?: 'network' | 'unavailable';
}

/* ==========================================================================
   2. Local Browser Storage Helpers (Notifications Read State & Saved Views)
   ========================================================================== */

const READ_NOTIFS_KEY = 'ecosphere_dashboard_read_notifs_v1';
const SAVED_VIEWS_KEY = 'ecosphere_dashboard_saved_views_v1';
const LOCAL_REPORTS_KEY = 'ecosphere_user_reports_v1';

function safeReadStorageJson<T>(key: string, fallback: T): T {
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function safeWriteStorageJson(key: string, value: unknown): boolean {
  if (typeof window === 'undefined') return false;
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export function getReadNotificationIds(personaKey: PersonaKey): string[] {
  const map = safeReadStorageJson<Partial<Record<PersonaKey, string[]>>>(READ_NOTIFS_KEY, {});
  return Array.isArray(map[personaKey]) ? map[personaKey]! : [];
}

export function markNotificationReadLocal(personaKey: PersonaKey, notificationId: string): string[] {
  const map = safeReadStorageJson<Partial<Record<PersonaKey, string[]>>>(READ_NOTIFS_KEY, {});
  const current = Array.isArray(map[personaKey]) ? map[personaKey]! : [];
  if (current.includes(notificationId)) return current;
  const next = [...current, notificationId];
  safeWriteStorageJson(READ_NOTIFS_KEY, { ...map, [personaKey]: next });
  return next;
}

export function markAllNotificationsReadLocal(
  personaKey: PersonaKey,
  notificationIds: readonly string[],
): string[] {
  const map = safeReadStorageJson<Partial<Record<PersonaKey, string[]>>>(READ_NOTIFS_KEY, {});
  const current = Array.isArray(map[personaKey]) ? map[personaKey]! : [];
  const merged = Array.from(new Set([...current, ...notificationIds]));
  safeWriteStorageJson(READ_NOTIFS_KEY, { ...map, [personaKey]: merged });
  return merged;
}

export interface PersistedDashboardView {
  id: string;
  name: string;
  filters: DashboardFilterState;
  savedAt: string;
}

export function getSavedDashboardViews(personaKey: PersonaKey): PersistedDashboardView[] {
  const map = safeReadStorageJson<Partial<Record<PersonaKey, PersistedDashboardView[]>>>(
    SAVED_VIEWS_KEY,
    {},
  );
  return Array.isArray(map[personaKey]) ? map[personaKey]! : [];
}

export function saveDashboardViewLocal(
  personaKey: PersonaKey,
  name: string,
  filters: DashboardFilterState,
): PersistedDashboardView[] {
  const trimmed = name.trim();
  if (!trimmed) return getSavedDashboardViews(personaKey);
  const map = safeReadStorageJson<Partial<Record<PersonaKey, PersistedDashboardView[]>>>(
    SAVED_VIEWS_KEY,
    {},
  );
  const current = Array.isArray(map[personaKey]) ? map[personaKey]! : [];
  const entry: PersistedDashboardView = {
    id: `view-${Date.now()}`,
    name: trimmed.slice(0, 60),
    filters: { ...filters },
    savedAt: new Date().toISOString(),
  };
  const next = [entry, ...current].slice(0, 8);
  safeWriteStorageJson(SAVED_VIEWS_KEY, { ...map, [personaKey]: next });
  return next;
}

export function deleteDashboardViewLocal(
  personaKey: PersonaKey,
  viewId: string,
): PersistedDashboardView[] {
  const map = safeReadStorageJson<Partial<Record<PersonaKey, PersistedDashboardView[]>>>(
    SAVED_VIEWS_KEY,
    {},
  );
  const current = Array.isArray(map[personaKey]) ? map[personaKey]! : [];
  const next = current.filter((v) => v.id !== viewId);
  safeWriteStorageJson(SAVED_VIEWS_KEY, { ...map, [personaKey]: next });
  return next;
}

export function getLocalSubmittedReportsCount(personaKey: PersonaKey): number {
  const map = safeReadStorageJson<Partial<Record<PersonaKey, unknown[]>>>(LOCAL_REPORTS_KEY, {});
  const list = map[personaKey];
  return Array.isArray(list) ? list.length : 0;
}

/* ==========================================================================
   3. Repository Query Helper & Error Normalization
   ========================================================================== */

function buildRepoQueryOptions(
  filters: DashboardFilterState,
  fault?: 'network' | 'unavailable',
): RepositoryQueryOptions {
  return {
    areaCode: filters.areaCode === 'all' ? undefined : filters.areaCode,
    category: filters.category === 'all' ? undefined : filters.category,
    includeSimulated: filters.includeSimulated,
    simulateFailure: fault,
  };
}

function categoryMatchesDomain(
  category: 'all' | EnvironmentalCategory,
  domain: 'water' | 'air' | 'soil',
): boolean {
  if (category === 'all') return true;
  return category === domain;
}

function mergeLocalSubmittedReports(
  baseReports: readonly CommunityReportRecord[],
  filters: DashboardFilterState,
): CommunityReportRecord[] {
  const localRaw = defaultReportService
    .listRawUserStoredReportsOnly()
    .filter((r) => r.status !== 'DRAFT');
  if (localRaw.length === 0) {
    return [...baseReports];
  }
  const byId = new Map<string, CommunityReportRecord>();
  for (const r of baseReports) {
    byId.set(r.id, r);
  }
  for (const local of localRaw) {
    const matchesArea =
      filters.areaCode === 'all' || local.location?.areaCode === filters.areaCode;
    const matchesCat =
      filters.category === 'all' || local.category === filters.category;
    if (matchesArea && matchesCat) {
      byId.set(local.id, local);
    } else if (byId.has(local.id)) {
      byId.delete(local.id);
    }
  }
  return Array.from(byId.values());
}

function buildLocalReportMapMarkers(
  baseReports: readonly CommunityReportRecord[],
  filters: DashboardFilterState,
): MapFeatureMarker[] {
  const localStored = defaultReportService
    .listRawUserStoredReportsOnly()
    .filter((r) => r.status !== 'DRAFT' && Boolean(r.location));
  const baseIds = new Set(baseReports.map((r) => r.id));

  return localStored
    .filter((r) => {
      if (baseIds.has(r.id)) return false;
      if (filters.areaCode !== 'all' && r.location?.areaCode !== filters.areaCode) return false;
      if (filters.category !== 'all' && r.category !== filters.category) return false;
      return true;
    })
    .map((r) => ({
      id: `local-map-${r.id}`,
      layer: 'reports' as const,
      title: r.title,
      statusLabel: r.status.replace(/_/g, ' '),
      reviewState: r.reviewState,
      location: r.location!,
      observedAt: r.observedAt,
      isDemo: true,
      isSimulated: false,
      origin: 'COMMUNITY_REPORTED' as const,
      quality: 'GOOD' as const,
      sourceName: r.ownerDisplay || 'Citizen Reporter',
      linkedRoute: `/app/reports/${r.id}`,
    }));
}

function classifyRepositoryFailure<T>(
  error: unknown,
  envInfo: RepositoryEnvironmentInfo,
): PanelAsyncState<T> {
  if (error instanceof RepositoryError) {
    if (error.code === 'UNAVAILABLE') {
      return {
        status: 'unavailable',
        data: null,
        unavailableReason: error.message,
        dataMode: 'UNAVAILABLE',
      };
    }
    return {
      status: 'error',
      data: null,
      errorMessage: error.message,
      dataMode: envInfo.isDemoMode ? 'DEMO' : 'REAL',
    };
  }

  return {
    status: 'error',
    data: null,
    errorMessage:
      error instanceof Error
        ? error.message
        : 'Could not load dashboard panel data. Filters are preserved.',
    dataMode: envInfo.isDemoMode ? 'DEMO' : 'REAL',
  };
}

/* ==========================================================================
   4. Independent Panel Loaders
   ========================================================================== */

export function resolveDashboardRepository(params: {
  repository?: EcoSphereRepository;
  isDemoMode?: boolean;
}): EcoSphereRepository | null {
  if (params.repository) return params.repository;
  if (params.isDemoMode === false) return null;
  return defaultDemoRepository;
}

function makeDemoUnavailableState<T>(panelName: string): PanelAsyncState<T> {
  return {
    status: 'unavailable',
    data: null,
    unavailableReason: `${panelName} is not connected to a live backend repository for this real account session. Demo fixture fallback is disabled to prevent mixing simulated and real data. Live official feeds appear below in Official External Feeds & Live Telemetry Streams.`,
    dataMode: 'UNAVAILABLE',
  };
}

export async function loadOverviewPanel(params: {
  repository?: EcoSphereRepository;
  isDemoMode?: boolean;
  filters: DashboardFilterState;
  fault?: 'network' | 'unavailable';
}): Promise<PanelAsyncState<DashboardOverviewSummary>> {
  const repo = resolveDashboardRepository(params);
  if (!repo) return makeDemoUnavailableState('Overview summary');
  const envInfo = repo.getEnvironmentInfo();
  const query = buildRepoQueryOptions(params.filters, params.fault);

  try {
    const [measurementsRaw, stations, observations, repoReports, interventions, riskAssessments] =
      await Promise.all([
        repo.getAllMeasurements(query),
        repo.getStations(query),
        repo.getObservations(query),
        repo.getCommunityReports(query),
        repo.getInterventions(query),
        repo.getRiskAssessments(query),
      ]);

    const reports = mergeLocalSubmittedReports(repoReports, params.filters);

    const measurements = measurementsRaw.filter((m) =>
      categoryMatchesDomain(params.filters.category, m.domain),
    );
    const filteredStations = stations.filter((s) =>
      categoryMatchesDomain(params.filters.category, s.domain),
    );

    const refNowMs = resolveReferenceNowMs([
      ...measurements,
      ...observations,
      ...reports,
      ...riskAssessments,
    ]);
    const cutoffMs = resolveTimeRangeCutoffMs(params.filters.timeRange, refNowMs);

    const windowedMeasurements = measurements.filter((m) =>
      isRecordWithinTimeWindow(m.observedAt, cutoffMs),
    );
    const windowedObservations = observations.filter((o) =>
      isRecordWithinTimeWindow(o.observedAt, cutoffMs),
    );
    const windowedReports = reports.filter((r) =>
      isRecordWithinTimeWindow(r.observedAt, cutoffMs),
    );

    const summary = buildOverviewIntelligence({
      measurements: windowedMeasurements,
      stations: filteredStations,
      observations: windowedObservations,
      reports: windowedReports,
      interventions,
      riskAssessments,
      anchorTimestampUtc: new Date(refNowMs).toISOString(),
      isDemoMode: envInfo.isDemoMode,
    });

    return {
      status: 'ready',
      data: summary,
      dataMode: summary.dataMode,
    };
  } catch (err) {
    return classifyRepositoryFailure(err, envInfo);
  }
}

export async function loadTrendsPanel(params: {
  repository?: EcoSphereRepository;
  isDemoMode?: boolean;
  filters: DashboardFilterState;
  fault?: 'network' | 'unavailable';
}): Promise<PanelAsyncState<TrendsChartBundle>> {
  const repo = resolveDashboardRepository(params);
  if (!repo) return makeDemoUnavailableState('Environmental trends');
  const envInfo = repo.getEnvironmentInfo();
  const query = buildRepoQueryOptions(params.filters, params.fault);

  try {
    // Keep simulated records visible for explicit simulated air/forecast datasets when toggled on
    const [measurements, forecasts, repoReports, observations] = await Promise.all([
      repo.getAllMeasurements(query),
      repo.getForecasts({ ...query, includeSimulated: true }),
      repo.getCommunityReports(query),
      repo.getObservations(query),
    ]);
    const reports = mergeLocalSubmittedReports(repoReports, params.filters);

    const forecastRecords = forecasts.filter((f) => {
      if (params.filters.areaCode !== 'all' && f.location?.areaCode !== params.filters.areaCode) {
        return false;
      }
      return true;
    });

    const refNowMs = resolveReferenceNowMs([
      ...measurements,
      ...reports,
      ...observations,
      ...forecastRecords,
    ]);
    const cutoffMs = resolveTimeRangeCutoffMs(params.filters.timeRange, refNowMs);

    const bundle = buildTrendsDataset({
      datasetKey: params.filters.dataset,
      filters: params.filters,
      measurements,
      forecasts: forecastRecords,
      reports,
      observations,
      cutoffMs,
      anchorTimestampUtc: new Date(refNowMs).toISOString(),
      isDemoMode: envInfo.isDemoMode,
    });

    return {
      status: bundle.status === 'ready' ? 'ready' : bundle.status,
      data: bundle,
      dataMode: envInfo.isDemoMode ? 'DEMO' : 'REAL',
    };
  } catch (err) {
    return classifyRepositoryFailure(err, envInfo);
  }
}

export async function loadGeographicPanel(params: {
  repository?: EcoSphereRepository;
  isDemoMode?: boolean;
  filters: DashboardFilterState;
  settings: UserSettings;
  fault?: 'network' | 'unavailable';
}): Promise<PanelAsyncState<GeographicPanelPayload>> {
  const repo = resolveDashboardRepository(params);
  if (!repo) return makeDemoUnavailableState('Geographic summary');
  const envInfo = repo.getEnvironmentInfo();
  const query = buildRepoQueryOptions(params.filters, params.fault);

  try {
    const [repoMarkers, observations, repoReports, stations, riskAssessments] = await Promise.all([
      repo.getMapFeatures(query),
      repo.getObservations(query),
      repo.getCommunityReports(query),
      repo.getStations(query),
      repo.getRiskAssessments(query),
    ]);

    const reports = mergeLocalSubmittedReports(repoReports, params.filters);
    const rawMarkers = [...repoMarkers, ...buildLocalReportMapMarkers(repoReports, params.filters)];

    const refNowMs = resolveReferenceNowMs([...observations, ...reports, ...stations]);
    const cutoffMs = resolveTimeRangeCutoffMs(params.filters.timeRange, refNowMs);

    const filteredMarkers = rawMarkers.filter((marker) => {
      if (!isRecordWithinTimeWindow(marker.observedAt, cutoffMs)) return false;
      if (params.filters.category !== 'all') {
        const layerMatch =
          marker.layer === params.filters.category ||
          (params.filters.category === 'waste' && marker.layer === 'reports') ||
          marker.layer === 'stations';
        if (!layerMatch) return false;
      }
      return true;
    });

    const maskedMarkers = maskMapMarkersForPrivacy(
      filteredMarkers,
      params.settings.privacy.publicLocationPrecision,
    );

    const areaSummaries = buildGeographicAreaSummaries({
      observations: observations.filter((o) => isRecordWithinTimeWindow(o.observedAt, cutoffMs)),
      reports: reports.filter((r) => isRecordWithinTimeWindow(r.observedAt, cutoffMs)),
      stations,
      riskAssessments,
    });

    const precisionLabel =
      params.settings.privacy.publicLocationPrecision === 'area_only'
        ? 'Area-only zone centroid (±1000 m)'
        : params.settings.privacy.publicLocationPrecision === 'approximate_500m'
          ? 'Approximate 500 m privacy grid'
          : 'Approximate 250 m privacy grid';

    return {
      status: maskedMarkers.length === 0 && areaSummaries.length === 0 ? 'empty' : 'ready',
      data: {
        markers: maskedMarkers,
        areaSummaries,
        precisionApplied: precisionLabel,
      },
      dataMode: envInfo.isDemoMode ? 'DEMO' : 'REAL',
    };
  } catch (err) {
    return classifyRepositoryFailure(err, envInfo);
  }
}

export async function loadRiskPanel(params: {
  repository?: EcoSphereRepository;
  isDemoMode?: boolean;
  filters: DashboardFilterState;
  fault?: 'network' | 'unavailable';
}): Promise<PanelAsyncState<RiskAssessmentRecord[]>> {
  const repo = resolveDashboardRepository(params);
  if (!repo) return makeDemoUnavailableState('Risk overview');
  const envInfo = repo.getEnvironmentInfo();
  const query = buildRepoQueryOptions(params.filters, params.fault);

  try {
    const assessments = await repo.getRiskAssessments(query);
    return {
      status: assessments.length === 0 ? 'empty' : 'ready',
      data: assessments,
      dataMode: assessments.every((a) => a.level === 'INSUFFICIENT_DATA')
        ? 'INSUFFICIENT_DATA'
        : envInfo.isDemoMode
          ? 'DEMO'
          : 'REAL',
    };
  } catch (err) {
    return classifyRepositoryFailure(err, envInfo);
  }
}

export async function loadOperationsPanel(params: {
  repository?: EcoSphereRepository;
  isDemoMode?: boolean;
  filters: DashboardFilterState;
  roles: readonly Role[];
  profile: UserAccountProfile;
  onboarding: OnboardingState;
  settings: UserSettings;
  providerCapabilities: AuthProviderCapabilities;
  fault?: 'network' | 'unavailable';
}): Promise<PanelAsyncState<OperationsPanelPayload>> {
  const repo = resolveDashboardRepository(params);
  if (!repo) return makeDemoUnavailableState('Operations & role workspace');
  const envInfo = repo.getEnvironmentInfo();
  const query = buildRepoQueryOptions(params.filters, params.fault);

  try {
    const [
      observations,
      repoReports,
      verifications,
      interventions,
      stations,
      devices,
      measurements,
      trees,
      researchItems,
    ] = await Promise.all([
      repo.getObservations(query),
      repo.getCommunityReports(query),
      repo.getVerificationRecords(query),
      repo.getInterventions(query),
      repo.getStations(query),
      repo.getDevices(query),
      repo.getAllMeasurements(query),
      repo.getTrees(query),
      repo.getResearchItems(query),
    ]);

    const reports = mergeLocalSubmittedReports(repoReports, params.filters);

    const refNowMs = resolveReferenceNowMs([...observations, ...reports, ...measurements]);
    const cutoffMs = resolveTimeRangeCutoffMs(params.filters.timeRange, refNowMs);

    const filteredObservations = observations
      .filter((o) => isRecordWithinTimeWindow(o.observedAt, cutoffMs))
      .sort((a, b) => (parseTimestampMs(b.observedAt) ?? 0) - (parseTimestampMs(a.observedAt) ?? 0));

    const activityFeed = buildRecentActivityFeed({
      reports: reports.filter((r) => isRecordWithinTimeWindow(r.observedAt, cutoffMs)),
      verifications,
      observations: filteredObservations,
      interventions,
      trees,
    });

    const roleSlices = buildRoleAwareDashboardSlices({
      roles: params.roles,
      profile: params.profile,
      onboarding: params.onboarding,
      settings: params.settings,
      providerCapabilities: params.providerCapabilities,
      isDemoMode: envInfo.isDemoMode,
      reports,
      interventions,
      stations,
      devices,
      measurements,
      trees,
      researchItems,
      localUserReportsCount: getLocalSubmittedReportsCount(params.profile.personaKey),
    });

    return {
      status: 'ready',
      data: {
        observations: filteredObservations,
        totalObservationsCount: filteredObservations.length,
        activityFeed,
        totalActivityCount: activityFeed.length,
        roleSlices,
      },
      dataMode: envInfo.isDemoMode ? 'DEMO' : 'REAL',
    };
  } catch (err) {
    return classifyRepositoryFailure(err, envInfo);
  }
}

export async function loadCoverageQualityPanel(params: {
  repository?: EcoSphereRepository;
  isDemoMode?: boolean;
  filters: DashboardFilterState;
  personaKey: PersonaKey;
  roles: readonly Role[];
  fault?: 'network' | 'unavailable';
}): Promise<PanelAsyncState<CoverageQualityPanelPayload>> {
  const repo = resolveDashboardRepository(params);
  if (!repo) return makeDemoUnavailableState('Coverage & data quality');
  const envInfo = repo.getEnvironmentInfo();
  const query = buildRepoQueryOptions(params.filters, params.fault);

  try {
    const [stations, measurements, repoReports, interventions, notifications] = await Promise.all([
      repo.getStations(query),
      repo.getAllMeasurements(query),
      repo.getCommunityReports(query),
      repo.getInterventions(query),
      repo.getNotifications(query),
    ]);

    const reports = mergeLocalSubmittedReports(repoReports, params.filters);

    const coverage = buildCoverageSummary(
      stations.filter((s) => categoryMatchesDomain(params.filters.category, s.domain)),
    );

    const dataQuality = buildDataQualitySummary({
      measurements: measurements.filter((m) =>
        categoryMatchesDomain(params.filters.category, m.domain),
      ),
      stations,
      reports,
    });

    const readIds = getReadNotificationIds(params.personaKey);
    const reportNotifications = defaultReportService.listNotificationsForViewer({
      isAuthenticated: true,
      personaKey: params.personaKey,
      roles: [...params.roles],
      displayName: params.personaKey,
    });
    const reportNotifIds = new Set(reportNotifications.map((n) => n.id));
    const enrichedDemoNotifications = notifications
      .filter((n) => !reportNotifIds.has(n.id))
      .map((n) => ({
        ...n,
        isRead: Boolean(n.readAt) || readIds.includes(n.id),
      }));
    const enrichedNotifications = [...reportNotifications, ...enrichedDemoNotifications].sort(
      (a, b) => (parseTimestampMs(b.createdAt) ?? 0) - (parseTimestampMs(a.createdAt) ?? 0),
    );

    return {
      status: 'ready',
      data: {
        coverage,
        dataQuality,
        interventions,
        notifications: enrichedNotifications,
        integrationsAvailable: params.roles.includes('admin'),
      },
      dataMode: envInfo.isDemoMode ? 'DEMO' : 'REAL',
    };
  } catch (err) {
    return classifyRepositoryFailure(err, envInfo);
  }
}

/* ==========================================================================
   5. CSV Export Utility for Environmental Trends
   ========================================================================== */

export function buildTrendsCsvContent(bundle: TrendsChartBundle): string {
  const header = ['timestamp_utc', 'label', 'series', 'origin', 'is_simulated', 'value', 'unit', 'quality'];
  const rows: string[][] = [header];

  const escape = (val: string) => `"${val.replace(/"/g, '""')}"`;

  for (const s of bundle.series as ChartSeries[]) {
    for (const pt of s.points) {
      rows.push([
        escape(pt.timestamp),
        escape(pt.label),
        escape(s.label),
        escape(s.origin),
        s.isSimulated ? 'true' : 'false',
        pt.value === null ? 'UNAVAILABLE' : String(pt.value),
        escape(bundle.unit),
        escape(pt.quality ?? 'NOT_ASSESSED'),
      ]);
    }
  }

  return rows.map((r) => r.join(',')).join('\n');
}

export function downloadTextFile(filename: string, content: string, mimeType: string): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
