import React, { useMemo, useState } from 'react';
import { CheckCircle2, AlertTriangle } from 'lucide-react';
import type {
  ParameterDefinition,
  ScienceInstrumentRecord,
  WaterParameterCode,
} from '../../server/science/scienceTypes';
import { Alert, Button, Checkbox, Panel, Select, TextField, useToast } from '../../components/ui';
import { createScienceRecord } from './scienceService';

const UNIT_OPTIONS_BY_PARAM: Record<WaterParameterCode, Array<{ value: string; label: string }>> = {
  PH: [
    { value: 'dimensionless', label: 'dimensionless (pH)' },
    { value: 'pH', label: 'pH' },
  ],
  DO: [
    { value: 'mg/L', label: 'mg/L (canonical)' },
    { value: 'g/L', label: 'g/L (converts ×1000)' },
    { value: 'ppm', label: 'ppm (≈ mg/L)' },
    { value: 'µg/L', label: 'µg/L (converts ÷1000)' },
  ],
  EC: [
    { value: 'µS/cm', label: 'µS/cm (canonical)' },
    { value: 'mS/cm', label: 'mS/cm (converts ×1000)' },
    { value: 'S/m', label: 'S/m (converts ×10000)' },
  ],
  TURBIDITY: [
    { value: 'NTU', label: 'NTU (EPA 180.1 canonical)' },
    { value: 'FNU', label: 'FNU (ISO 7027 infrared)' },
    { value: 'FTU', label: 'FTU (Formazin turbidity unit)' },
  ],
  WATER_TEMPERATURE: [
    { value: '°C', label: '°C (canonical)' },
    { value: '°F', label: '°F (converts to °C)' },
    { value: 'K', label: 'K (converts to °C)' },
  ],
};

function previewClientConversion(param: WaterParameterCode, rawVal: string, unit: string): string {
  const n = Number(rawVal);
  if (!rawVal.trim() || !Number.isFinite(n)) return 'Enter a finite numeric reading.';
  const u = unit.trim().toLowerCase();
  if (param === 'PH') return `${n} dimensionless`;
  if (param === 'DO') {
    if (u === 'g/l') return `${(n * 1000).toFixed(4)} mg/L`;
    if (u === 'µg/l' || u === 'ug/l') return `${(n / 1000).toFixed(6)} mg/L`;
    return `${n} mg/L`;
  }
  if (param === 'EC') {
    if (u === 'ms/cm') return `${(n * 1000).toFixed(2)} µS/cm`;
    if (u === 's/m') return `${(n * 10000).toFixed(2)} µS/cm`;
    return `${n} µS/cm`;
  }
  if (param === 'TURBIDITY') {
    return u === 'ntu' ? `${n} NTU` : `${n} NTU (with ${unit} optical convention note)`;
  }
  if (param === 'WATER_TEMPERATURE') {
    if (u === '°f' || u === 'f') return `${(((n - 32) * 5) / 9).toFixed(3)} °C`;
    if (u === 'k') return `${(n - 273.15).toFixed(3)} °C`;
    return `${n} °C`;
  }
  return `${n}`;
}

export interface ScienceMeasurementFormProps {
  parameters: ParameterDefinition[];
  instruments: ScienceInstrumentRecord[];
  isAuthenticatedCloud: boolean;
  onCreated: (measurementId: string) => void;
}

export const ScienceMeasurementForm: React.FC<ScienceMeasurementFormProps> = ({
  parameters,
  instruments,
  isAuthenticatedCloud,
  onCreated,
}) => {
  const { pushToast } = useToast();
  const [parameter, setParameter] = useState<WaterParameterCode>('PH');
  const [value, setValue] = useState('7.24');
  const [unit, setUnit] = useState('dimensionless');
  const [measuredAt, setMeasuredAt] = useState(() => new Date().toISOString().slice(0, 19) + '+06:00');
  const [timezone, setTimezone] = useState('+06:00');
  const [sampleId, setSampleId] = useState('SYN-SMP-001');
  const [campaignId, setCampaignId] = useState('TURAG-QA-2026');
  const [siteId, setSiteId] = useState('turag-station-01');
  const [siteLabel, setSiteLabel] = useState('Turag River Mirpur Station');
  const [lat, setLat] = useState('23.8055');
  const [lng, setLng] = useState('90.3485');
  const [crs, setCrs] = useState('EPSG:4326');
  const [horizontalUncertaintyM, setHorizontalUncertaintyM] = useState('5');
  const [instrumentId, setInstrumentId] = useState('');
  const [calibrationRef, setCalibrationRef] = useState('');
  const [observerId, setObserverId] = useState('');
  const [samplingMethod, setSamplingMethod] = useState('Grab sample (surface 0.3 m)');
  const [measurementMethod, setMeasurementMethod] = useState('Glass electrode potentiometry (APHA 4500-H+)');
  const [designation, setDesignation] = useState<'FIELD' | 'LABORATORY' | 'CONTROL' | 'BLANK'>('FIELD');
  const [replicateNumber, setReplicateNumber] = useState('1');
  const [temperatureC, setTemperatureC] = useState('26.4');
  const [referenceTemperatureC, setReferenceTemperatureC] = useState('25');
  const [uInstrument, setUInstrument] = useState('');
  const [uCalibration, setUCalibration] = useState('');
  const [uRepeatability, setURepeatability] = useState('');
  const [isSyntheticTestData, setIsSyntheticTestData] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const paramDef = useMemo(
    () => parameters.find((p) => p.code === parameter),
    [parameters, parameter],
  );

  const previewNormalized = useMemo(
    () => previewClientConversion(parameter, value, unit),
    [parameter, value, unit],
  );

  const clientWarnings = useMemo(() => {
    const warns: string[] = [];
    const n = Number(value);
    if (!Number.isFinite(n)) {
      warns.push('Numeric value must be finite.');
    } else if (paramDef) {
      if (n < paramDef.minValid || n > paramDef.maxValid) {
        warns.push(
          `Input ${n} is outside physical range [${paramDef.minValid}, ${paramDef.maxValid}] ${paramDef.canonicalUnit} (unless unit scales it into range).`,
        );
      } else if ((parameter === 'PH' || unit === paramDef.canonicalUnit) && (n < paramDef.warnMin || n > paramDef.warnMax)) {
        warns.push(
          `Value lies outside operational reference band [${paramDef.warnMin}, ${paramDef.warnMax}] ${paramDef.canonicalUnit}; QA/QC will flag warning.`,
        );
      }
    }
    if (!uInstrument.trim() || !uCalibration.trim()) {
      warns.push('Instrument & calibration uncertainties left blank: QA/QC will flag UNCERTAINTY_MISSING honestly.');
    }
    return warns;
  }, [paramDef, parameter, uCalibration, uInstrument, unit, value]);

  const handleParamChange = (nextParam: WaterParameterCode) => {
    setParameter(nextParam);
    const defaultUnit = UNIT_OPTIONS_BY_PARAM[nextParam][0]?.value ?? '';
    setUnit(defaultUnit);
    if (nextParam === 'PH') {
      setValue('7.24');
      setMeasurementMethod('Glass electrode potentiometry (APHA 4500-H+)');
    } else if (nextParam === 'DO') {
      setValue('6.85');
      setMeasurementMethod('Optical luminescence probe (ISO 17289)');
    } else if (nextParam === 'EC') {
      setValue('420');
      setMeasurementMethod('4-electrode conductivity cell (APHA 2510-B)');
    } else if (nextParam === 'TURBIDITY') {
      setValue('14.2');
      setMeasurementMethod('Nephelometric 90-deg white light (EPA 180.1)');
    } else if (nextParam === 'WATER_TEMPERATURE') {
      setValue('26.4');
      setMeasurementMethod('Calibrated thermistor probe');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);
    if (!isAuthenticatedCloud) {
      setSubmitError('Verified Firebase sign-in is required to persist scientific measurements to the backend.');
      return;
    }

    setSubmitting(true);
    try {
      const uncPayload: Record<string, unknown> = {};
      if (uInstrument.trim()) uncPayload.instrumentUncertainty = Number(uInstrument);
      if (uCalibration.trim()) uncPayload.calibrationUncertainty = Number(uCalibration);
      if (uRepeatability.trim()) uncPayload.repeatabilityUncertainty = Number(uRepeatability);

      const res = await createScienceRecord({
        parameter,
        value: Number(value),
        unit,
        measuredAt,
        timezone,
        sampleId,
        campaignId,
        siteId,
        siteLabel,
        lat: lat.trim() ? Number(lat) : null,
        lng: lng.trim() ? Number(lng) : null,
        crs,
        horizontalUncertaintyM: horizontalUncertaintyM.trim() ? Number(horizontalUncertaintyM) : null,
        instrumentId,
        calibrationRef,
        observerId,
        samplingMethod,
        measurementMethod,
        designation,
        replicateNumber: Number(replicateNumber) || 1,
        temperatureC: parameter === 'DO' && temperatureC.trim() ? Number(temperatureC) : undefined,
        referenceTemperatureC: parameter === 'EC' && referenceTemperatureC.trim() ? Number(referenceTemperatureC) : undefined,
        uncertainty: Object.keys(uncPayload).length > 0 ? uncPayload : undefined,
        isSyntheticTestData,
      });

      if (!res.ok || !res.data) {
        setSubmitError(res.error?.message || 'Measurement submission rejected by server.');
        return;
      }

      pushToast({
        tone: res.data.record.validationStatus === 'VALIDATED' ? 'success' : 'warning',
        message: `Saved ${res.data.record.id} (${res.data.record.validationStatus}).`,
      });
      onCreated(res.data.record.id);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Panel
      eyebrow="Canonical Registry Entry"
      title="Register Scientific Water Quality Measurement"
      provenanceSummary="Preserves submitted value/unit verbatim alongside deterministic SI/canonical normalization and immediate QA/QC."
    >
      <form onSubmit={handleSubmit} className="space-y-5">
        {submitError && (
          <Alert tone="error" title="Submission Rejected" message={submitError} />
        )}

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <Select
            label="Parameter"
            value={parameter}
            onChange={(e) => handleParamChange(e.target.value as WaterParameterCode)}
            options={[
              { value: 'PH', label: 'pH (dimensionless)' },
              { value: 'DO', label: 'Dissolved Oxygen (mg/L)' },
              { value: 'EC', label: 'Electrical Conductivity (µS/cm)' },
              { value: 'TURBIDITY', label: 'Turbidity (NTU)' },
              { value: 'WATER_TEMPERATURE', label: 'Water Temperature (°C)' },
            ]}
          />
          <TextField
            label="Observed Value"
            type="number"
            step="any"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            required
          />
          <Select
            label="Submitted Unit"
            value={unit}
            onChange={(e) => setUnit(e.target.value)}
            options={UNIT_OPTIONS_BY_PARAM[parameter]}
          />
        </div>

        <div className="rounded-[var(--radius-s)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-sunken)] px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="type-caption text-[var(--color-text-muted)]">Canonical Normalization Preview</p>
            <p className="type-body-m font-mono tabular-nums text-[var(--color-text-primary)] font-semibold">
              {previewNormalized}
            </p>
          </div>
          <div className="type-body-s text-[var(--color-text-secondary)]">
            {paramDef ? `Configured Physical Bounds: ${paramDef.minValid}–${paramDef.maxValid} ${paramDef.canonicalUnit}` : ''}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <TextField
            label="Measured Timestamp (ISO 8601)"
            value={measuredAt}
            onChange={(e) => setMeasuredAt(e.target.value)}
            hint="Example: 2026-12-22T14:30:00+06:00"
            required
          />
          <TextField
            label="Original Timezone"
            value={timezone}
            onChange={(e) => setTimezone(e.target.value)}
            hint="+06:00 (BST), UTC, or Asia/Dhaka"
          />
          <Select
            label="Designation"
            value={designation}
            onChange={(e) => setDesignation(e.target.value as 'FIELD' | 'LABORATORY' | 'CONTROL' | 'BLANK')}
            options={[
              { value: 'FIELD', label: 'Field Measurement' },
              { value: 'LABORATORY', label: 'Laboratory Analysis' },
              { value: 'CONTROL', label: 'QC Control Standard' },
              { value: 'BLANK', label: 'Field/Lab Blank' },
            ]}
          />
        </div>

        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          <TextField label="Sample ID" value={sampleId} onChange={(e) => setSampleId(e.target.value)} />
          <TextField label="Campaign ID" value={campaignId} onChange={(e) => setCampaignId(e.target.value)} isOptional />
          <TextField label="Monitoring Site ID" value={siteId} onChange={(e) => setSiteId(e.target.value)} />
          <TextField
            label="Replicate #"
            type="number"
            min={1}
            step={1}
            value={replicateNumber}
            onChange={(e) => setReplicateNumber(e.target.value)}
          />
        </div>

        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          <TextField label="Latitude (WGS84)" value={lat} onChange={(e) => setLat(e.target.value)} isOptional />
          <TextField label="Longitude (WGS84)" value={lng} onChange={(e) => setLng(e.target.value)} isOptional />
          <TextField label="CRS" value={crs} onChange={(e) => setCrs(e.target.value)} />
          <TextField
            label="Location Uncertainty (m)"
            type="number"
            step="any"
            min={0}
            value={horizontalUncertaintyM}
            onChange={(e) => setHorizontalUncertaintyM(e.target.value)}
            isOptional
          />
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <Select
            label="Registered Instrument"
            value={instrumentId}
            onChange={(e) => setInstrumentId(e.target.value)}
            options={[
              { value: '', label: 'Select instrument (optional / flags missing)' },
              ...instruments.map((inst) => ({
                value: inst.id,
                label: `${inst.name} (${inst.serialNumber} · ${inst.currentCalibrationStatus})`,
              })),
            ]}
          />
          <TextField
            label="Calibration Reference"
            value={calibrationRef}
            onChange={(e) => setCalibrationRef(e.target.value)}
            isOptional
          />
          <TextField
            label="Observer / Analyst ID"
            value={observerId}
            onChange={(e) => setObserverId(e.target.value)}
            isOptional
          />
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <TextField label="Sampling Method" value={samplingMethod} onChange={(e) => setSamplingMethod(e.target.value)} />
          <TextField label="Measurement Method" value={measurementMethod} onChange={(e) => setMeasurementMethod(e.target.value)} />
        </div>

        {parameter === 'DO' && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <TextField
              label="Companion Water Temperature (°C)"
              type="number"
              step="any"
              value={temperatureC}
              onChange={(e) => setTemperatureC(e.target.value)}
              isOptional
              hint="Required to verify saturation context (no silent correction applied)."
            />
          </div>
        )}
        {parameter === 'EC' && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <TextField
              label="Reference Temperature (°C)"
              type="number"
              step="any"
              value={referenceTemperatureC}
              onChange={(e) => setReferenceTemperatureC(e.target.value)}
              isOptional
              hint="Standard reference temperature (e.g. 25 °C)."
            />
          </div>
        )}

        <div className="border-t border-[var(--color-border-subtle)] pt-4 space-y-3">
          <p className="type-label text-[var(--color-text-primary)]">
            GUM Uncertainty Budget Components (in canonical {paramDef?.canonicalUnit || 'units'}, optional)
          </p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <TextField
              label="Instrument Standard Uncertainty u_inst"
              type="number"
              step="any"
              min={0}
              value={uInstrument}
              onChange={(e) => setUInstrument(e.target.value)}
              isOptional
            />
            <TextField
              label="Calibration Uncertainty u_cal"
              type="number"
              step="any"
              min={0}
              value={uCalibration}
              onChange={(e) => setUCalibration(e.target.value)}
              isOptional
            />
            <TextField
              label="Repeatability Uncertainty u_rep"
              type="number"
              step="any"
              min={0}
              value={uRepeatability}
              onChange={(e) => setURepeatability(e.target.value)}
              isOptional
            />
          </div>
        </div>

        <Checkbox
          label="Mark as synthetic QA/QC test record (clearly separated from real field observations)"
          checked={isSyntheticTestData}
          onChange={setIsSyntheticTestData}
        />

        {clientWarnings.length > 0 && (
          <Alert
            tone="warning"
            title="Pre-Submission Scientific Notices"
            message={clientWarnings.join(' · ')}
          />
        )}

        <div className="flex flex-wrap items-center justify-end gap-3 pt-2">
          <Button
            type="submit"
            variant="primary"
            isLoading={submitting}
            disabled={!isAuthenticatedCloud}
            leadingIcon={<CheckCircle2 className="h-4 w-4" />}
          >
            Submit & Run QA/QC
          </Button>
          {!isAuthenticatedCloud && (
            <span className="inline-flex items-center gap-1.5 type-body-s text-[var(--color-warning)]">
              <AlertTriangle className="h-4 w-4" />
              Verified Firebase session required for submission
            </span>
          )}
        </div>
      </form>
    </Panel>
  );
};
