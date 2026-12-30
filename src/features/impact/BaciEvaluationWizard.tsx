import React, { useState } from 'react';
import { Play } from 'lucide-react';
import { Button, Panel, Select, useToast } from '../../components/ui';
import type {
  ImpactObservationDatasetRecord,
  ImpactSiteRecord,
  InterventionRecord,
} from '../../server/impact/impactTypes';
import { runBaciEvaluation } from './baciService';

interface Props {
  interventions: InterventionRecord[];
  sites: ImpactSiteRecord[];
  datasets: Array<Omit<ImpactObservationDatasetRecord, 'records'>>;
  f04ConnectivityRuns: Array<{ connectivityId: string; status: string; confidenceCategory: string }>;
  isVerifiedCloud: boolean;
  onEvaluated: (evaluationId: string) => void;
}

export const BaciEvaluationWizard: React.FC<Props> = ({
  interventions,
  sites,
  datasets,
  f04ConnectivityRuns,
  isVerifiedCloud,
  onEvaluated,
}) => {
  const { pushToast } = useToast();
  const [title, setTitle] = useState('');
  const [interventionId, setInterventionId] = useState('');
  const [parameterCode, setParameterCode] = useState('bod');
  const [canonicalUnit, setCanonicalUnit] = useState('mg/L');
  const [beforeStart, setBeforeStart] = useState('2025-01-01T00:00:00Z');
  const [beforeEnd, setBeforeEnd] = useState('2025-01-31T23:59:59Z');
  const [afterStart, setAfterStart] = useState('2025-03-01T00:00:00Z');
  const [afterEnd, setAfterEnd] = useState('2025-03-31T23:59:59Z');
  const [transitionStart, setTransitionStart] = useState('2025-02-01T00:00:00Z');
  const [transitionEnd, setTransitionEnd] = useState('2025-02-28T23:59:59Z');
  const [excludeTransition, setExcludeTransition] = useState(true);
  const [preferredModel, setPreferredModel] = useState('AUTO');
  const [outlierMethod, setOutlierMethod] = useState<'NONE' | 'IQR' | 'ZSCORE'>('NONE');
  const [includeF05, setIncludeF05] = useState(true);
  const [selectedDatasets, setSelectedDatasets] = useState<string[]>([]);
  const [treatmentSiteIds, setTreatmentSiteIds] = useState<string[]>([]);
  const [controlSiteIds, setControlSiteIds] = useState<string[]>([]);
  const [f04ConnId, setF04ConnId] = useState('');
  const [confounderNote, setConfounderNote] = useState('');
  const [randomSeed, setRandomSeed] = useState(42);
  const [running, setRunning] = useState(false);

  const toggle = (list: string[], id: string, setter: (v: string[]) => void) => {
    setter(list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
  };

  const handleRun = async (e: React.FormEvent) => {
    e.preventDefault();
    const ivId = interventionId || interventions[0]?.id;
    if (!ivId) {
      pushToast({ tone: 'error', message: 'Register or select an intervention first.' });
      return;
    }
    if (treatmentSiteIds.length === 0 || controlSiteIds.length === 0) {
      pushToast({ tone: 'error', message: 'Select at least one Treatment and one Control site.' });
      return;
    }
    setRunning(true);
    try {
      const res = await runBaciEvaluation({
        interventionId: ivId,
        title: title || `${parameterCode.toUpperCase()} BACI Evaluation`,
        parameterCode,
        canonicalUnit,
        studyPeriods: {
          beforeStart,
          beforeEnd,
          afterStart,
          afterEnd,
          transitionPeriods: excludeTransition
            ? [{ startAt: transitionStart, endAt: transitionEnd, label: 'Implementation Transition' }]
            : [],
        },
        siteAssignments: [
          ...treatmentSiteIds.map((siteId) => ({ siteId, siteGroup: 'TREATMENT' as const })),
          ...controlSiteIds.map((siteId) => ({ siteId, siteGroup: 'CONTROL' as const })),
        ],
        datasetIds: selectedDatasets,
        includeF05Canonical: includeF05,
        preferredModel,
        alpha: 0.05,
        outlierMethod,
        outlierThreshold: outlierMethod === 'IQR' ? 1.5 : 3.0,
        excludeWarnings: false,
        excludeExpiredCalibration: false,
        timeSeriesFrequency: 'W',
        randomSeed,
        f04ConnectivityId: f04ConnId || null,
        confounders: confounderNote.trim() ? [{ category: 'FIELD_CONTEXT', note: confounderNote.trim() }] : [],
      });
      if (!res.ok) {
        pushToast({ tone: 'error', message: res.error?.message || 'BACI evaluation failed.' });
      } else {
        pushToast({ tone: 'success', message: `Completed BACI evaluation "${res.data?.evaluation.title}".` });
        if (res.data?.evaluation.id) onEvaluated(res.data.evaluation.id);
      }
    } finally {
      setRunning(false);
    }
  };

  return (
    <Panel title="New BACI Evaluation Wizard">
      <form onSubmit={handleRun} className="space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <input
            type="text"
            placeholder="Evaluation title"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            required
            className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
          />
          <Select
            label="Intervention"
            value={interventionId || interventions[0]?.id || ''}
            onChange={(e) => setInterventionId(e.target.value)}
            options={
              interventions.length
                ? interventions.map((iv) => ({ value: iv.id, label: `${iv.title} (${iv.status})` }))
                : [{ value: '', label: 'No interventions registered' }]
            }
          />
        </div>

        <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
          <Select
            label="Parameter"
            value={parameterCode}
            onChange={(e) => {
              const p = e.target.value;
              setParameterCode(p);
              if (p === 'ph') setCanonicalUnit('pH');
              else if (p === 'turbidity') setCanonicalUnit('NTU');
              else if (p === 'pm25') setCanonicalUnit('ug/m3');
              else setCanonicalUnit('mg/L');
            }}
            options={[
              { value: 'bod', label: 'BOD (lower is better)' },
              { value: 'cod', label: 'COD (lower is better)' },
              { value: 'do', label: 'DO (higher is better)' },
              { value: 'tss', label: 'TSS (lower is better)' },
              { value: 'nitrate', label: 'Nitrate (lower is better)' },
              { value: 'turbidity', label: 'Turbidity (lower is better)' },
              { value: 'ph', label: 'pH (optimal 6.5–8.5)' },
              { value: 'pm25', label: 'PM2.5 (lower is better)' },
            ]}
          />
          <input
            type="text"
            value={canonicalUnit}
            onChange={(e) => setCanonicalUnit(e.target.value)}
            placeholder="Canonical Unit"
            className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
          />
          <Select
            label="Statistical Model"
            value={preferredModel}
            onChange={(e) => setPreferredModel(e.target.value)}
            options={[
              { value: 'AUTO', label: 'Auto-select (LMM for ≥3 sites)' },
              { value: 'BACI_FOUR_CELL_WELCH', label: '4-Cell Welch t-interval' },
              { value: 'OLS_DID_HC3', label: 'OLS DiD (HC3 robust SE)' },
              { value: 'CLUSTER_ROBUST_DID', label: 'Cluster-Robust DiD (CR1)' },
              { value: 'LMM_RANDOM_INTERCEPT', label: 'REML Mixed-Effects (LMM)' },
              { value: 'NONPARAMETRIC_RESAMPLING', label: 'Permutation + Bootstrap' },
            ]}
          />
          <Select
            label="Outlier Rule"
            value={outlierMethod}
            onChange={(e) => setOutlierMethod(e.target.value as 'NONE' | 'IQR' | 'ZSCORE')}
            options={[
              { value: 'NONE', label: 'Retain all valid points' },
              { value: 'IQR', label: 'Documented 1.5×IQR per cell' },
              { value: 'ZSCORE', label: 'Modified Z > 3.0 per cell' },
            ]}
          />
        </div>

        {/* Study Period Windows */}
        <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-2">
          <p className="text-xs font-semibold uppercase text-slate-600">Non-Overlapping Study Periods (UTC ISO-8601)</p>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-2 text-xs">
            <label className="space-y-1">
              <span>Before Start</span>
              <input value={beforeStart} onChange={(e) => setBeforeStart(e.target.value)} className="w-full rounded border border-slate-300 px-2 py-1.5 font-mono" />
            </label>
            <label className="space-y-1">
              <span>Before End</span>
              <input value={beforeEnd} onChange={(e) => setBeforeEnd(e.target.value)} className="w-full rounded border border-slate-300 px-2 py-1.5 font-mono" />
            </label>
            <label className="space-y-1">
              <span>After Start</span>
              <input value={afterStart} onChange={(e) => setAfterStart(e.target.value)} className="w-full rounded border border-slate-300 px-2 py-1.5 font-mono" />
            </label>
            <label className="space-y-1">
              <span>After End</span>
              <input value={afterEnd} onChange={(e) => setAfterEnd(e.target.value)} className="w-full rounded border border-slate-300 px-2 py-1.5 font-mono" />
            </label>
          </div>
          <label className="flex items-center gap-2 text-xs text-slate-700 pt-1">
            <input type="checkbox" checked={excludeTransition} onChange={(e) => setExcludeTransition(e.target.checked)} />
            Exclude implementation transition period
          </label>
          {excludeTransition && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-xs">
              <input value={transitionStart} onChange={(e) => setTransitionStart(e.target.value)} className="rounded border border-slate-300 px-2 py-1.5 font-mono" />
              <input value={transitionEnd} onChange={(e) => setTransitionEnd(e.target.value)} className="rounded border border-slate-300 px-2 py-1.5 font-mono" />
            </div>
          )}
        </div>

        {/* Sites Assignment */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div className="rounded-lg border border-slate-200 p-3 space-y-1.5">
            <p className="text-xs font-semibold uppercase text-sky-700">Treatment Sites</p>
            {sites.length === 0 && <p className="text-xs text-slate-500">Register sites first in Interventions & Sites.</p>}
            {sites.map((s) => (
              <label key={`t-${s.id}`} className="flex items-center gap-2 text-xs text-slate-700">
                <input
                  type="checkbox"
                  checked={treatmentSiteIds.includes(s.id)}
                  onChange={() => {
                    toggle(treatmentSiteIds, s.id, setTreatmentSiteIds);
                    setControlSiteIds((prev) => prev.filter((x) => x !== s.id));
                  }}
                />
                <strong>{s.siteCode}</strong> — {s.name}
              </label>
            ))}
          </div>
          <div className="rounded-lg border border-slate-200 p-3 space-y-1.5">
            <p className="text-xs font-semibold uppercase text-slate-700">Control Sites</p>
            {sites.length === 0 && <p className="text-xs text-slate-500">Register sites first in Interventions & Sites.</p>}
            {sites.map((s) => (
              <label key={`c-${s.id}`} className="flex items-center gap-2 text-xs text-slate-700">
                <input
                  type="checkbox"
                  checked={controlSiteIds.includes(s.id)}
                  onChange={() => {
                    toggle(controlSiteIds, s.id, setControlSiteIds);
                    setTreatmentSiteIds((prev) => prev.filter((x) => x !== s.id));
                  }}
                />
                <strong>{s.siteCode}</strong> — {s.name} ({s.hydrologicalPosition.replace(/_/g, ' ')})
              </label>
            ))}
          </div>
        </div>

        {/* Data Sources & Watershed Connectivity */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div className="rounded-lg border border-slate-200 p-3 space-y-1.5">
            <p className="text-xs font-semibold uppercase text-slate-600">Observation Sources</p>
            <label className="flex items-center gap-2 text-xs text-slate-700">
              <input type="checkbox" checked={includeF05} onChange={(e) => setIncludeF05(e.target.checked)} />
              Query canonical water quality <code>environmental_measurements</code>
            </label>
            {datasets.map((d) => (
              <label key={d.id} className="flex items-center gap-2 text-xs text-slate-700">
                <input
                  type="checkbox"
                  checked={selectedDatasets.includes(d.id)}
                  onChange={() => toggle(selectedDatasets, d.id, setSelectedDatasets)}
                />
                {d.name} ({d.recordCount} rows{d.isSyntheticTestData ? ', SYNTHETIC' : ''})
              </label>
            ))}
          </div>
          <div className="rounded-lg border border-slate-200 p-3 space-y-2">
            {f04ConnectivityRuns.length > 0 && (
              <Select
                label="Hydrological Spillover Connectivity Check"
                value={f04ConnId}
                onChange={(e) => setF04ConnId(e.target.value)}
                options={[
                  { value: '', label: 'None linked' },
                  ...f04ConnectivityRuns.map((c) => ({ value: c.connectivityId, label: `${c.connectivityId} (${c.status})` })),
                ]}
              />
            )}
            <input
              type="text"
              placeholder="Document potential confounders (rainfall, discharge, seasonality)"
              value={confounderNote}
              onChange={(e) => setConfounderNote(e.target.value)}
              className="w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs"
            />
            <label className="flex items-center gap-2 text-xs text-slate-600">
              <span>Deterministic Seed:</span>
              <input
                type="number"
                value={randomSeed}
                onChange={(e) => setRandomSeed(Number(e.target.value) || 42)}
                className="w-24 rounded border border-slate-300 px-2 py-1 font-mono"
              />
            </label>
          </div>
        </div>

        <Button
          type="submit"
          leadingIcon={<Play className="h-4 w-4" />}
          disabled={!isVerifiedCloud || running}
        >
          {running ? 'Running Python BACI Engine…' : 'Run BACI Evaluation'}
        </Button>
      </form>
    </Panel>
  );
};
