import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Activity, ArrowDownRight, ArrowUpRight, Minus, RefreshCw, TrendingUp } from 'lucide-react';
import type { RouteMeta } from '../../app/routeCatalog';
import { AppShell } from '../../components/layout';
import { ChartFrame, type ChartSeries } from '../../components/data/ChartFrame';
import { Badge, Button, EmptyState, Panel, SegmentedControl, Select } from '../../components/ui';
import { formatSafeUtcIso } from '../../components/ErrorBoundary';
import { apiRequest } from '../../services/apiClient';
import type { ProbabilisticForecastResult } from './forecastEngine';

interface TelemetryReadinessRow {
  seriesId: string;
  deviceId: string;
  parameter: string;
  unit: string;
  samplesStored: number;
  forecastReady: boolean;
  latestUtc: string;
}

interface ForecastApiResponse {
  ok: boolean;
  status: 'ACTIVE' | 'COLLECTING_BASELINE';
  engine: string;
  minBaselineSamplesRequired: number;
  location: { lat: number; lng: number; siteName: string };
  horizon: '24h' | '72h' | '7d';
  generatedAt: string;
  forecasts: ProbabilisticForecastResult[];
  telemetryReadiness: TelemetryReadinessRow[];
  providerReachable: boolean;
}

const REGION_PRESETS = [
  { id: 'dhaka', label: 'Dhaka Atmospheric Basin', lat: 23.8103, lng: 90.4125 },
  { id: 'london', label: 'London Thames Corridor', lat: 51.5072, lng: -0.1276 },
  { id: 'sf', label: 'San Francisco Bay Basin', lat: 37.7749, lng: -122.4194 },
  { id: 'potomac', label: 'Potomac River Watershed', lat: 38.9072, lng: -77.0369 },
  { id: 'nairobi', label: 'Nairobi Highland Station', lat: -1.2921, lng: 36.8219 },
] as const;

export const ForecastsPage: React.FC<{ routeMeta: RouteMeta }> = ({ routeMeta }) => {
  const [regionId, setRegionId] = useState<string>('dhaka');
  const [horizon, setHorizon] = useState<'24h' | '72h' | '7d'>('72h');
  const [selectedSeriesId, setSelectedSeriesId] = useState<string>('');
  const [data, setData] = useState<ForecastApiResponse | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const selectedRegion = useMemo(
    () => REGION_PRESETS.find((r) => r.id === regionId) ?? REGION_PRESETS[0],
    [regionId],
  );

  const loadForecasts = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    const params = new URLSearchParams({
      lat: String(selectedRegion.lat),
      lng: String(selectedRegion.lng),
      siteName: selectedRegion.label,
      horizon,
    });
    const res = await apiRequest<ForecastApiResponse>(`/monitoring/forecasts?${params.toString()}`);
    if (!res.ok || !res.data) {
      setError(res.error?.message || 'Unable to reach predictive forecasting service.');
      setData(null);
    } else {
      setData(res.data);
      const list = res.data.forecasts ?? [];
      setSelectedSeriesId((prev) => (prev && list.some((f) => f.seriesId === prev) ? prev : list[0]?.seriesId || ''));
    }
    setIsLoading(false);
  }, [horizon, selectedRegion.label, selectedRegion.lat, selectedRegion.lng]);

  useEffect(() => {
    void loadForecasts();
  }, [loadForecasts]);

  const activeForecast = useMemo(
    () =>
      data?.forecasts.find((f) => f.seriesId === selectedSeriesId) ??
      data?.forecasts[0] ??
      null,
    [data?.forecasts, selectedSeriesId],
  );

  const chartSeries: ChartSeries[] = useMemo(() => {
    if (!activeForecast) return [];

    const historyPoints = activeForecast.history.slice(-24).map((pt) => ({
      timestamp: pt.timestamp,
      label: pt.timestamp.slice(5, 16).replace('T', ' '),
      value: pt.value,
      quality: 'GOOD' as const,
    }));

    const stepCap = horizon === '24h' ? 24 : horizon === '72h' ? 36 : 48;
    const stride = Math.max(1, Math.floor(activeForecast.steps.length / stepCap));
    const sampledSteps = activeForecast.steps.filter((_, idx) => idx % stride === 0 || idx === activeForecast.steps.length - 1);

    const forecastPoints = sampledSteps.map((st) => ({
      timestamp: st.timestamp,
      label: st.timestamp.slice(5, 16).replace('T', ' '),
      value: st.point,
      lowerBand: st.lower95,
      upperBand: st.upper95,
    }));

    const baselineOrigin = activeForecast.origin === 'OFFICIAL_EXTERNAL_DATA' ? ('IMPORTED' as const) : ('MEASURED' as const);

    const seriesList: ChartSeries[] = [
      {
        id: 'observed-history',
        label: 'Observed Baseline',
        origin: baselineOrigin,
        strokeKind: 'solid',
        points: historyPoints,
      },
      {
        id: 'probabilistic-forecast',
        label: 'Damped Holt Forecast (95% CI)',
        origin: 'INFERRED',
        isInferred: true,
        strokeKind: 'dashed',
        points: forecastPoints,
      },
    ];

    const hasCamsRef = sampledSteps.some((st) => st.referenceModelValue !== null && st.referenceModelValue !== undefined);
    if (hasCamsRef) {
      seriesList.push({
        id: 'cams-reference',
        label: 'Copernicus CAMS Forecast',
        origin: 'IMPORTED',
        strokeKind: 'dotted',
        points: sampledSteps.map((st) => ({
          timestamp: st.timestamp,
          label: st.timestamp.slice(5, 16).replace('T', ' '),
          value: st.referenceModelValue ?? null,
        })),
      });
    }

    return seriesList;
  }, [activeForecast, horizon]);

  const handleExportCsv = () => {
    if (!activeForecast) return;
    const rows = [
      ['type', 'timestamp_utc', 'value', 'lower_80', 'upper_80', 'lower_95', 'upper_95', 'cams_reference', 'unit'],
      ...activeForecast.history.map((h) => [
        'OBSERVED',
        h.timestamp,
        String(h.value),
        '',
        '',
        '',
        '',
        '',
        activeForecast.unit,
      ]),
      ...activeForecast.steps.map((s) => [
        'FORECAST',
        s.timestamp,
        String(s.point),
        String(s.lower80),
        String(s.upper80),
        String(s.lower95),
        String(s.upper95),
        s.referenceModelValue !== null && s.referenceModelValue !== undefined ? String(s.referenceModelValue) : '',
        activeForecast.unit,
      ]),
    ];
    const csv = rows.map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ecosphere-forecast-${activeForecast.parameter}-${horizon}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const trendBadge = activeForecast
    ? activeForecast.metrics.trendDirection === 'RISING'
      ? {
          text: `Rising (${activeForecast.metrics.horizonDeltaPct > 0 ? '+' : ''}${activeForecast.metrics.horizonDeltaPct}%)`,
          tone: 'warning' as const,
          icon: <ArrowUpRight className="h-3 w-3" />,
        }
      : activeForecast.metrics.trendDirection === 'FALLING'
        ? {
            text: `Falling (${activeForecast.metrics.horizonDeltaPct}%)`,
            tone: 'success' as const,
            icon: <ArrowDownRight className="h-3 w-3" />,
          }
        : {
            text: `Stable (${activeForecast.metrics.horizonDeltaPct > 0 ? '+' : ''}${activeForecast.metrics.horizonDeltaPct}%)`,
            tone: 'info' as const,
            icon: <Minus className="h-3 w-3" />,
          }
    : null;

  return (
    <AppShell routeMeta={routeMeta}>
      <div className="space-y-6 pb-12">
        {/* Control Bar */}
        <Panel
          eyebrow="Predictive Environmental Analytics"
          title="Multi-Step Probabilistic Forecasting"
          actions={
            <div className="flex flex-wrap items-center gap-2">
              <Badge
                text={data?.status === 'ACTIVE' ? 'ENGINE ACTIVE' : 'BASELINE READY'}
                tone="success"
                size="sm"
                icon={<TrendingUp className="h-3 w-3" />}
              />
              <Link to="/app/intelligence/anomalies">
                <Button type="button" variant="secondary" size="sm" leadingIcon={<Activity className="h-3.5 w-3.5" />}>
                  Anomaly Detection
                </Button>
              </Link>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                leadingIcon={<RefreshCw className="h-3.5 w-3.5" />}
                onClick={() => void loadForecasts()}
                disabled={isLoading}
              >
                Refresh
              </Button>
            </div>
          }
        >
          <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-end">
            <div className="md:col-span-4">
              <Select
                label="Monitoring Region"
                value={regionId}
                onChange={(e) => setRegionId(e.target.value)}
                options={REGION_PRESETS.map((r) => ({ value: r.id, label: r.label }))}
              />
            </div>

            <div className="md:col-span-5">
              <Select
                label="Validated Time-Series"
                value={selectedSeriesId}
                onChange={(e) => setSelectedSeriesId(e.target.value)}
                options={
                  data?.forecasts.length
                    ? data.forecasts.map((f) => ({
                        value: f.seriesId,
                        label: `${f.label} (${f.metrics.sampleCount} samples · ${f.unit})`,
                      }))
                    : [{ value: '', label: 'Loading available forecast streams…' }]
                }
              />
            </div>

            <div className="md:col-span-3">
              <p className="type-label text-[var(--color-text-secondary)] mb-1.5">Forecast Horizon</p>
              <SegmentedControl
                ariaLabel="Forecast horizon"
                value={horizon}
                onChange={(val) => setHorizon(val as '24h' | '72h' | '7d')}
                options={[
                  { value: '24h', label: '24 Hours' },
                  { value: '72h', label: '72 Hours' },
                  { value: '7d', label: '7 Days' },
                ]}
              />
            </div>
          </div>
        </Panel>

        {/* Active Series Metrics */}
        {activeForecast && (
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
            <div className="p-4 rounded-[var(--radius-m)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-surface)]">
              <p className="type-eyebrow text-[var(--color-text-muted)]">Latest Observed</p>
              <p className="mt-1 text-2xl font-semibold tabular-nums-lining text-[var(--color-text-primary)]">
                {activeForecast.metrics.latestObserved}{' '}
                <span className="text-xs font-normal text-[var(--color-text-muted)]">{activeForecast.unit}</span>
              </p>
            </div>

            <div className="p-4 rounded-[var(--radius-m)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-surface)]">
              <p className="type-eyebrow text-[var(--color-text-muted)]">Horizon Endpoint</p>
              <p className="mt-1 text-2xl font-semibold tabular-nums-lining text-[var(--color-text-primary)]">
                {activeForecast.steps[activeForecast.steps.length - 1]?.point ?? '—'}{' '}
                <span className="text-xs font-normal text-[var(--color-text-muted)]">{activeForecast.unit}</span>
              </p>
            </div>

            <div className="p-4 rounded-[var(--radius-m)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-surface)]">
              <p className="type-eyebrow text-[var(--color-text-muted)]">Trajectory</p>
              <div className="mt-2">
                {trendBadge && <Badge text={trendBadge.text} tone={trendBadge.tone} size="sm" icon={trendBadge.icon} />}
              </div>
            </div>

            <div className="p-4 rounded-[var(--radius-m)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-surface)]">
              <p className="type-eyebrow text-[var(--color-text-muted)]">Walk-Forward RMSE / MAE</p>
              <p className="mt-1 font-mono text-sm font-semibold text-[var(--color-text-primary)]">
                {activeForecast.metrics.rmse} / {activeForecast.metrics.mae} {activeForecast.unit}
              </p>
            </div>

            <div className="p-4 rounded-[var(--radius-m)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-surface)]">
              <p className="type-eyebrow text-[var(--color-text-muted)]">Validated History</p>
              <p className="mt-1 text-2xl font-semibold tabular-nums-lining text-[var(--color-text-primary)]">
                {activeForecast.metrics.sampleCount}{' '}
                <span className="text-xs font-normal text-[var(--color-text-muted)]">pts</span>
              </p>
            </div>
          </div>
        )}

        {/* Interactive ChartFrame */}
        <ChartFrame
          title={activeForecast ? activeForecast.label : 'Environmental Time-Series Forecast'}
          description="Combines validated historical observations with Damped Holt exponential smoothing, conformal 95% confidence bounds, and official CAMS reference forecasts."
          metric={activeForecast?.parameter.toUpperCase() || 'PM25'}
          unit={activeForecast?.unit || 'ug/m3'}
          locationLabel={selectedRegion.label}
          timeRangeLabel={`Observed baseline + next ${horizon.toUpperCase()}`}
          lastUpdatedAt={data?.generatedAt || new Date().toISOString()}
          provenance={{
            origin: activeForecast?.origin === 'MEASURED' ? 'MEASURED' : 'IMPORTED',
            sourceName: activeForecast?.attribution ?? 'Open-Meteo CAMS & Local Monitoring',
            observedAt: activeForecast?.metrics.latestObservedAt || data?.generatedAt || new Date().toISOString(),
            isDemo: false,
            isSimulated: false,
            quality: 'GOOD',
            method: activeForecast?.modelName ?? 'Damped Holt Conformal Predictor',
          }}
          series={chartSeries}
          status={isLoading ? 'loading' : error ? 'error' : chartSeries.length > 0 ? 'ready' : 'empty'}
          errorMessage={error ?? undefined}
          onRetry={() => void loadForecasts()}
          onExport={activeForecast ? handleExportCsv : undefined}
        />

        {/* Multi-Step Horizon Projection Table */}
        {activeForecast && (
          <Panel
            eyebrow="Probabilistic Interval Schedule"
            title="Key Horizon Milestones (80% & 95% Conformal Prediction Intervals)"
            footer="All prediction intervals widen dynamically with forecast lead time from walk-forward out-of-sample residuals."
          >
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse type-body-s">
                <thead>
                  <tr className="border-b border-[var(--color-border-strong)] text-[var(--color-text-muted)]">
                    <th className="py-2 pr-3 font-medium">Lead Step</th>
                    <th className="py-2 pr-3 font-medium">Timestamp (UTC)</th>
                    <th className="py-2 pr-3 font-medium">Point Forecast</th>
                    <th className="py-2 pr-3 font-medium">80% Interval</th>
                    <th className="py-2 pr-3 font-medium">95% Interval</th>
                    <th className="py-2 font-medium">CAMS Reference</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--color-border-subtle)]">
                  {activeForecast.steps
                    .filter((_, idx) => idx === 0 || (idx + 1) % Math.max(1, Math.floor(activeForecast.steps.length / 8)) === 0 || idx === activeForecast.steps.length - 1)
                    .map((st) => (
                      <tr key={st.step}>
                        <td className="py-2.5 pr-3 font-mono text-xs">+{st.step}h</td>
                        <td className="py-2.5 pr-3 font-mono text-xs text-[var(--color-text-secondary)] whitespace-nowrap">
                          {st.timestamp.replace('T', ' ').slice(0, 16)}
                        </td>
                        <td className="py-2.5 pr-3 font-semibold tabular-nums-lining">
                          {st.point} {activeForecast.unit}
                        </td>
                        <td className="py-2.5 pr-3 font-mono text-xs tabular-nums-lining">
                          {st.lower80} – {st.upper80}
                        </td>
                        <td className="py-2.5 pr-3 font-mono text-xs tabular-nums-lining">
                          {st.lower95} – {st.upper95}
                        </td>
                        <td className="py-2.5 font-mono text-xs tabular-nums-lining text-[var(--color-text-muted)]">
                          {st.referenceModelValue !== null && st.referenceModelValue !== undefined
                            ? `${st.referenceModelValue} ${activeForecast.unit}`
                            : '—'}
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          </Panel>
        )}

        {/* Local Telemetry Stream Forecast Eligibility */}
        <Panel
          eyebrow="Connected Sensor Telemetry Streams"
          title="Device Time-Series Readiness"
        >
          {!data?.telemetryReadiness || data.telemetryReadiness.length === 0 ? (
            <EmptyState
              title="Regional CAMS atmospheric forecasting active"
              reason="Regional hourly air quality forecasts above are live. Any physical IoT device ingesting 15 or more validated telemetry readings will also appear automatically in the forecast selector."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse type-body-s">
                <thead>
                  <tr className="border-b border-[var(--color-border-strong)] text-[var(--color-text-muted)]">
                    <th className="py-2 pr-3 font-medium">Device &amp; Parameter</th>
                    <th className="py-2 pr-3 font-medium">Validated Samples</th>
                    <th className="py-2 pr-3 font-medium">Unit</th>
                    <th className="py-2 pr-3 font-medium">Status</th>
                    <th className="py-2 font-medium">Latest (UTC)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--color-border-subtle)]">
                  {data.telemetryReadiness.map((row) => (
                    <tr key={row.seriesId}>
                      <td className="py-2.5 pr-3 font-medium text-[var(--color-text-primary)]">
                        {row.deviceId} · {row.parameter.toUpperCase()}
                      </td>
                      <td className="py-2.5 pr-3 tabular-nums-lining">{row.samplesStored}</td>
                      <td className="py-2.5 pr-3">{row.unit}</td>
                      <td className="py-2.5 pr-3">
                        <Badge
                          text={row.forecastReady ? 'FORECAST ACTIVE' : `${row.samplesStored} / ${data.minBaselineSamplesRequired} COLLECTED`}
                          tone={row.forecastReady ? 'success' : 'info'}
                          size="sm"
                        />
                      </td>
                      <td className="py-2.5 text-[var(--color-text-muted)] whitespace-nowrap">
                        {formatSafeUtcIso(row.latestUtc, 19)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
      </div>
    </AppShell>
  );
};
