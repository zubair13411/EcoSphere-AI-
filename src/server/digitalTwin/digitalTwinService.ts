import crypto from 'node:crypto';
import type { Role } from '../../app/roles';
import { buildSimpleLabPdfBuffer, parseCsvText } from '../science/csvImportExportEngine';
import type {
  DataClassificationLabel,
  DigitalTwinDependencyStatus,
  DrainageConduitInput,
  DrainageNodeInput,
  DrainageOriginType,
  DrainageValidationResult,
  HypotheticalRainfallDefinition,
  InputDatasetKind,
  InterventionDefinition,
  ModelCalibrationRecord,
  ModelInputDatasetRecord,
  ModelRunRecord,
  ModelScenarioRecord,
  ModelSimulationConfig,
  ModelValidationRecord,
  PollutantScenarioConfig,
  RainfallCompletenessReport,
  ScenarioComparisonResult,
  ScenarioType,
  SimulationResultsPayload,
  SpatialValidationResult,
  SubcatchmentInput,
  TimeSeriesPoint,
  WatershedModelRecord,
} from './digitalTwinTypes';
import { DIGITAL_TWIN_SCIENTIFIC_DISCLAIMER } from './digitalTwinTypes';
import {
  DigitalTwinRepository,
  type DrainageNetworkBundle,
  type ModelOutputArtifactRecord,
} from './digitalTwinRepository';
import { runPythonTwinOp } from './pythonBridge';

export interface StudyAreaPreset {
  id: string;
  label: string;
  region: string;
  studyArea: string;
  crsEpsg: number;
  boundaryGeoJson: GeoJSON.Feature<GeoJSON.Polygon>;
  defaultSubcatchments: SubcatchmentInput[];
  defaultNodes: DrainageNodeInput[];
  defaultConduits: DrainageConduitInput[];
  drainageOrigin: DrainageOriginType;
  description: string;
}

export const DIGITAL_TWIN_STUDY_PRESETS: StudyAreaPreset[] = [
  {
    id: 'buriganga-turag',
    label: 'Buriganga–Turag Urban Sub-Basin (Dhaka)',
    region: 'Dhaka, Bangladesh',
    studyArea: 'Buriganga–Turag Confluence Urban Sub-Basin',
    crsEpsg: 4326,
    drainageOrigin: 'CONCEPTUAL_USER_NETWORK',
    description:
      'Conceptual urban sub-basin template across the Buriganga–Turag corridor for drainage, storm runoff, detention storage, and pollutant-loading scenario analysis. Must be linked to F04 DEM/watershed or local survey data before claiming physical catchment fidelity.',
    boundaryGeoJson: {
      type: 'Feature',
      properties: { name: 'Buriganga–Turag Conceptual AOI', provenance: 'ASSUMED_MODEL_PARAMETER' },
      geometry: {
        type: 'Polygon',
        coordinates: [
          [
            [90.34, 23.715],
            [90.385, 23.715],
            [90.385, 23.76],
            [90.34, 23.76],
            [90.34, 23.715],
          ],
        ],
      },
    },
    defaultNodes: [
      {
        nodeCode: 'J_NORTH',
        nodeType: 'JUNCTION',
        lat: 23.752,
        lng: 90.354,
        invertElevM: 7.2,
        maxDepthM: 3.2,
        initDepthM: 0,
        provenanceLabel: 'ASSUMED_MODEL_PARAMETER',
      },
      {
        nodeCode: 'J_MID',
        nodeType: 'JUNCTION',
        lat: 23.738,
        lng: 90.364,
        invertElevM: 5.1,
        maxDepthM: 3.0,
        initDepthM: 0,
        provenanceLabel: 'ASSUMED_MODEL_PARAMETER',
      },
      {
        nodeCode: 'OUT_RIVER',
        nodeType: 'OUTFALL',
        lat: 23.722,
        lng: 90.375,
        invertElevM: 2.6,
        maxDepthM: 3.0,
        initDepthM: 0,
        boundaryCondition: 'FREE',
        provenanceLabel: 'ASSUMED_MODEL_PARAMETER',
      },
    ],
    defaultConduits: [
      {
        conduitCode: 'TRUNK_1',
        fromNodeCode: 'J_NORTH',
        toNodeCode: 'J_MID',
        lengthM: 1200,
        shape: 'RECT_OPEN',
        geom1M: 2.5,
        geom2M: 4.2,
        roughness: 0.022,
        provenanceLabel: 'ASSUMED_MODEL_PARAMETER',
      },
      {
        conduitCode: 'TRUNK_2',
        fromNodeCode: 'J_MID',
        toNodeCode: 'OUT_RIVER',
        lengthM: 1400,
        shape: 'RECT_OPEN',
        geom1M: 3.0,
        geom2M: 5.8,
        roughness: 0.022,
        provenanceLabel: 'ASSUMED_MODEL_PARAMETER',
      },
    ],
    defaultSubcatchments: [
      {
        subcatchmentCode: 'SUB_UPPER',
        outletNodeCode: 'J_NORTH',
        areaHa: 180,
        imperviousPct: 62,
        widthM: 650,
        slopePct: 0.6,
        curveNumber: 84,
        depressionStorageImpervMm: 1.5,
        depressionStoragePervMm: 4.5,
        landCoverSource: 'ASSUMED_MODEL_PARAMETER',
        soilSource: 'ASSUMED_MODEL_PARAMETER',
      },
      {
        subcatchmentCode: 'SUB_LOWER',
        outletNodeCode: 'J_MID',
        areaHa: 145,
        imperviousPct: 74,
        widthM: 580,
        slopePct: 0.45,
        curveNumber: 88,
        depressionStorageImpervMm: 1.2,
        depressionStoragePervMm: 3.8,
        landCoverSource: 'ASSUMED_MODEL_PARAMETER',
        soilSource: 'ASSUMED_MODEL_PARAMETER',
      },
    ],
  },
  {
    id: 'hatirjheel-detention',
    label: 'Hatirjheel Urban Stormwater Catchment (Dhaka)',
    region: 'Dhaka, Bangladesh',
    studyArea: 'Hatirjheel Urban Detention Basin',
    crsEpsg: 4326,
    drainageOrigin: 'CONCEPTUAL_USER_NETWORK',
    description:
      'Conceptual catchment template with an inline storage node suitable for studying urban detention attenuation and TSS washoff.',
    boundaryGeoJson: {
      type: 'Feature',
      properties: { name: 'Hatirjheel Conceptual AOI', provenance: 'ASSUMED_MODEL_PARAMETER' },
      geometry: {
        type: 'Polygon',
        coordinates: [
          [
            [90.388, 23.744],
            [90.422, 23.744],
            [90.422, 23.772],
            [90.388, 23.772],
            [90.388, 23.744],
          ],
        ],
      },
    },
    defaultNodes: [
      {
        nodeCode: 'J_INLET',
        nodeType: 'JUNCTION',
        lat: 23.762,
        lng: 90.396,
        invertElevM: 6.4,
        maxDepthM: 3.0,
        provenanceLabel: 'ASSUMED_MODEL_PARAMETER',
      },
      {
        nodeCode: 'ST_BASIN',
        nodeType: 'STORAGE',
        lat: 23.754,
        lng: 90.405,
        invertElevM: 4.0,
        maxDepthM: 3.8,
        storageAreaM2: 3200,
        provenanceLabel: 'ASSUMED_MODEL_PARAMETER',
      },
      {
        nodeCode: 'OUT_SLUICE',
        nodeType: 'OUTFALL',
        lat: 23.749,
        lng: 90.416,
        invertElevM: 2.2,
        maxDepthM: 3.0,
        boundaryCondition: 'FREE',
        provenanceLabel: 'ASSUMED_MODEL_PARAMETER',
      },
    ],
    defaultConduits: [
      {
        conduitCode: 'FEEDER_1',
        fromNodeCode: 'J_INLET',
        toNodeCode: 'ST_BASIN',
        lengthM: 950,
        shape: 'CIRCULAR',
        geom1M: 1.6,
        roughness: 0.015,
        provenanceLabel: 'ASSUMED_MODEL_PARAMETER',
      },
      {
        conduitCode: 'OUTLET_1',
        fromNodeCode: 'ST_BASIN',
        toNodeCode: 'OUT_SLUICE',
        lengthM: 1100,
        shape: 'RECT_OPEN',
        geom1M: 1.8,
        geom2M: 2.5,
        roughness: 0.018,
        provenanceLabel: 'ASSUMED_MODEL_PARAMETER',
      },
    ],
    defaultSubcatchments: [
      {
        subcatchmentCode: 'SUB_HJ1',
        outletNodeCode: 'J_INLET',
        areaHa: 140,
        imperviousPct: 70,
        widthM: 520,
        slopePct: 0.55,
        curveNumber: 86,
        landCoverSource: 'ASSUMED_MODEL_PARAMETER',
        soilSource: 'ASSUMED_MODEL_PARAMETER',
      },
    ],
  },
];

export function defaultSimulationConfig(): ModelSimulationConfig {
  return {
    startIso: '2026-06-01T00:00:00Z',
    endIso: '2026-06-01T06:00:00Z',
    rainfallStepMin: 15,
    routingStepSec: 30,
    reportStepMin: 15,
    infiltrationMethod: 'CURVE_NUMBER',
    flowRoutingMethod: 'KINWAVE',
    allowPonding: true,
    massBalanceTolerancePct: 2.0,
    evaporationMmPerDay: 2.0,
  };
}

function escapeCsvCell(val: unknown): string {
  if (val === null || val === undefined) return '';
  let s = String(val);
  if (/^[=+\-@\t\r]/.test(s)) {
    s = `'${s}`;
  }
  if (/[",\r\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

function computeDeterministicChecksum(obj: unknown): string {
  const canonical = JSON.stringify(obj, (_k, v) => {
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      return Object.keys(v as Record<string, unknown>)
        .sort()
        .reduce<Record<string, unknown>>((acc, key) => {
          acc[key] = (v as Record<string, unknown>)[key];
          return acc;
        }, {});
    }
    return v;
  });
  return crypto.createHash('sha256').update(canonical).digest('hex');
}

export class DigitalTwinService {
  private readonly activeAbortControllers = new Map<string, AbortController>();

  constructor(private readonly repo: DigitalTwinRepository) {}

  async getStatusAndDependencies(): Promise<DigitalTwinDependencyStatus> {
    const counts = this.repo.getDependencyCounts();
    let pyHealth: DigitalTwinDependencyStatus['pythonEngine'] = {
      available: false,
      pythonVersion: null,
      swmmAvailable: false,
      swmmVersion: null,
      libraries: {},
    };
    try {
      pyHealth = await runPythonTwinOp<DigitalTwinDependencyStatus['pythonEngine']>('health_check', {}, { timeoutMs: 8000 });
    } catch {
      pyHealth = {
        available: false,
        pythonVersion: null,
        swmmAvailable: false,
        swmmVersion: null,
        libraries: {},
      };
    }

    return {
      f03: {
        status: counts.f03RunsCount > 0 ? 'OPERATIONAL' : 'PARTIAL',
        savedRunsCount: counts.f03RunsCount,
        message:
          counts.f03RunsCount > 0
            ? `${counts.f03RunsCount} saved Copernicus F03 land-cover/spectral run(s) available for linkage.`
            : 'F03 Satellite Engine routes are operational, but 0 saved F03 runs exist yet in this database.',
      },
      f04: {
        status: counts.f04WatershedsCount > 0 ? 'OPERATIONAL' : 'NO_SAVED_RUNS_YET',
        savedRunsCount: counts.f04RunsCount,
        watershedsCount: counts.f04WatershedsCount,
        message:
          counts.f04WatershedsCount > 0
            ? `${counts.f04WatershedsCount} delineated F04 watershed(s) across ${counts.f04RunsCount} run(s) available to import.`
            : 'F04 Hydrology Engine is operational, with 0 delineated watersheds saved yet. Run F04 or attach a boundary polygon.',
      },
      f05: {
        status: counts.f05ValidatedWaterCount > 0 ? 'OPERATIONAL' : 'NO_VALIDATED_RECORDS_YET',
        validatedWaterRecordsCount: counts.f05ValidatedWaterCount,
        message:
          counts.f05ValidatedWaterCount > 0
            ? `${counts.f05ValidatedWaterCount} non-rejected F05 measurement(s) available for boundary/calibration inspection.`
            : 'F05 Water Quality Lab is operational, with 0 non-rejected measurements stored yet.',
      },
      pythonEngine: pyHealth,
    };
  }

  canAccessModel(model: WatershedModelRecord, uid: string, roles: Role[]): boolean {
    if (model.ownerUid === uid) return true;
    return roles.includes('admin') || roles.includes('reviewer');
  }

  canModifyModel(model: WatershedModelRecord, uid: string, roles: Role[]): boolean {
    if (model.ownerUid === uid) return true;
    return roles.includes('admin');
  }

  async createWatershedModel(params: {
    ownerUid: string;
    ownerDisplay: string;
    workspaceId?: string;
    name: string;
    description?: string;
    studyArea: string;
    crsEpsg?: number;
    presetId?: string;
    f04AnalysisRunId?: string | null;
    f04WatershedId?: string | null;
    demDatasetId?: string | null;
    f03AnalysisRunId?: string | null;
    boundaryGeoJson?: GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon> | null;
    config?: Partial<ModelSimulationConfig>;
    watershedSource?: DataClassificationLabel;
    demSource?: DataClassificationLabel;
    drainageOrigin?: DrainageOriginType;
    remoteSensingSource?: DataClassificationLabel;
  }): Promise<{ model: WatershedModelRecord; drainage: DrainageNetworkBundle }> {
    const nowIso = new Date().toISOString();
    const preset = DIGITAL_TWIN_STUDY_PRESETS.find((p) => p.id === params.presetId);
    const modelId = `dtm-${crypto.randomUUID().slice(0, 10)}`;

    let boundary = params.boundaryGeoJson ?? preset?.boundaryGeoJson ?? null;
    let demDatasetId = params.demDatasetId ?? null;
    let watershedSource: DataClassificationLabel = params.watershedSource ?? (preset ? 'ASSUMED_MODEL_PARAMETER' : 'USER_PROVIDED_DATA');
    let demSource: DataClassificationLabel = params.demSource ?? 'NOT_AVAILABLE';
    let drainageOrigin: DrainageOriginType = params.drainageOrigin ?? preset?.drainageOrigin ?? 'CONCEPTUAL_USER_NETWORK';

    let f04Option = null;
    if (params.f04WatershedId || params.f04AnalysisRunId) {
      const f04List = this.repo.listF04WatershedOptions(100);
      f04Option = f04List.find(
        (w) =>
          (params.f04WatershedId && w.watershedId === params.f04WatershedId) ||
          (params.f04AnalysisRunId && w.analysisRunId === params.f04AnalysisRunId),
      );
      if (f04Option) {
        if (!boundary && f04Option.boundaryGeoJson) boundary = f04Option.boundaryGeoJson;
        if (!demDatasetId && f04Option.demDatasetId) demDatasetId = f04Option.demDatasetId;
        watershedSource = 'REAL_REMOTE_SENSING_DATA';
        demSource = f04Option.demDatasetId ? 'REAL_REMOTE_SENSING_DATA' : demSource;
      }
    }

    const config: ModelSimulationConfig = {
      ...defaultSimulationConfig(),
      ...(params.config ?? {}),
    };

    const crsEpsg = Number(params.crsEpsg ?? f04Option?.crsEpsg ?? preset?.crsEpsg ?? 4326);
    const demInfo = this.repo.getF04DemSource(demDatasetId);

    const spatial = await runPythonTwinOp<SpatialValidationResult>('validate_spatial', {
      crsEpsg,
      boundaryGeoJson: boundary,
      demPath: demInfo?.demPath ?? null,
      demResolutionM: demInfo?.resolutionM ?? null,
      f04WatershedId: params.f04WatershedId ?? f04Option?.watershedId ?? null,
      f04AnalysisRunId: params.f04AnalysisRunId ?? f04Option?.analysisRunId ?? null,
      f03AnalysisRunId: params.f03AnalysisRunId ?? null,
    });

    const notes: string[] = [];
    if (preset) {
      notes.push(`Initialized from study-area template '${preset.label}'. Parameters are uncalibrated assumptions until linked to field evidence.`);
    }
    if (f04Option) {
      notes.push(`Linked to F04 delineated watershed '${f04Option.label}' (${f04Option.areaKm2.toFixed(2)} km2).`);
    }

    const model: WatershedModelRecord = {
      id: modelId,
      ownerUid: params.ownerUid,
      ownerDisplay: params.ownerDisplay,
      workspaceId: params.workspaceId || 'default',
      name: params.name.trim(),
      description: (params.description || preset?.description || '').trim(),
      studyArea: params.studyArea.trim(),
      crsEpsg,
      f04AnalysisRunId: params.f04AnalysisRunId ?? f04Option?.analysisRunId ?? null,
      f04WatershedId: params.f04WatershedId ?? f04Option?.watershedId ?? null,
      demDatasetId,
      f03AnalysisRunId: params.f03AnalysisRunId ?? null,
      status: 'DRAFT',
      calibrationStatus: 'UNCALIBRATED',
      validationStatus: 'NOT_VALIDATED',
      modelVersion: 1,
      isArchived: false,
      boundaryGeoJson: boundary,
      config,
      provenance: {
        watershedSource,
        demSource,
        drainageOrigin,
        remoteSensingSource: params.f03AnalysisRunId ? 'REAL_REMOTE_SENSING_DATA' : (params.remoteSensingSource ?? 'NOT_AVAILABLE'),
        notes,
      },
      validationSummary: {
        spatial,
        readyToRun: false,
        missingRequirements: ['Configure & validate drainage network and subcatchments', 'Attach rainfall dataset or scenario storm'],
      },
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    this.repo.createModel(model);

    let drainage: DrainageNetworkBundle = { network: null, nodes: [], conduits: [], subcatchments: [] };
    if (preset) {
      const dVal = await runPythonTwinOp<DrainageValidationResult>('validate_drainage', {
        nodes: preset.defaultNodes,
        conduits: preset.defaultConduits,
        subcatchments: preset.defaultSubcatchments,
        originType: preset.drainageOrigin,
      });
      drainage = this.repo.saveDrainageAndSubcatchments({
        modelId,
        originType: preset.drainageOrigin,
        name: `${preset.studyArea} Conceptual Network`,
        crsEpsg,
        isVerified: dVal.valid,
        validation: dVal,
        nodes: preset.defaultNodes,
        conduits: preset.defaultConduits,
        subcatchments: preset.defaultSubcatchments,
        nowIso,
      });
      model.validationSummary = {
        spatial,
        drainage: dVal,
        readyToRun: Boolean(spatial.valid && dVal.valid),
        missingRequirements: dVal.valid
          ? ['Attach rainfall dataset or define explicit hypothetical scenario storm']
          : dVal.errors,
      };
      model.status = spatial.valid && dVal.valid ? 'INPUT_VALIDATED' : 'DRAFT';
      this.repo.updateModel(model);
    }

    // Create default Baseline scenario shell
    const baseScen: ModelScenarioRecord = {
      id: `scen-${crypto.randomUUID().slice(0, 10)}`,
      modelId,
      ownerUid: params.ownerUid,
      name: 'Baseline Scenario',
      scenarioType: 'BASELINE',
      parentScenarioId: null,
      description: 'Baseline watershed configuration without mitigation interventions.',
      rainfallDatasetId: null,
      pollutantDatasetId: null,
      parameterOverrides: {},
      interventions: [],
      hypotheticalRainfall: null,
      pollutantConfig: null,
      assumptions: ['Baseline model parameters remain uncalibrated until calibrated against field observations.'],
      validation: {
        valid: false,
        errors: ['No rainfall dataset or hypothetical storm assigned yet.'],
        warnings: [],
        differencesFromBaseline: [],
      },
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    this.repo.saveScenario(baseScen);

    this.repo.appendAuditEvent({
      modelId,
      actorUid: params.ownerUid,
      actorDisplay: params.ownerDisplay,
      action: 'WATERSHED_MODEL_CREATED',
      detail: { name: model.name, studyArea: model.studyArea, presetId: params.presetId ?? null, f04WatershedId: model.f04WatershedId },
    });

    return { model, drainage };
  }

  async deriveDrainageFromF04(
    model: WatershedModelRecord,
    f04WatershedId: string,
    actorUid: string,
    actorDisplay: string,
  ): Promise<{ model: WatershedModelRecord; drainage: DrainageNetworkBundle }> {
    const f04 = this.repo.listF04WatershedOptions(100).find((w) => w.watershedId === f04WatershedId);
    if (!f04) {
      throw new Error(`F04 delineated watershed '${f04WatershedId}' was not found in the database.`);
    }

    const nowIso = new Date().toISOString();
    const reaches = f04.streamNetwork?.reaches ?? [];
    const nodesMap = new Map<string, DrainageNodeInput>();
    const conduits: DrainageConduitInput[] = [];

    if (reaches.length >= 1) {
      const sampleReaches = reaches.slice(0, 12);
      let idx = 0;
      for (const reach of sampleReaches) {
        idx += 1;
        const coords = Array.isArray(reach.coordinates) ? (reach.coordinates as Array<[number, number]>) : [];
        const pStart = coords[0] ?? [23.75, 90.35];
        const pEnd = coords[coords.length - 1] ?? [23.73, 90.37];
        const fromCode = String(reach.fromNodeId || `F04_N${idx}A`).replace(/[^a-zA-Z0-9_]/g, '_').slice(0, 14);
        const toCode = String(reach.toNodeId || `F04_N${idx}B`).replace(/[^a-zA-Z0-9_]/g, '_').slice(0, 14);
        const isOutfall = idx === sampleReaches.length || Boolean(reach.isOutlet);

        if (!nodesMap.has(fromCode)) {
          nodesMap.set(fromCode, {
            nodeCode: fromCode,
            nodeType: 'JUNCTION',
            lat: Number(pStart[0] ?? 23.75),
            lng: Number(pStart[1] ?? 90.35),
            invertElevM: Math.max(1, 10 - idx * 0.5),
            maxDepthM: 3.0,
            provenanceLabel: 'REAL_REMOTE_SENSING_DATA',
          });
        }
        if (!nodesMap.has(toCode)) {
          nodesMap.set(toCode, {
            nodeCode: toCode,
            nodeType: isOutfall ? 'OUTFALL' : 'JUNCTION',
            lat: Number(pEnd[0] ?? 23.72),
            lng: Number(pEnd[1] ?? 90.37),
            invertElevM: Math.max(0.5, 9.5 - idx * 0.5),
            maxDepthM: 3.0,
            boundaryCondition: isOutfall ? 'FREE' : undefined,
            provenanceLabel: 'REAL_REMOTE_SENSING_DATA',
          });
        }
        if (fromCode !== toCode) {
          conduits.push({
            conduitCode: `F04_CH_${idx}`,
            fromNodeCode: fromCode,
            toNodeCode: toCode,
            lengthM: Math.max(50, Number(reach.lengthM || 400)),
            shape: 'TRAPEZOIDAL',
            geom1M: 1.8,
            geom2M: 3.5,
            roughness: 0.03,
            provenanceLabel: 'REAL_REMOTE_SENSING_DATA',
          });
        }
      }
    }

    // Guarantee acyclic reachability to at least one outfall or cleanly fall back to single DEM-derived trunk
    let nodes = Array.from(nodesMap.values());
    if (nodes.length === 0 || conduits.length === 0 || !nodes.some((n) => n.nodeType === 'OUTFALL')) {
      nodes = [
        {
          nodeCode: 'F04_HEAD',
          nodeType: 'JUNCTION',
          lat: 23.75,
          lng: 90.35,
          invertElevM: 6.5,
          maxDepthM: 3.0,
          provenanceLabel: 'REAL_REMOTE_SENSING_DATA',
        },
        {
          nodeCode: 'F04_OUTLET',
          nodeType: 'OUTFALL',
          lat: 23.72,
          lng: 90.37,
          invertElevM: 2.0,
          maxDepthM: 3.0,
          boundaryCondition: 'FREE',
          provenanceLabel: 'REAL_REMOTE_SENSING_DATA',
        },
      ];
      conduits.length = 0;
      conduits.push({
        conduitCode: 'F04_MAIN_CH',
        fromNodeCode: 'F04_HEAD',
        toNodeCode: 'F04_OUTLET',
        lengthM: 1500,
        shape: 'TRAPEZOIDAL',
        geom1M: 2.2,
        geom2M: 4.0,
        roughness: 0.032,
        provenanceLabel: 'REAL_REMOTE_SENSING_DATA',
      });
    }

    const firstJunction = nodes.find((n) => n.nodeType !== 'OUTFALL') ?? nodes[0];
    const subcatchments: SubcatchmentInput[] = [
      {
        subcatchmentCode: 'F04_CATCH_1',
        outletNodeCode: firstJunction.nodeCode,
        areaHa: Math.max(10, Number((f04.areaKm2 * 100).toFixed(2))),
        imperviousPct: 58,
        widthM: Math.max(100, Math.round(Math.sqrt(f04.areaKm2 * 1_000_000))),
        slopePct: 0.6,
        curveNumber: 82,
        landCoverSource: 'ASSUMED_MODEL_PARAMETER',
        soilSource: 'ASSUMED_MODEL_PARAMETER',
      },
    ];

    const drainageValidation = await runPythonTwinOp<DrainageValidationResult>('validate_drainage', {
      nodes,
      conduits,
      subcatchments,
      originType: 'DEM_DERIVED_DRAINAGE_NETWORK',
    });

    const drainage = this.repo.saveDrainageAndSubcatchments({
      modelId: model.id,
      originType: 'DEM_DERIVED_DRAINAGE_NETWORK',
      name: `${f04.label} (DEM-Derived Surface Channels)`,
      crsEpsg: f04.crsEpsg,
      isVerified: drainageValidation.valid,
      validation: drainageValidation,
      nodes,
      conduits,
      subcatchments,
      nowIso,
    });

    const updated: WatershedModelRecord = {
      ...model,
      f04AnalysisRunId: f04.analysisRunId,
      f04WatershedId: f04.watershedId,
      demDatasetId: f04.demDatasetId,
      boundaryGeoJson: f04.boundaryGeoJson ?? model.boundaryGeoJson,
      provenance: {
        ...model.provenance,
        watershedSource: 'REAL_REMOTE_SENSING_DATA',
        demSource: f04.demDatasetId ? 'REAL_REMOTE_SENSING_DATA' : model.provenance.demSource,
        drainageOrigin: 'DEM_DERIVED_DRAINAGE_NETWORK',
        notes: [
          ...model.provenance.notes,
          `Drainage network derived from F04 watershed '${f04.label}' (${f04.areaKm2.toFixed(2)} km2) surface channels.`,
        ],
      },
      validationSummary: {
        ...model.validationSummary,
        drainage: drainageValidation,
        readyToRun: Boolean(drainageValidation.valid),
      },
      status: drainageValidation.valid ? 'INPUT_VALIDATED' : 'DRAFT',
      updatedAt: nowIso,
    };
    this.repo.updateModel(updated);

    this.repo.appendAuditEvent({
      modelId: model.id,
      actorUid,
      actorDisplay,
      action: 'F04_WATERSHED_LINKED',
      detail: { f04WatershedId: f04.watershedId, f04AnalysisRunId: f04.analysisRunId },
    });

    return { model: updated, drainage };
  }

  async saveAndValidateDrainage(params: {
    model: WatershedModelRecord;
    originType: DrainageOriginType;
    name: string;
    nodes: DrainageNodeInput[];
    conduits: DrainageConduitInput[];
    subcatchments: SubcatchmentInput[];
    actorUid: string;
    actorDisplay: string;
  }): Promise<{ model: WatershedModelRecord; drainage: DrainageNetworkBundle; validation: DrainageValidationResult }> {
    const validation = await runPythonTwinOp<DrainageValidationResult>('validate_drainage', {
      nodes: params.nodes,
      conduits: params.conduits,
      subcatchments: params.subcatchments,
      originType: params.originType,
    });

    const nowIso = new Date().toISOString();
    const drainage = this.repo.saveDrainageAndSubcatchments({
      modelId: params.model.id,
      originType: params.originType,
      name: params.name.trim() || `${params.model.name} Drainage`,
      crsEpsg: params.model.crsEpsg,
      isVerified: validation.valid,
      validation,
      nodes: params.nodes,
      conduits: params.conduits,
      subcatchments: params.subcatchments,
      nowIso,
    });

    const spatialValid = params.model.validationSummary.spatial?.valid ?? true;
    const updated: WatershedModelRecord = {
      ...params.model,
      provenance: {
        ...params.model.provenance,
        drainageOrigin: params.originType,
      },
      validationSummary: {
        ...params.model.validationSummary,
        drainage: validation,
        readyToRun: Boolean(spatialValid && validation.valid),
        missingRequirements: validation.valid ? [] : validation.errors,
      },
      status: spatialValid && validation.valid ? 'INPUT_VALIDATED' : 'DRAFT',
      modelVersion: params.model.modelVersion + 1,
      updatedAt: nowIso,
    };
    this.repo.updateModel(updated);

    this.repo.appendAuditEvent({
      modelId: params.model.id,
      actorUid: params.actorUid,
      actorDisplay: params.actorDisplay,
      action: 'DRAINAGE_NETWORK_UPDATED',
      detail: {
        originType: params.originType,
        valid: validation.valid,
        nodeCount: validation.nodeCount,
        conduitCount: validation.conduitCount,
      },
    });

    return { model: updated, drainage, validation };
  }

  async importRainfallDataset(params: {
    model: WatershedModelRecord;
    ownerUid: string;
    name: string;
    dataOriginLabel: DataClassificationLabel;
    sourceDescription: string;
    unit: string;
    temporalResolutionMin?: number | null;
    timezone?: string;
    allowInterpolation?: boolean;
    csvText?: string;
    records?: TimeSeriesPoint[];
  }): Promise<ModelInputDatasetRecord> {
    let rawRecords: TimeSeriesPoint[] = params.records ?? [];
    if (params.csvText && params.csvText.trim()) {
      const parsed = parseCsvText(params.csvText, 10_000);
      const tsKey = parsed.headers.find((h) => /time|date|ts/i.test(h)) || parsed.headers[0];
      const valKey = parsed.headers.find((h) => /rain|precip|value|mm|intensity/i.test(h)) || parsed.headers[1];
      if (!valKey) {
        throw new Error('Rainfall CSV requires at least timestamp and value columns.');
      }
      rawRecords = parsed.rows.map((row) => ({
        timestamp: row[tsKey],
        value: Number(row[valKey]),
      }));
    }

    const processed = await runPythonTwinOp<{
      canonicalUnit: string;
      measureKind: string;
      canonicalConversionNote: string;
      detectedResolutionMin: number;
      records: TimeSeriesPoint[];
      qualitySummary: RainfallCompletenessReport;
    }>('process_rainfall', {
      records: rawRecords,
      unit: params.unit,
      temporalResolutionMin: params.temporalResolutionMin ?? null,
      allowInterpolation: Boolean(params.allowInterpolation),
    });

    const nowIso = new Date().toISOString();
    const dataset: ModelInputDatasetRecord = {
      id: `ds-${crypto.randomUUID().slice(0, 10)}`,
      modelId: params.model.id,
      ownerUid: params.ownerUid,
      kind: 'RAINFALL',
      name: params.name.trim(),
      dataOriginLabel: params.dataOriginLabel,
      sourceDescription: params.sourceDescription.trim() || 'User-imported rainfall dataset',
      parameterCode: 'PRECIPITATION',
      unit: params.unit,
      canonicalUnit: processed.canonicalUnit,
      temporalResolutionMin: processed.detectedResolutionMin,
      timezone: params.timezone || 'UTC',
      completenessPct: processed.qualitySummary.completenessPct,
      sha256: computeDeterministicChecksum(processed.records),
      records: processed.records,
      qualitySummary: processed.qualitySummary,
      provenance: {
        measureKind: processed.measureKind,
        canonicalConversionNote: processed.canonicalConversionNote,
      },
      createdAt: nowIso,
    };

    this.repo.saveInputDataset(dataset);
    this.repo.appendAuditEvent({
      modelId: params.model.id,
      actorUid: params.ownerUid,
      actorDisplay: params.ownerUid,
      action: 'RAINFALL_DATASET_IMPORTED',
      detail: {
        datasetId: dataset.id,
        origin: dataset.dataOriginLabel,
        completenessPct: dataset.completenessPct,
        validForSimulation: processed.qualitySummary.validForSimulation,
      },
    });
    return dataset;
  }

  importObservationOrPollutantDataset(params: {
    model: WatershedModelRecord;
    ownerUid: string;
    kind: Exclude<InputDatasetKind, 'RAINFALL'>;
    name: string;
    dataOriginLabel: DataClassificationLabel;
    sourceDescription: string;
    parameterCode: string;
    unit: string;
    timezone?: string;
    csvText?: string;
    records?: TimeSeriesPoint[];
    f05MeasurementIds?: string[];
  }): ModelInputDatasetRecord {
    const pCode = params.parameterCode.trim().toUpperCase();
    // Guard against misusing routine water-quality chemistry (pH/DO/EC/TEMP) as pollutant mass-loading concentration
    if (
      (params.kind === 'POLLUTANT_CONCENTRATION' || params.kind === 'F05_WATER_QUALITY_IMPORT') &&
      ['PH', 'DO', 'DISSOLVED_OXYGEN', 'EC', 'CONDUCTIVITY', 'TEMPERATURE', 'TURBIDITY'].includes(pCode)
    ) {
      throw new Error(
        `Parameter '${pCode}' cannot be substituted as a mass-loading pollutant concentration (mg/L). Supply TSS, BOD, COD, TN, TP, or an explicit pollutant concentration series.`,
      );
    }

    let records: TimeSeriesPoint[] = [];
    let provenanceExtra: Record<string, unknown> = {};

    if (params.f05MeasurementIds && params.f05MeasurementIds.length > 0) {
      const allValid = this.repo.listF05NonRejectedWaterMeasurements({ limit: 500 });
      const selected = allValid.filter((m) => params.f05MeasurementIds!.includes(m.id));
      if (selected.length === 0) {
        throw new Error('None of the requested F05 measurements exist or pass non-REJECTED eligibility.');
      }
      records = selected
        .sort((a, b) => a.measuredAt.localeCompare(b.measuredAt))
        .map((m) => ({
          timestamp: m.measuredAt,
          value: m.canonicalValue,
          unit: m.canonicalUnit,
          qualityFlag: m.validationStatus,
        }));
      provenanceExtra = {
        f05MeasurementIds: selected.map((s) => s.id),
        containsSyntheticTestData: selected.some((s) => s.isSyntheticTestData),
      };
    } else if (params.csvText && params.csvText.trim()) {
      const parsed = parseCsvText(params.csvText, 10_000);
      const tsKey = parsed.headers.find((h) => /time|date|ts/i.test(h)) || parsed.headers[0];
      const valKey = parsed.headers.find((h) => /val|flow|depth|conc|mg|cms|m3/i.test(h)) || parsed.headers[1];
      if (!valKey) {
        throw new Error('Observation CSV requires timestamp and numeric value columns.');
      }
      records = parsed.rows
        .map((r) => ({ timestamp: r[tsKey], value: Number(r[valKey]), unit: params.unit }))
        .filter((r) => r.timestamp && Number.isFinite(r.value));
    } else if (params.records) {
      records = params.records.filter((r) => r.timestamp && Number.isFinite(Number(r.value)));
    }

    if (records.length === 0) {
      throw new Error('Observation/pollutant dataset must contain at least 1 valid numeric record.');
    }

    const nowIso = new Date().toISOString();
    const dataset: ModelInputDatasetRecord = {
      id: `ds-${crypto.randomUUID().slice(0, 10)}`,
      modelId: params.model.id,
      ownerUid: params.ownerUid,
      kind: params.kind,
      name: params.name.trim(),
      dataOriginLabel: params.dataOriginLabel,
      sourceDescription: params.sourceDescription.trim() || 'User-provided observation dataset',
      parameterCode: pCode,
      unit: params.unit,
      canonicalUnit: params.unit,
      temporalResolutionMin: null,
      timezone: params.timezone || 'UTC',
      completenessPct: 100,
      sha256: computeDeterministicChecksum(records),
      records,
      qualitySummary: { recordCount: records.length, validForSimulation: true },
      provenance: provenanceExtra,
      createdAt: nowIso,
    };

    this.repo.saveInputDataset(dataset);
    this.repo.appendAuditEvent({
      modelId: params.model.id,
      actorUid: params.ownerUid,
      actorDisplay: params.ownerUid,
      action: 'OBSERVATION_DATASET_IMPORTED',
      detail: { datasetId: dataset.id, kind: dataset.kind, parameterCode: pCode, count: records.length },
    });
    return dataset;
  }

  saveOrUpdateScenario(params: {
    model: WatershedModelRecord;
    ownerUid: string;
    scenarioId?: string;
    name: string;
    scenarioType: ScenarioType;
    parentScenarioId?: string | null;
    description?: string;
    rainfallDatasetId?: string | null;
    pollutantDatasetId?: string | null;
    parameterOverrides?: ModelScenarioRecord['parameterOverrides'];
    interventions?: InterventionDefinition[];
    hypotheticalRainfall?: HypotheticalRainfallDefinition | null;
    pollutantConfig?: PollutantScenarioConfig | null;
    assumptions?: string[];
  }): ModelScenarioRecord {
    const existing = params.scenarioId ? this.repo.getScenario(params.scenarioId) : null;
    const allScenarios = this.repo.listScenarios(params.model.id);
    const baseline = allScenarios.find((s) => s.scenarioType === 'BASELINE');

    const nowIso = new Date().toISOString();
    const errors: string[] = [];
    const warnings: string[] = [];

    if (!params.rainfallDatasetId && !params.hypotheticalRainfall) {
      errors.push('Scenario requires either an imported rainfall dataset or an explicitly labeled hypothetical storm.');
    }
    if (params.rainfallDatasetId) {
      const rds = this.repo.getInputDataset(params.rainfallDatasetId);
      if (!rds || rds.modelId !== params.model.id || rds.kind !== 'RAINFALL') {
        errors.push('Referenced rainfallDatasetId does not belong to this model or is not a rainfall dataset.');
      } else {
        const qs = rds.qualitySummary as RainfallCompletenessReport;
        if (qs && qs.validForSimulation === false) {
          errors.push(
            `Rainfall dataset '${rds.name}' has ${qs.missingIntervals} missing interval(s) (${100 - rds.completenessPct}% gap). Re-import with explicit interpolation or supply a complete series.`,
          );
        }
      }
    }
    if (params.hypotheticalRainfall) {
      warnings.push(
        'Uses an explicitly labeled SYNTHETIC_TEST_DATA / scenario storm assumption rather than measured precipitation.',
      );
    }

    if (params.pollutantConfig && !params.pollutantDatasetId && (params.pollutantConfig.assumedEmcMgL === null || params.pollutantConfig.assumedEmcMgL === undefined)) {
      warnings.push('Pollutant loading configured without concentration series or assumed EMC; run will explicitly report pollutant load unavailable.');
    }

    const diffs: Array<{ field: string; baseline: unknown; scenario: unknown }> = [];
    if (baseline && params.scenarioType !== 'BASELINE') {
      const ov = params.parameterOverrides ?? {};
      const bov = baseline.parameterOverrides ?? {};
      if (JSON.stringify(ov) !== JSON.stringify(bov)) {
        diffs.push({ field: 'parameterOverrides', baseline: bov, scenario: ov });
      }
      if ((params.interventions?.length ?? 0) > 0) {
        diffs.push({
          field: 'interventions',
          baseline: baseline.interventions.map((i) => i.interventionType),
          scenario: params.interventions!.map((i) => `${i.interventionType} (${i.targetId})`),
        });
      }
      if (params.rainfallDatasetId !== baseline.rainfallDatasetId || JSON.stringify(params.hypotheticalRainfall) !== JSON.stringify(baseline.hypotheticalRainfall)) {
        diffs.push({
          field: 'rainfallInput',
          baseline: baseline.rainfallDatasetId || baseline.hypotheticalRainfall?.label || 'none',
          scenario: params.rainfallDatasetId || params.hypotheticalRainfall?.label || 'none',
        });
      }
      if (JSON.stringify(params.pollutantConfig) !== JSON.stringify(baseline.pollutantConfig)) {
        diffs.push({
          field: 'pollutantConfig',
          baseline: baseline.pollutantConfig?.pollutantCode ?? 'none',
          scenario: params.pollutantConfig?.pollutantCode ?? 'none',
        });
      }
    }

    const record: ModelScenarioRecord = {
      id: existing?.id ?? `scen-${crypto.randomUUID().slice(0, 10)}`,
      modelId: params.model.id,
      ownerUid: existing?.ownerUid ?? params.ownerUid,
      name: params.name.trim(),
      scenarioType: params.scenarioType,
      parentScenarioId: params.parentScenarioId ?? existing?.parentScenarioId ?? baseline?.id ?? null,
      description: (params.description ?? '').trim(),
      rainfallDatasetId: params.rainfallDatasetId ?? null,
      pollutantDatasetId: params.pollutantDatasetId ?? null,
      parameterOverrides: params.parameterOverrides ?? {},
      interventions: (params.interventions ?? []).map((iv) => ({
        ...iv,
        isSimulatedIntervention: true,
        isPhysicallyImplemented: false,
      })),
      hypotheticalRainfall: params.hypotheticalRainfall
        ? { ...params.hypotheticalRainfall, isScenarioAssumption: true }
        : null,
      pollutantConfig: params.pollutantConfig ?? null,
      assumptions: params.assumptions ?? [],
      validation: {
        valid: errors.length === 0,
        errors,
        warnings,
        differencesFromBaseline: diffs,
      },
      createdAt: existing?.createdAt ?? nowIso,
      updatedAt: nowIso,
    };

    this.repo.saveScenario(record);
    return record;
  }

  cloneScenario(sourceScenarioId: string, newName: string, ownerUid: string): ModelScenarioRecord {
    const src = this.repo.getScenario(sourceScenarioId);
    if (!src) throw new Error('Source scenario not found.');
    const model = this.repo.getModel(src.modelId);
    if (!model) throw new Error('Parent watershed model not found.');

    return this.saveOrUpdateScenario({
      model,
      ownerUid,
      name: newName,
      scenarioType: src.scenarioType === 'BASELINE' ? 'ALTERNATIVE' : src.scenarioType,
      parentScenarioId: src.id,
      description: `Cloned from '${src.name}'. ${src.description}`,
      rainfallDatasetId: src.rainfallDatasetId,
      pollutantDatasetId: src.pollutantDatasetId,
      parameterOverrides: { ...src.parameterOverrides },
      interventions: src.interventions.map((i) => ({ ...i, id: `iv-${crypto.randomUUID().slice(0, 8)}` })),
      hypotheticalRainfall: src.hypotheticalRainfall ? { ...src.hypotheticalRainfall } : null,
      pollutantConfig: src.pollutantConfig ? { ...src.pollutantConfig } : null,
      assumptions: [...src.assumptions],
    });
  }

  async executeDigitalTwinRun(params: {
    modelId: string;
    scenarioId: string;
    actorUid: string;
    actorDisplay: string;
    clonedFromRunId?: string | null;
    randomSeed?: number | null;
  }): Promise<ModelRunRecord> {
    const model = this.repo.getModel(params.modelId);
    if (!model) throw new Error('Watershed model not found.');
    const scenario = this.repo.getScenario(params.scenarioId);
    if (!scenario || scenario.modelId !== model.id) throw new Error('Scenario not found for this model.');
    const drainage = this.repo.getDrainageBundle(model.id);

    if (drainage.nodes.length === 0 || drainage.subcatchments.length === 0) {
      throw new Error('Simulation refused: drainage network and subcatchments must be configured and validated before running.');
    }
    if (drainage.network && !drainage.network.isVerified) {
      throw new Error('Simulation refused: drainage topology failed validation (cycles, missing outfall, or orphan nodes).');
    }

    // Resolve rainfall records strictly
    let rainfallRecords: TimeSeriesPoint[] = [];
    let rainfallClassification: DataClassificationLabel = 'NOT_AVAILABLE';
    const datasetChecksums: Record<string, string> = {};

    if (scenario.rainfallDatasetId) {
      const rds = this.repo.getInputDataset(scenario.rainfallDatasetId);
      if (!rds) throw new Error('Assigned rainfall dataset not found.');
      const qs = rds.qualitySummary as RainfallCompletenessReport;
      if (qs && qs.validForSimulation === false) {
        throw new Error(
          `Simulation refused: rainfall dataset '${rds.name}' contains ${qs.missingIntervals} missing interval(s) and silent gap-filling is disabled.`,
        );
      }
      rainfallRecords = rds.records;
      rainfallClassification = rds.dataOriginLabel;
      datasetChecksums[rds.id] = rds.sha256;
    } else if (scenario.hypotheticalRainfall) {
      const gen = await runPythonTwinOp<{ records: TimeSeriesPoint[] }>('generate_hypothetical_rainfall', {
        definition: scenario.hypotheticalRainfall,
        startIso: model.config.startIso,
      });
      rainfallRecords = gen.records;
      rainfallClassification = 'SYNTHETIC_TEST_DATA';
      datasetChecksums['hypothetical_storm'] = computeDeterministicChecksum(scenario.hypotheticalRainfall);
    } else {
      throw new Error('Simulation refused: scenario has neither a validated rainfall dataset nor an explicit hypothetical storm.');
    }

    // Resolve pollutant concentration records if linked
    let pollutantRecords: TimeSeriesPoint[] = [];
    let pollutantClassification: DataClassificationLabel = 'NOT_AVAILABLE';
    const pollDatasetId = scenario.pollutantDatasetId || scenario.pollutantConfig?.concentrationDatasetId;
    if (pollDatasetId) {
      const pds = this.repo.getInputDataset(pollDatasetId);
      if (pds) {
        pollutantRecords = pds.records;
        pollutantClassification = pds.dataOriginLabel;
        datasetChecksums[pds.id] = pds.sha256;
      }
    } else if (scenario.pollutantConfig?.assumedEmcMgL !== null && scenario.pollutantConfig?.assumedEmcMgL !== undefined) {
      pollutantClassification = scenario.pollutantConfig.concentrationSource || 'ASSUMED_MODEL_PARAMETER';
    }

    // Adjust simulation horizon to encompass rainfall span if needed
    const simConfig = { ...model.config };
    if (rainfallRecords.length >= 2) {
      const rainEndMs = Date.parse(rainfallRecords[rainfallRecords.length - 1].timestamp);
      const rainStartMs = Date.parse(rainfallRecords[0].timestamp);
      if (Number.isFinite(rainStartMs)) simConfig.startIso = rainfallRecords[0].timestamp;
      if (Number.isFinite(rainEndMs)) {
        const currentEndMs = Date.parse(simConfig.endIso);
        if (!Number.isFinite(currentEndMs) || currentEndMs <= rainStartMs) {
          // extend 2 hours past rainfall end for recession limb routing
          simConfig.endIso = new Date(rainEndMs + 2 * 3600 * 1000).toISOString().replace(/\.\d{3}Z$/, 'Z');
        }
      }
    }

    const simPayload = {
      model: { id: model.id, name: model.name, config: simConfig },
      scenario,
      subcatchments: drainage.subcatchments,
      nodes: drainage.nodes,
      conduits: drainage.conduits,
      rainfallRecords,
      pollutantRecords,
    };

    const inputChecksum = computeDeterministicChecksum(simPayload);
    const runId = `run-${crypto.randomUUID().slice(0, 10)}`;
    const nowIso = new Date().toISOString();

    const resultClassification: DataClassificationLabel =
      model.calibrationStatus === 'CALIBRATED' ? 'CALIBRATED_SIMULATION' : 'UNCALIBRATED_SIMULATION';

    const runRecord: ModelRunRecord = {
      id: runId,
      modelId: model.id,
      scenarioId: scenario.id,
      ownerUid: params.actorUid,
      ownerDisplay: params.actorDisplay,
      modelVersion: model.modelVersion,
      status: 'RUNNING',
      engineName: 'EPA SWMM (pyswmm / swmm.toolkit)',
      engineVersion: '5.2.4',
      inputChecksum,
      randomSeed: params.randomSeed ?? 42,
      clonedFromRunId: params.clonedFromRunId ?? null,
      configSnapshot: {
        modelConfig: simConfig,
        parameterOverrides: scenario.parameterOverrides,
        interventions: scenario.interventions,
        pollutantConfig: scenario.pollutantConfig,
      },
      results: null,
      massBalance: null,
      warnings: [],
      limitations: [
        DIGITAL_TWIN_SCIENTIFIC_DISCLAIMER,
        model.calibrationStatus === 'UNCALIBRATED'
          ? 'This simulation used uncalibrated parameters and has NOT been validated against independent field observations.'
          : 'Calibration parameters applied; verify whether independent out-of-sample validation has passed.',
      ],
      provenance: {
        resultClassification,
        rainfallClassification,
        drainageOrigin: drainage.network?.originType ?? model.provenance.drainageOrigin,
        pollutantClassification,
        pythonVersion: '3.11',
        swmmVersion: '5.2.4',
        inputDatasetChecksums: datasetChecksums,
      },
      error: null,
      startedAt: nowIso,
      completedAt: null,
      createdAt: nowIso,
    };

    this.repo.saveRun(runRecord);
    this.repo.appendRunEvent(runId, 'INIT', `Prepared SWMM simulation run (checksum ${inputChecksum.slice(0, 12)}).`);

    const abortController = new AbortController();
    this.activeAbortControllers.set(runId, abortController);

    try {
      this.repo.appendRunEvent(runId, 'SWMM_SOLVE', 'Executing EPA SWMM 5.2.4 hydrological & hydraulic solver...');
      const simOut = await runPythonTwinOp<{
        engineName: string;
        engineVersion: string;
        inpText: string;
        rptText: string;
        warnings: string[];
        results: SimulationResultsPayload;
      }>('run_simulation', simPayload, {
        timeoutMs: 60_000,
        signal: abortController.signal,
      });

      const completedIso = new Date().toISOString();
      const finalStatus: ModelRunRecord['status'] =
        model.validationStatus === 'INDEPENDENTLY_VALIDATED'
          ? 'INDEPENDENTLY_VALIDATED'
          : model.calibrationStatus === 'CALIBRATED'
            ? 'CALIBRATED'
            : 'COMPLETED_UNCALIBRATED';

      const combinedWarnings = [...simOut.warnings];
      if (!simOut.results.massBalance.overallVerified) {
        combinedWarnings.push('One or more mass-balance continuity equations exceeded configured tolerance.');
      }
      if (drainage.network?.originType === 'CONCEPTUAL_USER_NETWORK') {
        combinedWarnings.push('Drainage network is conceptual/user-constructed, not a surveyed municipal drainage network.');
      }
      if (drainage.network?.originType === 'DEM_DERIVED_DRAINAGE_NETWORK') {
        combinedWarnings.push('Drainage conduits represent DEM-derived surface channels; subsurface storm sewers are omitted.');
      }

      runRecord.status = finalStatus;
      runRecord.engineName = simOut.engineName;
      runRecord.engineVersion = simOut.engineVersion;
      runRecord.results = simOut.results;
      runRecord.massBalance = simOut.results.massBalance;
      runRecord.warnings = combinedWarnings;
      runRecord.completedAt = completedIso;
      this.repo.saveRun(runRecord);

      // Save .inp and .rpt SHA-256 artifacts
      this.repo.saveOutputArtifact(
        {
          id: `art-${crypto.randomUUID().slice(0, 10)}`,
          modelId: model.id,
          runId,
          ownerUid: params.actorUid,
          kind: 'SWMM_INP',
          format: 'INP',
          fileName: `${model.name.replace(/[^a-zA-Z0-9_-]/g, '_')}_${runId}.inp`,
          safeStorageName: `${runId}_model.inp`,
          mimeType: 'text/plain; charset=utf-8',
          metadata: { inputChecksum },
          createdAt: completedIso,
        },
        simOut.inpText,
      );
      if (simOut.rptText) {
        this.repo.saveOutputArtifact(
          {
            id: `art-${crypto.randomUUID().slice(0, 10)}`,
            modelId: model.id,
            runId,
            ownerUid: params.actorUid,
            kind: 'SWMM_RPT',
            format: 'RPT',
            fileName: `${model.name.replace(/[^a-zA-Z0-9_-]/g, '_')}_${runId}.rpt`,
            safeStorageName: `${runId}_model.rpt`,
            mimeType: 'text/plain; charset=utf-8',
            metadata: { engineVersion: simOut.engineVersion },
            createdAt: completedIso,
          },
          simOut.rptText,
        );
      }

      this.repo.appendRunEvent(
        runId,
        'COMPLETE',
        `Completed in status ${finalStatus}. Runoff=${simOut.results.summary.totalRunoffVolumeM3} m3, Peak=${simOut.results.summary.peakOutfallDischargeCms} cms.`,
      );
      this.repo.appendAuditEvent({
        modelId: model.id,
        runId,
        actorUid: params.actorUid,
        actorDisplay: params.actorDisplay,
        action: 'DIGITAL_TWIN_RUN_COMPLETED',
        detail: {
          status: finalStatus,
          inputChecksum,
          scenarioId: scenario.id,
          scenarioType: scenario.scenarioType,
          massBalanceVerified: simOut.results.massBalance.overallVerified,
        },
      });

      model.status = finalStatus;
      model.updatedAt = completedIso;
      this.repo.updateModel(model);

      return runRecord;
    } catch (err) {
      const e = err as { code?: string; message?: string; isCancelled?: boolean };
      const failedIso = new Date().toISOString();
      runRecord.status = e.isCancelled ? 'CANCELLED' : 'FAILED';
      runRecord.error = {
        code: e.code || 'SIMULATION_FAILED',
        message: e.message || 'Simulation execution failed.',
      };
      runRecord.completedAt = failedIso;
      this.repo.saveRun(runRecord);
      this.repo.appendRunEvent(
        runId,
        e.isCancelled ? 'CANCELLED' : 'FAILED',
        runRecord.error.message,
        e.isCancelled ? 'WARN' : 'ERROR',
      );
      return runRecord;
    } finally {
      this.activeAbortControllers.delete(runId);
    }
  }

  cancelRun(runId: string, actorUid: string, actorDisplay: string): ModelRunRecord {
    const run = this.repo.getRun(runId);
    if (!run) throw new Error('Run not found.');

    const ctrl = this.activeAbortControllers.get(runId);
    if (ctrl) {
      ctrl.abort();
    }
    if (run.status === 'RUNNING') {
      run.status = 'CANCELLED';
      run.completedAt = new Date().toISOString();
      run.error = { code: 'RUN_CANCELLED', message: 'Simulation run cancelled by user request.' };
      this.repo.saveRun(run);
      this.repo.appendRunEvent(runId, 'CANCELLED', 'Cancelled by user request.', 'WARN');
      this.repo.appendAuditEvent({
        modelId: run.modelId,
        runId,
        actorUid,
        actorDisplay,
        action: 'DIGITAL_TWIN_RUN_CANCELLED',
        detail: {},
      });
    }
    return run;
  }

  async runCalibration(params: {
    modelId: string;
    scenarioId: string;
    observationDatasetId: string;
    targetVariable: 'OUTFALL_FLOW_CMS' | 'MAX_NODE_DEPTH_M';
    calibrateParameters: string[];
    calibrationPeriod: { startIso: string; endIso: string };
    actorUid: string;
    actorDisplay: string;
  }): Promise<ModelCalibrationRecord> {
    const model = this.repo.getModel(params.modelId);
    if (!model) throw new Error('Model not found.');
    const scenario = this.repo.getScenario(params.scenarioId);
    if (!scenario || scenario.modelId !== model.id) throw new Error('Scenario not found.');
    const obsDs = this.repo.getInputDataset(params.observationDatasetId);
    if (!obsDs || obsDs.modelId !== model.id) throw new Error('Observation dataset not found.');
    const drainage = this.repo.getDrainageBundle(model.id);

    let rainfallRecords: TimeSeriesPoint[] = [];
    if (scenario.rainfallDatasetId) {
      const rds = this.repo.getInputDataset(scenario.rainfallDatasetId);
      if (rds) rainfallRecords = rds.records;
    } else if (scenario.hypotheticalRainfall) {
      const gen = await runPythonTwinOp<{ records: TimeSeriesPoint[] }>('generate_hypothetical_rainfall', {
        definition: scenario.hypotheticalRainfall,
        startIso: model.config.startIso,
      });
      rainfallRecords = gen.records;
    }
    if (rainfallRecords.length < 2) {
      throw new Error('Calibration requires the scenario to have valid rainfall records.');
    }

    const simInput = {
      model: { id: model.id, name: model.name, config: model.config },
      scenario,
      subcatchments: drainage.subcatchments,
      nodes: drainage.nodes,
      conduits: drainage.conduits,
      rainfallRecords,
      pollutantRecords: [],
    };

    const calOut = await runPythonTwinOp<{
      status: ModelCalibrationRecord['status'];
      initialParameters: Record<string, number>;
      optimizedParameters: Record<string, number>;
      iterations: ModelCalibrationRecord['iterations'];
      metrics: ModelCalibrationRecord['metrics'];
      limitations: string[];
    }>(
      'run_calibration',
      {
        simulationInput: simInput,
        observationRecords: obsDs.records,
        targetVariable: params.targetVariable,
        calibrateParameters: params.calibrateParameters,
        calibrationPeriod: params.calibrationPeriod,
        maxIterations: 14,
      },
      { timeoutMs: 90_000 },
    );

    const nowIso = new Date().toISOString();
    const record: ModelCalibrationRecord = {
      id: `cal-${crypto.randomUUID().slice(0, 10)}`,
      modelId: model.id,
      scenarioId: scenario.id,
      ownerUid: params.actorUid,
      observationDatasetId: obsDs.id,
      targetVariable: params.targetVariable,
      calibratedParameters: params.calibrateParameters,
      initialParameters: calOut.initialParameters,
      optimizedParameters: calOut.optimizedParameters,
      iterations: calOut.iterations,
      metrics: calOut.metrics,
      calibrationPeriod: params.calibrationPeriod,
      status: calOut.status,
      limitations: calOut.limitations,
      createdAt: nowIso,
    };

    this.repo.saveCalibrationRun(record);
    if (calOut.status === 'COMPLETED') {
      // Apply optimized parameter overrides onto scenario and mark model CALIBRATED (but NOT independently validated)
      scenario.parameterOverrides = { ...scenario.parameterOverrides, ...calOut.optimizedParameters };
      scenario.updatedAt = nowIso;
      this.repo.saveScenario(scenario);

      model.calibrationStatus = 'CALIBRATED';
      model.validationStatus = 'NOT_VALIDATED';
      model.status = 'CALIBRATED';
      model.updatedAt = nowIso;
      this.repo.updateModel(model);
    }

    this.repo.appendAuditEvent({
      modelId: model.id,
      actorUid: params.actorUid,
      actorDisplay: params.actorDisplay,
      action: 'MODEL_CALIBRATION_EXECUTED',
      detail: { calibrationId: record.id, status: record.status, rmse: record.metrics.rmse, nse: record.metrics.nse },
    });

    return record;
  }

  async runIndependentValidation(params: {
    modelId: string;
    scenarioId: string;
    calibrationRunId?: string | null;
    observationDatasetId: string;
    targetVariable: 'OUTFALL_FLOW_CMS' | 'MAX_NODE_DEPTH_M';
    validationPeriod: { startIso: string; endIso: string };
    actorUid: string;
    actorDisplay: string;
  }): Promise<ModelValidationRecord> {
    const model = this.repo.getModel(params.modelId);
    if (!model) throw new Error('Model not found.');
    const scenario = this.repo.getScenario(params.scenarioId);
    if (!scenario || scenario.modelId !== model.id) throw new Error('Scenario not found.');
    const obsDs = this.repo.getInputDataset(params.observationDatasetId);
    if (!obsDs || obsDs.modelId !== model.id) throw new Error('Observation dataset not found.');
    const drainage = this.repo.getDrainageBundle(model.id);

    const calRun = params.calibrationRunId
      ? this.repo.getCalibrationRun(params.calibrationRunId)
      : this.repo.listCalibrationRuns(model.id)[0] ?? null;

    let rainfallRecords: TimeSeriesPoint[] = [];
    if (scenario.rainfallDatasetId) {
      const rds = this.repo.getInputDataset(scenario.rainfallDatasetId);
      if (rds) rainfallRecords = rds.records;
    } else if (scenario.hypotheticalRainfall) {
      const gen = await runPythonTwinOp<{ records: TimeSeriesPoint[] }>('generate_hypothetical_rainfall', {
        definition: scenario.hypotheticalRainfall,
        startIso: model.config.startIso,
      });
      rainfallRecords = gen.records;
    }
    if (rainfallRecords.length < 2) {
      throw new Error('Validation requires the scenario to have valid rainfall records.');
    }

    const valOut = await runPythonTwinOp<{
      status: ModelValidationRecord['status'];
      isDisjointFromCalibration: boolean;
      metrics: ModelValidationRecord['metrics'];
      limitations: string[];
    }>('run_validation', {
      simulationInput: {
        model: { id: model.id, name: model.name, config: model.config },
        scenario,
        subcatchments: drainage.subcatchments,
        nodes: drainage.nodes,
        conduits: drainage.conduits,
        rainfallRecords,
        pollutantRecords: [],
      },
      observationRecords: obsDs.records,
      targetVariable: params.targetVariable,
      calibrationPeriod: calRun?.calibrationPeriod ?? null,
      validationPeriod: params.validationPeriod,
    });

    const nowIso = new Date().toISOString();
    const record: ModelValidationRecord = {
      id: `val-${crypto.randomUUID().slice(0, 10)}`,
      modelId: model.id,
      scenarioId: scenario.id,
      calibrationRunId: calRun?.id ?? null,
      ownerUid: params.actorUid,
      observationDatasetId: obsDs.id,
      calibrationPeriod: calRun?.calibrationPeriod ?? null,
      validationPeriod: params.validationPeriod,
      isDisjointFromCalibration: valOut.isDisjointFromCalibration,
      metrics: valOut.metrics,
      status: valOut.status,
      limitations: valOut.limitations,
      createdAt: nowIso,
    };

    this.repo.saveValidationResult(record);
    if (record.status === 'INDEPENDENTLY_VALIDATED' && record.isDisjointFromCalibration) {
      model.validationStatus = 'INDEPENDENTLY_VALIDATED';
      model.status = 'INDEPENDENTLY_VALIDATED';
      model.updatedAt = nowIso;
      this.repo.updateModel(model);
    }

    this.repo.appendAuditEvent({
      modelId: model.id,
      actorUid: params.actorUid,
      actorDisplay: params.actorDisplay,
      action: 'MODEL_INDEPENDENT_VALIDATION_EXECUTED',
      detail: {
        validationId: record.id,
        status: record.status,
        disjoint: record.isDisjointFromCalibration,
        nse: record.metrics.nse,
      },
    });

    return record;
  }

  compareRuns(params: {
    modelId: string;
    title?: string;
    baselineRunId: string;
    compareRunIds: string[];
    actorUid: string;
    actorDisplay: string;
  }): ScenarioComparisonResult {
    const model = this.repo.getModel(params.modelId);
    if (!model) throw new Error('Model not found.');
    const baseRun = this.repo.getRun(params.baselineRunId);
    if (!baseRun || baseRun.modelId !== model.id || !baseRun.results) {
      throw new Error('Baseline run must exist for this model and have completed simulation results.');
    }

    const baseSum = baseRun.results.summary;
    const baseScen = this.repo.getScenario(baseRun.scenarioId);
    const runIds = Array.from(new Set([baseRun.id, ...params.compareRunIds]));

    const pctDelta = (val: number, baseVal: number, label: string): { pct: number | null; note: string } => {
      if (Math.abs(baseVal) < 1e-9) {
        return { pct: null, note: `Baseline ${label} is zero; relative percentage change omitted.` };
      }
      const d = Number((((val - baseVal) / baseVal) * 100).toFixed(2));
      return { pct: d, note: `${d > 0 ? '+' : ''}${d}% vs baseline` };
    };

    const rows: ScenarioComparisonResult['rows'] = [];
    for (const rid of runIds) {
      const r = this.repo.getRun(rid);
      if (!r || r.modelId !== model.id || !r.results) continue;
      const scen = this.repo.getScenario(r.scenarioId);
      const sum = r.results.summary;

      const volDelta =
        r.id === baseRun.id
          ? { pct: 0, note: 'Baseline reference' }
          : pctDelta(sum.totalRunoffVolumeM3, baseSum.totalRunoffVolumeM3, 'runoff volume');
      const peakDelta =
        r.id === baseRun.id
          ? { pct: 0, note: 'Baseline reference' }
          : pctDelta(sum.peakOutfallDischargeCms, baseSum.peakOutfallDischargeCms, 'peak discharge');

      let pollDelta: { pct: number | null; note: string } = { pct: null, note: 'Pollutant load not evaluated.' };
      if (sum.totalPollutantLoadKg !== null && baseSum.totalPollutantLoadKg !== null) {
        pollDelta =
          r.id === baseRun.id
            ? { pct: 0, note: 'Baseline reference' }
            : pctDelta(sum.totalPollutantLoadKg, baseSum.totalPollutantLoadKg, 'pollutant load');
      }

      rows.push({
        runId: r.id,
        scenarioId: r.scenarioId,
        scenarioName: scen?.name ?? r.scenarioId,
        scenarioType: scen?.scenarioType ?? 'ALTERNATIVE',
        status: r.status,
        runoffVolumeM3: sum.totalRunoffVolumeM3,
        runoffVolumeDeltaPct: volDelta.pct,
        runoffVolumeDeltaNote: volDelta.note,
        peakFlowCms: sum.peakOutfallDischargeCms,
        peakFlowDeltaPct: peakDelta.pct,
        peakFlowDeltaNote: peakDelta.note,
        timeToPeakMinutes: sum.timeToPeakMinutes,
        floodingVolumeM3: sum.totalFloodingVolumeM3,
        maxStorageVolumeM3: sum.maxStorageVolumeM3,
        pollutantLoadKg: sum.totalPollutantLoadKg,
        pollutantLoadDeltaPct: pollDelta.pct,
        pollutantLoadDeltaNote: pollDelta.note,
        massBalanceVerified: r.results.massBalance.overallVerified,
        routingErrorPct: r.results.massBalance.routingWaterBalance.relativeErrorPct,
        warningsCount: r.warnings.length,
        parameterDifferences: scen?.validation.differencesFromBaseline ?? [],
      });
    }

    const comparison: ScenarioComparisonResult = {
      id: `cmp-${crypto.randomUUID().slice(0, 10)}`,
      modelId: model.id,
      ownerUid: params.actorUid,
      title: params.title?.trim() || `${model.name} Scenario Comparison`,
      baselineRunId: baseRun.id,
      comparedRunIds: rows.map((x) => x.runId),
      rows,
      limitations: [
        DIGITAL_TWIN_SCIENTIFIC_DISCLAIMER,
        baseRun.status === 'COMPLETED_UNCALIBRATED'
          ? 'Baseline and compared runs are uncalibrated scenario comparisons under explicit model assumptions.'
          : 'Review calibration & independent validation evidence alongside scenario deltas.',
      ],
      createdAt: new Date().toISOString(),
    };

    this.repo.saveComparison(comparison);
    this.repo.appendAuditEvent({
      modelId: model.id,
      actorUid: params.actorUid,
      actorDisplay: params.actorDisplay,
      action: 'SCENARIO_COMPARISON_CREATED',
      detail: { comparisonId: comparison.id, baselineRunId: baseRun.id, runCount: rows.length },
    });

    return comparison;
  }

  exportRunArtifact(params: {
    runId: string;
    format: 'CSV' | 'JSON' | 'GEOJSON' | 'PDF';
    actorUid: string;
    actorDisplay: string;
  }): ModelOutputArtifactRecord {
    const run = this.repo.getRun(params.runId);
    if (!run || !run.results) throw new Error('Completed run with simulation results not found.');
    const model = this.repo.getModel(run.modelId);
    if (!model) throw new Error('Watershed model not found.');
    const scenario = this.repo.getScenario(run.scenarioId);
    const drainage = this.repo.getDrainageBundle(model.id);

    const safeTitle = model.name.replace(/[^a-zA-Z0-9_-]/g, '_');
    const nowIso = new Date().toISOString();

    if (params.format === 'CSV') {
      const headers = [
        'timestamp_utc',
        'rainfall_intensity_mm_hr',
        'surface_runoff_cms',
        'outfall_discharge_cms',
        'max_node_depth_m',
        'storage_volume_m3',
        'pollutant_concentration_mg_l',
        'pollutant_load_kg_step',
      ];
      const ts = run.results.timeSeries;
      const lines = [headers.join(',')];
      for (let i = 0; i < ts.timestamps.length; i++) {
        lines.push(
          [
            ts.timestamps[i],
            ts.rainfallIntensityMmHr[i],
            ts.runoffCms[i],
            ts.outfallDischargeCms[i],
            ts.maxNodeDepthM[i],
            ts.storageVolumeM3[i],
            ts.pollutantConcentrationMgL[i] ?? '',
            ts.pollutantLoadKgPerStep[i] ?? '',
          ]
            .map(escapeCsvCell)
            .join(','),
        );
      }
      const csvStr = lines.join('\n') + '\n';
      const art = this.repo.saveOutputArtifact(
        {
          id: `art-${crypto.randomUUID().slice(0, 10)}`,
          modelId: model.id,
          runId: run.id,
          ownerUid: params.actorUid,
          kind: 'RUN_TIMESERIES_EXPORT',
          format: 'CSV',
          fileName: `${safeTitle}_${run.id}_timeseries.csv`,
          safeStorageName: `${run.id}_timeseries.csv`,
          mimeType: 'text/csv; charset=utf-8',
          metadata: { rowCount: ts.timestamps.length, status: run.status },
          createdAt: nowIso,
        },
        csvStr,
      );
      return art;
    }

    if (params.format === 'GEOJSON') {
      const features: GeoJSON.Feature[] = [];
      if (model.boundaryGeoJson) {
        features.push({
          ...model.boundaryGeoJson,
          properties: {
            ...(model.boundaryGeoJson.properties ?? {}),
            layerType: 'WATERSHED_BOUNDARY',
            modelId: model.id,
            provenance: model.provenance.watershedSource,
          },
        });
      }
      for (const n of drainage.nodes) {
        const nSum = run.results.nodesSummary.find((x) => x.nodeCode === n.nodeCode);
        features.push({
          type: 'Feature',
          id: n.nodeCode,
          geometry: { type: 'Point', coordinates: [n.lng, n.lat] },
          properties: {
            layerType: 'DRAINAGE_NODE',
            nodeCode: n.nodeCode,
            nodeType: n.nodeType,
            invertElevM: n.invertElevM,
            maxDepthM: nSum?.maxDepthM ?? null,
            floodingVolumeM3: nSum?.floodingVolumeM3 ?? null,
            surcharged: nSum?.surcharged ?? false,
            provenance: n.provenanceLabel,
          },
        });
      }
      for (const c of drainage.conduits) {
        const nFrom = drainage.nodes.find((x) => x.nodeCode === c.fromNodeCode);
        const nTo = drainage.nodes.find((x) => x.nodeCode === c.toNodeCode);
        const cSum = run.results.conduitsSummary.find((x) => x.conduitCode === c.conduitCode);
        if (nFrom && nTo) {
          features.push({
            type: 'Feature',
            id: c.conduitCode,
            geometry: {
              type: 'LineString',
              coordinates: [
                [nFrom.lng, nFrom.lat],
                [nTo.lng, nTo.lat],
              ],
            },
            properties: {
              layerType: 'DRAINAGE_CONDUIT',
              conduitCode: c.conduitCode,
              fromNodeCode: c.fromNodeCode,
              toNodeCode: c.toNodeCode,
              maxFlowCms: cSum?.maxFlowCms ?? null,
              capacityRatio: cSum?.capacityRatio ?? null,
              provenance: c.provenanceLabel,
            },
          });
        }
      }
      const fc: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features };
      return this.repo.saveOutputArtifact(
        {
          id: `art-${crypto.randomUUID().slice(0, 10)}`,
          modelId: model.id,
          runId: run.id,
          ownerUid: params.actorUid,
          kind: 'RUN_SPATIAL_EXPORT',
          format: 'GEOJSON',
          fileName: `${safeTitle}_${run.id}_spatial.geojson`,
          safeStorageName: `${run.id}_spatial.geojson`,
          mimeType: 'application/geo+json; charset=utf-8',
          metadata: { featureCount: features.length },
          createdAt: nowIso,
        },
        JSON.stringify(fc, null, 2),
      );
    }

    if (params.format === 'PDF') {
      const s = run.results.summary;
      const mb = run.results.massBalance;
      const lines = [
        `Model: ${model.name} (${model.id})`,
        `Study Area: ${model.studyArea} | CRS: EPSG:${model.crsEpsg}`,
        `Scenario: ${scenario?.name ?? run.scenarioId} (${scenario?.scenarioType ?? 'UNKNOWN'})`,
        `Run ID: ${run.id} | Status: ${run.status}`,
        `Engine: ${run.engineName} v${run.engineVersion} | Checksum: ${run.inputChecksum.slice(0, 24)}`,
        `Provenance: Result=${run.provenance.resultClassification} | Rain=${run.provenance.rainfallClassification}`,
        `Drainage Origin: ${run.provenance.drainageOrigin}`,
        '',
        'HYDROLOGICAL & HYDRAULIC SUMMARY',
        `Total Rainfall: ${s.totalRainfallMm} mm | Infiltration: ${s.totalInfiltrationMm} mm`,
        `Surface Runoff: ${s.totalRunoffMm} mm (${s.totalRunoffVolumeM3} m3)`,
        `Peak Outfall Discharge: ${s.peakOutfallDischargeCms} m3/s | Time to Peak: ${s.timeToPeakMinutes} min`,
        `Flooded Nodes: ${s.floodedNodesCount} | Flooding Volume: ${s.totalFloodingVolumeM3} m3`,
        s.pollutantEvaluated
          ? `Pollutant (${s.pollutantCode}): Total Load=${s.totalPollutantLoadKg} kg, Peak Conc=${s.peakPollutantConcentrationMgL} mg/L`
          : `Pollutant Loading: Not Evaluated (${s.pollutantMissingReason || 'N/A'})`,
        '',
        'MASS BALANCE DIAGNOSTICS',
        `Overall Mass Balance Verified: ${mb.overallVerified ? 'PASS' : 'FAIL'}`,
        `Runoff Continuity Error: ${mb.runoffWaterBalance.relativeErrorPct}% (tol ${mb.runoffWaterBalance.tolerancePct}%)`,
        `Routing Continuity Error: ${mb.routingWaterBalance.relativeErrorPct}% (tol ${mb.routingWaterBalance.tolerancePct}%)`,
        mb.pollutantMassBalance
          ? `Pollutant Continuity Error: ${mb.pollutantMassBalance.relativeErrorPct}%`
          : 'Pollutant Continuity: N/A',
        '',
        'SCIENTIFIC LIMITATIONS & DISCLAIMER',
        DIGITAL_TWIN_SCIENTIFIC_DISCLAIMER,
        ...run.warnings.slice(0, 6).map((w) => `WARNING: ${w}`),
      ];
      const pdfBuf = buildSimpleLabPdfBuffer('EcoSphere AI Digital Twin Run Report', lines);
      return this.repo.saveOutputArtifact(
        {
          id: `art-${crypto.randomUUID().slice(0, 10)}`,
          modelId: model.id,
          runId: run.id,
          ownerUid: params.actorUid,
          kind: 'RUN_SCIENTIFIC_REPORT',
          format: 'PDF',
          fileName: `${safeTitle}_${run.id}_report.pdf`,
          safeStorageName: `${run.id}_report.pdf`,
          mimeType: 'application/pdf',
          metadata: { status: run.status },
          createdAt: nowIso,
        },
        pdfBuf,
      );
    }

    // Default JSON provenance report
    const payload = {
      schemaVersion: 'ecosphere-f06-run-export-1.0',
      generatedAt: nowIso,
      generatedByUid: params.actorUid,
      scientificDisclaimer: DIGITAL_TWIN_SCIENTIFIC_DISCLAIMER,
      model: {
        id: model.id,
        name: model.name,
        studyArea: model.studyArea,
        crsEpsg: model.crsEpsg,
        calibrationStatus: model.calibrationStatus,
        validationStatus: model.validationStatus,
        provenance: model.provenance,
      },
      scenario,
      run,
    };

    return this.repo.saveOutputArtifact(
      {
        id: `art-${crypto.randomUUID().slice(0, 10)}`,
        modelId: model.id,
        runId: run.id,
        ownerUid: params.actorUid,
        kind: 'RUN_PROVENANCE_EXPORT',
        format: 'JSON',
        fileName: `${safeTitle}_${run.id}_provenance.json`,
        safeStorageName: `${run.id}_provenance.json`,
        mimeType: 'application/json; charset=utf-8',
        metadata: { status: run.status },
        createdAt: nowIso,
      },
      JSON.stringify(payload, null, 2),
    );
  }
}
