import React, { useMemo, useState } from 'react';
import { CheckCircle2, Play, ShieldAlert, Sliders, Upload } from 'lucide-react';
import { Alert, Badge, Button, EmptyState, Panel, Select, TextArea, TextField, useToast } from '../../components/ui';
import type {
  DataClassificationLabel,
  ModelCalibrationRecord,
  ModelInputDatasetRecord,
  ModelScenarioRecord,
  ModelValidationRecord,
  WatershedModelRecord,
} from '../../server/digitalTwin/digitalTwinTypes';
import {
  importObservationsOrPollutant,
  runModelCalibration,
  runModelIndependentValidation,
} from './digitalTwinService';

interface Props {
  model: WatershedModelRecord | null;
  datasets: ModelInputDatasetRecord[];
  scenarios: ModelScenarioRecord[];
  calibrations: ModelCalibrationRecord[];
  validations: ModelValidationRecord[];
  isVerifiedCloud: boolean;
  onRefreshModel: () => Promise<void>;
}

const SAMPLE_OBSERVATION_CSV = `timestamp,observed_flow_cms
2026-06-01T00:00:00Z,0.02
2026-06-01T00:30:00Z,0.45
2026-06-01T01:00:00Z,2.35
2026-06-01T01:30:00Z,1.40
2026-06-01T02:00:00Z,0.42
2026-06-01T02:30:00Z,0.12
2026-06-01T03:00:00Z,0.04`;

export const CalibrationAndValidationPanel: React.FC<Props> = ({
  model,
  datasets,
  scenarios,
  calibrations,
  validations,
  isVerifiedCloud,
  onRefreshModel,
}) => {
  const { pushToast } = useToast();

  // Observation import
  const [obsName, setObsName] = useState('Observed Outfall Flow Gauge Series');
  const [obsOrigin, setObsOrigin] = useState<DataClassificationLabel>('USER_PROVIDED_DATA');
  const [obsCsv, setObsCsv] = useState(SAMPLE_OBSERVATION_CSV);
  const [importingObs, setImportingObs] = useState(false);

  // Calibration controls
  const [calScenarioId, setCalScenarioId] = useState(scenarios[0]?.id || '');
  const [calObsId, setCalObsId] = useState('');
  const [calStartIso, setCalStartIso] = useState(model?.config.startIso || '2026-06-01T00:00:00Z');
  const [calEndIso, setCalEndIso] = useState('2026-06-01T01:30:00Z');
  const [calibrating, setCalibrating] = useState(false);

  // Validation controls
  const [valStartIso, setValStartIso] = useState('2026-06-01T01:45:00Z');
  const [valEndIso, setValEndIso] = useState('2026-06-01T03:00:00Z');
  const [valCalId, setValCalId] = useState('');
  const [validating, setValidating] = useState(false);

  const obsDatasets = useMemo(
    () => datasets.filter((d) => d.kind === 'OBSERVED_FLOW' || d.kind === 'OBSERVED_LEVEL'),
    [datasets],
  );

  if (!model) {
    return (
      <Panel title="Calibration & Disjoint Independent Validation">
        <EmptyState
          title="Select a watershed model first"
          reason="Model calibration and independent disjoint-window validation require an active watershed model and imported observed flow/depth measurements."
        />
      </Panel>
    );
  }

  const activeObsId = calObsId || obsDatasets[0]?.id || '';
  const activeScenId = calScenarioId || scenarios[0]?.id || '';

  const handleImportObs = async () => {
    setImportingObs(true);
    try {
      const res = await importObservationsOrPollutant(model.id, {
        kind: 'OBSERVED_FLOW',
        name: obsName.trim(),
        dataOriginLabel: obsOrigin,
        sourceDescription: 'Gauge observations imported for calibration/validation',
        parameterCode: 'FLOW',
        unit: 'm3/s',
        csvText: obsCsv,
      });
      if (!res.ok || !res.data?.dataset) {
        throw new Error(res.error?.message || 'Failed to import observation CSV.');
      }
      setCalObsId(res.data.dataset.id);
      await onRefreshModel();
      pushToast({ tone: 'success', message: `Imported "${res.data.dataset.name}".` });
    } catch (err) {
      pushToast({ tone: 'error', message: err instanceof Error ? err.message : 'Observation import failed.' });
    } finally {
      setImportingObs(false);
    }
  };

  const handleRunCalibration = async () => {
    if (!activeObsId || !activeScenId) {
      pushToast({ tone: 'warning', message: 'Import an observed flow dataset before calibrating.' });
      return;
    }
    setCalibrating(true);
    try {
      const res = await runModelCalibration(model.id, {
        scenarioId: activeScenId,
        observationDatasetId: activeObsId,
        targetVariable: 'OUTFALL_FLOW_CMS',
        calibrateParameters: ['curveNumberDelta', 'imperviousPctDelta', 'conduitRoughnessMultiplier'],
        calibrationPeriod: { startIso: calStartIso, endIso: calEndIso },
      });
      if (!res.ok || !res.data?.calibration) {
        throw new Error(res.error?.message || 'Calibration could not complete.');
      }
      setValCalId(res.data.calibration.id);
      await onRefreshModel();
      pushToast({
        tone: res.data.calibration.status === 'COMPLETED' ? 'success' : 'warning',
        message: `Calibration status: ${res.data.calibration.status}.`,
      });
    } catch (err) {
      pushToast({ tone: 'error', message: err instanceof Error ? err.message : 'Calibration error.' });
    } finally {
      setCalibrating(false);
    }
  };

  const handleRunValidation = async () => {
    if (!activeObsId || !activeScenId) {
      pushToast({ tone: 'warning', message: 'Import an observed flow dataset before running validation.' });
      return;
    }
    setValidating(true);
    try {
      const res = await runModelIndependentValidation(model.id, {
        scenarioId: activeScenId,
        calibrationRunId: valCalId || calibrations[0]?.id || null,
        observationDatasetId: activeObsId,
        targetVariable: 'OUTFALL_FLOW_CMS',
        validationPeriod: { startIso: valStartIso, endIso: valEndIso },
      });
      if (!res.ok || !res.data?.validation) {
        throw new Error(res.error?.message || 'Validation failed.');
      }
      await onRefreshModel();
      pushToast({
        tone: res.data.validation.status === 'INDEPENDENTLY_VALIDATED' ? 'success' : 'warning',
        message: `Validation outcome: ${res.data.validation.status}`,
      });
    } catch (err) {
      pushToast({ tone: 'error', message: err instanceof Error ? err.message : 'Validation failed.' });
    } finally {
      setValidating(false);
    }
  };

  return (
    <div className="space-y-6">
      <Alert
        tone="info"
        title="Strict Calibration & Disjoint Validation Policy"
        message="An uncalibrated SWMM model remains COMPLETED_UNCALIBRATED. SciPy bounded calibration (Curve Number delta, Impervious delta, Manning roughness multiplier) promotes to CALIBRATED only when real/user-provided gauge observations align with the calibration window. INDEPENDENTLY_VALIDATED strictly requires a time window disjoint from calibration."
      />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Step A: Import Observed Flow Gauge CSV */}
        <div className="lg:col-span-4">
          <Panel title="1. Observed Gauge Series">
            <div className="space-y-3">
              <TextField label="Observation Series Name" value={obsName} onChange={(e) => setObsName(e.target.value)} />
              <Select
                label="Data Origin"
                value={obsOrigin}
                onChange={(e) => setObsOrigin(e.target.value as DataClassificationLabel)}
                options={[
                  { value: 'USER_PROVIDED_DATA', label: 'USER_PROVIDED_DATA' },
                  { value: 'REAL_OBSERVATIONAL_DATA', label: 'REAL_OBSERVATIONAL_DATA' },
                  { value: 'SYNTHETIC_TEST_DATA', label: 'SYNTHETIC_TEST_DATA' },
                ]}
              />
              <TextArea label="Observed Flow CSV (m3/s)" value={obsCsv} onChange={(e) => setObsCsv(e.target.value)} />
              <Button
                variant="secondary"
                size="sm"
                isLoading={importingObs}
                disabled={!isVerifiedCloud}
                leadingIcon={<Upload className="h-3.5 w-3.5" />}
                onClick={() => void handleImportObs()}
              >
                Import Observations
              </Button>
            </div>
          </Panel>
        </div>

        {/* Step B: Bounded Parameter Calibration */}
        <div className="lg:col-span-4">
          <Panel title="2. Bounded SciPy Calibration">
            <div className="space-y-3">
              <Select
                label="Scenario"
                value={activeScenId}
                onChange={(e) => setCalScenarioId(e.target.value)}
                options={scenarios.map((s) => ({ value: s.id, label: s.name }))}
              />
              <Select
                label="Observed Flow Dataset"
                value={activeObsId}
                onChange={(e) => setCalObsId(e.target.value)}
                options={[
                  { value: '', label: obsDatasets.length === 0 ? 'Import observed flow first' : 'Select observation...' },
                  ...obsDatasets.map((d) => ({ value: d.id, label: `${d.name} (${d.records.length} pts)` })),
                ]}
              />
              <TextField label="Calibration Start (ISO)" value={calStartIso} onChange={(e) => setCalStartIso(e.target.value)} />
              <TextField label="Calibration End (ISO)" value={calEndIso} onChange={(e) => setCalEndIso(e.target.value)} />
              <Button
                variant="primary"
                size="sm"
                isLoading={calibrating}
                disabled={!isVerifiedCloud || !activeObsId}
                leadingIcon={<Sliders className="h-3.5 w-3.5" />}
                onClick={() => void handleRunCalibration()}
              >
                Run Bounded Calibration
              </Button>
            </div>
          </Panel>
        </div>

        {/* Step C: Disjoint Independent Validation */}
        <div className="lg:col-span-4">
          <Panel title="3. Independent Validation">
            <div className="space-y-3">
              <Select
                label="Reference Calibration"
                isOptional
                value={valCalId || calibrations[0]?.id || ''}
                onChange={(e) => setValCalId(e.target.value)}
                options={[
                  { value: '', label: 'None' },
                  ...calibrations.map((c) => ({ value: c.id, label: `${c.id.slice(0, 12)} (${c.status})` })),
                ]}
              />
              <TextField label="Validation Start (ISO, must be disjoint)" value={valStartIso} onChange={(e) => setValStartIso(e.target.value)} />
              <TextField label="Validation End (ISO)" value={valEndIso} onChange={(e) => setValEndIso(e.target.value)} />
              <Button
                variant="primary"
                size="sm"
                isLoading={validating}
                disabled={!isVerifiedCloud || !activeObsId}
                leadingIcon={<Play className="h-3.5 w-3.5" />}
                onClick={() => void handleRunValidation()}
              >
                Run Independent Validation
              </Button>
            </div>
          </Panel>
        </div>
      </div>

      {/* Calibration & Validation Results History */}
      {(calibrations.length > 0 || validations.length > 0) && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <Panel title="Calibration History & Goodness-of-Fit Metrics">
            {calibrations.length === 0 ? (
              <EmptyState title="No calibration runs yet" reason="Run calibration above to fit bounded SWMM parameters." />
            ) : (
              <div className="space-y-3 text-xs">
                {calibrations.map((c) => (
                  <div key={c.id} className="rounded-lg border border-slate-200 p-3 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="font-mono font-semibold text-slate-900">{c.id}</span>
                      <Badge text={c.status} tone={c.status === 'COMPLETED' ? 'success' : 'warning'} size="sm" />
                    </div>
                    <p className="font-mono text-[11px] text-slate-700">
                      Optimized: CN {c.optimizedParameters.curveNumberDelta} · Imp {c.optimizedParameters.imperviousPctDelta} · Rough x
                      {c.optimizedParameters.conduitRoughnessMultiplier}
                    </p>
                    <div className="grid grid-cols-3 gap-2 rounded bg-slate-50 p-2 font-mono text-[11px]">
                      <span>RMSE: {c.metrics.rmse ?? 'N/A'}</span>
                      <span>MAE: {c.metrics.mae ?? 'N/A'}</span>
                      <span>NSE: {c.metrics.nse ?? 'N/A'}</span>
                      <span>R2: {c.metrics.rSquared ?? 'N/A'}</span>
                      <span>PBIAS: {c.metrics.percentBias ?? 'N/A'}%</span>
                      <span>Peak Err: {c.metrics.peakFlowErrorPct ?? 'N/A'}%</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Panel>

          <Panel title="Independent Validation Records">
            {validations.length === 0 ? (
              <EmptyState title="No independent validations yet" reason="Run validation over a disjoint time window." />
            ) : (
              <div className="space-y-3 text-xs">
                {validations.map((v) => (
                  <div key={v.id} className="rounded-lg border border-slate-200 p-3 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="font-mono font-semibold text-slate-900">{v.id}</span>
                      <Badge
                        text={v.status}
                        tone={v.status === 'INDEPENDENTLY_VALIDATED' ? 'success' : 'error'}
                        size="sm"
                      />
                    </div>
                    <div className="flex items-center gap-1.5 text-slate-700">
                      {v.isDisjointFromCalibration ? (
                        <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                      ) : (
                        <ShieldAlert className="h-3.5 w-3.5 text-red-600" />
                      )}
                      <span>
                        Disjoint from Calibration: <strong>{v.isDisjointFromCalibration ? 'YES' : 'NO (Overlap Refused)'}</strong>
                      </span>
                    </div>
                    <div className="grid grid-cols-3 gap-2 rounded bg-slate-50 p-2 font-mono text-[11px]">
                      <span>RMSE: {v.metrics.rmse ?? 'N/A'}</span>
                      <span>NSE: {v.metrics.nse ?? 'N/A'}</span>
                      <span>PBIAS: {v.metrics.percentBias ?? 'N/A'}%</span>
                    </div>
                    {v.limitations.length > 0 && (
                      <p className="text-[11px] text-amber-800">{v.limitations.join(' ')}</p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </Panel>
        </div>
      )}
    </div>
  );
};
