import React, { useState } from 'react';
import { ArrowLeft, ArrowRight, CheckCircle2, CloudRain, Droplets, Layers, Play, ShieldAlert } from 'lucide-react';
import { Alert, Badge, Button, Checkbox, Panel, Select, Stepper, TextArea, TextField, useToast } from '../../components/ui';
import type {
  DataClassificationLabel,
  DrainageOriginType,
  FlowRoutingMethod,
  InfiltrationMethod,
} from '../../server/digitalTwin/digitalTwinTypes';
import {
  createWatershedModel,
  importObservationsOrPollutant,
  importRainfallCsvOrSeries,
  linkF04WatershedToModel,
  saveModelScenario,
  type DigitalTwinDependenciesResponse,
  type DigitalTwinStatusResponse,
} from './digitalTwinService';

interface Props {
  statusInfo: DigitalTwinStatusResponse | null;
  depsData: DigitalTwinDependenciesResponse | null;
  isVerifiedCloud: boolean;
  onModelCreated: (modelId: string) => void;
}

const WIZARD_STEPS = [
  { id: 'info', label: '1. Project Info', description: 'Title, region & notes' },
  { id: 'area', label: '2. Study Area', description: 'Preset or custom catchment' },
  { id: 'watershed', label: '3. Watershed', description: 'Delineated basin or polygon' },
  { id: 'drainage', label: '4. Drainage Provenance', description: 'Network origin & assumptions' },
  { id: 'rainfall', label: '5. Rainfall Input', description: 'CSV, unit & synthetic storm' },
  { id: 'pollutant', label: '6. Pollutant', description: 'TSS/BOD/COD or none' },
  { id: 'physics', label: '7. SWMM Physics', description: 'Infiltration & routing' },
  { id: 'review', label: '8. Validate & Create', description: 'Pre-flight check & save' },
];

const SAMPLE_RAINFALL_CSV = `timestamp,intensity_mm_hr
2026-06-01T00:00:00Z,6.0
2026-06-01T00:15:00Z,18.0
2026-06-01T00:30:00Z,42.0
2026-06-01T00:45:00Z,64.0
2026-06-01T01:00:00Z,48.0
2026-06-01T01:15:00Z,28.0
2026-06-01T01:30:00Z,14.0
2026-06-01T01:45:00Z,8.0
2026-06-01T02:00:00Z,4.0`;

export const ModelCreationWizard: React.FC<Props> = ({
  statusInfo,
  depsData,
  isVerifiedCloud,
  onModelCreated,
}) => {
  const { pushToast } = useToast();
  const [stepIdx, setStepIdx] = useState(0);
  const [submitting, setSubmitting] = useState(false);

  // Step 1-3
  const [name, setName] = useState('Buriganga–Turag Urban Twin');
  const [studyArea, setStudyArea] = useState('Buriganga–Turag Confluence Urban Sub-Basin');
  const [description, setDescription] = useState(
    'Urban watershed runoff, drainage capacity, and pollutant loading digital twin model.',
  );
  const [presetId, setPresetId] = useState('buriganga-turag');
  const [f04WatershedId, setF04WatershedId] = useState('');
  const [f03AnalysisRunId, setF03AnalysisRunId] = useState('');
  const [crsEpsg, setCrsEpsg] = useState('4326');
  const [customBoundaryJson, setCustomBoundaryJson] = useState('');

  // Step 4
  const [drainageOrigin, setDrainageOrigin] = useState<DrainageOriginType>('CONCEPTUAL_USER_NETWORK');
  const [deriveFromF04, setDeriveFromF04] = useState(false);

  // Step 5
  const [rainMode, setRainMode] = useState<'csv' | 'synthetic' | 'none'>('synthetic');
  const [rainName, setRainName] = useState('SYNTHETIC Monsoon Design Storm (60 mm / 3 hr)');
  const [rainOrigin, setRainOrigin] = useState<DataClassificationLabel>('SYNTHETIC_TEST_DATA');
  const [rainUnit, setRainUnit] = useState('mm/hr');
  const [rainResolutionMin, setRainResolutionMin] = useState('15');
  const [allowInterpolation, setAllowInterpolation] = useState(false);
  const [rainCsv, setRainCsv] = useState(SAMPLE_RAINFALL_CSV);
  const [stormDepthMm, setStormDepthMm] = useState('60');
  const [stormDurationMin, setStormDurationMin] = useState('180');
  const [stormProfile, setStormProfile] = useState<'TRIANGULAR_CHICAGO' | 'UNIFORM' | 'FRONT_LOADED' | 'BACK_LOADED'>(
    'TRIANGULAR_CHICAGO',
  );

  // Step 6
  const [pollEnabled, setPollEnabled] = useState(true);
  const [pollCode, setPollCode] = useState<'TSS' | 'BOD' | 'COD' | 'TN' | 'TP'>('TSS');
  const [pollEmcMgL, setPollEmcMgL] = useState('110');
  const [pollDecayPerDay, setPollDecayPerDay] = useState('0.1');
  const [selectedF05Ids, setSelectedF05Ids] = useState<string[]>([]);

  // Step 7
  const [infiltrationMethod, setInfiltrationMethod] = useState<InfiltrationMethod>('CURVE_NUMBER');
  const [flowRoutingMethod, setFlowRoutingMethod] = useState<FlowRoutingMethod>('KINWAVE');
  const [rainfallStepMin, setRainfallStepMin] = useState('15');
  const [routingStepSec, setRoutingStepSec] = useState('30');
  const [evaporationMmPerDay, setEvaporationMmPerDay] = useState('2.0');
  const [massBalanceTolerancePct, setMassBalanceTolerancePct] = useState('2.0');

  const presets = statusInfo?.presets ?? [];
  const f04Options = depsData?.f04Watersheds ?? [];
  const f03Options = depsData?.f03Runs ?? [];
  const f05PollutantCandidates = (depsData?.f05Measurements ?? []).filter((m) =>
    ['TSS', 'BOD', 'COD', 'TN', 'TP', 'NITRATE', 'PHOSPHATE'].includes(m.parameter.toUpperCase()),
  );

  const handlePresetChange = (id: string) => {
    setPresetId(id);
    const p = presets.find((x) => x.id === id);
    if (p) {
      setStudyArea(p.studyArea);
      setName(`${p.studyArea.split(' ')[0]} Digital Twin`);
      setDrainageOrigin(p.drainageOrigin);
    }
  };

  const handleCreate = async () => {
    if (!isVerifiedCloud) {
      pushToast({ message: 'Authentication required: Sign in with a verified cloud account.', tone: 'error' });
      return;
    }
    setSubmitting(true);
    try {
      let parsedBoundary = null;
      if (customBoundaryJson.trim()) {
        parsedBoundary = JSON.parse(customBoundaryJson.trim());
      }

      const res = await createWatershedModel({
        name: name.trim(),
        studyArea: studyArea.trim(),
        description: description.trim(),
        crsEpsg: Number(crsEpsg) || 4326,
        presetId: presetId || undefined,
        f04WatershedId: f04WatershedId || null,
        f03AnalysisRunId: f03AnalysisRunId || null,
        boundaryGeoJson: parsedBoundary,
        config: {
          infiltrationMethod,
          flowRoutingMethod,
          rainfallStepMin: Number(rainfallStepMin) || 15,
          routingStepSec: Number(routingStepSec) || 30,
          reportStepMin: Number(rainfallStepMin) || 15,
          evaporationMmPerDay: Number(evaporationMmPerDay) || 0,
          massBalanceTolerancePct: Number(massBalanceTolerancePct) || 2.0,
        },
      });

      if (!res.ok || !res.data?.model) {
        throw new Error(res.error?.message || 'Failed to create watershed model.');
      }

      const model = res.data.model;
      const baseScenario = res.data.scenarios?.[0];

      if (deriveFromF04 && f04WatershedId) {
        await linkF04WatershedToModel(model.id, f04WatershedId);
      }

      let rainfallDatasetId: string | null = null;
      let hypotheticalRainfall = null;

      if (rainMode === 'csv' && rainCsv.trim()) {
        const rainRes = await importRainfallCsvOrSeries(model.id, {
          name: rainName.trim() || 'Imported Rainfall Series',
          dataOriginLabel: rainOrigin,
          sourceDescription: 'Imported during Model Creation Wizard',
          unit: rainUnit,
          temporalResolutionMin: Number(rainResolutionMin) || 15,
          allowInterpolation,
          csvText: rainCsv,
        });
        if (!rainRes.ok || !rainRes.data?.dataset) {
          throw new Error(rainRes.error?.message || 'Rainfall import failed.');
        }
        rainfallDatasetId = rainRes.data.dataset.id;
      } else if (rainMode === 'synthetic') {
        hypotheticalRainfall = {
          label: rainName.trim() || 'Synthetic Design Storm',
          isScenarioAssumption: true as const,
          durationMinutes: Number(stormDurationMin) || 180,
          stepMinutes: Number(rainfallStepMin) || 15,
          peakIntensityMmHr: Math.round(((Number(stormDepthMm) || 60) / ((Number(stormDurationMin) || 180) / 60)) * 2.2),
          totalDepthMm: Number(stormDepthMm) || 60,
          distributionProfile: stormProfile,
          returnPeriodNote: 'User-specified synthetic test storm (no local IDF frequency curve implied).',
          returnPeriodSupportedByEvidence: false,
        };
      }

      let pollutantDatasetId: string | null = null;
      if (pollEnabled && selectedF05Ids.length > 0) {
        const obsRes = await importObservationsOrPollutant(model.id, {
          kind: 'F05_WATER_QUALITY_IMPORT',
          name: `${pollCode} Observation Series`,
          dataOriginLabel: 'REAL_OBSERVATIONAL_DATA',
          sourceDescription: 'Imported non-rejected records from EcoSphere Water Quality Lab',
          parameterCode: pollCode,
          unit: 'mg/L',
          f05MeasurementIds: selectedF05Ids,
        });
        if (obsRes.ok && obsRes.data?.dataset) {
          pollutantDatasetId = obsRes.data.dataset.id;
        }
      }

      if (baseScenario) {
        await saveModelScenario(model.id, {
          scenarioId: baseScenario.id,
          name: 'Baseline Scenario',
          scenarioType: 'BASELINE',
          description: 'Initial baseline watershed simulation scenario.',
          rainfallDatasetId,
          pollutantDatasetId,
          hypotheticalRainfall,
          pollutantConfig: pollEnabled
            ? {
                pollutantCode: pollCode,
                pollutantName: pollCode,
                concentrationDatasetId: pollutantDatasetId,
                concentrationSource: pollutantDatasetId ? 'REAL_OBSERVATIONAL_DATA' : 'ASSUMED_MODEL_PARAMETER',
                assumedEmcMgL: pollutantDatasetId ? null : Number(pollEmcMgL) || null,
                firstOrderDecayPerDay: Number(pollDecayPerDay) || 0,
                useSwmmQualityRouting: true,
                f05MeasurementIds: selectedF05Ids,
              }
            : null,
        });
      }

      pushToast({
        message: `Digital Twin model created: ${model.name} is ready in your workspace.`,
        tone: 'success',
      });
      onModelCreated(model.id);
    } catch (err) {
      pushToast({
        message: `Model creation failed: ${err instanceof Error ? err.message : 'Unable to create model.'}`,
        tone: 'error',
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      <div className="lg:col-span-4">
        <Panel title="Guided Modeling Workflow">
          <div className="hidden lg:block">
            <Stepper steps={WIZARD_STEPS} currentIndex={stepIdx} onStepSelect={setStepIdx} variant="side" />
          </div>
          <div className="lg:hidden">
            <Stepper steps={WIZARD_STEPS} currentIndex={stepIdx} onStepSelect={setStepIdx} variant="compact" />
          </div>
        </Panel>
      </div>

      <div className="lg:col-span-8">
        <Panel
          title={WIZARD_STEPS[stepIdx].label}
          eyebrow="Environmental Digital Twin Setup"
          footer={
            <div className="flex flex-wrap items-center justify-between gap-3">
              <Button
                variant="secondary"
                size="sm"
                leadingIcon={<ArrowLeft className="h-4 w-4" />}
                onClick={() => setStepIdx((s) => Math.max(0, s - 1))}
                disabled={stepIdx === 0 || submitting}
              >
                Previous
              </Button>
              {stepIdx < WIZARD_STEPS.length - 1 ? (
                <Button
                  variant="primary"
                  size="sm"
                  trailingIcon={<ArrowRight className="h-4 w-4" />}
                  onClick={() => setStepIdx((s) => Math.min(WIZARD_STEPS.length - 1, s + 1))}
                >
                  Next Step
                </Button>
              ) : (
                <Button
                  variant="primary"
                  size="md"
                  leadingIcon={<Play className="h-4 w-4" />}
                  onClick={handleCreate}
                  isLoading={submitting}
                  disabled={!isVerifiedCloud}
                >
                  Create Digital Twin Model
                </Button>
              )}
            </div>
          }
        >
          {stepIdx === 0 && (
            <div className="space-y-4">
              <TextField label="Model Name" value={name} onChange={(e) => setName(e.target.value)} />
              <TextField label="Study Area / Basin Name" value={studyArea} onChange={(e) => setStudyArea(e.target.value)} />
              <TextArea
                label="Scientific Scope & Notes"
                isOptional
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
            </div>
          )}

          {stepIdx === 1 && (
            <div className="space-y-4">
              <Select
                label="Study Area Preset or Blank Custom Catchment"
                value={presetId}
                onChange={(e) => handlePresetChange(e.target.value)}
                options={[
                  ...presets.map((p) => ({ value: p.id, label: `${p.label} (${p.region})` })),
                  { value: '', label: 'Custom Catchment (configure drainage manually after creation)' },
                ]}
              />
              {presetId && (
                <Alert
                  tone="info"
                  title="Preset Provenance Transparency"
                  message={
                    presets.find((p) => p.id === presetId)?.description ||
                    'Preset uses conceptual drainage parameters labeled ASSUMED_MODEL_PARAMETER.'
                  }
                />
              )}
            </div>
          )}

          {stepIdx === 2 && (
            <div className="space-y-4">
              <Select
                label="Link Delineated Watershed from Hydrology Engine"
                isOptional
                value={f04WatershedId}
                onChange={(e) => setF04WatershedId(e.target.value)}
                options={[
                  { value: '', label: f04Options.length === 0 ? 'No saved watersheds in DB (use preset or GeoJSON)' : 'None (use preset/custom polygon)' },
                  ...f04Options.map((w) => ({
                    value: w.watershedId,
                    label: `${w.label} (${w.areaKm2.toFixed(2)} km2 · ${w.demProviderId})`,
                  })),
                ]}
              />
              <Select
                label="Link Land-Cover / Impervious Analysis from Satellite Engine"
                isOptional
                value={f03AnalysisRunId}
                onChange={(e) => setF03AnalysisRunId(e.target.value)}
                options={[
                  { value: '', label: f03Options.length === 0 ? 'No saved satellite runs in DB' : 'None' },
                  ...f03Options.map((r) => ({
                    value: r.id,
                    label: `${r.title} (${r.analysisType} · ${r.areaKm2.toFixed(2)} km2)`,
                  })),
                ]}
              />
              <TextField
                label="Coordinate Reference System (EPSG)"
                value={crsEpsg}
                onChange={(e) => setCrsEpsg(e.target.value)}
                hint="PyProj validates CRS transformations and WGS84 geodesic catchment area."
              />
              <TextArea
                label="Custom Watershed Boundary GeoJSON Polygon"
                isOptional
                value={customBoundaryJson}
                onChange={(e) => setCustomBoundaryJson(e.target.value)}
                hint="Leave blank to keep the selected preset or linked watershed boundary."
              />
            </div>
          )}

          {stepIdx === 3 && (
            <div className="space-y-4">
              <Select
                label="Drainage Network Provenance Classification"
                value={drainageOrigin}
                onChange={(e) => setDrainageOrigin(e.target.value as DrainageOriginType)}
                options={[
                  { value: 'CONCEPTUAL_USER_NETWORK', label: 'CONCEPTUAL_USER_NETWORK (User/Preset Conceptual Model)' },
                  { value: 'DEM_DERIVED_DRAINAGE_NETWORK', label: 'DEM_DERIVED_DRAINAGE_NETWORK (Surface Flow Channels)' },
                  { value: 'IMPORTED_DRAINAGE_NETWORK', label: 'IMPORTED_DRAINAGE_NETWORK (External GIS/SWMM Import)' },
                  { value: 'SURVEYED_DRAINAGE_NETWORK', label: 'SURVEYED_DRAINAGE_NETWORK (Field-Surveyed Municipal Sewers)' },
                ]}
              />
              {f04WatershedId && (
                <Checkbox
                  label="Automatically derive open-channel nodes and conduits from the linked stream network"
                  description="Labels all derived channels as DEM_DERIVED_DRAINAGE_NETWORK (surface channels only; underground sewers are not assumed)."
                  checked={deriveFromF04}
                  onChange={setDeriveFromF04}
                />
              )}
              <Alert
                tone="warning"
                title="Drainage Fidelity Rule"
                message="You can edit individual nodes, conduits, outfalls, and subcatchments immediately after creation in the Scenarios & Simulator tab. EcoSphere never presents conceptual or DEM-derived channels as surveyed municipal sewers."
              />
            </div>
          )}

          {stepIdx === 4 && (
            <div className="space-y-4">
              <Select
                label="Initial Baseline Rainfall Source"
                value={rainMode}
                onChange={(e) => setRainMode(e.target.value as 'csv' | 'synthetic' | 'none')}
                options={[
                  { value: 'synthetic', label: 'Explicit Hypothetical Design Storm (SYNTHETIC_TEST_DATA)' },
                  { value: 'csv', label: 'Import Rainfall CSV Time Series (validated by Pandas/NumPy)' },
                  { value: 'none', label: 'Do not attach rainfall yet (simulation stays blocked until supplied)' },
                ]}
              />
              {rainMode !== 'none' && (
                <TextField label="Rainfall / Storm Label" value={rainName} onChange={(e) => setRainName(e.target.value)} />
              )}
              {rainMode === 'synthetic' && (
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                  <TextField label="Total Storm Depth (mm)" value={stormDepthMm} onChange={(e) => setStormDepthMm(e.target.value)} />
                  <TextField label="Duration (minutes)" value={stormDurationMin} onChange={(e) => setStormDurationMin(e.target.value)} />
                  <Select
                    label="Hyetograph Profile"
                    value={stormProfile}
                    onChange={(e) => setStormProfile(e.target.value as typeof stormProfile)}
                    options={[
                      { value: 'TRIANGULAR_CHICAGO', label: 'Triangular / Chicago Peak' },
                      { value: 'FRONT_LOADED', label: 'Front-Loaded Exponential' },
                      { value: 'BACK_LOADED', label: 'Back-Loaded Exponential' },
                      { value: 'UNIFORM', label: 'Uniform Intensity' },
                    ]}
                  />
                </div>
              )}
              {rainMode === 'csv' && (
                <div className="space-y-3">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <Select
                      label="Data Origin Label"
                      value={rainOrigin}
                      onChange={(e) => setRainOrigin(e.target.value as DataClassificationLabel)}
                      options={[
                        { value: 'USER_PROVIDED_DATA', label: 'USER_PROVIDED_DATA' },
                        { value: 'REAL_OBSERVATIONAL_DATA', label: 'REAL_OBSERVATIONAL_DATA' },
                        { value: 'SYNTHETIC_TEST_DATA', label: 'SYNTHETIC_TEST_DATA' },
                      ]}
                    />
                    <Select
                      label="Input Unit (Depth vs Intensity)"
                      value={rainUnit}
                      onChange={(e) => setRainUnit(e.target.value)}
                      options={[
                        { value: 'mm/hr', label: 'mm/hr (Intensity)' },
                        { value: 'mm', label: 'mm (Depth per step)' },
                        { value: 'in/hr', label: 'in/hr (Intensity)' },
                        { value: 'in', label: 'in (Depth per step)' },
                      ]}
                    />
                    <TextField label="Expected Step (min)" value={rainResolutionMin} onChange={(e) => setRainResolutionMin(e.target.value)} />
                  </div>
                  <Checkbox
                    label="Allow explicit linear temporal interpolation across missing intervals (if completeness >= 50%)"
                    description="When unchecked, any missing timestamp interval blocks simulation rather than silently filling gaps."
                    checked={allowInterpolation}
                    onChange={setAllowInterpolation}
                  />
                  <TextArea
                    label="Rainfall CSV (timestamp, value)"
                    value={rainCsv}
                    onChange={(e) => setRainCsv(e.target.value)}
                  />
                </div>
              )}
            </div>
          )}

          {stepIdx === 5 && (
            <div className="space-y-4">
              <Checkbox
                label="Enable SWMM Pollutant Washoff & Mass-Loading Simulation"
                description="Computes Load (kg) = Flow (m3/s) * Conc (mg/L) * 0.001 * dt(s) with mass-balance continuity."
                checked={pollEnabled}
                onChange={setPollEnabled}
              />
              {pollEnabled && (
                <div className="space-y-4">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <Select
                      label="Target Pollutant"
                      value={pollCode}
                      onChange={(e) => setPollCode(e.target.value as typeof pollCode)}
                      options={[
                        { value: 'TSS', label: 'TSS (Total Suspended Solids)' },
                        { value: 'BOD', label: 'BOD (Biochemical Oxygen Demand)' },
                        { value: 'COD', label: 'COD (Chemical Oxygen Demand)' },
                        { value: 'TN', label: 'TN (Total Nitrogen)' },
                        { value: 'TP', label: 'TP (Total Phosphorus)' },
                      ]}
                    />
                    <TextField
                      label="Assumed Event Mean Conc (mg/L)"
                      value={pollEmcMgL}
                      onChange={(e) => setPollEmcMgL(e.target.value)}
                      hint="Labeled ASSUMED_MODEL_PARAMETER unless lab/CSV concentration imported."
                    />
                    <TextField
                      label="1st-Order Decay (1/day)"
                      value={pollDecayPerDay}
                      onChange={(e) => setPollDecayPerDay(e.target.value)}
                    />
                  </div>
                  {f05PollutantCandidates.length > 0 ? (
                    <div className="rounded-lg border border-slate-200 p-3">
                      <p className="mb-2 text-xs font-semibold text-slate-800">
                        Available non-rejected water quality concentration records ({f05PollutantCandidates.length})
                      </p>
                      <div className="max-h-36 space-y-1 overflow-y-auto text-xs">
                        {f05PollutantCandidates.map((m) => (
                          <label key={m.id} className="flex items-center gap-2">
                            <input
                              type="checkbox"
                              checked={selectedF05Ids.includes(m.id)}
                              onChange={(e) =>
                                setSelectedF05Ids((prev) =>
                                  e.target.checked ? [...prev, m.id] : prev.filter((x) => x !== m.id),
                                )
                              }
                            />
                            <span className="font-mono">
                              {m.parameter} {m.canonicalValue} {m.canonicalUnit} · {m.measuredAt} ({m.validationStatus})
                            </span>
                          </label>
                        ))}
                      </div>
                    </div>
                  ) : (
                    <Alert
                      tone="info"
                      title="Lab Concentration Availability"
                      message="No non-rejected TSS/BOD/COD/TN/TP records exist in the Water Quality Lab yet. Field pH, DO, EC, or temperature will never be substituted as pollutant concentration; this baseline will use your explicitly labeled assumed EMC or you can leave pollutant off."
                    />
                  )}
                </div>
              )}
            </div>
          )}

          {stepIdx === 6 && (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Select
                label="SWMM Infiltration Physics"
                value={infiltrationMethod}
                onChange={(e) => setInfiltrationMethod(e.target.value as InfiltrationMethod)}
                options={[
                  { value: 'CURVE_NUMBER', label: 'SCS Curve Number (CURVE_NUMBER)' },
                  { value: 'HORTON', label: 'Horton Infiltration (HORTON)' },
                  { value: 'GREEN_AMPT', label: 'Green-Ampt Infiltration (GREEN_AMPT)' },
                ]}
              />
              <Select
                label="Hydraulic Routing Solver"
                value={flowRoutingMethod}
                onChange={(e) => setFlowRoutingMethod(e.target.value as FlowRoutingMethod)}
                options={[
                  { value: 'KINWAVE', label: 'Kinematic Wave (KINWAVE)' },
                  { value: 'DYNWAVE', label: 'Dynamic Wave (DYNWAVE)' },
                  { value: 'STEADY', label: 'Steady Flow Routing (STEADY)' },
                ]}
              />
              <TextField label="Rainfall / Report Step (min)" value={rainfallStepMin} onChange={(e) => setRainfallStepMin(e.target.value)} />
              <TextField label="Hydraulic Routing Step (sec)" value={routingStepSec} onChange={(e) => setRoutingStepSec(e.target.value)} />
              <TextField label="Constant Evaporation (mm/day)" value={evaporationMmPerDay} onChange={(e) => setEvaporationMmPerDay(e.target.value)} />
              <TextField
                label="Mass-Balance Tolerance (%)"
                value={massBalanceTolerancePct}
                onChange={(e) => setMassBalanceTolerancePct(e.target.value)}
              />
            </div>
          )}

          {stepIdx === 7 && (
            <div className="space-y-4 text-sm">
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                  <span className="font-semibold text-slate-900">{name}</span>
                  <Badge text="DRAFT -> READY ON CREATE" tone="info" size="sm" />
                </div>
                <p className="text-xs text-slate-600">
                  Study Area: <span className="font-medium text-slate-800">{studyArea}</span> · CRS EPSG:{crsEpsg}
                </p>
                <p className="text-xs text-slate-600">
                  Drainage Origin: <span className="font-mono">{drainageOrigin}</span> · Physics: {infiltrationMethod} + {flowRoutingMethod}
                </p>
                <p className="text-xs text-slate-600">
                  Rainfall Mode: <span className="font-mono">{rainMode.toUpperCase()}</span> · Pollutant:{' '}
                  {pollEnabled ? `${pollCode} (${selectedF05Ids.length > 0 ? 'lab observations' : `${pollEmcMgL} mg/L assumed EMC`})` : 'Disabled'}
                </p>
              </div>
              <Alert
                tone="info"
                title="Scientific Status Upon Creation"
                message="The created model begins UNCALIBRATED and NOT_VALIDATED. Initial simulations will be recorded strictly as COMPLETED_UNCALIBRATED until calibrated and independently validated against disjoint observations."
              />
            </div>
          )}
        </Panel>
      </div>
    </div>
  );
};
