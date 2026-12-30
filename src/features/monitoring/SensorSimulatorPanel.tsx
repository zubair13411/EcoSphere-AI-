import React, { useEffect, useRef, useState } from 'react';
import { FlaskConical, Play, Square, Trash2 } from 'lucide-react';
import { Badge, Button, Panel, Select, TextField } from '../../components/ui';

interface SimulatedPoint {
  id: string;
  ts: string;
  parameter: string;
  unit: string;
  value: number | null;
  origin: 'SIMULATED_DATA';
}

const PROFILES: Record<
  string,
  { label: string; parameter: string; unit: string; base: number; min: number; max: number }
> = {
  water_ph: { label: 'Surface Water pH', parameter: 'ph', unit: 'pH', base: 7.2, min: 0, max: 14 },
  air_pm25: { label: 'Ambient Air PM2.5', parameter: 'pm25', unit: 'ug/m3', base: 22.5, min: 0, max: 500 },
  soil_moisture: { label: 'Soil Moisture (% v/v)', parameter: 'soil_moisture', unit: '%', base: 31, min: 0, max: 100 },
  dissolved_oxygen: { label: 'Dissolved Oxygen', parameter: 'dissolved_oxygen', unit: 'mg/L', base: 6.8, min: 0, max: 20 },
  water_turbidity: { label: 'Turbidity', parameter: 'turbidity', unit: 'NTU', base: 3.6, min: 0, max: 100 },
};

export const SensorSimulatorPanel: React.FC = () => {
  const [profileKey, setProfileKey] = useState('water_ph');
  const [intervalSec, setIntervalSec] = useState('2');
  const [noisePct, setNoisePct] = useState('8');
  const [dropoutPct, setDropoutPct] = useState('10');
  const [running, setRunning] = useState(false);
  const [points, setPoints] = useState<SimulatedPoint[]>([]);
  const timerRef = useRef<number | null>(null);

  const profile = PROFILES[profileKey] ?? PROFILES.water_ph;

  useEffect(() => {
    if (!running) {
      if (timerRef.current !== null) {
        window.clearInterval(timerRef.current);
        timerRef.current = null;
      }
      return;
    }

    const emitOne = () => {
      const drop = Math.max(0, Math.min(90, Number(dropoutPct) || 0)) / 100;
      const noise = Math.max(0, Math.min(50, Number(noisePct) || 0)) / 100;
      const isDropout = Math.random() < drop;
      const delta = (Math.random() * 2 - 1) * noise * profile.base;
      const val = isDropout
        ? null
        : Number(Math.max(profile.min, Math.min(profile.max, profile.base + delta)).toFixed(2));
      setPoints((prev) => [
        {
          id: `sim-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
          ts: new Date().toISOString(),
          parameter: profile.parameter,
          unit: profile.unit,
          value: val,
          origin: 'SIMULATED_DATA' as const,
        },
        ...prev,
      ].slice(0, 40));
    };

    emitOne();
    const ms = Math.max(1000, (Number(intervalSec) || 2) * 1000);
    timerRef.current = window.setInterval(emitOne, ms);

    return () => {
      if (timerRef.current !== null) {
        window.clearInterval(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [running, profileKey, intervalSec, noisePct, dropoutPct, profile]);

  return (
    <Panel
      eyebrow="Browser-Only Telemetry Sandbox"
      title="SensorSimulator"
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <Badge text={running ? 'SIMULATING' : 'STOPPED'} tone={running ? 'simulated' : 'neutral'} size="sm" />
          <Button
            type="button"
            variant={running ? 'secondary' : 'primary'}
            size="sm"
            leadingIcon={running ? <Square className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
            onClick={() => setRunning((r) => !r)}
          >
            {running ? 'Stop' : 'Start'}
          </Button>
          <Button
            type="button"
            variant="tertiary"
            size="sm"
            leadingIcon={<Trash2 className="h-3.5 w-3.5" />}
            onClick={() => setPoints([])}
            disabled={points.length === 0}
          >
            Clear
          </Button>
        </div>
      }
    >
      <div className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <Select
            label="Parameter profile"
            value={profileKey}
            disabled={running}
            onChange={(e) => setProfileKey(e.target.value)}
            options={Object.entries(PROFILES).map(([key, p]) => ({
              value: key,
              label: `${p.label} (${p.unit})`,
            }))}
          />
          <TextField
            label="Interval (seconds)"
            value={intervalSec}
            disabled={running}
            onChange={(e) => setIntervalSec(e.target.value)}
          />
          <TextField
            label="Noise (± %)"
            value={noisePct}
            onChange={(e) => setNoisePct(e.target.value)}
          />
          <TextField
            label="Dropout rate (%)"
            value={dropoutPct}
            onChange={(e) => setDropoutPct(e.target.value)}
          />
        </div>

        {points.length === 0 ? (
          <div className="py-6 text-center type-body-s text-[var(--color-text-muted)] border border-dashed border-[var(--color-border-subtle)] rounded-[var(--radius-s)] flex flex-col items-center gap-2">
            <FlaskConical className="h-5 w-5 text-[var(--color-text-muted)]" aria-hidden="true" />
            <span>Press Start to generate browser-only SIMULATED_DATA readings.</span>
          </div>
        ) : (
          <div className="overflow-x-auto max-h-64 overflow-y-auto border border-[var(--color-border-subtle)] rounded-[var(--radius-s)]">
            <table className="w-full text-left border-collapse type-body-s">
              <thead className="bg-[var(--color-bg-sunken)] sticky top-0">
                <tr className="border-b border-[var(--color-border-subtle)] text-[var(--color-text-muted)]">
                  <th className="py-2 px-3 font-medium">Timestamp (UTC)</th>
                  <th className="py-2 px-3 font-medium">Parameter</th>
                  <th className="py-2 px-3 font-medium">Generated Value</th>
                  <th className="py-2 px-3 font-medium">Origin</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--color-border-subtle)]">
                {points.map((pt) => (
                  <tr key={pt.id}>
                    <td className="py-1.5 px-3 font-mono text-xs text-[var(--color-text-secondary)] whitespace-nowrap">
                      {pt.ts.replace('T', ' ').slice(0, 19)}
                    </td>
                    <td className="py-1.5 px-3 uppercase text-xs">{pt.parameter}</td>
                    <td className="py-1.5 px-3 font-mono text-xs">
                      {pt.value === null ? 'UNAVAILABLE (dropout)' : `${pt.value} ${pt.unit}`}
                    </td>
                    <td className="py-1.5 px-3">
                      <Badge text="SIMULATED" tone="simulated" size="sm" />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </Panel>
  );
};
