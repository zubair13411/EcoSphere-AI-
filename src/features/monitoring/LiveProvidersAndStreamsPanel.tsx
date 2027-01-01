import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Activity, Check, Radio, RefreshCw, Wifi, WifiOff } from 'lucide-react';
import { useAuth } from '../../app/authContext';
import { hasAnyRole } from '../../app/roles';
import { Alert, Badge, Button, EmptyState, Panel, useToast } from '../../components/ui';
import { formatSafeUtcIso } from '../../components/ErrorBoundary';
import { apiRequest, createTelemetryWebSocket, type TelemetryWsStatus } from '../../services/apiClient';
import {
  type EnvironmentalAlertDto,
  type ExternalProviderResultDto,
  type MqttWorkerStatusDto,
  formatMqttStatusDisplay,
  getOriginBadgeProps,
} from './monitoringTypes';

export interface LiveProvidersAndStreamsPanelProps {
  focusCategory?: 'all' | 'water' | 'air' | 'soil';
}

export const LiveProvidersAndStreamsPanel: React.FC<LiveProvidersAndStreamsPanelProps> = ({
  focusCategory = 'all',
}) => {
  const { roles, isDemoMode, emailVerified, firebaseUid } = useAuth();
  const { pushToast } = useToast();
  const canOperateAlerts = !isDemoMode && emailVerified && hasAnyRole(roles, ['admin', 'researcher', 'reviewer']);

  const [providers, setProviders] = useState<ExternalProviderResultDto[]>([]);
  const [alerts, setAlerts] = useState<EnvironmentalAlertDto[]>([]);
  const [mqttStatus, setMqttStatus] = useState<MqttWorkerStatusDto | null>(null);
  const [wsStatus, setWsStatus] = useState<TelemetryWsStatus>('auth_required');
  const [liveEventsCount, setLiveEventsCount] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyAlertId, setBusyAlertId] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    const [provRes, alertRes, mqttRes] = await Promise.all([
      apiRequest<{ providers: ExternalProviderResultDto[] }>('/monitoring/providers'),
      apiRequest<{ alerts: EnvironmentalAlertDto[] }>('/monitoring/alerts'),
      apiRequest<{ mqtt: MqttWorkerStatusDto }>('/monitoring/mqtt/status'),
    ]);

    if (!provRes.ok) {
      setError(provRes.error?.message || 'Unable to load environmental data providers.');
    } else {
      setProviders(provRes.data?.providers ?? []);
    }

    if (alertRes.ok) {
      setAlerts(alertRes.data?.alerts ?? []);
    }
    if (mqttRes.ok && mqttRes.data?.mqtt) {
      setMqttStatus(mqttRes.data.mqtt);
    }
    setIsLoading(false);
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  useEffect(() => {
    const closeWs = createTelemetryWebSocket(
      (event) => {
        if (event.type === 'telemetry:ingested') {
          setLiveEventsCount((c) => c + 1);
          const created = event.createdAlerts as EnvironmentalAlertDto[] | undefined;
          if (Array.isArray(created) && created.length > 0) {
            setAlerts((prev) => [...created, ...prev]);
          }
        } else if (event.type === 'alert:created' || event.type === 'alert:updated') {
          const incoming = event.alert as EnvironmentalAlertDto | undefined;
          if (incoming) {
            setAlerts((prev) => {
              const filtered = prev.filter((a) => a.id !== incoming.id);
              return [incoming, ...filtered];
            });
          }
        }
      },
      (status) => setWsStatus(status),
    );
    return closeWs;
  }, [firebaseUid, isDemoMode]);

  const handleAlertAction = async (alertId: string, action: 'acknowledge' | 'resolve') => {
    setBusyAlertId(alertId);
    const res = await apiRequest<{ alert: EnvironmentalAlertDto }>(
      `/monitoring/alerts/${alertId}/${action}`,
      {
        method: 'POST',
        body: action === 'resolve' ? { resolutionNote: 'Resolved from environmental monitoring console.' } : {},
        requireAuth: true,
      },
    );
    setBusyAlertId(null);

    if (!res.ok || !res.data?.alert) {
      pushToast({
        tone: 'error',
        message: res.error?.message || `The alert action needs another attempt.`,
      });
      return;
    }

    setAlerts((prev) => prev.map((a) => (a.id === alertId ? res.data!.alert : a)));
    pushToast({
      tone: 'success',
      message: `Alert ${action === 'acknowledge' ? 'acknowledged' : 'resolved'}.`,
    });
  };

  const visibleProviders = providers.filter((p) => {
    if (focusCategory === 'water') return p.providerId === 'usgs-nwis' || p.providerId === 'copernicus-dataspace';
    if (focusCategory === 'air') return p.providerId === 'open-meteo-aq' || p.providerId === 'openaq-v3';
    if (focusCategory === 'soil') return p.providerId === 'copernicus-dataspace' || p.providerId === 'usgs-nwis';
    return true;
  });

  const activeAlerts = alerts.filter((a) => a.status !== 'RESOLVED').slice(0, 8);

  return (
    <div className="space-y-6">
      <Panel
        eyebrow="Phase 9 Real Environmental Data Integration"
        title="Official External Feeds & Live Telemetry Streams"
        isLoading={isLoading && providers.length === 0}
        error={error ?? undefined}
        onRetry={() => void loadAll()}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Badge
              text={
                wsStatus === 'open'
                  ? `WS LIVE${liveEventsCount > 0 ? ` (${liveEventsCount})` : ''}`
                  : wsStatus === 'connecting'
                    ? 'WS CONNECTING'
                    : wsStatus === 'auth_required'
                      ? 'WS AUTH REQUIRED'
                      : 'WS RECONNECTING'
              }
              tone={wsStatus === 'open' ? 'success' : wsStatus === 'auth_required' ? 'neutral' : 'warning'}
              size="sm"
              icon={wsStatus === 'open' ? <Wifi className="h-3 w-3" /> : <WifiOff className="h-3 w-3" />}
            />
            {mqttStatus && (() => {
              const display = formatMqttStatusDisplay(mqttStatus.status);
              return (
                <Badge
                  text={display.text}
                  tone={display.tone}
                  size="sm"
                  icon={<Radio className="h-3 w-3" />}
                />
              );
            })()}
            <Button
              type="button"
              variant="secondary"
              size="sm"
              leadingIcon={<RefreshCw className="h-3.5 w-3.5" />}
              onClick={() => void loadAll()}
            >
              Refresh feeds
            </Button>
          </div>
        }
        footer="Official external provider feeds carry OFFICIAL_EXTERNAL_DATA provenance and remain strictly separated from community reports and sample fixtures."
      >
        <div className="space-y-4">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {visibleProviders.map((provider) => {
              const badgeTone =
                provider.status === 'LIVE_CONNECTED'
                  ? 'info'
                  : provider.status === 'CONFIGURATION_REQUIRED'
                    ? 'warning'
                    : 'error';
              const badgeText =
                provider.status === 'LIVE_CONNECTED'
                  ? 'LIVE CONNECTED'
                  : provider.status === 'CONFIGURATION_REQUIRED'
                    ? provider.providerId === 'openaq-v3'
                      ? 'OPTIONAL SOURCE SETUP'
                      : provider.providerId === 'copernicus-dataspace'
                        ? 'PROCESSING SETUP'
                        : 'SOURCE SETUP'
                    : 'SOURCE CHECK';

              return (
                <div
                  key={provider.providerId}
                  className="p-4 rounded-[var(--radius-s)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-sunken)]/45 space-y-3"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <h3 className="type-heading-s text-[var(--color-text-primary)]">
                        {provider.providerName}
                      </h3>
                      <p className="type-body-s text-[var(--color-text-muted)]">{provider.attribution}</p>
                    </div>
                    <Badge text={badgeText} tone={badgeTone} size="sm" />
                  </div>

                  <p className="type-body-s text-[var(--color-text-secondary)]">{provider.message}</p>

                  {provider.providerId === 'copernicus-dataspace' && (
                    <div className="pt-1 flex flex-wrap items-center gap-3">
                      <Link
                        to="/app/monitoring/satellite"
                        className="type-body-s font-medium text-[var(--color-link)] hover:underline"
                      >
                        Open Sentinel-2 Satellite Workspace →
                      </Link>
                    </div>
                  )}

                  {provider.readings.length > 0 && (
                    <div className="overflow-x-auto border-t border-[var(--color-border-subtle)] pt-2">
                      <table className="w-full text-left border-collapse type-body-s">
                        <thead>
                          <tr className="text-[var(--color-text-muted)] border-b border-[var(--color-border-subtle)]">
                            <th className="py-1.5 pr-3 font-medium">Station / Parameter</th>
                            <th className="py-1.5 pr-3 font-medium">Reading</th>
                            <th className="py-1.5 font-medium">Observed (UTC)</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[var(--color-border-subtle)]">
                          {provider.readings.slice(0, 6).map((r) => {
                            const originBadge = getOriginBadgeProps(r.dataOrigin);
                            return (
                              <tr key={r.id}>
                                <td className="py-2 pr-3">
                                  <div className="font-medium text-[var(--color-text-primary)]">
                                    {r.parameter.toUpperCase()}
                                  </div>
                                  <div className="text-[11px] text-[var(--color-text-muted)]">
                                    {r.siteName}
                                  </div>
                                </td>
                                <td className="py-2 pr-3 tabular-nums-lining">
                                  <span className="font-semibold text-[var(--color-text-primary)]">
                                    {r.value === null ? 'UNAVAILABLE (null)' : `${r.value} ${r.unit}`}
                                  </span>
                                  <div className="mt-0.5">
                                    <Badge text={originBadge.text} tone={originBadge.tone} size="sm" />
                                  </div>
                                </td>
                                <td className="py-2 text-[var(--color-text-muted)] whitespace-nowrap">
                                  {formatSafeUtcIso(r.observedAt, 16)}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Active Environmental Sensor Alerts */}
          <div className="pt-2 border-t border-[var(--color-border-subtle)] space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Activity className="h-4 w-4 text-[var(--color-action-primary)]" aria-hidden="true" />
                <h3 className="type-heading-s text-[var(--color-text-primary)]">
                  Active Telemetry Threshold &amp; Health Alerts ({activeAlerts.length})
                </h3>
              </div>
              <Link
                to="/app/monitoring/sensors"
                className="type-body-s font-medium text-[var(--color-link)] hover:underline"
              >
                Open sensor device registry →
              </Link>
            </div>

            {activeAlerts.length === 0 ? (
              <EmptyState
                title="No active sensor threshold alerts"
                reason="Registered devices are within configured WHO/EPA thresholds or awaiting telemetry ingestion."
              />
            ) : (
              <div className="space-y-2.5">
                {activeAlerts.map((alert) => (
                  <div
                    key={alert.id}
                    className="p-3.5 rounded-[var(--radius-s)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-surface)] flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge
                          text={alert.severity}
                          tone={alert.severity === 'HIGH' ? 'error' : 'warning'}
                          size="sm"
                        />
                        <Badge
                          text={alert.status}
                          tone={alert.status === 'OPEN' ? 'warning' : 'info'}
                          size="sm"
                        />
                        <span className="type-mono-s text-[var(--color-text-muted)]">
                          {alert.conditionType} · Device {alert.deviceId}
                        </span>
                      </div>
                      <p className="type-label text-[var(--color-text-primary)]">{alert.title}</p>
                      <p className="type-body-s text-[var(--color-text-secondary)]">{alert.summary}</p>
                      <p className="text-[11px] text-[var(--color-text-muted)]">
                        Reference: {alert.standardReference} · Advisory monitoring alert — not an official emergency dispatch.
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <Link to={`/app/monitoring/sensors/${alert.deviceId}`}>
                        <Button type="button" variant="secondary" size="sm">
                          Inspect device
                        </Button>
                      </Link>
                      {canOperateAlerts && alert.status === 'OPEN' && (
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          isLoading={busyAlertId === alert.id}
                          onClick={() => void handleAlertAction(alert.id, 'acknowledge')}
                        >
                          Acknowledge
                        </Button>
                      )}
                      {canOperateAlerts && alert.status !== 'RESOLVED' && (
                        <Button
                          type="button"
                          variant="primary"
                          size="sm"
                          leadingIcon={<Check className="h-3.5 w-3.5" />}
                          isLoading={busyAlertId === alert.id}
                          onClick={() => void handleAlertAction(alert.id, 'resolve')}
                        >
                          Resolve
                        </Button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {!canOperateAlerts && activeAlerts.length > 0 && (
              <Alert
                tone="info"
                title="Alert acknowledgement requires verified operator role"
                message="Sign in with a verified Researcher, Reviewer, or Administrator account to acknowledge or resolve monitoring alerts."
              />
            )}
          </div>
        </div>
      </Panel>
    </div>
  );
};
