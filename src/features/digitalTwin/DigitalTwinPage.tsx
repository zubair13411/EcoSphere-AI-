import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Cpu, RefreshCw } from 'lucide-react';
import { useAuth } from '../../app/authContext';
import { useShowcaseDemo } from '../../demo/ShowcaseDemoContext';
import type { RouteMeta } from '../../app/routeCatalog';
import { AppShell } from '../../components/layout';
import { Accordion, Alert, Badge, Button, Panel, Select, Tabs, useToast } from '../../components/ui';
import type { ModelRunRecord, WatershedModelRecord } from '../../server/digitalTwin/digitalTwinTypes';
import {
  deleteOrArchiveModel,
  fetchDigitalTwinDependencies,
  fetchDigitalTwinStatus,
  getWatershedModelDetail,
  listRecentDigitalTwinRuns,
  listWatershedModels,
  type DigitalTwinDependenciesResponse,
  type DigitalTwinStatusResponse,
  type ModelDetailBundleResponse,
} from './digitalTwinService';
import { DigitalTwinDashboardPanel, statusBadgeTone } from './DigitalTwinDashboardPanel';
import { ModelCreationWizard } from './ModelCreationWizard';
import { DigitalTwinMapPanel } from './DigitalTwinMapPanel';
import { ScenarioAndRunWorkspace } from './ScenarioAndRunWorkspace';
import { CalibrationAndValidationPanel } from './CalibrationAndValidationPanel';

export interface DigitalTwinPageProps {
  routeMeta: RouteMeta;
}

const GUIDE_ACCORDION_ITEMS = [
  {
    id: 'what-it-is',
    title: 'What is the Environmental Digital Twin (EPA SWMM 5.2.4 Engine)?',
    summary: 'Couples hydrological watershed geometry, rainfall-runoff physics, drainage hydraulics, and pollutant mass loading.',
    content: (
      <div className="space-y-2 text-sm text-slate-700">
        <p>
          EcoSphere Digital Twin runs a real Python 3.11 + EPA SWMM 5.2.4 hydrological and hydraulic engine inside an
          isolated subprocess. Every runoff depth, pipe surcharge ratio, detention storage attenuation, and pollutant mass
          budget is computed numerically from your inputs—never mocked or hard-coded.
        </p>
        <p>
          Before running scenarios, the engine validates Coordinate Reference Systems (via PyProj), geodesic polygon
          area, drainage network topology (directed acyclic outlet reachability, orphan nodes, disconnected
          subcatchments), and rainfall time-series continuity.
        </p>
      </div>
    ),
  },
  {
    id: 'provenance-labels',
    title: 'Provenance & Calibration Labels: Why Uncalibrated Runs Are Never Called Forecasts',
    summary: 'Distinguishes COMPLETED_UNCALIBRATED from CALIBRATED and INDEPENDENTLY_VALIDATED models.',
    content: (
      <div className="space-y-2 text-sm text-slate-700">
        <ul className="list-disc pl-5 space-y-1">
          <li>
            <strong>COMPLETED_UNCALIBRATED</strong>: SWMM physics solved deterministically using conceptual or
            assumed parameters. Suitable for relative scenario comparisons, not real-world discharge forecasts.
          </li>
          <li>
            <strong>CALIBRATED</strong>: Bounded parameter optimization (Curve Number delta, imperviousness delta,
            conduit roughness multiplier) fitted against imported gauge observations over an explicit calibration window.
          </li>
          <li>
            <strong>INDEPENDENTLY_VALIDATED</strong>: Evaluated against observations from a strictly disjoint temporal
            window that does not overlap the calibration window.
          </li>
          <li>
            <strong>Pollutant Safety Guard</strong>: Field pH, dissolved oxygen, electrical conductivity, or water
            temperature measurements are strictly refused as surrogate pollutant concentrations.
          </li>
        </ul>
      </div>
    ),
  },
  {
    id: 'mass-balance',
    title: 'How Continuity & Mass-Balance Checks Work',
    summary: 'Audits Surface Runoff, Flow Routing, and Pollutant Mass conservation after every SWMM run.',
    content: (
      <div className="space-y-2 text-sm text-slate-700">
        <p>
          Every completed run parses the finalized EPA SWMM <code>.rpt</code> continuity report to verify three physical
          conservation equations within your tolerance: Surface Runoff Water Balance (Precipitation vs Infiltration +
          Evaporation + Runoff), Flow Routing Continuity (Inflow + Storage vs Outflow + Flooding + Final Storage), and
          Pollutant Mass Conservation when pollutant transport is enabled.
        </p>
      </div>
    ),
  },
  {
    id: 'cross-feature',
    title: 'How Satellite, Hydrology, and Water Quality Connect to Digital Twin',
    summary: 'Reuses delineated watersheds, satellite land-cover runs, and validated water quality measurements.',
    content: (
      <div className="space-y-2 text-sm text-slate-700">
        <p>
          You can link a delineated watershed to derive open-channel surface drainage networks (transparently labeled{' '}
          <code>DEM_DERIVED_DRAINAGE_NETWORK</code>), attach satellite impervious/land-cover runs, and import
          non-rejected concentration records (TSS, BOD, COD, TN, TP) with unit normalization to canonical <code>mg/L</code>.
        </p>
      </div>
    ),
  },
];

export const DigitalTwinPage: React.FC<DigitalTwinPageProps> = ({ routeMeta }) => {
  const { firebaseUid, isDemoMode, emailVerified } = useAuth();
  const { pushToast } = useToast();
  const { isShowcaseDemo } = useShowcaseDemo();
  const isVerifiedCloud = isShowcaseDemo || (Boolean(firebaseUid) && !isDemoMode && emailVerified);

  const [activeTab, setActiveTab] = useState<string>('overview');
  const [statusInfo, setStatusInfo] = useState<DigitalTwinStatusResponse | null>(null);
  const [depsData, setDepsData] = useState<DigitalTwinDependenciesResponse | null>(null);
  const [models, setModels] = useState<WatershedModelRecord[]>([]);
  const [recentRuns, setRecentRuns] = useState<ModelRunRecord[]>([]);
  const [selectedModelId, setSelectedModelId] = useState<string | null>(null);
  const [modelBundle, setModelBundle] = useState<ModelDetailBundleResponse | null>(null);
  const [activeScenarioId, setActiveScenarioId] = useState<string | null>(null);
  const [activeRunId, setActiveRunId] = useState<string | null>(null);
  const [loading, setLoading] = useState<boolean>(true);

  const loadGlobalData = useCallback(async () => {
    setLoading(true);
    try {
      const statusRes = await fetchDigitalTwinStatus();
      if (statusRes.ok && statusRes.data) {
        setStatusInfo(statusRes.data);
      }
      if (isVerifiedCloud) {
        const [modelsRes, runsRes, depsRes] = await Promise.all([
          listWatershedModels(false),
          listRecentDigitalTwinRuns(),
          fetchDigitalTwinDependencies(),
        ]);
        if (modelsRes.ok && modelsRes.data) {
          setModels(modelsRes.data.models);
          setSelectedModelId((prev) => prev || modelsRes.data!.models[0]?.id || null);
        }
        if (runsRes.ok && runsRes.data) setRecentRuns(runsRes.data.runs);
        if (depsRes.ok && depsRes.data) setDepsData(depsRes.data);
      }
    } finally {
      setLoading(false);
    }
  }, [isVerifiedCloud]);

  const loadSelectedModelDetail = useCallback(async () => {
    if (!isVerifiedCloud || !selectedModelId) {
      setModelBundle(null);
      return;
    }
    const res = await getWatershedModelDetail(selectedModelId);
    if (res.ok && res.data) {
      setModelBundle(res.data);
      setActiveScenarioId((prev) =>
        prev && res.data!.scenarios.some((s) => s.id === prev) ? prev : res.data!.scenarios[0]?.id || null,
      );
      setActiveRunId((prev) =>
        prev && res.data!.runs.some((r) => r.id === prev) ? prev : res.data!.runs[0]?.id || null,
      );
    }
  }, [isVerifiedCloud, selectedModelId]);

  useEffect(() => {
    void loadGlobalData();
  }, [loadGlobalData]);

  useEffect(() => {
    void loadSelectedModelDetail();
  }, [loadSelectedModelDetail]);

  const refreshAll = useCallback(async () => {
    await Promise.all([loadGlobalData(), loadSelectedModelDetail()]);
  }, [loadGlobalData, loadSelectedModelDetail]);

  const handleModelCreated = async (modelId: string) => {
    setSelectedModelId(modelId);
    await loadGlobalData();
    const res = await getWatershedModelDetail(modelId);
    if (res.ok && res.data) {
      setModelBundle(res.data);
      setActiveScenarioId(res.data.scenarios[0]?.id || null);
      setActiveRunId(res.data.runs[0]?.id || null);
    }
    setActiveTab('simulator');
  };

  const handleArchiveModel = async (modelId: string) => {
    const res = await deleteOrArchiveModel(modelId);
    if (res.ok) {
      pushToast({
        tone: 'info',
        message: res.data?.archived
          ? 'Model archived to preserve simulation audit history.'
          : 'Draft model removed.',
      });
      if (selectedModelId === modelId) {
        setSelectedModelId(null);
        setModelBundle(null);
      }
      await loadGlobalData();
    } else {
      pushToast({ tone: 'error', message: res.error?.message || 'Unable to archive model.' });
    }
  };

  const activeScenario =
    modelBundle?.scenarios.find((s) => s.id === activeScenarioId) ?? modelBundle?.scenarios[0] ?? null;
  const activeRun = modelBundle?.runs.find((r) => r.id === activeRunId) ?? modelBundle?.runs[0] ?? null;

  return (
    <AppShell routeMeta={routeMeta}>
      <div className="space-y-5">
        {/* Engine Readiness & Active Model Control Bar */}
        <Panel>
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-1.5 min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 type-label text-[var(--color-text-primary)]">
                  <Cpu className="h-4 w-4 text-[var(--color-action-primary)]" aria-hidden="true" />
                  Environmental Digital Twin &amp; Pollution Scenario Simulator
                </span>
                <Badge
                  tone={statusInfo?.dependencies.pythonEngine.swmmAvailable ? 'success' : loading ? 'neutral' : 'warning'}
                  text={
                    loading
                      ? 'Checking SWMM...'
                      : statusInfo?.dependencies.pythonEngine.swmmAvailable
                        ? `EPA SWMM ${statusInfo.dependencies.pythonEngine.swmmVersion || '5.2.4'}`
                        : 'SWMM Offline'
                  }
                />
                {modelBundle && (
                  <Badge text={modelBundle.model.status} tone={statusBadgeTone(modelBundle.model.status)} />
                )}
              </div>
              <p className="type-body-s text-[var(--color-text-secondary)] max-w-3xl">
                {modelBundle
                  ? `Active Model: ${modelBundle.model.name} (${modelBundle.model.studyArea}) · EPSG:${modelBundle.model.crsEpsg} · ${modelBundle.scenarios.length} scenario(s) · ${modelBundle.runs.length} run(s)`
                  : 'Couples delineated watersheds, rainfall-runoff physics, drainage routing, pollutant mass transport, and calibration/validation with full provenance.'}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {models.length > 0 && (
                <div className="w-60">
                  <Select
                    label="Active Model"
                    value={selectedModelId || ''}
                    onChange={(e) => setSelectedModelId(e.target.value)}
                    options={models.map((m) => ({ value: m.id, label: m.name }))}
                  />
                </div>
              )}
              <Button
                variant="secondary"
                size="sm"
                leadingIcon={<RefreshCw className="h-3.5 w-3.5" />}
                onClick={() => void refreshAll()}
              >
                Refresh
              </Button>
            </div>
          </div>

          <div className="mt-3 pt-3 border-t border-[var(--color-border-subtle)] flex flex-wrap items-center gap-4 text-xs">
            <Link to="/app/monitoring/satellite" className="inline-flex items-center gap-1 text-[var(--color-text-accent)] hover:underline">
              Satellite Analysis <ArrowRight className="h-3 w-3" />
            </Link>
            <Link to="/app/monitoring/hydrology" className="inline-flex items-center gap-1 text-[var(--color-text-accent)] hover:underline">
              Hydrology Engine <ArrowRight className="h-3 w-3" />
            </Link>
            <Link to="/app/science/measurements" className="inline-flex items-center gap-1 text-[var(--color-text-accent)] hover:underline">
              Water QA/QC Lab <ArrowRight className="h-3 w-3" />
            </Link>
          </div>
        </Panel>

        {!isVerifiedCloud && (
          <Alert
            tone="info"
            title="Preview mode active — verified Firebase session required for persisted simulations"
            message="Engine readiness diagnostics, study presets, and scientific documentation are visible immediately. Creating watershed models, executing EPA SWMM 5.2.4 simulations, calibrating parameters, and exporting SHA-256 artifacts require a verified Firebase account."
          />
        )}

        <Tabs
          activeId={activeTab}
          onChange={setActiveTab}
          ariaLabel="Environmental Digital Twin workspace sections"
          items={[
            { id: 'overview', label: 'Overview', count: models.length },
            { id: 'wizard', label: 'Model Wizard' },
            { id: 'map', label: 'Spatial Map' },
            { id: 'simulator', label: 'Scenarios & Simulator', count: modelBundle?.runs.length },
            { id: 'calibration', label: 'Calibration & Validation', count: modelBundle?.calibrations.length },
            { id: 'help', label: 'Scientific Guide & Help' },
          ]}
        />

        {activeTab === 'overview' && (
          <DigitalTwinDashboardPanel
            statusInfo={statusInfo}
            models={models}
            recentRuns={recentRuns}
            selectedModelId={selectedModelId}
            isVerifiedCloud={isVerifiedCloud}
            onSelectModel={(id) => {
              setSelectedModelId(id);
              setActiveTab('simulator');
            }}
            onStartNewModel={() => setActiveTab('wizard')}
            onArchiveModel={(id) => void handleArchiveModel(id)}
          />
        )}

        {activeTab === 'wizard' && (
          <ModelCreationWizard
            statusInfo={statusInfo}
            depsData={depsData}
            isVerifiedCloud={isVerifiedCloud}
            onModelCreated={(id) => void handleModelCreated(id)}
          />
        )}

        {activeTab === 'map' && (
          <DigitalTwinMapPanel
            model={modelBundle?.model ?? null}
            drainage={modelBundle?.drainage ?? null}
            activeRun={activeRun}
            activeScenario={activeScenario}
          />
        )}

        {activeTab === 'simulator' && (
          <ScenarioAndRunWorkspace
            model={modelBundle?.model ?? null}
            drainage={modelBundle?.drainage ?? null}
            datasets={modelBundle?.datasets ?? []}
            scenarios={modelBundle?.scenarios ?? []}
            runs={modelBundle?.runs ?? []}
            comparisons={modelBundle?.comparisons ?? []}
            artifacts={modelBundle?.artifacts ?? []}
            depsData={depsData}
            activeScenarioId={activeScenarioId}
            activeRunId={activeRunId}
            isVerifiedCloud={isVerifiedCloud}
            onSelectScenario={setActiveScenarioId}
            onSelectRun={setActiveRunId}
            onRefreshModel={refreshAll}
          />
        )}

        {activeTab === 'calibration' && (
          <CalibrationAndValidationPanel
            model={modelBundle?.model ?? null}
            datasets={modelBundle?.datasets ?? []}
            scenarios={modelBundle?.scenarios ?? []}
            calibrations={modelBundle?.calibrations ?? []}
            validations={modelBundle?.validations ?? []}
            isVerifiedCloud={isVerifiedCloud}
            onRefreshModel={refreshAll}
          />
        )}

        {activeTab === 'help' && (
          <div className="space-y-4">
            <Panel title="Plain-English Scientific Guide & Provenance Reference">
              <Accordion items={GUIDE_ACCORDION_ITEMS} allowMultiple defaultOpenIds={['what-it-is', 'provenance-labels']} />
            </Panel>
          </div>
        )}
      </div>
    </AppShell>
  );
};
