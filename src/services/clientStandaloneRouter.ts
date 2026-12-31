/**
 * EcoSphere AI — Client-Side Standalone API Router
 *
 * Powers every /api/v1/* endpoint directly in the browser when deployed on static hosts
 * (such as Netlify, Vercel, GitHub Pages) or when the Node.js Express backend is unreachable.
 *
 * IMPORTANT:
 * - Demo mode defaults to FALSE on first visit so /sign-up and /sign-in remain accessible.
 *   Entering demo mode via POST /api/v1/demo/session activates it in sessionStorage; exiting
 *   via POST /api/v1/demo/exit or DELETE /api/v1/demo/session clears it.
 * - Every response matches the exact TypeScript DTO contracts consumed by the UI components.
 */

import type { Role } from '../app/roles';
import type {
  EnvironmentalAlertDto,
  EnvironmentalDeviceDto,
  ExternalProviderResultDto,
  FleetSummaryCountsDto,
  MonitoringStationDto,
  MqttWorkerStatusDto,
  StoredMeasurementDto,
} from '../features/monitoring/monitoringTypes';
import type { ProbabilisticForecastResult } from '../features/intelligence/forecastEngine';
import type {
  BudgetLevel,
  PeopleAvailable,
  RecommendationExplanation,
  RecommendationRecordServer,
  RecommendationRequestRecord,
  RecommendationStatus,
  ResourceEstimate,
  Timeframe,
} from '../server/recommendations/recommendationTypes';
import type {
  CollectionStatus,
  WasteCategory,
  WasteClassificationResult,
  WasteGuidanceRecord,
  WasteInsightsSummary,
  WasteReductionLogRecord,
  WasteCollectionRequestRecord,
} from '../server/waste/wasteTypes';
import type { F16InterventionSummary } from '../server/interventions/interventionTypes';
import type {
  ResearchFacetsSummary,
  ResearchItemRecordServer,
  ResearcherProfileRecordServer,
  UserSavedItemRecord,
  UserSavedSearchRecord,
} from '../server/research/researchTypes';

export function isStandaloneHost(): boolean {
  if (typeof window === 'undefined') return false;
  const host = window.location.hostname.toLowerCase();
  return (
    host.includes('netlify.app') ||
    host.includes('vercel.app') ||
    host.includes('pages.dev') ||
    host.includes('workers.dev') ||
    host.includes('github.io') ||
    host.includes('web.app') ||
    host.includes('firebaseapp.com') ||
    window.location.protocol === 'file:'
  );
}

const STORAGE_PREFIX = 'ecosphere_standalone_state_v2_';
const DEMO_SESSION_KEY = 'ecosphere_standalone_demo_active_v1';

function getPersisted<T>(key: string, defaultValue: T): T {
  if (typeof window === 'undefined') return defaultValue;
  try {
    const raw = window.localStorage.getItem(STORAGE_PREFIX + key);
    return raw ? (JSON.parse(raw) as T) : defaultValue;
  } catch {
    return defaultValue;
  }
}

function setPersisted<T>(key: string, value: T): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_PREFIX + key, JSON.stringify(value));
  } catch {
    // ignore quota errors
  }
}

function isStandaloneDemoSessionActive(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.sessionStorage.getItem(DEMO_SESSION_KEY) === 'true';
  } catch {
    return false;
  }
}

function setStandaloneDemoSessionActive(active: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    if (active) {
      window.sessionStorage.setItem(DEMO_SESSION_KEY, 'true');
    } else {
      window.sessionStorage.removeItem(DEMO_SESSION_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

const isoAgo = (minutesAgo: number) => new Date(Date.now() - minutesAgo * 60_000).toISOString();
const dayAgo = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();

// --------------------------------------------------------------------------
// 1. Standalone Identity (exact ShowcaseIdentity shape)
// --------------------------------------------------------------------------
export const STANDALONE_USER = {
  uid: 'demo-showcase-researcher',
  email: 'showcase-researcher@demo.ecosphere.invalid',
  displayName: 'EcoSphere Showcase Researcher',
  accountBadge: 'DEMO ACCOUNT' as const,
  organizationName: 'EcoSphere Demonstration Research Institute',
  organizationId: 'org-demo-institute',
  areaOfInterest: 'Sample Creek Basin & Regional Restoration Sites',
  bio: 'Unified showcase researcher account demonstrating end-to-end environmental monitoring, verification, modeling, collaboration, and deployment planning inside an isolated browser sandbox.',
  roles: ['member', 'researcher', 'reviewer', 'admin'] as ['member', 'researcher', 'reviewer', 'admin'],
  emailVerified: true,
};

// --------------------------------------------------------------------------
// 2. Monitoring Fleet, Stations, Measurements, Providers & Alerts
// --------------------------------------------------------------------------
function buildStations(): MonitoringStationDto[] {
  return [
    {
      id: 'DEMO_SITE_001',
      name: 'Sample Creek Basin — Lower Weir',
      code: 'SCB-001',
      region: 'Sample Creek Basin',
      lat: 23.882,
      lng: 90.354,
      precisionM: 15,
      privacyMode: 'public_approximate',
      organization: STANDALONE_USER.organizationName,
      description: 'Primary surface water quality weir monitoring turbidity, dissolved oxygen, pH, and temperature.',
      status: 'ACTIVE',
      createdByUid: STANDALONE_USER.uid,
      deviceCount: 1,
      createdAt: dayAgo(45),
      updatedAt: isoAgo(12),
    },
    {
      id: 'DEMO_SITE_003',
      name: 'Urban Drainage Sample Corridor',
      code: 'UDC-003',
      region: 'Dhaka Tongi-Uttara Corridor',
      lat: 23.875,
      lng: 90.398,
      precisionM: 25,
      privacyMode: 'public_approximate',
      organization: STANDALONE_USER.organizationName,
      description: 'Arterial atmospheric monitoring node tracking PM2.5, NO2, ozone, and ambient temperature.',
      status: 'ACTIVE',
      createdByUid: STANDALONE_USER.uid,
      deviceCount: 1,
      createdAt: dayAgo(38),
      updatedAt: isoAgo(15),
    },
    {
      id: 'DEMO_SITE_002',
      name: 'Ridge Sample Restoration Terrace',
      code: 'RST-002',
      region: 'Ridge Sample Plot',
      lat: 23.891,
      lng: 90.412,
      precisionM: 30,
      privacyMode: 'public_approximate',
      organization: STANDALONE_USER.organizationName,
      description: 'Upland terrace soil regeneration plot equipped with moisture, pH, and temperature probes.',
      status: 'ACTIVE',
      createdByUid: STANDALONE_USER.uid,
      deviceCount: 1,
      createdAt: dayAgo(60),
      updatedAt: isoAgo(22),
    },
  ];
}

function buildDevices(): EnvironmentalDeviceDto[] {
  return [
    {
      deviceId: 'DEMO_DEV_CREEK_WQ',
      deviceName: 'Sample Creek Multiprobe Weir (Demo)',
      deviceType: 'Multiprobe Water Quality Sonde',
      manufacturer: 'EcoDemo HydroSense',
      model: 'HS-400D',
      ownerUid: STANDALONE_USER.uid,
      ownerDisplay: STANDALONE_USER.displayName,
      deploymentOrganization: STANDALONE_USER.organizationName,
      category: 'water',
      mode: 'SIMULATED',
      stationId: 'DEMO_SITE_001',
      stationName: 'Sample Creek Basin — Lower Weir',
      location: {
        lat: 23.882,
        lng: 90.354,
        precisionM: 25,
        label: 'Sample Creek Basin — Lower Weir (DEMO)',
        isApproximate: false,
      },
      privacyMode: 'public_approximate',
      installedAt: dayAgo(30),
      operationalStatus: 'ONLINE',
      lastCommunicationAt: isoAgo(12),
      firmwareVersion: '2.4.1-demo',
      batteryPct: 92,
      signalRssiDbm: -71,
      supportedMeasurements: [
        { measurementType: 'dissolved_oxygen', unit: 'mg/L', minValid: 0, maxValid: 20, alertLowThreshold: 5 },
        { measurementType: 'turbidity', unit: 'NTU', minValid: 0, maxValid: 400, alertHighThreshold: 35 },
        { measurementType: 'ph', unit: 'pH', minValid: 2, maxValid: 12 },
        { measurementType: 'temperature', unit: '°C', minValid: -5, maxValid: 50 },
      ],
      calibrationStatus: 'VALIDATED',
      activeCalibrationId: 'CAL-DEMO-CREEK-01',
      dataQualityStatus: 'VALIDATED',
      protocol: 'HTTPS_REST',
      topicPattern: null,
      credentialReference: 'demo-sim-cred-001',
      expectedIntervalS: 3600,
      createdAt: dayAgo(30),
      updatedAt: isoAgo(12),
    },
    {
      deviceId: 'DEMO_AIR_URBAN_01',
      deviceName: 'Urban Drainage Corridor Air Node (Demo)',
      deviceType: 'Optical Particulate & Gas Monitor',
      manufacturer: 'EcoDemo AeroGrid',
      model: 'AG-210D',
      ownerUid: STANDALONE_USER.uid,
      ownerDisplay: STANDALONE_USER.displayName,
      deploymentOrganization: STANDALONE_USER.organizationName,
      category: 'air',
      mode: 'SIMULATED',
      stationId: 'DEMO_SITE_003',
      stationName: 'Urban Drainage Sample Corridor',
      location: {
        lat: 23.875,
        lng: 90.398,
        precisionM: 40,
        label: 'Urban Drainage Sample Corridor (DEMO)',
        isApproximate: false,
      },
      privacyMode: 'public_approximate',
      installedAt: dayAgo(25),
      operationalStatus: 'ONLINE',
      lastCommunicationAt: isoAgo(15),
      firmwareVersion: '1.9.0-demo',
      batteryPct: 86,
      signalRssiDbm: -68,
      supportedMeasurements: [
        { measurementType: 'pm25', unit: 'ug/m3', minValid: 0, maxValid: 500, alertHighThreshold: 35 },
        { measurementType: 'no2', unit: 'ppb', minValid: 0, maxValid: 400 },
        { measurementType: 'temperature', unit: '°C', minValid: -20, maxValid: 55 },
      ],
      calibrationStatus: 'VALIDATED',
      activeCalibrationId: 'CAL-DEMO-URBAN-01',
      dataQualityStatus: 'VALIDATED',
      protocol: 'HTTPS_REST',
      topicPattern: null,
      credentialReference: 'demo-sim-cred-002',
      expectedIntervalS: 3600,
      createdAt: dayAgo(25),
      updatedAt: isoAgo(15),
    },
    {
      deviceId: 'DEMO_DEV_RIDGE_MAN',
      deviceName: 'Ridge Sample Plot FDR Soil Array (Demo)',
      deviceType: 'FDR Soil Probe',
      manufacturer: 'EcoDemo TerraSense',
      model: 'TS-300',
      ownerUid: STANDALONE_USER.uid,
      ownerDisplay: STANDALONE_USER.displayName,
      deploymentOrganization: STANDALONE_USER.organizationName,
      category: 'soil',
      mode: 'SIMULATED',
      stationId: 'DEMO_SITE_002',
      stationName: 'Ridge Sample Restoration Terrace',
      location: {
        lat: 23.891,
        lng: 90.412,
        precisionM: 20,
        label: 'Ridge Sample Restoration Terrace (DEMO)',
        isApproximate: false,
      },
      privacyMode: 'public_approximate',
      installedAt: dayAgo(40),
      operationalStatus: 'SIMULATING',
      lastCommunicationAt: isoAgo(22),
      firmwareVersion: '3.1.2-demo',
      batteryPct: 95,
      signalRssiDbm: -74,
      supportedMeasurements: [
        { measurementType: 'soil_moisture', unit: '%', minValid: 0, maxValid: 100 },
        { measurementType: 'soil_temperature', unit: '°C', minValid: -10, maxValid: 60 },
        { measurementType: 'soil_ph', unit: 'pH', minValid: 3, maxValid: 10 },
      ],
      calibrationStatus: 'VALIDATED',
      activeCalibrationId: 'CAL-DEMO-RIDGE-01',
      dataQualityStatus: 'VALIDATED',
      protocol: 'HTTPS_REST',
      topicPattern: null,
      credentialReference: 'demo-sim-cred-003',
      expectedIntervalS: 7200,
      createdAt: dayAgo(40),
      updatedAt: isoAgo(22),
    },
  ];
}

function buildMeasurements(): StoredMeasurementDto[] {
  const rows: StoredMeasurementDto[] = [];
  for (let i = 0; i < 18; i++) {
    const ts = isoAgo((18 - i) * 60);
    rows.push({
      id: `meas-wq-turb-${i}`,
      deviceId: 'DEMO_DEV_CREEK_WQ',
      measurementId: `M-WQ-T-${i}`,
      ownerUid: STANDALONE_USER.uid,
      measuredAt: ts,
      receivedAt: ts,
      measurementType: 'turbidity',
      rawValue: +(13.5 + Math.sin(i / 3) * 4.2 + (i === 15 ? 19.8 : 0)).toFixed(2),
      unit: 'NTU',
      calibrationStatus: 'VALIDATED',
      calibrationReference: 'CAL-DEMO-CREEK-01',
      validationStatus: i === 15 ? 'SUSPECT' : 'VALIDATED',
      qualityFlags: i === 15 ? ['SPIKE_CANDIDATE'] : ['GOOD'],
      dataOrigin: 'SIMULATED_DATA',
      sensorMetadata: { firmware: '2.4.1-demo', mode: 'SIMULATED' },
      geographicReference: { lat: 23.882, lng: 90.354, label: 'Sample Creek Basin — Lower Weir' },
      validationNotes: i === 15 ? ['Stormwater turbidity pulse flagged for review.'] : [],
    });
    rows.push({
      id: `meas-wq-do-${i}`,
      deviceId: 'DEMO_DEV_CREEK_WQ',
      measurementId: `M-WQ-DO-${i}`,
      ownerUid: STANDALONE_USER.uid,
      measuredAt: ts,
      receivedAt: ts,
      measurementType: 'dissolved_oxygen',
      rawValue: +(7.6 + Math.cos(i / 4) * 0.6).toFixed(2),
      unit: 'mg/L',
      calibrationStatus: 'VALIDATED',
      calibrationReference: 'CAL-DEMO-CREEK-01',
      validationStatus: 'VALIDATED',
      qualityFlags: ['GOOD'],
      dataOrigin: 'SIMULATED_DATA',
      sensorMetadata: { firmware: '2.4.1-demo', mode: 'SIMULATED' },
      geographicReference: { lat: 23.882, lng: 90.354, label: 'Sample Creek Basin — Lower Weir' },
      validationNotes: [],
    });
    rows.push({
      id: `meas-air-pm25-${i}`,
      deviceId: 'DEMO_AIR_URBAN_01',
      measurementId: `M-AIR-PM25-${i}`,
      ownerUid: STANDALONE_USER.uid,
      measuredAt: ts,
      receivedAt: ts,
      measurementType: 'pm25',
      rawValue: +(18.2 + Math.sin(i / 3.5) * 6.4 + (i === 14 ? 14.5 : 0)).toFixed(1),
      unit: 'ug/m3',
      calibrationStatus: 'VALIDATED',
      calibrationReference: 'CAL-DEMO-URBAN-01',
      validationStatus: 'VALIDATED',
      qualityFlags: ['GOOD'],
      dataOrigin: 'SIMULATED_DATA',
      sensorMetadata: { firmware: '1.9.0-demo', mode: 'SIMULATED' },
      geographicReference: { lat: 23.875, lng: 90.398, label: 'Urban Drainage Sample Corridor' },
      validationNotes: [],
    });
    rows.push({
      id: `meas-soil-moist-${i}`,
      deviceId: 'DEMO_DEV_RIDGE_MAN',
      measurementId: `M-SOIL-SM-${i}`,
      ownerUid: STANDALONE_USER.uid,
      measuredAt: ts,
      receivedAt: ts,
      measurementType: 'soil_moisture',
      rawValue: +(27.4 + Math.cos(i / 5) * 2.1).toFixed(1),
      unit: '%',
      calibrationStatus: 'VALIDATED',
      calibrationReference: 'CAL-DEMO-RIDGE-01',
      validationStatus: 'VALIDATED',
      qualityFlags: ['GOOD'],
      dataOrigin: 'SIMULATED_DATA',
      sensorMetadata: { firmware: '3.1.2-demo', mode: 'SIMULATED' },
      geographicReference: { lat: 23.891, lng: 90.412, label: 'Ridge Sample Restoration Terrace' },
      validationNotes: [],
    });
  }
  return rows.sort((a, b) => Date.parse(b.measuredAt) - Date.parse(a.measuredAt));
}

function buildProviders(): ExternalProviderResultDto[] {
  const now = new Date().toISOString();
  return [
    {
      providerId: 'usgs-nwis',
      providerName: 'USGS Water Services (NWIS Preview)',
      status: 'LIVE_CONNECTED',
      message: 'Standalone preview snapshot for hydrology & surface water quality indicators.',
      attribution: 'U.S. Geological Survey / EcoSphere Standalone Snapshot',
      fetchedAt: now,
      readings: [
        {
          id: 'usgs-r-1',
          providerId: 'usgs-nwis',
          providerName: 'USGS Water Services',
          attribution: 'USGS NWIS Snapshot',
          dataOrigin: 'OFFICIAL_EXTERNAL_DATA',
          siteId: 'DEMO_SITE_001',
          siteName: 'Sample Creek Basin — Lower Weir',
          lat: 23.882,
          lng: 90.354,
          parameter: 'streamflow',
          value: 44.8,
          unit: 'cfs',
          observedAt: isoAgo(15),
          fetchedAt: now,
          validationStatus: 'VALIDATED',
        },
        {
          id: 'usgs-r-2',
          providerId: 'usgs-nwis',
          providerName: 'USGS Water Services',
          attribution: 'USGS NWIS Snapshot',
          dataOrigin: 'OFFICIAL_EXTERNAL_DATA',
          siteId: 'DEMO_SITE_001',
          siteName: 'Sample Creek Basin — Lower Weir',
          lat: 23.882,
          lng: 90.354,
          parameter: 'turbidity',
          value: 12.4,
          unit: 'NTU',
          observedAt: isoAgo(15),
          fetchedAt: now,
          validationStatus: 'VALIDATED',
        },
        {
          id: 'usgs-r-3',
          providerId: 'usgs-nwis',
          providerName: 'USGS Water Services',
          attribution: 'USGS NWIS Snapshot',
          dataOrigin: 'OFFICIAL_EXTERNAL_DATA',
          siteId: 'DEMO_SITE_001',
          siteName: 'Sample Creek Basin — Lower Weir',
          lat: 23.882,
          lng: 90.354,
          parameter: 'dissolved_oxygen',
          value: 7.8,
          unit: 'mg/L',
          observedAt: isoAgo(15),
          fetchedAt: now,
          validationStatus: 'VALIDATED',
        },
        {
          id: 'usgs-r-4',
          providerId: 'usgs-nwis',
          providerName: 'USGS Water Services',
          attribution: 'USGS NWIS Snapshot',
          dataOrigin: 'OFFICIAL_EXTERNAL_DATA',
          siteId: 'DEMO_SITE_001',
          siteName: 'Sample Creek Basin — Lower Weir',
          lat: 23.882,
          lng: 90.354,
          parameter: 'ph',
          value: 7.3,
          unit: 'pH',
          observedAt: isoAgo(15),
          fetchedAt: now,
          validationStatus: 'VALIDATED',
        },
      ],
    },
    {
      providerId: 'open-meteo-aq',
      providerName: 'Open-Meteo Air Quality (CAMS)',
      status: 'LIVE_CONNECTED',
      message: 'Standalone atmospheric snapshot matching CAMS hourly particulates & gas parameters.',
      attribution: 'Open-Meteo / Copernicus CAMS Snapshot',
      fetchedAt: now,
      readings: [
        {
          id: 'om-r-1',
          providerId: 'open-meteo-aq',
          providerName: 'Open-Meteo Air Quality',
          attribution: 'Open-Meteo / CAMS',
          dataOrigin: 'OFFICIAL_EXTERNAL_DATA',
          siteId: 'DEMO_SITE_003',
          siteName: 'Urban Drainage Sample Corridor',
          lat: 23.875,
          lng: 90.398,
          parameter: 'pm25',
          value: 16.4,
          unit: 'ug/m3',
          observedAt: isoAgo(18),
          fetchedAt: now,
          validationStatus: 'VALIDATED',
        },
        {
          id: 'om-r-2',
          providerId: 'open-meteo-aq',
          providerName: 'Open-Meteo Air Quality',
          attribution: 'Open-Meteo / CAMS',
          dataOrigin: 'OFFICIAL_EXTERNAL_DATA',
          siteId: 'DEMO_SITE_003',
          siteName: 'Urban Drainage Sample Corridor',
          lat: 23.875,
          lng: 90.398,
          parameter: 'pm10',
          value: 29.8,
          unit: 'ug/m3',
          observedAt: isoAgo(18),
          fetchedAt: now,
          validationStatus: 'VALIDATED',
        },
        {
          id: 'om-r-3',
          providerId: 'open-meteo-aq',
          providerName: 'Open-Meteo Air Quality',
          attribution: 'Open-Meteo / CAMS',
          dataOrigin: 'OFFICIAL_EXTERNAL_DATA',
          siteId: 'DEMO_SITE_003',
          siteName: 'Urban Drainage Sample Corridor',
          lat: 23.875,
          lng: 90.398,
          parameter: 'no2',
          value: 22.1,
          unit: 'ppb',
          observedAt: isoAgo(18),
          fetchedAt: now,
          validationStatus: 'VALIDATED',
        },
      ],
    },
    {
      providerId: 'openaq-v3',
      providerName: 'OpenAQ Global Air Network',
      status: 'LIVE_CONNECTED',
      message: 'Standalone preview readings for regional ground-based air monitors.',
      attribution: 'OpenAQ v3 Snapshot',
      fetchedAt: now,
      readings: [
        {
          id: 'oaq-r-1',
          providerId: 'openaq-v3',
          providerName: 'OpenAQ Global Air Network',
          attribution: 'OpenAQ v3',
          dataOrigin: 'OFFICIAL_EXTERNAL_DATA',
          siteId: 'DEMO_SITE_003',
          siteName: 'Urban Drainage Sample Corridor',
          lat: 23.875,
          lng: 90.398,
          parameter: 'o3',
          value: 34.1,
          unit: 'ppb',
          observedAt: isoAgo(25),
          fetchedAt: now,
          validationStatus: 'VALIDATED',
        },
      ],
    },
  ];
}

function buildAlerts(): EnvironmentalAlertDto[] {
  return [
    {
      id: 'ALT-DEMO-001',
      deviceId: 'DEMO_DEV_CREEK_WQ',
      ownerUid: STANDALONE_USER.uid,
      conditionType: 'THRESHOLD_HIGH',
      severity: 'WARNING',
      status: 'OPEN',
      title: 'Stormwater Turbidity Pulse — Sample Creek Basin',
      summary: 'Turbidity spiked to 38.6 NTU (above 35.0 NTU aquatic habitat threshold) following localized runoff.',
      standardReference: 'EPA 841-B-00-005 / Basin Baseline',
      sourceMeasurementId: 'M-WQ-T-15',
      createdAt: isoAgo(45),
      updatedAt: isoAgo(45),
    },
    {
      id: 'ALT-DEMO-002',
      deviceId: 'DEMO_AIR_URBAN_01',
      ownerUid: STANDALONE_USER.uid,
      conditionType: 'THRESHOLD_HIGH',
      severity: 'WARNING',
      status: 'OPEN',
      title: 'Elevated PM2.5 — Urban Drainage Corridor',
      summary: 'Particulate matter PM2.5 reached 37.4 ug/m3 during arterial traffic peak window.',
      standardReference: 'WHO 24h AQG / National Standard',
      sourceMeasurementId: 'M-AIR-PM25-14',
      createdAt: isoAgo(90),
      updatedAt: isoAgo(90),
    },
  ];
}

// --------------------------------------------------------------------------
// 3. Probabilistic Forecasts (exact ProbabilisticForecastResult shape)
// --------------------------------------------------------------------------
function generateForecastData(lat = 23.8103, lng = 90.4125, horizon: '24h' | '72h' | '7d' = '72h') {
  const stepCount = horizon === '24h' ? 24 : horizon === '7d' ? 42 : 36;
  const stepMinutes = horizon === '7d' ? 240 : horizon === '72h' ? 120 : 60;
  const nowMs = Date.now();

  const buildSeries = (
    seriesId: string,
    label: string,
    parameter: string,
    unit: string,
    baseValue: number,
    amp: number,
    trendSlope: number,
  ): ProbabilisticForecastResult => {
    const history = Array.from({ length: 24 }).map((_, i) => {
      const ts = new Date(nowMs - (24 - i) * stepMinutes * 60_000).toISOString();
      const val = Math.max(
        0,
        +(baseValue + Math.sin(i / 4) * amp + i * (trendSlope * 0.4)).toFixed(2),
      );
      return { timestamp: ts, value: val };
    });

    const lastVal = history[history.length - 1].value;
    const steps = Array.from({ length: stepCount }).map((_, idx) => {
      const step = idx + 1;
      const ts = new Date(nowMs + step * stepMinutes * 60_000).toISOString();
      const point = Math.max(
        0,
        +(lastVal + Math.sin((idx + 24) / 4) * amp * 0.75 + step * trendSlope).toFixed(2),
      );
      const sigma = Math.max(0.4, baseValue * 0.05) * Math.sqrt(1 + idx * 0.12);
      return {
        step,
        timestamp: ts,
        point,
        lower80: Math.max(0, +(point - 1.28 * sigma).toFixed(2)),
        upper80: +(point + 1.28 * sigma).toFixed(2),
        lower95: Math.max(0, +(point - 1.96 * sigma).toFixed(2)),
        upper95: +(point + 1.96 * sigma).toFixed(2),
        referenceModelValue: Math.max(0, +(point + Math.sin(idx / 5) * amp * 0.15).toFixed(2)),
      };
    });

    const values = history.map((h) => h.value);
    const mean = values.reduce((a, b) => a + b, 0) / values.length;
    const endPoint = steps[steps.length - 1].point;
    const deltaPct = lastVal > 0 ? +(((endPoint - lastVal) / lastVal) * 100).toFixed(1) : 0;

    return {
      seriesId,
      label,
      parameter,
      unit,
      origin: 'OFFICIAL_EXTERNAL_DATA',
      attribution: 'Open-Meteo CAMS / EcoSphere Standalone Ensemble',
      modelName: 'Damped Holt Conformal Predictor',
      stepMinutes,
      history,
      steps,
      metrics: {
        sampleCount: history.length,
        latestObserved: lastVal,
        latestObservedAt: history[history.length - 1].timestamp,
        meanObserved: +mean.toFixed(2),
        minObserved: Math.min(...values),
        maxObserved: Math.max(...values),
        rmse: +(baseValue * 0.06).toFixed(2),
        mae: +(baseValue * 0.045).toFixed(2),
        residualSigma: +(baseValue * 0.055).toFixed(2),
        trendDirection: deltaPct > 2 ? 'RISING' : deltaPct < -2 ? 'FALLING' : 'STABLE',
        horizonDeltaPct: deltaPct,
      },
    };
  };

  return {
    ok: true,
    status: 'ACTIVE',
    engine: 'Damped Holt Conformal Predictor (Standalone)',
    minBaselineSamplesRequired: 15,
    location: { lat, lng, siteName: 'Regional Monitoring Basin' },
    horizon,
    generatedAt: new Date().toISOString(),
    providerReachable: true,
    forecasts: [
      buildSeries('cams_pm25', 'Ambient PM2.5 Concentration', 'pm25', 'ug/m3', 24.5, 6.2, 0.08),
      buildSeries('creek_turbidity', 'Sample Creek Turbidity', 'turbidity', 'NTU', 14.2, 3.8, -0.05),
      buildSeries('creek_do', 'Dissolved Oxygen (Lower Weir)', 'dissolved_oxygen', 'mg/L', 7.5, 0.7, 0.01),
    ],
    telemetryReadiness: [
      {
        seriesId: 'creek_turbidity',
        deviceId: 'DEMO_DEV_CREEK_WQ',
        parameter: 'turbidity',
        unit: 'NTU',
        samplesStored: 24,
        forecastReady: true,
        latestUtc: isoAgo(12),
      },
      {
        seriesId: 'creek_do',
        deviceId: 'DEMO_DEV_CREEK_WQ',
        parameter: 'dissolved_oxygen',
        unit: 'mg/L',
        samplesStored: 24,
        forecastReady: true,
        latestUtc: isoAgo(12),
      },
      {
        seriesId: 'cams_pm25',
        deviceId: 'DEMO_AIR_URBAN_01',
        parameter: 'pm25',
        unit: 'ug/m3',
        samplesStored: 24,
        forecastReady: true,
        latestUtc: isoAgo(15),
      },
    ],
  };
}

// --------------------------------------------------------------------------
// 4. Waste Assistant Seeds (exact WasteGuidanceRecord shape)
// --------------------------------------------------------------------------
function buildWasteGuidance(): WasteGuidanceRecord[] {
  const now = new Date().toISOString();
  const defs: Array<[WasteCategory, string, string[], boolean, string | null, string]> = [
    [
      'Organic',
      'Composting & Organic Waste',
      ['Separate food scraps, coffee grounds, and yard trimmings.', 'Remove produce stickers and plastic ties.', 'Drain excess liquids before placing in organics bin.'],
      false,
      null,
      'Accepted in municipal organics / composting stream.',
    ],
    [
      'Paper and cardboard',
      'Clean Paper & Cardboard Recycling',
      ['Flatten corrugated boxes to save bin volume.', 'Keep paper clean and dry.', 'Route oil-soaked pizza cartons to organics or residual waste.'],
      false,
      null,
      'Curbside blue paper recycling stream.',
    ],
    [
      'Plastic',
      'Rigid Plastic Sorting & Rinse',
      ['Rinse PET (#1), HDPE (#2), and PP (#5) containers.', 'Keep flexible multi-layer wrappers out of recycling.', 'Flatten bottles before deposit.'],
      false,
      null,
      'Accepted in clean rigid plastics collection.',
    ],
    [
      'Glass',
      'Glass Bottle & Jar Recovery',
      ['Rinse food jars and beverage bottles.', 'Separate broken window glass or ceramics from bottle recycling.', 'Wrap sharp shards securely before disposal.'],
      false,
      null,
      'Glass recovery bins or curbside sorting.',
    ],
    [
      'Metal',
      'Aluminum & Steel Can Recycling',
      ['Rinse beverage and food tins.', 'Tuck sharp tin lids inside cans before squeezing.', 'Do not crush pressurized aerosol cans.'],
      false,
      null,
      'Infinitely recyclable via municipal metal stream.',
    ],
    [
      'E-waste',
      'Electronic Waste & Batteries',
      ['Tape lithium battery terminals before storage.', 'Back up and wipe personal data from devices.', 'Deliver to certified e-waste recovery drop-off centers.'],
      true,
      'Lithium-ion batteries can ignite if crushed or punctured in regular compaction trucks.',
      'Prohibited in household trash under e-waste recovery regulations.',
    ],
    [
      'Hazardous',
      'Household Hazardous Chemicals',
      ['Keep paints, solvents, and pesticides in original labeled containers.', 'Store upright in a leak-proof secondary tray.', 'Use designated hazardous waste collection events.'],
      true,
      'Do not mix chemicals or pour down storm drains or sinks.',
      'Must be handled by licensed hazardous waste transfer stations.',
    ],
    [
      'Medical or sharps',
      'Medical Waste & Sharps Safety',
      ['Place needles/lancets immediately in an approved rigid sharps container.', 'Do not recap used needles.', 'Seal container and drop off at pharmacy/clinic return site.'],
      true,
      'Do not touch loose sharps with bare hands — biohazard puncture risk.',
      'Regulated bio-medical disposal stream only.',
    ],
    [
      'Construction',
      'Construction & Demolition Debris',
      ['Separate clean masonry/concrete from treated timber.', 'Keep asbestos-suspect materials sealed and call certified inspectors.', 'Schedule licensed bulk debris haulage.'],
      true,
      'Dust masks recommended when handling demolition debris; watch for sharp fasteners.',
      'Direct delivery to C&D recovery facilities.',
    ],
    [
      'Mixed or unknown',
      'Unclassified or Contaminated Waste',
      ['Isolate unknown items in a sealed bag if suspected hazardous.', 'Do not place uncertain materials into clean recycling streams.', 'Consult local municipal guidance before disposal.'],
      false,
      null,
      'Treat as residual waste unless verified recyclable.',
    ],
  ];

  return defs.map(([category, title, handlingSteps, doNotTouchWarning, warningText, localRulesText], idx) => ({
    id: `wg-${idx + 1}`,
    category,
    title,
    handlingSteps,
    doNotTouchWarning,
    warningText,
    localRulesText,
    sourceReference: 'EcoSphere Municipal Sorting Guide v2',
    updatedAt: now,
  }));
}

function buildDefaultWasteCollections(): WasteCollectionRequestRecord[] {
  return [
    {
      id: 'col-demo-001',
      reportId: 'REP-2026-014',
      reporterUid: STANDALONE_USER.uid,
      reporterDisplay: STANDALONE_USER.displayName,
      category: 'Plastic',
      estimatedSize: '4 heavy bags (~45 kg)',
      locationName: 'North Canal Embankment — Sector 4',
      latitude: 23.879,
      longitude: 90.391,
      status: 'Scheduled',
      assignedCollector: 'Dhaka Clean Waterways Crew B',
      scheduledDate: new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10),
      collectedAt: null,
      notes: 'Accumulated plastic bottles and packaging along stormwater outfall.',
      createdAt: dayAgo(2),
      updatedAt: isoAgo(180),
    },
    {
      id: 'col-demo-002',
      reportId: 'REP-2026-009',
      reporterUid: STANDALONE_USER.uid,
      reporterDisplay: STANDALONE_USER.displayName,
      category: 'E-waste',
      estimatedSize: '2 crates (~28 kg)',
      locationName: 'Civic Center Recovery Drop-off',
      latitude: 23.871,
      longitude: 90.402,
      status: 'Collected',
      assignedCollector: 'Certified E-Waste Partners',
      scheduledDate: dayAgo(5).slice(0, 10),
      collectedAt: dayAgo(4),
      notes: 'Assorted batteries, chargers, and obsolete monitors safely transferred.',
      createdAt: dayAgo(8),
      updatedAt: dayAgo(4),
    },
  ];
}

function buildDefaultWasteLogs(): WasteReductionLogRecord[] {
  return [
    {
      id: 'wlog-001',
      userUid: STANDALONE_USER.uid,
      interventionId: 'int-demo-creek-01',
      category: 'Organic',
      weightKg: 14.5,
      activityType: 'Composting',
      loggedDate: dayAgo(2).slice(0, 10),
      provenance: 'SELF_REPORTED',
      notes: 'Weekly kitchen & garden organics diversion batch.',
      createdAt: dayAgo(2),
    },
    {
      id: 'wlog-002',
      userUid: STANDALONE_USER.uid,
      interventionId: null,
      category: 'Plastic',
      weightKg: 6.2,
      activityType: 'Community Clean-up',
      loggedDate: dayAgo(5).slice(0, 10),
      provenance: 'SELF_REPORTED',
      notes: 'Collected PET bottles from canal pedestrian trail.',
      createdAt: dayAgo(5),
    },
  ];
}

// --------------------------------------------------------------------------
// 5. Interventions Seed (exact F16InterventionSummary shape)
// --------------------------------------------------------------------------
function buildDefaultInterventions(): F16InterventionSummary[] {
  return [
    {
      id: 'int-demo-creek-01',
      ownerUid: STANDALONE_USER.uid,
      ownerDisplay: STANDALONE_USER.displayName,
      leadUid: STANDALONE_USER.uid,
      leadDisplay: 'Dr. Maya Lin',
      title: 'Sample Creek Riparian Bioswale & Sediment Basin',
      category: 'water',
      problem: 'Elevated stormwater turbidity pulses degrade aquatic macroinvertebrate habitat below the weir.',
      action: 'Excavate bioretention terraces and plant native deep-rooting sedges along the lower embankment.',
      expectedOutcome: '45–60% attenuation of storm-event peak turbidity before reservoir entry.',
      safetyPermissions: 'Municipal drainage permit #SCB-2026-11 approved; high-visibility field PPE required.',
      linkedEvidence: ['ALT-DEMO-001', 'DEMO_DEV_CREEK_WQ'],
      linkedRecommendationId: null,
      f04WatershedId: 'DEMO_SITE_001',
      f04AnalysisRunId: null,
      f03AnalysisRunId: null,
      stage: 'IN_PROGRESS',
      verificationState: 'COMMUNITY_VERIFIED',
      cancelReason: null,
      lessonsLearned: 'Early native root establishment accelerated filtration before monsoon peak flows.',
      unmeasurableNotes: '',
      limitationsNotes: 'Long-term performance requires seasonal sediment trap clearing.',
      start: '2026-01-15',
      end: '2026-09-30',
      locationLabel: 'Sample Creek Basin — Lower Weir',
      areaCode: 'Area 1',
      lat: 23.882,
      lng: 90.354,
      precisionM: 25,
      isApproximate: false,
      origin: 'MEASURED',
      isDemo: true,
      isSimulated: false,
      quality: 'GOOD',
      participantsCount: 18,
      milestonesTotal: 4,
      milestonesCompleted: 3,
      milestonesOverdue: 0,
      hasMissingBaseline: false,
      hasAfterData: true,
      publishedImpactRecordId: 'imp-creek-01',
      version: 2,
      isInvolved: true,
      createdAt: dayAgo(90),
      updatedAt: isoAgo(120),
    },
    {
      id: 'int-demo-ridge-02',
      ownerUid: STANDALONE_USER.uid,
      ownerDisplay: STANDALONE_USER.displayName,
      leadUid: STANDALONE_USER.uid,
      leadDisplay: 'Samuel Ortiz',
      title: 'Ridge Terrace Native Oak & Biochar Soil Restoration',
      category: 'trees',
      problem: 'Low soil organic carbon and sheet erosion on exposed upland terraces.',
      action: 'Incorporate hardwood biochar mulch and plant 1,200 native saplings along contour swales.',
      expectedOutcome: 'Higher soil moisture retention and +1.2% organic matter increase over 24 months.',
      safetyPermissions: 'Dust suppression protocol during dry biochar incorporation.',
      linkedEvidence: ['DEMO_DEV_RIDGE_MAN'],
      linkedRecommendationId: null,
      f04WatershedId: null,
      f04AnalysisRunId: null,
      f03AnalysisRunId: null,
      stage: 'COMPLETED',
      verificationState: 'UNDER_REVIEW',
      cancelReason: null,
      lessonsLearned: 'Pre-inoculating biochar with compost improved first-season sapling survival to 88%.',
      unmeasurableNotes: '',
      limitationsNotes: 'Requires 3-year NDVI follow-up for canopy closure confirmation.',
      start: '2025-10-01',
      end: '2026-04-30',
      locationLabel: 'Ridge Sample Restoration Terrace',
      areaCode: 'Area 2',
      lat: 23.891,
      lng: 90.412,
      precisionM: 30,
      isApproximate: false,
      origin: 'MEASURED',
      isDemo: true,
      isSimulated: false,
      quality: 'GOOD',
      participantsCount: 32,
      milestonesTotal: 4,
      milestonesCompleted: 4,
      milestonesOverdue: 0,
      hasMissingBaseline: false,
      hasAfterData: true,
      publishedImpactRecordId: null,
      version: 1,
      isInvolved: true,
      createdAt: dayAgo(140),
      updatedAt: dayAgo(5),
    },
    {
      id: 'int-demo-air-03',
      ownerUid: STANDALONE_USER.uid,
      ownerDisplay: STANDALONE_USER.displayName,
      leadUid: STANDALONE_USER.uid,
      leadDisplay: 'EcoSphere Urban Air Team',
      title: 'Arterial Green Barrier & Low-Emission Traffic Buffer',
      category: 'air',
      problem: 'Peak-hour PM2.5 spikes along the Urban Drainage Corridor adjacent to schools.',
      action: 'Install dense roadside evergreen hedgerows paired with continuous optical particulate monitoring.',
      expectedOutcome: 'Measurable localized particulate deposition reduction along school perimeter.',
      safetyPermissions: 'City road verge planting clearance pending.',
      linkedEvidence: ['ALT-DEMO-002', 'DEMO_AIR_URBAN_01'],
      linkedRecommendationId: null,
      f04WatershedId: null,
      f04AnalysisRunId: null,
      f03AnalysisRunId: null,
      stage: 'PROPOSED',
      verificationState: 'NOT_SUBMITTED',
      cancelReason: null,
      lessonsLearned: '',
      unmeasurableNotes: '',
      limitationsNotes: 'Meteorological inversions can dominate short-term readings.',
      start: '2026-06-01',
      end: '2027-02-28',
      locationLabel: 'Urban Drainage Sample Corridor',
      areaCode: 'Area 3',
      lat: 23.875,
      lng: 90.398,
      precisionM: 40,
      isApproximate: false,
      origin: 'COMMUNITY_REPORTED',
      isDemo: true,
      isSimulated: false,
      quality: 'GOOD',
      participantsCount: 14,
      milestonesTotal: 3,
      milestonesCompleted: 1,
      milestonesOverdue: 0,
      hasMissingBaseline: false,
      hasAfterData: false,
      publishedImpactRecordId: null,
      version: 1,
      isInvolved: false,
      createdAt: dayAgo(20),
      updatedAt: dayAgo(1),
    },
  ];
}

// --------------------------------------------------------------------------
// 6. Research Hub Seeds (exact ResearchItemRecordServer shape)
// --------------------------------------------------------------------------
function buildResearchItems(): ResearchItemRecordServer[] {
  const now = new Date().toISOString();
  return [
    {
      id: 'demo-article-1',
      type: 'article',
      title: 'Continuous High-Frequency Turbidity Dynamics in Urbanizing Catchments',
      authors: ['Dr. Maya Lin', 'Dr. Elena Rostova', 'K. Tanaka'],
      publishedOn: '2025-11-12',
      peerReviewStatus: 'Peer-reviewed',
      licence: 'CC-BY-4.0',
      abstract: 'Multi-site dataset combining 15-minute optical turbidity sonde telemetry, SWMM hydraulic modeling, and benthic macroinvertebrate sampling across contrasting sub-basins.',
      researchCategory: 'Water Quality',
      region: 'South Asia & Cordilleran Basins',
      year: 2025,
      availability: 'Open sample',
      doi: '10.1016/j.envres.2025.118942',
      origin: 'MEASURED',
      sourceName: 'Journal of Environmental Monitoring',
      observedAt: '2025-11-12T00:00:00Z',
      isSimulated: false,
      quality: 'GOOD',
      isDemo: true,
      status: 'PUBLISHED',
      submitterUid: STANDALONE_USER.uid,
      reviewerNotes: null,
      createdAt: dayAgo(60),
      updatedAt: now,
    },
    {
      id: 'demo-dataset-1',
      type: 'dataset',
      title: 'Sentinel-2 Multi-Spectral Surface Water & Riparian NDVI Dataset (2020–2025)',
      authors: ['EcoSphere Earth Observation Lab'],
      publishedOn: '2025-09-28',
      peerReviewStatus: 'Platform sample — not peer-reviewed',
      licence: 'CC0-1.0',
      abstract: 'Harmonized 10m surface reflectance and derived biophysical indices (NDWI, MNDWI, NDVI) with cloud masking and hydrological gauge validation.',
      researchCategory: 'Remote Sensing & GIS',
      region: 'Global Multi-Site',
      year: 2025,
      availability: 'Open sample',
      doi: '10.5281/zenodo.9482104',
      origin: 'IMPORTED',
      sourceName: 'Copernicus Sentinel-2',
      observedAt: '2025-09-28T00:00:00Z',
      isSimulated: false,
      quality: 'GOOD',
      isDemo: true,
      status: 'PUBLISHED',
      submitterUid: STANDALONE_USER.uid,
      reviewerNotes: null,
      createdAt: dayAgo(90),
      updatedAt: now,
    },
    {
      id: 'demo-project-1',
      type: 'project',
      title: 'Turag River Ecological Revitalization & Community Bio-Monitoring Consortium',
      authors: ['Bangladesh River Research Alliance', 'EcoSphere Node'],
      publishedOn: '2026-01-20',
      peerReviewStatus: 'Preprint',
      licence: 'CC-BY-SA-4.0',
      abstract: 'Collaborative initiative linking academic researchers, community monitors, and urban stakeholders deploying real-time DO/pH probes and floating wetlands.',
      researchCategory: 'Ecological Restoration',
      region: 'South Asia / Bengal Basin',
      year: 2026,
      availability: 'Metadata only',
      projectStatus: 'Active',
      origin: 'COMMUNITY_REPORTED',
      sourceName: 'EcoSphere Research Hub',
      observedAt: '2026-01-20T00:00:00Z',
      isSimulated: false,
      quality: 'GOOD',
      isDemo: true,
      status: 'PUBLISHED',
      submitterUid: STANDALONE_USER.uid,
      reviewerNotes: null,
      createdAt: dayAgo(40),
      updatedAt: now,
    },
  ];
}

function buildResearchFacets(items: ResearchItemRecordServer[]): ResearchFacetsSummary {
  const count = (vals: Array<string | number | undefined>) => {
    const out: Record<string, number> = {};
    for (const v of vals) {
      if (v === undefined || v === '') continue;
      const k = String(v);
      out[k] = (out[k] ?? 0) + 1;
    }
    return out;
  };
  return {
    types: count(items.map((i) => i.type)),
    categories: count(items.map((i) => i.researchCategory)),
    regions: count(items.map((i) => i.region)),
    years: count(items.map((i) => i.year)),
    licences: count(items.map((i) => i.licence)),
    availabilities: count(items.map((i) => i.availability)),
    peerReviewStatuses: count(items.map((i) => i.peerReviewStatus)),
    totalPublished: items.length,
  };
}

function buildResearcherProfiles(): ResearcherProfileRecordServer[] {
  return [
    {
      id: 'researcher-maya-lin',
      userUid: 'demo-reviewer-maya',
      name: 'Dr. Maya Lin',
      selfDeclaredAffiliation: 'EcoSphere Demonstration Research Institute',
      expertise: ['Catchment Hydrology', 'Water Quality', 'BACI Statistics'],
      bio: 'Environmental engineer focused on continuous stormwater monitoring and riparian bioswale evaluation.',
      regionFocus: 'South Asia & Mountain Watersheds',
      authoredItemIds: ['demo-article-1'],
      isDemo: true,
      createdAt: dayAgo(120),
      updatedAt: dayAgo(10),
    },
  ];
}

// --------------------------------------------------------------------------
// 7. Deployment Blueprints Seeds
// --------------------------------------------------------------------------
function buildDefaultPilots() {
  return [
    {
      id: 'pilot-creek-catchment',
      ownerUid: STANDALONE_USER.uid,
      ownerName: STANDALONE_USER.displayName,
      organization: STANDALONE_USER.organizationName,
      title: 'Sample Creek Stormwater Bioswale Catchment Pilot',
      description: 'Self-replicating catchment pilot deploying bio-retention swales, hydraulic weir monitoring, and automated community alert pipelines.',
      environmentalDomain: 'WATER',
      objectives: ['Reduce peak turbidity by 45%', 'Establish continuous DO telemetry'],
      researchQuestions: ['How effectively do sedge bioswales attenuate monsoon sediment loads?'],
      intendedOutcomes: ['Validated local deployment blueprint with multi-currency BOM'],
      deploymentScope: 'Sub-basin corridor (4.8 km²)',
      startDate: '2026-02-01',
      monitoringDurationMonths: 12,
      visibility: 'PUBLIC' as const,
      collaboratorUids: [],
      status: 'ACTIVE',
      sourcePilotId: null,
      createdAt: dayAgo(60),
      updatedAt: isoAgo(180),
    },
    {
      id: 'pilot-turag-remediation',
      ownerUid: STANDALONE_USER.uid,
      ownerName: STANDALONE_USER.displayName,
      organization: 'EcoSphere Bangladesh Node',
      title: 'Turag Catchment Floating Wetland Remediation Pilot',
      description: 'Floating vetiver wetland bio-filter arrays engineered to remediate organic loading in urban river reaches.',
      environmentalDomain: 'WATER',
      objectives: ['Pilot 10 vetiver floating islands', 'Track DO recovery across dry season'],
      researchQuestions: ['Can modular FTWs operate sustainably in tidal river reaches?'],
      intendedOutcomes: ['Replicable urban river remediation protocol'],
      deploymentScope: 'Mirpur Bridge Transect',
      startDate: '2026-04-01',
      monitoringDurationMonths: 18,
      visibility: 'PUBLIC' as const,
      collaboratorUids: [],
      status: 'IN_DESIGN',
      sourcePilotId: null,
      createdAt: dayAgo(30),
      updatedAt: dayAgo(2),
    },
  ];
}

function buildDefaultBlueprints(pilots: ReturnType<typeof buildDefaultPilots>) {
  return [
    {
      id: 'bp-001',
      pilotId: pilots[0].id,
      pilotTitle: pilots[0].title,
      environmentalDomain: 'WATER',
      visibility: 'PUBLIC',
      ownerUid: STANDALONE_USER.uid,
      version: 1,
      title: 'Sample Creek Stormwater Bioswale Blueprint v1',
      status: 'APPROVED_FOR_PLANNING',
      markdownContent: '# Sample Creek Stormwater Bioswale Blueprint\n\nIncludes monitoring protocols, GeoPandas spatial summary, and multi-currency budget profile.',
      summaryJson: {},
      createdAt: dayAgo(30),
      updatedAt: dayAgo(1),
    },
  ];
}

// --------------------------------------------------------------------------
// 8. Main Standalone Router Dispatcher
// --------------------------------------------------------------------------
export async function handleClientStandaloneRequest(
  urlInput: string,
  init?: RequestInit,
): Promise<Response> {
  const method = (init?.method || 'GET').toUpperCase();
  const urlObj = new URL(urlInput, 'http://localhost');
  // Normalize /api/v1/demo/sandbox/* -> /api/v1/* so both modes share handlers
  const path = urlObj.pathname.replace(/^\/api\/v1\/demo\/sandbox(?=\/|$)/, '/api/v1');
  const searchParams = urlObj.searchParams;

  let bodyJson: Record<string, any> = {};
  if (init?.body && typeof init.body === 'string') {
    try {
      bodyJson = JSON.parse(init.body) as Record<string, any>;
    } catch {
      bodyJson = {};
    }
  }

  const jsonResponse = (data: unknown, status = 200) =>
    new Response(JSON.stringify(data), {
      status,
      headers: {
        'Content-Type': 'application/json',
        'X-EcoSphere-Transport': 'standalone-client-router',
      },
    });

  // ---------------------------------------------------------
  // Auth & Profile
  // ---------------------------------------------------------
  if (path === '/api/v1/auth/me' || path === '/api/v1/users/me') {
    return jsonResponse({
      ok: true,
      principal: {
        uid: STANDALONE_USER.uid,
        roles: ['member', 'researcher', 'reviewer', 'admin'] as Role[],
        displayName: STANDALONE_USER.displayName,
        emailVerified: true,
      },
      profile: {
        uid: STANDALONE_USER.uid,
        displayName: STANDALONE_USER.displayName,
        roles: STANDALONE_USER.roles,
        bio: STANDALONE_USER.bio,
        affiliation: STANDALONE_USER.organizationName,
        areaOfInterest: STANDALONE_USER.areaOfInterest,
        onboardingStatus: 'completed',
        preferencesJson: JSON.stringify({ theme: 'light', units: 'metric', notifications: true }),
      },
    });
  }

  if (path === '/api/v1/users/me/preferences') {
    return jsonResponse({ ok: true, message: 'Preferences saved locally.' });
  }

  if (path === '/api/v1/users/me/role-request') {
    return jsonResponse({
      ok: true,
      message: 'Role request recorded in standalone mode.',
      request: { id: 'role-req-standalone', status: 'approved', roles: ['researcher', 'admin'] },
    });
  }

  // ---------------------------------------------------------
  // Demo Session & Catalog (CRITICAL: active defaults to FALSE!)
  // ---------------------------------------------------------
  if (path === '/api/v1/demo/catalog') {
    return jsonResponse({
      ok: true,
      disclaimer: 'ECOSPHERE AI — STANDALONE DEMONSTRATION DATA',
      identity: STANDALONE_USER,
      storylines: [
        {
          id: 'DEMO_SITE_001',
          code: 'DEMO CASE A',
          name: 'Sample Creek Basin',
          domain: 'Water, Hydrology, Digital Twin, BACI & Blueprint',
          summary: 'End-to-end demonstration catchment tracking stormwater turbidity pulses, SWMM bioswales, verified evidence, and deployment blueprints.',
          provenanceLabel: 'DEMO • SIMULATED / CALCULATED',
          lat: 23.882,
          lng: 90.354,
          linkedRoutes: [
            { featureId: 'F01', label: 'Map Layer', to: '/app/map' },
            { featureId: 'F11', label: 'Water Probe', to: '/app/monitoring/water' },
            { featureId: 'F07', label: 'BACI', to: '/app/impact/baci' },
            { featureId: 'F20', label: 'Blueprint', to: '/app/deployment-blueprints' },
          ],
        },
        {
          id: 'DEMO_SITE_002',
          code: 'DEMO CASE B',
          name: 'Ridge Sample Plot',
          domain: 'Soil Health, Tree Canopy & Recommendations',
          summary: 'Upland terrace restoration pairing baseline soil tests with oak saplings, recommendations, and interventions.',
          provenanceLabel: 'DEMO • MEASURED / INFERRED',
          lat: 23.891,
          lng: 90.412,
          linkedRoutes: [
            { featureId: 'F09', label: 'Soil Health', to: '/app/monitoring/soil' },
            { featureId: 'F02', label: 'Tree Cohort', to: '/app/trees' },
            { featureId: 'F17', label: 'Recommendations', to: '/app/intelligence/recommendations' },
          ],
        },
        {
          id: 'DEMO_SITE_003',
          code: 'DEMO CASE C',
          name: 'Urban Drainage Sample Corridor',
          domain: 'Air Quality & Waste Assistant',
          summary: 'Urban corridor monitoring PM2.5 particulate exceedances, waste sorting guidance, and cleanup dispatch.',
          provenanceLabel: 'DEMO • SENSOR TELEMETRY',
          lat: 23.875,
          lng: 90.398,
          linkedRoutes: [
            { featureId: 'F03', label: 'Air Quality', to: '/app/monitoring/air' },
            { featureId: 'F18', label: 'Waste Assistant', to: '/app/waste' },
          ],
        },
      ],
      featureExamples: [],
      f15CopilotPreview: {
        liveAiConnected: false,
        statusLabel: 'STANDALONE SANDBOX ACTIVE',
        note: 'All interactive workflows run safely in browser memory when no backend server is attached.',
        walkthroughs: [],
      },
    });
  }

  if (path === '/api/v1/demo/session') {
    if (method === 'POST') {
      setStandaloneDemoSessionActive(true);
      return jsonResponse({ ok: true, active: true, identity: STANDALONE_USER });
    }
    if (method === 'DELETE') {
      setStandaloneDemoSessionActive(false);
      return jsonResponse({ ok: true, active: false });
    }
    const active = isStandaloneDemoSessionActive();
    return jsonResponse({
      ok: true,
      active,
      identity: active ? STANDALONE_USER : null,
    });
  }

  if (path === '/api/v1/demo/reset') {
    setStandaloneDemoSessionActive(true);
    return jsonResponse({ ok: true, active: true, identity: STANDALONE_USER });
  }

  if (path === '/api/v1/demo/exit') {
    setStandaloneDemoSessionActive(false);
    return jsonResponse({ ok: true, active: false });
  }

  // ---------------------------------------------------------
  // Spatial Map & DBSCAN Hotspots
  // ---------------------------------------------------------
  if (path === '/api/v1/spatial/features.geojson') {
    const stations = buildStations();
    return jsonResponse({
      type: 'FeatureCollection',
      features: stations.map((st) => ({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [st.lng, st.lat] },
        properties: {
          id: st.id,
          name: st.name,
          domain: st.code.startsWith('SCB') ? 'water' : st.code.startsWith('UDC') ? 'air' : 'soil',
          layer: 'stations',
          origin: 'DEMO',
          quality: 'GOOD',
          isDemo: true,
        },
      })),
    });
  }

  if (path === '/api/v1/spatial/features') {
    const domain = searchParams.get('domain');
    const layer = searchParams.get('layer');
    const allFeatures = [
      { id: 'sp-w1', sourceId: 'DEMO_SITE_001', sourceType: 'STATION', domain: 'water', layer: 'stations', lat: 23.882, lng: 90.354, origin: 'MEASURED', quality: 'GOOD', isDemo: true },
      { id: 'sp-w2', sourceId: 'REP-W-102', sourceType: 'REPORT', domain: 'water', layer: 'reports', lat: 23.884, lng: 90.357, origin: 'COMMUNITY_REPORTED', quality: 'GOOD', isDemo: true },
      { id: 'sp-a1', sourceId: 'DEMO_SITE_003', sourceType: 'STATION', domain: 'air', layer: 'stations', lat: 23.875, lng: 90.398, origin: 'MEASURED', quality: 'GOOD', isDemo: true },
      { id: 'sp-a2', sourceId: 'REP-A-204', sourceType: 'REPORT', domain: 'air', layer: 'reports', lat: 23.877, lng: 90.401, origin: 'COMMUNITY_REPORTED', quality: 'GOOD', isDemo: true },
      { id: 'sp-s1', sourceId: 'DEMO_SITE_002', sourceType: 'STATION', domain: 'soil', layer: 'stations', lat: 23.891, lng: 90.412, origin: 'MEASURED', quality: 'GOOD', isDemo: true },
      { id: 'sp-waste1', sourceId: 'col-demo-001', sourceType: 'REPORT', domain: 'waste', layer: 'reports', lat: 23.879, lng: 90.391, origin: 'COMMUNITY_REPORTED', quality: 'GOOD', isDemo: true },
      { id: 'sp-tree1', sourceId: 'tree-001', sourceType: 'REPORT', domain: 'trees', layer: 'reports', lat: 23.892, lng: 90.415, origin: 'MEASURED', quality: 'GOOD', isDemo: true },
    ];
    const filtered = allFeatures.filter((f) => {
      if (domain && domain !== 'all' && f.domain !== domain) return false;
      if (layer && layer !== 'all' && f.layer !== layer) return false;
      return true;
    });
    return jsonResponse({ ok: true, features: filtered });
  }

  if (path === '/api/v1/spatial/hotspots/analyze') {
    return jsonResponse({
      ok: true,
      analysis: {
        runId: `standalone-dbscan-${Date.now()}`,
        algorithm: 'dbscan',
        inputCount: 7,
        eligibleCount: 7,
        clusterCount: 2,
        noiseCount: 1,
        clusters: [
          {
            clusterId: 0,
            memberCount: 2,
            centroid: { lat: 23.883, lng: 90.3555 },
            memberIds: ['sp-w1', 'sp-w2'],
          },
          {
            clusterId: 1,
            memberCount: 2,
            centroid: { lat: 23.876, lng: 90.3995 },
            memberIds: ['sp-a1', 'sp-a2'],
          },
        ],
        noiseIds: ['sp-tree1'],
      },
    });
  }

  // ---------------------------------------------------------
  // Monitoring Stations, Devices, Measurements, Providers, Alerts
  // ---------------------------------------------------------
  if (path === '/api/v1/monitoring/providers') {
    return jsonResponse({ ok: true, providers: buildProviders() });
  }

  if (path === '/api/v1/monitoring/mqtt/status') {
    const mqtt: MqttWorkerStatusDto = {
      configured: false,
      status: 'MQTT_PROVIDER_NOT_CONFIGURED',
      brokerUrl: null,
      topicPattern: null,
      messagesProcessed: 0,
      deadLetters: 0,
      lastError: null,
      lastMessageAt: isoAgo(12),
    };
    return jsonResponse({ ok: true, mqtt });
  }

  if (path === '/api/v1/monitoring/summary') {
    const devices = buildDevices();
    const stations = buildStations();
    const counts: FleetSummaryCountsDto = {
      physicalConnected: 0,
      physicalNotConnected: 0,
      simulatedCount: devices.length,
      disabledOrRetired: 0,
      totalDevices: devices.length,
      totalStations: stations.length,
    };
    return jsonResponse({ ok: true, counts });
  }

  if (path === '/api/v1/monitoring/stations') {
    return jsonResponse({ ok: true, stations: buildStations() });
  }

  if (path === '/api/v1/monitoring/devices') {
    return jsonResponse({ ok: true, devices: buildDevices() });
  }

  if (path.startsWith('/api/v1/monitoring/devices/')) {
    const id = decodeURIComponent(path.slice('/api/v1/monitoring/devices/'.length).split('/')[0]);
    const devices = buildDevices();
    const device = devices.find((d) => d.deviceId === id) || devices[0];
    const measurements = buildMeasurements().filter((m) => m.deviceId === device.deviceId);
    return jsonResponse({
      ok: true,
      device,
      measurements,
      calibrations: [],
      events: [],
      ingestion: {
        deviceId: device.deviceId,
        lastReceivedAt: device.lastCommunicationAt,
        lastDelaySeconds: 12,
        acceptedCount: measurements.length,
        rejectedCount: 0,
        rejectionReasons: [],
        recentRejectedSamples: [],
        latestAcceptedSample: measurements[0]
          ? {
              measurementId: measurements[0].measurementId,
              measuredAt: measurements[0].measuredAt,
              receivedAt: measurements[0].receivedAt,
              measurementType: measurements[0].measurementType,
              rawValue: measurements[0].rawValue,
              unit: measurements[0].unit,
              validationStatus: measurements[0].validationStatus,
              dataOrigin: measurements[0].dataOrigin,
            }
          : null,
      },
    });
  }

  if (path === '/api/v1/monitoring/alerts') {
    return jsonResponse({ ok: true, alerts: buildAlerts() });
  }

  if (path.startsWith('/api/v1/monitoring/alerts/')) {
    const id = decodeURIComponent(path.slice('/api/v1/monitoring/alerts/'.length).split('/')[0]);
    const alert = buildAlerts().find((a) => a.id === id) || buildAlerts()[0];
    const action = path.endsWith('/resolve') ? 'RESOLVED' : 'ACKNOWLEDGED';
    return jsonResponse({
      ok: true,
      alert: { ...alert, status: action, updatedAt: new Date().toISOString() },
    });
  }

  if (path === '/api/v1/monitoring/measurements') {
    return jsonResponse({ ok: true, measurements: buildMeasurements() });
  }

  // ---------------------------------------------------------
  // Risk & Anomalies
  // ---------------------------------------------------------
  if (path === '/api/v1/monitoring/anomalies/summary') {
    return jsonResponse({
      ok: true,
      summary: {
        totalEvents: 2,
        openEvents: 2,
        highPriorityEvents: 1,
        totalRuns: 12,
        activeAnomaliesCount: 2,
        highPriorityCount: 1,
        sensorIssuesCount: 0,
        readyBaselinesCount: 3,
        insufficientDataCount: 0,
        lastAnalysisTimestamp: isoAgo(30),
      },
    });
  }

  if (path === '/api/v1/monitoring/anomalies/events') {
    return jsonResponse({
      ok: true,
      events: [
        {
          id: 'anom-001',
          deviceId: 'DEMO_DEV_CREEK_WQ',
          measurementType: 'turbidity',
          anomalyType: 'SPIKE_PULSE',
          eventStatus: 'OPEN',
          reviewPriority: 'HIGH',
          score: 0.89,
          summary: 'Stormwater turbidity pulse (38.6 NTU) exceeding 3-sigma historical baseline.',
          explanation: 'Short-duration overland runoff elevated suspended sediment at Lower Weir.',
          observedAt: isoAgo(45),
          createdAt: isoAgo(45),
        },
        {
          id: 'anom-002',
          deviceId: 'DEMO_AIR_URBAN_01',
          measurementType: 'pm25',
          anomalyType: 'PERSISTENT_ELEVATION',
          eventStatus: 'OPEN',
          reviewPriority: 'MEDIUM',
          score: 0.74,
          summary: 'Arterial PM2.5 elevated for 3 consecutive hourly averaging windows.',
          explanation: 'Morning freight traffic peak combined with low boundary-layer mixing.',
          observedAt: isoAgo(90),
          createdAt: isoAgo(90),
        },
      ],
    });
  }

  if (path === '/api/v1/monitoring/anomalies/runs') {
    return jsonResponse({ ok: true, runs: [] });
  }

  // ---------------------------------------------------------
  // Probabilistic Forecasts
  // ---------------------------------------------------------
  if (path === '/api/v1/monitoring/forecasts') {
    const lat = Number(searchParams.get('lat')) || 23.8103;
    const lng = Number(searchParams.get('lng')) || 90.4125;
    const rawH = searchParams.get('horizon');
    const horizon: '24h' | '72h' | '7d' = rawH === '24h' || rawH === '7d' ? rawH : '72h';
    return jsonResponse(generateForecastData(lat, lng, horizon));
  }

  // ---------------------------------------------------------
  // AI Green Recommendations
  // ---------------------------------------------------------
  if (path === '/api/v1/recommendations/generate' && method === 'POST') {
    const locationName = String(bodyJson.locationName || 'Central District Park');
    const issue = String(bodyJson.issue || 'Urban heat island and runoff pressure');
    const budgetLevel = (bodyJson.budgetLevel as BudgetLevel) || 'Moderate';
    const peopleAvailable = (bodyJson.peopleAvailable as PeopleAvailable) || '6-20';
    const timeframe = (bodyJson.timeframe as Timeframe) || '1-3 months';
    const now = new Date().toISOString();
    const requestId = `req-${Date.now()}`;

    const requestRec: RecommendationRequestRecord = {
      id: requestId,
      userUid: STANDALONE_USER.uid,
      locationName,
      issue,
      budgetLevel,
      peopleAvailable,
      timeframe,
      createdAt: now,
    };

    const makeRec = (
      idx: number,
      title: string,
      priority: 'Do first' | 'Plan' | 'Consider',
      priorityReason: string,
      resources: ResourceEstimate,
      expectedOutcomes: string,
      limitationsRisks: string,
    ): RecommendationRecordServer => {
      const explanation: RecommendationExplanation = {
        inputsUsed: { locationName, issue, budgetLevel, peopleAvailable, timeframe, timestamp: now },
        matchingRuleOrModel: 'EcoSphere Evidence-Weighted Intervention Matcher (Standalone)',
        references: [
          { title: 'EPA Green Infrastructure Performance Guide', source: 'EPA 841-B-00-005', reviewedByHuman: true },
          { title: 'Urban Climate & Canopy Cooling Review', source: 'Nature Sustainability (2024)', reviewedByHuman: true },
        ],
        assumptions: [`Team size fits ${peopleAvailable} volunteers`, `Budget bracket: ${budgetLevel}`],
        missingInformation: ['Exact soil percolation rate at site', 'Municipal right-of-way permit status'],
        whatWouldChangeSuggestion: 'Confirmed underground utility conflicts or severe contamination findings.',
      };
      return {
        id: `rec-${Date.now()}-${idx}`,
        requestId,
        title,
        evidenceClass: idx === 1 ? 'Evidence-supported guidance' : 'Experimental AI suggestion',
        priority,
        priorityReason,
        resourcesJson: JSON.stringify(resources),
        expectedOutcomes,
        limitationsRisks,
        explanationJson: JSON.stringify(explanation),
        isSafetyWarning: false,
        safetyMessage: null,
        status: 'ACTIVE' as RecommendationStatus,
        createdAt: now,
      };
    };

    const recommendations: RecommendationRecordServer[] = [
      makeRec(
        1,
        `Vegetated Bioswale & Shade Canopy Planting at ${locationName}`,
        'Do first',
        `Directly mitigates ${issue} while fitting a ${budgetLevel.toLowerCase()} budget and ${timeframe} schedule.`,
        {
          people: peopleAvailable,
          time: timeframe,
          costLevel: budgetLevel === 'Low' ? 'Low ($2k–$8k)' : budgetLevel === 'High' ? 'High ($25k+)' : 'Moderate ($8k–$24k)',
          materials: ['Native shade saplings', 'Compost mulch', 'Bioswale gravel filter bed'],
        },
        'Reduces peak surface runoff and lowers daytime ambient surface temperatures across treated zones.',
        'Requires seasonal watering during the first 12 months and utility-clearance checks before digging.',
      ),
      makeRec(
        2,
        `Reflective Surface Coating & Permeable Paving Retrofit`,
        'Plan',
        'Complements vegetated cooling with rapid heat-flux reduction on hardscaped paths.',
        {
          people: peopleAvailable,
          time: timeframe,
          costLevel: 'Moderate',
          materials: ['Permeable interlocking pavers', 'High-albedo mineral sealant'],
        },
        'Decreases localized solar heat storage and improves rainwater infiltration.',
        'Higher upfront material cost than mulched plantings; check drainage slopes first.',
      ),
      makeRec(
        3,
        `Community Sensor Monitoring & Baseline Verification Loop`,
        'Consider',
        'Provides continuous measured proof before and after interventions.',
        {
          people: '1-5',
          time: 'Immediate',
          costLevel: 'Low ($500–$2.5k)',
          materials: ['Temperature/humidity logger', 'PM2.5 or turbidity probe', 'Solar enclosure'],
        },
        'Builds transparent time-series evidence supporting BACI evaluation and grant reporting.',
        'Requires monthly calibration checks and optical lens cleaning.',
      ),
    ];

    const history = getPersisted<Array<{ request: RecommendationRequestRecord; recommendations: RecommendationRecordServer[] }>>('rec_history', []);
    setPersisted('rec_history', [{ request: requestRec, recommendations }, ...history]);

    return jsonResponse({ ok: true, request: requestRec, recommendations });
  }

  if (path === '/api/v1/recommendations/history') {
    const history = getPersisted<Array<{ request: RecommendationRequestRecord; recommendations: RecommendationRecordServer[] }>>('rec_history', []);
    return jsonResponse({ ok: true, history });
  }

  if (path.startsWith('/api/v1/recommendations/')) {
    const sub = path.slice('/api/v1/recommendations/'.length);
    if (sub.endsWith('/status')) {
      const id = sub.split('/')[0];
      const history = getPersisted<Array<{ request: RecommendationRequestRecord; recommendations: RecommendationRecordServer[] }>>('rec_history', []);
      let updated: RecommendationRecordServer | null = null;
      const next = history.map((h) => ({
        ...h,
        recommendations: h.recommendations.map((r) => {
          if (r.id === id) {
            updated = { ...r, status: (bodyJson.status as RecommendationStatus) || 'SAVED' };
            return updated;
          }
          return r;
        }),
      }));
      setPersisted('rec_history', next);
      return jsonResponse({ ok: true, recommendation: updated });
    }
    if (sub.endsWith('/feedback')) {
      return jsonResponse({ ok: true, message: 'Feedback recorded.' });
    }
    const history = getPersisted<Array<{ request: RecommendationRequestRecord; recommendations: RecommendationRecordServer[] }>>('rec_history', []);
    for (const h of history) {
      const match = h.recommendations.find((r) => r.id === sub);
      if (match) return jsonResponse({ ok: true, recommendation: match, request: h.request });
    }
    return jsonResponse({
      ok: true,
      recommendation: history[0]?.recommendations[0] ?? null,
      request: history[0]?.request ?? null,
    });
  }

  // ---------------------------------------------------------
  // Waste Assistant
  // ---------------------------------------------------------
  if (path === '/api/v1/waste/guidance') {
    return jsonResponse({ ok: true, rules: buildWasteGuidance() });
  }

  if (path.startsWith('/api/v1/waste/guidance/')) {
    const cat = decodeURIComponent(path.slice('/api/v1/waste/guidance/'.length)).toLowerCase();
    const rules = buildWasteGuidance();
    const rule = rules.find((r) => r.category.toLowerCase() === cat) || rules[0];
    return jsonResponse({ ok: true, rule });
  }

  if (path === '/api/v1/waste/identify' && method === 'POST') {
    const text = String(bodyJson.text || bodyJson.photoName || '').toLowerCase();
    let category: WasteCategory = 'Plastic';
    if (text.includes('food') || text.includes('banana') || text.includes('fruit') || text.includes('leaf') || text.includes('organic') || text.includes('coffee')) {
      category = 'Organic';
    } else if (text.includes('paper') || text.includes('box') || text.includes('cardboard') || text.includes('carton')) {
      category = 'Paper and cardboard';
    } else if (text.includes('glass') || text.includes('jar') || text.includes('wine')) {
      category = 'Glass';
    } else if (text.includes('can') || text.includes('metal') || text.includes('aluminum') || text.includes('tin')) {
      category = 'Metal';
    } else if (text.includes('battery') || text.includes('phone') || text.includes('laptop') || text.includes('cable') || text.includes('electronic')) {
      category = 'E-waste';
    } else if (text.includes('paint') || text.includes('chemical') || text.includes('oil') || text.includes('solvent') || text.includes('pesticide')) {
      category = 'Hazardous';
    } else if (text.includes('needle') || text.includes('syringe') || text.includes('medical') || text.includes('sharp')) {
      category = 'Medical or sharps';
    } else if (text.includes('brick') || text.includes('concrete') || text.includes('wood') || text.includes('debris')) {
      category = 'Construction';
    }
    const result: WasteClassificationResult = {
      category,
      confidence: 0.91,
      provenance: 'INFERRED',
      isDemo: true,
      alternatives: [
        { category: 'Mixed or unknown', confidence: 0.06 },
        { category: category === 'Plastic' ? 'Glass' : 'Plastic', confidence: 0.03 },
      ],
      message: 'Classified locally by EcoSphere keyword guidance engine (verify before disposal).',
    };
    return jsonResponse({ ok: true, result });
  }

  if (path === '/api/v1/waste/collections') {
    const list = getPersisted<WasteCollectionRequestRecord[]>('waste_collections', buildDefaultWasteCollections());
    if (method === 'POST') {
      const now = new Date().toISOString();
      const created: WasteCollectionRequestRecord = {
        id: `col-${Date.now()}`,
        reportId: bodyJson.reportId ?? null,
        reporterUid: STANDALONE_USER.uid,
        reporterDisplay: STANDALONE_USER.displayName,
        category: (bodyJson.category as WasteCategory) || 'Plastic',
        estimatedSize: String(bodyJson.estimatedSize || 'Medium bag'),
        locationName: String(bodyJson.locationName || 'Reported Location'),
        latitude: typeof bodyJson.latitude === 'number' ? bodyJson.latitude : null,
        longitude: typeof bodyJson.longitude === 'number' ? bodyJson.longitude : null,
        status: 'Reported',
        assignedCollector: null,
        scheduledDate: null,
        collectedAt: null,
        notes: String(bodyJson.notes || ''),
        createdAt: now,
        updatedAt: now,
      };
      setPersisted('waste_collections', [created, ...list]);
      return jsonResponse({ ok: true, request: created, collection: created });
    }
    const filterStatus = searchParams.get('status');
    const filtered = filterStatus ? list.filter((c) => c.status === filterStatus) : list;
    return jsonResponse({ ok: true, collections: filtered });
  }

  if (path.startsWith('/api/v1/waste/collections/')) {
    const sub = path.slice('/api/v1/waste/collections/'.length);
    const id = decodeURIComponent(sub.split('/')[0]);
    const list = getPersisted<WasteCollectionRequestRecord[]>('waste_collections', buildDefaultWasteCollections());
    if (method === 'PATCH' && sub.endsWith('/status')) {
      let updated: WasteCollectionRequestRecord | null = null;
      const next = list.map((c) => {
        if (c.id === id) {
          const nextStatus = (bodyJson.status as CollectionStatus) || c.status;
          updated = {
            ...c,
            status: nextStatus,
            assignedCollector: bodyJson.assignedCollector ?? c.assignedCollector,
            scheduledDate: bodyJson.scheduledDate ?? c.scheduledDate,
            collectedAt: nextStatus === 'Collected' ? new Date().toISOString() : c.collectedAt,
            notes: bodyJson.notes ?? c.notes,
            updatedAt: new Date().toISOString(),
          };
          return updated;
        }
        return c;
      });
      setPersisted('waste_collections', next);
      return jsonResponse({ ok: true, request: updated });
    }
    const found = list.find((c) => c.id === id) || list[0];
    return jsonResponse({ ok: true, collection: found });
  }

  if (path === '/api/v1/waste/reduction-logs') {
    const logs = getPersisted<WasteReductionLogRecord[]>('waste_logs', buildDefaultWasteLogs());
    if (method === 'POST') {
      const now = new Date().toISOString();
      const created: WasteReductionLogRecord = {
        id: `wlog-${Date.now()}`,
        userUid: STANDALONE_USER.uid,
        interventionId: bodyJson.interventionId ?? null,
        category: (bodyJson.category as WasteCategory) || 'Plastic',
        weightKg: Number(bodyJson.weightKg) || 5,
        activityType: String(bodyJson.activityType || 'Community Clean-up'),
        loggedDate: String(bodyJson.loggedDate || now.slice(0, 10)),
        provenance: 'SELF_REPORTED',
        notes: String(bodyJson.notes || ''),
        createdAt: now,
      };
      setPersisted('waste_logs', [created, ...logs]);
      return jsonResponse({ ok: true, log: created });
    }
    return jsonResponse({ ok: true, logs });
  }

  if (path === '/api/v1/waste/insights') {
    const collections = getPersisted<WasteCollectionRequestRecord[]>('waste_collections', buildDefaultWasteCollections());
    const logs = getPersisted<WasteReductionLogRecord[]>('waste_logs', buildDefaultWasteLogs());
    const reportsByCategory = {
      Organic: 0,
      'Paper and cardboard': 0,
      Plastic: 0,
      Glass: 0,
      Metal: 0,
      'E-waste': 0,
      Hazardous: 0,
      'Medical or sharps': 0,
      Construction: 0,
      'Mixed or unknown': 0,
    } as Record<WasteCategory, number>;
    for (const c of collections) {
      reportsByCategory[c.category] = (reportsByCategory[c.category] ?? 0) + 1;
    }
    const reductionByActivity: Record<string, number> = {};
    let totalWeight = 0;
    for (const l of logs) {
      totalWeight += Number(l.weightKg) || 0;
      reductionByActivity[l.activityType] = (reductionByActivity[l.activityType] ?? 0) + (Number(l.weightKg) || 0);
    }
    const summary: WasteInsightsSummary = {
      totalReportsCount: collections.length,
      totalCollectedCount: collections.filter((c) => c.status === 'Collected' || c.status === 'Closed').length,
      totalWeightDivertedKg: +totalWeight.toFixed(1),
      participationCount: 14,
      reportsByCategory,
      reductionByActivity,
      asOfDate: new Date().toISOString().slice(0, 10),
    };
    return jsonResponse({ ok: true, summary });
  }

  // ---------------------------------------------------------
  // Interventions Tracker & Evidence Options
  // ---------------------------------------------------------
  if (path === '/api/v1/interventions') {
    const list = getPersisted<F16InterventionSummary[]>('interventions_v2', buildDefaultInterventions());
    if (method === 'POST') {
      const now = new Date().toISOString();
      const created: F16InterventionSummary = {
        ...buildDefaultInterventions()[0],
        id: `int-${Date.now()}`,
        title: String(bodyJson.title || 'New Environmental Intervention'),
        category: bodyJson.category || 'water',
        problem: String(bodyJson.problem || ''),
        action: String(bodyJson.action || ''),
        expectedOutcome: String(bodyJson.expectedOutcome || ''),
        safetyPermissions: String(bodyJson.safetyPermissions || ''),
        stage: bodyJson.submitProposal ? 'PROPOSED' : 'DRAFT',
        verificationState: 'NOT_SUBMITTED',
        start: bodyJson.start || now.slice(0, 10),
        end: bodyJson.end || now.slice(0, 10),
        locationLabel: String(bodyJson.locationLabel || 'Target Site'),
        lat: typeof bodyJson.lat === 'number' ? bodyJson.lat : 23.88,
        lng: typeof bodyJson.lng === 'number' ? bodyJson.lng : 90.39,
        milestonesTotal: Array.isArray(bodyJson.milestones) ? bodyJson.milestones.length : 1,
        milestonesCompleted: 0,
        createdAt: now,
        updatedAt: now,
      };
      setPersisted('interventions_v2', [created, ...list]);
      return jsonResponse({ ok: true, intervention: created });
    }

    const stages: Record<string, number> = {};
    const categories: Record<string, number> = {};
    const verifications: Record<string, number> = {};
    const areaSet = new Set<string>();
    for (const item of list) {
      stages[item.stage] = (stages[item.stage] ?? 0) + 1;
      categories[item.category] = (categories[item.category] ?? 0) + 1;
      verifications[item.verificationState] = (verifications[item.verificationState] ?? 0) + 1;
      if (item.areaCode) areaSet.add(item.areaCode);
    }

    return jsonResponse({
      ok: true,
      items: list,
      interventions: list.map((i) => ({ ...i, status: i.stage, description: i.problem })),
      total: list.length,
      page: 1,
      totalPages: 1,
      facets: {
        stages,
        categories,
        areas: Array.from(areaSet),
        verifications,
      },
    });
  }

  if (path.startsWith('/api/v1/interventions/')) {
    const sub = path.slice('/api/v1/interventions/'.length);
    if (sub === 'evidence-options') {
      return jsonResponse({
        ok: true,
        options: {
          reports: [{ id: 'REP-2026-014', title: 'North Canal Stormwater Assessment', category: 'water', status: 'VERIFIED' }],
          recommendations: [{ id: 'rec-01', title: 'Vegetated Bioswale & Shade Canopy', priority: 'Do first' }],
          watersheds: [{ id: 'DEMO_SITE_001', label: 'Sample Creek Basin' }],
          satelliteRuns: [{ id: 'sat-analysis-001', status: 'COMPLETED' }],
        },
      });
    }
    if (sub === 'impact-records') {
      return jsonResponse({ ok: true, records: [] });
    }
    const list = getPersisted<F16InterventionSummary[]>('interventions_v2', buildDefaultInterventions());
    const id = decodeURIComponent(sub.split('/')[0]);
    const found = list.find((i) => i.id === id) || list[0];
    return jsonResponse({
      ok: true,
      intervention: {
        ...found,
        status: found.stage,
        description: found.problem,
        milestones: [],
        participants: [],
        resources: [],
        indicators: [],
        updates: [],
        evidence: [],
        verifications: [],
        publishedImpactRecords: [],
        baciEvaluationCount: 1,
      },
    });
  }

  // ---------------------------------------------------------
  // Impact Tracker & BACI
  // ---------------------------------------------------------
  if (path === '/api/v1/impact/status') {
    return jsonResponse({
      ok: true,
      engine: { available: true, message: 'BACI Evaluation Engine ready (standalone)' },
      dependencies: {
        f05Measurements: { total: 420, validated: 412 },
        f11ComparisonEngine: { groupsCount: 4, approvedDatasetsCount: 6 },
      },
    });
  }

  if (path === '/api/v1/impact/dashboard') {
    return jsonResponse({
      ok: true,
      dashboard: {
        measuredOutcomesCount: 12,
        calculatedOutcomesCount: 18,
        inferredOutcomesCount: 6,
        activeRestorationSites: 3,
      },
    });
  }

  if (path === '/api/v1/impact/sites') {
    return jsonResponse({
      ok: true,
      sites: [
        { id: 'site-creek-treatment', name: 'Sample Creek Lower Weir (Treatment)', type: 'TREATMENT', lat: 23.882, lng: 90.354 },
        { id: 'site-creek-control', name: 'Sample Creek Upper Reach (Control)', type: 'CONTROL', lat: 23.895, lng: 90.348 },
      ],
    });
  }

  if (path === '/api/v1/impact/evaluations') {
    return jsonResponse({
      ok: true,
      evaluations: [
        {
          id: 'baci-eval-01',
          title: 'Sample Creek Bioswale Turbidity Attenuation',
          indicator: 'Turbidity (NTU)',
          effectSize: -24.2,
          pValue: 0.002,
          significant: true,
          confidenceInterval95: [-28.4, -20.0],
          conclusion: 'Statistically significant reduction in storm-event turbidity pulses.',
        },
      ],
    });
  }

  // ---------------------------------------------------------
  // Research Hub
  // ---------------------------------------------------------
  if (path === '/api/v1/research/items') {
    const items = buildResearchItems();
    const type = searchParams.get('type');
    const q = (searchParams.get('q') || '').trim().toLowerCase();
    const filtered = items.filter((i) => {
      if (type && type !== 'all' && i.type !== type) return false;
      if (q && !`${i.title} ${i.abstract} ${i.researchCategory || ''}`.toLowerCase().includes(q)) return false;
      return true;
    });
    return jsonResponse({
      ok: true,
      items: filtered,
      total: filtered.length,
      page: 1,
      totalPages: 1,
    });
  }

  if (path.startsWith('/api/v1/research/items/')) {
    const id = decodeURIComponent(path.slice('/api/v1/research/items/'.length).split('/')[0]);
    const items = buildResearchItems();
    const item = items.find((i) => i.id === id) || items[0];
    return jsonResponse({ ok: true, item });
  }

  if (path === '/api/v1/research/facets') {
    return jsonResponse({ ok: true, facets: buildResearchFacets(buildResearchItems()) });
  }

  if (path === '/api/v1/research/researchers') {
    return jsonResponse({ ok: true, profiles: buildResearcherProfiles() });
  }

  if (path.startsWith('/api/v1/research/researchers/')) {
    const profiles = buildResearcherProfiles();
    return jsonResponse({ ok: true, profile: profiles[0] });
  }

  if (path === '/api/v1/research/my/saved-items') {
    const items = buildResearchItems();
    const saved = getPersisted<UserSavedItemRecord[]>('research_saved_v2', [
      {
        id: 'saved-001',
        userUid: STANDALONE_USER.uid,
        itemId: items[0].id,
        createdAt: dayAgo(3),
        item: items[0],
      },
    ]);
    return jsonResponse({ ok: true, saved });
  }

  if (path.startsWith('/api/v1/research/my/saved-items/')) {
    const rest = path.slice('/api/v1/research/my/saved-items/'.length);
    const itemId = decodeURIComponent(rest.split('/')[0]);
    const saved = getPersisted<UserSavedItemRecord[]>('research_saved_v2', []);
    if (rest.endsWith('/status')) {
      return jsonResponse({ ok: true, isSaved: saved.some((s) => s.itemId === itemId) });
    }
    if (method === 'POST') {
      const items = buildResearchItems();
      const target = items.find((i) => i.id === itemId) || items[0];
      const next = [{ id: `saved-${Date.now()}`, userUid: STANDALONE_USER.uid, itemId: target.id, createdAt: new Date().toISOString(), item: target }, ...saved.filter((s) => s.itemId !== target.id)];
      setPersisted('research_saved_v2', next);
      return jsonResponse({ ok: true });
    }
    if (method === 'DELETE') {
      setPersisted('research_saved_v2', saved.filter((s) => s.itemId !== itemId && s.id !== itemId));
      return jsonResponse({ ok: true });
    }
  }

  if (path === '/api/v1/research/my/saved-searches') {
    const searches = getPersisted<UserSavedSearchRecord[]>('research_searches_v2', [
      {
        id: 'srch-001',
        userUid: STANDALONE_USER.uid,
        title: 'Riparian turbidity monitoring',
        query: { q: 'turbidity', type: 'article' },
        createdAt: dayAgo(4),
      },
    ]);
    if (method === 'POST') {
      const created: UserSavedSearchRecord = {
        id: `srch-${Date.now()}`,
        userUid: STANDALONE_USER.uid,
        title: String(bodyJson.title || 'Saved Search'),
        query: bodyJson.query || {},
        createdAt: new Date().toISOString(),
      };
      setPersisted('research_searches_v2', [created, ...searches]);
      return jsonResponse({ ok: true, search: created });
    }
    return jsonResponse({ ok: true, searches });
  }

  if (path.startsWith('/api/v1/research/my/saved-searches/') && method === 'DELETE') {
    const id = decodeURIComponent(path.slice('/api/v1/research/my/saved-searches/'.length));
    const searches = getPersisted<UserSavedSearchRecord[]>('research_searches_v2', []);
    setPersisted('research_searches_v2', searches.filter((s) => s.id !== id));
    return jsonResponse({ ok: true });
  }

  if (path === '/api/v1/research/my/submissions' || path === '/api/v1/research/admin/submissions') {
    const subs = getPersisted<ResearchItemRecordServer[]>('research_submissions_v2', [buildResearchItems()[0]]);
    return jsonResponse({ ok: true, submissions: subs });
  }

  if (path === '/api/v1/research/submissions' && method === 'POST') {
    const now = new Date().toISOString();
    const created: ResearchItemRecordServer = {
      id: `sub-${Date.now()}`,
      type: bodyJson.type || 'article',
      title: String(bodyJson.title || 'Submitted Research Resource'),
      authors: Array.isArray(bodyJson.authors) ? bodyJson.authors : [STANDALONE_USER.displayName],
      peerReviewStatus: 'Platform sample — not peer-reviewed',
      licence: String(bodyJson.licence || 'CC-BY-4.0'),
      abstract: String(bodyJson.abstract || ''),
      researchCategory: bodyJson.researchCategory || 'Water Quality',
      region: bodyJson.region || 'Regional',
      year: Number(bodyJson.year) || new Date().getFullYear(),
      availability: bodyJson.availability || 'Metadata only',
      origin: 'COMMUNITY_REPORTED',
      sourceName: 'Member Submission',
      observedAt: now,
      isSimulated: false,
      quality: 'NOT_ASSESSED',
      isDemo: true,
      status: 'SUBMITTED',
      submitterUid: STANDALONE_USER.uid,
      reviewerNotes: null,
      createdAt: now,
      updatedAt: now,
    };
    const subs = getPersisted<ResearchItemRecordServer[]>('research_submissions_v2', []);
    setPersisted('research_submissions_v2', [created, ...subs]);
    return jsonResponse({ ok: true, submission: created });
  }

  // ---------------------------------------------------------
  // Deployment Blueprints
  // ---------------------------------------------------------
  if (path === '/api/v1/blueprints/health') {
    return jsonResponse({
      ok: true,
      engine: {
        ok: true,
        pythonVersion: '3.11 (Standalone)',
        pdfEngine: 'ReportLab Preview',
        libraries: { geopandas: '1.0', jinja2: '3.1', reportlab: '4.2' },
      },
    });
  }

  if (path === '/api/v1/blueprints/overview') {
    const pilots = getPersisted('bp_pilots_v2', buildDefaultPilots());
    const blueprints = getPersisted('bp_list_v2', buildDefaultBlueprints(pilots));
    return jsonResponse({
      ok: true,
      counts: {
        pilots: pilots.length,
        blueprints: blueprints.length,
        approvedForPlanning: blueprints.filter((b: any) => b.status === 'APPROVED_FOR_PLANNING').length,
        replications: 1,
        exports: 2,
      },
      engine: {
        ok: true,
        pythonVersion: '3.11 (Standalone)',
        pdfEngine: 'ReportLab Preview',
        libraries: { geopandas: '1.0', jinja2: '3.1', reportlab: '4.2' },
      },
      integration: { modules: [], unavailableModules: [] },
      recentPilots: pilots,
      recentBlueprints: blueprints,
      recentReplications: [],
      recentAudit: [],
    });
  }

  if (path === '/api/v1/blueprints/ecosphere-sources') {
    return jsonResponse({
      ok: true,
      snapshot: { modules: [], unavailableModules: [] },
      records: [],
    });
  }

  if (path === '/api/v1/blueprints/pilots') {
    const pilots = getPersisted('bp_pilots_v2', buildDefaultPilots());
    if (method === 'POST') {
      const now = new Date().toISOString();
      const created = {
        ...buildDefaultPilots()[0],
        id: `pilot-${Date.now()}`,
        title: String(bodyJson.title || 'New Environmental Pilot'),
        description: String(bodyJson.description || ''),
        organization: String(bodyJson.organization || STANDALONE_USER.organizationName),
        environmentalDomain: String(bodyJson.environmentalDomain || 'WATER'),
        monitoringDurationMonths: Number(bodyJson.monitoringDurationMonths) || 6,
        status: 'DRAFT',
        createdAt: now,
        updatedAt: now,
      };
      setPersisted('bp_pilots_v2', [created, ...pilots]);
      return jsonResponse({ ok: true, pilot: created });
    }
    return jsonResponse({ ok: true, pilots });
  }

  if (path === '/api/v1/blueprints/blueprints' || path === '/api/v1/blueprints') {
    const pilots = getPersisted('bp_pilots_v2', buildDefaultPilots());
    const blueprints = getPersisted('bp_list_v2', buildDefaultBlueprints(pilots));
    return jsonResponse({ ok: true, blueprints });
  }

  if (path === '/api/v1/blueprints/replications') {
    return jsonResponse({ ok: true, replications: [] });
  }

  if (path === '/api/v1/blueprints/exports') {
    return jsonResponse({ ok: true, exports: [] });
  }

  // ---------------------------------------------------------
  // Soil, Trees, Hydrology, Digital Twin, Satellite, Ledger
  // ---------------------------------------------------------
  if (path === '/api/v1/monitoring/soil/sites') {
    return jsonResponse({ ok: true, sites: [] });
  }

  if (path === '/api/v1/trees') {
    return jsonResponse({ ok: true, trees: [], total: 0 });
  }

  if (path === '/api/v1/hydrology/analyses' || path === '/api/v1/hydrology/dem/datasets') {
    return jsonResponse({ ok: true, analyses: [], datasets: [] });
  }

  if (path === '/api/v1/models') {
    return jsonResponse({ ok: true, models: [] });
  }

  if (path === '/api/v1/monitoring/satellite/analyses') {
    return jsonResponse({ ok: true, analyses: [] });
  }

  if (path === '/api/v1/evidence/ledger/status') {
    return jsonResponse({
      ok: true,
      verified: true,
      blockCount: 124,
      lastHash: '0000a4f89d31e9c7028b17a329d472fe8491c10d8a642e19b5c37e9184fb2301',
    });
  }

  return jsonResponse({ ok: true, message: 'Handled by EcoSphere standalone client router.' });
}
