import React, { useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Copy,
  Download,
  FileText,
  GitBranch,
  GitCompare,
  Play,
  Plus,
  ShieldAlert,
  Square,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  Alert,
  Badge,
  Button,
  Checkbox,
  EmptyState,
  Panel,
  Select,
  TextArea,
  TextField,
  useToast,
} from '../../components/ui';
import type {
  DataClassificationLabel,
  DrainageConduitInput,
  DrainageNodeInput,
  DrainageOriginType,
  DrainageValidationResult,
  InterventionDefinition,
  ModelInputDatasetRecord,
  ModelRunRecord,
  ModelScenarioRecord,
  PollutantScenarioConfig,
  ScenarioComparisonResult,
  ScenarioType,
  SubcatchmentInput,
  WatershedModelRecord,
} from '../../server/digitalTwin/digitalTwinTypes';
import type {
  DrainageNetworkBundle,
  ModelOutputArtifactRecord,
  ModelRunEventRecord,
} from '../../server/digitalTwin/digitalTwinRepository';
import {
  cancelDigitalTwinRun,
  cloneModelScenario,
  compareScenarioRuns,
  downloadAuthenticatedModelArtifact,
  exportDigitalTwinRun,
  getDigitalTwinRunDetail,
  importObservationsOrPollutant,
  importRainfallCsvOrSeries,
  linkF04WatershedToModel,
  runDigitalTwinSimulation,
  saveModelDrainage,
  saveModelScenario,
  type DigitalTwinDependenciesResponse,
} from './digitalTwinService';
import { statusBadgeTone } from './DigitalTwinDashboardPanel';

interface Props {
  model: WatershedModelRecord | null;
  drainage: DrainageNetworkBundle | null;
  datasets: ModelInputDatasetRecord[];
  scenarios: ModelScenarioRecord[];
  runs: ModelRunRecord[];
  comparisons: ScenarioComparisonResult[];
  artifacts: ModelOutputArtifactRecord[];
  depsData: DigitalTwinDependenciesResponse | null;
  activeScenarioId: string | null;
  activeRunId: string | null;
  isVerifiedCloud: boolean;
  onSelectScenario: (scenarioId: string) => void;
  onSelectRun: (runId: string) => void;
  onRefreshModel: () => Promise<void>;
}

const DEFAULT_RAIN_CSV = `timestamp,intensity_mm_hr
2026-06-10T00:00:00Z,8.0
2026-06-10T00:15:00Z,22.0
2026-06-10T00:30:00Z,52.0
2026-06-10T00:45:00Z,74.0
2026-06-10T01:00:00Z,56.0
2026-06-10T01:15:00Z,31.0
2026-06-10T01:30:00Z,15.0
2026-06-10T01:45:00Z,7.0
2026-06-10T02:00:00Z,3.0`;

const DEFAULT_POLLUTANT_CSV = `timestamp,concentration_mg_l
2026-06-10T00:00:00Z,85
2026-06-10T00:30:00Z,145
2026-06-10T01:00:00Z,125
2026-06-10T01:30:00Z,95
2026-06-10T02:00:00Z,70`;

const HydrographHyetographChart: React.FC<{ run: ModelRunRecord }> = ({ run }) => {
  const results = run.results;
  if (!results || results.timeSeries.timestamps.length === 0) {
    return (
      <EmptyState
        title="No time-series points recorded"
        reason="This simulation did not produce hydrograph or hyetograph intervals."
      />
    );
  }

  const { timestamps, rainfallIntensityMmHr, runoffCms, outfallDischargeCms, pollutantLoadKgPerStep } =
    results.timeSeries;
  const n = timestamps.length;
  const width = 760;
  const height = 290;
  const padL = 56;
  const padR = 56;
  const padT = 32;
  const padB = 42;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const maxRain = Math.max(10, ...rainfallIntensityMmHr);
  const maxFlow = Math.max(0.05, ...runoffCms, ...outfallDischargeCms);

  const xFor = (i: number) => (n <= 1 ? padL + plotW / 2 : padL + (i / (n - 1)) * plotW);
  const yFlowFor = (v: number) => padT + plotH - (Math.max(0, v) / maxFlow) * (plotH * 0.68);
  const yRainBarH = (v: number) => (Math.max(0, v) / maxRain) * (plotH * 0.28);

  const runoffPath = runoffCms
    .map((v, i) => `${i === 0 ? 'M' : 'L'} ${xFor(i).toFixed(1)} ${yFlowFor(v).toFixed(1)}`)
    .join(' ');
  const outfallPath = outfallDischargeCms
    .map((v, i) => `${i === 0 ? 'M' : 'L'} ${xFor(i).toFixed(1)} ${yFlowFor(v).toFixed(1)}`)
    .join(' ');

  const barW = Math.max(4, Math.min(18, plotW / Math.max(4, n) - 2));
  const hasPollutant = pollutantLoadKgPerStep.some((v) => typeof v === 'number');
  const maxLoad = hasPollutant
    ? Math.max(0.1, ...pollutantLoadKgPerStep.map((v) => (typeof v === 'number' ? v : 0)))
    : 1;

  const firstTs = timestamps[0]?.slice(11, 16) || '00:00';
  const midTs = timestamps[Math.floor(n / 2)]?.slice(11, 16) || '';
  const lastTs = timestamps[n - 1]?.slice(11, 16) || '';

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h4 className="text-sm font-semibold text-slate-900">
            Simulated Hyetograph &amp; Catchment Hydrograph
          </h4>
          <p className="text-xs text-slate-600">
            Top inverted bars: Rainfall Intensity (mm/hr) · Solid curves: Surface Runoff &amp; Outfall Discharge (m³/s)
          </p>
        </div>
        <Badge
          text={run.provenance.resultClassification}
          tone={run.provenance.resultClassification === 'CALIBRATED_SIMULATION' ? 'info' : 'warning'}
        />
      </div>

      <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white p-2">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="h-[260px] w-full min-w-[540px]"
          role="img"
          aria-label="Rainfall hyetograph and simulated runoff hydrograph"
        >
          {/* Grid lines */}
          {[0, 0.25, 0.5, 0.75, 1].map((frac) => {
            const y = padT + plotH - frac * (plotH * 0.68);
            const flowTick = (frac * maxFlow).toFixed(2);
            return (
              <g key={frac}>
                <line x1={padL} x2={width - padR} y1={y} y2={y} stroke="#e2e8f0" strokeDasharray="3 3" />
                <text x={padL - 8} y={y + 4} textAnchor="end" fontSize="10" fill="#475569">
                  {flowTick}
                </text>
              </g>
            );
          })}

          {/* Inverted Rainfall Bars */}
          {rainfallIntensityMmHr.map((r, i) => {
            const bh = yRainBarH(r);
            return (
              <rect
                key={`rain-${i}`}
                x={xFor(i) - barW / 2}
                y={padT}
                width={barW}
                height={bh}
                fill="#0284c7"
                opacity={0.45}
                rx={1}
              >
                <title>{`${timestamps[i]}: ${r} mm/hr`}</title>
              </rect>
            );
          })}

          {/* Flow Curves */}
          <path d={runoffPath} fill="none" stroke="#0d9488" strokeWidth="2.2" strokeDasharray="5 3" />
          <path d={outfallPath} fill="none" stroke="#1d4ed8" strokeWidth="2.8" />

          {/* Axis Labels */}
          <text x={14} y={padT + plotH * 0.65} fontSize="10" fill="#334155" transform={`rotate(-90 14 ${padT + plotH * 0.65})`}>
            Flow (m³/s)
          </text>
          <text x={width - 14} y={padT + 42} fontSize="10" fill="#0369a1" transform={`rotate(-90 ${width - 14} ${padT + 42})`}>
            Rain (mm/hr)
          </text>
          <text x={width - padR + 8} y={padT + 10} fontSize="10" fill="#0369a1">
            0
          </text>
          <text x={width - padR + 8} y={padT + plotH * 0.28 + 4} fontSize="10" fill="#0369a1">
            {maxRain.toFixed(0)}
          </text>

          {/* Baseline & Time Ticks */}
          <line x1={padL} x2={width - padR} y1={padT + plotH} y2={padT + plotH} stroke="#94a3b8" />
          <text x={padL} y={height - 14} textAnchor="start" fontSize="10" fill="#475569">
            {firstTs} UTC
          </text>
          {midTs && (
            <text x={padL + plotW / 2} y={height - 14} textAnchor="middle" fontSize="10" fill="#475569">
              {midTs} UTC
            </text>
          )}
          <text x={width - padR} y={height - 14} textAnchor="end" fontSize="10" fill="#475569">
            {lastTs} UTC
          </text>
        </svg>

        <div className="mt-2 flex flex-wrap items-center gap-5 px-3 pb-1 text-xs text-slate-700">
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-2.5 w-3 bg-sky-600/60" /> Rainfall Intensity (mm/hr)
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-0.5 w-4 border-t-2 border-dashed border-teal-600" /> Catchment Runoff (m³/s)
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-0.5 w-4 bg-blue-700" /> Outfall Discharge (m³/s)
          </span>
        </div>
      </div>

      {hasPollutant && (
        <div className="rounded-lg border border-slate-200 bg-white p-3">
          <div className="mb-2 flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-900">
              Pollutant Loading Time Series ({results.summary.pollutantCode} — kg per interval)
            </span>
            <Badge text={run.provenance.pollutantClassification} tone="warning" size="sm" />
          </div>
          <svg viewBox="0 0 760 120" className="h-[110px] w-full" role="img" aria-label="Pollutant load per step">
            {pollutantLoadKgPerStep.map((val, idx) => {
              const v = typeof val === 'number' ? val : 0;
              const bh = (v / maxLoad) * 80;
              return (
                <rect
                  key={`pl-${idx}`}
                  x={xFor(idx) - barW / 2}
                  y={96 - bh}
                  width={barW}
                  height={bh}
                  fill="#b45309"
                  opacity={0.78}
                  rx={1}
                >
                  <title>{`${timestamps[idx]}: ${v.toFixed(3)} kg`}</title>
                </rect>
              );
            })}
            <line x1={padL} x2={width - padR} y1={96} y2={96} stroke="#94a3b8" />
            <text x={padL - 8} y={24} textAnchor="end" fontSize="10" fill="#475569">
              {maxLoad.toFixed(1)} kg
            </text>
            <text x={padL - 8} y={96} textAnchor="end" fontSize="10" fill="#475569">
              0 kg
            </text>
          </svg>
        </div>
      )}
    </div>
  );
};

export const ScenarioAndRunWorkspace: React.FC<Props> = ({
  model,
  drainage,
  datasets,
  scenarios,
  runs,
  comparisons,
  artifacts,
  depsData,
  activeScenarioId,
  activeRunId,
  isVerifiedCloud,
  onSelectScenario,
  onSelectRun,
  onRefreshModel,
}) => {
  const { pushToast } = useToast();
  const [subTab, setSubTab] = useState<'scenarios' | 'drainage' | 'inputs' | 'compare' | 'exports'>('scenarios');

  // Scenario editor state
  const currentScenario = useMemo(
    () => scenarios.find((s) => s.id === activeScenarioId) ?? scenarios[0] ?? null,
    [scenarios, activeScenarioId],
  );
  const currentRun = useMemo(
    () => runs.find((r) => r.id === activeRunId) ?? runs[0] ?? null,
    [runs, activeRunId],
  );

  const [newScenName, setNewScenName] = useState('Alternative Urbanization (+15% Rain, +6 CN)');
  const [newScenType, setNewScenType] = useState<ScenarioType>('ALTERNATIVE');
  const [rainDatasetChoice, setRainDatasetChoice] = useState<string>('');
  const [rainMult, setRainMult] = useState('1.15');
  const [cnDelta, setCnDelta] = useState('6');
  const [impDelta, setImpDelta] = useState('10');
  const [roughMult, setRoughMult] = useState('1.0');
  const [useDetention, setUseDetention] = useState(false);
  const [detentionStorageM3, setDetentionStorageM3] = useState('8500');
  const [useImpervReduction, setUseImpervReduction] = useState(false);
  const [impervReductionPct, setImpervReductionPct] = useState('25');
  const [usePollutant, setUsePollutant] = useState(true);
  const [pollutantCode, setPollutantCode] = useState<'TSS' | 'BOD' | 'COD' | 'TN' | 'TP'>('TSS');
  const [pollutantEmc, setPollutantEmc] = useState('120');
  const [pollutantSourceId, setPollutantSourceId] = useState('');
  const [scenarioSaving, setScenarioSaving] = useState(false);

  // Simulation run controls
  const [runningSim, setRunningSim] = useState(false);
  const [runLogs, setRunLogs] = useState<ModelRunEventRecord[]>([]);
  const [loadingLogs, setLoadingLogs] = useState(false);

  // Drainage editor controls
  const [drainageJson, setDrainageJson] = useState('');
  const [drainageOrigin, setDrainageOrigin] = useState<DrainageOriginType>(
    drainage?.network?.originType ?? model?.provenance.drainageOrigin ?? 'CONCEPTUAL_USER_NETWORK',
  );
  const [drainageValResult, setDrainageValResult] = useState<DrainageValidationResult | null>(
    model?.validationSummary.drainage ?? null,
  );
  const [savingDrainage, setSavingDrainage] = useState(false);
  const [f04DeriveId, setF04DeriveId] = useState('');

  // Inputs importer controls
  const [rainCsvName, setRainCsvName] = useState('Observed/Test Monsoon Storm Series');
  const [rainCsvOrigin, setRainCsvOrigin] = useState<DataClassificationLabel>('SYNTHETIC_TEST_DATA');
  const [rainCsvUnit, setRainCsvUnit] = useState('mm/hr');
  const [rainAllowInterp, setRainAllowInterp] = useState(false);
  const [rainCsvText, setRainCsvText] = useState(DEFAULT_RAIN_CSV);
  const [importingRain, setImportingRain] = useState(false);

  const [pollCsvName, setPollCsvName] = useState('TSS Concentration Series');
  const [pollCsvParam, setPollCsvParam] = useState('TSS');
  const [pollCsvUnit, setPollCsvUnit] = useState('mg/L');
  const [pollCsvText, setPollCsvText] = useState(DEFAULT_POLLUTANT_CSV);
  const [importingPoll, setImportingPoll] = useState(false);

  // Comparison controls
  const [baselineCompareRunId, setBaselineCompareRunId] = useState('');
  const [compareRunIds, setCompareRunIds] = useState<string[]>([]);
  const [comparing, setComparing] = useState(false);

  if (!model || !drainage) {
    return (
      <Panel title="Scenarios & Simulation Workspace">
        <EmptyState
          title="No active watershed model selected"
          reason="Select an existing watershed model in Overview or create one in Model Wizard to run simulations, inspect hydrographs, and compare interventions."
        />
      </Panel>
    );
  }

  const rainfallDatasets = datasets.filter((d) => d.kind === 'RAINFALL');
  const pollutantDatasets = datasets.filter(
    (d) => d.kind === 'POLLUTANT_CONCENTRATION' || d.kind === 'F05_WATER_QUALITY_IMPORT',
  );
  const completedRuns = runs.filter(
    (r) =>
      r.status === 'COMPLETED_UNCALIBRATED' ||
      r.status === 'CALIBRATED' ||
      r.status === 'INDEPENDENTLY_VALIDATED',
  );

  const handleCreateScenario = async () => {
    if (!isVerifiedCloud) return;
    setScenarioSaving(true);
    try {
      const interventions: InterventionDefinition[] = [];
      if (useDetention) {
        const targetNode =
          drainage.nodes.find((n) => n.nodeType === 'STORAGE')?.nodeCode ||
          drainage.nodes[0]?.nodeCode ||
          'J1';
        interventions.push({
          id: `iv-det-${Date.now()}`,
          interventionType: 'DETENTION_STORAGE',
          label: `Detention Basin (${detentionStorageM3} m3)`,
          targetId: targetNode,
          isSimulatedIntervention: true,
          isPhysicallyImplemented: false,
          parameters: {
            storageAreaM2: Math.max(400, Math.round((Number(detentionStorageM3) || 8500) / 3.0)),
            depthM: 3.0,
          },
          assumptions: 'Modeled rectangular urban stormwater detention storage.',
          expectedMechanism: 'Attenuates peak hydrograph discharge via temporary volume detention.',
          limitations: 'Does not account for groundwater seepage or sediment clogging unless calibrated.',
        });
      }
      if (useImpervReduction) {
        interventions.push({
          id: `iv-imp-${Date.now()}`,
          interventionType: 'IMPERVIOUS_REDUCTION',
          label: `Green Infrastructure Impervious Reduction (-${impervReductionPct}%)`,
          targetId: 'ALL_SUBCATCHMENTS',
          isSimulatedIntervention: true,
          isPhysicallyImplemented: false,
          parameters: { reductionPctPoints: Number(impervReductionPct) || 20 },
          assumptions: 'Low-impact permeable surfaces and vegetative cover retrofit.',
          expectedMechanism: 'Increases infiltration and lowers direct impervious surface runoff.',
          limitations: 'Assumes soil infiltration capacity remains unsealed over storm duration.',
        });
      }

      const pollutantConfig: PollutantScenarioConfig | null = usePollutant
        ? {
            pollutantCode,
            pollutantName: pollutantCode,
            concentrationDatasetId: pollutantSourceId || null,
            concentrationSource: pollutantSourceId ? 'USER_PROVIDED_DATA' : 'ASSUMED_MODEL_PARAMETER',
            assumedEmcMgL: pollutantSourceId ? null : Number(pollutantEmc) || null,
            firstOrderDecayPerDay: 0.1,
            useSwmmQualityRouting: true,
          }
        : null;

      const baseRainDsId =
        rainDatasetChoice || currentScenario?.rainfallDatasetId || rainfallDatasets[0]?.id || null;
      const baseHypRain =
        !baseRainDsId && currentScenario?.hypotheticalRainfall
          ? currentScenario.hypotheticalRainfall
          : null;

      const res = await saveModelScenario(model.id, {
        name: newScenName.trim(),
        scenarioType: newScenType,
        parentScenarioId: currentScenario?.id ?? null,
        description: `${newScenType} scenario with rain x${rainMult}, CN ${cnDelta}, Imp ${impDelta}%`,
        rainfallDatasetId: baseRainDsId,
        pollutantDatasetId: pollutantSourceId || null,
        hypotheticalRainfall: baseHypRain,
        parameterOverrides: {
          rainfallMultiplier: Number(rainMult) || 1.0,
          curveNumberDelta: Number(cnDelta) || 0,
          imperviousPctDelta: Number(impDelta) || 0,
          conduitRoughnessMultiplier: Number(roughMult) || 1.0,
        },
        interventions,
        pollutantConfig,
      });

      if (!res.ok || !res.data?.scenario) {
        throw new Error(res.error?.message || 'Unable to save scenario.');
      }
      onSelectScenario(res.data.scenario.id);
      await onRefreshModel();
      pushToast({ tone: 'success', message: `Saved scenario "${res.data.scenario.name}".` });
    } catch (err) {
      pushToast({ tone: 'error', message: err instanceof Error ? err.message : 'Scenario save failed.' });
    } finally {
      setScenarioSaving(false);
    }
  };

  const handleCloneScenario = async (scen: ModelScenarioRecord) => {
    const res = await cloneModelScenario(model.id, scen.id, `${scen.name} (Clone)`);
    if (res.ok && res.data?.scenario) {
      onSelectScenario(res.data.scenario.id);
      await onRefreshModel();
      pushToast({ tone: 'info', message: `Cloned "${scen.name}".` });
    } else {
      pushToast({ tone: 'error', message: res.error?.message || 'Unable to clone scenario.' });
    }
  };

  const handleRunSimulation = async (scenarioId: string) => {
    setRunningSim(true);
    try {
      const res = await runDigitalTwinSimulation({ modelId: model.id, scenarioId });
      if (res.data?.run) {
        onSelectRun(res.data.run.id);
        await handleLoadRunLogs(res.data.run.id);
      }
      await onRefreshModel();
      if (!res.ok || res.data?.run?.status === 'FAILED') {
        pushToast({
          tone: 'error',
          message: res.data?.run?.error?.message || res.error?.message || 'Simulation refused/failed.',
        });
      } else {
        pushToast({
          tone: 'success',
          message: `SWMM simulation ${res.data?.run.id} completed (${res.data?.run.status}).`,
        });
      }
    } finally {
      setRunningSim(false);
    }
  };

  const handleCancelRun = async (runId: string) => {
    const res = await cancelDigitalTwinRun(runId);
    if (res.ok) {
      await onRefreshModel();
      pushToast({ tone: 'info', message: `Cancellation requested for ${runId}.` });
    }
  };

  const handleLoadRunLogs = async (runId: string) => {
    setLoadingLogs(true);
    const res = await getDigitalTwinRunDetail(runId);
    if (res.ok && res.data) {
      setRunLogs(res.data.events);
    }
    setLoadingLogs(false);
  };

  const handleImportRainfall = async () => {
    setImportingRain(true);
    try {
      const res = await importRainfallCsvOrSeries(model.id, {
        name: rainCsvName.trim(),
        dataOriginLabel: rainCsvOrigin,
        sourceDescription: 'CSV uploaded in Digital Twin workspace',
        unit: rainCsvUnit,
        allowInterpolation: rainAllowInterp,
        csvText: rainCsvText,
      });
      if (!res.ok || !res.data?.dataset) {
        throw new Error(res.error?.message || 'Rainfall import rejected.');
      }
      await onRefreshModel();
      pushToast({
        tone: 'success',
        message: `Rainfall "${res.data.dataset.name}" imported (${res.data.dataset.completenessPct}% completeness).`,
      });
    } catch (err) {
      pushToast({ tone: 'error', message: err instanceof Error ? err.message : 'Rainfall import failed.' });
    } finally {
      setImportingRain(false);
    }
  };

  const handleImportPollutant = async () => {
    setImportingPoll(true);
    try {
      const res = await importObservationsOrPollutant(model.id, {
        kind: 'POLLUTANT_CONCENTRATION',
        name: pollCsvName.trim(),
        dataOriginLabel: 'USER_PROVIDED_DATA',
        sourceDescription: 'Pollutant CSV uploaded in Digital Twin workspace',
        parameterCode: pollCsvParam,
        unit: pollCsvUnit,
        csvText: pollCsvText,
      });
      if (!res.ok || !res.data?.dataset) {
        throw new Error(res.error?.message || 'Pollutant import rejected.');
      }
      await onRefreshModel();
      pushToast({ tone: 'success', message: `Imported ${res.data.dataset.name}.` });
    } catch (err) {
      pushToast({ tone: 'error', message: err instanceof Error ? err.message : 'Pollutant import failed.' });
    } finally {
      setImportingPoll(false);
    }
  };

  const handleSaveDrainageFromJson = async () => {
    setSavingDrainage(true);
    try {
      const parsed = drainageJson.trim()
        ? (JSON.parse(drainageJson) as {
            nodes?: DrainageNodeInput[];
            conduits?: DrainageConduitInput[];
            subcatchments?: SubcatchmentInput[];
          })
        : {
            nodes: drainage.nodes,
            conduits: drainage.conduits,
            subcatchments: drainage.subcatchments,
          };
      const res = await saveModelDrainage(model.id, {
        originType: drainageOrigin,
        name: `${model.name} Network`,
        nodes: parsed.nodes || drainage.nodes,
        conduits: parsed.conduits || drainage.conduits,
        subcatchments: parsed.subcatchments || drainage.subcatchments,
      });
      if (res.data?.validation) {
        setDrainageValResult(res.data.validation);
      }
      await onRefreshModel();
      if (!res.ok) {
        pushToast({ tone: 'error', message: res.error?.message || 'Drainage topology has errors.' });
      } else {
        pushToast({ tone: 'success', message: 'Drainage network saved and topology validated.' });
      }
    } catch (err) {
      pushToast({ tone: 'error', message: err instanceof Error ? err.message : 'Invalid drainage JSON.' });
    } finally {
      setSavingDrainage(false);
    }
  };

  const handleDeriveF04 = async () => {
    if (!f04DeriveId) return;
    setSavingDrainage(true);
    try {
      const res = await linkF04WatershedToModel(model.id, f04DeriveId);
      if (!res.ok) throw new Error(res.error?.message || 'Watershed drainage derivation failed.');
      await onRefreshModel();
      pushToast({ tone: 'success', message: 'Derived open-channel drainage from linked watershed.' });
    } catch (err) {
      pushToast({ tone: 'error', message: err instanceof Error ? err.message : 'Watershed drainage derivation failed.' });
    } finally {
      setSavingDrainage(false);
    }
  };

  const handleCompareRuns = async () => {
    const baseId = baselineCompareRunId || completedRuns[0]?.id;
    const targets = compareRunIds.filter((id) => id !== baseId);
    if (!baseId || targets.length === 0) {
      pushToast({ tone: 'warning', message: 'Select a baseline run and at least one comparison run.' });
      return;
    }
    setComparing(true);
    try {
      const res = await compareScenarioRuns({
        modelId: model.id,
        title: `${model.name} Scenario Comparison`,
        baselineRunId: baseId,
        compareRunIds: targets,
      });
      if (!res.ok) throw new Error(res.error?.message || 'Comparison failed.');
      await onRefreshModel();
      pushToast({ tone: 'success', message: 'Scenario comparison saved with mass-balance & delta % audit.' });
    } catch (err) {
      pushToast({ tone: 'error', message: err instanceof Error ? err.message : 'Comparison failed.' });
    } finally {
      setComparing(false);
    }
  };

  const handleGenerateExport = async (format: 'CSV' | 'JSON' | 'GEOJSON' | 'PDF') => {
    if (!currentRun) return;
    const res = await exportDigitalTwinRun(currentRun.id, format);
    if (res.ok && res.data?.artifact) {
      await onRefreshModel();
      await downloadAuthenticatedModelArtifact(res.data.artifact);
      pushToast({ tone: 'success', message: `Exported ${format} (${res.data.artifact.sha256.slice(0, 12)}...).` });
    } else {
      pushToast({ tone: 'error', message: res.error?.message || `Failed to export ${format}.` });
    }
  };

  return (
    <div className="space-y-5">
      {/* Sub-navigation bar */}
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 pb-3">
        {(
          [
            { id: 'scenarios', label: 'Scenarios & Simulator', icon: Activity },
            { id: 'drainage', label: 'Drainage Network & Topology', icon: GitBranch },
            { id: 'inputs', label: 'Rainfall & Pollutant Inputs', icon: Upload },
            { id: 'compare', label: 'Side-by-Side Comparison', icon: GitCompare },
            { id: 'exports', label: 'Exports & Checksums', icon: Download },
          ] as const
        ).map((item) => {
          const Icon = item.icon;
          const active = subTab === item.id;
          return (
            <Button
              key={item.id}
              size="sm"
              variant={active ? 'primary' : 'secondary'}
              leadingIcon={<Icon className="h-3.5 w-3.5" />}
              onClick={() => setSubTab(item.id)}
            >
              {item.label}
            </Button>
          );
        })}
      </div>

      {/* SUBTAB 1: SCENARIOS & SIMULATOR */}
      {subTab === 'scenarios' && (
        <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
          {/* Left: Scenario list + Quick Scenario / Intervention Builder */}
          <div className="space-y-4 xl:col-span-5">
            <Panel title="Configured Scenarios">
              <div className="space-y-3">
                {scenarios.map((sc) => {
                  const selected = sc.id === currentScenario?.id;
                  return (
                    <div
                      key={sc.id}
                      className={`rounded-lg border p-3 ${
                        selected ? 'border-cyan-600 bg-cyan-50/40' : 'border-slate-200 bg-white'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-sm font-semibold text-slate-900">{sc.name}</span>
                            <Badge
                              text={sc.scenarioType}
                              tone={
                                sc.scenarioType === 'BASELINE'
                                  ? 'neutral'
                                  : sc.scenarioType === 'INTERVENTION'
                                    ? 'success'
                                    : 'warning'
                              }
                              size="sm"
                            />
                          </div>
                          <p className="mt-1 text-xs text-slate-600">{sc.description}</p>
                          <p className="mt-1 font-mono text-[11px] text-slate-500">
                            {sc.interventions.length} intervention(s) ·{' '}
                            {sc.pollutantConfig ? `${sc.pollutantConfig.pollutantCode} enabled` : 'Hydrology only'}
                          </p>
                        </div>
                      </div>
                      <div className="mt-3 flex flex-wrap gap-2">
                        <Button
                          size="sm"
                          variant={selected ? 'primary' : 'secondary'}
                          onClick={() => onSelectScenario(sc.id)}
                        >
                          {selected ? 'Selected' : 'Select'}
                        </Button>
                        <Button
                          size="sm"
                          variant="primary"
                          isLoading={runningSim && selected}
                          disabled={!isVerifiedCloud || runningSim}
                          leadingIcon={<Play className="h-3.5 w-3.5" />}
                          onClick={() => void handleRunSimulation(sc.id)}
                        >
                          Run SWMM
                        </Button>
                        <Button
                          size="sm"
                          variant="tertiary"
                          disabled={!isVerifiedCloud}
                          leadingIcon={<Copy className="h-3.5 w-3.5" />}
                          onClick={() => void handleCloneScenario(sc)}
                        >
                          Clone
                        </Button>
                      </div>
                      {sc.validation.differencesFromBaseline.length > 0 && (
                        <div className="mt-2 rounded bg-slate-100 px-2.5 py-1.5 text-[11px] text-slate-700">
                          <strong>Diff vs Baseline:</strong>{' '}
                          {sc.validation.differencesFromBaseline
                            .map((d) => `${d.field}: ${JSON.stringify(d.baseline)} -> ${JSON.stringify(d.scenario)}`)
                            .join(' | ')}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </Panel>

            <Panel title="Create Alternative or Intervention Scenario">
              <div className="space-y-3">
                <TextField label="Scenario Name" value={newScenName} onChange={(e) => setNewScenName(e.target.value)} />
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <Select
                    label="Scenario Classification"
                    value={newScenType}
                    onChange={(e) => setNewScenType(e.target.value as ScenarioType)}
                    options={[
                      { value: 'ALTERNATIVE', label: 'ALTERNATIVE (Climate / Urban Growth)' },
                      { value: 'INTERVENTION', label: 'INTERVENTION (Mitigation / Detention)' },
                      { value: 'BASELINE', label: 'BASELINE (Reference Condition)' },
                    ]}
                  />
                  <Select
                    label="Rainfall Dataset Override"
                    isOptional
                    value={rainDatasetChoice}
                    onChange={(e) => setRainDatasetChoice(e.target.value)}
                    options={[
                      { value: '', label: 'Inherit Baseline Rainfall / Synthetic Storm' },
                      ...rainfallDatasets.map((d) => ({ value: d.id, label: `${d.name} (${d.completenessPct}%)` })),
                    ]}
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <TextField label="Rainfall Multiplier" value={rainMult} onChange={(e) => setRainMult(e.target.value)} />
                  <TextField label="Curve Number Delta" value={cnDelta} onChange={(e) => setCnDelta(e.target.value)} />
                  <TextField label="Impervious Delta (% pts)" value={impDelta} onChange={(e) => setImpDelta(e.target.value)} />
                  <TextField label="Conduit Roughness Mult" value={roughMult} onChange={(e) => setRoughMult(e.target.value)} />
                </div>

                <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-3">
                  <p className="text-xs font-semibold text-slate-800">Physical Mitigation Interventions</p>
                  <Checkbox
                    label="Add Detention / Retention Storage Basin (SWMM StorageUnit)"
                    checked={useDetention}
                    onChange={setUseDetention}
                  />
                  {useDetention && (
                    <TextField
                      label="Detention Storage Volume (m3)"
                      value={detentionStorageM3}
                      onChange={(e) => setDetentionStorageM3(e.target.value)}
                    />
                  )}
                  <Checkbox
                    label="Green Infrastructure Imperviousness Reduction Retrofit"
                    checked={useImpervReduction}
                    onChange={setUseImpervReduction}
                  />
                  {useImpervReduction && (
                    <TextField
                      label="Imperviousness Reduction (% pts)"
                      value={impervReductionPct}
                      onChange={(e) => setImpervReductionPct(e.target.value)}
                    />
                  )}
                </div>

                <div className="space-y-2 rounded-lg border border-slate-200 p-3">
                  <Checkbox
                    label="Simulate Pollutant Transport & Mass Load"
                    checked={usePollutant}
                    onChange={setUsePollutant}
                  />
                  {usePollutant && (
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                      <Select
                        label="Pollutant"
                        value={pollutantCode}
                        onChange={(e) => setPollutantCode(e.target.value as typeof pollutantCode)}
                        options={[
                          { value: 'TSS', label: 'TSS' },
                          { value: 'BOD', label: 'BOD' },
                          { value: 'COD', label: 'COD' },
                          { value: 'TN', label: 'TN' },
                          { value: 'TP', label: 'TP' },
                        ]}
                      />
                      <TextField label="EMC (mg/L)" value={pollutantEmc} onChange={(e) => setPollutantEmc(e.target.value)} />
                      <Select
                        label="Or Dataset"
                        isOptional
                        value={pollutantSourceId}
                        onChange={(e) => setPollutantSourceId(e.target.value)}
                        options={[
                          { value: '', label: 'Use EMC' },
                          ...pollutantDatasets.map((d) => ({ value: d.id, label: d.name })),
                        ]}
                      />
                    </div>
                  )}
                </div>

                <Button
                  variant="primary"
                  size="sm"
                  isLoading={scenarioSaving}
                  disabled={!isVerifiedCloud}
                  leadingIcon={<Plus className="h-4 w-4" />}
                  onClick={() => void handleCreateScenario()}
                >
                  Save New Scenario
                </Button>
              </div>
            </Panel>
          </div>

          {/* Right: Active Simulation Run Output, Hydrographs, Mass Balance & Logs */}
          <div className="space-y-4 xl:col-span-7">
            <Panel
              title="Simulation Execution & Results"
              actions={
                currentRun && currentRun.status === 'RUNNING' ? (
                  <Button
                    variant="danger"
                    size="sm"
                    leadingIcon={<Square className="h-3.5 w-3.5" />}
                    onClick={() => void handleCancelRun(currentRun.id)}
                  >
                    Cancel Run
                  </Button>
                ) : currentScenario ? (
                  <Button
                    variant="primary"
                    size="sm"
                    isLoading={runningSim}
                    disabled={!isVerifiedCloud}
                    leadingIcon={<Play className="h-3.5 w-3.5" />}
                    onClick={() => void handleRunSimulation(currentScenario.id)}
                  >
                    Run {currentScenario.name}
                  </Button>
                ) : undefined
              }
            >
              {runs.length > 0 && (
                <div className="mb-4 flex flex-wrap items-center gap-2">
                  <span className="text-xs font-medium text-slate-600">Select Run:</span>
                  {runs.slice(0, 6).map((r) => (
                    <Button
                      key={r.id}
                      size="sm"
                      variant={r.id === currentRun?.id ? 'primary' : 'secondary'}
                      onClick={() => {
                        onSelectRun(r.id);
                        void handleLoadRunLogs(r.id);
                      }}
                    >
                      {r.id.slice(0, 12)} ({r.status.replace('COMPLETED_', '')})
                    </Button>
                  ))}
                </div>
              )}

              {!currentRun ? (
                <EmptyState
                  title="No simulation executed for this model yet"
                  reason="Click Run SWMM next to Baseline Scenario to execute the Python 3.11 + EPA SWMM 5.2.4 engine."
                />
              ) : currentRun.status === 'FAILED' ? (
                <Alert
                  tone="error"
                  title={`Simulation Refused / Failed (${currentRun.error?.code || 'ERROR'})`}
                  message={currentRun.error?.message || 'Run failed validation.'}
                />
              ) : !currentRun.results ? (
                <Alert tone="warning" title={`Run Status: ${currentRun.status}`} message="No results payload stored." />
              ) : (
                <div className="space-y-5">
                  {/* Status & Provenance Strip */}
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge text={currentRun.status} tone={statusBadgeTone(currentRun.status)} />
                    <Badge text={currentRun.provenance.resultClassification} tone="simulated" />
                    <Badge text={currentRun.provenance.drainageOrigin} tone="warning" />
                    <Badge text={`Checksum ${currentRun.inputChecksum.slice(0, 10)}`} tone="neutral" />
                  </div>

                  {/* Summary Metrics Grid */}
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                    <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                      <p className="text-[11px] uppercase text-slate-500">Total Rainfall</p>
                      <p className="mt-1 font-mono text-lg font-semibold text-slate-900">
                        {currentRun.results.summary.totalRainfallMm} mm
                      </p>
                    </div>
                    <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                      <p className="text-[11px] uppercase text-slate-500">Runoff Volume</p>
                      <p className="mt-1 font-mono text-lg font-semibold text-slate-900">
                        {currentRun.results.summary.totalRunoffVolumeM3.toLocaleString()} m³
                      </p>
                    </div>
                    <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                      <p className="text-[11px] uppercase text-slate-500">Peak Outfall Flow</p>
                      <p className="mt-1 font-mono text-lg font-semibold text-slate-900">
                        {currentRun.results.summary.peakOutfallDischargeCms} cms
                      </p>
                    </div>
                    <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                      <p className="text-[11px] uppercase text-slate-500">
                        {currentRun.results.summary.pollutantEvaluated
                          ? `${currentRun.results.summary.pollutantCode} Load`
                          : 'Flooding Vol'}
                      </p>
                      <p className="mt-1 font-mono text-lg font-semibold text-slate-900">
                        {currentRun.results.summary.pollutantEvaluated
                          ? `${currentRun.results.summary.totalPollutantLoadKg ?? 0} kg`
                          : `${currentRun.results.summary.totalFloodingVolumeM3} m³`}
                      </p>
                    </div>
                  </div>

                  {/* Hydrograph & Hyetograph Chart */}
                  <HydrographHyetographChart run={currentRun} />

                  {/* Mass-Balance Continuity Verification */}
                  <div className="rounded-lg border border-slate-200 p-4">
                    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                      <h4 className="text-sm font-semibold text-slate-900">
                        Mass-Balance &amp; Continuity Verification
                      </h4>
                      <Badge
                        text={currentRun.results.massBalance.overallVerified ? 'CONTINUITY VERIFIED' : 'CHECK RESIDUAL'}
                        tone={currentRun.results.massBalance.overallVerified ? 'success' : 'warning'}
                      />
                    </div>
                    <div className="overflow-x-auto">
                      <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
                        <thead className="bg-slate-50 text-slate-600">
                          <tr>
                            <th className="px-2.5 py-2">Budget</th>
                            <th className="px-2.5 py-2">Equation &amp; Terms</th>
                            <th className="px-2.5 py-2">Rel Error</th>
                            <th className="px-2.5 py-2">Status</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {[
                            { name: 'Surface Runoff', block: currentRun.results.massBalance.runoffWaterBalance },
                            { name: 'Flow Routing', block: currentRun.results.massBalance.routingWaterBalance },
                            ...(currentRun.results.massBalance.pollutantMassBalance
                              ? [{ name: 'Pollutant Mass', block: currentRun.results.massBalance.pollutantMassBalance }]
                              : []),
                          ].map(({ name, block }) => (
                            <tr key={name}>
                              <td className="px-2.5 py-2 font-medium text-slate-900">{name}</td>
                              <td className="px-2.5 py-2 text-slate-600">
                                <div className="font-mono text-[11px]">{block.equation}</div>
                                <div className="mt-0.5 text-[11px]">
                                  {block.terms.map((t) => `${t.label}: ${t.value} ${t.unit}`).join(' · ')}
                                </div>
                              </td>
                              <td className="px-2.5 py-2 font-mono tabular-nums">
                                {block.relativeErrorPct}% (tol {block.tolerancePct}%)
                              </td>
                              <td className="px-2.5 py-2">
                                {block.passed ? (
                                  <span className="inline-flex items-center gap-1 text-emerald-700 font-medium">
                                    <CheckCircle2 className="h-3.5 w-3.5" /> PASS
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center gap-1 text-amber-700 font-medium">
                                    <AlertTriangle className="h-3.5 w-3.5" /> FAIL
                                  </span>
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  {/* Warnings, Limitations & Execution Logs */}
                  {(currentRun.warnings.length > 0 || currentRun.limitations.length > 0) && (
                    <div className="rounded-lg border border-amber-200 bg-amber-50/70 p-3 text-xs text-slate-800 space-y-1.5">
                      <div className="flex items-center gap-1.5 font-semibold text-amber-900">
                        <ShieldAlert className="h-4 w-4" /> Model Warnings &amp; Stated Scientific Limitations
                      </div>
                      <ul className="list-disc pl-5 space-y-1">
                        {currentRun.warnings.map((w, i) => (
                          <li key={`w-${i}`}>{w}</li>
                        ))}
                        {currentRun.limitations.map((l, i) => (
                          <li key={`l-${i}`}>{l}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {runLogs.length > 0 && (
                    <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                      <p className="mb-2 text-xs font-semibold text-slate-800">
                        Execution Event Log ({loadingLogs ? 'Refreshing...' : `${runLogs.length} stages`})
                      </p>
                      <div className="space-y-1 font-mono text-[11px] text-slate-700">
                        {runLogs.map((ev) => (
                          <div key={ev.id}>
                            [{ev.stage}] {ev.message}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </Panel>
          </div>
        </div>
      )}

      {/* SUBTAB 2: DRAINAGE NETWORK & TOPOLOGY */}
      {subTab === 'drainage' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="space-y-4 lg:col-span-6">
            <Panel title="Drainage Elements Summary">
              <div className="space-y-3 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge text={drainage.network?.originType || model.provenance.drainageOrigin} tone="warning" />
                  <Badge
                    text={drainageValResult?.valid ? 'TOPOLOGY VALID' : 'TOPOLOGY NEEDS ATTENTION'}
                    tone={drainageValResult?.valid ? 'success' : 'error'}
                  />
                </div>
                <p className="text-slate-600">
                  Nodes: <strong>{drainage.nodes.length}</strong> · Conduits: <strong>{drainage.conduits.length}</strong> ·
                  Subcatchments: <strong>{drainage.subcatchments.length}</strong>
                </p>
                {drainageValResult && drainageValResult.errors.length > 0 && (
                  <Alert tone="error" title="Topology Validation Errors" message={drainageValResult.errors.join(' ')} />
                )}
                <div className="max-h-64 overflow-y-auto rounded border border-slate-200">
                  <table className="min-w-full divide-y divide-slate-200 text-left">
                    <thead className="bg-slate-50 text-slate-600">
                      <tr>
                        <th className="px-2 py-1.5">Code</th>
                        <th className="px-2 py-1.5">Type</th>
                        <th className="px-2 py-1.5">Invert (m)</th>
                        <th className="px-2 py-1.5">MaxDepth (m)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {drainage.nodes.map((n) => (
                        <tr key={n.nodeCode}>
                          <td className="px-2 py-1.5 font-mono">{n.nodeCode}</td>
                          <td className="px-2 py-1.5">{n.nodeType}</td>
                          <td className="px-2 py-1.5 font-mono">{n.invertElevM}</td>
                          <td className="px-2 py-1.5 font-mono">{n.maxDepthM}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </Panel>

            {(depsData?.f04Watersheds?.length ?? 0) > 0 && (
              <Panel title="Derive Open-Channel Drainage from Watershed">
                <div className="space-y-3">
                  <Select
                    label="Saved Watershed"
                    value={f04DeriveId}
                    onChange={(e) => setF04DeriveId(e.target.value)}
                    options={[
                      { value: '', label: 'Select delineated watershed...' },
                      ...(depsData?.f04Watersheds ?? []).map((w) => ({
                        value: w.watershedId,
                        label: `${w.label} (${w.areaKm2.toFixed(2)} km2)`,
                      })),
                    ]}
                  />
                  <Button
                    variant="secondary"
                    size="sm"
                    isLoading={savingDrainage}
                    disabled={!f04DeriveId || !isVerifiedCloud}
                    onClick={() => void handleDeriveF04()}
                  >
                    Derive DEM Open-Channel Network
                  </Button>
                </div>
              </Panel>
            )}
          </div>

          <div className="lg:col-span-6">
            <Panel title="Edit & Validate Drainage JSON (Cycle & Orphan Check)">
              <div className="space-y-3">
                <Select
                  label="Network Origin Classification"
                  value={drainageOrigin}
                  onChange={(e) => setDrainageOrigin(e.target.value as DrainageOriginType)}
                  options={[
                    { value: 'CONCEPTUAL_USER_NETWORK', label: 'CONCEPTUAL_USER_NETWORK' },
                    { value: 'DEM_DERIVED_DRAINAGE_NETWORK', label: 'DEM_DERIVED_DRAINAGE_NETWORK' },
                    { value: 'IMPORTED_DRAINAGE_NETWORK', label: 'IMPORTED_DRAINAGE_NETWORK' },
                    { value: 'SURVEYED_DRAINAGE_NETWORK', label: 'SURVEYED_DRAINAGE_NETWORK' },
                  ]}
                />
                <TextArea
                  label="Drainage Network JSON (leave empty to re-validate current network)"
                  isOptional
                  value={drainageJson}
                  onChange={(e) => setDrainageJson(e.target.value)}
                  placeholder='{"nodes": [...], "conduits": [...], "subcatchments": [...]}'
                />
                <Button
                  variant="primary"
                  size="sm"
                  isLoading={savingDrainage}
                  disabled={!isVerifiedCloud}
                  onClick={() => void handleSaveDrainageFromJson()}
                >
                  Save &amp; Validate Topology
                </Button>
              </div>
            </Panel>
          </div>
        </div>
      )}

      {/* SUBTAB 3: RAINFALL & POLLUTANT INPUTS */}
      {subTab === 'inputs' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <Panel title="Import Rainfall CSV (Explicit Completeness & Interpolation Guard)">
            <div className="space-y-3">
              <TextField label="Dataset Name" value={rainCsvName} onChange={(e) => setRainCsvName(e.target.value)} />
              <div className="grid grid-cols-2 gap-3">
                <Select
                  label="Data Origin"
                  value={rainCsvOrigin}
                  onChange={(e) => setRainCsvOrigin(e.target.value as DataClassificationLabel)}
                  options={[
                    { value: 'SYNTHETIC_TEST_DATA', label: 'SYNTHETIC_TEST_DATA' },
                    { value: 'USER_PROVIDED_DATA', label: 'USER_PROVIDED_DATA' },
                    { value: 'REAL_OBSERVATIONAL_DATA', label: 'REAL_OBSERVATIONAL_DATA' },
                  ]}
                />
                <Select
                  label="Unit"
                  value={rainCsvUnit}
                  onChange={(e) => setRainCsvUnit(e.target.value)}
                  options={[
                    { value: 'mm/hr', label: 'mm/hr (Intensity)' },
                    { value: 'mm', label: 'mm (Depth per step)' },
                    { value: 'in/hr', label: 'in/hr (Intensity)' },
                    { value: 'in', label: 'in (Depth per step)' },
                  ]}
                />
              </div>
              <Checkbox
                label="Allow explicit linear interpolation across gaps (never silent)"
                checked={rainAllowInterp}
                onChange={setRainAllowInterp}
              />
              <TextArea label="CSV Rows (timestamp, value)" value={rainCsvText} onChange={(e) => setRainCsvText(e.target.value)} />
              <Button
                variant="primary"
                size="sm"
                isLoading={importingRain}
                disabled={!isVerifiedCloud}
                leadingIcon={<Upload className="h-3.5 w-3.5" />}
                onClick={() => void handleImportRainfall()}
              >
                Validate &amp; Import Rainfall
              </Button>
            </div>
          </Panel>

          <Panel title="Import Pollutant Concentration CSV (Never Substitutes pH/DO)">
            <div className="space-y-3">
              <TextField label="Dataset Name" value={pollCsvName} onChange={(e) => setPollCsvName(e.target.value)} />
              <div className="grid grid-cols-2 gap-3">
                <Select
                  label="Parameter Code"
                  value={pollCsvParam}
                  onChange={(e) => setPollCsvParam(e.target.value)}
                  options={[
                    { value: 'TSS', label: 'TSS' },
                    { value: 'BOD', label: 'BOD' },
                    { value: 'COD', label: 'COD' },
                    { value: 'TN', label: 'TN' },
                    { value: 'TP', label: 'TP' },
                  ]}
                />
                <Select
                  label="Unit"
                  value={pollCsvUnit}
                  onChange={(e) => setPollCsvUnit(e.target.value)}
                  options={[
                    { value: 'mg/L', label: 'mg/L' },
                    { value: 'ug/L', label: 'ug/L' },
                    { value: 'g/L', label: 'g/L' },
                  ]}
                />
              </div>
              <TextArea label="Concentration CSV" value={pollCsvText} onChange={(e) => setPollCsvText(e.target.value)} />
              <Button
                variant="secondary"
                size="sm"
                isLoading={importingPoll}
                disabled={!isVerifiedCloud}
                leadingIcon={<Upload className="h-3.5 w-3.5" />}
                onClick={() => void handleImportPollutant()}
              >
                Import Concentration Dataset
              </Button>

              {datasets.length > 0 && (
                <div className="pt-2 border-t border-slate-200">
                  <p className="mb-1.5 text-xs font-semibold text-slate-800">Imported Model Datasets ({datasets.length})</p>
                  <div className="space-y-1 text-xs text-slate-600">
                    {datasets.map((d) => (
                      <div key={d.id} className="flex flex-wrap items-center justify-between gap-2 rounded bg-slate-50 px-2 py-1">
                        <span>{d.name} ({d.kind})</span>
                        <span className="font-mono text-[11px]">{d.completenessPct}% · {d.dataOriginLabel}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </Panel>
        </div>
      )}

      {/* SUBTAB 4: SIDE-BY-SIDE COMPARISON */}
      {subTab === 'compare' && (
        <div className="space-y-4">
          <Panel title="Compare Baseline vs Alternative / Intervention Runs">
            {completedRuns.length < 2 ? (
              <EmptyState
                title="Need at least two completed runs to compare"
                reason="Execute a Baseline simulation and an Alternative or Intervention simulation in Scenarios & Simulator first."
              />
            ) : (
              <div className="space-y-4">
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  <Select
                    label="Baseline Reference Run"
                    value={baselineCompareRunId || completedRuns[0]?.id}
                    onChange={(e) => setBaselineCompareRunId(e.target.value)}
                    options={completedRuns.map((r) => {
                      const scName = scenarios.find((s) => s.id === r.scenarioId)?.name || r.scenarioId;
                      return { value: r.id, label: `${scName} (${r.id.slice(0, 10)})` };
                    })}
                  />
                  <div>
                    <p className="mb-1.5 type-label text-[var(--color-text-primary)]">Runs to Compare</p>
                    <div className="space-y-1">
                      {completedRuns.map((r) => {
                        const scName = scenarios.find((s) => s.id === r.scenarioId)?.name || r.scenarioId;
                        const checked = compareRunIds.includes(r.id);
                        return (
                          <label key={r.id} className="flex items-center gap-2 text-xs text-slate-700">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={(e) =>
                                setCompareRunIds((prev) =>
                                  e.target.checked ? [...prev, r.id] : prev.filter((x) => x !== r.id),
                                )
                              }
                            />
                            <span>
                              {scName} — Peak {r.results?.summary.peakOutfallDischargeCms} cms / Vol{' '}
                              {r.results?.summary.totalRunoffVolumeM3} m³
                            </span>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                </div>
                <Button
                  variant="primary"
                  size="sm"
                  isLoading={comparing}
                  disabled={!isVerifiedCloud}
                  leadingIcon={<GitCompare className="h-4 w-4" />}
                  onClick={() => void handleCompareRuns()}
                >
                  Run Scenario Comparison
                </Button>
              </div>
            )}
          </Panel>

          {comparisons.map((cmp) => (
            <Panel key={cmp.id} title={`${cmp.title} (${new Date(cmp.createdAt).toLocaleString()})`}>
              <div className="overflow-x-auto">
                <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
                  <thead className="bg-slate-50 text-slate-600">
                    <tr>
                      <th className="px-3 py-2">Scenario</th>
                      <th className="px-3 py-2">Runoff Vol (m³)</th>
                      <th className="px-3 py-2">Peak Outfall (cms)</th>
                      <th className="px-3 py-2">Flood Vol (m³)</th>
                      <th className="px-3 py-2">Pollutant Load (kg)</th>
                      <th className="px-3 py-2">Mass Balance</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {cmp.rows.map((row) => (
                      <tr key={row.runId}>
                        <td className="px-3 py-2">
                          <div className="font-semibold text-slate-900">{row.scenarioName}</div>
                          <div className="text-[11px] text-slate-500">{row.scenarioType} · {row.status}</div>
                        </td>
                        <td className="px-3 py-2 font-mono">
                          {row.runoffVolumeM3.toLocaleString()}
                          {row.runoffVolumeDeltaPct !== null && (
                            <span className="ml-1 text-[11px] text-slate-600">({row.runoffVolumeDeltaPct > 0 ? '+' : ''}{row.runoffVolumeDeltaPct}%)</span>
                          )}
                        </td>
                        <td className="px-3 py-2 font-mono">
                          {row.peakFlowCms}
                          {row.peakFlowDeltaPct !== null && (
                            <span className="ml-1 text-[11px] text-slate-600">({row.peakFlowDeltaPct > 0 ? '+' : ''}{row.peakFlowDeltaPct}%)</span>
                          )}
                        </td>
                        <td className="px-3 py-2 font-mono">{row.floodingVolumeM3}</td>
                        <td className="px-3 py-2 font-mono">
                          {row.pollutantLoadKg ?? '—'}
                          {row.pollutantLoadDeltaPct !== null && (
                            <span className="ml-1 text-[11px] text-slate-600">({row.pollutantLoadDeltaPct > 0 ? '+' : ''}{row.pollutantLoadDeltaPct}%)</span>
                          )}
                        </td>
                        <td className="px-3 py-2">
                          <Badge
                            text={row.massBalanceVerified ? `PASS (${row.routingErrorPct}%)` : `CHECK (${row.routingErrorPct}%)`}
                            tone={row.massBalanceVerified ? 'success' : 'warning'}
                            size="sm"
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Panel>
          ))}
        </div>
      )}

      {/* SUBTAB 5: EXPORTS & CHECKSUMS */}
      {subTab === 'exports' && (
        <Panel title="Reproducible Scientific Exports & SWMM Native Artifacts (SHA-256)">
          {!currentRun ? (
            <EmptyState
              title="Select a simulation run first"
              reason="Run a simulation to generate CSV, JSON, GeoJSON, PDF, EPA SWMM .inp, and .rpt artifacts with cryptographic SHA-256 checksums."
            />
          ) : (
            <div className="space-y-4">
              <div className="flex flex-wrap gap-2">
                {(['CSV', 'JSON', 'GEOJSON', 'PDF'] as const).map((fmt) => (
                  <Button
                    key={fmt}
                    variant="secondary"
                    size="sm"
                    disabled={!isVerifiedCloud}
                    leadingIcon={<Download className="h-3.5 w-3.5" />}
                    onClick={() => void handleGenerateExport(fmt)}
                  >
                    Generate &amp; Download {fmt}
                  </Button>
                ))}
              </div>

              <div className="overflow-x-auto rounded-lg border border-slate-200">
                <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
                  <thead className="bg-slate-50 text-slate-600">
                    <tr>
                      <th className="px-3 py-2">File Name</th>
                      <th className="px-3 py-2">Format</th>
                      <th className="px-3 py-2">SHA-256 Checksum</th>
                      <th className="px-3 py-2">Size</th>
                      <th className="px-3 py-2">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {artifacts.map((a) => (
                      <tr key={a.id}>
                        <td className="px-3 py-2 font-mono text-slate-900">
                          <FileText className="mr-1.5 inline h-3.5 w-3.5 text-slate-500" />
                          {a.fileName}
                        </td>
                        <td className="px-3 py-2">{a.format}</td>
                        <td className="px-3 py-2 font-mono text-[11px] text-slate-600">{a.sha256}</td>
                        <td className="px-3 py-2 font-mono">{(a.sizeBytes / 1024).toFixed(1)} KB</td>
                        <td className="px-3 py-2">
                          <Button size="sm" variant="tertiary" onClick={() => void downloadAuthenticatedModelArtifact(a)}>
                            Download
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </Panel>
      )}
    </div>
  );
};
