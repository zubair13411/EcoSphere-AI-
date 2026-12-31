/**
 * Live Backend API Repository Adapter for EcoSphere AI.
 *
 * Implements EcoSphereRepository using real /api/v1/* endpoints via apiRequest
 * (never imports or falls back to DemoFixtures / DemoRepository).
 *
 * Works both against the Node.js Express server (with Firebase Bearer auth)
 * and transparently through the static-host standalone router on CDN deployments.
 */

import { apiRequest } from '../../services/apiClient';
import {
  RepositoryError,
  type EcoSphereRepository,
  type RepositoryEnvironmentInfo,
} from '../repository';
import type {
  BaseDataRecord,
  CommunityReportRecord,
  Confidence,
  DeviceMode,
  DeviceRecord,
  EnvironmentalCategory,
  ForecastPoint,
  ForecastSeriesRecord,
  GeoLocation,
  ImagerySceneRecord,
  ImpactRecord,
  InterventionRecord,
  InterventionStage,
  InterventionVerification,
  MapFeatureMarker,
  MeasurementRecord,
  MonitoringDomain,
  NotificationRecord,
  ObservationRecord,
  Origin,
  Quality,
  RepositoryQueryOptions,
  ResearcherProfileRecord,
  ResearchItemRecord,
  ReviewState,
  RiskAssessmentRecord,
  RiskLevel,
  StationRecord,
  StationStatus,
  TreeCondition,
  TreeRecord,
  VerificationRecord,
} from '../types';
import type {
  EnvironmentalAlertDto,
  EnvironmentalDeviceDto,
  ExternalProviderResultDto,
  MonitoringStationDto,
  StoredMeasurementDto,
} from '../../features/monitoring/monitoringTypes';

/* ==========================================================================
   1. Safe Normalization Helpers
   ========================================================================== */

function safeIso(value: unknown, fallback?: string): string {
  if (typeof value === 'string' && value.trim()) {
    const ms = new Date(value).getTime();
    if (Number.isFinite(ms)) return new Date(ms).toISOString();
  }
  return fallback ?? new Date().toISOString();
}

function safeFinite(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '') {
    const n = Number(value);
    if (Number.isFinite(n)) return n;
  }
  return null;
}

function slugAreaCode(raw: string | null | undefined): string {
  if (!raw || !raw.trim()) return 'live-network';
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40) || 'live-network';
}

function inferDomainFromParameterOrCategory(text: string | null | undefined): MonitoringDomain {
  const s = (text ?? '').toLowerCase();
  if (
    s.includes('soil') ||
    s.includes('moisture') ||
    s.includes('organic') ||
    s.includes('salinity') ||
    s.includes('ec_') ||
    s.includes('npk')
  ) {
    return 'soil';
  }
  if (
    s.includes('air') ||
    s.includes('pm2') ||
    s.includes('pm10') ||
    s.includes('no2') ||
    s.includes('o3') ||
    s.includes('ozone') ||
    s.includes('so2') ||
    s.includes('co') ||
    s.includes('aqi') ||
    s.includes('particulate') ||
    s.includes('dust') ||
    s.includes('wind')
  ) {
    return 'air';
  }
  return 'water';
}

function inferCategory(raw: string | null | undefined): EnvironmentalCategory {
  const s = (raw ?? '').toLowerCase();
  if (s.includes('air') || s.includes('pm') || s.includes('no2') || s.includes('ozone')) return 'air';
  if (s.includes('soil')) return 'soil';
  if (s.includes('waste') || s.includes('plastic') || s.includes('dump')) return 'waste';
  if (s.includes('tree') || s.includes('forest') || s.includes('canopy')) return 'trees';
  if (s.includes('bio') || s.includes('wildlife')) return 'biodiversity';
  if (s.includes('noise')) return 'noise';
  if (s.includes('land') || s.includes('erosion')) return 'land';
  if (s.includes('water') || s.includes('hydro') || s.includes('turbid') || s.includes('ph') || s.includes('oxygen')) {
    return 'water';
  }
  return 'other';
}

function mapQuality(validationStatus: string | null | undefined): Quality {
  switch ((validationStatus ?? '').toUpperCase()) {
    case 'VALIDATED':
    case 'GOOD':
      return 'GOOD';
    case 'SUSPECT':
    case 'UNCALIBRATED':
    case 'PENDING_VALIDATION':
      return 'SUSPECT';
    case 'INVALID':
    case 'POOR':
      return 'POOR';
    case 'UNAVAILABLE':
    case 'MISSING':
      return 'MISSING';
    default:
      return 'NOT_ASSESSED';
  }
}

function mapOrigin(rawOrigin: string | null | undefined): Origin {
  switch ((rawOrigin ?? '').toUpperCase()) {
    case 'REAL_SENSOR_DATA':
    case 'MEASURED':
      return 'MEASURED';
    case 'OFFICIAL_EXTERNAL_DATA':
    case 'IMPORTED':
      return 'IMPORTED';
    case 'COMMUNITY_REPORTED_DATA':
    case 'COMMUNITY_REPORTED':
    case 'MANUAL_OBSERVATION':
      return 'COMMUNITY_REPORTED';
    case 'CALCULATED_DATA':
    case 'CALCULATED':
      return 'CALCULATED';
    case 'INFERRED':
    case 'SIMULATED_DATA':
      return 'INFERRED';
    case 'UNAVAILABLE_DATA':
    case 'UNAVAILABLE':
      return 'UNAVAILABLE';
    default:
      return 'IMPORTED';
  }
}

function mapStationStatus(status: string | null | undefined): StationStatus {
  switch ((status ?? '').toUpperCase()) {
    case 'ONLINE':
    case 'ACTIVE':
    case 'LIVE_CONNECTED':
      return 'ONLINE';
    case 'DELAYED':
      return 'DELAYED';
    case 'OFFLINE':
      return 'OFFLINE';
    case 'DISABLED':
    case 'RETIRED':
    case 'MAINTENANCE':
      return 'DISABLED';
    case 'MANUAL':
      return 'MANUAL';
    default:
      return 'NEVER_CONNECTED';
  }
}

function mapReviewState(raw: string | null | undefined): ReviewState {
  switch ((raw ?? '').toUpperCase()) {
    case 'VERIFIED':
    case 'COMMUNITY_VERIFIED':
      return 'COMMUNITY_VERIFIED';
    case 'UNDER_REVIEW':
      return 'UNDER_REVIEW';
    case 'NEEDS_INFORMATION':
    case 'NEEDS_INFO':
      return 'NEEDS_INFORMATION';
    case 'ADDITIONAL_INFORMATION_REQUESTED':
      return 'ADDITIONAL_INFORMATION_REQUESTED';
    case 'RESUBMITTED':
      return 'RESUBMITTED';
    case 'REJECTED':
    case 'NOT_VERIFIED':
      return 'NOT_VERIFIED';
    case 'DUPLICATE':
      return 'DUPLICATE';
    case 'WITHDRAWN':
      return 'WITHDRAWN';
    default:
      return 'NOT_REVIEWED';
  }
}

function mapInterventionStage(raw: string | null | undefined): InterventionStage {
  switch ((raw ?? '').toUpperCase()) {
    case 'DRAFT':
      return 'DRAFT';
    case 'PROPOSED':
    case 'PLANNED':
      return 'PROPOSED';
    case 'APPROVED':
      return 'APPROVED';
    case 'IN_PROGRESS':
    case 'ACTIVE':
      return 'IN_PROGRESS';
    case 'PAUSED':
    case 'ON_HOLD':
      return 'PAUSED';
    case 'COMPLETED':
      return 'COMPLETED';
    case 'CANCELLED':
      return 'CANCELLED';
    default:
      return 'IN_PROGRESS';
  }
}

function mapInterventionVerification(raw: string | null | undefined): InterventionVerification {
  switch ((raw ?? '').toUpperCase()) {
    case 'COMMUNITY_VERIFIED':
    case 'VERIFIED':
      return 'COMMUNITY_VERIFIED';
    case 'UNDER_REVIEW':
      return 'UNDER_REVIEW';
    case 'NEEDS_INFORMATION':
    case 'NEEDS_INFO':
      return 'NEEDS_INFORMATION';
    case 'NOT_VERIFIED':
    case 'REJECTED':
      return 'NOT_VERIFIED';
    default:
      return 'NOT_SUBMITTED';
  }
}

function filterBaseRecords<T extends BaseDataRecord>(
  items: readonly T[],
  options?: RepositoryQueryOptions,
): T[] {
  if (options?.simulateFailure === 'network') {
    throw new RepositoryError('NETWORK', 'Simulated network failure.');
  }
  if (options?.simulateFailure === 'unavailable') {
    throw new RepositoryError('UNAVAILABLE', 'Simulated unavailable backend.');
  }
  if (options?.forceEmpty) return [];

  return items.filter((item) => {
    if (options?.includeSimulated === false && item.isSimulated) return false;
    if (options?.origin && item.origin !== options.origin) return false;
    if (options?.quality && item.quality !== options.quality) return false;
    if (options?.reviewState && item.reviewState !== options.reviewState) return false;
    if (options?.areaCode && item.location?.areaCode !== options.areaCode) return false;
    return true;
  });
}

/* ==========================================================================
   2. Internal Raw Response Shapes
   ========================================================================== */

interface RawForecastResponse {
  location?: { lat?: number; lng?: number; siteName?: string };
  horizon?: '24h' | '7d' | '30d';
  generatedAt?: string;
  engine?: string;
  forecasts?: Array<{
    seriesId: string;
    label: string;
    parameter: string;
    unit: string;
    origin?: string;
    attribution?: string;
    modelName?: string;
    history?: Array<{ timestamp: string; value: number | null }>;
    steps?: Array<{
      timestamp: string;
      predicted: number | null;
      lower80?: number | null;
      upper80?: number | null;
      lower95?: number | null;
      upper95?: number | null;
    }>;
  }>;
}

interface RawAnomalyEvent {
  id: string;
  deviceId?: string;
  stationId?: string;
  parameter?: string;
  severity?: string;
  status?: string;
  title?: string;
  summary?: string;
  explanation?: string;
  observedAt?: string;
  createdAt?: string;
  score?: number;
  zScore?: number;
  observedValue?: number | null;
  baselineMean?: number | null;
  unit?: string;
  location?: { lat?: number; lng?: number; label?: string };
}

interface RawSpatialFeature {
  id: string;
  sourceType?: string;
  sourceId?: string;
  lat: number;
  lng: number;
  domain?: string;
  layer?: string;
  title?: string;
  label?: string;
  status?: string;
  observedAt?: string;
  origin?: string;
  quality?: string;
  isSimulated?: boolean;
  metadata?: Record<string, unknown>;
}

interface RawReport {
  id: string;
  title?: string;
  category?: string;
  description?: string;
  status?: string;
  reviewState?: string;
  ownerDisplay?: string;
  observedAt?: string;
  createdAt?: string;
  updatedAt?: string;
  location?: {
    lat?: number;
    lng?: number;
    label?: string;
    precisionM?: number;
    areaCode?: string;
  };
  evidence?: Array<{
    id?: string;
    fileName?: string;
    mimeType?: string;
    sizeBytes?: number;
  }>;
}

interface RawVerificationCase {
  id?: string;
  reportId?: string;
  targetId?: string;
  targetTitle?: string;
  title?: string;
  decision?: string;
  reviewState?: string;
  status?: string;
  reason?: string;
  decidedAt?: string;
  updatedAt?: string;
  createdAt?: string;
}

interface RawInterventionItem {
  id: string;
  title?: string;
  category?: string;
  problem?: string;
  summary?: string;
  action?: string;
  stage?: string;
  verificationState?: string;
  leadDisplay?: string;
  participantsCount?: number;
  start?: string;
  startDate?: string;
  end?: string;
  endDate?: string;
  createdAt?: string;
  updatedAt?: string;
  location?: { lat?: number; lng?: number; label?: string; precisionM?: number; areaCode?: string };
  milestones?: Array<{ id?: string; title?: string; dueDate?: string; ownerDisplay?: string; completed?: boolean }>;
  indicators?: Array<{ name?: string; unit?: string; method?: string; before?: number | null; after?: number | null }>;
}

interface RawTreeItem {
  id: string;
  treeCode?: string;
  speciesCommon?: string;
  speciesScientific?: string;
  condition?: string;
  plantedOn?: string;
  heightM?: number | null;
  diameterCm?: number | null;
  createdAt?: string;
  updatedAt?: string;
  location?: { lat?: number; lng?: number; label?: string; precisionM?: number; areaCode?: string };
}

interface RawNotification {
  id: string;
  type?: string;
  title?: string;
  message?: string;
  summary?: string;
  link?: string;
  createdAt?: string;
  readAt?: string;
}

/* ==========================================================================
   3. Live API Repository Adapter
   ========================================================================== */

interface CacheEntry<T> {
  value: T;
  fetchedAtMs: number;
}

const CACHE_TTL_MS = 15_000;

export class ApiEcoSphereRepository implements EcoSphereRepository {
  private readonly cache = new Map<string, CacheEntry<unknown>>();
  private readonly inflight = new Map<string, Promise<unknown>>();

  getEnvironmentInfo(): RepositoryEnvironmentInfo {
    return {
      adapterName: 'api',
      isDemoMode: false,
      bannerText: 'Live backend & official external data feeds connected.',
    };
  }

  invalidateCache(): void {
    this.cache.clear();
  }

  private async cachedGet<T>(key: string, fetcher: () => Promise<T>): Promise<T> {
    const existing = this.cache.get(key) as CacheEntry<T> | undefined;
    if (existing && Date.now() - existing.fetchedAtMs < CACHE_TTL_MS) {
      return existing.value;
    }
    const active = this.inflight.get(key) as Promise<T> | undefined;
    if (active) return active;

    const promise = fetcher()
      .then((value) => {
        this.cache.set(key, { value, fetchedAtMs: Date.now() });
        this.inflight.delete(key);
        return value;
      })
      .catch((err) => {
        this.inflight.delete(key);
        throw err;
      });

    this.inflight.set(key, promise);
    return promise;
  }

  private async fetchProviders(): Promise<ExternalProviderResultDto[]> {
    return this.cachedGet('providers', async () => {
      const res = await apiRequest<{ providers?: ExternalProviderResultDto[] }>('/monitoring/providers');
      return res.ok && Array.isArray(res.data?.providers) ? res.data!.providers : [];
    });
  }

  private async fetchRawStations(): Promise<MonitoringStationDto[]> {
    return this.cachedGet('stations', async () => {
      const res = await apiRequest<{ stations?: MonitoringStationDto[] }>('/monitoring/stations');
      return res.ok && Array.isArray(res.data?.stations) ? res.data!.stations : [];
    });
  }

  private async fetchRawDevices(): Promise<EnvironmentalDeviceDto[]> {
    return this.cachedGet('devices', async () => {
      const res = await apiRequest<{ devices?: EnvironmentalDeviceDto[] }>('/monitoring/devices');
      return res.ok && Array.isArray(res.data?.devices) ? res.data!.devices : [];
    });
  }

  private async fetchRawMeasurements(): Promise<StoredMeasurementDto[]> {
    return this.cachedGet('measurements', async () => {
      const res = await apiRequest<{ measurements?: StoredMeasurementDto[] }>('/monitoring/measurements?limit=150');
      return res.ok && Array.isArray(res.data?.measurements) ? res.data!.measurements : [];
    });
  }

  private async fetchRawAlerts(): Promise<EnvironmentalAlertDto[]> {
    return this.cachedGet('alerts', async () => {
      const res = await apiRequest<{ alerts?: EnvironmentalAlertDto[] }>('/monitoring/alerts');
      return res.ok && Array.isArray(res.data?.alerts) ? res.data!.alerts : [];
    });
  }

  private async fetchRawAnomalies(): Promise<RawAnomalyEvent[]> {
    return this.cachedGet('anomalies', async () => {
      const res = await apiRequest<{ events?: RawAnomalyEvent[] }>('/monitoring/anomalies/events');
      return res.ok && Array.isArray(res.data?.events) ? res.data!.events : [];
    });
  }

  private async fetchRawForecasts(): Promise<RawForecastResponse | null> {
    return this.cachedGet('forecasts', async () => {
      const res = await apiRequest<RawForecastResponse>('/monitoring/forecasts?horizon=24h');
      return res.ok && res.data ? res.data : null;
    });
  }

  private async fetchRawSpatialFeatures(): Promise<RawSpatialFeature[]> {
    return this.cachedGet('spatial', async () => {
      const res = await apiRequest<{ features?: RawSpatialFeature[] }>('/spatial/features');
      return res.ok && Array.isArray(res.data?.features) ? res.data!.features : [];
    });
  }

  private async fetchRawReports(): Promise<RawReport[]> {
    return this.cachedGet('reports', async () => {
      const res = await apiRequest<{ reports?: RawReport[]; items?: RawReport[] }>('/reports');
      if (!res.ok) return [];
      if (Array.isArray(res.data?.reports)) return res.data!.reports;
      if (Array.isArray(res.data?.items)) return res.data!.items;
      return [];
    });
  }

  private async fetchRawVerifications(): Promise<RawVerificationCase[]> {
    return this.cachedGet('verifications', async () => {
      const res = await apiRequest<{ cases?: RawVerificationCase[] }>('/verification/cases');
      return res.ok && Array.isArray(res.data?.cases) ? res.data!.cases : [];
    });
  }

  private async fetchRawInterventions(): Promise<RawInterventionItem[]> {
    return this.cachedGet('interventions', async () => {
      const res = await apiRequest<{ items?: RawInterventionItem[]; interventions?: RawInterventionItem[] }>('/interventions?limit=100');
      if (!res.ok) return [];
      if (Array.isArray(res.data?.items)) return res.data!.items;
      if (Array.isArray(res.data?.interventions)) return res.data!.interventions;
      return [];
    });
  }

  private async fetchRawTrees(): Promise<RawTreeItem[]> {
    return this.cachedGet('trees', async () => {
      const res = await apiRequest<{ trees?: RawTreeItem[]; items?: RawTreeItem[] }>('/trees');
      if (!res.ok) return [];
      if (Array.isArray(res.data?.trees)) return res.data!.trees;
      if (Array.isArray(res.data?.items)) return res.data!.items;
      return [];
    });
  }

  private async fetchRawResearchItems(): Promise<ResearchItemRecord[]> {
    return this.cachedGet('research-items', async () => {
      const res = await apiRequest<{ items?: Array<Record<string, unknown>> }>('/research/items');
      if (!res.ok || !Array.isArray(res.data?.items)) return [];
      return res.data!.items.map((raw) => ({
        id: String(raw.id ?? ''),
        type: (raw.type as ResearchItemRecord['type']) ?? 'dataset',
        title: String(raw.title ?? 'Untitled Research Resource'),
        authors: Array.isArray(raw.authors) ? raw.authors.map(String) : ['EcoSphere Contributor'],
        publishedOn: typeof raw.publishedOn === 'string' ? raw.publishedOn : undefined,
        peerReviewStatus:
          (raw.peerReviewStatus as ResearchItemRecord['peerReviewStatus']) ??
          'Platform sample — not peer-reviewed',
        licence: String(raw.licence ?? 'CC-BY-4.0'),
        abstract: String(raw.abstract ?? ''),
        origin: 'IMPORTED',
        sourceName: String(raw.sourceName ?? 'EcoSphere Research Hub'),
        observedAt: safeIso(raw.publishedOn ?? raw.updatedAt ?? raw.createdAt),
        isDemo: false,
        isSimulated: false,
        quality: 'NOT_ASSESSED',
      }));
    });
  }

  private async fetchRawResearchers(): Promise<ResearcherProfileRecord[]> {
    return this.cachedGet('researchers', async () => {
      const res = await apiRequest<{
        profiles?: Array<Record<string, unknown>>;
        researchers?: Array<Record<string, unknown>>;
      }>('/research/researchers');
      const list = Array.isArray(res.data?.profiles)
        ? res.data!.profiles
        : Array.isArray(res.data?.researchers)
          ? res.data!.researchers
          : [];
      return list.map((raw) => ({
        id: String(raw.id ?? ''),
        name: String(raw.name ?? 'Researcher'),
        selfDeclaredAffiliation: String(raw.selfDeclaredAffiliation ?? 'Independent'),
        expertise: Array.isArray(raw.expertise) ? raw.expertise.map(String) : [],
        bio: String(raw.bio ?? ''),
        regionFocus: String(raw.regionFocus ?? 'Global'),
        authoredItemIds: Array.isArray(raw.authoredItemIds) ? raw.authoredItemIds.map(String) : [],
        isDemo: false,
      }));
    });
  }

  private async fetchRawNotifications(): Promise<RawNotification[]> {
    return this.cachedGet('notifications', async () => {
      const res = await apiRequest<{ notifications?: RawNotification[] }>('/notifications');
      return res.ok && Array.isArray(res.data?.notifications) ? res.data!.notifications : [];
    });
  }

  private async buildAllMeasurementsUnfiltered(): Promise<MeasurementRecord[]> {
    const [stored, providers] = await Promise.all([
      this.fetchRawMeasurements(),
      this.fetchProviders(),
    ]);

    const records: MeasurementRecord[] = [];

    for (const m of stored) {
      const domain = inferDomainFromParameterOrCategory(m.measurementType);
      const lat = m.geographicReference?.lat;
      const lng = m.geographicReference?.lng;
      const label = m.geographicReference?.label || m.deviceId || 'Sensor Station';
      const isSimulated = m.dataOrigin === 'SIMULATED_DATA';
      records.push({
        id: m.id || m.measurementId,
        domain,
        parameter: m.measurementType,
        parameterCode: m.measurementType.toLowerCase().replace(/\s+/g, '_'),
        value: safeFinite(m.rawValue),
        unit: m.unit || '',
        stationId: m.deviceId,
        origin: mapOrigin(m.dataOrigin),
        sourceName: `Device ${m.deviceId}`,
        observedAt: safeIso(m.measuredAt),
        receivedAt: safeIso(m.receivedAt),
        location:
          typeof lat === 'number' && typeof lng === 'number'
            ? { lat, lng, precisionM: 250, label, isApproximate: true, areaCode: slugAreaCode(label) }
            : { lat: 0, lng: 0, precisionM: 1000, label, isApproximate: true, areaCode: slugAreaCode(label) },
        isDemo: false,
        isSimulated,
        quality: mapQuality(m.validationStatus),
        reviewState: m.validationStatus === 'VALIDATED' ? 'COMMUNITY_VERIFIED' : 'NOT_REVIEWED',
      });
    }

    for (const prov of providers) {
      if (prov.status !== 'LIVE_CONNECTED' || !Array.isArray(prov.readings)) continue;
      for (const r of prov.readings) {
        const domain = inferDomainFromParameterOrCategory(`${prov.providerId} ${r.parameter}`);
        const label = r.siteName || prov.providerName;
        records.push({
          id: r.id,
          domain,
          parameter: r.parameter,
          parameterCode: r.parameter.toLowerCase().replace(/\s+/g, '_'),
          value: safeFinite(r.value),
          unit: r.unit || '',
          stationId: `${prov.providerId}:${r.siteId}`,
          instrument: prov.providerName,
          origin: r.dataOrigin === 'OFFICIAL_EXTERNAL_DATA' ? 'IMPORTED' : 'UNAVAILABLE',
          sourceName: r.providerName || prov.providerName,
          observedAt: safeIso(r.observedAt, prov.fetchedAt),
          receivedAt: safeIso(r.fetchedAt, prov.fetchedAt),
          location: {
            lat: typeof r.lat === 'number' ? r.lat : 0,
            lng: typeof r.lng === 'number' ? r.lng : 0,
            precisionM: 500,
            label,
            isApproximate: true,
            areaCode: slugAreaCode(label),
          },
          isDemo: false,
          isSimulated: false,
          quality: mapQuality(r.validationStatus),
          reviewState: r.validationStatus === 'VALIDATED' ? 'COMMUNITY_VERIFIED' : 'NOT_REVIEWED',
          method: prov.attribution,
        });
      }
    }

    return records;
  }

  /* ------------------------------------------------------------------------
     EcoSphereRepository Interface Methods
     ------------------------------------------------------------------------ */

  async getAllMeasurements(options?: RepositoryQueryOptions): Promise<MeasurementRecord[]> {
    const all = await this.buildAllMeasurementsUnfiltered();
    const filtered = options?.domain ? all.filter((m) => m.domain === options.domain) : all;
    return filterBaseRecords(filtered, options);
  }

  async getWaterMeasurements(options?: RepositoryQueryOptions): Promise<MeasurementRecord[]> {
    return this.getAllMeasurements({ ...options, domain: 'water' });
  }

  async getAirMeasurements(options?: RepositoryQueryOptions): Promise<MeasurementRecord[]> {
    return this.getAllMeasurements({ ...options, domain: 'air' });
  }

  async getSoilMeasurements(options?: RepositoryQueryOptions): Promise<MeasurementRecord[]> {
    return this.getAllMeasurements({ ...options, domain: 'soil' });
  }

  async getStations(options?: RepositoryQueryOptions): Promise<StationRecord[]> {
    const [rawStations, rawDevices, providers] = await Promise.all([
      this.fetchRawStations(),
      this.fetchRawDevices(),
      this.fetchProviders(),
    ]);

    const stations: StationRecord[] = [];
    const seenIds = new Set<string>();

    for (const s of rawStations) {
      seenIds.add(s.id);
      const label = s.region || s.name;
      stations.push({
        id: s.id,
        name: s.name,
        domain: inferDomainFromParameterOrCategory(`${s.name} ${s.description}`),
        status: mapStationStatus(s.status),
        mode: 'PHYSICAL',
        lastSeenAt: safeIso(s.updatedAt),
        parameters: [],
        isPublic: s.privacyMode !== 'restricted_organization',
        origin: 'MEASURED',
        sourceName: s.organization || 'Monitoring Station',
        observedAt: safeIso(s.updatedAt),
        location: {
          lat: s.lat,
          lng: s.lng,
          precisionM: s.precisionM || 250,
          label,
          isApproximate: s.privacyMode !== 'public_exact',
          areaCode: slugAreaCode(label),
        },
        isDemo: false,
        isSimulated: false,
        quality: 'GOOD',
      });
    }

    for (const d of rawDevices) {
      if (d.stationId && seenIds.has(d.stationId)) continue;
      const mode: DeviceMode = d.mode === 'SIMULATED' ? 'SIMULATED' : 'PHYSICAL';
      const label = d.location?.label || d.deviceName;
      stations.push({
        id: d.deviceId,
        name: d.deviceName,
        domain: inferDomainFromParameterOrCategory(`${d.category} ${d.deviceType}`),
        status: mapStationStatus(d.operationalStatus),
        mode,
        expectedIntervalS: d.expectedIntervalS,
        lastSeenAt: d.lastCommunicationAt ? safeIso(d.lastCommunicationAt) : undefined,
        parameters: Array.isArray(d.supportedMeasurements)
          ? d.supportedMeasurements.map((m) => m.measurementType)
          : [],
        isPublic: d.privacyMode !== 'restricted_organization',
        origin: mode === 'SIMULATED' ? 'INFERRED' : 'MEASURED',
        sourceName: d.deploymentOrganization || d.manufacturer || 'Sensor Device',
        observedAt: safeIso(d.lastCommunicationAt ?? d.updatedAt),
        location: d.location
          ? {
              lat: d.location.lat,
              lng: d.location.lng,
              precisionM: d.location.precisionM || 250,
              label,
              isApproximate: d.location.isApproximate,
              areaCode: slugAreaCode(label),
            }
          : undefined,
        isDemo: false,
        isSimulated: mode === 'SIMULATED',
        quality: mapQuality(d.dataQualityStatus),
      });
    }

    // Represent connected official external provider feeds as virtual external stations
    for (const prov of providers) {
      if (prov.status !== 'LIVE_CONNECTED' || !Array.isArray(prov.readings) || prov.readings.length === 0) {
        continue;
      }
      const siteSeen = new Set<string>();
      for (const r of prov.readings) {
        const key = `${prov.providerId}:${r.siteId}`;
        if (siteSeen.has(key)) continue;
        siteSeen.add(key);
        const label = r.siteName || prov.providerName;
        stations.push({
          id: key,
          name: `${r.siteName} (${prov.providerName})`,
          domain: inferDomainFromParameterOrCategory(`${prov.providerId} ${r.parameter}`),
          status: 'ONLINE',
          mode: 'PHYSICAL',
          lastSeenAt: safeIso(r.observedAt, prov.fetchedAt),
          parameters: prov.readings
            .filter((x) => x.siteId === r.siteId)
            .map((x) => x.parameter),
          isPublic: true,
          origin: 'IMPORTED',
          sourceName: prov.providerName,
          observedAt: safeIso(r.observedAt, prov.fetchedAt),
          location: {
            lat: typeof r.lat === 'number' ? r.lat : 0,
            lng: typeof r.lng === 'number' ? r.lng : 0,
            precisionM: 500,
            label,
            isApproximate: true,
            areaCode: slugAreaCode(label),
          },
          isDemo: false,
          isSimulated: false,
          quality: 'GOOD',
        });
      }
    }

    const filtered = options?.domain ? stations.filter((s) => s.domain === options.domain) : stations;
    return filterBaseRecords(filtered, options);
  }

  async getDevices(options?: RepositoryQueryOptions): Promise<DeviceRecord[]> {
    const rawDevices = await this.fetchRawDevices();
    const mapped: DeviceRecord[] = rawDevices.map((d) => {
      const mode: DeviceMode = d.mode === 'SIMULATED' ? 'SIMULATED' : 'PHYSICAL';
      const label = d.location?.label || d.deviceName;
      return {
        id: d.deviceId,
        name: d.deviceName,
        type: d.deviceType || d.category || 'Environmental Sensor',
        mode,
        stationId: d.stationId ?? undefined,
        status: mapStationStatus(d.operationalStatus),
        firmware: d.firmwareVersion ?? undefined,
        batteryPct: safeFinite(d.batteryPct),
        signalDbm: safeFinite(d.signalRssiDbm),
        lastMessageAt: d.lastCommunicationAt ? safeIso(d.lastCommunicationAt) : undefined,
        rejectedCount: 0,
        protocol: d.protocol === 'MQTT' ? 'MQTT' : d.protocol === 'MANUAL' ? 'MANUAL' : 'HTTP',
        topicPattern: d.topicPattern ?? undefined,
        origin: mode === 'SIMULATED' ? 'INFERRED' : 'MEASURED',
        sourceName: d.deploymentOrganization || d.manufacturer || 'Sensor Device',
        observedAt: safeIso(d.lastCommunicationAt ?? d.updatedAt),
        location: d.location
          ? {
              lat: d.location.lat,
              lng: d.location.lng,
              precisionM: d.location.precisionM || 250,
              label,
              isApproximate: d.location.isApproximate,
              areaCode: slugAreaCode(label),
            }
          : undefined,
        isDemo: false,
        isSimulated: mode === 'SIMULATED',
        quality: mapQuality(d.dataQualityStatus),
      };
    });
    return filterBaseRecords(mapped, options);
  }

  async getObservations(options?: RepositoryQueryOptions): Promise<ObservationRecord[]> {
    const [providers, alerts, anomalies] = await Promise.all([
      this.fetchProviders(),
      this.fetchRawAlerts(),
      this.fetchRawAnomalies(),
    ]);

    const items: ObservationRecord[] = [];

    for (const prov of providers) {
      if (prov.status !== 'LIVE_CONNECTED' || !Array.isArray(prov.readings)) continue;
      for (const r of prov.readings.slice(0, 12)) {
        const domain = inferDomainFromParameterOrCategory(`${prov.providerId} ${r.parameter}`);
        const label = r.siteName || prov.providerName;
        items.push({
          id: `obs-${r.id}`,
          category: domain,
          domain,
          title: `${r.parameter} at ${label}`,
          summary:
            r.value !== null
              ? `Official external feed recorded ${r.value} ${r.unit} (${prov.providerName}).`
              : `No numeric value returned by ${prov.providerName}.`,
          origin: 'IMPORTED',
          sourceName: prov.providerName,
          observedAt: safeIso(r.observedAt, prov.fetchedAt),
          location: {
            lat: typeof r.lat === 'number' ? r.lat : 0,
            lng: typeof r.lng === 'number' ? r.lng : 0,
            precisionM: 500,
            label,
            isApproximate: true,
            areaCode: slugAreaCode(label),
          },
          isDemo: false,
          isSimulated: false,
          quality: mapQuality(r.validationStatus),
          reviewState: r.validationStatus === 'VALIDATED' ? 'COMMUNITY_VERIFIED' : 'NOT_REVIEWED',
        });
      }
    }

    for (const a of alerts) {
      const cat = inferCategory(`${a.conditionType} ${a.title}`);
      items.push({
        id: `obs-alert-${a.id}`,
        category: cat,
        title: a.title,
        summary: a.summary || `Alert condition: ${a.conditionType}`,
        origin: 'CALCULATED',
        sourceName: 'Threshold Alert Engine',
        observedAt: safeIso(a.createdAt),
        isDemo: false,
        isSimulated: false,
        quality: a.severity === 'HIGH' ? 'SUSPECT' : 'GOOD',
        reviewState: a.status === 'RESOLVED' ? 'COMMUNITY_VERIFIED' : 'NOT_REVIEWED',
      });
    }

    for (const ev of anomalies) {
      const cat = inferCategory(`${ev.parameter ?? ''} ${ev.title ?? ''}`);
      const label = ev.location?.label || ev.stationId || ev.deviceId || 'Monitoring Network';
      items.push({
        id: `obs-anom-${ev.id}`,
        category: cat,
        title: ev.title || `Anomaly detected (${ev.parameter ?? 'indicator'})`,
        summary: ev.summary || ev.explanation || 'Statistical deviation detected by anomaly engine.',
        origin: 'CALCULATED',
        sourceName: 'Anomaly Detection Engine',
        observedAt: safeIso(ev.observedAt ?? ev.createdAt),
        location:
          typeof ev.location?.lat === 'number' && typeof ev.location?.lng === 'number'
            ? {
                lat: ev.location.lat,
                lng: ev.location.lng,
                precisionM: 500,
                label,
                isApproximate: true,
                areaCode: slugAreaCode(label),
              }
            : undefined,
        isDemo: false,
        isSimulated: false,
        quality: 'SUSPECT',
        reviewState: ev.status === 'RESOLVED' ? 'COMMUNITY_VERIFIED' : 'UNDER_REVIEW',
      });
    }

    const filtered = options?.category ? items.filter((o) => o.category === options.category) : items;
    return filterBaseRecords(filtered, options);
  }

  async getRiskAssessments(options?: RepositoryQueryOptions): Promise<RiskAssessmentRecord[]> {
    const [alerts, anomalies, measurements] = await Promise.all([
      this.fetchRawAlerts(),
      this.fetchRawAnomalies(),
      this.buildAllMeasurementsUnfiltered(),
    ]);

    const nowIso = new Date().toISOString();
    const categories: Array<{ category: EnvironmentalCategory; label: string }> = [
      { category: 'water', label: 'Water Quality Risk Indication' },
      { category: 'air', label: 'Air Quality Risk Indication' },
      { category: 'soil', label: 'Soil Health Risk Indication' },
    ];

    const assessments: RiskAssessmentRecord[] = categories.map(({ category, label }) => {
      const catMeasurements = measurements.filter(
        (m) => m.domain === category && m.value !== null && m.origin !== 'UNAVAILABLE',
      );
      const catAlerts = alerts.filter(
        (a) => a.status !== 'RESOLVED' && inferCategory(`${a.conditionType} ${a.title}`) === category,
      );
      const catAnomalies = anomalies.filter(
        (e) => inferCategory(`${e.parameter ?? ''} ${e.title ?? ''}`) === category,
      );

      const hasData = catMeasurements.length > 0 || catAlerts.length > 0 || catAnomalies.length > 0;
      const hasHigh =
        catAlerts.some((a) => a.severity === 'HIGH') ||
        catAnomalies.some((e) => (e.severity ?? '').toUpperCase() === 'HIGH' || (e.severity ?? '').toUpperCase() === 'CRITICAL');
      const hasWarn =
        catAlerts.some((a) => a.severity === 'WARNING') ||
        catAnomalies.length > 0;

      const level: RiskLevel = !hasData
        ? 'INSUFFICIENT_DATA'
        : hasHigh
          ? 'HIGH'
          : hasWarn
            ? 'MODERATE'
            : 'LOW';

      const confidence: Confidence = !hasData
        ? 'NOT_ASSESSED'
        : catMeasurements.length >= 4
          ? 'MEDIUM'
          : 'LOW';

      const latestLocation = catMeasurements.find((m) => m.location)?.location;
      const latestTs = catMeasurements[0]?.observedAt ?? nowIso;

      return {
        id: `live-risk-${category}`,
        category,
        title: label,
        level,
        confidence,
        confidenceReason: hasData
          ? `Derived from ${catMeasurements.length} live reading(s), ${catAlerts.length} open alert(s), and ${catAnomalies.length} anomaly event(s).`
          : `No live ${category} sensor readings or official external observations are currently ingested for this session.`,
        indicators: catMeasurements.slice(0, 5).map((m) => ({
          parameter: m.parameter,
          latestValue: m.value,
          unit: m.unit,
          origin: m.origin,
          quality: m.quality,
          referenceRange: m.referenceRangeLabel ?? null,
          contribution:
            catAlerts.some((a) => a.conditionType.toLowerCase().includes(m.parameter.toLowerCase()))
              ? 'RAISES'
              : 'NEUTRAL',
          observedAt: m.observedAt,
          isDemo: false,
          isSimulated: m.isSimulated,
        })),
        inputsAvailable: hasData
          ? Array.from(new Set(catMeasurements.map((m) => m.parameter))).slice(0, 6)
          : [],
        inputsUnavailable: hasData
          ? catMeasurements.length < 3
            ? ['Long-term calibrated baseline']
            : []
          : [`Live ${category} telemetry`, 'Historical calibrated baseline'],
        actions: hasHigh
          ? ['Inspect open alerts and verify sensor calibration.', 'Review affected site details in the Risk Analyzer.']
          : hasData
            ? ['Continue monitoring incoming official and device feeds.']
            : [`Connect a ${category} sensor or official provider feed to generate analytical risk indications.`],
        modelName: 'EcoSphere Live Threshold & Evidence Aggregator',
        modelVersion: '1.0',
        limitations:
          'Analytical indication strictly derived from live recorded feeds and open alerts. Not a certified medical, legal, or emergency advisory.',
        generatedAt: nowIso,
        observedAt: latestTs,
        origin: hasData ? 'CALCULATED' : 'UNAVAILABLE',
        sourceName: hasData ? 'Live Feeds, Alerts & Anomaly Engine' : null,
        location: latestLocation,
        isDemo: false,
        isSimulated: false,
        quality: hasData ? 'GOOD' : 'MISSING',
        unavailableReason: hasData
          ? undefined
          : `Waiting for live ${category} measurements or external provider readings.`,
      };
    });

    const filtered = options?.category ? assessments.filter((a) => a.category === options.category) : assessments;
    return filterBaseRecords(filtered, options);
  }

  async getForecasts(options?: RepositoryQueryOptions): Promise<ForecastSeriesRecord[]> {
    const raw = await this.fetchRawForecasts();
    if (!raw || !Array.isArray(raw.forecasts) || raw.forecasts.length === 0) {
      return [];
    }

    const siteName = raw.location?.siteName || 'Live Basin';
    const areaCode = slugAreaCode(siteName);
    const mapped: ForecastSeriesRecord[] = raw.forecasts.map((fc) => {
      const points: ForecastPoint[] = [];
      for (const h of fc.history ?? []) {
        points.push({
          timestamp: safeIso(h.timestamp),
          observed: safeFinite(h.value),
          predicted: null,
          quality: h.value === null ? 'MISSING' : 'GOOD',
        });
      }
      for (const s of fc.steps ?? []) {
        points.push({
          timestamp: safeIso(s.timestamp),
          observed: null,
          predicted: safeFinite(s.predicted),
          lower80: safeFinite(s.lower80),
          upper80: safeFinite(s.upper80),
          lower95: safeFinite(s.lower95),
          upper95: safeFinite(s.upper95),
          quality: 'NOT_ASSESSED',
        });
      }
      const lastTs = points[points.length - 1]?.timestamp ?? safeIso(raw.generatedAt);
      return {
        id: fc.seriesId,
        indicator: fc.label || fc.parameter,
        parameter: fc.parameter,
        unit: fc.unit || '',
        horizon: raw.horizon ?? '24h',
        points,
        modelName: fc.modelName || raw.engine || 'HOLT_DAMPED_CONFORMAL_V1',
        modelVersion: '1.0',
        limitations: `Live analytical forecast generated from ${fc.attribution || 'official external feed'}. Conformal bands represent uncertainty, not guarantees.`,
        origin: 'INFERRED',
        sourceName: fc.attribution || 'Live Forecast Engine',
        observedAt: lastTs,
        location: {
          lat: raw.location?.lat ?? 0,
          lng: raw.location?.lng ?? 0,
          precisionM: 1000,
          label: siteName,
          isApproximate: true,
          areaCode,
        },
        isDemo: false,
        isSimulated: false,
        quality: 'GOOD',
        confidence: 'MEDIUM',
        confidenceReason: `Computed by ${fc.modelName || raw.engine || 'forecast engine'} from live historical samples.`,
      };
    });

    return filterBaseRecords(mapped, options);
  }

  async getCommunityReports(options?: RepositoryQueryOptions): Promise<CommunityReportRecord[]> {
    const rawReports = await this.fetchRawReports();
    const mapped: CommunityReportRecord[] = rawReports.map((r) => {
      const cat = inferCategory(r.category);
      const label = r.location?.label || 'Reported Area';
      return {
        id: r.id,
        title: r.title || 'Community Report',
        category: cat,
        description: r.description || '',
        status: (r.status?.toUpperCase() as CommunityReportRecord['status']) || 'SUBMITTED',
        ownerDisplay: r.ownerDisplay || 'Community Member',
        publicPrecisionM: r.location?.precisionM || 500,
        evidence: Array.isArray(r.evidence)
          ? r.evidence.map((e, idx) => ({
              id: e.id || `${r.id}-ev-${idx}`,
              fileName: e.fileName || 'evidence',
              mimeType: e.mimeType || 'application/octet-stream',
              sizeBytes: e.sizeBytes || 0,
              uploadState: 'COMPLETE' as const,
            }))
          : [],
        history: [],
        origin: 'COMMUNITY_REPORTED',
        sourceName: r.ownerDisplay || 'Community Report',
        observedAt: safeIso(r.observedAt ?? r.createdAt),
        updatedAt: r.updatedAt ? safeIso(r.updatedAt) : undefined,
        location:
          typeof r.location?.lat === 'number' && typeof r.location?.lng === 'number'
            ? {
                lat: r.location.lat,
                lng: r.location.lng,
                precisionM: r.location.precisionM || 500,
                label,
                isApproximate: true,
                areaCode: r.location.areaCode || slugAreaCode(label),
              }
            : undefined,
        isDemo: false,
        isSimulated: false,
        quality: 'NOT_ASSESSED',
        reviewState: mapReviewState(r.reviewState ?? r.status),
      };
    });
    const filtered = options?.category ? mapped.filter((r) => r.category === options.category) : mapped;
    return filterBaseRecords(filtered, options);
  }

  async getVerificationRecords(options?: RepositoryQueryOptions): Promise<VerificationRecord[]> {
    const rawCases = await this.fetchRawVerifications();
    const mapped: VerificationRecord[] = rawCases.map((c, idx) => ({
      id: c.id || c.reportId || `ver-${idx}`,
      targetType: 'report',
      targetId: c.targetId || c.reportId || `target-${idx}`,
      targetTitle: c.targetTitle || c.title || 'Submitted Report',
      decision: mapReviewState(c.decision ?? c.reviewState ?? c.status),
      reason: c.reason,
      checklist: [],
      reviewerRole: 'reviewer',
      decidedAt: safeIso(c.decidedAt ?? c.updatedAt ?? c.createdAt),
      origin: 'COMMUNITY_REPORTED',
      sourceName: 'Verification Queue',
      observedAt: safeIso(c.decidedAt ?? c.updatedAt ?? c.createdAt),
      isDemo: false,
      isSimulated: false,
      quality: 'NOT_ASSESSED',
    }));
    return filterBaseRecords(mapped, options);
  }

  async getTrees(options?: RepositoryQueryOptions): Promise<TreeRecord[]> {
    const rawTrees = await this.fetchRawTrees();
    const mapped: TreeRecord[] = rawTrees.map((t) => {
      const label = t.location?.label || 'Tree Registry Site';
      return {
        id: t.id,
        treeCode: t.treeCode || t.id,
        speciesCommon: t.speciesCommon,
        speciesScientific: t.speciesScientific,
        idCertainty: t.speciesCommon ? 'PROBABLE' : 'UNKNOWN',
        plantedOn: t.plantedOn,
        condition: ((t.condition?.toUpperCase() as TreeCondition) || 'HEALTHY_LOOKING'),
        heightM: safeFinite(t.heightM),
        diameterCm: safeFinite(t.diameterCm),
        maintenance: [],
        origin: 'COMMUNITY_REPORTED',
        sourceName: 'Tree Registry',
        observedAt: safeIso(t.updatedAt ?? t.createdAt ?? t.plantedOn),
        location:
          typeof t.location?.lat === 'number' && typeof t.location?.lng === 'number'
            ? {
                lat: t.location.lat,
                lng: t.location.lng,
                precisionM: t.location.precisionM || 250,
                label,
                isApproximate: true,
                areaCode: t.location.areaCode || slugAreaCode(label),
              }
            : undefined,
        isDemo: false,
        isSimulated: false,
        quality: 'GOOD',
      };
    });
    return filterBaseRecords(mapped, options);
  }

  async getInterventions(options?: RepositoryQueryOptions): Promise<InterventionRecord[]> {
    const raw = await this.fetchRawInterventions();
    const mapped: InterventionRecord[] = raw.map((it) => {
      const cat = inferCategory(it.category);
      const label = it.location?.label || 'Intervention Site';
      return {
        id: it.id,
        title: it.title || 'Environmental Intervention',
        category: cat,
        problem: it.problem || it.summary || '',
        action: it.action || it.summary || '',
        linkedEvidence: [],
        leadDisplay: it.leadDisplay || 'Project Team',
        participantsCount: typeof it.participantsCount === 'number' ? it.participantsCount : 0,
        resources: [],
        start: safeIso(it.start ?? it.startDate ?? it.createdAt),
        end: safeIso(it.end ?? it.endDate ?? it.updatedAt ?? it.createdAt),
        milestones: Array.isArray(it.milestones)
          ? it.milestones.map((m, idx) => ({
              id: m.id || `${it.id}-ms-${idx}`,
              title: m.title || 'Milestone',
              dueDate: safeIso(m.dueDate),
              ownerDisplay: m.ownerDisplay || 'Team',
              completed: Boolean(m.completed),
            }))
          : [],
        stage: mapInterventionStage(it.stage),
        verificationState: mapInterventionVerification(it.verificationState),
        indicators: Array.isArray(it.indicators)
          ? it.indicators.map((ind) => ({
              name: ind.name || 'Indicator',
              unit: ind.unit || '',
              method: ind.method || 'Recorded',
              before: safeFinite(ind.before),
              after: safeFinite(ind.after),
              origin: 'MEASURED' as const,
              isDemo: false,
              isSimulated: false,
            }))
          : [],
        origin: 'COMMUNITY_REPORTED',
        sourceName: it.leadDisplay || 'Intervention Tracker',
        observedAt: safeIso(it.updatedAt ?? it.createdAt),
        location:
          typeof it.location?.lat === 'number' && typeof it.location?.lng === 'number'
            ? {
                lat: it.location.lat,
                lng: it.location.lng,
                precisionM: it.location.precisionM || 500,
                label,
                isApproximate: true,
                areaCode: it.location.areaCode || slugAreaCode(label),
              }
            : undefined,
        isDemo: false,
        isSimulated: false,
        quality: 'GOOD',
      };
    });
    const filtered = options?.category ? mapped.filter((i) => i.category === options.category) : mapped;
    return filterBaseRecords(filtered, options);
  }

  async getImpactRecords(_options?: RepositoryQueryOptions): Promise<ImpactRecord[]> {
    return [];
  }

  async getImageryScenes(_options?: RepositoryQueryOptions): Promise<ImagerySceneRecord[]> {
    return [];
  }

  async getResearchItems(options?: RepositoryQueryOptions): Promise<ResearchItemRecord[]> {
    const items = await this.fetchRawResearchItems();
    return filterBaseRecords(items, options);
  }

  async getResearchItemById(id: string, options?: RepositoryQueryOptions): Promise<ResearchItemRecord | null> {
    const items = await this.getResearchItems(options);
    return items.find((i) => i.id === id) ?? null;
  }

  async getResearcherProfiles(options?: RepositoryQueryOptions): Promise<ResearcherProfileRecord[]> {
    if (options?.forceEmpty) return [];
    return this.fetchRawResearchers();
  }

  async getResearcherProfileById(
    id: string,
    options?: RepositoryQueryOptions,
  ): Promise<ResearcherProfileRecord | null> {
    const profiles = await this.getResearcherProfiles(options);
    return profiles.find((p) => p.id === id) ?? null;
  }

  async getNotifications(options?: RepositoryQueryOptions): Promise<NotificationRecord[]> {
    if (options?.forceEmpty) return [];
    const raw = await this.fetchRawNotifications();
    return raw.map((n) => ({
      id: n.id,
      type: (n.type as NotificationRecord['type']) || 'system',
      title: n.title || 'Notification',
      summary: n.summary || n.message || '',
      link: n.link || '/app',
      createdAt: safeIso(n.createdAt),
      readAt: n.readAt ? safeIso(n.readAt) : undefined,
      isDemo: false,
    }));
  }

  async getMapFeatures(options?: RepositoryQueryOptions): Promise<MapFeatureMarker[]> {
    if (options?.forceEmpty) return [];
    const [spatialFeatures, providers, stations] = await Promise.all([
      this.fetchRawSpatialFeatures(),
      this.fetchProviders(),
      this.getStations(),
    ]);

    const markers: MapFeatureMarker[] = [];
    const seen = new Set<string>();

    for (const f of spatialFeatures) {
      if (typeof f.lat !== 'number' || typeof f.lng !== 'number') continue;
      if (seen.has(f.id)) continue;
      seen.add(f.id);
      const layerRaw = (f.layer ?? f.domain ?? 'reports').toLowerCase();
      const layer: MapFeatureMarker['layer'] =
        layerRaw === 'water' ||
        layerRaw === 'air' ||
        layerRaw === 'soil' ||
        layerRaw === 'stations' ||
        layerRaw === 'trees' ||
        layerRaw === 'interventions' ||
        layerRaw === 'satellite'
          ? layerRaw
          : 'reports';
      const label = f.label || f.title || 'Monitored Point';
      markers.push({
        id: f.id,
        layer,
        title: f.title || label,
        subtitle: f.sourceType ? f.sourceType.replace(/_/g, ' ') : undefined,
        location: {
          lat: f.lat,
          lng: f.lng,
          precisionM: 500,
          label,
          isApproximate: true,
          areaCode: slugAreaCode(label),
        },
        origin: mapOrigin(f.origin ?? 'COMMUNITY_REPORTED'),
        quality: mapQuality(f.quality),
        isDemo: false,
        isSimulated: Boolean(f.isSimulated),
        observedAt: safeIso(f.observedAt),
        sourceName: f.sourceType || 'Spatial Layer',
        linkedRoute: '/app/map',
      });
    }

    for (const s of stations) {
      if (!s.location) continue;
      const id = `live-st-${s.id}`;
      if (seen.has(id)) continue;
      seen.add(id);
      markers.push({
        id,
        layer: 'stations',
        title: s.name,
        subtitle: `${s.domain.toUpperCase()} · ${s.sourceName ?? 'Live Feed'}`,
        location: s.location,
        origin: s.origin,
        quality: s.quality,
        stationStatus: s.status,
        deviceMode: s.mode,
        isDemo: false,
        isSimulated: s.isSimulated,
        observedAt: s.observedAt,
        sourceName: s.sourceName,
        linkedRoute: `/app/monitoring/${s.domain}`,
      });
    }

    for (const prov of providers) {
      if (prov.status !== 'LIVE_CONNECTED' || !Array.isArray(prov.readings)) continue;
      for (const r of prov.readings.slice(0, 6)) {
        if (typeof r.lat !== 'number' || typeof r.lng !== 'number') continue;
        const id = `live-prov-${r.id}`;
        if (seen.has(id)) continue;
        seen.add(id);
        const domain = inferDomainFromParameterOrCategory(`${prov.providerId} ${r.parameter}`);
        const label = r.siteName || prov.providerName;
        markers.push({
          id,
          layer: domain,
          title: `${r.parameter} (${r.siteName})`,
          subtitle: prov.providerName,
          location: {
            lat: r.lat,
            lng: r.lng,
            precisionM: 500,
            label,
            isApproximate: true,
            areaCode: slugAreaCode(label),
          },
          origin: 'IMPORTED',
          quality: mapQuality(r.validationStatus),
          isDemo: false,
          isSimulated: false,
          observedAt: safeIso(r.observedAt, prov.fetchedAt),
          sourceName: prov.providerName,
          latestMetric: {
            parameter: r.parameter,
            value: safeFinite(r.value),
            unit: r.unit,
          },
          linkedRoute: `/app/monitoring/${domain}`,
        });
      }
    }

    return markers.filter((m) => {
      if (options?.includeSimulated === false && m.isSimulated) return false;
      if (options?.areaCode && m.location.areaCode !== options.areaCode) return false;
      if (options?.origin && m.origin !== options.origin) return false;
      return true;
    });
  }
}

export const defaultApiRepository: EcoSphereRepository = new ApiEcoSphereRepository();
