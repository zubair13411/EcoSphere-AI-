import React, { useCallback, useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { useAuth } from '../../app/authContext';
import { useShowcaseDemo } from '../../demo/ShowcaseDemoContext';
import type { RouteMeta } from '../../app/routeCatalog';
import { AppShell } from '../../components/layout';
import { Accordion, Alert, Badge, Button, Panel, Select, Tabs, useToast } from '../../components/ui';
import type {
  ImpactEvaluationRecord,
  ImpactEvaluationResultRecord,
  ImpactObservationDatasetRecord,
  ImpactSiteRecord,
  InterventionRecord,
} from '../../server/impact/impactTypes';
import {
  fetchBaciDashboard,
  fetchBaciDependencies,
  fetchBaciStatus,
  getBaciEvaluationDetail,
  listBaciEvaluations,
  listImpactDatasets,
  listImpactSites,
  listInterventions,
  type BaciDashboardResponse,
  type BaciStatusResponse,
  type EvaluationBundleResponse,
} from './baciService';
import { BaciAssumptionsAndSensitivityPanel } from './BaciAssumptionsAndSensitivityPanel';
import { BaciEvaluationWizard } from './BaciEvaluationWizard';
import { BaciHistoryAndReportsPanel } from './BaciHistoryAndReportsPanel';
import { BaciResultsAndStatsPanel } from './BaciResultsAndStatsPanel';
import { InterventionAndSitesPanel } from './InterventionAndSitesPanel';

export interface BaciEvaluationPageProps {
  routeMeta: RouteMeta;
}

const GUIDE_ITEMS = [
  {
    id: 'formula',
    title: 'How the Before–After–Control–Impact (BACI) Estimator Works',
    summary: 'Removes baseline site differences and shared temporal shifts via (T_after − T_before) − (C_after − C_before).',
    content: (
      <p className="text-sm text-slate-700 leading-relaxed">
        The BACI interaction term compares the temporal change at the intervention (Treatment) site(s) against the
        concurrent temporal change at unaffected Control site(s). Ecological sign interpretation is parameter-specific:
        negative BOD/COD/TSS shifts suggest improvement, positive Dissolved Oxygen shifts suggest improvement, and pH is
        evaluated relative to the neutral aquatic range (6.5–8.5).
      </p>
    ),
  },
  {
    id: 'causal-limits',
    title: 'Causal Inference Limits & Parallel Trends',
    summary: 'BACI quantifies quasi-experimental associations — never definitive proof of causality.',
    content: (
      <ul className="list-disc pl-5 text-sm text-slate-700 space-y-1">
        <li>Non-significant pre-intervention slope tests (p ≥ 0.05) never prove parallel trends hold.</li>
        <li>Downstream controls linked via hydrological connectivity trigger a SUTVA spillover warning.</li>
        <li>Missing sampling intervals remain explicit gaps and are never imputed as zero.</li>
        <li>Synthetic test records carry permanent provenance flags and must never be reported as real field outcomes.</li>
      </ul>
    ),
  },
];

export const BaciEvaluationPage: React.FC<BaciEvaluationPageProps> = ({ routeMeta }) => {
  const { firebaseUid, isDemoMode, emailVerified } = useAuth();
  const { pushToast } = useToast();
  const { isShowcaseDemo } = useShowcaseDemo();
  const isVerifiedCloud = isShowcaseDemo || (Boolean(firebaseUid) && !isDemoMode && emailVerified);

  const [activeTab, setActiveTab] = useState('overview');
  const [statusInfo, setStatusInfo] = useState<BaciStatusResponse | null>(null);
  const [dashboard, setDashboard] = useState<BaciDashboardResponse | null>(null);
  const [interventions, setInterventions] = useState<InterventionRecord[]>([]);
  const [sites, setSites] = useState<ImpactSiteRecord[]>([]);
  const [datasets, setDatasets] = useState<Array<Omit<ImpactObservationDatasetRecord, 'records'>>>([]);
  const [evaluations, setEvaluations] = useState<
    Array<ImpactEvaluationRecord & { latestResult: ImpactEvaluationResultRecord | null }>
  >([]);
  const [f04Watersheds, setF04Watersheds] = useState<Array<{ watershedId: string; label: string }>>([]);
  const [f04ConnRuns, setF04ConnRuns] = useState<
    Array<{ connectivityId: string; status: string; confidenceCategory: string }>
  >([]);
  const [selectedEvalId, setSelectedEvalId] = useState<string>('');
  const [bundle, setBundle] = useState<EvaluationBundleResponse | null>(null);
  const [loading, setLoading] = useState(true);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const st = await fetchBaciStatus();
      if (st.ok && st.data) setStatusInfo(st.data);
      if (isVerifiedCloud) {
        const [dRes, ivRes, sRes, dsRes, evRes, depRes] = await Promise.all([
          fetchBaciDashboard(),
          listInterventions(),
          listImpactSites(),
          listImpactDatasets(),
          listBaciEvaluations(),
          fetchBaciDependencies(),
        ]);
        if (dRes.ok && dRes.data) setDashboard(dRes.data);
        if (ivRes.ok && ivRes.data) setInterventions(ivRes.data.interventions);
        if (sRes.ok && sRes.data) setSites(sRes.data.sites);
        if (dsRes.ok && dsRes.data) setDatasets(dsRes.data.datasets);
        if (evRes.ok && evRes.data) {
          setEvaluations(evRes.data.evaluations);
          setSelectedEvalId((prev) => prev || evRes.data!.evaluations[0]?.id || '');
        }
        if (depRes.ok && depRes.data) {
          setF04Watersheds(depRes.data.f04Watersheds);
          setF04ConnRuns(depRes.data.f04ConnectivityRuns);
        }
      }
    } catch {
      pushToast({ tone: 'error', message: 'Failed to load BACI evaluation workspace metadata.' });
    } finally {
      setLoading(false);
    }
  }, [isVerifiedCloud, pushToast]);

  const loadSelected = useCallback(async () => {
    if (!isVerifiedCloud || !selectedEvalId) {
      setBundle(null);
      return;
    }
    const res = await getBaciEvaluationDetail(selectedEvalId);
    if (res.ok && res.data) setBundle(res.data);
  }, [isVerifiedCloud, selectedEvalId]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  useEffect(() => {
    void loadSelected();
  }, [loadSelected]);

  const tabs = [
    { id: 'overview', label: 'Overview' },
    { id: 'setup', label: 'Interventions & Sites' },
    { id: 'wizard', label: 'BACI Wizard' },
    { id: 'results', label: 'Results & Statistics' },
    { id: 'assumptions', label: 'Assumptions & Sensitivity' },
    { id: 'history', label: 'History & Reports' },
    { id: 'guide', label: 'Scientific Guide' },
  ];

  const activeEval = bundle?.evaluation ?? evaluations.find((e) => e.id === selectedEvalId) ?? null;

  return (
    <AppShell routeMeta={routeMeta}>
      <div className="space-y-5">
        {/* Header Bar */}
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2 mb-1">
              <Badge text="Causal Evaluation" tone="info" />
              {statusInfo ? (
                statusInfo.engine.available ? (
                  <Badge text={`Python ${statusInfo.engine.pythonVersion || '3.11'} Ready`} tone="success" />
                ) : (
                  <Badge text="Engine Standby" tone="neutral" />
                )
              ) : (
                <Badge text="Checking Engine" tone="neutral" />
              )}
              <Badge
                text={`Water Quality Records: ${statusInfo?.dependencies.f05Measurements.total ?? 0}`}
                tone="neutral"
              />
              <Badge
                text={`Watershed Connectivity: ${statusInfo?.dependencies.f04Connectivity.count ?? 0}`}
                tone="neutral"
              />
            </div>
            <p className="text-sm text-slate-600 mt-1.5 max-w-3xl">
              Scientifically defensible environmental intervention evaluation with multi-model inference (Welch, OLS-HC3,
              CR1 cluster-robust, REML mixed-effects, permutation/bootstrap), assumption checks, hydrological spillover screening,
              sensitivity analyses, and SHA-256 report exports.
            </p>
          </div>
          <Button
            variant="secondary"
            size="sm"
            leadingIcon={<RefreshCw className="h-4 w-4" />}
            onClick={() => {
              void loadAll();
              void loadSelected();
            }}
          >
            Refresh
          </Button>
        </div>

        {!isVerifiedCloud && (
          <Alert
            tone="info"
            title="Read-Only Preview Mode"
            message="Sign in with a verified Firebase account to register interventions, import datasets, execute persisted BACI evaluations, and export SHA-256 reports. Engine status and scientific methodology remain viewable."
          />
        )}

        {/* Active Evaluation Switcher */}
        {evaluations.length > 0 && (
          <div className="max-w-md">
            <Select
              label="Active Evaluation"
              value={selectedEvalId}
              onChange={(e) => setSelectedEvalId(e.target.value)}
              options={evaluations.map((ev) => ({
                value: ev.id,
                label: `${ev.title} (v${ev.version} · ${ev.status})`,
              }))}
            />
          </div>
        )}

        <Tabs items={tabs} activeId={activeTab} onChange={setActiveTab} />

        {activeTab === 'overview' && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <Panel title="Interventions">
                <p className="text-2xl font-semibold text-slate-900">
                  {dashboard?.summary.interventionsCount ?? 0}
                </p>
                <p className="text-xs text-slate-500">
                  {dashboard?.summary.implementedInterventionsCount ?? 0} implemented / monitored
                </p>
              </Panel>
              <Panel title="Monitoring Sites">
                <p className="text-2xl font-semibold text-slate-900">{dashboard?.summary.sitesCount ?? 0}</p>
                <p className="text-xs text-slate-500">Treatment &amp; Control registry</p>
              </Panel>
              <Panel title="BACI Evaluations">
                <p className="text-2xl font-semibold text-slate-900">
                  {dashboard?.summary.evaluationsCount ?? 0}
                </p>
                <p className="text-xs text-slate-500">
                  {dashboard?.summary.completedEvaluationsCount ?? 0} completed ·{' '}
                  {dashboard?.summary.syntheticEvaluationsCount ?? 0} synthetic
                </p>
              </Panel>
              <Panel title="Engine Backend">
                <p className="text-sm font-semibold text-slate-900">
                  {statusInfo?.engine.packages?.statsmodels ? 'Statsmodels + SciPy' : 'Exact NumPy/SciPy REML'}
                </p>
                <p className="text-xs text-slate-500 mt-1">
                  {statusInfo?.dependencies.f11ComparisonEngine.available
                    ? 'Comparison Engine active'
                    : 'Comparison workspace ready'}{' '}
                  ·{' '}
                  <a href="/app/impact/comparison" className="text-[var(--color-text-accent)] underline hover:no-underline">
                    Open Comparison workspace
                  </a>
                </p>
              </Panel>
            </div>

            {!loading && evaluations.length === 0 && (
              <Panel title="Get Started with BACI Evaluation">
                <p className="text-sm text-slate-700 mb-3">
                  1. Register your environmental intervention and Treatment/Control sites in{' '}
                  <strong>Interventions &amp; Sites</strong>. 2. Import observations or query canonical water quality records.
                  3. Configure study windows and run your evaluation in the <strong>BACI Wizard</strong>.
                </p>
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" onClick={() => setActiveTab('setup')}>Open Interventions &amp; Sites</Button>
                  <Button size="sm" variant="secondary" onClick={() => setActiveTab('wizard')}>Open BACI Wizard</Button>
                </div>
              </Panel>
            )}

          </div>
        )}

        {activeTab === 'setup' && (
          <InterventionAndSitesPanel
            interventions={interventions}
            sites={sites}
            datasets={datasets}
            f04Watersheds={f04Watersheds}
            isVerifiedCloud={isVerifiedCloud}
            onRefresh={() => void loadAll()}
          />
        )}

        {activeTab === 'wizard' && (
          <BaciEvaluationWizard
            interventions={interventions}
            sites={sites}
            datasets={datasets}
            f04ConnectivityRuns={f04ConnRuns}
            isVerifiedCloud={isVerifiedCloud}
            onEvaluated={(id) => {
              setSelectedEvalId(id);
              setActiveTab('results');
              void loadAll();
            }}
          />
        )}

        {activeTab === 'results' && (
          <BaciResultsAndStatsPanel
            evaluationId={activeEval?.id || ''}
            parameterCode={activeEval?.parameterCode || ''}
            unit={activeEval?.canonicalUnit || ''}
            result={bundle?.result ?? null}
            isSyntheticTestData={Boolean(activeEval?.isSyntheticTestData)}
          />
        )}

        {activeTab === 'assumptions' && (
          <BaciAssumptionsAndSensitivityPanel
            assumptions={bundle?.assumptions ?? []}
            sensitivityRuns={bundle?.sensitivityRuns ?? []}
            primaryEstimate={bundle?.result?.baciEstimate ?? null}
            unit={activeEval?.canonicalUnit || ''}
          />
        )}

        {activeTab === 'history' && (
          <BaciHistoryAndReportsPanel
            evaluation={activeEval}
            history={bundle?.history ?? []}
            artifacts={bundle?.artifacts ?? []}
            observations={bundle?.observations ?? []}
            onRefresh={() => {
              void loadAll();
              void loadSelected();
            }}
            isVerifiedCloud={isVerifiedCloud}
          />
        )}

        {activeTab === 'guide' && (
          <Panel title="BACI Methodology & Causal Safeguards">
            <Accordion items={GUIDE_ITEMS} />
          </Panel>
        )}
      </div>
    </AppShell>
  );
};
