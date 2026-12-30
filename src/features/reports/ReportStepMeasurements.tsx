import React from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { Alert, Badge, Button, Checkbox, Select, TextField } from '../../components/ui';
import type { ReportMeasurementEntry } from '../../data/types';
import { MEASUREMENT_PARAMETER_PRESETS } from './reportCatalog';
import type { ValidationIssue } from './reportLifecycle';

export interface ReportStepMeasurementsProps {
  measurements: ReportMeasurementEntry[];
  issues: ValidationIssue[];
  onChange: (next: ReportMeasurementEntry[]) => void;
}

export const ReportStepMeasurements: React.FC<ReportStepMeasurementsProps> = ({
  measurements,
  issues,
  onChange,
}) => {
  const addRow = () => {
    const preset = MEASUREMENT_PARAMETER_PRESETS[0];
    const entry: ReportMeasurementEntry = {
      id: `meas-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      parameter: preset.id,
      value: null,
      unit: preset.unit,
      source: 'manual_entry',
      isUnknown: false,
      instrumentOrNote: '',
    };
    onChange([...measurements, entry]);
  };

  const updateRow = (id: string, patch: Partial<ReportMeasurementEntry>) => {
    onChange(measurements.map((m) => (m.id === id ? { ...m, ...patch } : m)));
  };

  const removeRow = (id: string) => {
    onChange(measurements.filter((m) => m.id !== id));
  };

  return (
    <div className="space-y-5">
      <Alert
        tone="warning"
        title="Citizen measurements are uncertified field indicators"
        message="This step is optional. Manual entries and sensor references recorded here do not verify drinking-water safety, replace laboratory testing, or establish regulatory compliance. Leave unknown values marked Unknown rather than entering 0."
      />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="type-label text-[var(--color-text-primary)]">
            Structured field measurements ({measurements.length})
          </p>
          <p className="type-body-s text-[var(--color-text-muted)]">
            Each measurement explicitly tracks value (or Unknown), unit, and manual vs sensor origin.
          </p>
        </div>

        <Button
          type="button"
          variant="secondary"
          size="md"
          leadingIcon={<Plus className="h-4 w-4" />}
          onClick={addRow}
        >
          Add measurement
        </Button>
      </div>

      {measurements.length === 0 ? (
        <div className="rounded-[var(--radius-s)] border border-dashed border-[var(--color-border-control)] bg-[var(--color-bg-sunken)]/35 p-5 text-center space-y-2">
          <p className="type-body-m text-[var(--color-text-secondary)]">
            No measurements attached. That is completely fine — qualitative visual, odour, or photo observations remain valuable.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {measurements.map((row, idx) => {
            const rowIssue = issues.find((i) => i.field === `measurement-${row.id}`)?.message;
            const presetMatch = MEASUREMENT_PARAMETER_PRESETS.find((p) => p.id === row.parameter);
            return (
              <div
                key={row.id}
                className="rounded-[var(--radius-s)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-surface)] p-4 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="type-eyebrow text-[var(--color-text-accent)]">
                      Reading {idx + 1}
                    </span>
                    <Badge
                      text={
                        row.source === 'sensor_reference'
                          ? 'Sensor reference'
                          : 'Manual field entry'
                      }
                      tone={row.source === 'sensor_reference' ? 'info' : 'neutral'}
                      size="sm"
                    />
                  </div>
                  <Button
                    type="button"
                    variant="tertiary"
                    size="sm"
                    leadingIcon={<Trash2 className="h-3.5 w-3.5" />}
                    onClick={() => removeRow(row.id)}
                  >
                    Remove
                  </Button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <Select
                    label="Parameter"
                    value={presetMatch ? presetMatch.id : 'Custom'}
                    onChange={(e) => {
                      const nextPreset = MEASUREMENT_PARAMETER_PRESETS.find(
                        (p) => p.id === e.target.value,
                      );
                      if (nextPreset && nextPreset.id !== 'Custom') {
                        updateRow(row.id, {
                          parameter: nextPreset.id,
                          unit: nextPreset.unit,
                        });
                      } else {
                        updateRow(row.id, { parameter: '' });
                      }
                    }}
                    options={MEASUREMENT_PARAMETER_PRESETS.map((p) => ({
                      value: p.id,
                      label: p.unit ? `${p.label} (${p.unit})` : p.label,
                    }))}
                  />

                  {!presetMatch && (
                    <TextField
                      label="Custom parameter name"
                      value={row.parameter}
                      onChange={(e) => updateRow(row.id, { parameter: e.target.value })}
                      placeholder="e.g. Nitrate strip estimate"
                    />
                  )}

                  <TextField
                    label="Measured value"
                    type="number"
                    step="0.01"
                    disabled={Boolean(row.isUnknown)}
                    value={row.isUnknown || row.value === null ? '' : String(row.value)}
                    onChange={(e) => {
                      const raw = e.target.value.trim();
                      if (!raw) {
                        updateRow(row.id, { value: null });
                        return;
                      }
                      const num = Number(raw);
                      updateRow(row.id, {
                        value: Number.isFinite(num) ? num : null,
                      });
                    }}
                    placeholder={row.isUnknown ? 'Unknown (null)' : 'e.g. 7.2'}
                  />

                  <TextField
                    label="Unit"
                    value={row.unit}
                    onChange={(e) => updateRow(row.id, { unit: e.target.value })}
                    placeholder="pH, NTU, mg/L, µg/m³..."
                  />

                  <Select
                    label="Reading origin"
                    value={row.source}
                    onChange={(e) =>
                      updateRow(row.id, {
                        source: e.target.value as 'manual_entry' | 'sensor_reference',
                      })
                    }
                    options={[
                      { value: 'manual_entry', label: 'Manual field entry / test strip' },
                      { value: 'sensor_reference', label: 'Reference to nearby meter / sensor' },
                    ]}
                  />
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 items-center">
                  <Checkbox
                    label="Mark reading as Unknown / Unavailable"
                    description="Preserves missing data cleanly instead of converting blank readings to zero."
                    checked={Boolean(row.isUnknown)}
                    onChange={(checked) =>
                      updateRow(row.id, {
                        isUnknown: checked,
                        value: checked ? null : row.value,
                      })
                    }
                  />

                  <TextField
                    label="Instrument or method note"
                    isOptional
                    value={row.instrumentOrNote ?? ''}
                    onChange={(e) => updateRow(row.id, { instrumentOrNote: e.target.value })}
                    placeholder="e.g. Test strip lot #4, or Station A sonde"
                    maxLength={140}
                  />
                </div>

                {rowIssue && (
                  <p role="alert" className="type-body-s text-[var(--color-error)]">
                    {rowIssue}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
