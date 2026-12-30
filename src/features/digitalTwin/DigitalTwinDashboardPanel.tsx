import React from 'react';
import { Activity, Archive, CheckCircle2, Cpu, Droplets, FolderOpen, GitCompare, PlusCircle, ShieldAlert } from 'lucide-react';
import { Alert, Badge, Button, EmptyState, Panel } from '../../components/ui';
import type { ModelRunRecord, WatershedModelRecord } from '../../server/digitalTwin/digitalTwinTypes';
import type { DigitalTwinStatusResponse } from './digitalTwinService';

interface Props {
  statusInfo: DigitalTwinStatusResponse | null;
  models: WatershedModelRecord[];
  recentRuns: ModelRunRecord[];
  selectedModelId: string | null;
  isVerifiedCloud: boolean;
  onSelectModel: (modelId: string) => void;
  onStartNewModel: () => void;
  onArchiveModel: (modelId: string) => void;
}

export function statusBadgeTone(status: string): 'success' | 'warning' | 'error' | 'info' | 'neutral' {
  if (status === 'INDEPENDENTLY_VALIDATED') return 'success';
  if (status === 'CALIBRATED' || status === 'INPUT_VALIDATED' || status === 'READY_TO_RUN') return 'info';
  if (status === 'COMPLETED_UNCALIBRATED' || status === 'RUNNING') return 'warning';
  if (status === 'FAILED' || status === 'CANCELLED') return 'error';
  return 'neutral';
}

export const DigitalTwinDashboardPanel: React.FC<Props> = ({
  statusInfo,
  models,
  recentRuns,
  selectedModelId,
  isVerifiedCloud,
  onSelectModel,
  onStartNewModel,
  onArchiveModel,
}) => {
  const deps = statusInfo?.dependencies;
  const completedRuns = recentRuns.filter(
    (r) =>
      r.status === 'COMPLETED_UNCALIBRATED' ||
      r.status === 'CALIBRATED' ||
      r.status === 'INDEPENDENTLY_VALIDATED',
  );
  const calibratedCount = models.filter((m) => m.calibrationStatus === 'CALIBRATED').length;
  const validatedCount = models.filter((m) => m.validationStatus === 'INDEPENDENTLY_VALIDATED').length;

  return (
    <div className="space-y-6">
      {/* Live KPI Telemetry Strip */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Panel className="border-l-4 border-l-cyan-600">
          <div className="flex items-center justify-between text-xs font-medium uppercase tracking-wide text-slate-500">
            <span>Watershed Models</span>
            <Droplets className="h-4 w-4 text-cyan-600" />
          </div>
          <p className="mt-2 font-mono text-2xl font-semibold tabular-nums text-slate-900">{models.length}</p>
          <p className="mt-1 text-xs text-slate-600">
            {calibratedCount} calibrated / {validatedCount} independently validated
          </p>
        </Panel>

        <Panel className="border-l-4 border-l-emerald-600">
          <div className="flex items-center justify-between text-xs font-medium uppercase tracking-wide text-slate-500">
            <span>Simulation Runs</span>
            <Activity className="h-4 w-4 text-emerald-600" />
          </div>
          <p className="mt-2 font-mono text-2xl font-semibold tabular-nums text-slate-900">{recentRuns.length}</p>
          <p className="mt-1 text-xs text-slate-600">
            {completedRuns.length} completed SWMM runs in workspace
          </p>
        </Panel>

        <Panel className="border border-zinc-300">
          <div className="flex items-center justify-between text-xs font-medium uppercase tracking-wide text-slate-500">
            <span>SWMM Physics Engine</span>
            <Cpu className="h-4 w-4 text-zinc-800" />
          </div>
          <p className="mt-2 font-mono text-lg font-semibold text-slate-900">
            {deps?.pythonEngine.swmmAvailable ? `EPA SWMM ${deps.pythonEngine.swmmVersion || '5.2.4'}` : 'Engine Offline'}
          </p>
          <p className="mt-1 text-xs text-slate-600">
            Python {deps?.pythonEngine.pythonVersion || '—'} · PyProj/Shapely/SciPy
          </p>
        </Panel>

        <Panel className="border-l-4 border-l-amber-600">
          <div className="flex items-center justify-between text-xs font-medium uppercase tracking-wide text-slate-500">
            <span>Upstream EcoSphere Inputs</span>
            <GitCompare className="h-4 w-4 text-amber-600" />
          </div>
          <p className="mt-2 font-mono text-sm font-semibold tabular-nums text-slate-900">
            Sat: {deps?.f03.savedRunsCount ?? 0} · Basins: {deps?.f04.watershedsCount ?? 0} · Lab: {deps?.f05.validatedWaterRecordsCount ?? 0}
          </p>
          <p className="mt-1 text-xs text-slate-600">Live counts from Copernicus, Hydrology &amp; QA/QC Lab</p>
        </Panel>
      </div>

      {/* Scientific Integrity & Dependency Readiness Notice */}
      {statusInfo?.disclaimer && (
        <Alert
          tone="info"
          title="Scientific Provenance & Calibration Policy"
          message={statusInfo.disclaimer}
        />
      )}

      {/* Dependency Readiness Cards */}
      {deps && (
        <Panel title="Integrated Data Source Readiness (Live Database Audit)">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-4">
              <div className="flex items-center justify-between">
                <span className="text-sm font-semibold text-slate-900">Satellite Cover</span>
                <Badge text={deps.f03.status} tone={deps.f03.savedRunsCount > 0 ? 'success' : 'warning'} />
              </div>
              <p className="mt-2 text-xs text-slate-600">{deps.f03.message}</p>
            </div>
            <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-4">
              <div className="flex items-center justify-between">
                <span className="text-sm font-semibold text-slate-900">Watersheds &amp; DEM</span>
                <Badge text={deps.f04.status} tone={deps.f04.watershedsCount > 0 ? 'success' : 'warning'} />
              </div>
              <p className="mt-2 text-xs text-slate-600">{deps.f04.message}</p>
            </div>
            <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-4">
              <div className="flex items-center justify-between">
                <span className="text-sm font-semibold text-slate-900">Water Quality Lab</span>
                <Badge text={deps.f05.status} tone={deps.f05.validatedWaterRecordsCount > 0 ? 'success' : 'warning'} />
              </div>
              <p className="mt-2 text-xs text-slate-600">{deps.f05.message}</p>
            </div>
          </div>
        </Panel>
      )}

      {/* Existing Models List */}
      <Panel
        title="Watershed Digital Twin Models"
        actions={
          <Button
            variant="primary"
            size="sm"
            leadingIcon={<PlusCircle className="h-4 w-4" />}
            onClick={onStartNewModel}
            disabled={!isVerifiedCloud}
          >
            New Digital Twin Model
          </Button>
        }
      >
        {!isVerifiedCloud ? (
          <EmptyState
            title="Sign in with a verified cloud account"
            reason="Watershed models, SWMM simulation runs, and SHA-256 exports are persisted per user and require verified Firebase authentication."
          />
        ) : models.length === 0 ? (
          <EmptyState
            title="No watershed digital twin models created yet"
            reason="Launch the guided Model Creation Wizard to start from the Buriganga–Turag urban sub-basin template, a delineated watershed, or a custom catchment boundary."
            action={{ label: 'Create First Watershed Model', onClick: onStartNewModel }}
          />
        ) : (
          <div className="divide-y divide-slate-200">
            {models.map((m) => {
              const isSelected = m.id === selectedModelId;
              return (
                <div
                  key={m.id}
                  className={`flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between ${
                    isSelected ? 'rounded-lg bg-cyan-50/50 px-3' : ''
                  }`}
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-slate-900">{m.name}</span>
                      <Badge text={m.status} tone={statusBadgeTone(m.status)} />
                      <Badge text={m.calibrationStatus} tone={m.calibrationStatus === 'CALIBRATED' ? 'info' : 'neutral'} />
                      <Badge text={m.validationStatus} tone={m.validationStatus === 'INDEPENDENTLY_VALIDATED' ? 'success' : 'neutral'} />
                    </div>
                    <p className="text-xs text-slate-600">
                      Study area: <span className="font-medium text-slate-800">{m.studyArea}</span> · CRS EPSG:{m.crsEpsg} ·
                      Drainage origin: <span className="font-mono">{m.provenance.drainageOrigin}</span>
                    </p>
                    <p className="font-mono text-[11px] text-slate-500">
                      ID: {m.id} · v{m.modelVersion} · Updated {new Date(m.updatedAt).toLocaleString()}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      variant={isSelected ? 'primary' : 'secondary'}
                      size="sm"
                      leadingIcon={<FolderOpen className="h-3.5 w-3.5" />}
                      onClick={() => onSelectModel(m.id)}
                    >
                      {isSelected ? 'Workspace Active' : 'Open Workspace'}
                    </Button>
                    <Button
                      variant="tertiary"
                      size="sm"
                      onClick={() => onArchiveModel(m.id)}
                      title="Archive or remove draft model"
                    >
                      <Archive className="mr-1 h-3.5 w-3.5" />
                      Archive
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Panel>

      {/* Recent Runs Quick Table */}
      {isVerifiedCloud && recentRuns.length > 0 && (
        <Panel title="Recent Simulation Runs">
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
              <thead className="bg-slate-50 text-slate-600">
                <tr>
                  <th className="px-3 py-2 font-semibold">Run ID</th>
                  <th className="px-3 py-2 font-semibold">Status</th>
                  <th className="px-3 py-2 font-semibold">Runoff Vol (m3)</th>
                  <th className="px-3 py-2 font-semibold">Peak Outflow (cms)</th>
                  <th className="px-3 py-2 font-semibold">Mass Balance</th>
                  <th className="px-3 py-2 font-semibold">Started</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {recentRuns.slice(0, 8).map((r) => (
                  <tr key={r.id} className="hover:bg-slate-50">
                    <td className="px-3 py-2 font-mono text-slate-800">{r.id}</td>
                    <td className="px-3 py-2">
                      <Badge text={r.status} tone={statusBadgeTone(r.status)} size="sm" />
                    </td>
                    <td className="px-3 py-2 font-mono tabular-nums">
                      {r.results?.summary.totalRunoffVolumeM3 ?? '—'}
                    </td>
                    <td className="px-3 py-2 font-mono tabular-nums">
                      {r.results?.summary.peakOutfallDischargeCms ?? '—'}
                    </td>
                    <td className="px-3 py-2">
                      {r.results ? (
                        r.results.massBalance.overallVerified ? (
                          <span className="inline-flex items-center gap-1 text-emerald-700">
                            <CheckCircle2 className="h-3.5 w-3.5" /> Verified
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-amber-700">
                            <ShieldAlert className="h-3.5 w-3.5" /> Check Residual
                          </span>
                        )
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="px-3 py-2 text-slate-600">{new Date(r.startedAt).toLocaleString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
      )}
    </div>
  );
};
