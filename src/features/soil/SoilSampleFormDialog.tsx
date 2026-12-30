import React, { useMemo, useState } from 'react';
import { Alert, Button, Dialog, Select, TextField, useToast } from '../../components/ui';
import {
  ALL_SOIL_PARAMETERS,
  SOIL_PARAMETER_DEFINITIONS,
  type SoilDataOrigin,
  type SoilMoistureBasis,
  type SoilParameter,
  type SoilSampleRecord,
} from '../../server/soil/soilTypes';
import { createSoilSample, uploadSoilSampleAttachment } from './soilService';

export interface SoilSampleFormDialogProps {
  isOpen: boolean;
  onClose: () => void;
  siteId: string;
  siteName: string;
  initialParameter?: SoilParameter;
  onSaved: (sample: SoilSampleRecord) => void;
}

export const SoilSampleFormDialog: React.FC<SoilSampleFormDialogProps> = ({
  isOpen,
  onClose,
  siteId,
  siteName,
  initialParameter = 'ph',
  onSaved,
}) => {
  const { pushToast } = useToast();
  const [sampledAt, setSampledAt] = useState(() => new Date().toISOString().slice(0, 16));
  const [depthCm, setDepthCm] = useState('15');
  const [parameter, setParameter] = useState<SoilParameter>(initialParameter);
  const [value, setValue] = useState('');
  const [unit, setUnit] = useState(SOIL_PARAMETER_DEFINITIONS[initialParameter].defaultUnit);
  const [moistureBasis, setMoistureBasis] = useState<SoilMoistureBasis>('VOLUMETRIC');
  const [method, setMethod] = useState('');
  const [extractMethod, setExtractMethod] = useState('');
  const [instrumentOrLab, setInstrumentOrLab] = useState('');
  const [dataOrigin, setDataOrigin] = useState<SoilDataOrigin>('MEASURED');
  const [providerName, setProviderName] = useState('');
  const [note, setNote] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const def = useMemo(() => SOIL_PARAMETER_DEFINITIONS[parameter], [parameter]);

  const handleParameterChange = (nextParam: SoilParameter) => {
    setParameter(nextParam);
    const nextDef = SOIL_PARAMETER_DEFINITIONS[nextParam];
    setUnit(nextDef.defaultUnit);
    setError(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const numVal = Number(value);
    if (!value.trim() || !Number.isFinite(numVal)) {
      setError(`Enter a valid numeric value for ${def.label}.`);
      return;
    }
    // Blueprint-exact client validation (server also enforces identically); values are preserved!
    if (parameter === 'ph' && (numVal < 0 || numVal > 14)) {
      setError('pH must be between 0 and 14.');
      return;
    }
    const depthNum = Number(depthCm);
    if (!Number.isFinite(depthNum) || depthNum < 0 || depthNum > 500) {
      setError('Sampling depth must be between 0 and 500 cm.');
      return;
    }
    if (method.trim().length < 2) {
      setError(`Method is required. ${def.requiresMethodNote}`);
      return;
    }
    if (dataOrigin === 'IMPORTED' && providerName.trim().length < 2) {
      setError('Lab/provider name is required when origin is IMPORTED.');
      return;
    }

    setBusy(true);
    try {
      const isoDate = sampledAt ? new Date(sampledAt).toISOString() : new Date().toISOString();
      const res = await createSoilSample(siteId, {
        sampledAt: isoDate,
        depthCm: depthNum,
        parameter,
        value: numVal,
        unit,
        moistureBasis: parameter === 'moisture' ? moistureBasis : null,
        method: method.trim(),
        extractMethod: extractMethod.trim(),
        instrumentOrLab: instrumentOrLab.trim(),
        dataOrigin,
        providerName: providerName.trim(),
        note: note.trim(),
      });

      if (!res.ok || !res.data?.sample) {
        setError(res.error?.message || 'Unable to save soil sample.');
        return;
      }

      let saved = res.data.sample;

      if (file) {
        const base64 = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => {
            const raw = String(reader.result || '');
            const idx = raw.indexOf(',');
            resolve(idx >= 0 ? raw.slice(idx + 1) : raw);
          };
          reader.onerror = () => reject(new Error('Failed to read attachment.'));
          reader.readAsDataURL(file);
        });
        const attRes = await uploadSoilSampleAttachment(siteId, saved.id, {
          fileName: file.name,
          mimeType: file.type || 'application/octet-stream',
          contentBase64: base64,
        });
        if (attRes.ok && attRes.data?.sample) {
          saved = attRes.data.sample;
        }
      }

      pushToast({ tone: 'success', message: `Sample added to ${siteName}.` });
      setValue('');
      setNote('');
      setFile(null);
      onSaved(saved);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save sample.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      isOpen={isOpen}
      onClose={onClose}
      title={`Add Soil Sample — ${siteName}`}
      description='New samples are saved with quality status "Not assessed" and anchored in the evidence ledger.'
      size="md"
      isBusy={busy}
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" form="soil-sample-form" isLoading={busy}>
            Save sample
          </Button>
        </div>
      }
    >
      <form id="soil-sample-form" onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
        {error && <Alert tone="error" title="Validation issue" message={error} />}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <TextField
            label="Sampling date & time"
            type="datetime-local"
            required
            value={sampledAt}
            onChange={(e) => setSampledAt(e.target.value)}
          />
          <TextField
            label="Depth (cm) *"
            type="number"
            step="0.5"
            min={0}
            max={500}
            required
            hint="Always record exact sampling depth (0–500 cm)."
            value={depthCm}
            onChange={(e) => setDepthCm(e.target.value)}
          />
          <Select
            label="Parameter"
            value={parameter}
            onChange={(e) => handleParameterChange(e.target.value as SoilParameter)}
            options={ALL_SOIL_PARAMETERS.map((k) => ({
              value: k,
              label: `${SOIL_PARAMETER_DEFINITIONS[k].label}${SOIL_PARAMETER_DEFINITIONS[k].isNutrient ? ' (Nutrient)' : ''}`,
            }))}
          />
          <div className="grid grid-cols-3 gap-2">
            <div className="col-span-2">
              <TextField
                label="Measured value"
                type="number"
                step="any"
                required
                placeholder={parameter === 'ph' ? '6.5' : '24.2'}
                value={value}
                onChange={(e) => setValue(e.target.value)}
              />
            </div>
            <Select
              label="Unit"
              value={unit}
              onChange={(e) => setUnit(e.target.value)}
              options={def.allowedUnits.map((u) => ({ value: u, label: u }))}
            />
          </div>

          {parameter === 'moisture' && (
            <Select
              label="Moisture basis *"
              value={moistureBasis}
              onChange={(e) => setMoistureBasis(e.target.value as SoilMoistureBasis)}
              options={[
                { value: 'VOLUMETRIC', label: 'Volumetric (% v/v)' },
                { value: 'GRAVIMETRIC', label: 'Gravimetric (% w/w)' },
              ]}
            />
          )}

          <Select
            label="Data origin"
            value={dataOrigin}
            onChange={(e) => setDataOrigin(e.target.value as SoilDataOrigin)}
            options={[
              { value: 'MEASURED', label: 'MEASURED (field/direct)' },
              { value: 'IMPORTED', label: 'IMPORTED (lab report)' },
              { value: 'SIMULATED', label: 'SIMULATED (test only)' },
            ]}
          />
        </div>

        <Alert tone="info" title="Method requirement" message={def.requiresMethodNote} />

        <div className="space-y-2">
          <TextField
            label="Method *"
            required
            placeholder={def.suggestedMethods[0]}
            value={method}
            onChange={(e) => setMethod(e.target.value)}
          />
          <div className="flex flex-wrap gap-1.5">
            {def.suggestedMethods.map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setMethod(m)}
                className="text-xs px-2 py-1 rounded-[var(--radius-s)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-sunken)] hover:border-[var(--color-border-strong)] text-[var(--color-text-secondary)]"
              >
                {m}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <TextField
            label="Extract / suspension detail"
            isOptional
            placeholder="e.g., 1:5 soil:water"
            value={extractMethod}
            onChange={(e) => setExtractMethod(e.target.value)}
          />
          <TextField
            label="Instrument or lab"
            isOptional
            placeholder="e.g., Hanna HI98190 / Central Soil Lab"
            value={instrumentOrLab}
            onChange={(e) => setInstrumentOrLab(e.target.value)}
          />
        </div>

        {dataOrigin === 'IMPORTED' && (
          <TextField
            label="Provider / lab name *"
            required
            placeholder="e.g., Regional Agricultural Laboratory"
            value={providerName}
            onChange={(e) => setProviderName(e.target.value)}
          />
        )}

        <TextField
          label="Note"
          isOptional
          placeholder="Recent rainfall, soil condition, replicate notes..."
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />

        <div>
          <label className="block type-label text-[var(--color-text-primary)] mb-1">
            Attachment <span className="font-normal text-[var(--color-text-muted)]">(optional — PDF, PNG, JPEG, CSV, TXT ≤ 5 MB)</span>
          </label>
          <input
            type="file"
            accept=".pdf,.png,.jpg,.jpeg,.csv,.txt"
            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            className="text-sm text-[var(--color-text-secondary)]"
          />
        </div>
      </form>
    </Dialog>
  );
};
