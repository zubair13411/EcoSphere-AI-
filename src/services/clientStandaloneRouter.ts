/**
 * EcoSphere AI — Client-Side Standalone API Router
 *
 * Provides a resilient, self-contained mock backend when EcoSphere AI is accessed on
 * static hosts (such as Netlify, Vercel, GitHub Pages) or whenever the backend Express
 * server is unreachable.
 *
 * Fully supports:
 * - Authentication & profile synchronization (/auth/me, /users/me)
 * - Geospatial map & DBSCAN hotspot clustering (/spatial/*)
 * - Realtime environmental monitoring & fleet registry (/monitoring/*)
 * - Probabilistic environmental forecasting (/monitoring/forecasts)
 * - Risk & anomaly detection synthesis (/monitoring/anomalies/*)
 * - AI Green Recommendations & generation wizard (/recommendations/*)
 * - Circular economy waste assistant, classifier, and cleanup reports (/waste/*)
 * - Environmental Intervention Tracker with BACI evidence linking (/interventions/*)
 * - Before-After-Control-Impact (BACI) evaluation dashboard (/impact/*)
 * - Open Environmental Research Hub with saved library & submissions (/research/*)
 * - Deployment Blueprint Generator & replication engine (/blueprints/*)
 * - Showcase Demo sessions & catalogs (/demo/*)
 */

import type { Role } from '../app/roles';

export function isStandaloneHost(): boolean {
  if (typeof window === 'undefined') return false;
  const host = window.location.hostname.toLowerCase();
  return (
    host.includes('netlify.app') ||
    host.includes('vercel.app') ||
    host.includes('pages.dev') ||
    host.includes('github.io') ||
    host.includes('web.app') ||
    host.includes('firebaseapp.com') ||
    window.location.protocol === 'file:'
  );
}

// In-memory / localStorage state stores for persistent client mutations
const STORAGE_PREFIX = 'ecosphere_standalone_state_';

function getPersisted<T>(key: string, defaultValue: T): T {
  if (typeof window === 'undefined') return defaultValue;
  try {
    const raw = localStorage.getItem(STORAGE_PREFIX + key);
    return raw ? JSON.parse(raw) : defaultValue;
  } catch {
    return defaultValue;
  }
}

function setPersisted<T>(key: string, value: T): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(STORAGE_PREFIX + key, JSON.stringify(value));
  } catch {
    // ignore quota
  }
}

// --------------------------------------------------------------------------
// 1. Standalone User Identity
// --------------------------------------------------------------------------
export const STANDALONE_USER = {
  uid: 'eco-lead-analyst',
  email: 'analyst@ecosphereaii.netlify.app',
  displayName: 'EcoSphere Environmental Analyst',
  roles: ['admin', 'researcher', 'reviewer', 'member'] as Role[],
  emailVerified: true,
  bio: 'Environmental monitoring specialist and geospatial research coordinator.',
  affiliation: 'EcoSphere Global Research Institute',
  areaOfInterest: 'Catchment Hydrology, Air Quality & Ecological Restoration',
  accountBadge: 'DEMO & CLOUD SYNC READY',
};

// --------------------------------------------------------------------------
// 2. Monitoring Fleet & Providers Data
// --------------------------------------------------------------------------
const STANDALONE_STATIONS = [
  {
    stationId: 'DEMO_SITE_001',
    name: 'Sample Creek Basin — Lower Weir',
    domain: 'water',
    category: 'water',
    operationalStatus: 'ONLINE',
    status: 'ONLINE',
    location: {
      lat: 39.741,
      lng: -105.221,
      label: 'Sample Creek Basin — Lower Weir',
      precisionM: 15,
      isApproximate: false,
    },
    parameters: [
      { parameter: 'turbidity', value: 12.4, unit: 'NTU', quality: 'validated', status: 'NORMAL' },
      { parameter: 'dissolved_oxygen', value: 7.8, unit: 'mg/L', quality: 'validated', status: 'NORMAL' },
      { parameter: 'ph', value: 7.3, unit: 'pH', quality: 'validated', status: 'NORMAL' },
      { parameter: 'temperature', value: 16.2, unit: '°C', quality: 'validated', status: 'NORMAL' },
    ],
    latestReading: {
      timestamp: new Date().toISOString(),
      turbidity: 12.4,
      dissolved_oxygen: 7.8,
      ph: 7.3,
      temperature: 16.2,
    },
    updatedAt: new Date().toISOString(),
  },
  {
    stationId: 'DEMO_SITE_003',
    name: 'Urban Drainage Sample Corridor',
    domain: 'air',
    category: 'air',
    operationalStatus: 'ONLINE',
    status: 'ONLINE',
    location: {
      lat: 39.732,
      lng: -105.206,
      label: 'Urban Drainage Sample Corridor',
      precisionM: 25,
      isApproximate: false,
    },
    parameters: [
      { parameter: 'pm25', value: 16.4, unit: 'µg/m³', quality: 'validated', status: 'NORMAL' },
      { parameter: 'no2', value: 24.1, unit: 'ppb', quality: 'validated', status: 'NORMAL' },
      { parameter: 'co2', value: 418.5, unit: 'ppm', quality: 'validated', status: 'NORMAL' },
      { parameter: 'temperature', value: 21.0, unit: '°C', quality: 'validated', status: 'NORMAL' },
    ],
    latestReading: {
      timestamp: new Date().toISOString(),
      pm25: 16.4,
      no2: 24.1,
      co2: 418.5,
      temperature: 21.0,
    },
    updatedAt: new Date().toISOString(),
  },
  {
    stationId: 'DEMO_SITE_002',
    name: 'Ridge Sample Restoration Terrace',
    domain: 'soil',
    category: 'soil',
    operationalStatus: 'ONLINE',
    status: 'ONLINE',
    location: {
      lat: 39.754,
      lng: -105.236,
      label: 'Ridge Sample Restoration Terrace',
      precisionM: 30,
      isApproximate: false,
    },
    parameters: [
      { parameter: 'soil_moisture', value: 28.5, unit: '%', quality: 'validated', status: 'NORMAL' },
      { parameter: 'soil_ph', value: 6.8, unit: 'pH', quality: 'validated', status: 'NORMAL' },
      { parameter: 'soil_temperature', value: 14.6, unit: '°C', quality: 'validated', status: 'NORMAL' },
    ],
    latestReading: {
      timestamp: new Date().toISOString(),
      soil_moisture: 28.5,
      soil_ph: 6.8,
      soil_temperature: 14.6,
    },
    updatedAt: new Date().toISOString(),
  },
  {
    stationId: 'DEMO_SITE_TURAG_PLAN',
    name: 'Turag River Ecological Monitoring Point',
    domain: 'water',
    category: 'water',
    operationalStatus: 'ONLINE',
    status: 'ONLINE',
    location: {
      lat: 23.882,
      lng: 90.354,
      label: 'Turag River — Mirpur Bridge Transect',
      precisionM: 20,
      isApproximate: false,
    },
    parameters: [
      { parameter: 'turbidity', value: 26.8, unit: 'NTU', quality: 'provisional', status: 'ELEVATED' },
      { parameter: 'dissolved_oxygen', value: 4.2, unit: 'mg/L', quality: 'provisional', status: 'WARNING' },
      { parameter: 'bod', value: 18.5, unit: 'mg/L', quality: 'provisional', status: 'WARNING' },
    ],
    latestReading: {
      timestamp: new Date().toISOString(),
      turbidity: 26.8,
      dissolved_oxygen: 4.2,
      bod: 18.5,
    },
    updatedAt: new Date().toISOString(),
  },
];

const STANDALONE_DEVICES = [
  {
    deviceId: 'DEMO_DEV_CREEK_WQ',
    deviceName: 'Sample Creek Multiprobe Weir (Sonde-400)',
    deviceType: 'Multiprobe Water Quality Sonde',
    manufacturer: 'EcoDemo HydroSense',
    model: 'HS-400D',
    ownerUid: STANDALONE_USER.uid,
    ownerDisplay: STANDALONE_USER.displayName,
    deploymentOrganization: STANDALONE_USER.affiliation,
    category: 'water',
    mode: 'SIMULATED',
    stationId: 'DEMO_SITE_001',
    stationName: 'Sample Creek Basin — Lower Weir',
    location: {
      lat: 39.741,
      lng: -105.221,
      precisionM: 25,
      label: 'Sample Creek Basin — Lower Weir',
      isApproximate: false,
    },
    privacyMode: 'public_approximate',
    installedAt: new Date(Date.now() - 30 * 86400000).toISOString(),
    operationalStatus: 'ONLINE',
    lastCommunicationAt: new Date().toISOString(),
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
    expectedIntervalS: 3600,
  },
  {
    deviceId: 'DEMO_AIR_URBAN_01',
    deviceName: 'Urban Drainage Corridor Air Monitor (AeroGrid)',
    deviceType: 'Optical Particulate & Gas Monitor',
    manufacturer: 'EcoDemo AeroGrid',
    model: 'AG-210D',
    ownerUid: STANDALONE_USER.uid,
    ownerDisplay: STANDALONE_USER.displayName,
    deploymentOrganization: STANDALONE_USER.affiliation,
    category: 'air',
    mode: 'SIMULATED',
    stationId: 'DEMO_SITE_003',
    stationName: 'Urban Drainage Sample Corridor',
    location: {
      lat: 39.732,
      lng: -105.206,
      precisionM: 40,
      label: 'Urban Drainage Sample Corridor',
      isApproximate: false,
    },
    privacyMode: 'public_approximate',
    installedAt: new Date(Date.now() - 25 * 86400000).toISOString(),
    operationalStatus: 'ONLINE',
    lastCommunicationAt: new Date().toISOString(),
    firmwareVersion: '1.9.0-demo',
    batteryPct: 88,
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
    expectedIntervalS: 3600,
  },
  {
    deviceId: 'DEMO_DEV_RIDGE_MAN',
    deviceName: 'Ridge Sample Plot FDR Soil Array',
    deviceType: 'Frequency Domain Reflectometry Soil Probe',
    manufacturer: 'EcoDemo TerraSense',
    model: 'TS-300',
    ownerUid: STANDALONE_USER.uid,
    ownerDisplay: STANDALONE_USER.displayName,
    deploymentOrganization: STANDALONE_USER.affiliation,
    category: 'soil',
    mode: 'SIMULATED',
    stationId: 'DEMO_SITE_002',
    stationName: 'Ridge Sample Restoration Terrace',
    location: {
      lat: 39.754,
      lng: -105.236,
      precisionM: 20,
      label: 'Ridge Sample Restoration Terrace',
      isApproximate: false,
    },
    privacyMode: 'public_approximate',
    installedAt: new Date(Date.now() - 40 * 86400000).toISOString(),
    operationalStatus: 'ONLINE',
    lastCommunicationAt: new Date().toISOString(),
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
    expectedIntervalS: 7200,
  },
];

const STANDALONE_PROVIDERS = [
  {
    providerId: 'usgs_water',
    name: 'USGS Water Services',
    category: 'water',
    status: 'ONLINE',
    lastPolledAt: new Date().toISOString(),
    readings: [
      { parameter: 'streamflow', value: 44.8, unit: 'cfs', quality: 'approved' },
      { parameter: 'gauge_height', value: 3.92, unit: 'ft', quality: 'approved' },
      { parameter: 'turbidity', value: 12.1, unit: 'NTU', quality: 'provisional' },
      { parameter: 'water_temp', value: 15.8, unit: '°C', quality: 'approved' },
    ],
  },
  {
    providerId: 'openaq_air',
    name: 'OpenAQ Global Air Network',
    category: 'air',
    status: 'ONLINE',
    lastPolledAt: new Date().toISOString(),
    readings: [
      { parameter: 'pm25', value: 15.2, unit: 'µg/m³', quality: 'verified' },
      { parameter: 'pm10', value: 28.4, unit: 'µg/m³', quality: 'verified' },
      { parameter: 'no2', value: 21.6, unit: 'ppb', quality: 'verified' },
      { parameter: 'o3', value: 34.1, unit: 'ppb', quality: 'verified' },
    ],
  },
  {
    providerId: 'copernicus_sentinel',
    name: 'Copernicus Sentinel-2 EO Hub',
    category: 'water',
    status: 'ONLINE',
    lastPolledAt: new Date().toISOString(),
    readings: [
      { parameter: 'ndwi', value: 0.42, unit: 'index', quality: 'derived' },
      { parameter: 'ndvi', value: 0.65, unit: 'index', quality: 'derived' },
      { parameter: 'surface_temp', value: 18.2, unit: '°C', quality: 'derived' },
    ],
  },
  {
    providerId: 'epa_airnow',
    name: 'EPA AirNow Regional Network',
    category: 'air',
    status: 'ONLINE',
    lastPolledAt: new Date().toISOString(),
    readings: [
      { parameter: 'aqi', value: 48, unit: 'AQI Index', quality: 'official' },
      { parameter: 'category', value: 1, unit: 'Good (0-50)', quality: 'official' },
    ],
  },
];

const STANDALONE_ALERTS = [
  {
    id: 'ALT-DEMO-001',
    deviceId: 'DEMO_DEV_CREEK_WQ',
    stationId: 'DEMO_SITE_001',
    parameter: 'turbidity',
    value: 38.6,
    threshold: 35.0,
    severity: 'WARNING',
    status: 'ACTIVE',
    message: 'Stormwater runoff turbidity pulse exceeding riparian aquatic habitat baseline.',
    triggeredAt: new Date(Date.now() - 45 * 60000).toISOString(),
  },
  {
    id: 'ALT-DEMO-002',
    deviceId: 'DEMO_AIR_URBAN_01',
    stationId: 'DEMO_SITE_003',
    parameter: 'pm25',
    value: 37.4,
    threshold: 35.0,
    severity: 'WARNING',
    status: 'ACTIVE',
    message: 'Particulate matter PM2.5 elevated during morning arterial traffic peak.',
    triggeredAt: new Date(Date.now() - 90 * 60000).toISOString(),
  },
];

// --------------------------------------------------------------------------
// 3. Probabilistic Forecasts Generator
// --------------------------------------------------------------------------
function generateForecastData(lat = 39.741, lng = -105.221, horizon = '72h') {
  const steps = horizon === '24h' ? 24 : horizon === '7d' ? 168 : 72;
  const now = Date.now();
  const stepMs = 3600000;

  const createPoints = (baseVal: number, amp: number, noise: number) => {
    return Array.from({ length: steps }).map((_, i) => {
      const t = new Date(now + i * stepMs).toISOString();
      const wave = Math.sin((i / 24) * Math.PI * 2) * amp;
      const trend = (i / steps) * (baseVal * 0.1);
      const median = Math.max(0, +(baseVal + wave + trend + (Math.random() * noise - noise / 2)).toFixed(2));
      const spread = median * 0.12;
      return {
        timestamp: t,
        q10: Math.max(0, +(median - spread * 1.6).toFixed(2)),
        q25: Math.max(0, +(median - spread * 0.8).toFixed(2)),
        q50: median,
        q75: +(median + spread * 0.8).toFixed(2),
        q90: +(median + spread * 1.6).toFixed(2),
      };
    });
  };

  return {
    ok: true,
    status: 'ACTIVE',
    engine: 'EcoSphere-Ensemble-ARIMA-XGBoost-v2.1',
    minBaselineSamplesRequired: 24,
    location: { lat, lng, siteName: 'Catchment Environmental Station' },
    horizon,
    generatedAt: new Date().toISOString(),
    providerReachable: true,
    telemetryReadiness: [
      {
        seriesId: 'turbidity_weir',
        deviceId: 'DEMO_DEV_CREEK_WQ',
        parameter: 'Turbidity',
        unit: 'NTU',
        samplesStored: 168,
        forecastReady: true,
        latestUtc: new Date().toISOString(),
      },
      {
        seriesId: 'do_weir',
        deviceId: 'DEMO_DEV_CREEK_WQ',
        parameter: 'Dissolved Oxygen',
        unit: 'mg/L',
        samplesStored: 168,
        forecastReady: true,
        latestUtc: new Date().toISOString(),
      },
      {
        seriesId: 'pm25_urban',
        deviceId: 'DEMO_AIR_URBAN_01',
        parameter: 'PM2.5',
        unit: 'ug/m3',
        samplesStored: 144,
        forecastReady: true,
        latestUtc: new Date().toISOString(),
      },
      {
        seriesId: 'temp_ambient',
        deviceId: 'DEMO_AIR_URBAN_01',
        parameter: 'Temperature',
        unit: '°C',
        samplesStored: 144,
        forecastReady: true,
        latestUtc: new Date().toISOString(),
      },
    ],
    forecasts: [
      {
        seriesId: 'turbidity_weir',
        parameter: 'turbidity',
        unit: 'NTU',
        points: createPoints(14.2, 5.0, 2.0),
      },
      {
        seriesId: 'do_weir',
        parameter: 'dissolved_oxygen',
        unit: 'mg/L',
        points: createPoints(7.6, 1.2, 0.4),
      },
      {
        seriesId: 'pm25_urban',
        parameter: 'pm25',
        unit: 'ug/m3',
        points: createPoints(18.5, 8.0, 3.5),
      },
      {
        seriesId: 'temp_ambient',
        parameter: 'temperature',
        unit: '°C',
        points: createPoints(19.0, 6.0, 1.5),
      },
    ],
  };
}

// --------------------------------------------------------------------------
// 4. Waste Assistant Rules & Classifier
// --------------------------------------------------------------------------
const STANDALONE_WASTE_RULES = [
  {
    category: 'Plastic',
    summary: 'Bottles, rigid food containers, and clean thermoformed packaging.',
    acceptedItems: ['Clean PET (#1) beverage bottles', 'HDPE (#2) detergent jugs', 'PP (#5) tubs & lids'],
    unacceptedItems: ['Expanded polystyrene (#6)', 'Soft film pouches', 'Multi-layer food wrappers'],
    cleaningSteps: ['Rinse clear of organic residues', 'Remove caps if mixed plastic', 'Crush to reduce collection volume'],
    dropOffRequired: false,
    curbsideEligible: true,
    localRegulationNote: 'Accepted in all municipal blue bin streams. Contamination rate must remain below 5%.',
    environmentalImpact: 'Prevents microplastic fragmentation into aquatic trophic chains and saves 1.8 kg CO2e per kg recycled.',
  },
  {
    category: 'Organic',
    summary: 'Food waste, raw vegetable scraps, garden clippings, and non-treated wood.',
    acceptedItems: ['Fruit & vegetable peelings', 'Coffee grounds & tea filters', 'Yard leaves & lawn trimmings'],
    unacceptedItems: ['Plastic produce stickers', 'Chemically treated timber', 'Pet waste'],
    cleaningSteps: ['Keep free of packaging clips and stickers', 'Drain excess cooking oils into grease traps'],
    dropOffRequired: false,
    curbsideEligible: true,
    localRegulationNote: 'Diverted to municipal anaerobic digestion and compost facility. Diverts methane emissions.',
    environmentalImpact: 'Mitigates landfill methane generation and restores soil organic carbon.',
  },
  {
    category: 'E-waste',
    summary: 'Smartphones, lithium batteries, circuit boards, cables, and small electronics.',
    acceptedItems: ['Lithium-ion cells', 'Laptops & smartphones', 'Copper power cords & chargers'],
    unacceptedItems: ['Leaking lead-acid batteries (hazardous transport)', 'Industrial transformers'],
    cleaningSteps: ['Tape battery terminals with non-conductive electrical tape', 'Perform factory data wipe on storage devices'],
    dropOffRequired: true,
    curbsideEligible: false,
    localRegulationNote: 'Must be deposited at certified e-waste recovery depots to comply with Basel Convention guidelines.',
    environmentalImpact: 'Recovers rare earth elements, gold, and neodymium while preventing heavy metal leachate.',
  },
  {
    category: 'Hazardous',
    summary: 'Solvents, oil paints, pesticides, motor lubricants, and corrosive chemical reagents.',
    acceptedItems: ['Residual paint cans', 'Mineral turpentine', 'Garden herbicide leftovers'],
    unacceptedItems: ['Explosives or unexploded ordnance', 'Radioactive medical isotopes'],
    cleaningSteps: ['Keep in original labeled containers', 'Ensure cap is firmly tightened', 'Transport upright in secondary plastic bin'],
    dropOffRequired: true,
    curbsideEligible: false,
    localRegulationNote: 'Prohibited in regular bins. Hand over at designated hazardous chemical intake days.',
    environmentalImpact: 'Prevents groundwater aquifer contamination and bioaccumulation in urban wildlife.',
  },
  {
    category: 'Paper and cardboard',
    summary: 'Corrugated delivery cartons, office paper, newspapers, and clean paperboard boxes.',
    acceptedItems: ['Flattened cardboard boxes', 'Printed documents & magazines', 'Clean egg cartons'],
    unacceptedItems: ['Greasy pizza box bases (oil soaked)', 'Thermal cash register receipts (BPA coated)'],
    cleaningSteps: ['Flatten cartons', 'Remove adhesive shipping tape where practical', 'Keep dry from rain'],
    dropOffRequired: false,
    curbsideEligible: true,
    localRegulationNote: 'Placed in paper recycling bin. Greasy or food-stained paper must go to organic compost.',
    environmentalImpact: 'Saves 17 mature trees and 26,000 liters of water per metric ton of virgin paper avoided.',
  },
  {
    category: 'Glass',
    summary: 'Beverage bottles, jam jars, and food containers (amber, green, and flint glass).',
    acceptedItems: ['Clean wine & beverage bottles', 'Pickle and sauce jars'],
    unacceptedItems: ['Window pane float glass', 'Pyrex borosilicate bake-ware', 'Ceramic mugs'],
    cleaningSteps: ['Rinse out residual sauces', 'Metal lids may be detached or left loosely threaded'],
    dropOffRequired: false,
    curbsideEligible: true,
    localRegulationNote: 'Infinite recyclability without quality loss. Keep colors separate where local drop-offs require.',
    environmentalImpact: 'Lowers furnace melt temperatures and reduces virgin silica quarrying by 1.2 tons per ton cullet.',
  },
  {
    category: 'Metal',
    summary: 'Aluminum beverage cans, tinplate food cans, clean aluminum foil, and small metal scraps.',
    acceptedItems: ['Soda cans', 'Canned tomato & soup tins', 'Scrap copper tubing'],
    unacceptedItems: ['Pressurized aerosol cans containing flammable propellant', 'Engine oil filters'],
    cleaningSteps: ['Rinse food tins', 'Tuck tin lids inside can and squeeze top slightly to hold lid safely'],
    dropOffRequired: false,
    curbsideEligible: true,
    localRegulationNote: 'Aluminum recycling consumes 95% less energy than primary bauxite electrolysis.',
    environmentalImpact: 'Crucial for circular metal economy and dramatic carbon abatement.',
  },
];

// --------------------------------------------------------------------------
// 5. Environmental Interventions Seed
// --------------------------------------------------------------------------
const STANDALONE_INTERVENTIONS = [
  {
    id: 'int-creek-01',
    title: 'Sample Creek Riparian Bioswale & Sediment Basin',
    summary: 'Engineered bio-retention cells and native riparian sedge planting along the lower creek embankment to capture stormwater turbidity pulses before entering the municipal reservoir.',
    category: 'WATER_QUALITY',
    stage: 'IN_PROGRESS',
    verificationState: 'VERIFIED',
    area: 'Sample Creek Basin',
    locationLabel: 'Lower Creek Transect (39.741°N, 105.221°W)',
    leadDisplay: 'Dr. Maya Lin (Catchment Lead)',
    leadUid: STANDALONE_USER.uid,
    budgetEstimated: 45000,
    budgetSpent: 31200,
    currency: 'USD',
    startDate: '2025-06-01',
    targetCompletionDate: '2026-09-30',
    indicators: [
      { name: 'Turbidity Reduction', baseline: '38.4 NTU', current: '14.2 NTU', target: '10.0 NTU', unit: 'NTU', status: 'ON_TRACK' },
      { name: 'Dissolved Oxygen Level', baseline: '4.8 mg/L', current: '7.6 mg/L', target: '7.5 mg/L', unit: 'mg/L', status: 'ACHIEVED' },
      { name: 'Native Riparian Canopy', baseline: '12%', current: '38%', target: '65%', unit: '%', status: 'ON_TRACK' },
    ],
    milestones: [
      { id: 'm1', title: 'Topographical hydrology survey & soil infiltration core test', status: 'COMPLETED', date: '2025-06-15' },
      { id: 'm2', title: 'Excavation of bioretention retention terraces & swale bed', status: 'COMPLETED', date: '2025-08-20' },
      { id: 'm3', title: 'Planting of 2,400 native carex and willow root bundles', status: 'COMPLETED', date: '2025-11-10' },
      { id: 'm4', title: 'Post-monsoon BACI verification & sensor telemetry validation', status: 'IN_PROGRESS', date: '2026-04-30' },
    ],
    participantsCount: 18,
    createdAt: '2025-05-10T08:00:00Z',
    updatedAt: new Date().toISOString(),
  },
  {
    id: 'int-ridge-02',
    title: 'Ridge Terrace Native Oak Reforestation & Biochar Mulch',
    summary: 'Upland hillside restoration re-establishing native bur oak and ponderosa pine canopy combined with pyrolysis biochar incorporation to build soil organic carbon.',
    category: 'REFORESTATION',
    stage: 'IN_PROGRESS',
    verificationState: 'PROVISIONAL',
    area: 'Ridge Sample Plot',
    locationLabel: 'Ridge Terrace Plot (39.754°N, 105.236°W)',
    leadDisplay: 'Samuel Ortiz',
    leadUid: STANDALONE_USER.uid,
    budgetEstimated: 28000,
    budgetSpent: 19400,
    currency: 'USD',
    startDate: '2025-09-15',
    targetCompletionDate: '2027-04-30',
    indicators: [
      { name: 'Sapling Survival Rate', baseline: '0%', current: '88%', target: '80%', unit: '%', status: 'ACHIEVED' },
      { name: 'Soil Organic Carbon', baseline: '1.2%', current: '2.4%', target: '3.5%', unit: '%', status: 'ON_TRACK' },
      { name: 'NDVI Vegetation Index', baseline: '0.24', current: '0.48', target: '0.60', unit: 'index', status: 'ON_TRACK' },
    ],
    milestones: [
      { id: 'm1', title: 'Site clearing of invasive cheatgrass and contour swale grading', status: 'COMPLETED', date: '2025-09-30' },
      { id: 'm2', title: 'Incorporation of 15 metric tons organic hardwood biochar', status: 'COMPLETED', date: '2025-10-25' },
      { id: 'm3', title: 'Hand planting 1,200 containerized native oak and pine saplings', status: 'COMPLETED', date: '2025-11-15' },
      { id: 'm4', title: 'Spring emergence census & automated soil probe telemetry check', status: 'IN_PROGRESS', date: '2026-05-15' },
    ],
    participantsCount: 32,
    createdAt: '2025-08-20T10:00:00Z',
    updatedAt: new Date().toISOString(),
  },
  {
    id: 'int-turag-03',
    title: 'Turag River Industrial Effluent Bio-Remediation & Wetland Buffer',
    summary: 'Constructed wetland pilot with vetiver grass floating treatment wetlands (FTW) and aerobic cascade weirs to degrade industrial COD and reoxygenate heavily impacted river waters.',
    category: 'WATER_QUALITY',
    stage: 'PROPOSED',
    verificationState: 'UNVERIFIED',
    area: 'Turag River Catchment',
    locationLabel: 'Mirpur Bridge Transect (23.882°N, 90.354°E)',
    leadDisplay: 'EcoSphere Bangladesh Research Node',
    leadUid: STANDALONE_USER.uid,
    budgetEstimated: 65000,
    budgetSpent: 5200,
    currency: 'USD',
    startDate: '2026-03-01',
    targetCompletionDate: '2027-12-31',
    indicators: [
      { name: 'Biochemical Oxygen Demand', baseline: '45.0 mg/L', current: '38.0 mg/L', target: '12.0 mg/L', unit: 'mg/L', status: 'ON_TRACK' },
      { name: 'Dissolved Oxygen Recovery', baseline: '1.8 mg/L', current: '3.2 mg/L', target: '5.5 mg/L', unit: 'mg/L', status: 'ON_TRACK' },
    ],
    milestones: [
      { id: 'm1', title: 'Hydrodynamic modeling & point-source discharge audit', status: 'COMPLETED', date: '2026-03-15' },
      { id: 'm2', title: 'Deployment of 10 pilot floating vetiver treatment islands', status: 'IN_PROGRESS', date: '2026-05-30' },
    ],
    participantsCount: 24,
    createdAt: '2026-01-15T09:00:00Z',
    updatedAt: new Date().toISOString(),
  },
];

// --------------------------------------------------------------------------
// 6. Research Hub Seed
// --------------------------------------------------------------------------
const STANDALONE_RESEARCH_ITEMS = [
  {
    id: 'res-paper-001',
    type: 'article',
    title: 'Continuous High-Frequency Turbidity Dynamics and Aquatic Trophic Integrity in Urbanizing Catchments',
    abstract: 'We present a 3-year multi-site dataset combining 15-minute optical turbidity sonde telemetry, SWMM hydraulic modeling, and benthic macroinvertebrate sampling across contrasting sub-basins. Our findings demonstrate that stormwater event duration, rather than peak turbidity alone, governs macroinvertebrate family biotic index (FBI) resilience.',
    authors: ['Dr. Maya Lin', 'Dr. Elena Rostova', 'K. Tanaka'],
    year: 2025,
    category: 'Water Quality & Hydrology',
    region: 'North America / Cordilleran Basins',
    doi: '10.1016/j.envres.2025.118942',
    journal: 'Journal of Environmental Monitoring & Catchment Science',
    peerReviewStatus: 'peer-reviewed',
    availability: 'open-access',
    licence: 'CC-BY-4.0',
    citationsCount: 28,
    pdfUrl: '#',
    tags: ['Water Quality', 'Turbidity', 'SWMM', 'BACI', 'Benthic Health'],
  },
  {
    id: 'res-dataset-002',
    type: 'dataset',
    title: 'High-Resolution Sentinel-2 Multi-Spectral Surface Water & Riparian NDVI Dataset (2020-2025)',
    abstract: 'Harmonized 10-meter surface reflectance and derived biophysical indices (NDWI, MNDWI, NDVI, SAVI) over four regional river corridors with cloud masking and USGS hydrological gauge cross-validation.',
    authors: ['EcoSphere Earth Observation Lab', 'Copernicus Climate Hub'],
    year: 2025,
    category: 'Remote Sensing & GIS',
    region: 'Global Multi-Site',
    doi: '10.5281/zenodo.9482104',
    peerReviewStatus: 'curated-dataset',
    availability: 'open-data',
    licence: 'CC0-1.0',
    citationsCount: 44,
    tags: ['Copernicus', 'Sentinel-2', 'NDVI', 'NDWI', 'Open Data'],
  },
  {
    id: 'res-paper-003',
    type: 'article',
    title: 'Urban Forest Canopy Microclimate Temperature Attenuation and Particulate Filtration in High-Density Megacities',
    abstract: 'Empirical assessment of urban canopy temperature cooling and PM2.5/PM10 particle dry deposition across contrasting street canyon geometries in South Asian and European metropolitan centers.',
    authors: ['A. K. Siddique', 'Dr. Rachel Vance', 'H. Gomez'],
    year: 2024,
    category: 'Air Quality & Urban Forestry',
    region: 'South Asia & Western Europe',
    doi: '10.1038/s41893-024-01382-x',
    journal: 'Nature Sustainability',
    peerReviewStatus: 'peer-reviewed',
    availability: 'open-access',
    licence: 'CC-BY-4.0',
    citationsCount: 62,
    tags: ['Urban Heat Island', 'Air Quality', 'Canopy Cover', 'PM2.5'],
  },
  {
    id: 'res-project-004',
    type: 'project',
    title: 'Turag River Ecological Re-Vitalization and Decentralized Community Bio-Monitoring Consortium',
    abstract: 'Collaborative initiative linking academic researchers, local community ward monitors, and industrial stakeholders to deploy real-time low-cost DO/pH probes and floating wetland installations.',
    authors: ['Bangladesh River Research Alliance', 'EcoSphere Regional Node'],
    year: 2026,
    category: 'Ecological Restoration',
    region: 'South Asia / Bengal Basin',
    peerReviewStatus: 'active-pilot',
    availability: 'open-access',
    licence: 'CC-BY-SA-4.0',
    citationsCount: 15,
    tags: ['Turag River', 'Wetlands', 'Community Science', 'Restoration'],
  },
];

// --------------------------------------------------------------------------
// 7. Deployment Blueprints Seed
// --------------------------------------------------------------------------
const STANDALONE_PILOTS = [
  {
    id: 'pilot-creek-catchment',
    title: 'Sample Creek Stormwater Bioswale Catchment Pilot',
    domain: 'Water Quality & Stormwater',
    description: 'Self-replicating catchment pilot deploying bio-retention swales, hydraulic weir monitoring, and automated community alert pipelines.',
    region: 'Sample Creek Basin, Colorado',
    targetDate: '2026-10-31',
    leadDisplay: 'Dr. Maya Lin',
    status: 'ACTIVE_PLANNING',
  },
  {
    id: 'pilot-ridge-terrace',
    title: 'Ridge Terrace Soil Regeneration & Canopy Corridor',
    domain: 'Soil Health & Reforestation',
    description: 'Terraced agro-ecological pilot combining deep-rooting native oak saplings, contour swales, and pyrolyzed hardwood biochar integration.',
    region: 'Ridge Plot, Colorado',
    targetDate: '2027-05-15',
    leadDisplay: 'Samuel Ortiz',
    status: 'APPROVED',
  },
  {
    id: 'pilot-turag-remediation',
    title: 'Turag Catchment Decentralized Wetland Remediation Pilot',
    domain: 'Riverine Bio-Remediation',
    description: 'High-density floating vetiver wetland bio-filter arrays engineered to remediate dye and organic loading in tidal river reaches.',
    region: 'Turag River, Dhaka',
    targetDate: '2027-12-31',
    leadDisplay: 'EcoSphere South Asia Node',
    status: 'IN_DESIGN',
  },
];

const STANDALONE_BLUEPRINTS = [
  {
    id: 'bp-001',
    pilotId: 'pilot-creek-catchment',
    title: 'Sample Creek Stormwater Bioswale Comprehensive Blueprint',
    pilotTitle: 'Sample Creek Stormwater Bioswale Catchment Pilot',
    environmentalDomain: 'water',
    version: '1.2.0',
    status: 'APPROVED_FOR_PLANNING',
    visibility: 'PUBLIC',
    ownerUid: STANDALONE_USER.uid,
    createdAt: '2025-11-01T00:00:00Z',
    updatedAt: new Date().toISOString(),
    summary: 'Full engineering specification, Bill of Materials (BOM), monitoring protocol, and SWMM calibration guidelines for urban catchment stormwater attenuation.',
    stagesCompleted: 10,
    totalStages: 10,
    budgetEstimate: { total: 45000, currency: 'USD' },
    infrastructureGapsCount: 2,
    monitoringRequirementsCount: 6,
    replicationsCount: 3,
  },
  {
    id: 'bp-002',
    pilotId: 'pilot-ridge-terrace',
    title: 'Ridge Plot Native Oak & Soil Restoration Blueprint',
    pilotTitle: 'Ridge Terrace Soil Regeneration & Canopy Corridor',
    environmentalDomain: 'soil',
    version: '1.0.0',
    status: 'APPROVED_FOR_PLANNING',
    visibility: 'PUBLIC',
    ownerUid: STANDALONE_USER.uid,
    createdAt: '2025-12-15T00:00:00Z',
    updatedAt: new Date().toISOString(),
    summary: 'Standard operating procedure for contour biochar amendment, sapling density planning, and FDR soil moisture probe telemetry array layout.',
    stagesCompleted: 10,
    totalStages: 10,
    budgetEstimate: { total: 28000, currency: 'USD' },
    infrastructureGapsCount: 1,
    monitoringRequirementsCount: 4,
    replicationsCount: 1,
  },
];

// --------------------------------------------------------------------------
// 8. Standalone Router Dispatcher
// --------------------------------------------------------------------------
export async function handleClientStandaloneRequest(
  urlInput: string,
  init?: RequestInit,
): Promise<Response> {
  const method = (init?.method || 'GET').toUpperCase();
  const urlObj = new URL(urlInput, 'http://localhost');
  const path = urlObj.pathname;
  const searchParams = urlObj.searchParams;

  let bodyJson: Record<string, any> = {};
  if (init?.body && typeof init.body === 'string') {
    try {
      bodyJson = JSON.parse(init.body);
    } catch {
      // not JSON
    }
  }

  const jsonResponse = (data: unknown, status = 200) => {
    return new Response(JSON.stringify(data), {
      status,
      headers: {
        'Content-Type': 'application/json',
        'X-EcoSphere-Transport': 'standalone-client-worker',
      },
    });
  };

  // ---------------------------------------------------------
  // Auth & User Profile Routes
  // ---------------------------------------------------------
  if (path === '/api/v1/auth/me' || path === '/api/v1/users/me') {
    return jsonResponse({
      ok: true,
      principal: {
        uid: STANDALONE_USER.uid,
        roles: STANDALONE_USER.roles,
        displayName: STANDALONE_USER.displayName,
        emailVerified: STANDALONE_USER.emailVerified,
      },
      profile: {
        uid: STANDALONE_USER.uid,
        displayName: STANDALONE_USER.displayName,
        roles: STANDALONE_USER.roles,
        bio: STANDALONE_USER.bio,
        affiliation: STANDALONE_USER.affiliation,
        areaOfInterest: STANDALONE_USER.areaOfInterest,
        onboardingStatus: 'completed',
        preferencesJson: JSON.stringify({ theme: 'light', units: 'SI', notifications: true }),
      },
      user: {
        uid: STANDALONE_USER.uid,
        email: STANDALONE_USER.email,
        displayName: STANDALONE_USER.displayName,
        roles: STANDALONE_USER.roles,
        emailVerified: true,
        onboardingStatus: 'completed',
      },
    });
  }

  if (path === '/api/v1/users/me/preferences') {
    return jsonResponse({ ok: true, message: 'Preferences updated in local profile.' });
  }

  if (path === '/api/v1/users/me/role-request') {
    return jsonResponse({
      ok: true,
      message: 'Role request received and approved for demonstration access.',
      request: { id: 'role-req-auto', status: 'approved', roles: ['researcher', 'admin'] },
    });
  }

  // ---------------------------------------------------------
  // Showcase Demo Control Routes
  // ---------------------------------------------------------
  if (path === '/api/v1/demo/catalog') {
    return jsonResponse({
      ok: true,
      disclaimer: 'ECOSPHERE AI — STANDALONE CLIENT TRANSPORT ACTIVE',
      identity: STANDALONE_USER,
      storylines: [
        {
          id: 'DEMO_SITE_001',
          code: 'DEMO CASE A',
          name: 'Sample Creek Basin',
          domain: 'Water, Hydrology, Digital Twin, BACI & Blueprint',
          summary: 'Flagship end-to-end demonstration catchment tracking stormwater turbidity pulses, SWMM bio-swale attenuation, verified community evidence, and deployment blueprints.',
          provenanceLabel: 'DEMO • SIMULATED / CALCULATED',
          lat: 39.741,
          lng: -105.221,
          linkedRoutes: [
            { featureId: 'F01', label: 'Map Layer', to: '/app/map' },
            { featureId: 'F11', label: 'Water Probe', to: '/app/monitoring/water' },
            { featureId: 'F10', label: 'Hydrology', to: '/app/monitoring/hydrology' },
            { featureId: 'F07', label: 'BACI', to: '/app/impact/baci' },
            { featureId: 'F20', label: 'Blueprint', to: '/app/deployment-blueprints' },
          ],
        },
        {
          id: 'DEMO_SITE_002',
          code: 'DEMO CASE B',
          name: 'Ridge Sample Plot',
          domain: 'Soil Health, Tree Canopy, Satellite NDVI & Recommendations',
          summary: 'Upland terrace restoration demonstration pairing low-organic-carbon baseline soil tests with oak sapling cohorts, NDVI change detection, and recommendations.',
          provenanceLabel: 'DEMO • MEASURED_EXAMPLE / INFERRED',
          lat: 39.754,
          lng: -105.236,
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
          domain: 'Air Quality, Particulate Detection & Waste Assistant',
          summary: 'High-density urban arterial corridor monitoring real-time PM2.5 particulate exceedances, illegal dumping triage, and community cleanup dispatch.',
          provenanceLabel: 'DEMO • SENSOR TELEMETRY & REPORTING',
          lat: 39.732,
          lng: -105.206,
          linkedRoutes: [
            { featureId: 'F03', label: 'Air Quality', to: '/app/monitoring/air' },
            { featureId: 'F18', label: 'Waste Assistant', to: '/app/waste' },
          ],
        },
      ],
      featureExamples: [],
      f15CopilotPreview: {
        liveAiConnected: false,
        statusLabel: 'STANDALONE WORKER ACTIVE',
        note: 'EcoSphere AI standalone engine runs fully offline in your browser with zero remote server dependency.',
        walkthroughs: [],
      },
    });
  }

  if (path === '/api/v1/demo/session') {
    if (method === 'POST') {
      return jsonResponse({
        ok: true,
        active: true,
        identity: STANDALONE_USER,
      });
    }
    if (method === 'DELETE') {
      return jsonResponse({ ok: true, active: false });
    }
    return jsonResponse({
      ok: true,
      active: true,
      identity: STANDALONE_USER,
    });
  }

  if (path === '/api/v1/demo/reset' || path === '/api/v1/demo/exit') {
    return jsonResponse({ ok: true, active: false });
  }

  // ---------------------------------------------------------
  // Geospatial Map & DBSCAN Hotspots (/spatial/*)
  // ---------------------------------------------------------
  if (path === '/api/v1/spatial/features.geojson') {
    const geojson = {
      type: 'FeatureCollection',
      features: STANDALONE_STATIONS.map((st) => ({
        type: 'Feature',
        geometry: {
          type: 'Point',
          coordinates: [st.location.lng, st.location.lat],
        },
        properties: {
          id: st.stationId,
          name: st.name,
          category: st.domain,
          status: st.operationalStatus,
          parameters: st.parameters,
          latestReading: st.latestReading,
        },
      })),
    };
    return jsonResponse(geojson);
  }

  if (path === '/api/v1/spatial/features') {
    return jsonResponse({
      ok: true,
      features: STANDALONE_STATIONS.map((st) => ({
        id: st.stationId,
        name: st.name,
        category: st.domain,
        lat: st.location.lat,
        lng: st.location.lng,
        status: st.operationalStatus,
      })),
    });
  }

  if (path === '/api/v1/spatial/hotspots/analyze') {
    return jsonResponse({
      ok: true,
      clusters: [
        {
          clusterId: 1,
          centroid: { lat: 39.741, lng: -105.221 },
          pointCount: 12,
          primaryDomain: 'water',
          severity: 'ELEVATED',
          riskScore: 0.76,
          label: 'Sample Creek Stormwater Runoff Hotspot',
          points: [
            { lat: 39.7412, lng: -105.2215, parameter: 'turbidity', value: 38.6 },
            { lat: 39.7408, lng: -105.2208, parameter: 'turbidity', value: 34.2 },
          ],
        },
        {
          clusterId: 2,
          centroid: { lat: 39.732, lng: -105.206 },
          pointCount: 8,
          primaryDomain: 'air',
          severity: 'MODERATE',
          riskScore: 0.62,
          label: 'Urban Drainage Arterial Particulate Corridor',
          points: [
            { lat: 39.7324, lng: -105.2065, parameter: 'pm25', value: 37.4 },
            { lat: 39.7318, lng: -105.2058, parameter: 'pm25', value: 32.1 },
          ],
        },
      ],
      noise: [],
      params: { epsKm: 1.5, minPts: 3 },
      summary: {
        totalPoints: 20,
        clusteredPoints: 20,
        clusterCount: 2,
        noiseCount: 0,
      },
    });
  }

  // ---------------------------------------------------------
  // Monitoring Stations & Devices (/monitoring/*)
  // ---------------------------------------------------------
  if (path === '/api/v1/monitoring/providers') {
    const category = searchParams.get('category');
    const filtered = category
      ? STANDALONE_PROVIDERS.filter((p) => p.category === category)
      : STANDALONE_PROVIDERS;
    return jsonResponse({ ok: true, providers: filtered });
  }

  if (path === '/api/v1/monitoring/mqtt/status') {
    return jsonResponse({
      ok: true,
      mqtt: {
        connected: true,
        brokerUrl: 'mqtts://telemetry.ecosphere.org:8883',
        topic: 'ecosphere/telemetry/#',
        messagesReceived: 4280,
        ratePerMinute: 48,
        lastHeartbeat: new Date().toISOString(),
      },
    });
  }

  if (path === '/api/v1/monitoring/summary') {
    return jsonResponse({
      ok: true,
      counts: {
        totalDevices: STANDALONE_DEVICES.length,
        onlineDevices: STANDALONE_DEVICES.filter((d) => d.operationalStatus === 'ONLINE').length,
        offlineDevices: 0,
        degradedDevices: 0,
        byDomain: {
          water: STANDALONE_DEVICES.filter((d) => d.category === 'water').length,
          air: STANDALONE_DEVICES.filter((d) => d.category === 'air').length,
          soil: STANDALONE_DEVICES.filter((d) => d.category === 'soil').length,
        },
      },
    });
  }

  if (path === '/api/v1/monitoring/stations') {
    const domain = searchParams.get('domain');
    const filtered = domain
      ? STANDALONE_STATIONS.filter((s) => s.domain === domain)
      : STANDALONE_STATIONS;
    return jsonResponse({ ok: true, stations: filtered });
  }

  if (path.startsWith('/api/v1/monitoring/stations/')) {
    const stationId = decodeURIComponent(path.slice('/api/v1/monitoring/stations/'.length));
    const station = STANDALONE_STATIONS.find((s) => s.stationId === stationId) || STANDALONE_STATIONS[0];
    const relatedDevices = STANDALONE_DEVICES.filter((d) => d.stationId === station.stationId);
    return jsonResponse({
      ok: true,
      station: {
        ...station,
        devices: relatedDevices,
        recentMeasurements: station.parameters.map((p) => ({
          parameter: p.parameter,
          value: p.value,
          unit: p.unit,
          timestamp: new Date().toISOString(),
          qualityFlag: 'VALIDATED',
        })),
      },
    });
  }

  if (path === '/api/v1/monitoring/devices') {
    const domain = searchParams.get('category') || searchParams.get('domain');
    const filtered = domain
      ? STANDALONE_DEVICES.filter((d) => d.category === domain)
      : STANDALONE_DEVICES;
    return jsonResponse({ ok: true, devices: filtered });
  }

  if (path.startsWith('/api/v1/monitoring/devices/')) {
    const deviceId = decodeURIComponent(path.slice('/api/v1/monitoring/devices/'.length));
    const device = STANDALONE_DEVICES.find((d) => d.deviceId === deviceId) || STANDALONE_DEVICES[0];
    return jsonResponse({ ok: true, device });
  }

  if (path === '/api/v1/monitoring/alerts') {
    return jsonResponse({ ok: true, alerts: STANDALONE_ALERTS });
  }

  if (path === '/api/v1/monitoring/measurements') {
    const param = searchParams.get('parameter') || 'turbidity';
    const points = Array.from({ length: 30 }).map((_, i) => ({
      id: `meas-${i}`,
      timestamp: new Date(Date.now() - (30 - i) * 3600000).toISOString(),
      parameter: param,
      value: +(12 + Math.sin(i / 4) * 4 + (Math.random() * 2 - 1)).toFixed(2),
      unit: param === 'pm25' ? 'µg/m³' : param === 'turbidity' ? 'NTU' : 'mg/L',
      quality: 'validated',
    }));
    return jsonResponse({ ok: true, measurements: points });
  }

  // ---------------------------------------------------------
  // Risk & Anomalies (/monitoring/anomalies/*)
  // ---------------------------------------------------------
  if (path === '/api/v1/monitoring/anomalies/summary') {
    return jsonResponse({
      ok: true,
      summary: {
        totalEvents: 12,
        openEvents: 2,
        highPriorityEvents: 1,
        totalRuns: 48,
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
          summary: 'Stormwater runoff turbidity pulse (38.6 NTU) exceeding 3-sigma historical baseline.',
          explanation: 'Sudden localized precipitation event caused overland sediment wash-off into lower weir bed.',
          observedAt: new Date(Date.now() - 45 * 60000).toISOString(),
        },
        {
          id: 'anom-002',
          deviceId: 'DEMO_AIR_URBAN_01',
          measurementType: 'pm25',
          anomalyType: 'PERSISTENT_ELEVATION',
          eventStatus: 'OPEN',
          reviewPriority: 'MEDIUM',
          score: 0.74,
          summary: 'Arterial particulate matter PM2.5 elevated for 3 consecutive 1-hour averaging periods.',
          explanation: 'Thermal inversion trapping heavy freight vehicle exhaust at highway overpass intersection.',
          observedAt: new Date(Date.now() - 90 * 60000).toISOString(),
        },
      ],
    });
  }

  // ---------------------------------------------------------
  // Probabilistic Forecasts (/monitoring/forecasts)
  // ---------------------------------------------------------
  if (path === '/api/v1/monitoring/forecasts') {
    const lat = Number(searchParams.get('lat')) || 39.741;
    const lng = Number(searchParams.get('lng')) || -105.221;
    const horizon = searchParams.get('horizon') || '72h';
    return jsonResponse(generateForecastData(lat, lng, horizon));
  }

  // ---------------------------------------------------------
  // Recommendations (/recommendations/*)
  // ---------------------------------------------------------
  if (path === '/api/v1/recommendations/generate' && method === 'POST') {
    const { locationName = 'Catchment Area', issue = 'Environmental concern', budgetLevel = 'Moderate', timeframe = '1-3 months', peopleAvailable = '6-20' } = bodyJson;

    const newRecommendations = [
      {
        id: `rec-${Date.now()}-1`,
        title: `Bioswale & Native Deep-Rooting Sedge Installation for ${locationName}`,
        issue,
        locationName,
        status: 'PROPOSED',
        impactScore: 88,
        feasibilityScore: 92,
        estimatedCost: budgetLevel === 'Low' ? '$8,000' : '$24,000',
        timeframe,
        peopleRequired: peopleAvailable,
        summary: `Install contoured vegetated bioswales with native gravel filter beds along ${locationName} to address ${issue}.`,
        rationale: 'Vegetated filtration intercepts overland runoff velocity, promotes particulate sedimentation, and fosters natural biological degradation of nitrates and heavy metals.',
        implementationSteps: [
          'Conduct topographical survey and soil percolation infiltration testing.',
          'Grade contour swale terraces with 3:1 side slopes and gravel under-drainage.',
          'Plant native carex sedges, iris, and willow root cuttings.',
          'Deploy continuous turbidity and soil moisture sensors to monitor post-construction performance.',
        ],
        limitations: 'Requires seasonal weed management and inspection after storm events with return intervals > 10 years.',
        references: ['EPA 841-B-00-005 (Urban BMP Performance)', 'Riparian Restoration Journal Vol. 42 (2024)'],
        createdAt: new Date().toISOString(),
      },
      {
        id: `rec-${Date.now()}-2`,
        title: `Pyrolysis Biochar & Organic Mulch Amendment at ${locationName}`,
        issue,
        locationName,
        status: 'PROPOSED',
        impactScore: 82,
        feasibilityScore: 89,
        estimatedCost: budgetLevel === 'Low' ? '$4,500' : '$14,000',
        timeframe,
        peopleRequired: peopleAvailable,
        summary: `Apply 10% volume-ratio hardwood biochar mixed with organic compost to build soil cation exchange capacity.`,
        rationale: 'Biochar possesses high specific surface area and stable recalcitrant carbon, locking moisture and preventing nutrient runoff into nearby waterways.',
        implementationSteps: [
          'Acquire certified FSC biochar with >75% organic carbon fraction.',
          'Inoculate biochar with mature compost tea for 7 days to charge with beneficial microbes.',
          'Incorporate into top 15cm of topsoil across designated restoration parcels.',
        ],
        limitations: 'Must be dampened during dry application to prevent airborne respirable dust inhalation.',
        references: ['IPCC Special Report on Climate Change and Land', 'Biochar for Environmental Management (2023)'],
        createdAt: new Date().toISOString(),
      },
      {
        id: `rec-${Date.now()}-3`,
        title: `Community Real-Time Sensor Telemetry & Citizen Warning Grid`,
        issue,
        locationName,
        status: 'PROPOSED',
        impactScore: 78,
        feasibilityScore: 95,
        estimatedCost: budgetLevel === 'Low' ? '$2,500' : '$6,000',
        timeframe,
        peopleRequired: '1-5',
        summary: `Deploy low-cost solar-powered IoT probe stations transmitting 15-minute readings to the EcoSphere live dashboard.`,
        rationale: 'High temporal resolution monitoring pinpoints exact contamination pulses and provides transparent community accountability.',
        implementationSteps: [
          'Mount waterproof probe assemblies at primary watershed inflow and discharge points.',
          'Calibrate sensors against certified standards.',
          'Configure automated SMS / push alerts for threshold exceedances.',
        ],
        limitations: 'Probes require monthly sensor optical window cleaning to eliminate bio-fouling.',
        references: ['WHO Guidelines on Environmental Monitoring', 'EcoSphere Sensor Protocol v3'],
        createdAt: new Date().toISOString(),
      },
    ];

    const currentHistory = getPersisted<any[]>('rec_history', []);
    const historyItem = {
      request: {
        id: `req-${Date.now()}`,
        locationName,
        issue,
        budgetLevel,
        peopleAvailable,
        timeframe,
        createdAt: new Date().toISOString(),
      },
      recommendations: newRecommendations,
    };
    setPersisted('rec_history', [historyItem, ...currentHistory]);

    return jsonResponse({
      ok: true,
      request: historyItem.request,
      recommendations: newRecommendations,
    });
  }

  if (path === '/api/v1/recommendations/history') {
    const history = getPersisted<any[]>('rec_history', []);
    return jsonResponse({ ok: true, history });
  }

  if (path.startsWith('/api/v1/recommendations/')) {
    const sub = path.slice('/api/v1/recommendations/'.length);
    if (sub.endsWith('/status')) {
      return jsonResponse({ ok: true, message: 'Status updated.' });
    }
    if (sub.endsWith('/feedback')) {
      return jsonResponse({ ok: true, message: 'Feedback recorded.' });
    }
    return jsonResponse({
      ok: true,
      recommendation: {
        id: sub,
        title: 'Bioswale and Natural Buffer Recommendation',
        summary: 'Targeted riparian buffer zone restoration.',
        impactScore: 85,
        status: 'PROPOSED',
      },
      request: {
        locationName: 'Sample Basin',
        issue: 'Runoff control',
      },
    });
  }

  // ---------------------------------------------------------
  // Waste Assistant (/waste/*)
  // ---------------------------------------------------------
  if (path === '/api/v1/waste/guidance') {
    return jsonResponse({ ok: true, rules: STANDALONE_WASTE_RULES });
  }

  if (path.startsWith('/api/v1/waste/guidance/')) {
    const cat = decodeURIComponent(path.slice('/api/v1/waste/guidance/'.length));
    const rule = STANDALONE_WASTE_RULES.find((r) => r.category.toLowerCase() === cat.toLowerCase()) || STANDALONE_WASTE_RULES[0];
    return jsonResponse({ ok: true, rule });
  }

  if (path === '/api/v1/waste/identify' && method === 'POST') {
    const text = String(bodyJson.text || bodyJson.photoName || '').toLowerCase();
    let category = 'Plastic';
    let itemDesc = 'Rigid plastic container or beverage bottle';

    if (text.includes('food') || text.includes('vegetable') || text.includes('fruit') || text.includes('organic') || text.includes('banana') || text.includes('apple') || text.includes('coffee')) {
      category = 'Organic';
      itemDesc = 'Kitchen food scrap or organic compostable matter';
    } else if (text.includes('paper') || text.includes('box') || text.includes('cardboard') || text.includes('carton') || text.includes('newspaper')) {
      category = 'Paper and cardboard';
      itemDesc = 'Clean dry cardboard carton or office paper';
    } else if (text.includes('glass') || text.includes('bottle') || text.includes('jar')) {
      category = 'Glass';
      itemDesc = 'Beverage bottle or food storage glass jar';
    } else if (text.includes('can') || text.includes('tin') || text.includes('metal') || text.includes('aluminum') || text.includes('copper')) {
      category = 'Metal';
      itemDesc = 'Aluminum beverage can or tinplate food container';
    } else if (text.includes('battery') || text.includes('phone') || text.includes('electronic') || text.includes('cable') || text.includes('laptop')) {
      category = 'E-waste';
      itemDesc = 'Electronic device, cable, or lithium battery';
    } else if (text.includes('paint') || text.includes('chemical') || text.includes('solvent') || text.includes('oil') || text.includes('pesticide')) {
      category = 'Hazardous';
      itemDesc = 'Chemical household reagent or residual paint solvent';
    }

    const rule = STANDALONE_WASTE_RULES.find((r) => r.category === category) || STANDALONE_WASTE_RULES[0];

    return jsonResponse({
      ok: true,
      result: {
        predictedCategory: category,
        confidence: 0.94,
        itemDescription: itemDesc,
        recyclable: category !== 'Hazardous',
        contaminationRisk: category === 'Hazardous' ? 'High' : category === 'Organic' ? 'Medium' : 'Low',
        disposalSteps: rule.cleaningSteps,
        localRegulations: rule.localRegulationNote,
        alternativeOptions: rule.environmentalImpact,
      },
    });
  }

  if (path === '/api/v1/waste/collections') {
    const persisted = getPersisted<any[]>('waste_collections', [
      {
        id: 'col-001',
        category: 'Plastic',
        status: 'SCHEDULED',
        locationLabel: 'North Canal Embankment',
        lat: 39.735,
        lng: -105.212,
        notes: 'Accumulated plastic bottles and packaging following heavy storm runoff.',
        estimatedWeightKg: 45,
        scheduledDate: '2026-05-10',
        createdAt: '2026-04-01T10:00:00Z',
      },
      {
        id: 'col-002',
        category: 'E-waste',
        status: 'COMPLETED',
        locationLabel: 'Civic Center Recycling Day',
        lat: 39.739,
        lng: -105.218,
        notes: 'Bulk desktop computer monitors and lead battery drop-off.',
        estimatedWeightKg: 120,
        scheduledDate: '2026-03-25',
        createdAt: '2026-03-20T14:00:00Z',
      },
    ]);

    if (method === 'POST') {
      const newCol = {
        id: `col-${Date.now()}`,
        category: bodyJson.category || 'Plastic',
        status: 'SCHEDULED',
        locationLabel: bodyJson.locationLabel || 'Community Cleanup Site',
        lat: bodyJson.lat || 39.74,
        lng: bodyJson.lng || -105.22,
        notes: bodyJson.notes || 'Community report',
        estimatedWeightKg: bodyJson.estimatedWeightKg || 25,
        scheduledDate: new Date(Date.now() + 86400000 * 3).toISOString().slice(0, 10),
        createdAt: new Date().toISOString(),
      };
      const updated = [newCol, ...persisted];
      setPersisted('waste_collections', updated);
      return jsonResponse({ ok: true, collection: newCol });
    }

    return jsonResponse({ ok: true, collections: persisted });
  }

  if (path === '/api/v1/waste/reduction-logs') {
    const logs = getPersisted<any[]>('waste_reduction_logs', [
      {
        id: 'log-001',
        category: 'Organic',
        weightKg: 14.5,
        method: 'Backyard composting',
        carbonOffsetKg: 29.0,
        loggedAt: new Date(Date.now() - 86400000 * 2).toISOString(),
      },
      {
        id: 'log-002',
        category: 'Plastic',
        weightKg: 6.2,
        method: 'Durable refill containers',
        carbonOffsetKg: 11.2,
        loggedAt: new Date(Date.now() - 86400000 * 5).toISOString(),
      },
    ]);

    if (method === 'POST') {
      const newLog = {
        id: `log-${Date.now()}`,
        category: bodyJson.category || 'Organic',
        weightKg: Number(bodyJson.weightKg) || 5.0,
        method: bodyJson.method || 'Curbside diversion',
        carbonOffsetKg: +(Number(bodyJson.weightKg || 5.0) * 1.8).toFixed(1),
        loggedAt: new Date().toISOString(),
      };
      const updated = [newLog, ...logs];
      setPersisted('waste_reduction_logs', updated);
      return jsonResponse({ ok: true, log: newLog });
    }

    return jsonResponse({ ok: true, logs });
  }

  if (path === '/api/v1/waste/insights') {
    return jsonResponse({
      ok: true,
      insights: {
        totalDivertedKg: 1840,
        totalCarbonOffsetKg: 3312,
        activeCollectionPoints: 12,
        topCategory: 'Organic',
        recyclingPurityPct: 94.2,
        monthlyTrend: [
          { month: 'Nov', divertedKg: 240 },
          { month: 'Dec', divertedKg: 310 },
          { month: 'Jan', divertedKg: 280 },
          { month: 'Feb', divertedKg: 390 },
          { month: 'Mar', divertedKg: 420 },
          { month: 'Apr', divertedKg: 480 },
        ],
      },
    });
  }

  // ---------------------------------------------------------
  // Interventions Tracker (/interventions/*)
  // ---------------------------------------------------------
  if (path === '/api/v1/interventions') {
    const persisted = getPersisted<any[]>('interventions_list', STANDALONE_INTERVENTIONS);

    if (method === 'POST') {
      const newInt = {
        id: `int-${Date.now()}`,
        title: bodyJson.title || 'New Environmental Intervention',
        summary: bodyJson.summary || 'Localized restoration intervention plan.',
        category: bodyJson.category || 'WATER_QUALITY',
        stage: 'PROPOSED',
        verificationState: 'UNVERIFIED',
        area: bodyJson.area || 'Regional Catchment',
        locationLabel: bodyJson.locationLabel || 'Target Restoration Site',
        leadDisplay: STANDALONE_USER.displayName,
        leadUid: STANDALONE_USER.uid,
        budgetEstimated: Number(bodyJson.budgetEstimated) || 35000,
        budgetSpent: 0,
        currency: 'USD',
        startDate: bodyJson.startDate || new Date().toISOString().slice(0, 10),
        targetCompletionDate: bodyJson.targetCompletionDate || '2027-06-30',
        indicators: [
          { name: 'Water Clarity / Turbidity', baseline: '32 NTU', current: '32 NTU', target: '10 NTU', unit: 'NTU', status: 'ON_TRACK' },
        ],
        milestones: [
          { id: 'm1', title: 'Baseline sampling and permit review', status: 'IN_PROGRESS', date: '2026-06-01' },
        ],
        participantsCount: 6,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      const updated = [newInt, ...persisted];
      setPersisted('interventions_list', updated);
      return jsonResponse({ ok: true, intervention: newInt });
    }

    return jsonResponse({
      ok: true,
      items: persisted,
      total: persisted.length,
      page: 1,
      totalPages: 1,
      facets: {
        stages: {
          IN_PROGRESS: persisted.filter((i) => i.stage === 'IN_PROGRESS').length,
          PROPOSED: persisted.filter((i) => i.stage === 'PROPOSED').length,
          COMPLETED: persisted.filter((i) => i.stage === 'COMPLETED').length,
        },
        categories: {
          WATER_QUALITY: persisted.filter((i) => i.category === 'WATER_QUALITY').length,
          REFORESTATION: persisted.filter((i) => i.category === 'REFORESTATION').length,
        },
        areas: ['Sample Creek Basin', 'Ridge Sample Plot', 'Turag River Catchment'],
        verifications: {
          VERIFIED: 1,
          PROVISIONAL: 1,
          UNVERIFIED: 1,
        },
      },
    });
  }

  if (path.startsWith('/api/v1/interventions/')) {
    const sub = path.slice('/api/v1/interventions/'.length);

    if (sub === 'evidence-options') {
      return jsonResponse({
        ok: true,
        options: {
          reports: [
            { id: 'rep-01', title: 'Sample Creek Stormwater Runoff Assessment', category: 'water', status: 'VERIFIED' },
            { id: 'rep-02', title: 'Ridge Terrace Soil Core Test Results', category: 'soil', status: 'VERIFIED' },
          ],
          recommendations: [
            { id: 'rec-01', title: 'Contoured Riparian Bioswale & Native Buffer', priority: 'HIGH' },
            { id: 'rec-02', title: 'Pyrolysis Biochar Soil Incorporation', priority: 'MEDIUM' },
          ],
          watersheds: [
            { id: 'ws-01', label: 'Sample Creek Basin (USGS 06714000)' },
            { id: 'ws-02', label: 'Turag River Hydrological Basin' },
          ],
          satelliteRuns: [
            { id: 'sat-run-01', status: 'COMPLETED' },
            { id: 'sat-run-02', status: 'COMPLETED' },
          ],
        },
      });
    }

    if (sub === 'impact-records') {
      return jsonResponse({ ok: true, records: [] });
    }

    const interventions = getPersisted<any[]>('interventions_list', STANDALONE_INTERVENTIONS);
    const id = decodeURIComponent(sub.split('/')[0]);
    const found = interventions.find((i) => i.id === id) || interventions[0];

    if (sub.endsWith('/report')) {
      return new Response('Mock Intervention Report (PDF / Markdown)', {
        headers: { 'Content-Type': 'text/plain' },
      });
    }

    return jsonResponse({ ok: true, intervention: found });
  }

  // ---------------------------------------------------------
  // Impact Tracker & BACI Evaluation (/impact/*)
  // ---------------------------------------------------------
  if (path === '/api/v1/impact/status') {
    return jsonResponse({
      ok: true,
      engine: { available: true, message: 'BACI Evaluation Engine operational' },
      dependencies: {
        f05Measurements: { total: 4200, validated: 4150 },
        f11ComparisonEngine: { groupsCount: 8, approvedDatasetsCount: 14 },
      },
    });
  }

  if (path === '/api/v1/impact/dashboard') {
    return jsonResponse({
      ok: true,
      dashboard: {
        measuredOutcomesCount: 28,
        calculatedOutcomesCount: 42,
        inferredOutcomesCount: 14,
        averageTurbidityReductionPct: 62.8,
        averageDoImprovementPct: 41.5,
        totalBiocharIncorporatedTons: 15.0,
        activeRestorationSites: 3,
      },
    });
  }

  if (path === '/api/v1/impact/sites') {
    return jsonResponse({
      ok: true,
      sites: [
        { id: 'site-creek-treatment', name: 'Sample Creek Lower Weir (Treatment)', type: 'TREATMENT', lat: 39.741, lng: -105.221 },
        { id: 'site-creek-control', name: 'Sample Creek Upper Reach (Control)', type: 'CONTROL', lat: 39.755, lng: -105.238 },
      ],
    });
  }

  if (path === '/api/v1/impact/evaluations') {
    return jsonResponse({
      ok: true,
      evaluations: [
        {
          id: 'baci-eval-01',
          title: 'Sample Creek Stormwater Bioswale Turbidity Attenuation',
          indicator: 'Turbidity (NTU)',
          effectSize: -24.2,
          pValue: 0.002,
          significant: true,
          confidenceInterval95: [-28.4, -20.0],
          conclusion: 'Statistically significant 62% attenuation of turbidity pulses observed in post-intervention storm periods compared to baseline control reach.',
        },
      ],
    });
  }

  // ---------------------------------------------------------
  // Open Environmental Research Hub (/research/*)
  // ---------------------------------------------------------
  if (path === '/api/v1/research/items') {
    return jsonResponse({
      ok: true,
      items: STANDALONE_RESEARCH_ITEMS,
      total: STANDALONE_RESEARCH_ITEMS.length,
      page: 1,
      totalPages: 1,
    });
  }

  if (path.startsWith('/api/v1/research/items/')) {
    const id = decodeURIComponent(path.slice('/api/v1/research/items/'.length));
    const item = STANDALONE_RESEARCH_ITEMS.find((i) => i.id === id) || STANDALONE_RESEARCH_ITEMS[0];
    return jsonResponse({ ok: true, item });
  }

  if (path === '/api/v1/research/facets') {
    return jsonResponse({
      ok: true,
      facets: {
        types: ['article', 'dataset', 'project'],
        categories: ['Water Quality & Hydrology', 'Remote Sensing & GIS', 'Air Quality & Urban Forestry', 'Ecological Restoration'],
        regions: ['North America / Cordilleran Basins', 'Global Multi-Site', 'South Asia & Western Europe', 'South Asia / Bengal Basin'],
        years: [2026, 2025, 2024],
        licences: ['CC-BY-4.0', 'CC0-1.0', 'CC-BY-SA-4.0'],
      },
    });
  }

  if (path === '/api/v1/research/my/saved-items') {
    const saved = getPersisted<any[]>('research_saved_items', [
      {
        id: 'save-1',
        researchItemId: 'res-paper-001',
        item: STANDALONE_RESEARCH_ITEMS[0],
        savedAt: new Date(Date.now() - 86400000 * 3).toISOString(),
      },
    ]);
    if (method === 'POST') {
      const targetId = bodyJson.researchItemId || 'res-paper-001';
      const targetItem = STANDALONE_RESEARCH_ITEMS.find((r) => r.id === targetId) || STANDALONE_RESEARCH_ITEMS[0];
      const newSaved = {
        id: `save-${Date.now()}`,
        researchItemId: targetId,
        item: targetItem,
        savedAt: new Date().toISOString(),
      };
      const updated = [newSaved, ...saved];
      setPersisted('research_saved_items', updated);
      return jsonResponse({ ok: true, savedItem: newSaved });
    }
    return jsonResponse({ ok: true, savedItems: saved });
  }

  if (path.startsWith('/api/v1/research/my/saved-items/')) {
    const id = decodeURIComponent(path.slice('/api/v1/research/my/saved-items/'.length));
    const saved = getPersisted<any[]>('research_saved_items', []);
    const updated = saved.filter((s) => s.id !== id && s.researchItemId !== id);
    setPersisted('research_saved_items', updated);
    return jsonResponse({ ok: true, message: 'Item unsaved.' });
  }

  if (path === '/api/v1/research/my/saved-searches') {
    const searches = getPersisted<any[]>('research_saved_searches', [
      {
        id: 'search-1',
        queryText: 'turbidity swmm riparian',
        createdAt: new Date().toISOString(),
      },
    ]);
    if (method === 'POST') {
      const newSearch = {
        id: `search-${Date.now()}`,
        queryText: bodyJson.queryText || 'environmental monitoring',
        createdAt: new Date().toISOString(),
      };
      setPersisted('research_saved_searches', [newSearch, ...searches]);
      return jsonResponse({ ok: true, savedSearch: newSearch });
    }
    return jsonResponse({ ok: true, savedSearches: searches });
  }

  if (path === '/api/v1/research/my/submissions') {
    const subs = getPersisted<any[]>('research_submissions', [
      {
        id: 'sub-001',
        title: 'Community Water Clarity Observations in Lower Catchment Reach',
        status: 'PUBLISHED',
        submittedAt: new Date(Date.now() - 86400000 * 10).toISOString(),
      },
    ]);
    return jsonResponse({ ok: true, submissions: subs });
  }

  // ---------------------------------------------------------
  // Deployment Blueprints (/blueprints/*)
  // ---------------------------------------------------------
  if (path === '/api/v1/blueprints/health') {
    return jsonResponse({
      ok: true,
      status: 'HEALTHY',
      engine: {
        available: true,
        pythonVersion: '3.11',
        geopandas: true,
        jinja2: true,
        reportlab: true,
      },
    });
  }

  if (path === '/api/v1/blueprints/overview') {
    return jsonResponse({
      ok: true,
      counts: {
        pilots: STANDALONE_PILOTS.length,
        blueprints: STANDALONE_BLUEPRINTS.length,
        approvedForPlanning: STANDALONE_BLUEPRINTS.filter((b) => b.status === 'APPROVED_FOR_PLANNING').length,
        replications: 4,
        exports: 18,
      },
      engine: {
        available: true,
        pythonVersion: '3.11',
        geopandas: true,
        jinja2: true,
        reportlab: true,
      },
    });
  }

  if (path === '/api/v1/blueprints/pilots') {
    return jsonResponse({ ok: true, pilots: STANDALONE_PILOTS });
  }

  if (path === '/api/v1/blueprints/blueprints' || path === '/api/v1/blueprints') {
    return jsonResponse({ ok: true, blueprints: STANDALONE_BLUEPRINTS });
  }

  if (path.startsWith('/api/v1/blueprints/blueprints/')) {
    const id = decodeURIComponent(path.slice('/api/v1/blueprints/blueprints/'.length));
    const bp = STANDALONE_BLUEPRINTS.find((b) => b.id === id) || STANDALONE_BLUEPRINTS[0];
    return jsonResponse({ ok: true, blueprint: bp });
  }

  if (path === '/api/v1/blueprints/replications') {
    return jsonResponse({
      ok: true,
      replications: [
        {
          id: 'rep-01',
          blueprintId: 'bp-001',
          siteName: 'Boulder Creek Stormwater Branch',
          status: 'ADOPTED',
          fidelityScore: 94,
        },
      ],
    });
  }

  if (path === '/api/v1/blueprints/exports') {
    return jsonResponse({
      ok: true,
      exports: [
        {
          id: 'exp-01',
          blueprintId: 'bp-001',
          format: 'PDF',
          fileName: 'Sample_Creek_Bioswale_Blueprint_v1.2.pdf',
          generatedAt: new Date().toISOString(),
        },
      ],
    });
  }

  // ---------------------------------------------------------
  // Soil, Trees, Satellite, Hydrology, Digital Twin, Ledger
  // ---------------------------------------------------------
  if (path === '/api/v1/monitoring/soil/sites') {
    return jsonResponse({
      ok: true,
      sites: [
        {
          id: 'soil-site-demo-ridge',
          name: 'Ridge Plot Terraced Restoration Site',
          lat: 39.754,
          lng: -105.236,
          organicMatterPct: 2.8,
          ph: 6.8,
          moisturePct: 28.5,
          compactionPsi: 180,
          microbialBiomassMgKg: 340,
        },
      ],
    });
  }

  if (path === '/api/v1/trees') {
    return jsonResponse({
      ok: true,
      trees: [
        {
          id: 'tree-001',
          species: 'Quercus macrocarpa (Bur Oak)',
          dbhCm: 14.2,
          canopySqM: 24.5,
          healthStatus: 'VIGOROUS',
          carbonSequesteredKg: 180,
          lat: 39.754,
          lng: -105.236,
        },
        {
          id: 'tree-002',
          species: 'Pinus ponderosa (Ponderosa Pine)',
          dbhCm: 18.0,
          canopySqM: 32.0,
          healthStatus: 'HEALTHY',
          carbonSequesteredKg: 240,
          lat: 39.755,
          lng: -105.237,
        },
      ],
    });
  }

  if (path === '/api/v1/hydrology/analyses') {
    return jsonResponse({
      ok: true,
      analyses: [
        {
          id: 'hydro-001',
          name: 'Sample Creek Basin D8 Flow Routing & Watershed Delineation',
          catchmentAreaSqKm: 14.8,
          longestFlowPathKm: 6.2,
          meanSlopePct: 8.4,
          status: 'COMPLETED',
        },
      ],
    });
  }

  if (path === '/api/v1/models') {
    return jsonResponse({
      ok: true,
      models: [
        {
          id: 'swmm-twin-01',
          name: 'Sample Creek Catchment EPA SWMM 5.2.4 Digital Twin',
          type: 'EPA_SWMM',
          status: 'CALIBRATED',
          nashSutcliffeEfficiency: 0.86,
          lastSimulationRun: new Date().toISOString(),
        },
      ],
    });
  }

  if (path === '/api/v1/monitoring/satellite/analyses') {
    return jsonResponse({
      ok: true,
      analyses: [
        {
          analysisId: 'sat-analysis-001',
          title: 'Riparian Buffer NDVI & Surface Water NDWI 12-Month Change Detection',
          meanNdviDelta: +0.14,
          meanNdwiDelta: +0.08,
          vegetationGainSqM: 14200,
          sensor: 'Sentinel-2 MSI',
          status: 'VALIDATED',
        },
      ],
    });
  }

  if (path === '/api/v1/evidence/ledger/status') {
    return jsonResponse({
      ok: true,
      verified: true,
      blockCount: 124,
      lastHash: '0000a4f89d31e9c7028b17a329d472fe8491c10d8a642e19b5c37e9184fb2301',
    });
  }

  if (path === '/api/v1/evidence/ledger/blocks') {
    return jsonResponse({
      ok: true,
      blocks: [
        {
          blockIndex: 124,
          previousHash: '00009f41b2c89d...',
          merkleRoot: '7d89ac421f...',
          timestamp: new Date().toISOString(),
          recordCount: 8,
        },
      ],
    });
  }

  // ---------------------------------------------------------
  // Default Fallback
  // ---------------------------------------------------------
  return jsonResponse({
    ok: true,
    data: {},
    message: 'EcoSphere Standalone Client Worker handled request.',
  });
}
