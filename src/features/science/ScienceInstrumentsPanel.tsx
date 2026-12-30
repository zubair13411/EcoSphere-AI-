import React, { useState } from 'react';
import { Plus, ShieldCheck } from 'lucide-react';
import type {
  ScienceCalibrationRecord,
  ScienceInstrumentRecord,
  WaterParameterCode,
} from '../../server/science/scienceTypes';
import { Badge, Button, EmptyState, Panel, Select, TextField, useToast } from '../../components/ui';
import { createScienceCalibration, createScienceInstrument } from './scienceService';

export interface ScienceInstrumentsPanelProps {
  instruments: ScienceInstrumentRecord[];
  calibrations: ScienceCalibrationRecord[];
  canManage: boolean;
  onRefresh: () => void;
}

function calStatusTone(status: string): 'success' | 'warning' | 'error' | 'neutral' {
  if (status === 'VALID') return 'success';
  if (status === 'EXPIRING_SOON') return 'warning';
  if (status === 'EXPIRED' || status === 'OUT_OF_TOLERANCE') return 'error';
  return 'neutral';
}

export const ScienceInstrumentsPanel: React.FC<ScienceInstrumentsPanelProps> = ({
  instruments,
  calibrations,
  canManage,
  onRefresh,
}) => {
  const { pushToast } = useToast();
  const [instName, setInstName] = useState('');
  const [manufacturer, setManufacturer] = useState('');
  const [model, setModel] = useState('');
  const [serialNumber, setSerialNumber] = useState('');
  const [accuracySpec, setAccuracySpec] = useState('±0.02 pH / ±0.1 mg/L');
  const [resolution, setResolution] = useState('0.01');
  const [creatingInst, setCreatingInst] = useState(false);

  const [calInstrumentId, setCalInstrumentId] = useState('');
  const [calParam, setCalParam] = useState<WaterParameterCode>('PH');
  const [calDate, setCalDate] = useState(() => new Date().toISOString().slice(0, 19) + 'Z');
  const [expDate, setExpDate] = useState(() => {
    const d = new Date(Date.now() + 90 * 86400_000);
    return d.toISOString().slice(0, 19) + 'Z';
  });
  const [refStd, setRefStd] = useState('NIST Buffer pH 7.00');
  const [refVal, setRefVal] = useState('7.00');
  const [obsVal, setObsVal] = useState('7.01');
  const [tolPct, setTolPct] = useState('2.0');
  const [loggingCal, setLoggingCal] = useState(false);

  const handleRegisterInstrument = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreatingInst(true);
    try {
      const res = await createScienceInstrument({
        name: instName,
        manufacturer,
        model,
        serialNumber,
        supportedParameters: ['PH', 'DO', 'EC', 'TURBIDITY', 'WATER_TEMPERATURE'],
        accuracySpec,
        resolution,
        calibrationIntervalDays: 90,
      });
      if (!res.ok || !res.data) {
        pushToast({ tone: 'error', message: res.error?.message || 'Failed to register instrument.' });
        return;
      }
      pushToast({ tone: 'success', message: `Instrument ${res.data.instrument.name} registered.` });
      setInstName('');
      setManufacturer('');
      setModel('');
      setSerialNumber('');
      setCalInstrumentId(res.data.instrument.id);
      onRefresh();
    } finally {
      setCreatingInst(false);
    }
  };

  const handleLogCalibration = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetInstId = calInstrumentId || instruments[0]?.id || '';
    if (!targetInstId) {
      pushToast({ tone: 'error', message: 'Select or register an instrument first.' });
      return;
    }
    setLoggingCal(true);
    try {
      const res = await createScienceCalibration({
        instrumentId: targetInstId,
        parameter: calParam,
        calibrationDate: calDate,
        expirationDate: expDate,
        referenceStandard: refStd,
        referenceValue: Number(refVal),
        observedValue: Number(obsVal),
        acceptanceTolerancePct: Number(tolPct),
      });
      if (!res.ok || !res.data) {
        pushToast({ tone: 'error', message: res.error?.message || 'Failed to log calibration.' });
        return;
      }
      pushToast({
        tone: res.data.calibration.outcome === 'PASS' ? 'success' : 'warning',
        message: `Immutable calibration logged (${res.data.calibration.outcome}).`,
      });
      onRefresh();
    } finally {
      setLoggingCal(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Panel eyebrow="Equipment Registry" title="Register Laboratory / Field Instrument">
          <form onSubmit={handleRegisterInstrument} className="space-y-4">
            <TextField label="Instrument Name" value={instName} onChange={(e) => setInstName(e.target.value)} required />
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <TextField label="Manufacturer" value={manufacturer} onChange={(e) => setManufacturer(e.target.value)} required />
              <TextField label="Model" value={model} onChange={(e) => setModel(e.target.value)} required />
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <TextField label="Serial Number" value={serialNumber} onChange={(e) => setSerialNumber(e.target.value)} required />
              <TextField label="Accuracy Spec" value={accuracySpec} onChange={(e) => setAccuracySpec(e.target.value)} />
              <TextField label="Resolution" value={resolution} onChange={(e) => setResolution(e.target.value)} />
            </div>
            <Button
              type="submit"
              variant="primary"
              isLoading={creatingInst}
              disabled={!canManage}
              leadingIcon={<Plus className="h-4 w-4" />}
            >
              Register Instrument
            </Button>
          </form>
        </Panel>

        <Panel
          eyebrow="Immutable Evidence Log"
          title="Append Calibration Record"
          provenanceSummary="New calibrations never overwrite historical certificates."
        >
          <form onSubmit={handleLogCalibration} className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <Select
                label="Instrument"
                value={calInstrumentId || instruments[0]?.id || ''}
                onChange={(e) => setCalInstrumentId(e.target.value)}
                options={
                  instruments.length > 0
                    ? instruments.map((i) => ({ value: i.id, label: `${i.name} (${i.serialNumber})` }))
                    : [{ value: '', label: 'No instruments registered' }]
                }
              />
              <Select
                label="Parameter"
                value={calParam}
                onChange={(e) => setCalParam(e.target.value as WaterParameterCode)}
                options={[
                  { value: 'PH', label: 'pH' },
                  { value: 'DO', label: 'Dissolved Oxygen' },
                  { value: 'EC', label: 'Electrical Conductivity' },
                  { value: 'TURBIDITY', label: 'Turbidity' },
                  { value: 'WATER_TEMPERATURE', label: 'Water Temperature' },
                ]}
              />
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <TextField label="Calibration Date (ISO)" value={calDate} onChange={(e) => setCalDate(e.target.value)} required />
              <TextField label="Expiration Date (ISO)" value={expDate} onChange={(e) => setExpDate(e.target.value)} required />
            </div>
            <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
              <TextField label="Reference Std" value={refStd} onChange={(e) => setRefStd(e.target.value)} required />
              <TextField label="Ref Value" type="number" step="any" value={refVal} onChange={(e) => setRefVal(e.target.value)} required />
              <TextField label="Observed" type="number" step="any" value={obsVal} onChange={(e) => setObsVal(e.target.value)} required />
              <TextField label="Tol (±%)" type="number" step="any" value={tolPct} onChange={(e) => setTolPct(e.target.value)} required />
            </div>
            <Button
              type="submit"
              variant="secondary"
              isLoading={loggingCal}
              disabled={!canManage || instruments.length === 0}
              leadingIcon={<ShieldCheck className="h-4 w-4" />}
            >
              Record Immutable Calibration
            </Button>
          </form>
        </Panel>
      </div>

      <Panel title={`Registered Instruments (${instruments.length})`}>
        {instruments.length === 0 ? (
          <EmptyState
            title="No instruments registered"
            reason="Register field sondes or benchtop laboratory meters to enforce calibration checks."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-[var(--color-border-subtle)] text-[var(--color-text-muted)]">
                  <th className="py-2 pr-3 font-medium">Instrument</th>
                  <th className="py-2 pr-3 font-medium">Serial</th>
                  <th className="py-2 pr-3 font-medium">Parameters</th>
                  <th className="py-2 pr-3 font-medium">Next Due</th>
                  <th className="py-2 font-medium">Calibration Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--color-border-subtle)]">
                {instruments.map((inst) => (
                  <tr key={inst.id}>
                    <td className="py-2 pr-3">
                      <p className="font-medium text-[var(--color-text-primary)]">{inst.name}</p>
                      <p className="type-body-s text-[var(--color-text-muted)]">
                        {inst.manufacturer} {inst.model}
                      </p>
                    </td>
                    <td className="py-2 pr-3 font-mono text-xs">{inst.serialNumber}</td>
                    <td className="py-2 pr-3 text-xs">{inst.supportedParameters.join(', ')}</td>
                    <td className="py-2 pr-3 font-mono text-xs">{inst.nextCalibrationDueAt || 'Not calibrated'}</td>
                    <td className="py-2">
                      <Badge text={inst.currentCalibrationStatus} tone={calStatusTone(inst.currentCalibrationStatus)} size="sm" />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      <Panel title={`Calibration Audit History (${calibrations.length})`}>
        {calibrations.length === 0 ? (
          <EmptyState
            title="No calibration certificates yet"
            reason="All historical calibration checks are preserved here immutably."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-[var(--color-border-subtle)] text-[var(--color-text-muted)]">
                  <th className="py-2 pr-3 font-medium">Date</th>
                  <th className="py-2 pr-3 font-medium">Instrument ID</th>
                  <th className="py-2 pr-3 font-medium">Param</th>
                  <th className="py-2 pr-3 font-medium">Ref vs Obs</th>
                  <th className="py-2 pr-3 font-medium">Error (%)</th>
                  <th className="py-2 font-medium">Outcome</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--color-border-subtle)]">
                {calibrations.map((c) => (
                  <tr key={c.id}>
                    <td className="py-2 pr-3 font-mono text-xs">{c.calibrationDate}</td>
                    <td className="py-2 pr-3 font-mono text-xs">{c.instrumentId}</td>
                    <td className="py-2 pr-3 font-medium">{c.parameter}</td>
                    <td className="py-2 pr-3 font-mono tabular-nums text-xs">
                      {c.referenceValue} vs {c.observedValue}
                    </td>
                    <td className="py-2 pr-3 font-mono tabular-nums text-xs">
                      {c.calibrationErrorPct}% (limit ±{c.acceptanceTolerancePct}%)
                    </td>
                    <td className="py-2">
                      <Badge text={c.outcome} tone={c.outcome === 'PASS' ? 'success' : 'error'} size="sm" />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </div>
  );
};
