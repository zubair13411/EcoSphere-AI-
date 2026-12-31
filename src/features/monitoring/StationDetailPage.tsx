import React, { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, Download, RefreshCw } from 'lucide-react';
import type { RouteMeta } from '../../app/routeCatalog';
import { AppShell } from '../../components/layout';
import { Alert, Badge, Button, EmptyState, Panel } from '../../components/ui';
import { formatSafeUtcIso } from '../../components/ErrorBoundary';
import { apiRequest } from '../../services/apiClient';
import {
  type EnvironmentalDeviceDto,
  type ExternalProviderResultDto,
  type MonitoringStationDto,
  type StoredMeasurementDto,
  getOriginBadgeProps,
  getValidationBadgeTone,
} from './monitoringTypes';

export const StationDetailPage: React.FC<{
  routeMeta: RouteMeta;
  domain: 'water' | 'air';
}> = ({ routeMeta, domain }) => {
  const { stationId = '' } = useParams();
  const [station, setStation] = useState<MonitoringStationDto | null>(null);
  const [devices, setDevices] = useState<EnvironmentalDeviceDto[]>([]);
  const [measurements, setMeasurements] = useState<StoredMeasurementDto[]>([]);
  const [providerReadings, setProviderReadings] = useState<ExternalProviderResultDto['readings']>([]);
  const [providerAttribution, setProviderAttribution] = useState<string>('');
  const [providerStatus, setProviderStatus] = useState<string>('LOADING');
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadStation = useCallback(async () => {
    setIsLoading(true);
    setError(null);

    const decodedId = decodeURIComponent(stationId).trim();
    const [stationsRes, devicesRes, measRes, provRes] = await Promise.all([
      apiRequest<{ stations: MonitoringStationDto[] }>('/monitoring/stations'),
      apiRequest<{ devices: EnvironmentalDeviceDto[] }>('/monitoring/devices'),
      apiRequest<{ measurements: StoredMeasurementDto[] }>('/monitoring/measurements?limit=100'),
      apiRequest<{ providers: ExternalProviderResultDto[] }>('/monitoring/providers'),
    ]);

    if (!stationsRes.ok && !devicesRes.ok && !provRes.ok) {
      setError('Unable to reach monitoring backend endpoints.');
      setIsLoading(false);
      return;
    }

    const foundStation = (stationsRes.data?.stations ?? []).find(
      (s) => s.id === decodedId || s.code === decodedId,
    ) ?? null;
    setStation(foundStation);

    const matchedDevices = (devicesRes.data?.devices ?? []).filter(
      (d) => d.stationId === decodedId || d.deviceId === decodedId || (foundStation && d.stationId === foundStation.id),
    );
    setDevices(matchedDevices);

    const deviceIds = new Set(matchedDevices.map((d) => d.deviceId));
    setMeasurements(
      (measRes.data?.measurements ?? []).filter((m) => deviceIds.has(m.deviceId) || m.deviceId === decodedId),
    );

    const providers = provRes.data?.providers ?? [];
    const targetProviderIds = domain === 'water' ? ['usgs-nwis'] : ['open-meteo-aq', 'openaq-v3'];
    const relevantProviders = providers.filter((p) => targetProviderIds.includes(p.providerId));
    const matchedReadings = relevantProviders.flatMap((p) =>
      p.readings.filter((r) => r.siteId === decodedId || r.siteId.includes(decodedId)),
    );
    setProviderReadings(matchedReadings);
    setProviderAttribution(relevantProviders.map((p) => p.attribution).join(' · '));
    setProviderStatus(
      matchedReadings.length > 0
        ? 'LIVE_CONNECTED'
        : relevantProviders.some((p) => p.status === 'LIVE_CONNECTED')
          ? 'SITE_NOT_IN_FEED'
          : relevantProviders.some((p) => p.status === 'CONFIGURATION_REQUIRED')
            ? 'CONFIGURATION_REQUIRED'
            : 'UNAVAILABLE',
    );
    setIsLoading(false);
  }, [domain, stationId]);

  useEffect(() => {
    void loadStation();
  }, [loadStation]);

  const handleExportCsv = () => {
    const rows = [
      ['source', 'id', 'parameter', 'value', 'unit', 'origin', 'validation_status', 'observed_at'],
      ...measurements.map((m) => [
        'device_measurement',
        m.id,
        m.measurementType,
        m.rawValue === null ? 'UNAVAILABLE' : String(m.rawValue),
        m.unit,
        m.dataOrigin,
        m.validationStatus,
        m.measuredAt,
      ]),
      ...providerReadings.map((r) => [
        r.providerId,
        r.id,
        r.parameter,
        r.value === null ? 'UNAVAILABLE' : String(r.value),
        r.unit,
        r.dataOrigin,
        r.validationStatus,
        r.observedAt,
      ]),
    ];
    const csv = rows.map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${domain}-station-${stationId}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const backPath = domain === 'water' ? '/app/monitoring/water' : '/app/monitoring/air';
  const hasAnyRecord = Boolean(station || devices.length > 0 || measurements.length > 0 || providerReadings.length > 0);

  return (
    <AppShell routeMeta={routeMeta}>
      <div className="space-y-6 pb-12">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link to={backPath}>
            <Button type="button" variant="tertiary" size="sm" leadingIcon={<ArrowLeft className="h-4 w-4" />}>
              Back to {domain === 'water' ? 'Water Monitoring' : 'Air Quality Monitoring'}
            </Button>
          </Link>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              leadingIcon={<RefreshCw className="h-3.5 w-3.5" />}
              onClick={() => void loadStation()}
            >
              Refresh
            </Button>
            {(measurements.length > 0 || providerReadings.length > 0) && (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                leadingIcon={<Download className="h-3.5 w-3.5" />}
                onClick={handleExportCsv}
              >
                Export CSV
              </Button>
            )}
          </div>
        </div>

        {error && <Alert tone="error" title="Station data load failed" message={error} />}

        <Panel
          eyebrow={`${domain.toUpperCase()} Station Profile`}
          title={station?.name || providerReadings[0]?.siteName || `Station ${stationId}`}
          isLoading={isLoading}
          actions={
            <div className="flex flex-wrap gap-2">
              <Badge text={`ID: ${stationId}`} tone="neutral" size="sm" />
              <Badge
                text={
                  providerStatus === 'CONFIGURATION_REQUIRED'
                    ? 'OPTIONAL KEY'
                    : providerStatus === 'UNAVAILABLE'
                      ? 'LOCAL ONLY'
                      : providerStatus
                }
                tone={
                  providerStatus === 'LIVE_CONNECTED'
                    ? 'success'
                    : providerStatus === 'CONFIGURATION_REQUIRED'
                      ? 'info'
                      : 'neutral'
                }
                size="sm"
              />
            </div>
          }
        >
          {!hasAnyRecord ? (
            <EmptyState
              title="No live or registered station record matched this ID"
              reason={`No registered ${domain} station, linked sensor device, or active official provider stream matched "${stationId}". EcoSphere AI never fabricates station readings.`}
            />
          ) : (
            <div className="space-y-6">
              {station && (
                <dl className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 type-body-s border-b border-[var(--color-border-subtle)] pb-4">
                  <div>
                    <dt className="type-eyebrow text-[var(--color-text-muted)]">Station Code</dt>
                    <dd className="mt-1 font-medium text-[var(--color-text-primary)]">{station.code}</dd>
                  </div>
                  <div>
                    <dt className="type-eyebrow text-[var(--color-text-muted)]">Region / Org</dt>
                    <dd className="mt-1 text-[var(--color-text-primary)]">
                      {station.region} · {station.organization}
                    </dd>
                  </div>
                  <div>
                    <dt className="type-eyebrow text-[var(--color-text-muted)]">Privacy Mode</dt>
                    <dd className="mt-1">
                      <Badge text={station.privacyMode} tone="info" size="sm" />
                    </dd>
                  </div>
                  <div>
                    <dt className="type-eyebrow text-[var(--color-text-muted)]">Coordinates (±m)</dt>
                    <dd className="mt-1 tabular-nums-lining text-[var(--color-text-primary)]">
                      {station.lat.toFixed(4)}, {station.lng.toFixed(4)} (±{station.precisionM} m)
                    </dd>
                  </div>
                </dl>
              )}

              {providerReadings.length > 0 && (
                <div className="space-y-2">
                  <h2 className="type-heading-s text-[var(--color-text-primary)]">
                    Official External Provider Readings ({providerReadings.length})
                  </h2>
                  {providerAttribution && (
                    <p className="type-body-s text-[var(--color-text-muted)]">Attribution: {providerAttribution}</p>
                  )}
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse type-body-s">
                      <thead>
                        <tr className="border-b border-[var(--color-border-subtle)] text-[var(--color-text-muted)]">
                          <th className="py-2 pr-3 font-medium">Parameter</th>
                          <th className="py-2 pr-3 font-medium">Value</th>
                          <th className="py-2 pr-3 font-medium">Origin &amp; Validation</th>
                          <th className="py-2 font-medium">Observed (UTC)</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--color-border-subtle)]">
                        {providerReadings.map((r) => {
                          const ob = getOriginBadgeProps(r.dataOrigin);
                          return (
                            <tr key={r.id}>
                              <td className="py-2 pr-3 font-medium">{r.parameter.toUpperCase()}</td>
                              <td className="py-2 pr-3 tabular-nums-lining font-semibold">
                                {r.value === null ? 'UNAVAILABLE (null)' : `${r.value} ${r.unit}`}
                              </td>
                              <td className="py-2 pr-3">
                                <div className="flex flex-wrap gap-1.5">
                                  <Badge text={ob.text} tone={ob.tone} size="sm" />
                                  <Badge text={r.validationStatus} tone={getValidationBadgeTone(r.validationStatus)} size="sm" />
                                </div>
                              </td>
                              <td className="py-2 text-[var(--color-text-muted)] whitespace-nowrap">
                                {formatSafeUtcIso(r.observedAt, 19)}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {devices.length > 0 && (
                <div className="space-y-2">
                  <h2 className="type-heading-s text-[var(--color-text-primary)]">
                    Linked Hardware / Sensor Devices ({devices.length})
                  </h2>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {devices.map((d) => (
                      <Link
                        key={d.deviceId}
                        to={`/app/monitoring/sensors/${d.deviceId}`}
                        className="p-3.5 rounded-[var(--radius-s)] border border-[var(--color-border-subtle)] hover:border-[var(--color-border-strong)] bg-[var(--color-bg-surface)] flex items-center justify-between gap-3"
                      >
                        <div>
                          <p className="type-label text-[var(--color-text-primary)]">{d.deviceName}</p>
                          <p className="type-body-s text-[var(--color-text-muted)]">
                            {d.mode} · {d.protocol} · Cal: {d.calibrationStatus}
                          </p>
                        </div>
                        <Badge text={d.operationalStatus} tone={d.operationalStatus === 'ONLINE' ? 'success' : 'neutral'} size="sm" />
                      </Link>
                    ))}
                  </div>
                </div>
              )}

              {measurements.length > 0 && (
                <div className="space-y-2">
                  <h2 className="type-heading-s text-[var(--color-text-primary)]">
                    Stored Telemetry Readings ({measurements.length})
                  </h2>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse type-body-s">
                      <thead>
                        <tr className="border-b border-[var(--color-border-subtle)] text-[var(--color-text-muted)]">
                          <th className="py-2 pr-3 font-medium">Parameter</th>
                          <th className="py-2 pr-3 font-medium">Value</th>
                          <th className="py-2 pr-3 font-medium">Origin &amp; QA</th>
                          <th className="py-2 font-medium">Measured (UTC)</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--color-border-subtle)]">
                        {measurements.slice(0, 30).map((m) => {
                          const ob = getOriginBadgeProps(m.dataOrigin);
                          return (
                            <tr key={m.id}>
                              <td className="py-2 pr-3 font-medium">{m.measurementType.toUpperCase()}</td>
                              <td className="py-2 pr-3 tabular-nums-lining font-semibold">
                                {m.rawValue === null ? 'UNAVAILABLE (null)' : `${m.rawValue} ${m.unit}`}
                              </td>
                              <td className="py-2 pr-3">
                                <div className="flex flex-wrap gap-1.5">
                                  <Badge text={ob.text} tone={ob.tone} size="sm" />
                                  <Badge text={m.validationStatus} tone={getValidationBadgeTone(m.validationStatus)} size="sm" />
                                </div>
                              </td>
                              <td className="py-2 text-[var(--color-text-muted)] whitespace-nowrap">
                                {formatSafeUtcIso(m.measuredAt, 19)}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          )}
        </Panel>
      </div>
    </AppShell>
  );
};
