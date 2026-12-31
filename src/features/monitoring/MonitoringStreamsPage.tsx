import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { RefreshCw } from 'lucide-react';
import type { RouteMeta } from '../../app/routeCatalog';
import { AppShell } from '../../components/layout';
import { Badge, Button, EmptyState, Panel } from '../../components/ui';
import { formatSafeUtcIso } from '../../components/ErrorBoundary';
import { apiRequest } from '../../services/apiClient';
import { LiveProvidersAndStreamsPanel } from './LiveProvidersAndStreamsPanel';
import {
  type EnvironmentalDeviceDto,
  type StoredMeasurementDto,
  getOriginBadgeProps,
  getValidationBadgeTone,
} from './monitoringTypes';

export const MonitoringStreamsPage: React.FC<{
  routeMeta: RouteMeta;
  domain: 'water' | 'air' | 'soil';
}> = ({ routeMeta, domain }) => {
  const [devices, setDevices] = useState<EnvironmentalDeviceDto[]>([]);
  const [measurements, setMeasurements] = useState<StoredMeasurementDto[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  const loadDomain = useCallback(async () => {
    setIsLoading(true);
    const [devRes, measRes] = await Promise.all([
      apiRequest<{ devices: EnvironmentalDeviceDto[] }>('/monitoring/devices'),
      apiRequest<{ measurements: StoredMeasurementDto[] }>('/monitoring/measurements?limit=40'),
    ]);
    if (devRes.ok) {
      setDevices((devRes.data?.devices ?? []).filter((d) => d.category === domain));
    }
    if (measRes.ok) {
      const domainDeviceIds = new Set(
        (devRes.data?.devices ?? []).filter((d) => d.category === domain).map((d) => d.deviceId),
      );
      setMeasurements(
        (measRes.data?.measurements ?? []).filter((m) => domainDeviceIds.has(m.deviceId)).slice(0, 15),
      );
    }
    setIsLoading(false);
  }, [domain]);

  useEffect(() => {
    void loadDomain();
  }, [loadDomain]);

  return (
    <AppShell routeMeta={routeMeta}>
      <div className="space-y-6">
        <LiveProvidersAndStreamsPanel focusCategory={domain} />

        <Panel
          eyebrow={`${domain.toUpperCase()} Sensor Network`}
          title={`Registered ${domain.charAt(0).toUpperCase() + domain.slice(1)} Devices & Recent Telemetry`}
          isLoading={isLoading}
          actions={
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                leadingIcon={<RefreshCw className="h-3.5 w-3.5" />}
                onClick={() => void loadDomain()}
              >
                Refresh
              </Button>
              <Link to="/app/monitoring/sensors">
                <Button type="button" variant="secondary" size="sm">
                  All devices
                </Button>
              </Link>
              {(domain === 'water' || domain === 'soil') && (
                <Link to="/app/monitoring/satellite">
                  <Button type="button" variant="secondary" size="sm">
                    Satellite workspace
                  </Button>
                </Link>
              )}
            </div>
          }
        >
          {devices.length === 0 ? (
            <EmptyState
              title={`No custom ${domain} hardware devices registered yet`}
              reason={`Official ${domain} external provider readings appear above. Administrators can register custom ${domain} sensors in Sensors Registry.`}
            />
          ) : (
            <div className="space-y-4">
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
                        {d.location.label} · {d.protocol}
                      </p>
                    </div>
                    <Badge
                      text={d.operationalStatus}
                      tone={d.operationalStatus === 'ONLINE' ? 'success' : 'neutral'}
                      size="sm"
                    />
                  </Link>
                ))}
              </div>

              {measurements.length > 0 && (
                <div className="overflow-x-auto pt-2 border-t border-[var(--color-border-subtle)]">
                  <table className="w-full text-left border-collapse type-body-s">
                    <thead>
                      <tr className="border-b border-[var(--color-border-subtle)] text-[var(--color-text-muted)]">
                        <th className="py-2 pr-3 font-medium">Device</th>
                        <th className="py-2 pr-3 font-medium">Parameter</th>
                        <th className="py-2 pr-3 font-medium">Value</th>
                        <th className="py-2 pr-3 font-medium">Origin &amp; QA</th>
                        <th className="py-2 font-medium">Observed (UTC)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--color-border-subtle)]">
                      {measurements.map((m) => {
                        const ob = getOriginBadgeProps(m.dataOrigin);
                        return (
                          <tr key={m.id}>
                            <td className="py-2 pr-3 font-medium text-[var(--color-link)]">
                              <Link to={`/app/monitoring/sensors/${m.deviceId}`}>{m.deviceId}</Link>
                            </td>
                            <td className="py-2 pr-3">{m.measurementType.toUpperCase()}</td>
                            <td className="py-2 pr-3 tabular-nums-lining font-semibold">
                              {m.rawValue === null ? 'UNAVAILABLE (null)' : `${m.rawValue} ${m.unit}`}
                            </td>
                            <td className="py-2 pr-3">
                              <div className="flex flex-wrap gap-1.5">
                                <Badge text={ob.text} tone={ob.tone} size="sm" />
                                <Badge
                                  text={m.validationStatus}
                                  tone={getValidationBadgeTone(m.validationStatus)}
                                  size="sm"
                                />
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
              )}
            </div>
          )}
        </Panel>
      </div>
    </AppShell>
  );
};
