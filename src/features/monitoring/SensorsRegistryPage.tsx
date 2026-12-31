import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { FlaskConical, MapPin, Plus, Radio, RefreshCw, ShieldCheck } from 'lucide-react';
import { useAuth } from '../../app/authContext';
import { useShowcaseDemo } from '../../demo/ShowcaseDemoContext';
import { hasAnyRole } from '../../app/roles';
import type { RouteMeta } from '../../app/routeCatalog';
import { AppShell } from '../../components/layout';
import {
  Alert,
  Badge,
  Button,
  EmptyState,
  Panel,
  SearchField,
  Select,
} from '../../components/ui';
import { apiRequest } from '../../services/apiClient';
import { formatSafeUtcIso } from '../../components/ErrorBoundary';
import {
  type EnvironmentalDeviceDto,
  type FleetSummaryCountsDto,
  type MonitoringStationDto,
  type MqttWorkerStatusDto,
  formatMqttStatusDisplay,
  getDisplayDeviceStatus,
  getOperationalBadgeTone,
} from './monitoringTypes';
import { SensorSimulatorPanel } from './SensorSimulatorPanel';

function getCalibrationTone(status: EnvironmentalDeviceDto['calibrationStatus']) {
  switch (status) {
    case 'VALIDATED':
      return 'success';
    case 'EXPIRED':
    case 'UNCALIBRATED':
    case 'PENDING_VALIDATION':
      return 'warning';
    default:
      return 'neutral';
  }
}

export const SensorsRegistryPage: React.FC<{ routeMeta: RouteMeta }> = ({ routeMeta }) => {
  const { roles, isDemoMode, emailVerified } = useAuth();
  const { isShowcaseDemo } = useShowcaseDemo();
  const navigate = useNavigate();
  const isAdmin = isShowcaseDemo || hasAnyRole(roles, ['admin']);

  const [devices, setDevices] = useState<EnvironmentalDeviceDto[]>([]);
  const [stations, setStations] = useState<MonitoringStationDto[]>([]);
  const [counts, setCounts] = useState<FleetSummaryCountsDto | null>(null);
  const [mqttStatus, setMqttStatus] = useState<MqttWorkerStatusDto | null>(null);
  const [showSimulator, setShowSimulator] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [modeFilter, setModeFilter] = useState('ALL');
  const [stationFilter, setStationFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [calibrationFilter, setCalibrationFilter] = useState('ALL');

  const loadDevices = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    const [devRes, mqttRes, sumRes, stnRes] = await Promise.all([
      apiRequest<{ devices: EnvironmentalDeviceDto[] }>('/monitoring/devices'),
      apiRequest<{ mqtt: MqttWorkerStatusDto }>('/monitoring/mqtt/status'),
      apiRequest<{ counts: FleetSummaryCountsDto }>('/monitoring/summary'),
      apiRequest<{ stations: MonitoringStationDto[] }>('/monitoring/stations'),
    ]);

    if (!devRes.ok) {
      setError(devRes.error?.message || 'Failed to load registered environmental devices.');
    } else {
      setDevices(devRes.data?.devices ?? []);
    }
    if (mqttRes.ok && mqttRes.data?.mqtt) setMqttStatus(mqttRes.data.mqtt);
    if (sumRes.ok && sumRes.data?.counts) setCounts(sumRes.data.counts);
    if (stnRes.ok && stnRes.data?.stations) setStations(stnRes.data.stations);
    setIsLoading(false);
  }, []);

  useEffect(() => {
    void loadDevices();
  }, [loadDevices]);

  const summary = useMemo(() => {
    if (counts) return counts;
    let physicalConnected = 0;
    let physicalNotConnected = 0;
    let simulatedCount = 0;
    let disabledOrRetired = 0;
    for (const d of devices) {
      if (d.retiredAt || d.operationalStatus === 'DISABLED') disabledOrRetired += 1;
      else if (d.mode === 'SIMULATED') simulatedCount += 1;
      else if (d.operationalStatus === 'ONLINE' || d.operationalStatus === 'MANUAL') physicalConnected += 1;
      else physicalNotConnected += 1;
    }
    return {
      physicalConnected,
      physicalNotConnected,
      simulatedCount,
      disabledOrRetired,
      totalDevices: devices.length,
      totalStations: stations.length,
    };
  }, [counts, devices, stations.length]);

  const filteredDevices = useMemo(() => {
    const q = search.trim().toLowerCase();
    return devices.filter((d) => {
      const displayStatus = getDisplayDeviceStatus(d);
      const effectiveMode = d.mode ?? 'PHYSICAL';
      if (modeFilter !== 'ALL' && effectiveMode !== modeFilter) return false;
      if (stationFilter !== 'ALL' && (d.stationId ?? 'UNASSIGNED') !== stationFilter) return false;
      if (statusFilter !== 'ALL' && displayStatus !== statusFilter) return false;
      if (calibrationFilter !== 'ALL' && d.calibrationStatus !== calibrationFilter) return false;
      if (q) {
        const hay = `${d.deviceId} ${d.deviceName} ${d.deviceType} ${d.location.label} ${d.stationName ?? ''} ${d.deploymentOrganization}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [devices, search, modeFilter, stationFilter, statusFilter, calibrationFilter]);

  return (
    <AppShell routeMeta={routeMeta}>
      <div className="space-y-6 pb-12">
        {/* §12.10 Summary Strip — Physical connected, Physical not connected, Simulated counted separately */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="rounded-[var(--radius-m)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-surface)] p-4">
            <div className="text-[11px] font-medium uppercase tracking-wider text-[var(--color-text-muted)]">
              Physical connected
            </div>
            <div className="mt-1 font-mono text-2xl font-semibold text-[var(--color-text-primary)] tabular-nums">
              {summary.physicalConnected}
            </div>
            <div className="mt-0.5 text-[11px] text-[var(--color-text-muted)]">
              Hardware online or manual field log
            </div>
          </div>
          <div className="rounded-[var(--radius-m)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-surface)] p-4">
            <div className="text-[11px] font-medium uppercase tracking-wider text-[var(--color-text-muted)]">
              Physical not connected
            </div>
            <div className="mt-1 font-mono text-2xl font-semibold text-[var(--color-text-primary)] tabular-nums">
              {summary.physicalNotConnected}
            </div>
            <div className="mt-0.5 text-[11px] text-[var(--color-text-muted)]">
              Waiting, delayed, or offline
            </div>
          </div>
          <div className="rounded-[var(--radius-m)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-surface)] p-4">
            <div className="text-[11px] font-medium uppercase tracking-wider text-[var(--color-text-muted)]">
              Simulated
            </div>
            <div className="mt-1 font-mono text-2xl font-semibold text-[var(--color-text-primary)] tabular-nums">
              {summary.simulatedCount}
            </div>
            <div className="mt-0.5 text-[11px] text-[var(--color-text-muted)]">
              Counted separately (never Online)
            </div>
          </div>
          <div className="rounded-[var(--radius-m)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-surface)] p-4">
            <div className="text-[11px] font-medium uppercase tracking-wider text-[var(--color-text-muted)]">
              Stations / Retired
            </div>
            <div className="mt-1 font-mono text-2xl font-semibold text-[var(--color-text-primary)] tabular-nums">
              {summary.totalStations} <span className="text-sm font-normal text-[var(--color-text-muted)]">/ {summary.disabledOrRetired}</span>
            </div>
            <div className="mt-0.5 text-[11px] text-[var(--color-text-muted)]">
              Grouped sites / disabled devices
            </div>
          </div>
        </div>

        <Panel
          eyebrow="IoT Multi-Sensor Integration"
          title="Device Registry"
          actions={
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                leadingIcon={<FlaskConical className="h-3.5 w-3.5" />}
                onClick={() => setShowSimulator((s) => !s)}
              >
                {showSimulator ? 'Hide simulator' : 'Try the simulator'}
              </Button>
              {isAdmin && (
                <Link to="/app/admin/stations">
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    leadingIcon={<MapPin className="h-3.5 w-3.5" />}
                  >
                    Stations
                  </Button>
                </Link>
              )}
              <Button
                type="button"
                variant="secondary"
                size="sm"
                leadingIcon={<RefreshCw className="h-3.5 w-3.5" />}
                onClick={() => void loadDevices()}
              >
                Refresh
              </Button>
              {isAdmin && (
                <Link to="/app/monitoring/sensors/new">
                  <Button type="button" variant="primary" size="sm" leadingIcon={<Plus className="h-4 w-4" />}>
                    Register device
                  </Button>
                </Link>
              )}
            </div>
          }
          footer="Physical and simulated devices are counted separately. A simulated device can never display Online — it displays Simulating."
        >
          <div className="space-y-4">
            {mqttStatus && (
              <div className="p-3.5 rounded-[var(--radius-s)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-sunken)]/55 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-start gap-2.5">
                  <Radio className="h-4 w-4 text-[var(--color-action-primary)] shrink-0 mt-0.5" aria-hidden="true" />
                  <div className="type-body-s">
                    <p className="font-medium text-[var(--color-text-primary)]">
                      {mqttStatus.status === 'CONNECTED'
                        ? `MQTT Live Ingestion Connected (${mqttStatus.brokerUrl})`
                        : 'HTTPS REST Telemetry Stream Active'}
                    </p>
                    <p className="text-[var(--color-text-muted)]">
                      {mqttStatus.configured
                        ? `Topic: ${mqttStatus.topicPattern} · Processed: ${mqttStatus.messagesProcessed} · Dead letters: ${mqttStatus.deadLetters}`
                        : 'Authenticated HTTPS REST telemetry ingestion is active. Optional MQTT broker streaming enables automatically when MQTT_BROKER_URL is set on the server.'}
                    </p>
                  </div>
                </div>
                {(() => {
                  const display = formatMqttStatusDisplay(mqttStatus.status);
                  return <Badge text={display.text} tone={display.tone} size="sm" />;
                })()}
              </div>
            )}

            {!isShowcaseDemo && isDemoMode && (
              <Alert
                tone="info"
                title="Read-only preview mode"
                message="You can inspect the backend device registry and try the browser-only SensorSimulator. Registering devices, changing configuration, rotating tokens, and managing stations require a verified Firebase Administrator session."
              />
            )}

            {!isShowcaseDemo && !isDemoMode && !emailVerified && (
              <Alert
                tone="warning"
                title="Verify your email address"
                message="Device management and calibration actions require a verified Firebase email."
              />
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-6 gap-3 items-end">
              <div className="lg:col-span-2">
                <SearchField
                  label="Search devices"
                  showLabel
                  value={search}
                  onChange={setSearch}
                  placeholder="Name, ID, station..."
                />
              </div>
              <Select
                label="Mode"
                value={modeFilter}
                onChange={(e) => setModeFilter(e.target.value)}
                options={[
                  { value: 'ALL', label: 'All modes' },
                  { value: 'PHYSICAL', label: 'Physical' },
                  { value: 'SIMULATED', label: 'Simulated' },
                ]}
              />
              <Select
                label="Station"
                value={stationFilter}
                onChange={(e) => setStationFilter(e.target.value)}
                options={[
                  { value: 'ALL', label: 'All stations' },
                  { value: 'UNASSIGNED', label: 'Unassigned' },
                  ...stations.map((s) => ({ value: s.id, label: `${s.name} (${s.code})` })),
                ]}
              />
              <Select
                label="Connection"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                options={[
                  { value: 'ALL', label: 'All states' },
                  { value: 'ONLINE', label: 'Online' },
                  { value: 'SIMULATING', label: 'Simulating' },
                  { value: 'DELAYED', label: 'Delayed' },
                  { value: 'OFFLINE', label: 'Offline' },
                  { value: 'NEVER_CONNECTED', label: 'Never connected' },
                  { value: 'MANUAL', label: 'Manual' },
                  { value: 'DISABLED', label: 'Disabled' },
                  { value: 'RETIRED', label: 'Retired' },
                ]}
              />
              <Select
                label="Health / calibration"
                value={calibrationFilter}
                onChange={(e) => setCalibrationFilter(e.target.value)}
                options={[
                  { value: 'ALL', label: 'All calibration' },
                  { value: 'VALIDATED', label: 'Validated' },
                  { value: 'EXPIRED', label: 'Expired' },
                  { value: 'UNCALIBRATED', label: 'Uncalibrated' },
                  { value: 'PENDING_VALIDATION', label: 'Pending validation' },
                ]}
              />
            </div>

            {error ? (
              <Alert tone="error" title="Error loading device registry" message={error} isUrgent />
            ) : isLoading ? (
              <p className="type-body-s text-[var(--color-text-muted)] py-6">
                Loading environmental device registry...
              </p>
            ) : filteredDevices.length === 0 ? (
              <EmptyState
                title={devices.length === 0 ? 'No devices registered.' : 'No matching devices'}
                reason={
                  devices.length === 0
                    ? 'Register a physical or simulated device, or try the browser-only SensorSimulator to explore telemetry workflows safely.'
                    : 'Clear search or filter criteria to view all registered devices.'
                }
                action={
                  devices.length === 0 && isAdmin
                    ? { label: 'Register device', onClick: () => navigate('/app/monitoring/sensors/new') }
                    : devices.length === 0
                      ? { label: 'Try the simulator', onClick: () => setShowSimulator(true) }
                      : undefined
                }
              />
            ) : (
              <>
                {/* Desktop DataTable (§12.10 exact columns) */}
                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-left border-collapse type-body-s">
                    <thead>
                      <tr className="border-b border-[var(--color-border-strong)] text-[var(--color-text-muted)]">
                        <th className="py-2.5 pr-3 font-medium">Name / ID</th>
                        <th className="py-2.5 pr-3 font-medium">Type</th>
                        <th className="py-2.5 pr-3 font-medium">Mode</th>
                        <th className="py-2.5 pr-3 font-medium">Station</th>
                        <th className="py-2.5 pr-3 font-medium">Connection</th>
                        <th className="py-2.5 pr-3 font-medium">Health</th>
                        <th className="py-2.5 pr-3 font-medium">Last comm (UTC)</th>
                        <th className="py-2.5 pr-3 font-medium">Ingestion</th>
                        <th className="py-2.5 font-medium text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--color-border-subtle)]">
                      {filteredDevices.map((device) => {
                        const displayStatus = getDisplayDeviceStatus(device);
                        const mode = device.mode ?? 'PHYSICAL';
                        return (
                          <tr key={device.deviceId} className="hover:bg-[var(--color-bg-sunken)]/40">
                            <td className="py-3 pr-3">
                              <Link
                                to={`/app/monitoring/sensors/${device.deviceId}`}
                                className="font-semibold text-[var(--color-link)] hover:underline"
                              >
                                {device.deviceName}
                              </Link>
                              <div className="font-mono text-[11px] text-[var(--color-text-muted)]">
                                {device.deviceId}
                              </div>
                            </td>
                            <td className="py-3 pr-3 text-[var(--color-text-secondary)]">
                              {device.deviceType}
                            </td>
                            <td className="py-3 pr-3">
                              <Badge
                                text={mode === 'SIMULATED' ? 'Simulated' : 'Physical'}
                                tone={mode === 'SIMULATED' ? 'simulated' : 'neutral'}
                                size="sm"
                              />
                            </td>
                            <td className="py-3 pr-3 text-[var(--color-text-secondary)]">
                              {device.stationName || device.location.label}
                            </td>
                            <td className="py-3 pr-3">
                              <Badge
                                text={displayStatus}
                                tone={getOperationalBadgeTone(displayStatus)}
                                size="sm"
                              />
                            </td>
                            <td className="py-3 pr-3">
                              <Badge
                                text={device.calibrationStatus}
                                tone={getCalibrationTone(device.calibrationStatus)}
                                size="sm"
                                icon={<ShieldCheck className="h-3 w-3" />}
                              />
                            </td>
                            <td className="py-3 pr-3 font-mono text-[11px] text-[var(--color-text-muted)] whitespace-nowrap">
                              {device.lastCommunicationAt
                                ? formatSafeUtcIso(device.lastCommunicationAt, 19)
                                : 'No message received yet.'}
                            </td>
                            <td className="py-3 pr-3 text-[var(--color-text-secondary)] whitespace-nowrap">
                              <div>{device.protocol}</div>
                              <div className="text-[11px] text-[var(--color-text-muted)]">
                                {device.expectedIntervalS}s
                              </div>
                            </td>
                            <td className="py-3 text-right">
                              <Link to={`/app/monitoring/sensors/${device.deviceId}`}>
                                <Button type="button" variant="secondary" size="sm">
                                  Open
                                </Button>
                              </Link>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Mobile Cards (§12.10) */}
                <div className="md:hidden space-y-3">
                  {filteredDevices.map((device) => {
                    const displayStatus = getDisplayDeviceStatus(device);
                    const mode = device.mode ?? 'PHYSICAL';
                    return (
                      <Link
                        key={device.deviceId}
                        to={`/app/monitoring/sensors/${device.deviceId}`}
                        className="block rounded-[var(--radius-m)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-surface)] p-3.5 space-y-2 hover:border-[var(--color-border-strong)]"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <div className="font-semibold text-sm text-[var(--color-text-primary)]">
                              {device.deviceName}
                            </div>
                            <div className="font-mono text-[11px] text-[var(--color-text-muted)]">
                              {device.deviceId}
                            </div>
                          </div>
                          <Badge
                            text={displayStatus}
                            tone={getOperationalBadgeTone(displayStatus)}
                            size="sm"
                          />
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          <Badge
                            text={mode === 'SIMULATED' ? 'Simulated' : 'Physical'}
                            tone={mode === 'SIMULATED' ? 'simulated' : 'neutral'}
                            size="sm"
                          />
                          <Badge text={device.protocol} tone="neutral" size="sm" />
                          <Badge text={device.calibrationStatus} tone={getCalibrationTone(device.calibrationStatus)} size="sm" />
                        </div>
                        <div className="text-xs text-[var(--color-text-muted)]">
                          Last seen:{' '}
                          {device.lastCommunicationAt
                            ? formatSafeUtcIso(device.lastCommunicationAt, 19)
                            : 'No message received yet.'}
                        </div>
                      </Link>
                    );
                  })}
                </div>
              </>
            )}
          </div>
        </Panel>

        {showSimulator && <SensorSimulatorPanel />}
      </div>
    </AppShell>
  );
};
