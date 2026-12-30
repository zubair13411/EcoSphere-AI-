import crypto from 'node:crypto';
import type { BackendDatabase } from '../db';
import type { CollaborationPgDatabase } from '../collaboration/pgDatabase';
import { hashPasswordArgon2id } from '../collaboration/collaborationAuth';
import { SpatialRepository } from '../spatial/spatialRepository';
import { TreeRepository } from '../trees/treeRepository';
import { WasteRepository } from '../waste/wasteRepository';
import { SoilRepository } from '../soil/soilRepository';
import { ScienceRepository } from '../science/scienceRepository';
import { DigitalTwinRepository } from '../digitalTwin/digitalTwinRepository';
import { ImpactRepository } from '../impact/impactRepository';
import { InterventionRepository } from '../interventions/interventionRepository';
import { ComparisonRepository } from '../comparison/comparisonRepository';
import { RecommendationRepository } from '../recommendations/recommendationRepository';
import { AnomalyRepository } from '../anomaly/anomalyRepository';
import { ResearchRepository } from '../research/researchRepository';
import { SatelliteRepository } from '../satellite/satelliteRepository';
import { HydrologyRepository } from '../hydrology/hydrologyRepository';
import { LedgerService } from '../ledger/ledgerService';
import { BlueprintRepository } from '../blueprints/blueprintRepository';
import { evaluateReviewerConsensus } from '../../features/verification/consensusEngine';
import { assessReportEvidence } from '../../features/verification/evidenceAssessmentEngine';
import { calculateEnvironmentalTrustScore } from '../../features/verification/trustScoreEngine';
import { SHOWCASE_USER_IDENTITY } from './demoSession';
import type { ApiReportSummary, EnvironmentalDeviceRecord, StoredMeasurementRecord } from '../types';

export const DEMO_DISCLAIMER_BANNER = 'ECOSPHERE AI — DEMONSTRATION DATA — NOT A REAL ENVIRONMENTAL RECORD';

export interface DemoStorylineCard {
  id: 'DEMO_SITE_001' | 'DEMO_SITE_002' | 'DEMO_SITE_003' | 'DEMO_SITE_TURAG_PLAN';
  code: string;
  name: string;
  domain: string;
  summary: string;
  provenanceLabel: string;
  lat: number;
  lng: number;
  linkedRoutes: Array<{ label: string; to: string; featureId: string }>;
}

export interface DemoFeatureExampleItem {
  featureId: string;
  featureName: string;
  route: string;
  provenance: 'DEMO' | 'SIMULATED' | 'CALCULATED' | 'INFERRED' | 'IMPORTED' | 'PRECOMPUTED_PREVIEW';
  examples: Array<{ title: string; detail: string; status: string }>;
}

export interface DemoF15CopilotWalkthrough {
  id: string;
  storylineId: string;
  prompt: string;
  answerSummary: string;
  citedDemoRecords: string[];
  caveats: string;
}

export const DEMO_STORYLINES: DemoStorylineCard[] = [
  {
    id: 'DEMO_SITE_001',
    code: 'DEMO CASE A',
    name: 'Sample Creek Basin',
    domain: 'Water, Hydrology, Digital Twin, BACI & Blueprint',
    summary:
      'Flagship end-to-end demonstration catchment tracking stormwater turbidity pulses, SWMM bio-swale attenuation, verified community evidence, ledger integrity checks, and an approved deployment blueprint.',
    provenanceLabel: 'DEMO • SIMULATED / CALCULATED',
    lat: 39.741,
    lng: -105.221,
    linkedRoutes: [
      { featureId: 'F01', label: 'Map Layer', to: '/app/map' },
      { featureId: 'F11', label: 'Water Probe', to: '/app/monitoring/water/DEMO_DEV_CREEK_WQ' },
      { featureId: 'F10', label: 'Hydrology', to: '/app/monitoring/hydrology' },
      { featureId: 'F06', label: 'SWMM Twin', to: '/app/modeling/digital-twin' },
      { featureId: 'F12', label: 'Ledger', to: '/app/evidence/ledger' },
      { featureId: 'F07', label: 'BACI', to: '/app/impact/baci' },
      { featureId: 'F20', label: 'Blueprint', to: '/app/deployment-blueprints' },
    ],
  },
  {
    id: 'DEMO_SITE_002',
    code: 'DEMO CASE B',
    name: 'Ridge Sample Plot',
    domain: 'Soil Health, Tree Canopy, Satellite NDVI & Recommendations',
    summary:
      'Upland terrace restoration demonstration pairing low-organic-carbon baseline soil tests with oak sapling cohorts, NDVI change detection, drought stress risk analysis, and contour mulching interventions.',
    provenanceLabel: 'DEMO • MEASURED_EXAMPLE / INFERRED',
    lat: 39.754,
    lng: -105.236,
    linkedRoutes: [
      { featureId: 'F09', label: 'Soil Health', to: '/app/monitoring/soil/soil-site-demo-ridge' },
      { featureId: 'F02', label: 'Tree Cohort', to: '/app/trees' },
      { featureId: 'F13', label: 'Satellite', to: '/app/monitoring/satellite' },
      { featureId: 'F17', label: 'Recommendations', to: '/app/intelligence/recommendations' },
      { featureId: 'F08', label: 'Intervention', to: '/app/interventions/int-demo-ridge-02' },
    ],
  },
  {
    id: 'DEMO_SITE_003',
    code: 'DEMO CASE C',
    name: 'Urban Drainage Sample Corridor',
    domain: 'Air Quality, Waste, Verification Queue & Spillover Disqualifier',
    summary:
      'Urban storm corridor demonstrating rush-hour PM2.5 exceedance alerts, hazardous drain-grate waste capture, pending community report verification, F18 spillover disqualifier logic, and blueprint replication.',
    provenanceLabel: 'DEMO • SIMULATED / UNDER_REVIEW',
    lat: 39.732,
    lng: -105.206,
    linkedRoutes: [
      { featureId: 'F04', label: 'Air Station', to: '/app/monitoring/air/DEMO_AIR_URBAN_01' },
      { featureId: 'F03', label: 'Waste Intake', to: '/app/waste' },
      { featureId: 'F05', label: 'Review Queue', to: '/app/verification/queue' },
      { featureId: 'F18', label: 'Comparison', to: '/app/impact/comparison' },
      { featureId: 'F19', label: 'Collaboration', to: '/app/collaboration' },
    ],
  },
  {
    id: 'DEMO_SITE_TURAG_PLAN',
    code: 'PLANNING CONTEXT',
    name: 'Tongi–Turag Planning Corridor (Unverified Context)',
    domain: 'Methodological Transparency & Non-Fabrication Notice',
    summary:
      'Included as a non-fabricated planning example: industrial outfall coordinates remain unconfirmed and baseline field monitoring is unverified, so zero synthetic measurements are displayed.',
    provenanceLabel: 'UNVERIFIED PLANNING CONTEXT • ZERO SYNTHETIC READINGS',
    lat: 23.891,
    lng: 90.402,
    linkedRoutes: [
      { featureId: 'F16', label: 'Public Impact', to: '/impact' },
      { featureId: 'F17', label: 'Methodology', to: '/how-it-works' },
    ],
  },
];

export const DEMO_FEATURE_EXAMPLES: DemoFeatureExampleItem[] = [
  {
    featureId: 'F01',
    featureName: 'Geospatial & Spatial Data Workspace',
    route: '/app/map',
    provenance: 'DEMO',
    examples: [
      { title: 'Sample Creek Basin Polygon', detail: '4.82 km2 delineated catchment & verified outfall point', status: 'VERIFIED' },
      { title: 'Ridge Sample Plot Parcel', detail: 'Terrace soil & oak cohort cluster layer', status: 'ACTIVE' },
      { title: 'Urban Drainage Corridor', detail: 'Storm inlet density & DBSCAN cluster overlay', status: 'ACTIVE' },
    ],
  },
  {
    featureId: 'F02',
    featureName: 'Canopy & Tree Registry',
    route: '/app/trees',
    provenance: 'DEMO',
    examples: [
      { title: 'DEMO_TREE_001 Riparian Sycamore', detail: 'Sample Creek bank stabilizer, height 3.4m', status: 'HEALTHY' },
      { title: 'DEMO_TREE_002 Ridge White Oak', detail: 'Upland terrace restoration cohort', status: 'HEALTHY' },
      { title: 'DEMO_TREE_003 Urban Red Maple', detail: 'Bioswale canopy tree flagged for summer watering', status: 'NEEDS_CARE' },
    ],
  },
  {
    featureId: 'F03',
    featureName: 'Waste & Segregation Assistant',
    route: '/app/waste',
    provenance: 'DEMO',
    examples: [
      { title: 'Creek Bank Plastic & Film Capture', detail: '18.4 kg intercepted at Sample Creek weir', status: 'Collected' },
      { title: 'Ridge Pruning Woodchip Mulch', detail: '42.0 kg organic biomass diverted to soil plots', status: 'Collected' },
      { title: 'Urban Grate Oil/E-Waste Container', detail: 'Hazardous storm grate container awaiting specialized pickup', status: 'Dispatched' },
    ],
  },
  {
    featureId: 'F04',
    featureName: 'Air Quality & Meteorology Monitoring',
    route: '/app/monitoring/air',
    provenance: 'SIMULATED',
    examples: [
      { title: 'DEMO_AIR_URBAN_01 Corridor PM2.5', detail: 'Peak 48.6 ug/m3 commute spike with warning flag', status: 'SIMULATING' },
      { title: 'DEMO_AIR_RIDGE_01 Background Station', detail: 'Clean upland baseline 9.4 ug/m3 PM2.5', status: 'SIMULATING' },
      { title: 'DEMO_AIR_CREEK_01 Mobile Sampler', detail: 'Partial span demonstrating data gap handling', status: 'SPARSE' },
    ],
  },
  {
    featureId: 'F05',
    featureName: 'Environmental Reports & Verification',
    route: '/app/reports',
    provenance: 'DEMO',
    examples: [
      { title: 'rep-demo-creek-01 Turbid Storm Plume', detail: 'Community verified (TrustScore 88/100)', status: 'VERIFIED' },
      { title: 'rep-demo-urban-02 Storm Grate Oil', detail: 'Active in Reviewer Verification Queue', status: 'UNDER_REVIEW' },
      { title: 'rep-demo-ridge-03 Terrace Rill Erosion', detail: 'Needs second photo + active moderation dispute example', status: 'NEEDS_INFO' },
    ],
  },
  {
    featureId: 'F06',
    featureName: 'Environmental Digital Twin & EPA SWMM',
    route: '/app/modeling/digital-twin',
    provenance: 'CALCULATED',
    examples: [
      { title: 'Sample Creek Baseline Storm Run', detail: 'Peak outfall 2.84 cms, continuity error 0.31%', status: 'COMPLETED_UNCALIBRATED' },
      { title: 'Sample Creek Bio-Swale Intervention', detail: 'Attenuates peak flow to 2.12 cms (-25.4%)', status: 'COMPLETED_UNCALIBRATED' },
      { title: 'Urban Drainage 10-Yr Surge Model', detail: 'Identifies Junction J-02 surcharge threshold', status: 'COMPLETED_UNCALIBRATED' },
    ],
  },
  {
    featureId: 'F07',
    featureName: 'BACI Environmental Impact Evaluation',
    route: '/app/impact/baci',
    provenance: 'CALCULATED',
    examples: [
      { title: 'Sample Creek Turbidity BACI', detail: 'OLS-HC3 & LMM estimate -11.4 NTU (p = 0.018)', status: 'COMPLETED' },
      { title: 'Ridge Soil Moisture BACI', detail: 'Draft/partial cohort with honest insufficient-power note', status: 'INSUFFICIENT_DATA' },
    ],
  },
  {
    featureId: 'F08',
    featureName: 'Environmental Intervention Tracker',
    route: '/app/interventions',
    provenance: 'DEMO',
    examples: [
      { title: 'Sample Creek Riparian Bio-Swale', detail: 'Linked evidence + community verification milestones', status: 'COMMUNITY_VERIFIED' },
      { title: 'Ridge Contour Mulching & Oaks', detail: 'Phase 2 survival monitoring active', status: 'IN_PROGRESS' },
      { title: 'Urban Gross Pollutant Trap', detail: 'Grate retrofit installed & baseline debris logged', status: 'COMPLETED' },
    ],
  },
  {
    featureId: 'F09',
    featureName: 'Soil Health Monitoring',
    route: '/app/monitoring/soil',
    provenance: 'DEMO',
    examples: [
      { title: 'Ridge Sample Plot Terrace', detail: 'pH 6.4, SOC 1.38%, depth 0-15 cm & 15-30 cm', status: 'EVALUATED' },
      { title: 'Sample Creek Floodplain Silt', detail: 'Compaction sensitivity & infiltration log', status: 'EVALUATED' },
      { title: 'Urban Bioswale Engineered Media', detail: 'Elevated EC 1.42 dS/m winter salt trace', status: 'WATCH' },
    ],
  },
  {
    featureId: 'F10',
    featureName: 'Hydrological Watershed & Connectivity',
    route: '/app/monitoring/hydrology',
    provenance: 'CALCULATED',
    examples: [
      { title: 'Sample Creek Basin Delineation', detail: '3rd-order Strahler network & 4.82 km2 catchment', status: 'SAVED_RUN' },
      { title: 'Urban Micro-Catchment Trace', detail: 'Upstream stormwater trunk path & outlet check', status: 'SAVED_RUN' },
    ],
  },
  {
    featureId: 'F11',
    featureName: 'IoT Multi-Sensor Integration & Water QA/QC',
    route: '/app/monitoring/sensors',
    provenance: 'SIMULATED',
    examples: [
      { title: 'DEMO_DEV_CREEK_WQ Water Probe', detail: '22 simulated DO/turbidity readings + 1 open alert', status: 'SIMULATED' },
      { title: 'DEMO_DEV_URBAN_AQ Air Node', detail: '18 hourly PM2.5 readings (live MQTT disabled in demo)', status: 'SIMULATED' },
      { title: 'DEMO_DEV_RIDGE_MAN Soil Logger', detail: 'Physical manual-entry instrument with calibration valid', status: 'CALIBRATED' },
    ],
  },
  {
    featureId: 'F12',
    featureName: 'Tamper-Evident Evidence Ledger',
    route: '/app/evidence/ledger',
    provenance: 'CALCULATED',
    examples: [
      { title: 'Valid Chain & Checkpoint (Seq 1-5)', detail: 'Clean SHA-256 hash chain sealed at Checkpoint cp-demo', status: 'VALID' },
      { title: 'DEMO_LEDGER_TAMPER_01 (Seq 6)', detail: 'Intentionally modified demo payload demonstrating real tamper detection', status: 'TAMPER_DETECTED' },
    ],
  },
  {
    featureId: 'F13',
    featureName: 'Satellite-Based Analysis (Offline DEMO Scenes)',
    route: '/app/monitoring/satellite',
    provenance: 'DEMO',
    examples: [
      { title: 'Sample Creek Riparian NDVI Delta', detail: 'Preloaded Sentinel-2 DEMO scene pair (+0.11 NDVI)', status: 'COMPLETED' },
      { title: 'Ridge Canopy Moisture NDWI', detail: 'Preloaded Sentinel-2 DEMO dry-season baseline', status: 'COMPLETED' },
    ],
  },
  {
    featureId: 'F14',
    featureName: 'Science & Research Hub',
    route: '/app/research',
    provenance: 'IMPORTED',
    examples: [
      { title: 'Sample Creek Hydrologic Attenuation Study [DEMO]', detail: 'Open-access CC-BY-4.0 demonstration brief (no fake DOI)', status: 'PUBLISHED_DEMO' },
      { title: 'Ridge Oak Mulch Retention Dataset [DEMO]', detail: 'Variable dictionary & CSV preview rows', status: 'PUBLISHED_DEMO' },
      { title: 'Urban Corridor Debris Interception Log [DEMO]', detail: 'Citizen-science paired dataset', status: 'PUBLISHED_DEMO' },
    ],
  },
  {
    featureId: 'F15',
    featureName: 'AI Assistant & Copilot Preview',
    route: '/app',
    provenance: 'PRECOMPUTED_PREVIEW',
    examples: [
      { title: 'Sample Creek Multi-Module Synthesis', detail: 'Precomputed walkthrough — live Gemini API is not connected', status: 'PREVIEW_ONLY' },
      { title: 'Ridge Soil & Planting Check', detail: 'Precomputed synthesis citing Ridge soil & tree records', status: 'PREVIEW_ONLY' },
    ],
  },
  {
    featureId: 'F16',
    featureName: 'Public Dashboard & Community Impact',
    route: '/impact',
    provenance: 'DEMO',
    examples: [
      { title: 'Aggregated Showcase Metrics', detail: 'Verified reports, trees, and bio-swale outcomes', status: 'PUBLIC' },
      { title: 'Tongi-Turag Planning Context Notice', detail: 'Explicit unverified baseline caveat preserved', status: 'PLANNING_ONLY' },
    ],
  },
  {
    featureId: 'F17',
    featureName: 'AI Green Recommendation Engine',
    route: '/app/intelligence/recommendations',
    provenance: 'INFERRED',
    examples: [
      { title: 'Sample Creek Vegetated Filter Strip', detail: 'Ranked high fit for stormwater turbidity attenuation', status: 'ACTIVE' },
      { title: 'Ridge Contour Mulch + Oak Guild', detail: 'Addresses 1.38% SOC and surface rill erosion', status: 'ACTIVE' },
      { title: 'Urban Inlet Gross Pollutant Basket', detail: 'Low-cost retrofit matched to municipal crew capacity', status: 'ACTIVE' },
    ],
  },
  {
    featureId: 'F18',
    featureName: 'Comparison & Reference-Site Engine',
    route: '/app/impact/comparison',
    provenance: 'CALCULATED',
    examples: [
      { title: 'Sample Creek vs Upper Reach Control', detail: '8-dimension comparability score 84/100 (Approved -> BACI)', status: 'APPROVED' },
      { title: 'Urban Outfall Downstream Pair', detail: 'Blocked by HYDROLOGICAL_SPILLOVER hard disqualifier', status: 'DISQUALIFIED' },
    ],
  },
  {
    featureId: 'F19',
    featureName: 'Collaboration & Multi-Tenant Workspaces (PostgreSQL)',
    route: '/app/collaboration',
    provenance: 'DEMO',
    examples: [
      { title: 'EcoSphere Demonstration Research Institute', detail: '2 workspaces, 3 storyline projects, tasks & milestones', status: 'ACTIVE' },
      { title: 'Shared Evidence & Access Grants', detail: 'Sample Creek field summary shared across project collaborators', status: 'SHARED' },
    ],
  },
  {
    featureId: 'F20',
    featureName: 'Deployment Blueprint & Replication Generator',
    route: '/app/deployment-blueprints',
    provenance: 'CALCULATED',
    examples: [
      { title: 'Sample Creek Riparian Pilot Blueprint v2', detail: 'Approved for planning with downloadable Markdown & PDF exports', status: 'APPROVED_FOR_PLANNING' },
      { title: 'Ridge Oak Restoration Blueprint v1', detail: 'Generated from F09/F02 baseline & resource gap plan', status: 'GENERATED' },
      { title: 'Urban Corridor Replication Target', detail: 'Cloned checklist tracking site adaptation from Sample Creek', status: 'REPLICATED' },
    ],
  },
];

export const DEMO_F15_WALKTHROUGHS: DemoF15CopilotWalkthrough[] = [
  {
    id: 'f15-creek',
    storylineId: 'DEMO_SITE_001',
    prompt: 'Summarize Sample Creek Basin stormwater risk, model mitigation, and evidence integrity.',
    answerSummary:
      'Sample Creek Basin shows elevated storm turbidity (up to 41.8 NTU on DEMO_DEV_CREEK_WQ) corroborated by verified report rep-demo-creek-01 (TrustScore 88). The Sample Creek SWMM intervention scenario attenuates modeled peak outfall discharge from 2.84 to 2.12 cms (-25.4%), while BACI evaluation baci-demo-creek-01 indicates -11.4 NTU improvement against Upper Control Reach. Note: Evidence Ledger event DEMO_LEDGER_TAMPER_01 intentionally fails SHA-256 verification at sequence 6 as a demonstration tamper check.',
    citedDemoRecords: ['DEMO_DEV_CREEK_WQ', 'rep-demo-creek-01', 'dt-model-demo-creek', 'baci-demo-creek-01', 'DEMO_LEDGER_TAMPER_01'],
    caveats: 'PRECOMPUTED DEMO PREVIEW — Live Gemini API is not connected in Showcase Demo mode.',
  },
  {
    id: 'f15-ridge',
    storylineId: 'DEMO_SITE_002',
    prompt: 'Why does Ridge Sample Plot recommend contour mulching instead of immediate chemical fertilizer?',
    answerSummary:
      'Soil terrace sampling (soil-site-demo-ridge) measured low organic carbon (1.38%) and moisture retention deficits alongside surface rill erosion report rep-demo-ridge-03. Because Forecasts has only 6 manual readings (<15-sample threshold), short-term curve forecasting stays gated at COLLECTING_BASELINE while F17 prioritizes contour woodchip mulching and oak guild maintenance (DEMO_TREE_002).',
    citedDemoRecords: ['soil-site-demo-ridge', 'rep-demo-ridge-03', 'DEMO_TREE_002', 'DEMO_DEV_RIDGE_MAN'],
    caveats: 'PRECOMPUTED DEMO PREVIEW — Live Gemini API is not connected in Showcase Demo mode.',
  },
  {
    id: 'f15-urban',
    storylineId: 'DEMO_SITE_003',
    prompt: 'Why was the Urban Outfall comparison site disqualified in F18?',
    answerSummary:
      'Comparison group cmp-demo-urban-02 flags downstream Urban Outfall #4 with hard disqualifier HYDROLOGICAL_SPILLOVER because industrial and roadway runoff upstream contaminates the candidate reference reach, violating F18 comparability independence regardless of similar slope or climate scores.',
    citedDemoRecords: ['cmp-demo-urban-02', 'DEMO_AIR_URBAN_01', 'rep-demo-urban-02'],
    caveats: 'PRECOMPUTED DEMO PREVIEW — Live Gemini API is not connected in Showcase Demo mode.',
  },
];

export function buildDemoCatalogPayload() {
  return {
    ok: true,
    disclaimer: DEMO_DISCLAIMER_BANNER,
    identity: SHOWCASE_USER_IDENTITY,
    storylines: DEMO_STORYLINES,
    featureExamples: DEMO_FEATURE_EXAMPLES,
    f15CopilotPreview: {
      liveAiConnected: false,
      statusLabel: 'PRECOMPUTED DEMO PREVIEW — LIVE GEMINI NOT CONNECTED',
      note: 'EcoSphere AI currently surfaces Gemini integration only as provider configuration metadata in report settings and waste photo classification prompts. Live LLM chat is not connected; these three prewritten briefs trace directly to seeded sandbox records.',
      walkthroughs: DEMO_F15_WALKTHROUGHS,
    },
  };
}

function createSimplePdfBuffer(title: string, lines: string[]): Buffer {
  const esc = (s: string) => s.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
  const contentLines = [
    'BT',
    '/F1 12 Tf',
    '50 760 Td',
    `(${esc(DEMO_DISCLAIMER_BANNER)}) Tj`,
    '0 -22 Td',
    '/F1 14 Tf',
    `(${esc(title)}) Tj`,
    '0 -20 Td',
    '/F1 10 Tf',
    ...lines.flatMap((line) => [`(${esc(line.slice(0, 96))}) Tj`, '0 -15 Td']),
    'ET',
  ].join('\n');

  const objects: string[] = [
    '1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n',
    '2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n',
    '3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >> endobj\n',
    '4 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj\n',
    `5 0 obj << /Length ${Buffer.byteLength(contentLines, 'utf8')} >> stream\n${contentLines}\nendstream\nendobj\n`,
  ];

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(pdf, 'utf8'));
    pdf += obj;
  }
  const xrefPos = Buffer.byteLength(pdf, 'utf8');
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i < offsets.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer << /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`;
  return Buffer.from(pdf, 'utf8');
}

export async function seedDemoSandbox(
  sqliteDb: BackendDatabase,
  pgDb: CollaborationPgDatabase,
  exportsDir: string,
): Promise<Record<string, unknown>> {
  const nowMs = Date.now();
  const isoAgo = (minutesAgo: number) => new Date(nowMs - minutesAgo * 60_000).toISOString();
  const dayAgo = (days: number) => new Date(nowMs - days * 86_400_000).toISOString();
  const uid = SHOWCASE_USER_IDENTITY.uid;
  const reviewerUid = 'demo-reviewer-maya';
  const memberUid = 'demo-member-samuel';

  sqliteDb.db.exec('PRAGMA foreign_keys = OFF;');
  try {
  // 1. Users & Roles inside Sandbox SQLite
  sqliteDb.upsertUserFromPrincipal({
    uid,
    email: SHOWCASE_USER_IDENTITY.email,
    displayName: SHOWCASE_USER_IDENTITY.displayName,
  });
  sqliteDb.updateUserProfile(uid, {
    bio: SHOWCASE_USER_IDENTITY.bio,
    areaOfInterest: SHOWCASE_USER_IDENTITY.areaOfInterest,
    affiliation: SHOWCASE_USER_IDENTITY.organizationName,
    onboardingStatus: 'completed',
    preferencesJson: JSON.stringify({ theme: 'light', units: 'SI', demoShowcase: true }),
  });
  for (const role of SHOWCASE_USER_IDENTITY.roles) {
    sqliteDb.grantUserRole(uid, role, 'demo-sandbox-bootstrap');
  }
  sqliteDb.upsertUserFromPrincipal({
    uid: reviewerUid,
    email: 'maya.lin@demo.ecosphere.invalid',
    displayName: 'Dr. Maya Lin (Demo Reviewer)',
  });
  sqliteDb.grantUserRole(reviewerUid, 'reviewer', 'demo-sandbox-bootstrap');
  sqliteDb.upsertUserFromPrincipal({
    uid: memberUid,
    email: 'samuel.ortiz@demo.ecosphere.invalid',
    displayName: 'Samuel Ortiz (Demo Citizen Reporter)',
  });

  // 2. Devices, Calibrations, Measurements (22 Creek -> Forecast READY, 18 Urban, 6 Ridge -> SPARSE), Alerts
  const devices: EnvironmentalDeviceRecord[] = [
    {
      deviceId: 'DEMO_DEV_CREEK_WQ',
      deviceName: 'Sample Creek Multiprobe Weir (Demo)',
      deviceType: 'Multiprobe Water Quality Sonde',
      manufacturer: 'EcoDemo HydroSense',
      model: 'HS-400D',
      ownerUid: uid,
      ownerDisplay: SHOWCASE_USER_IDENTITY.displayName,
      deploymentOrganization: SHOWCASE_USER_IDENTITY.organizationName,
      category: 'water',
      mode: 'SIMULATED',
      stationId: 'DEMO_SITE_001',
      stationName: 'Sample Creek Basin — Lower Weir',
      location: { lat: 39.741, lng: -105.221, precisionM: 25, label: 'Sample Creek Basin — Lower Weir (DEMO)', isApproximate: false },
      privacyMode: 'public_approximate',
      installedAt: dayAgo(30),
      operationalStatus: 'SIMULATING',
      lastCommunicationAt: isoAgo(15),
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
      updatedAt: isoAgo(15),
    } as EnvironmentalDeviceRecord,
    {
      deviceId: 'DEMO_AIR_URBAN_01',
      deviceName: 'Urban Drainage Corridor Air Node (Demo)',
      deviceType: 'Optical Particulate & Gas Monitor',
      manufacturer: 'EcoDemo AeroGrid',
      model: 'AG-210D',
      ownerUid: uid,
      ownerDisplay: SHOWCASE_USER_IDENTITY.displayName,
      deploymentOrganization: SHOWCASE_USER_IDENTITY.organizationName,
      category: 'air',
      mode: 'SIMULATED',
      stationId: 'DEMO_SITE_003',
      stationName: 'Urban Drainage Sample Corridor',
      location: { lat: 39.732, lng: -105.206, precisionM: 40, label: 'Urban Drainage Sample Corridor (DEMO)', isApproximate: false },
      privacyMode: 'public_approximate',
      installedAt: dayAgo(25),
      operationalStatus: 'SIMULATING',
      lastCommunicationAt: isoAgo(20),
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
      updatedAt: isoAgo(20),
    } as EnvironmentalDeviceRecord,
    {
      deviceId: 'DEMO_DEV_RIDGE_MAN',
      deviceName: 'Ridge Sample Plot Field Logger (Demo)',
      deviceType: 'Manual Soil Moisture & Canopy Logger',
      manufacturer: 'EcoDemo TerraProbe',
      model: 'TP-80M',
      ownerUid: uid,
      ownerDisplay: SHOWCASE_USER_IDENTITY.displayName,
      deploymentOrganization: SHOWCASE_USER_IDENTITY.organizationName,
      category: 'soil',
      mode: 'PHYSICAL',
      stationId: 'DEMO_SITE_002',
      stationName: 'Ridge Sample Plot — Upper Terrace',
      location: { lat: 39.754, lng: -105.236, precisionM: 50, label: 'Ridge Sample Plot — Upper Terrace (DEMO)', isApproximate: false },
      privacyMode: 'public_approximate',
      installedAt: dayAgo(40),
      operationalStatus: 'ONLINE',
      lastCommunicationAt: isoAgo(180),
      firmwareVersion: 'manual-field-v1',
      batteryPct: 95,
      signalRssiDbm: -79,
      supportedMeasurements: [
        { measurementType: 'soil_moisture', unit: '%', minValid: 0, maxValid: 100 },
        { measurementType: 'temperature', unit: '°C', minValid: -20, maxValid: 55 },
      ],
      calibrationStatus: 'VALIDATED',
      activeCalibrationId: 'CAL-DEMO-RIDGE-01',
      dataQualityStatus: 'VALIDATED',
      protocol: 'MANUAL',
      topicPattern: null,
      credentialReference: 'demo-phys-cred-003',
      expectedIntervalS: 43200,
      createdAt: dayAgo(40),
      updatedAt: isoAgo(180),
    } as EnvironmentalDeviceRecord,
  ];
  for (const d of devices) {
    sqliteDb.saveDevice(d, crypto.createHash('sha256').update(d.deviceId).digest('hex'));
  }

  // 22 Sample Creek turbidity measurements + 18 Urban PM2.5 + 6 Ridge soil moisture
  for (let i = 0; i < 22; i++) {
    const hoursAgo = (22 - i) * 3;
    const stormSpike = i >= 16 && i <= 19 ? 16 + (i - 15) * 4.2 : 0;
    const turb = Number((12.4 + Math.sin(i * 0.45) * 2.1 + stormSpike).toFixed(2));
    const m: StoredMeasurementRecord = {
      id: `meas-demo-creek-turb-${i}`,
      deviceId: 'DEMO_DEV_CREEK_WQ',
      measurementId: `creek-turb-${i}`,
      ownerUid: uid,
      measuredAt: isoAgo(hoursAgo * 60),
      receivedAt: isoAgo(hoursAgo * 60 - 1),
      measurementType: 'turbidity',
      rawValue: turb,
      unit: 'NTU',
      calibrationStatus: 'VALIDATED',
      calibrationReference: 'CAL-DEMO-CREEK-01',
      validationStatus: turb > 35 ? 'SUSPECT' : 'VALIDATED',
      qualityFlags: turb > 35 ? ['STORM_PULSE_THRESHOLD'] : ['DEMO_FIXTURE'],
      dataOrigin: 'SIMULATED_DATA',
      sensorMetadata: { storyline: 'DEMO_SITE_001', demoNote: DEMO_DISCLAIMER_BANNER },
      geographicReference: { lat: 39.741, lng: -105.221, label: 'Sample Creek Basin' },
      validationNotes: ['Demo simulated hydrological series'],
    };
    sqliteDb.insertMeasurement(m);
  }
  for (let i = 0; i < 18; i++) {
    const hoursAgo = (18 - i) * 2;
    const rushHour = i >= 12 && i <= 15 ? 21.5 : 0;
    const pm25 = Number((22.5 + Math.cos(i * 0.5) * 4.2 + rushHour).toFixed(1));
    sqliteDb.insertMeasurement({
      id: `meas-demo-urban-pm25-${i}`,
      deviceId: 'DEMO_AIR_URBAN_01',
      measurementId: `urban-pm25-${i}`,
      ownerUid: uid,
      measuredAt: isoAgo(hoursAgo * 60),
      receivedAt: isoAgo(hoursAgo * 60),
      measurementType: 'pm25',
      rawValue: pm25,
      unit: 'ug/m3',
      calibrationStatus: 'VALIDATED',
      calibrationReference: 'CAL-DEMO-URBAN-01',
      validationStatus: 'VALIDATED',
      qualityFlags: pm25 > 40 ? ['ELEVATED_PM25'] : ['DEMO_FIXTURE'],
      dataOrigin: 'SIMULATED_DATA',
      sensorMetadata: { storyline: 'DEMO_SITE_003', demoNote: DEMO_DISCLAIMER_BANNER },
      geographicReference: { lat: 39.732, lng: -105.206, label: 'Urban Drainage Corridor' },
      validationNotes: [],
    });
  }
  for (let i = 0; i < 6; i++) {
    sqliteDb.insertMeasurement({
      id: `meas-demo-ridge-sm-${i}`,
      deviceId: 'DEMO_DEV_RIDGE_MAN',
      measurementId: `ridge-sm-${i}`,
      ownerUid: uid,
      measuredAt: dayAgo(6 - i),
      receivedAt: dayAgo(6 - i),
      measurementType: 'soil_moisture',
      rawValue: Number((18.2 + i * 0.9).toFixed(1)),
      unit: '%',
      calibrationStatus: 'VALIDATED',
      calibrationReference: 'CAL-DEMO-RIDGE-01',
      validationStatus: 'VALIDATED',
      qualityFlags: ['MANUAL_SAMPLE'],
      dataOrigin: 'MANUAL_OBSERVATION',
      sensorMetadata: { storyline: 'DEMO_SITE_002' },
      geographicReference: { lat: 39.754, lng: -105.236, label: 'Ridge Sample Plot' },
      validationNotes: ['Fewer than 15 samples stored; demonstrates forecast sample threshold'],
    });
  }

  sqliteDb.saveAlert({
    id: 'alert-demo-creek-01',
    deviceId: 'DEMO_DEV_CREEK_WQ',
    ownerUid: uid,
    status: 'OPEN',
    severity: 'WARNING',
    conditionType: 'THRESHOLD_EXCEEDANCE',
    title: 'Sample Creek Turbidity Threshold Exceedance [DEMO]',
    summary: '[DEMO] Sample Creek turbidity reached 41.8 NTU (advisory threshold: 35 NTU) during simulated storm pulse.',
    standardReference: 'EPA Stormwater Advisory (DEMO)',
    sourceMeasurementId: 'meas-demo-creek-turb-19',
    createdAt: isoAgo(180),
    updatedAt: isoAgo(180),
  });
  sqliteDb.saveAlert({
    id: 'alert-demo-urban-01',
    deviceId: 'DEMO_AIR_URBAN_01',
    ownerUid: uid,
    status: 'ACKNOWLEDGED',
    severity: 'WARNING',
    conditionType: 'THRESHOLD_EXCEEDANCE',
    title: 'Urban Corridor PM2.5 Advisory Exceedance [DEMO]',
    summary: '[DEMO] Urban Corridor PM2.5 elevated to 48.2 ug/m3 (advisory threshold: 35 ug/m3).',
    standardReference: 'EPA PM2.5 24h Standard (DEMO)',
    sourceMeasurementId: 'meas-demo-urban-pm25-15',
    acknowledgedByUid: uid,
    acknowledgedAt: isoAgo(90),
    createdAt: isoAgo(240),
    updatedAt: isoAgo(90),
  });

  // 3. Reports, Verification Cases, TrustScores, Dispute
  const demoReports: ApiReportSummary[] = [
    {
      id: 'rep-demo-creek-01',
      ownerUid: memberUid,
      ownerDisplay: 'Samuel Ortiz (Demo Citizen Reporter)',
      serverVersion: 2,
      isDemo: true,
      category: 'water',
      title: 'Sample Creek turbid runoff plume below North Culvert [DEMO]',
      description:
        'Observed clay-brown stormwater plume entering Sample Creek Basin reach immediately after heavy morning rainfall. Secchi clarity dropped below 20 cm near Lower Weir.',
      observedAt: dayAgo(4),
      submittedAt: dayAgo(4),
      updatedAt: dayAgo(2),
      status: 'VERIFIED',
      privacyLevel: 'exact',
      locationLabel: 'Sample Creek Basin — North Culvert',
      publicLocation: { lat: 39.741, lng: -105.221, precisionM: 25 },
      origin: 'COMMUNITY_REPORTED',
      qualityFlags: ['SHA256_PHOTO_VERIFIED', 'PAIRED_PROBE_READING'],
      measurements: [
        { id: 'rm-demo-creek-1', parameter: 'Turbidity', value: 41.8, unit: 'NTU', source: 'MANUAL' },
        { id: 'rm-demo-creek-2', parameter: 'pH', value: 7.3, unit: 'pH', source: 'MANUAL' },
      ],
      evidenceIds: ['ev-demo-creek-photo'],
      trustScore: 88,
      verificationSummary: 'Verified by peer reviewer Dr. Maya Lin against DEMO_DEV_CREEK_WQ storm spike.',
    } as unknown as ApiReportSummary,
    {
      id: 'rep-demo-urban-02',
      ownerUid: uid,
      ownerDisplay: SHOWCASE_USER_IDENTITY.displayName,
      serverVersion: 1,
      isDemo: true,
      category: 'waste',
      title: 'Urban Drainage storm grate blocked with plastic film & oil drums [DEMO]',
      description:
        'Stormwater catch-basin inlet #12 in Urban Drainage Sample Corridor is 70% occluded by plastic packaging and two discarded lubricant containers.',
      observedAt: dayAgo(1),
      submittedAt: dayAgo(1),
      updatedAt: isoAgo(120),
      status: 'UNDER_REVIEW',
      privacyLevel: 'exact',
      locationLabel: 'Urban Drainage Sample Corridor — Inlet 12',
      lat: 39.732,
      lng: -105.206,
      origin: 'COMMUNITY_REPORTED',
      qualityFlags: ['AWAITING_SECOND_REVIEW'],
      measurements: [{ id: 'rm-demo-urban-1', parameter: 'Inlet Blockage Est.', value: 70, unit: '%', source: 'MANUAL' }],
      evidenceIds: ['ev-demo-urban-photo'],
      trustScore: 76,
    } as unknown as ApiReportSummary,
    {
      id: 'rep-demo-ridge-03',
      ownerUid: memberUid,
      ownerDisplay: 'Samuel Ortiz (Demo Citizen Reporter)',
      serverVersion: 1,
      isDemo: true,
      category: 'soil',
      title: 'Ridge Sample Plot terrace rill erosion following storm [DEMO]',
      description:
        'Shallow sheet and rill wash noted along upper contour terrace B. Additional scale-marker photograph requested before finalizing severity classification.',
      observedAt: dayAgo(3),
      submittedAt: dayAgo(3),
      updatedAt: dayAgo(1),
      status: 'NEEDS_INFORMATION',
      privacyLevel: 'approximate',
      locationLabel: 'Ridge Sample Plot — Terrace B',
      lat: 39.754,
      lng: -105.236,
      origin: 'COMMUNITY_REPORTED',
      qualityFlags: ['SCALE_PHOTO_REQUESTED'],
      measurements: [],
      evidenceIds: [],
      trustScore: 58,
    } as unknown as ApiReportSummary,
  ];

  for (const rep of demoReports) {
    const exactCoords =
      rep.id === 'rep-demo-creek-01'
        ? { exactLat: 39.741, exactLng: -105.221 }
        : rep.id === 'rep-demo-urban-02'
          ? { exactLat: 39.732, exactLng: -105.206 }
          : { exactLat: 39.754, exactLng: -105.236 };
    sqliteDb.saveReport(rep, exactCoords);
    const assessment = assessReportEvidence(rep, 'demo-auto-assessor', 'EcoSphere Demo Assessor', []);
    const trust = calculateEnvironmentalTrustScore(rep, assessment, []);
    sqliteDb.saveEvidenceAssessment(assessment);
    sqliteDb.saveTrustScoreAndHistory(trust);
    sqliteDb.saveVerificationCase({
      id: `case-${rep.id}`,
      reportId: rep.id,
      reportVersion: rep.serverVersion,
      status: rep.status === 'VERIFIED' ? 'CONSENSUS_REACHED' : rep.status === 'NEEDS_INFORMATION' ? 'ESCALATED' : 'UNDER_REVIEW',
      assignedReviewerIds: [reviewerUid],
      priority: rep.category === 'water' || rep.category === 'waste' ? 'HIGH' : 'NORMAL',
      category: rep.category,
      title: rep.title,
      openedAt: rep.submittedAt || rep.observedAt,
      updatedAt: rep.updatedAt || rep.observedAt,
    } as any);
  }
  const creekReview = {
    id: 'rev-demo-creek-01',
    verificationCaseId: 'case-rep-demo-creek-01',
    reportId: 'rep-demo-creek-01',
    reviewerId: reviewerUid,
    reviewerPersonaKey: 'reviewer' as const,
    reviewerRole: 'reviewer' as const,
    reviewerDisplay: 'Dr. Maya Lin (Demo Reviewer)',
    decision: 'SUPPORT' as const,
    criteriaResults: [
      { criterionKey: 'photoMatchesDescription', criterionLabel: 'Visual evidence matches description', passed: true, notes: 'Turbidity plume visible below storm drain.' },
      { criterionKey: 'locationConsistent', criterionLabel: 'Coordinates match watershed site', passed: true, notes: 'Within 15 m of Lower Weir.' },
      { criterionKey: 'timestampPlausible', criterionLabel: 'Timestamp aligns with storm event', passed: true, notes: 'Matches multiprobe storm window.' },
      { criterionKey: 'noSensitivePiiExposed', criterionLabel: 'No sensitive PII exposed', passed: true },
    ],
    explanation: 'Corroborated by Sample Creek multiprobe turbidity curve (41.8 NTU) during the same storm window.',
    createdAt: dayAgo(2),
    isImmutable: true,
  };
  sqliteDb.insertVerificationReview(creekReview);
  evaluateReviewerConsensus(demoReports[0], [creekReview]);

  sqliteDb.saveDispute({
    id: 'disp-demo-ridge-01',
    reportId: 'rep-demo-ridge-03',
    submittedBy: memberUid,
    submittedByDisplay: 'Samuel Ortiz (Demo Citizen Reporter)',
    reason: 'Original terrace marker was obscured by mud; requesting review of updated GPS coordinate alignment.',
    additionalEvidenceIds: [],
    status: 'OPEN',
    createdAt: dayAgo(1),
  });

  // 4. Spatial Workspace (F01)
  const spatialRepo = new SpatialRepository(sqliteDb);
  sqliteDb.db
    .prepare(
      `INSERT OR REPLACE INTO spatial_features (
        id, owner_uid, title, description, domain, layer_id, geometry_type, geometry_json,
        centroid_lat, centroid_lng, visibility, origin, review_state, quality, confidence, observed_at,
        is_demo, is_simulated, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'public', 'IMPORTED', 'VERIFIED', 'GOOD', 'HIGH', ?, 1, 0, ?, ?)`,
    )
    .run(
      'sf-demo-creek-basin',
      uid,
      'Sample Creek Basin Catchment (DEMO CASE A)',
      '4.82 km2 delineated demonstration watershed linked to F06 Digital Twin, F10 Hydrology, and F20 Blueprint.',
      'water',
      'watersheds',
      'Polygon',
      JSON.stringify({
        type: 'Polygon',
        coordinates: [[
          [-105.232, 39.736],
          [-105.212, 39.736],
          [-105.212, 39.748],
          [-105.232, 39.748],
          [-105.232, 39.736],
        ]],
      }),
      39.741,
      -105.221,
      dayAgo(5),
      dayAgo(10),
      dayAgo(1),
    );
  sqliteDb.db
    .prepare(
      `INSERT OR REPLACE INTO spatial_features (
        id, owner_uid, title, description, domain, layer_id, geometry_type, geometry_json,
        centroid_lat, centroid_lng, visibility, origin, review_state, quality, confidence, observed_at,
        is_demo, is_simulated, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'public', 'IMPORTED', 'VERIFIED', 'GOOD', 'HIGH', ?, 1, 0, ?, ?)`,
    )
    .run(
      'sf-demo-ridge-plot',
      uid,
      'Ridge Sample Plot Restoration Parcel (DEMO CASE B)',
      'Upland contour terrace soil & native oak planting plot.',
      'soil',
      'parcels',
      'Polygon',
      JSON.stringify({
        type: 'Polygon',
        coordinates: [[
          [-105.242, 39.750],
          [-105.230, 39.750],
          [-105.230, 39.758],
          [-105.242, 39.758],
          [-105.242, 39.750],
        ]],
      }),
      39.754,
      -105.236,
      dayAgo(4),
      dayAgo(8),
      dayAgo(1),
    );
  sqliteDb.db
    .prepare(
      `INSERT OR REPLACE INTO spatial_features (
        id, owner_uid, title, description, domain, layer_id, geometry_type, geometry_json,
        centroid_lat, centroid_lng, visibility, origin, review_state, quality, confidence, observed_at,
        is_demo, is_simulated, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'public', 'IMPORTED', 'VERIFIED', 'GOOD', 'HIGH', ?, 1, 0, ?, ?)`,
    )
    .run(
      'sf-demo-urban-corridor',
      uid,
      'Urban Drainage Sample Corridor (DEMO CASE C)',
      'Impervious urban storm sewer reach monitored for PM2.5, gross pollutants, and catch-basin blockages.',
      'air',
      'corridors',
      'LineString',
      JSON.stringify({
        type: 'LineString',
        coordinates: [
          [-105.214, 39.730],
          [-105.206, 39.732],
          [-105.198, 39.734],
        ],
      }),
      39.732,
      -105.206,
      dayAgo(2),
      dayAgo(6),
      dayAgo(1),
    );

  // 5. Trees (F02)
  const treeRepo = new TreeRepository(sqliteDb.db);
  const t1 = treeRepo.createTree({
    commonName: 'American Sycamore (DEMO_TREE_001)',
    scientificName: 'Platanus occidentalis',
    identificationConfidence: 'Certain',
    physicalTag: 'DEMO-TR-001',
    plantingDate: dayAgo(210).slice(0, 10),
    plantingCampaign: 'Sample Creek Riparian Buffer Demo',
    planterDisplay: SHOWCASE_USER_IDENTITY.displayName,
    ownerUid: uid,
    latitude: 39.7414,
    longitude: -105.2214,
    siteNote: 'Sample Creek bank stabilization zone below North Culvert.',
    condition: 'Healthy-looking',
    provenance: 'COMMUNITY-REPORTED',
  });
  treeRepo.addObservation(t1.id, uid, {
    observationDate: dayAgo(14).slice(0, 10),
    condition: 'Healthy-looking',
    heightM: 3.4,
    stemDiameterCm: 6.2,
    notes: 'Full spring canopy leaf-out; zero bank undercut observed.',
  });
  treeRepo.addMaintenance(t1.id, uid, {
    maintenanceDate: dayAgo(30).slice(0, 10),
    activity: 'mulching',
    notes: 'Applied 8 cm shredded hardwood collar.',
  });

  const t2 = treeRepo.createTree({
    commonName: 'White Oak Cohort (DEMO_TREE_002)',
    scientificName: 'Quercus alba',
    identificationConfidence: 'Certain',
    physicalTag: 'DEMO-TR-002',
    plantingDate: dayAgo(160).slice(0, 10),
    plantingCampaign: 'Ridge Sample Plot Reforestation Demo',
    planterDisplay: SHOWCASE_USER_IDENTITY.displayName,
    ownerUid: uid,
    latitude: 39.7542,
    longitude: -105.2361,
    siteNote: 'Ridge Sample Plot Terrace B contour guild.',
    condition: 'Healthy-looking',
    provenance: 'COMMUNITY-REPORTED',
  });
  treeRepo.addObservation(t2.id, uid, {
    observationDate: dayAgo(10).slice(0, 10),
    condition: 'Healthy-looking',
    heightM: 1.9,
    stemDiameterCm: 3.1,
    notes: 'Strong root establishment following contour mulching.',
  });

  const t3 = treeRepo.createTree({
    commonName: 'Red Maple Rain-Garden Tree (DEMO_TREE_003)',
    scientificName: 'Acer rubrum',
    identificationConfidence: 'Probable',
    physicalTag: 'DEMO-TR-003',
    plantingDate: dayAgo(95).slice(0, 10),
    plantingCampaign: 'Urban Drainage Corridor Cooling Demo',
    planterDisplay: memberUid,
    ownerUid: uid,
    latitude: 39.7322,
    longitude: -105.2063,
    siteNote: 'Urban roadside bioswale strip — heat island stress check.',
    condition: 'Stressed',
    provenance: 'COMMUNITY-REPORTED',
  });
  treeRepo.addMaintenance(t3.id, uid, {
    maintenanceDate: dayAgo(3).slice(0, 10),
    activity: 'watering',
    notes: 'Supplemental 25 L slow-drip irrigation after dry heat spell.',
  });

  // 6. Waste Management (F03)
  const wasteRepo = new WasteRepository(sqliteDb.db);
  const w1 = wasteRepo.createCollectionRequest({
    reporterUid: uid,
    reporterDisplay: SHOWCASE_USER_IDENTITY.displayName,
    reportId: 'rep-demo-creek-01',
    category: 'Plastic',
    estimatedSize: '3 Contractor Bags (~18 kg)',
    locationName: 'Sample Creek Weir Boom (DEMO_WASTE_001)',
    latitude: 39.741,
    longitude: -105.221,
    notes: 'Floating PET bottles & film intercepted behind riparian floating boom.',
  });
  wasteRepo.updateCollectionStatus(w1.id, 'Acknowledged', { assignedCollector: 'Showcase Watershed Crew' });
  wasteRepo.updateCollectionStatus(w1.id, 'Scheduled', { assignedCollector: 'Showcase Watershed Crew' });
  wasteRepo.updateCollectionStatus(w1.id, 'Collected', {
    assignedCollector: 'Showcase Watershed Crew',
    notes: 'Sorted PET & HDPE delivered to municipal MRF.',
  });

  const w2 = wasteRepo.createCollectionRequest({
    reporterUid: uid,
    reporterDisplay: SHOWCASE_USER_IDENTITY.displayName,
    category: 'Organic',
    estimatedSize: '1 Trailer Load (~42 kg)',
    locationName: 'Ridge Sample Plot Pruning Area (DEMO_WASTE_002)',
    latitude: 39.754,
    longitude: -105.236,
    notes: 'Chipped brushwood repurposed into Terrace B contour mulch.',
  });
  wasteRepo.updateCollectionStatus(w2.id, 'Acknowledged', { assignedCollector: 'Ridge Restoration Team' });
  wasteRepo.updateCollectionStatus(w2.id, 'Scheduled', { assignedCollector: 'Ridge Restoration Team' });
  wasteRepo.updateCollectionStatus(w2.id, 'Collected', {
    assignedCollector: 'Ridge Restoration Team',
  });

  const w3 = wasteRepo.createCollectionRequest({
    reporterUid: uid,
    reporterDisplay: SHOWCASE_USER_IDENTITY.displayName,
    reportId: 'rep-demo-urban-02',
    category: 'Hazardous',
    estimatedSize: '2 Sealed Drums + E-Waste',
    locationName: 'Urban Drainage Inlet 12 (DEMO_WASTE_003)',
    latitude: 39.732,
    longitude: -105.206,
    notes: 'Lubricant drums near storm grate — containment kit placed, do not puncture.',
  });
  wasteRepo.updateCollectionStatus(w3.id, 'Acknowledged', { assignedCollector: 'Hazardous Municipal Unit (Demo)' });
  wasteRepo.updateCollectionStatus(w3.id, 'Scheduled', {
    assignedCollector: 'Hazardous Municipal Unit (Demo)',
    scheduledDate: new Date(nowMs + 86_400_000).toISOString().slice(0, 10),
  });

  wasteRepo.createReductionLog({
    userUid: uid,
    category: 'Plastic',
    weightKg: 18.4,
    activityType: 'Stream Weir Clean-up',
    loggedDate: dayAgo(2).slice(0, 10),
    notes: '[DEMO] Sample Creek plastic boom recovery.',
  });
  wasteRepo.createReductionLog({
    userUid: uid,
    category: 'Organic',
    weightKg: 42.0,
    activityType: 'Composting / Mulching',
    loggedDate: dayAgo(5).slice(0, 10),
    notes: '[DEMO] Ridge terrace contour woodchip diversion.',
  });

  // 7. Soil Health (F09)
  const soilRepo = new SoilRepository(sqliteDb);
  const sRidge = soilRepo.createSite(
    {
      name: 'Ridge Sample Plot — Terrace B (DEMO)',
      region: 'Upland Benchlands',
      description: 'Degraded sandy-loam terrace undergoing contour mulching & oak establishment.',
      lat: 39.754,
      lng: -105.236,
      precisionM: 30,
      elevationM: 1815,
      landUse: 'Restoration Grassland / Young Oak',
      soilTexture: 'Sandy Loam',
      privacyMode: 'public_approximate',
      linkedDeviceId: 'DEMO_DEV_RIDGE_MAN',
      isDemo: true,
    },
    uid,
  );
  // Keep deterministic well-known ID alias if needed by creating direct row or referencing sRidge.id
  sqliteDb.db.prepare('UPDATE soil_sites SET id = ? WHERE id = ?').run('soil-site-demo-ridge', sRidge.id);
  soilRepo.createSample(
    'soil-site-demo-ridge',
    {
      sampledAt: dayAgo(14),
      depthCm: 15,
      parameter: 'ph',
      value: 6.4,
      unit: 'pH',
      method: 'Field Electrode 1:1 Water',
      instrumentOrLab: 'EcoDemo Hanna Soil Probe',
      dataOrigin: 'MEASURED',
      note: '[DEMO] Pre-mulch surface horizon pH',
      isDemo: true,
    },
    uid,
    'researcher',
  );
  soilRepo.createSample(
    'soil-site-demo-ridge',
    {
      sampledAt: dayAgo(14),
      depthCm: 15,
      parameter: 'organic_carbon',
      value: 1.38,
      unit: '%',
      method: 'Loss-on-Ignition Lab Assay',
      instrumentOrLab: 'Showcase Soils Lab (Demo)',
      dataOrigin: 'IMPORTED',
      note: '[DEMO] Low baseline soil organic carbon',
      isDemo: true,
    },
    uid,
    'researcher',
  );
  soilRepo.createSample(
    'soil-site-demo-ridge',
    {
      sampledAt: dayAgo(2),
      depthCm: 15,
      parameter: 'moisture',
      value: 22.6,
      unit: '%',
      method: 'Volumetric TDR Probe',
      instrumentOrLab: 'DEMO_DEV_RIDGE_MAN',
      dataOrigin: 'MEASURED',
      note: '[DEMO] Improved soil moisture post woodchip mulch',
      isDemo: true,
    },
    uid,
    'researcher',
  );

  const sCreek = soilRepo.createSite(
    {
      name: 'Sample Creek Floodplain Riparian Zone (DEMO)',
      region: 'Sample Creek Basin',
      description: 'Alluvial clay-loam bank beneath riparian bio-swale.',
      lat: 39.741,
      lng: -105.221,
      precisionM: 25,
      elevationM: 1712,
      landUse: 'Riparian Wetland Buffer',
      soilTexture: 'Silty Clay Loam',
      privacyMode: 'public_approximate',
      isDemo: true,
    },
    uid,
  );
  sqliteDb.db.prepare('UPDATE soil_sites SET id = ? WHERE id = ?').run('soil-site-demo-creek', sCreek.id);
  soilRepo.createSample(
    'soil-site-demo-creek',
    {
      sampledAt: dayAgo(6),
      depthCm: 15,
      parameter: 'moisture',
      value: 31.4,
      unit: '%',
      method: 'Volumetric TDR Probe',
      instrumentOrLab: 'Showcase Field Kit',
      dataOrigin: 'MEASURED',
      note: '[DEMO] Riparian bank infiltration capacity test',
      isDemo: true,
    },
    uid,
    'researcher',
  );
  soilRepo.createSample(
    'soil-site-demo-creek',
    {
      sampledAt: dayAgo(6),
      depthCm: 15,
      parameter: 'ec',
      value: 0.62,
      unit: 'dS/m',
      method: '1:2 Saturated Extract',
      instrumentOrLab: 'Showcase Soils Lab (Demo)',
      dataOrigin: 'MEASURED',
      note: '[DEMO] Normal background salinity',
      isDemo: true,
    },
    uid,
    'researcher',
  );

  // 8. Water QA/QC Lab (Science Measurements)
  const scienceRepo = new ScienceRepository(sqliteDb);
  scienceRepo.saveInstrument({
    id: 'sci-inst-demo-creek',
    ownerUid: uid,
    name: 'Sample Creek Multiprobe Reference Sonde (DEMO)',
    manufacturer: 'EcoDemo Instruments',
    model: 'EXO-Demo-2',
    serialNumber: 'DEMO-SN-2026-01',
    supportedParameters: ['DO', 'TURBIDITY', 'PH', 'WATER_TEMPERATURE', 'EC'],
    measurementRangeByParam: {
      DO: { min: 0, max: 20, unit: 'mg/L' },
      TURBIDITY: { min: 0, max: 400, unit: 'NTU' },
      PH: { min: 2, max: 12, unit: 'dimensionless' },
    },
    resolution: '0.01 mg/L / 0.1 NTU',
    accuracySpec: '+/- 1.5% reading',
    calibrationIntervalDays: 90,
    currentCalibrationStatus: 'VALID',
    lastCalibrationAt: dayAgo(12),
    nextCalibrationDueAt: new Date(nowMs + 78 * 86_400_000).toISOString(),
    responsibleOrganization: SHOWCASE_USER_IDENTITY.organizationName,
    documentationRef: 'SOP-DEMO-WQ-01',
    isActive: true,
    notes: '[DEMO] Pre-seeded multiprobe sonde',
    createdAt: dayAgo(45),
    updatedAt: dayAgo(12),
  });
  scienceRepo.appendCalibrationRecord({
    id: 'sci-cal-demo-01',
    instrumentId: 'sci-inst-demo-creek',
    ownerUid: uid,
    parameter: 'TURBIDITY',
    calibrationDate: dayAgo(12),
    expirationDate: new Date(nowMs + 78 * 86_400_000).toISOString(),
    calibrationMethod: 'Two-point Formazin standard verification',
    referenceStandard: 'Formazin 20.0 NTU Primary Standard',
    referenceValue: 20.0,
    observedValue: 20.2,
    calibrationErrorAbs: 0.2,
    calibrationErrorPct: 1.0,
    acceptanceTolerancePct: 5.0,
    outcome: 'PASS',
    technician: SHOWCASE_USER_IDENTITY.displayName,
    documentRef: 'CAL-CERT-DEMO-01',
    auditHistory: [{ timestamp: dayAgo(12), actorUid: uid, action: 'CREATED', note: '[DEMO] Within 5% QA acceptance limit.' }],
    createdAt: dayAgo(12),
  });
  scienceRepo.saveMeasurement({
    id: 'sci-meas-demo-creek-do',
    ownerUid: uid,
    siteId: 'DEMO_SITE_001',
    siteLabel: 'Sample Creek Basin — Lower Weir',
    sampleId: 'SC-2026-014',
    campaignId: 'CAMP-DEMO-2026',
    parameter: 'DO',
    originalValue: 8.42,
    originalUnit: 'mg/L',
    canonicalValue: 8.42,
    canonicalUnit: 'mg/L',
    measuredAt: dayAgo(2),
    dataEntryAt: dayAgo(2),
    instrumentId: 'sci-inst-demo-creek',
    calibrationRef: 'sci-cal-demo-01',
    designation: 'FIELD',
    methodCode: 'EPA-360.1-OPTICAL',
    validationStatus: 'VALIDATED',
    qualityFlags: ['QC_PASS'],
    lat: 39.741,
    lng: -105.221,
    metadata: { isDemo: true, note: DEMO_DISCLAIMER_BANNER },
    createdAt: dayAgo(2),
    updatedAt: dayAgo(2),
  } as any);
  scienceRepo.saveQaResult(
    {
      id: 'qa-demo-creek-do-01',
      measurementId: 'sci-meas-demo-creek-do',
      overallStatus: 'PASS',
      ruleVersion: 'qa-v1.0',
      evaluatedAt: dayAgo(2),
      flags: [],
      checks: [
        { code: 'RANGE_CHECK', passed: true, severity: 'INFO', message: '8.42 mg/L within valid [0, 20] mg/L range.' },
        { code: 'CALIBRATION_CHECK', passed: true, severity: 'INFO', message: 'Instrument calibration valid.' },
      ],
    } as any,
    uid,
  );
  scienceRepo.saveUncertainty({
    id: 'sci-unc-demo-01',
    measurementId: 'sci-meas-demo-creek-do',
    combinedStandardUncertainty: 0.08,
    expandedUncertainty: 0.16,
    coverageFactor: 2,
    isComplete: true,
    method: 'GUM_TYPE_AB',
    version: '1.0',
    createdAt: dayAgo(2),
    updatedAt: dayAgo(2),
  } as any);

  // 9. Hydrology (F10)
  const hydroRepo = new HydrologyRepository(sqliteDb);
  const demDatasetMeta = {
    datasetId: 'dem-demo-creek-30m',
    providerId: 'aws-srtm-skadi' as const,
    productName: 'Sample Creek SRTM 30m Subset (DEMO)',
    productVersion: 'v1.0-demo',
    tileIds: ['N39W106'],
    bbox: [-105.245, 39.730, -105.200, 39.760] as [number, number, number, number],
    nativeResolutionM: 30,
    analysisResolutionM: 30,
    nativeCrs: 'EPSG:4326',
    projectedCrsEpsg: 32613,
    projectedCrsLabel: 'WGS 84 / UTM zone 13N',
    horizontalUnits: 'meters' as const,
    verticalUnits: 'meters' as const,
    acquisitionDate: '2026-01-15',
    width: 40,
    height: 30,
    cellWidthM: 30,
    cellHeightM: 30,
    cellAreaM2: 900,
    validCellCount: 1200,
    totalCellCount: 1200,
    nodataPct: 0,
    minElevationM: 1692,
    maxElevationM: 1848,
    meanElevationM: 1756,
    medianElevationM: 1752,
    rangeElevationM: 156,
    stdDevElevationM: 34.2,
    flatCellPct: 2.1,
    lowReliefFraction: 0.08,
    noDataValue: -9999,
    sha256: crypto.createHash('sha256').update('dem-demo-creek-30m').digest('hex'),
    checksumVerified: true,
    sourceFiles: ['N39W106-demo-subset.tif'],
    attribution: 'Preloaded Demonstration DEM Subset (Offline Sandbox)',
    license: 'Public Domain / Demo Fixture',
    isUserUpload: false,
    createdAt: dayAgo(9),
  };
  hydroRepo.saveDemDataset({ metadata: demDatasetMeta, ownerUid: uid });
  hydroRepo.saveAnalysisRun({
    id: 'hyd-demo-creek-01',
    ownerUid: uid,
    ownerDisplay: SHOWCASE_USER_IDENTITY.displayName,
    title: 'Sample Creek Basin Watershed & Connectivity (DEMO)',
    aoiLabel: 'Sample Creek Basin',
    bbox: [-105.245, 39.730, -105.200, 39.760],
    crsEpsg: 4326,
    areaKm2: 4.82,
    providerId: 'aws-srtm-skadi',
    demMetadata: demDatasetMeta,
    status: 'COMPLETED',
    confidenceCategory: 'HIGH_TOPOLOGY_VERIFIED',
    parameters: {
      conditioningMethod: 'PRIORITY_FLOOD',
      flowAlgorithm: 'D8',
      streamThresholdKm2: 0.45,
      pourPoint: { lat: 39.741, lng: -105.221 },
    },
    qualityReport: {
      filledCells: 18,
      maxSinkDepthM: 0.85,
      drainageDensityKmPerKm2: 2.14,
      warnings: ['Demonstration terrain conditioning run'],
    },
    streamNetwork: {
      networkId: 'str-demo-creek-01',
      origin: 'DERIVED_DEM',
      thresholdKm2: 0.45,
      reachCount: 14,
      maxStrahlerOrder: 3,
      totalLengthKm: 10.31,
      geojson: {
        type: 'FeatureCollection',
        features: [
          {
            type: 'Feature',
            properties: { order: 3, reach: 'Sample Creek Mainstem' },
            geometry: { type: 'LineString', coordinates: [[-105.236, 39.752], [-105.227, 39.745], [-105.221, 39.741]] },
          },
        ],
      },
    },
    watersheds: [
      {
        watershedId: 'ws-demo-creek-01',
        label: 'Sample Creek Lower Weir Catchment',
        areaKm2: 4.82,
        perimeterKm: 9.4,
        meanSlopePct: 6.8,
        touchesDemEdge: false,
        pourPoint: { lat: 39.741, lng: -105.221 },
        boundaryGeoJson: {
          type: 'Feature',
          properties: { watershedId: 'ws-demo-creek-01', name: 'Sample Creek Basin' },
          geometry: {
            type: 'Polygon',
            coordinates: [[[-105.232, 39.736], [-105.212, 39.736], [-105.212, 39.748], [-105.232, 39.748], [-105.232, 39.736]]],
          },
        },
      },
    ],
    connectivityResults: [
      {
        connectivityId: 'conn-demo-creek-01',
        status: 'CONNECTED',
        confidenceCategory: 'HIGH_TOPOLOGY_VERIFIED',
        upstreamPoint: { lat: 39.754, lng: -105.236, label: 'Ridge Terrace B' },
        downstreamPoint: { lat: 39.741, lng: -105.221, label: 'Sample Creek Weir' },
        connected: true,
        flowDistanceKm: 1.84,
        elevationDropM: 103,
        meanSlopePct: 5.6,
        explanation: 'Ridge Terrace B drains via northern swale directly into Sample Creek Weir.',
      },
    ],
    limitations: ['Demonstration watershed delineation using preloaded 30m DEM subset.'],
    createdAt: dayAgo(9),
    updatedAt: dayAgo(9),
  } as any);

  // 10. Satellite Analysis (F13 — offline preloaded DEMO scenes)
  const satRepo = new SatelliteRepository(sqliteDb);
  const preSceneId = 'S2A_DEMO_CREEK_20260410';
  const postSceneId = 'S2A_DEMO_CREEK_20260915';
  const creekBbox: [number, number, number, number] = [-105.235, 39.734, -105.210, 39.752];
  satRepo.upsertScenes(
    [
      {
        sceneId: preSceneId,
        collection: 'sentinel-2-l2a',
        acquisitionDatetimeUtc: '2026-04-10T17:42:10Z',
        cloudCoverPercent: 4.2,
        mgrsTile: '13SDD',
        bbox: creekBbox,
        geometry: { type: 'Polygon', coordinates: [[[-105.235, 39.734], [-105.210, 39.734], [-105.210, 39.752], [-105.235, 39.752], [-105.235, 39.734]]] },
        platform: 'Sentinel-2A (DEMO Preloaded)',
        processingLevel: 'L2A',
        bandsAvailable: ['B02', 'B03', 'B04', 'B08', 'B11', 'SCL'],
        dataOrigin: 'DEMO_PRELOADED_SCENE',
        cachedAt: dayAgo(7),
      },
      {
        sceneId: postSceneId,
        collection: 'sentinel-2-l2a',
        acquisitionDatetimeUtc: '2026-09-15T17:42:18Z',
        cloudCoverPercent: 2.8,
        mgrsTile: '13SDD',
        bbox: creekBbox,
        geometry: { type: 'Polygon', coordinates: [[[-105.235, 39.734], [-105.210, 39.734], [-105.210, 39.752], [-105.235, 39.752], [-105.235, 39.734]]] },
        platform: 'Sentinel-2A (DEMO Preloaded)',
        processingLevel: 'L2A',
        bandsAvailable: ['B02', 'B03', 'B04', 'B08', 'B11', 'SCL'],
        dataOrigin: 'DEMO_PRELOADED_SCENE',
        cachedAt: dayAgo(3),
      },
    ] as any,
    new Map(),
  );
  satRepo.saveAnalysisRun({
    id: 'sat-run-demo-creek-ndvi',
    ownerUid: uid,
    ownerDisplay: SHOWCASE_USER_IDENTITY.displayName,
    analysisType: 'TEMPORAL_CHANGE',
    title: 'Sample Creek Riparian Bio-Swale NDVI Change (DEMO)',
    aoiLabel: 'Sample Creek Basin',
    aoiGeoJson: {
      type: 'Polygon',
      coordinates: [[[-105.232, 39.736], [-105.212, 39.736], [-105.212, 39.748], [-105.232, 39.748], [-105.232, 39.736]]],
    },
    bbox: creekBbox,
    crsEpsg: 4326,
    areaKm2: 4.82,
    status: 'COMPLETED',
    availabilityStatus: 'AVAILABLE_DEMO_PRELOADED',
    sceneIds: [preSceneId, postSceneId],
    parameters: { index: 'NDVI', maxCloudCover: 20, preSceneId, postSceneId },
    summary: {
      meanPreIndex: 0.34,
      meanPostIndex: 0.45,
      meanDelta: 0.11,
      validCoveragePct: 96.4,
      attribution: 'Preloaded Sentinel-2 DEMO Demonstration Scene Pair',
    },
    limitations: ['Offline preloaded Sentinel-2 demonstration scene pair; live Copernicus queries disabled in Showcase Demo.'],
    changeResults: [
      {
        category: 'VEGETATION_GAIN',
        pixelCount: 1420,
        areaM2: 142000,
        areaHa: 14.2,
        areaKm2: 0.142,
        percentOfValidPairedPixels: 29.5,
        percentOfTotalAoiPixels: 28.4,
        meanDeltaPrimaryIndex: 0.14,
        classificationType: 'DEMO_THRESHOLD_CLASS',
      } as any,
    ],
  });

  // 11. Environmental Digital Twin (F06)
  const dtRepo = new DigitalTwinRepository(sqliteDb);
  const creekBoundaryFeature: GeoJSON.Feature<GeoJSON.Polygon> = {
    type: 'Feature',
    properties: { name: 'Sample Creek Basin' },
    geometry: {
      type: 'Polygon',
      coordinates: [[[-105.232, 39.736], [-105.212, 39.736], [-105.212, 39.748], [-105.232, 39.748], [-105.232, 39.736]]],
    },
  };
  dtRepo.createModel({
    id: 'dt-model-demo-creek',
    ownerUid: uid,
    ownerDisplay: SHOWCASE_USER_IDENTITY.displayName,
    workspaceId: 'default',
    name: 'Sample Creek Basin Digital Twin (DEMO SWMM)',
    description: 'Hydrological rainfall-runoff and bio-swale attenuation model linked to Sample Creek watershed & BACI evaluation.',
    studyArea: 'Sample Creek Basin (4.82 km2)',
    crsEpsg: 4326,
    f04AnalysisRunId: 'hyd-demo-creek-01',
    f04WatershedId: 'ws-demo-creek-01',
    demDatasetId: 'dem-demo-creek-30m',
    f03AnalysisRunId: 'sat-run-demo-creek-ndvi',
    status: 'COMPLETED_UNCALIBRATED',
    calibrationStatus: 'UNCALIBRATED',
    validationStatus: 'NOT_VALIDATED',
    modelVersion: 1,
    isArchived: false,
    boundaryGeoJson: creekBoundaryFeature,
    config: {
      infiltrationModel: 'CURVE_NUMBER',
      flowRoutingModel: 'KINWAVE',
      stepMinutes: 5,
      simulationHours: 6,
      allowUncalibratedScenarioPhysics: true,
    } as any,
    provenance: {
      watershedSource: 'DEM_DERIVED' as any,
      demSource: 'REAL_REMOTE_SENSING_DATA',
      drainageOrigin: 'DEM_DERIVED_DRAINAGE_NETWORK',
      remoteSensingSource: 'REAL_REMOTE_SENSING_DATA',
      notes: ['Showcase Demo pre-populated EPA SWMM 5.2.4 watershed digital twin'],
    },
    validationSummary: {
      readyToRun: true,
      missingRequirements: [],
    },
    createdAt: dayAgo(8),
    updatedAt: dayAgo(2),
  });
  dtRepo.saveDrainageAndSubcatchments({
    modelId: 'dt-model-demo-creek',
    originType: 'DEM_DERIVED_DRAINAGE_NETWORK',
    name: 'Sample Creek Reach Network (DEMO)',
    crsEpsg: 4326,
    isVerified: true,
    validation: { valid: true, errors: [], warnings: [], nodeCount: 3, conduitCount: 2, subcatchmentCount: 2 },
    nowIso: dayAgo(8),
    nodes: [
      { nodeCode: 'J-UPPER', nodeType: 'JUNCTION', lat: 39.747, lng: -105.228, invertElevM: 1742, maxDepthM: 2.5, initDepthM: 0.1, storageAreaM2: null, provenanceLabel: 'SYNTHETIC_TEST_DATA' },
      { nodeCode: 'J-SWALE', nodeType: 'STORAGE', lat: 39.743, lng: -105.224, invertElevM: 1726, maxDepthM: 2.8, initDepthM: 0.2, storageAreaM2: 420, provenanceLabel: 'SYNTHETIC_TEST_DATA' },
      { nodeCode: 'OUT-WEIR', nodeType: 'OUTFALL', lat: 39.741, lng: -105.221, invertElevM: 1712, maxDepthM: 2.2, initDepthM: 0.0, storageAreaM2: null, boundaryCondition: 'FREE', provenanceLabel: 'REAL_OBSERVATIONAL_DATA' },
    ],
    conduits: [
      { conduitCode: 'C-NORTH', fromNodeCode: 'J-UPPER', toNodeCode: 'J-SWALE', lengthM: 640, shape: 'TRAPEZOIDAL', geom1M: 1.8, geom2M: 3.0, roughness: 0.032, slopePct: 2.5, provenanceLabel: 'SYNTHETIC_TEST_DATA' },
      { conduitCode: 'C-LOWER', fromNodeCode: 'J-SWALE', toNodeCode: 'OUT-WEIR', lengthM: 480, shape: 'TRAPEZOIDAL', geom1M: 2.0, geom2M: 3.5, roughness: 0.035, slopePct: 2.9, provenanceLabel: 'SYNTHETIC_TEST_DATA' },
    ],
    subcatchments: [
      { subcatchmentCode: 'SUB-UPPER', outletNodeCode: 'J-UPPER', areaHa: 245, imperviousPct: 18, widthM: 420, slopePct: 5.4, curveNumber: 74, depressionStorageImpervMm: 1.5, depressionStoragePervMm: 4.0, landCoverSource: 'REAL_REMOTE_SENSING_DATA', soilSource: 'USER_PROVIDED_DATA', geometryGeoJson: null },
      { subcatchmentCode: 'SUB-LOWER', outletNodeCode: 'J-SWALE', areaHa: 237, imperviousPct: 28, widthM: 390, slopePct: 3.2, curveNumber: 79, depressionStorageImpervMm: 1.5, depressionStoragePervMm: 4.0, landCoverSource: 'REAL_REMOTE_SENSING_DATA', soilSource: 'USER_PROVIDED_DATA', geometryGeoJson: null },
    ],
  });
  const baseScenId = 'scen-demo-creek-base';
  const swaleScenId = 'scen-demo-creek-swale';
  dtRepo.saveScenario({
    id: baseScenId,
    modelId: 'dt-model-demo-creek',
    ownerUid: uid,
    name: 'Baseline 2-Hr Storm Event (DEMO)',
    scenarioType: 'BASELINE',
    parentScenarioId: null,
    description: 'Pre-intervention baseline storm runoff under current land cover.',
    rainfallDatasetId: null,
    pollutantDatasetId: null,
    parameterOverrides: {},
    interventions: [],
    hypotheticalRainfall: {
      label: 'Design 36 mm / 2h Storm (Scenario Assumption)',
      isScenarioAssumption: true,
      durationMinutes: 120,
      stepMinutes: 10,
      peakIntensityMmHr: 42,
      totalDepthMm: 36,
      distributionProfile: 'TRIANGULAR_CHICAGO',
      returnPeriodNote: 'Hypothetical design storm for showcase scenario comparison',
      returnPeriodSupportedByEvidence: false,
    },
    pollutantConfig: null,
    assumptions: ['Hypothetical rainfall depth 36 mm; uncalibrated SWMM parameters'],
    validation: { valid: true, errors: [], warnings: [], differencesFromBaseline: [] },
    createdAt: dayAgo(7),
    updatedAt: dayAgo(7),
  });
  dtRepo.saveScenario({
    id: swaleScenId,
    modelId: 'dt-model-demo-creek',
    ownerUid: uid,
    name: 'Riparian Bio-Swale Attenuation (DEMO)',
    scenarioType: 'INTERVENTION',
    parentScenarioId: baseScenId,
    description: 'Simulates Sample Creek vegetated buffer strip + 420 m2 detention bio-swale.',
    rainfallDatasetId: null,
    pollutantDatasetId: null,
    parameterOverrides: { imperviousPctDelta: -6, curveNumberDelta: -4 },
    interventions: [
      {
        id: 'dt-int-swale',
        interventionType: 'VEGETATED_BUFFER',
        label: 'Riparian Bio-Swale & Buffer',
        targetId: 'J-SWALE',
        isSimulatedIntervention: true,
        isPhysicallyImplemented: false,
        parameters: { detentionVolumeM3: 1850, infiltrationGainPct: 18 },
        assumptions: 'Modelled buffer width 12m along lower reach',
        expectedMechanism: 'Slows overland flow and increases bank infiltration',
        limitations: 'Uncalibrated physics scenario pending multi-storm flow gauge validation',
      },
    ],
    hypotheticalRainfall: {
      label: 'Design 36 mm / 2h Storm (Scenario Assumption)',
      isScenarioAssumption: true,
      durationMinutes: 120,
      stepMinutes: 10,
      peakIntensityMmHr: 42,
      totalDepthMm: 36,
      distributionProfile: 'TRIANGULAR_CHICAGO',
      returnPeriodNote: 'Matched design storm to Baseline',
      returnPeriodSupportedByEvidence: false,
    },
    pollutantConfig: null,
    assumptions: ['Matched rainfall to baseline scenario'],
    validation: {
      valid: true,
      errors: [],
      warnings: [],
      differencesFromBaseline: [{ field: 'curveNumberDelta', baseline: 0, scenario: -4 }],
    },
    createdAt: dayAgo(6),
    updatedAt: dayAgo(6),
  });

  const makeSwmmRun = (runId: string, scenarioId: string, peakCms: number, runoffMm: number, floodM3: number) => {
    const timestamps = Array.from({ length: 12 }, (_, idx) => new Date(nowMs - (12 - idx) * 600_000).toISOString());
    const rain = [4, 9, 18, 32, 42, 34, 21, 14, 9, 5, 2, 0];
    const flow = rain.map((r) => Number(((r / 42) * peakCms).toFixed(2)));
    const massBalance = {
      runoffWaterBalance: {
        equation: 'Precip = Infil + Evap + Runoff + StorageDelta',
        terms: [
          { label: 'Total Precipitation', value: 36.0, unit: 'mm' },
          { label: 'Infiltration Loss', value: Number((35.5 - runoffMm).toFixed(1)), unit: 'mm' },
          { label: 'Surface Runoff', value: runoffMm, unit: 'mm' },
        ],
        residual: 0.11,
        residualUnit: 'mm',
        relativeErrorPct: 0.31,
        tolerancePct: 2.0,
        passed: true,
        explanation: 'Continuity error within 2% SWMM tolerance.',
      },
      routingWaterBalance: {
        equation: 'Inflow = Outflow + Storage',
        terms: [{ label: 'Total Inflow', value: Number((runoffMm * 482).toFixed(0)), unit: 'm3' }],
        residual: 12,
        residualUnit: 'm3',
        relativeErrorPct: 0.28,
        tolerancePct: 2.0,
        passed: true,
        explanation: 'Flow routing mass balance verified.',
      },
      pollutantMassBalance: null,
      overallVerified: true,
    };
    dtRepo.saveRun({
      id: runId,
      modelId: 'dt-model-demo-creek',
      scenarioId,
      ownerUid: uid,
      ownerDisplay: SHOWCASE_USER_IDENTITY.displayName,
      modelVersion: 1,
      status: 'COMPLETED_UNCALIBRATED',
      engineName: 'ecosphere-epaswmm-5.2.4',
      engineVersion: '5.2.4',
      inputChecksum: crypto.createHash('sha256').update(runId).digest('hex'),
      randomSeed: 42,
      clonedFromRunId: null,
      configSnapshot: { stepMinutes: 10, demo: true },
      results: {
        summary: {
          totalRainfallMm: 36.0,
          totalInfiltrationMm: Number((35.5 - runoffMm).toFixed(1)),
          totalEvaporationMm: 0.5,
          totalRunoffMm: runoffMm,
          totalRunoffVolumeM3: Math.round(runoffMm * 482),
          peakOutfallDischargeCms: peakCms,
          peakRunoffRateCms: Number((peakCms * 1.06).toFixed(2)),
          timeToPeakIso: timestamps[4],
          timeToPeakMinutes: 50,
          floodedNodesCount: floodM3 > 0 ? 1 : 0,
          totalFloodingVolumeM3: floodM3,
          maxNodeDepthM: floodM3 > 0 ? 2.1 : 1.4,
          maxStorageVolumeM3: floodM3 > 0 ? 940 : 1480,
          pollutantEvaluated: false,
          pollutantCode: null,
          totalPollutantLoadKg: null,
          peakPollutantConcentrationMgL: null,
          pollutantMissingReason: 'No continuous TSS gauge attached to this design storm scenario.',
        },
        timeSeries: {
          timestamps,
          rainfallIntensityMmHr: rain,
          runoffCms: flow,
          outfallDischargeCms: flow,
          maxNodeDepthM: flow.map((v) => Number((0.4 + v * 0.45).toFixed(2))),
          storageVolumeM3: flow.map((v) => Math.round(v * 320)),
          pollutantConcentrationMgL: flow.map(() => null),
          pollutantLoadKgPerStep: flow.map(() => null),
        },
        nodesSummary: [
          { nodeCode: 'J-UPPER', nodeType: 'JUNCTION', maxDepthM: 1.5, peakInflowCms: peakCms * 0.6, floodingHours: 0, floodingVolumeM3: 0, surcharged: false },
          { nodeCode: 'J-SWALE', nodeType: 'STORAGE', maxDepthM: floodM3 > 0 ? 2.1 : 1.4, peakInflowCms: peakCms, floodingHours: floodM3 > 0 ? 0.3 : 0, floodingVolumeM3: floodM3, surcharged: floodM3 > 0 },
        ],
        conduitsSummary: [
          { conduitCode: 'C-NORTH', fromNodeCode: 'J-UPPER', toNodeCode: 'J-SWALE', maxFlowCms: Number((peakCms * 0.62).toFixed(2)), maxVelocityMs: 1.42, capacityRatio: 0.58 },
          { conduitCode: 'C-LOWER', fromNodeCode: 'J-SWALE', toNodeCode: 'OUT-WEIR', maxFlowCms: peakCms, maxVelocityMs: 1.65, capacityRatio: floodM3 > 0 ? 0.89 : 0.67 },
        ],
        massBalance,
        swmmReportExcerpt: `[DEMO] EPA SWMM 5.2.4 Simulation Run ${runId} completed cleanly.`,
      },
      massBalance,
      warnings: ['Scenario physics are uncalibrated; do not cite as real stream gauge measurements.'],
      limitations: ['Pre-seeded demonstration simulation output'],
      provenance: {
        resultClassification: 'UNCALIBRATED_SIMULATION',
        rainfallClassification: 'SYNTHETIC_TEST_DATA',
        drainageOrigin: 'DEM_DERIVED_DRAINAGE_NETWORK',
        pollutantClassification: 'NOT_AVAILABLE',
        pythonVersion: '3.12',
        swmmVersion: '5.2.4',
        inputDatasetChecksums: { baseline: 'demo' },
      },
      error: null,
      startedAt: dayAgo(5),
      completedAt: dayAgo(5),
      createdAt: dayAgo(5),
    });
  };
  makeSwmmRun('dt-run-demo-base', baseScenId, 2.84, 14.2, 185);
  makeSwmmRun('dt-run-demo-swale', swaleScenId, 2.12, 10.6, 0);

  // 12. Interventions (F08) + F17 Recommendations
  const recRepo = new RecommendationRepository(sqliteDb.db);
  const recRes1 = recRepo.createRequestAndGenerate({
    userUid: uid,
    locationName: 'Sample Creek Basin (DEMO CASE A)',
    issue: 'Stormwater sediment turbidity plume and peak creek bank erosion',
    budgetLevel: 'Moderate',
    peopleAvailable: '6-20',
    timeframe: '1-3 months',
  });
  recRepo.createRequestAndGenerate({
    userUid: uid,
    locationName: 'Ridge Sample Plot (DEMO CASE B)',
    issue: 'Low soil organic carbon, moisture loss, and terrace rill erosion',
    budgetLevel: 'Low',
    peopleAvailable: '6-20',
    timeframe: '6+ months',
  });
  recRepo.createRequestAndGenerate({
    userUid: uid,
    locationName: 'Urban Drainage Corridor (DEMO CASE C)',
    issue: 'Storm drain plastic litter clogging and particulate air pollution',
    budgetLevel: 'Moderate',
    peopleAvailable: '20+',
    timeframe: '1-3 months',
  });

  const intRepo = new InterventionRepository(sqliteDb);
  const int1 = intRepo.createIntervention(
    {
      title: 'Sample Creek Riparian Bio-Swale Stabilization [DEMO]',
      category: 'water',
      locationLabel: 'Sample Creek Basin — Lower Reach',
      lat: 39.741,
      lng: -105.221,
      precisionM: 25,
      problem: 'High storm runoff turbidity spikes (up to 41.8 NTU) and bank erosion below North Culvert.',
      action: 'Install 140m vegetated riparian filter strip, check-dam bio-swale, and native willow/sycamore stakes.',
      expectedOutcome: 'Reduce post-storm turbidity peaks by 20-30% and stabilize bank toe.',
      safetyPermissions: 'Municipal park demo right-of-way clearance; PPE required for instream work.',
      start: dayAgo(35).slice(0, 10),
      end: new Date(nowMs + 45 * 86_400_000).toISOString().slice(0, 10),
      submitProposal: true,
      linkedEvidence: ['rep-demo-creek-01'],
      linkedRecommendationId: recRes1.recommendations[0]?.id,
      indicators: [{ name: 'Turbidity', unit: 'NTU', baselineValue: 34.2, targetValue: 22.0, currentValue: 22.8 }],
      limitationsNotes: 'Demonstrates full lifecycle from risk/recommendation to community verification.',
    } as any,
    { uid, displayName: SHOWCASE_USER_IDENTITY.displayName },
  );
  sqliteDb.db.prepare('UPDATE interventions SET id = ?, stage = ?, status = ?, verification_state = ? WHERE id = ?').run(
    'int-demo-creek-01',
    'COMPLETED',
    'EVALUATED',
    'COMMUNITY_VERIFIED',
    int1.id,
  );
  sqliteDb.db.prepare('UPDATE intervention_participants SET intervention_id = ? WHERE intervention_id = ?').run('int-demo-creek-01', int1.id);
  sqliteDb.db.prepare('UPDATE intervention_indicators SET intervention_id = ? WHERE intervention_id = ?').run('int-demo-creek-01', int1.id);
  const ms1 = intRepo.addMilestone('int-demo-creek-01', {
    title: 'Excavate bio-swale basin & seed riparian sedges',
    dueDate: dayAgo(20).slice(0, 10),
    ownerUid: uid,
    ownerDisplay: SHOWCASE_USER_IDENTITY.displayName,
  });
  intRepo.updateMilestone('int-demo-creek-01', ms1.id, { completed: true });

  const int2 = intRepo.createIntervention(
    {
      title: 'Ridge Contour Mulching & Oak Guild Planting [DEMO]',
      category: 'soil',
      locationLabel: 'Ridge Sample Plot — Terrace B',
      lat: 39.754,
      lng: -105.236,
      precisionM: 50,
      problem: 'Low soil organic carbon (1.38%) and storm rill wash on upland terrace.',
      action: 'Spread contour woodchip mulch windrows and maintain White Oak cohort DEMO_TREE_002.',
      expectedOutcome: 'Increase topsoil moisture retention above 22% and stabilize terrace.',
      safetyPermissions: 'Land steward permission logged; non-motorized hand tools only.',
      start: dayAgo(20).slice(0, 10),
      submitProposal: true,
      linkedEvidence: ['rep-demo-ridge-03'],
      indicators: [{ name: 'Soil Moisture', unit: '%', baselineValue: 18.2, targetValue: 24.0, currentValue: 22.6 }],
    } as any,
    { uid, displayName: SHOWCASE_USER_IDENTITY.displayName },
  );
  sqliteDb.db.prepare('UPDATE interventions SET id = ?, stage = ?, status = ? WHERE id = ?').run(
    'int-demo-ridge-02',
    'IN_PROGRESS',
    'IMPLEMENTED',
    int2.id,
  );
  sqliteDb.db.prepare('UPDATE intervention_participants SET intervention_id = ? WHERE intervention_id = ?').run('int-demo-ridge-02', int2.id);
  sqliteDb.db.prepare('UPDATE intervention_indicators SET intervention_id = ? WHERE intervention_id = ?').run('int-demo-ridge-02', int2.id);

  const int3 = intRepo.createIntervention(
    {
      title: 'Urban Drainage Catch-Basin Pollutant Trap [DEMO]',
      category: 'waste',
      locationLabel: 'Urban Drainage Corridor — Inlet 12',
      lat: 39.732,
      lng: -105.206,
      precisionM: 25,
      problem: 'Storm inlet plastic debris and oil drum runoff hazard.',
      action: 'Install stainless mesh catch-basin insert and dispatch hazmat containment.',
      expectedOutcome: 'Capture >85% coarse floatables prior to creek discharge.',
      safetyPermissions: 'Municipal storm crew permit #DEMO-SW-12.',
      start: dayAgo(12).slice(0, 10),
      submitProposal: true,
      linkedEvidence: ['rep-demo-urban-02'],
      indicators: [{ name: 'Intercepted Litter', unit: 'kg', baselineValue: 0, targetValue: 25, currentValue: 18.4 }],
    } as any,
    { uid, displayName: SHOWCASE_USER_IDENTITY.displayName },
  );
  sqliteDb.db.prepare('UPDATE interventions SET id = ?, stage = ?, status = ? WHERE id = ?').run(
    'int-demo-urban-03',
    'COMPLETED',
    'EVALUATED',
    int3.id,
  );
  sqliteDb.db.prepare('UPDATE intervention_participants SET intervention_id = ? WHERE intervention_id = ?').run('int-demo-urban-03', int3.id);
  sqliteDb.db.prepare('UPDATE intervention_indicators SET intervention_id = ? WHERE intervention_id = ?').run('int-demo-urban-03', int3.id);

  // 13. F18 Comparison Engine + F07 BACI Impact Evaluation
  const cmpRepo = new ComparisonRepository(sqliteDb);
  cmpRepo.saveGroup({
    id: 'cmp-demo-creek-01',
    ownerUid: uid,
    ownerDisplay: SHOWCASE_USER_IDENTITY.displayName,
    name: 'Sample Creek Bio-Swale vs Upper Control Reach (DEMO)',
    description: 'Evaluates hydrological, ecological, and measurement comparability prior to BACI handoff.',
    studyRef: 'DEMO_SITE_001',
    interventionId: 'int-demo-creek-01',
    objective: 'Confirm non-spillover reference site for turbidity impact modeling',
    parameterCode: 'turbidity',
    canonicalUnit: 'NTU',
    beforeStart: dayAgo(60),
    beforeEnd: dayAgo(35),
    afterStart: dayAgo(30),
    afterEnd: dayAgo(1),
    timezone: 'UTC',
    f04ConnectivityId: 'conn-demo-creek-01',
    inclusionCriteria: { maxElevationDiffM: 150, requireNoSpillover: true },
    thresholds: {
      minBeforeObservations: 3,
      minAfterObservations: 3,
      maxDistanceKm: 100,
      minTemporalOverlapRatio: 0.5,
      eligibleScoreThreshold: 0.72,
      provisionalScoreThreshold: 0.55,
      requireValidatedQa: false,
      excludeExpiredCalibration: true,
      minBaselineCorrelationPairs: 4,
    },
    weights: {
      geographic: 0.1,
      hydrological: 0.2,
      temporal: 0.18,
      parameter: 0.14,
      dataQuality: 0.14,
      environmental: 0.08,
      interventionExposure: 0.1,
      baselineTrend: 0.06,
    },
    status: 'APPROVED',
    version: 1,
    createdAt: dayAgo(14),
    updatedAt: dayAgo(5),
  });
  cmpRepo.upsertGroupSite({
    id: 'cmps-demo-treat',
    groupId: 'cmp-demo-creek-01',
    siteId: 'DEMO_SITE_001',
    sourceEntity: 'impact_sites',
    siteName: 'Sample Creek Lower Weir (Treatment)',
    siteRole: 'TREATMENT',
    addedByUid: uid,
    notes: 'Bio-swale intervention reach',
    createdAt: dayAgo(14),
    updatedAt: dayAgo(14),
  });
  cmpRepo.upsertGroupSite({
    id: 'cmps-demo-ctrl',
    groupId: 'cmp-demo-creek-01',
    siteId: 'DEMO_SITE_CTRL_UPPER',
    sourceEntity: 'impact_sites',
    siteName: 'Upper Reference Tributary (Control)',
    siteRole: 'APPROVED_COMPARISON',
    addedByUid: uid,
    notes: 'Independent upstream tributary unaffected by lower bio-swale',
    createdAt: dayAgo(14),
    updatedAt: dayAgo(14),
  });
  cmpRepo.saveAssessment({
    id: 'cmpa-demo-creek-01',
    groupId: 'cmp-demo-creek-01',
    siteId: 'DEMO_SITE_CTRL_UPPER',
    treatmentSiteId: 'DEMO_SITE_001',
    assessmentVersion: 1,
    scoringModelVersion: 'cmp-v1.0',
    aggregateScore: 0.845,
    effectiveWeightSum: 1.0,
    eligibilityStatus: 'ELIGIBLE',
    baselineEvidenceStatus: 'EVALUATED',
    disqualifiers: [],
    dimensions: [
      { code: 'HYDROLOGICAL_INDEPENDENCE', label: 'Hydrological Independence', weight: 0.35, rawScore: 90, status: 'PASS', explanation: 'Separate tributary confluence; zero bio-swale spillover.' },
      { code: 'BASELINE_SYNCHRONY', label: 'Baseline Trend Alignment', weight: 0.35, rawScore: 82, status: 'PASS', explanation: 'Matched storm season window and turbidimeter unit (NTU).' },
      { code: 'LAND_COVER', label: 'Catchment Land Cover', weight: 0.30, rawScore: 81, status: 'PASS', explanation: 'Similar mixed shrubland/suburban gradient.' },
    ] as any,
    thresholds: {
      minBeforeObservations: 3,
      minAfterObservations: 3,
      maxDistanceKm: 100,
      minTemporalOverlapRatio: 0.5,
      eligibleScoreThreshold: 0.72,
      provisionalScoreThreshold: 0.55,
      requireValidatedQa: false,
      excludeExpiredCalibration: true,
      minBaselineCorrelationPairs: 4,
    },
    weights: {
      geographic: 0.1,
      hydrological: 0.2,
      temporal: 0.18,
      parameter: 0.14,
      dataQuality: 0.14,
      environmental: 0.08,
      interventionExposure: 0.1,
      baselineTrend: 0.06,
    },
    warnings: [],
    missingInformation: [],
    assessedByUid: uid,
    assessedAt: dayAgo(5),
    isCurrent: true,
  });

  // Group 2 demonstrating hard disqualifier
  cmpRepo.saveGroup({
    id: 'cmp-demo-urban-disq',
    ownerUid: uid,
    ownerDisplay: SHOWCASE_USER_IDENTITY.displayName,
    name: 'Urban Corridor Outfall #4 Spillover Screening (DEMO Disqualifier)',
    description: 'Demonstrates scientific hard disqualifier overriding aggregate similarity score.',
    studyRef: 'DEMO_SITE_003',
    interventionId: 'int-demo-urban-03',
    objective: 'Screen downstream outfall reach as potential control',
    parameterCode: 'turbidity',
    canonicalUnit: 'NTU',
    beforeStart: dayAgo(30),
    beforeEnd: dayAgo(15),
    afterStart: dayAgo(14),
    afterEnd: dayAgo(1),
    timezone: 'UTC',
    f04ConnectivityId: null,
    inclusionCriteria: { requireNoSpillover: true },
    thresholds: {
      minBeforeObservations: 3,
      minAfterObservations: 3,
      maxDistanceKm: 100,
      minTemporalOverlapRatio: 0.5,
      eligibleScoreThreshold: 0.72,
      provisionalScoreThreshold: 0.55,
      requireValidatedQa: false,
      excludeExpiredCalibration: true,
      minBaselineCorrelationPairs: 4,
    },
    weights: {
      geographic: 0.1,
      hydrological: 0.2,
      temporal: 0.18,
      parameter: 0.14,
      dataQuality: 0.14,
      environmental: 0.08,
      interventionExposure: 0.1,
      baselineTrend: 0.06,
    },
    status: 'IN_REVIEW',
    version: 1,
    createdAt: dayAgo(5),
    updatedAt: dayAgo(2),
  });
  cmpRepo.upsertGroupSite({
    id: 'cmps-demo-urban-bad',
    groupId: 'cmp-demo-urban-disq',
    siteId: 'DEMO_SITE_URBAN_OUT4',
    sourceEntity: 'impact_sites',
    siteName: 'Downstream Outfall #4 (Disqualified Control)',
    siteRole: 'REJECTED_COMPARISON',
    addedByUid: uid,
    notes: 'Receives direct upstream stormwater effluent from treatment inlet.',
    createdAt: dayAgo(5),
    updatedAt: dayAgo(2),
  });
  cmpRepo.saveAssessment({
    id: 'cmpa-demo-urban-disq',
    groupId: 'cmp-demo-urban-disq',
    siteId: 'DEMO_SITE_URBAN_OUT4',
    treatmentSiteId: 'DEMO_SITE_003',
    assessmentVersion: 1,
    scoringModelVersion: 'cmp-v1.0',
    aggregateScore: 0.78,
    effectiveWeightSum: 1.0,
    eligibilityStatus: 'INELIGIBLE',
    baselineEvidenceStatus: 'INSUFFICIENT_BASELINE_EVIDENCE',
    disqualifiers: [
      {
        code: 'HYDROLOGICAL_SPILLOVER',
        severity: 'HARD_DISQUALIFIER',
        detail: 'Direct downstream hydrological connectivity exposes candidate control site to treatment runoff plume.',
      },
    ] as any,
    dimensions: [],
    thresholds: {
      minBeforeObservations: 3,
      minAfterObservations: 3,
      maxDistanceKm: 100,
      minTemporalOverlapRatio: 0.5,
      eligibleScoreThreshold: 0.72,
      provisionalScoreThreshold: 0.55,
      requireValidatedQa: false,
      excludeExpiredCalibration: true,
      minBaselineCorrelationPairs: 4,
    },
    weights: {
      geographic: 0.1,
      hydrological: 0.2,
      temporal: 0.18,
      parameter: 0.14,
      dataQuality: 0.14,
      environmental: 0.08,
      interventionExposure: 0.1,
      baselineTrend: 0.06,
    },
    warnings: ['Hard disqualifier active: aggregate similarity score (0.78) cannot override spillover contamination.'],
    missingInformation: [],
    assessedByUid: reviewerUid,
    assessedAt: dayAgo(2),
    isCurrent: true,
  });

  // BACI Impact Repository (F07)
  const impactRepo = new ImpactRepository(sqliteDb);
  impactRepo.saveSite({
    id: 'imp-site-creek',
    ownerUid: uid,
    workspaceId: 'default',
    siteCode: 'DEMO_SITE_001',
    name: 'Sample Creek Lower Weir (Treatment)',
    roleHint: 'TREATMENT',
    lat: 39.741,
    lng: -105.221,
    crsEpsg: 4326,
    watershedId: 'ws-demo-creek-01',
    f04ConnectivityId: 'conn-demo-creek-01',
    hydrologicalPosition: 'WITHIN_INTERVENTION_ZONE',
    baselineCharacteristics: { drainageKm2: 4.82 },
    landCoverSummary: 'Riparian & suburban corridor',
    notes: '[DEMO] Bio-swale treatment reach',
    createdAt: dayAgo(20),
    updatedAt: dayAgo(5),
  });
  impactRepo.saveSite({
    id: 'imp-site-upper',
    ownerUid: uid,
    workspaceId: 'default',
    siteCode: 'DEMO_SITE_CTRL_UPPER',
    name: 'Upper Reference Tributary (Control)',
    roleHint: 'CONTROL',
    lat: 39.756,
    lng: -105.229,
    crsEpsg: 4326,
    watershedId: 'ws-demo-creek-01',
    f04ConnectivityId: null,
    hydrologicalPosition: 'INDEPENDENT_WATERSHED',
    baselineCharacteristics: { drainageKm2: 3.9 },
    landCoverSummary: 'Mixed upland shrubland',
    notes: '[DEMO] Approved comparison control reach',
    createdAt: dayAgo(20),
    updatedAt: dayAgo(5),
  });
  impactRepo.saveEvaluation({
    id: 'baci-demo-creek-01',
    interventionId: 'int-demo-creek-01',
    ownerUid: uid,
    ownerDisplay: SHOWCASE_USER_IDENTITY.displayName,
    workspaceId: 'default',
    title: 'Sample Creek Turbidity BACI Evaluation [DEMO]',
    description: 'Evaluates stormwater turbidity reduction across Treatment vs Upper Reference Tributary before and after bio-swale completion.',
    parameterCode: 'turbidity',
    canonicalUnit: 'NTU',
    status: 'COMPLETED',
    version: 1,
    parentEvaluationId: null,
    studyDesign: {
      studyPeriods: { beforeStart: dayAgo(60), beforeEnd: dayAgo(35), afterStart: dayAgo(30), afterEnd: dayAgo(1) },
      datasetIds: [],
      includeF05Canonical: true,
    },
    modelConfig: {
      preferredModel: 'OLS_HC3',
      alpha: 0.05,
      excludeWarnings: false,
      excludeExpiredCalibration: true,
      outlierMethod: 'NONE',
      outlierThreshold: 1.5,
      timeSeriesFrequency: 'W',
      nPermutations: 500,
      nBootstrap: 500,
      runSensitivity: true,
    },
    dataOriginSummary: 'SIMULATED_DATA (Demo Showcase)',
    isSyntheticTestData: true,
    inputSnapshotSha256: crypto.createHash('sha256').update('baci-demo-creek-01').digest('hex'),
    randomSeed: 42,
    engineName: 'ecosphere-baci-python',
    engineVersion: '1.0.0',
    f04ConnectivityId: 'conn-demo-creek-01',
    f03AnalysisRunId: 'sat-run-demo-creek-ndvi',
    latestResultId: 'baci-res-demo-01',
    createdAt: dayAgo(6),
    updatedAt: dayAgo(3),
  });
  impactRepo.saveEvaluationResult({
    id: 'baci-res-demo-01',
    evaluationId: 'baci-demo-creek-01',
    version: 1,
    inputSnapshotSha256: crypto.createHash('sha256').update('baci-demo-creek-01').digest('hex'),
    baciEstimate: -11.4,
    baciStandardError: 4.35,
    ciLower95: -20.1,
    ciUpper95: -2.7,
    testStatistic: -2.62,
    degreesOfFreedom: 20,
    pValue: 0.018,
    relativeChangePct: -33.3,
    primaryModelType: 'OLS_HC3',
    ecologicalDirection: 'IMPROVEMENT',
    interpretationCategory: 'SIGNIFICANT_BENEFICIAL_CHANGE',
    interpretationSummary: '[DEMO] Mean post-intervention turbidity at Sample Creek decreased by 11.4 NTU relative to the Upper Reference control trend (95% CI -20.1 to -2.7 NTU, p = 0.018).',
    causalQualification: 'Demonstration BACI inference subject to non-randomized site pairing caveats.',
    groupSummaries: {
      treatmentBeforeMean: 34.2,
      treatmentAfterMean: 21.6,
      controlBeforeMean: 18.4,
      controlAfterMean: 17.2,
    },
    models: {
      OLS_HC3: { estimate: -11.4, se: 4.35, pValue: 0.018 },
      LMM_REML: { estimate: -10.9, se: 4.61, pValue: 0.024 },
    },
    diagnostics: { parallelTrendPValue: 0.62, residualNormalityOk: true },
    timeSeries: { periods: ['Before-W1', 'Before-W2', 'After-W1', 'After-W2'], treatment: [33.1, 35.3, 22.8, 20.4], control: [18.1, 18.7, 17.5, 16.9] },
    warnings: ['Demonstration data — never cite as field-verified empirical publication results.'],
    limitations: ['Preloaded BACI fixture matching Sample Creek bio-swale storyline.'],
    provenance: { engine: 'ecosphere-baci-python', demo: true },
    createdAt: dayAgo(3),
  });

  // 14. Anomaly Detection
  const anomalyRepo = new AnomalyRepository(sqliteDb);
  anomalyRepo.saveProfile({
    id: 'anom-prof-creek',
    deviceId: 'DEMO_DEV_CREEK_WQ',
    measurementType: 'turbidity',
    unit: 'NTU',
    baselineStatus: 'READY',
    baselineMedian: 13.1,
    baselineMad: 1.8,
    baselineSampleCount: 16,
    baselineWindowStart: dayAgo(5),
    baselineWindowEnd: dayAgo(1),
    modelVersion: '1.0.0',
    lastAnalysisAt: isoAgo(120),
    createdAt: dayAgo(5),
    updatedAt: isoAgo(120),
  });
  anomalyRepo.saveOrUpdateAnomalyEvent({
    id: 'anom-demo-creek-01',
    eventFingerprint: anomalyRepo.computeEventFingerprint('DEMO_DEV_CREEK_WQ', 'turbidity', 'SENSOR_SPIKE'),
    deviceId: 'DEMO_DEV_CREEK_WQ',
    ownerUid: uid,
    sourceMeasurementId: 'meas-demo-creek-turb-19',
    measurementType: 'turbidity',
    unit: 'NTU',
    anomalyType: 'SENSOR_SPIKE',
    detectionMethod: 'ROBUST_MAD',
    anomalyScore: 4.82,
    reviewPriority: 'HIGH',
    interpretationStatus: 'LIKELY_ENVIRONMENTAL_SIGNAL',
    eventStatus: 'OPEN',
    observedValue: 41.8,
    baselineValue: 13.1,
    deviation: 28.7,
    baselineSampleCount: 16,
    windowStart: isoAgo(600),
    windowEnd: isoAgo(120),
    firstDetectedAt: isoAgo(180),
    lastDetectedAt: isoAgo(120),
    linkedAlertId: 'alert-demo-creek-01',
    explanation: '[DEMO] Sample Creek turbidity rose 4.82 MADs above baseline median (13.1 -> 41.8 NTU) during simulated storm pulse.',
    technicalDetails: { zScore: 4.82, demo: true },
    createdAt: isoAgo(180),
    updatedAt: isoAgo(120),
  } as any);
  anomalyRepo.saveOrUpdateAnomalyEvent({
    id: 'anom-demo-urban-02',
    eventFingerprint: anomalyRepo.computeEventFingerprint('DEMO_AIR_URBAN_01', 'pm25', 'SENSOR_SPIKE'),
    deviceId: 'DEMO_AIR_URBAN_01',
    ownerUid: uid,
    sourceMeasurementId: 'meas-demo-urban-pm25-15',
    measurementType: 'pm25',
    unit: 'ug/m3',
    anomalyType: 'SENSOR_SPIKE',
    detectionMethod: 'ROBUST_MAD',
    anomalyScore: 3.91,
    reviewPriority: 'MODERATE',
    interpretationStatus: 'CANDIDATE',
    eventStatus: 'OPEN',
    observedValue: 48.2,
    baselineValue: 22.5,
    deviation: 25.7,
    baselineSampleCount: 14,
    windowStart: isoAgo(480),
    windowEnd: isoAgo(60),
    firstDetectedAt: isoAgo(150),
    lastDetectedAt: isoAgo(60),
    linkedAlertId: 'alert-demo-urban-01',
    explanation: '[DEMO] Rush-hour particulate spike on Urban Drainage Corridor node.',
    technicalDetails: { zScore: 3.91, demo: true },
    createdAt: isoAgo(150),
    updatedAt: isoAgo(60),
  } as any);

  // 15. Research Hub (F14 — clearly DEMO, no fake DOIs)
  const researchRepo = new ResearchRepository(sqliteDb.db);
  const insertResItem = sqliteDb.db.prepare(`
    INSERT OR REPLACE INTO research_items (
      id, type, title, authors_json, published_on, peer_review_status, licence, abstract,
      research_category, region, year, availability, source_url, has_broken_source_link, doi,
      collection_method, update_frequency, last_updated, limitations, payload_json,
      is_demo, status, submitter_uid, reviewer_notes, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 2026, ?, NULL, 0, NULL, ?, ?, ?, ?, ?, 1, 'PUBLISHED', ?, 'Showcase demo item', ?, ?)
  `);
  insertResItem.run(
    'res-demo-creek-study',
    'article',
    'Sample Creek Bio-Swale Stormwater Attenuation Brief [DEMO]',
    JSON.stringify(['EcoSphere Showcase Researcher', 'Dr. Maya Lin (Demo)']),
    dayAgo(15).slice(0, 10),
    'Internal Review (Demo)',
    'CC-BY-4.0',
    'Demonstration case-study synthesizing EPA SWMM hydrograph attenuation (-25.4% peak) with Before-After Control-Impact turbidity results (-11.4 NTU) at Sample Creek Basin.',
    'Hydrology & Stormwater',
    'Sample Creek Basin (DEMO)',
    'Showcase Workspace',
    'Multiprobe continuous sonde + delineated 30m DEM',
    'Event-based',
    dayAgo(2),
    'Demonstration synthetic brief with zero external DOI; intended exclusively for platform walkthroughs.',
    JSON.stringify({ origin: 'DEMO', sourceName: SHOWCASE_USER_IDENTITY.organizationName, isSimulated: true }),
    uid,
    dayAgo(15),
    dayAgo(2),
  );
  insertResItem.run(
    'res-demo-ridge-dataset',
    'dataset',
    'Ridge Sample Plot Soil & Oak Cohort Baseline Dataset [DEMO]',
    JSON.stringify(['EcoSphere Showcase Researcher']),
    dayAgo(10).slice(0, 10),
    'Dataset QC Passed (Demo)',
    'CC0-1.0',
    'Paired topsoil horizon pH, organic carbon, and moisture retention measurements alongside White Oak sapling survival logs on Terrace B.',
    'Soil & Forestry',
    'Ridge Sample Plot (DEMO)',
    'Downloadable CSV (Demo)',
    'TDR volumetric probe + loss-on-ignition',
    'Monthly',
    dayAgo(2),
    'Fictional demonstration dataset — not empirical field observations.',
    JSON.stringify({
      origin: 'DEMO',
      variableDictionary: [
        { name: 'depth_cm', unit: 'cm', description: 'Sampling depth horizon' },
        { name: 'organic_carbon', unit: '%', description: 'Soil organic carbon' },
        { name: 'moisture', unit: '%', description: 'Volumetric water content' },
      ],
      previewRows: [
        { site: 'Ridge Terrace B', depth_cm: 15, organic_carbon: 1.38, moisture: 22.6 },
      ],
    }),
    uid,
    dayAgo(10),
    dayAgo(2),
  );
  researchRepo.saveItem(uid, 'res-demo-creek-study');
  researchRepo.saveSearch(uid, 'Sample Creek Stormwater Attenuation [DEMO]', { q: 'Sample Creek', category: 'Hydrology & Stormwater' });

  // Rebuild spatial index so reports + devices + interventions + custom polygons all appear on F01 Map!
  spatialRepo.rebuildIndexFromAuthoritative();

  // 16. Evidence Ledger (F12): valid events 1..4 -> valid Checkpoint -> intentionally tampered seq 5!
  const ledgerService = new LedgerService(sqliteDb);
  ledgerService.recordIntegrationEvent({
    idempotencyKey: 'demo-led-1',
    eventType: 'MEASUREMENT_RECORDED',
    sourceType: 'scientific_measurement',
    sourceRecordId: 'sci-meas-demo-creek-do',
    actorId: uid,
    actorRole: 'researcher',
    occurredAt: dayAgo(5),
    payload: { site: 'Sample Creek Basin', parameter: 'DO', value: 8.42, unit: 'mg/L', demo: true },
    metadata: { storyline: 'DEMO_SITE_001' },
  });
  ledgerService.recordIntegrationEvent({
    idempotencyKey: 'demo-led-2',
    eventType: 'VERIFICATION_DECISION_RECORDED',
    sourceType: 'verification_decision',
    sourceRecordId: 'rep-demo-creek-01',
    actorId: reviewerUid,
    actorRole: 'reviewer',
    occurredAt: dayAgo(4),
    payload: { reportId: 'rep-demo-creek-01', status: 'VERIFIED', trustScore: 88, demo: true },
    metadata: { storyline: 'DEMO_SITE_001' },
  });
  ledgerService.recordIntegrationEvent({
    idempotencyKey: 'demo-led-3',
    eventType: 'INTERVENTION_COMPLETED',
    sourceType: 'intervention',
    sourceRecordId: 'int-demo-creek-01',
    actorId: uid,
    actorRole: 'researcher',
    occurredAt: dayAgo(3),
    payload: { interventionId: 'int-demo-creek-01', stage: 'COMMUNITY_VERIFIED', demo: true },
    metadata: { storyline: 'DEMO_SITE_001' },
  });
  ledgerService.recordIntegrationEvent({
    idempotencyKey: 'demo-led-4',
    eventType: 'INTERVENTION_APPROVED',
    sourceType: 'comparison_dataset',
    sourceRecordId: 'DEMO_PILOT_001',
    actorId: uid,
    actorRole: 'admin',
    occurredAt: dayAgo(2),
    payload: { pilotId: 'DEMO_PILOT_001', status: 'APPROVED_FOR_PLANNING', demo: true },
    metadata: { storyline: 'DEMO_SITE_001' },
  });
  const cpResult = ledgerService.createCheckpoint(uid, 'reviewer');

  // Append event #5 cleanly, then tamper ONLY its stored payload_json to demonstrate SHA-256 detection!
  const tamperEvt = ledgerService.recordIntegrationEvent({
    idempotencyKey: 'demo-led-tamper-01',
    eventType: 'MEASUREMENT_RECORDED',
    sourceType: 'citizen_report',
    sourceRecordId: 'rep-demo-urban-02',
    actorId: uid,
    actorRole: 'researcher',
    occurredAt: dayAgo(1),
    payload: { recordCode: 'DEMO_LEDGER_TAMPER_01', observedPm25: 48.2, status: 'ORIGINAL_SEALED', demo: true },
    metadata: { storyline: 'DEMO_SITE_003', isTamperDemo: true },
  });
  if (tamperEvt) {
    sqliteDb.db.exec('DROP TRIGGER IF EXISTS trg_evidence_ledger_no_update;');
    sqliteDb.db
      .prepare('UPDATE evidence_ledger SET canonical_payload = ? WHERE id = ?')
      .run(
        JSON.stringify({
          recordCode: 'DEMO_LEDGER_TAMPER_01',
          observedPm25: 12.0,
          status: 'UNAUTHORIZED_POST_HOC_ALTERATION_DEMO',
          demo: true,
        }),
        tamperEvt.id,
      );
    sqliteDb.db.exec(`
      CREATE TRIGGER IF NOT EXISTS trg_evidence_ledger_no_update
      BEFORE UPDATE ON evidence_ledger
      BEGIN
        SELECT RAISE(ABORT, 'evidence_ledger is append-only: UPDATE is forbidden');
      END;
    `);
    // Run verification once so dashboard badge + history show the genuine SHA-256 tamper alert immediately
    ledgerService.verify({ mode: 'full', triggeredByUid: uid, persist: true });
  }

  // 17. F20 Deployment Blueprints (isolated strictly inside exportsDir)
  const bpRepo = new BlueprintRepository(sqliteDb.db, { exportsDir });
  const seedPilotWithBlueprint = (cfg: {
    pilotId: string;
    title: string;
    domain: string;
    siteName: string;
    siteCategory: 'RIVER' | 'FOREST' | 'URBAN_DRAINAGE';
    lat: number;
    lng: number;
    status: 'APPROVED_FOR_PLANNING' | 'BLUEPRINT_GENERATED';
    sourcePilotId?: string;
    obs: Array<{ param: string; domain: string; value: number; unit: string; qa: string }>;
    budgetTotal: number;
  }) => {
    const p = bpRepo.createPilot({
      ownerUid: uid,
      ownerName: SHOWCASE_USER_IDENTITY.displayName,
      organization: SHOWCASE_USER_IDENTITY.organizationName,
      title: cfg.title,
      description: `[DEMO] ${cfg.title} — ${DEMO_DISCLAIMER_BANNER}`,
      environmentalDomain: cfg.domain,
      objectives: ['Establish verified environmental baseline', 'Validate scalable mitigation blueprint'],
      researchQuestions: ['Does the proposed intervention reduce target pollutant loading under seasonal storms?'],
      intendedOutcomes: ['Reproducible open monitoring protocol & verified cost schedule'],
      deploymentScope: 'WATERSHED_PILOT',
      monitoringDurationMonths: 12,
      visibility: 'ORGANIZATION',
      sourcePilotId: cfg.sourcePilotId ?? null,
    });
    sqliteDb.db.prepare('UPDATE f20_pilot_projects SET id = ? WHERE id = ?').run(cfg.pilotId, p.id);
    sqliteDb.db.prepare('UPDATE f20_budget_profiles SET pilot_id = ?, total_available_budget = ? WHERE pilot_id = ?').run(
      cfg.pilotId,
      cfg.budgetTotal,
      p.id,
    );

    bpRepo.upsertSite(cfg.pilotId, {
      siteName: cfg.siteName,
      country: 'United States (Demo)',
      region: 'Front Range Demonstration Basin',
      district: 'Demo District 1',
      locality: cfg.siteName,
      description: `${DEMO_DISCLAIMER_BANNER}. Demonstration pilot site boundary.`,
      siteCategory: cfg.siteCategory,
      environmentalDomain: cfg.domain,
      ownerInstitution: SHOWCASE_USER_IDENTITY.organizationName,
      accessConditions: 'Demonstration sandbox — public access mock clearance',
      collectionDate: dayAgo(10).slice(0, 10),
      latitude: cfg.lat,
      longitude: cfg.lng,
      sourceCrs: 'EPSG:4326',
      boundaryGeoJson: {
        type: 'Feature',
        properties: { name: cfg.siteName },
        geometry: {
          type: 'Polygon',
          coordinates: [[[cfg.lng - 0.008, cfg.lat - 0.005], [cfg.lng + 0.008, cfg.lat - 0.005], [cfg.lng + 0.008, cfg.lat + 0.005], [cfg.lng - 0.008, cfg.lat + 0.005], [cfg.lng - 0.008, cfg.lat - 0.005]]],
        },
      },
      spatialSummary: { areaHa: 142.5, crs: 'EPSG:4326', valid: true },
      boundaryFileName: `${cfg.pilotId}.geojson`,
      boundarySha256: crypto.createHash('sha256').update(cfg.pilotId).digest('hex'),
    });

    for (const o of cfg.obs) {
      bpRepo.addObservation(cfg.pilotId, {
        parameterName: o.param,
        domain: o.domain,
        value: o.value,
        textValue: null,
        unit: o.unit,
        observedAt: dayAgo(4),
        samplingLocation: cfg.siteName,
        measurementMethod: 'Showcase Field / Demo Sonde',
        dataSource: 'demo_sandbox_seed',
        sourceModule: 'F11',
        sourceRecordId: cfg.pilotId,
        instrumentRef: 'DEMO_PROBE',
        qaQcStatus: o.qa,
        uncertainty: '+/- 5%',
        referenceMin: 0,
        referenceMax: 100,
        referenceSource: 'EPA / WHO Guideline (Demo)',
        notes: DEMO_DISCLAIMER_BANNER,
      });
    }

    bpRepo.addMonitoringLocation(cfg.pilotId, {
      name: `${cfg.siteName} Primary Station`,
      latitude: cfg.lat,
      longitude: cfg.lng,
      purpose: 'Primary baseline & post-intervention compliance point',
      parameters: cfg.obs.map((x) => x.param),
      accessRequirements: 'Demo trailhead access',
      existingInfrastructure: 'Weir gauge & solar mast',
      stationStatus: 'EXISTING',
    });
    bpRepo.addMonitoringRequirement(cfg.pilotId, {
      parameterId: cfg.obs[0].param.toLowerCase().replace(/\s+/g, '_'),
      parameterName: cfg.obs[0].param,
      domain: cfg.obs[0].domain,
      unit: cfg.obs[0].unit,
      objective: 'Verify pre/post mitigation efficacy',
      measurementMethod: 'Continuous optical sensor + grab sample QA/QC',
      samplingMethod: 'Composite storm + biweekly baseflow',
      frequencyPerMonth: 8,
      frequencyLabel: 'Twice weekly',
      locationIds: [],
      instrumentCategory: 'Multiprobe Sonde',
      requiresLab: true,
      qaQcNotes: 'Calibrate prior to every storm deployment',
      responsibleRole: 'Researcher',
      methodReferenceStatus: 'VERIFIED',
      methodReference: 'EPA 180.1 / Standard Methods',
    });
    bpRepo.addInfrastructure(cfg.pilotId, {
      name: 'Multiprobe Telemetry Node & Solar Enclosure',
      category: 'EQUIPMENT',
      quantityAvailable: 1,
      quantityRequired: 2,
      unit: 'units',
      status: 'INSUFFICIENT_CAPACITY',
      condition: 'GOOD',
      capacity: '4 channels',
      location: cfg.siteName,
      owner: SHOWCASE_USER_IDENTITY.organizationName,
      maintenanceNotes: 'Requires 1 additional upstream reference unit',
      unitCost: 2400,
      currency: 'USD',
      costSource: 'Demo catalog estimate',
    });
    bpRepo.addBudgetItem(cfg.pilotId, {
      name: 'Upstream Reference Probe Procurement & Bio-Swale Works',
      category: 'EQUIPMENT',
      expenseType: 'CAPEX',
      recurrence: 'INITIAL',
      quantity: 1,
      unit: 'package',
      unitPrice: Math.round(cfg.budgetTotal * 0.65),
      currency: 'USD',
      supplierOrSource: 'Regional Demonstration Co-op',
      priceDate: dayAgo(10).slice(0, 10),
      costConfidence: 'USER_ESTIMATE',
      phase: 'Phase 1',
      notes: DEMO_DISCLAIMER_BANNER,
      scenarioTier: 'STANDARD',
    });

    const mdContent = [
      `> **${DEMO_DISCLAIMER_BANNER}**`,
      '',
      `# ${cfg.title}`,
      `- **Organization**: ${SHOWCASE_USER_IDENTITY.organizationName}`,
      `- **Site**: ${cfg.siteName} (${cfg.lat}, ${cfg.lng})`,
      `- **Domain**: ${cfg.domain}`,
      '',
      '## Baseline Measurements (DEMO)',
      ...cfg.obs.map((o) => `- **${o.param}**: ${o.value} ${o.unit} (${o.qa})`),
      '',
      '## Monitoring Protocol & Infrastructure Gap',
      'Requires 1 additional upstream control sensor for paired BACI evaluation.',
      '',
      `---`,
      `*${DEMO_DISCLAIMER_BANNER}*`,
    ].join('\n');

    const committed = bpRepo.commitBlueprintVersion({
      pilotId: cfg.pilotId,
      title: cfg.title,
      templateVersion: 'f20-template-v1.0',
      generatorVersion: 'f20-demo-1.0.0',
      changeSummary: 'Initial Showcase Demo blueprint generation',
      authorUid: uid,
      authorName: SHOWCASE_USER_IDENTITY.displayName,
      packageJson: {
        meta: { isDemo: true, disclaimer: DEMO_DISCLAIMER_BANNER, templateVersion: 'f20-template-v1.0' },
        budget: { totalCapexUsd: Math.round(cfg.budgetTotal * 0.65), availableBudgetUsd: cfg.budgetTotal },
        spatial: { siteName: cfg.siteName, areaHa: 142.5, crs: 'EPSG:4326' },
      },
      blueprintMarkdown: mdContent,
      monitoringProtocolMarkdown: `# Monitoring Protocol — ${cfg.siteName}\n\n${DEMO_DISCLAIMER_BANNER}\n\nFrequency: Twice weekly grab + continuous telemetry.`,
      markdownSha256: crypto.createHash('sha256').update(mdContent).digest('hex'),
      status: cfg.status === 'APPROVED_FOR_PLANNING' ? 'APPROVED_FOR_PLANNING' : 'GENERATED',
    });
    if (cfg.status === 'APPROVED_FOR_PLANNING') {
      bpRepo.updateBlueprintStatus(committed.blueprint.id, 'APPROVED_FOR_PLANNING', {
        uid,
        name: SHOWCASE_USER_IDENTITY.displayName,
      });
    }

    bpRepo.saveExportFile({
      pilotId: cfg.pilotId,
      blueprintId: committed.blueprint.id,
      version: committed.version.version,
      exportType: 'BLUEPRINT_MD',
      fileName: `${cfg.pilotId}-blueprint-demo.md`,
      mimeType: 'text/markdown; charset=utf-8',
      content: Buffer.from(mdContent, 'utf8'),
      createdByUid: uid,
    });
    bpRepo.saveExportFile({
      pilotId: cfg.pilotId,
      blueprintId: committed.blueprint.id,
      version: committed.version.version,
      exportType: 'BLUEPRINT_PDF',
      fileName: `${cfg.pilotId}-blueprint-demo.pdf`,
      mimeType: 'application/pdf',
      content: createSimplePdfBuffer(cfg.title, [
        `Organization: ${SHOWCASE_USER_IDENTITY.organizationName}`,
        `Site: ${cfg.siteName} (${cfg.lat.toFixed(3)}, ${cfg.lng.toFixed(3)})`,
        `Domain: ${cfg.domain} | Status: ${cfg.status}`,
        ...cfg.obs.map((o) => `Baseline: ${o.param} = ${o.value} ${o.unit} [${o.qa}]`),
        'Prepared strictly for public interactive showcase inside an isolated sandbox.',
      ]),
      createdByUid: uid,
    });

    return committed;
  };

  const creekBp = seedPilotWithBlueprint({
    pilotId: 'DEMO_PILOT_001',
    title: 'Sample Creek Riparian Bio-Swale Deployment Pilot [DEMO]',
    domain: 'Water',
    siteName: 'Sample Creek Basin',
    siteCategory: 'RIVER',
    lat: 39.741,
    lng: -105.221,
    status: 'APPROVED_FOR_PLANNING',
    obs: [
      { param: 'Turbidity', domain: 'water', value: 41.8, unit: 'NTU', qa: 'VALIDATED' },
      { param: 'Dissolved Oxygen', domain: 'water', value: 8.42, unit: 'mg/L', qa: 'VALIDATED' },
    ],
    budgetTotal: 18500,
  });
  const ridgeBp = seedPilotWithBlueprint({
    pilotId: 'DEMO_PILOT_002',
    title: 'Ridge Sample Plot Soil & Oak Canopy Pilot [DEMO]',
    domain: 'Soil',
    siteName: 'Ridge Sample Plot',
    siteCategory: 'FOREST',
    lat: 39.754,
    lng: -105.236,
    status: 'BLUEPRINT_GENERATED',
    obs: [
      { param: 'Soil Organic Carbon', domain: 'soil', value: 1.38, unit: '%', qa: 'VALIDATED' },
      { param: 'Soil Moisture', domain: 'soil', value: 22.6, unit: '%', qa: 'VALIDATED' },
    ],
    budgetTotal: 11200,
  });
  const urbanBp = seedPilotWithBlueprint({
    pilotId: 'DEMO_PILOT_003',
    title: 'Urban Drainage Corridor Stormwater Trap Pilot [DEMO]',
    domain: 'Air & Water',
    siteName: 'Urban Drainage Sample Corridor',
    siteCategory: 'URBAN_DRAINAGE',
    lat: 39.732,
    lng: -105.206,
    status: 'BLUEPRINT_GENERATED',
    sourcePilotId: 'DEMO_PILOT_001',
    obs: [{ param: 'PM2.5', domain: 'air', value: 48.2, unit: 'ug/m3', qa: 'WARNING' }],
    budgetTotal: 14600,
  });

  bpRepo.createReplication({
    sourcePilotId: 'DEMO_PILOT_001',
    sourceBlueprintId: creekBp.blueprint.id,
    sourceBlueprintVersion: 1,
    targetPilotId: 'DEMO_PILOT_003',
    targetBlueprintId: urbanBp.blueprint.id,
    compatibilityVerdict: 'ADAPTATION_REQUIRED_URBAN_RETROFIT',
    comparisonJson: { similarityScore: 71, keyDifferences: ['Impervious fraction higher at Urban Corridor'] },
    comparisonMarkdown: `# Replication Comparison (DEMO)\n\n${DEMO_DISCLAIMER_BANNER}\n\nAdapted Sample Creek bio-swale specs for Urban Drainage catch-basin retrofit.`,
    checklistMarkdown: `# Adaptation Checklist (DEMO)\n\n- [x] Verify storm inlet dimensions\n- [ ] Complete urban catch-basin maintenance schedule`,
    checklistItems: [
      { id: 'chk-demo-1', category: 'Engineering', item: 'Verify municipal catch-basin grate dimensions', responsibleRole: 'Engineer', evidenceRequired: 'As-built CAD sketch', status: 'COMPLETE', updatedAt: dayAgo(2) },
      { id: 'chk-demo-2', category: 'Monitoring', item: 'Install urban particulate & floatable gauge', responsibleRole: 'Researcher', evidenceRequired: 'Commissioning photo', status: 'IN_PROGRESS', updatedAt: dayAgo(1) },
    ],
    createdByUid: uid,
  });

  // 18. Notifications inside Sandbox SQLite
  sqliteDb.addNotification({
    id: 'notif-demo-1',
    recipientUid: uid,
    type: 'alert',
    title: '[DEMO] Sample Creek turbidity threshold exceeded (41.8 NTU)',
    summary: 'Simulated probe DEMO_DEV_CREEK_WQ triggered a storm pulse advisory alert.',
    link: '/app/monitoring/water/DEMO_DEV_CREEK_WQ',
    createdAt: isoAgo(180),
    readAt: null,
  });
  sqliteDb.addNotification({
    id: 'notif-demo-2',
    recipientUid: uid,
    type: 'verification',
    title: '[DEMO] Dr. Maya Lin approved report rep-demo-creek-01',
    summary: 'Sample Creek storm plume observation verified with TrustScore 88.',
    link: '/app/reports/rep-demo-creek-01',
    createdAt: dayAgo(2),
    readAt: null,
  });
  sqliteDb.addNotification({
    id: 'notif-demo-3',
    recipientUid: uid,
    type: 'system',
    title: '[DEMO] Blueprint export ready for Sample Creek Pilot',
    summary: 'PDF and Markdown blueprint packages are available in Deployment Blueprints.',
    link: '/app/deployment-blueprints',
    createdAt: dayAgo(1),
    readAt: dayAgo(1),
  });

  // 19. Seed F19 Collaboration PostgreSQL (PGlite in-memory)
  await pgDb.ensureInitialized();
  const demoPassHash = await hashPasswordArgon2id('DemoSandbox#2026');
  const collabPrimaryId = 'cusr-demo-researcher';
  const collabMayaId = 'cusr-demo-maya';
  const collabSamId = 'cusr-demo-samuel';

  await pgDb.query(
    `INSERT INTO collab_users (id, email, display_name, password_hash, password_algo, firebase_uid, auth_provider, email_verified, platform_roles, affiliation, bio)
     VALUES
       ($1, $2, $3, $4, 'argon2id', $5, 'FIREBASE_LINKED', TRUE, '["member","researcher","reviewer","admin"]'::jsonb, $6, $7),
       ($8, 'maya.lin@demo.ecosphere.invalid', 'Dr. Maya Lin (Demo Reviewer)', $4, 'argon2id', $9, 'FIREBASE_LINKED', TRUE, '["reviewer","researcher"]'::jsonb, $6, 'Peer reviewer for hydrological QA/QC'),
       ($10, 'samuel.ortiz@demo.ecosphere.invalid', 'Samuel Ortiz (Demo Citizen)', $4, 'argon2id', $11, 'FIREBASE_LINKED', TRUE, '["member"]'::jsonb, 'Community Watershed Volunteer Group (Demo)', 'Field observer & canopy steward')
     ON CONFLICT (id) DO NOTHING`,
    [
      collabPrimaryId,
      SHOWCASE_USER_IDENTITY.email,
      SHOWCASE_USER_IDENTITY.displayName,
      demoPassHash,
      uid,
      SHOWCASE_USER_IDENTITY.organizationName,
      SHOWCASE_USER_IDENTITY.bio,
      collabMayaId,
      reviewerUid,
      collabSamId,
      memberUid,
    ],
  );

  const orgId = SHOWCASE_USER_IDENTITY.organizationId;
  await pgDb.query(
    `INSERT INTO organizations (id, slug, name, org_type, description, country, location, contact_email, verification_status, owner_user_id)
     VALUES ($1, 'ecosphere-demo-institute', $2, 'RESEARCH_INSTITUTION', $3, 'United States (Demo)', 'Front Range Demonstration Basin', 'showcase@demo.ecosphere.invalid', 'VERIFIED', $4)
     ON CONFLICT (id) DO NOTHING`,
    [orgId, SHOWCASE_USER_IDENTITY.organizationName, `${DEMO_DISCLAIMER_BANNER}. Isolated demonstration institute for multi-tenant collaboration.`, collabPrimaryId],
  );
  await pgDb.query(
    `INSERT INTO organization_memberships (id, organization_id, user_id, role, status)
     VALUES
       ('orgm-demo-1', $1, $2, 'OWNER', 'ACTIVE'),
       ('orgm-demo-2', $1, $3, 'MEMBER', 'ACTIVE'),
       ('orgm-demo-3', $1, $4, 'MEMBER', 'ACTIVE')
     ON CONFLICT DO NOTHING`,
    [orgId, collabPrimaryId, collabMayaId, collabSamId],
  );

  const ws1Id = 'ws-demo-watershed';
  const ws2Id = 'ws-demo-urban-forest';
  await pgDb.query(
    `INSERT INTO workspaces (id, organization_id, name, description, purpose, admin_user_id, visibility)
     VALUES
       ($1, $2, 'Watershed Field Operations (Demo)', 'Coordinates Sample Creek Basin hydrology, SWMM scenarios, and BACI evidence.', 'Hydrological restoration & water QA/QC', $3, 'ORGANIZATION'),
       ($4, $2, 'Urban & Forestry Pilots (Demo)', 'Tracks Ridge Sample Plot soils/trees and Urban Drainage stormwater retrofits.', 'Canopy, soil & urban particulate monitoring', $3, 'SHARED')
     ON CONFLICT (id) DO NOTHING`,
    [ws1Id, orgId, collabPrimaryId, ws2Id],
  );
  await pgDb.query(
    `INSERT INTO workspace_memberships (id, workspace_id, user_id, role, status)
     VALUES
       ('wsm-demo-1', $1, $3, 'ADMIN', 'ACTIVE'),
       ('wsm-demo-2', $1, $4, 'RESEARCHER', 'ACTIVE'),
       ('wsm-demo-3', $2, $3, 'ADMIN', 'ACTIVE'),
       ('wsm-demo-4', $2, $5, 'CONTRIBUTOR', 'ACTIVE')
     ON CONFLICT DO NOTHING`,
    [ws1Id, ws2Id, collabPrimaryId, collabMayaId, collabSamId],
  );

  const projCreekId = 'proj-demo-creek';
  const projRidgeId = 'proj-demo-ridge';
  const projUrbanId = 'proj-demo-urban';
  await pgDb.query(
    `INSERT INTO projects (id, workspace_id, organization_id, name, description, objectives, lead_user_id, category, environmental_domains, status)
     VALUES
       ($1, $4, $6, 'Sample Creek Riparian Restoration [DEMO CASE A]', 'Cross-module hydrological baseline, SWMM modeling, BACI check, and blueprint export.', 'Reduce post-storm peak turbidity by >20%', $7, 'Watershed Restoration', '["Water","Hydrology","Digital Twin"]'::jsonb, 'ACTIVE'),
       ($2, $5, $6, 'Ridge Sample Plot Soil & Oak Trial [DEMO CASE B]', 'Terrace contour mulching and native White Oak canopy survival trial.', 'Increase soil organic carbon & sapling survival', $7, 'Soil & Forestry', '["Soil","Trees","Satellite"]'::jsonb, 'ACTIVE'),
       ($3, $5, $6, 'Urban Drainage Stormwater & Air Retrofit [DEMO CASE C]', 'Catch-basin gross pollutant trap & commute PM2.5 surveillance.', 'Intercept coarse stormwater litter before creek confluence', $7, 'Urban Stormwater', '["Air","Waste","Verification"]'::jsonb, 'ACTIVE')
     ON CONFLICT (id) DO NOTHING`,
    [projCreekId, projRidgeId, projUrbanId, ws1Id, ws2Id, orgId, collabPrimaryId],
  );
  await pgDb.query(
    `INSERT INTO project_memberships (id, project_id, user_id, source_organization_id, role, status)
     VALUES
       ('pm-demo-1', $1, $4, $7, 'LEAD', 'ACTIVE'),
       ('pm-demo-2', $1, $5, $7, 'RESEARCHER', 'ACTIVE'),
       ('pm-demo-3', $2, $4, $7, 'LEAD', 'ACTIVE'),
       ('pm-demo-4', $3, $4, $7, 'LEAD', 'ACTIVE'),
       ('pm-demo-5', $3, $6, $7, 'LAB_CONTRIBUTOR', 'ACTIVE')
     ON CONFLICT DO NOTHING`,
    [projCreekId, projRidgeId, projUrbanId, collabPrimaryId, collabMayaId, collabSamId, orgId],
  );

  await pgDb.query(
    `INSERT INTO milestones (id, project_id, title, description, due_date, status, owner_user_id)
     VALUES
       ('ms-demo-1', $1, 'Finalize Sample Creek BACI & SWMM Package', 'Validate baseline datasets & export blueprint v1', CURRENT_DATE + 10, 'IN_PROGRESS', $4),
       ('ms-demo-2', $2, 'Complete Ridge Terrace Mulching Inspection', 'Log post-mulch moisture readings across 15-30 cm horizon', CURRENT_DATE + 21, 'NOT_STARTED', $4),
       ('ms-demo-3', $3, 'Urban Catch-Basin Hazard Clearance', 'Verify municipal hazmat collection for Inlet 12', CURRENT_DATE + 5, 'IN_PROGRESS', $4)
     ON CONFLICT (id) DO NOTHING`,
    [projCreekId, projRidgeId, projUrbanId, collabPrimaryId],
  );

  await pgDb.query(
    `INSERT INTO tasks (id, project_id, milestone_id, title, description, creator_user_id, primary_owner_user_id, priority, status, due_date)
     VALUES
       ('tsk-demo-1', $1, 'ms-demo-1', 'Inspect tampered demo ledger event DEMO_LEDGER_TAMPER_01', 'Demonstrate SHA-256 verification audit in Evidence Ledger', $4, $4, 'HIGH', 'IN_REVIEW', CURRENT_DATE + 2),
       ('tsk-demo-2', $1, 'ms-demo-1', 'Download & circulate Sample Creek Blueprint PDF', 'Confirm watermark & CAPEX budget alignment', $4, $4, 'MEDIUM', 'DONE', CURRENT_DATE - 1),
       ('tsk-demo-3', $2, 'ms-demo-2', 'Collect 10 additional Ridge manual TDR moisture readings', 'Reach 15-sample minimum threshold for Forecasting engine', $4, $6, 'MEDIUM', 'IN_PROGRESS', CURRENT_DATE + 7),
       ('tsk-demo-4', $3, 'ms-demo-3', 'Triage storm grate report rep-demo-urban-02 in Verification Queue', 'Confirm photo hash & assign municipal pickup ticket', $4, $5, 'URGENT', 'TODO', CURRENT_DATE + 1)
     ON CONFLICT (id) DO NOTHING`,
    [projCreekId, projRidgeId, projUrbanId, collabPrimaryId, collabMayaId, collabSamId],
  );

  await pgDb.query(
    `INSERT INTO evidence_items (id, project_id, workspace_id, organization_id, title, description, category, source_type, source_module, source_record_id, uploaded_by_user_id, access_level, current_version)
     VALUES
       ('evid-demo-1', $1, $3, $5, 'Sample Creek Hydrograph & QA/QC Summary [DEMO]', 'Pre-seeded evidence dossier linking SWMM scenario attenuation to water sonde readings.', 'Hydrology', 'ECOSPHERE_REF', 'F06', 'dt-model-demo-creek', $6, 'ORGANIZATION', 1),
       ('evid-demo-2', $2, $4, $5, 'Ridge Terrace Soil Horizon Lab Sheet [DEMO]', 'Demonstrates permission-controlled project evidence sharing.', 'Soil', 'ECOSPHERE_REF', 'F09', 'soil-site-demo-ridge', $6, 'PROJECT', 1)
     ON CONFLICT (id) DO NOTHING`,
    [projCreekId, projRidgeId, ws1Id, ws2Id, orgId, collabPrimaryId],
  );
  await pgDb.query(
    `INSERT INTO evidence_access_grants (id, evidence_id, grantee_type, grantee_id, granted_by_user_id, capabilities, reason)
     VALUES ('eag-demo-1', 'evid-demo-1', 'USER', $1, $2, '["VIEW_META","VIEW","COMMENT"]'::jsonb, 'External peer verification access (Demo)')
     ON CONFLICT (id) DO NOTHING`,
    [collabMayaId, collabPrimaryId],
  );
  await pgDb.query(
    `INSERT INTO invitations (id, target_type, target_id, organization_id, workspace_id, project_id, invited_email, invited_user_id, invited_by_user_id, assigned_role, message, token_hash, status, expires_at)
     VALUES ('inv-demo-1', 'PROJECT', $1, $5, $6, $1, 'showcase-researcher@demo.ecosphere.invalid', $2, $4, 'RESEARCHER', '[DEMO] Sample invitation to inspect project review workflow.', $3, 'PENDING', NOW() + INTERVAL '14 days')
     ON CONFLICT (id) DO NOTHING`,
    [projUrbanId, collabPrimaryId, crypto.createHash('sha256').update('demo-invite-1').digest('hex'), collabMayaId, orgId, ws2Id],
  );
  await pgDb.query(
    `INSERT INTO project_comments (id, project_id, task_id, author_user_id, body)
     VALUES ('cmt-demo-1', $1, 'tsk-demo-1', $2, '[DEMO] Verified sequence 1-4 checkpoint prior to running tamper-detection walkthrough on sequence 5.')
     ON CONFLICT (id) DO NOTHING`,
    [projCreekId, collabMayaId],
  );
  await pgDb.query(
    `INSERT INTO collab_notifications (id, recipient_user_id, event_type, title, summary, link, resource_type, resource_id)
     VALUES ('cnot-demo-1', $1, 'INVITATION', '[DEMO] Pending peer review invitation', 'Invited to review Urban Drainage Stormwater & Air Retrofit.', '/app/collaboration', 'invitation', 'inv-demo-1')
     ON CONFLICT (id) DO NOTHING`,
    [collabPrimaryId],
  );


  return {
    storylinesSeeded: ['DEMO_SITE_001', 'DEMO_SITE_002', 'DEMO_SITE_003', 'DEMO_SITE_TURAG_PLAN'],
    ledgerCheckpointId: cpResult.checkpoint.id,
    ledgerTamperEventId: tamperEvt?.id ?? null,
    blueprintsSeeded: [creekBp.blueprint.id, ridgeBp.blueprint.id, urbanBp.blueprint.id],
    f19ProjectsSeeded: [projCreekId, projRidgeId, projUrbanId],
  };
  } finally {
    sqliteDb.db.exec('PRAGMA foreign_keys = ON;');
  }
}
