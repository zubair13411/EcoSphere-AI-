import { demoAwareFetch } from '../../services/demoTransport';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  Activity,
  ArrowLeft,
  Check,
  Copy,
  Download,
  KeyRound,
  PowerOff,
  RefreshCw,
  Send,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { useAuth } from '../../app/authContext';
import { useShowcaseDemo } from '../../demo/ShowcaseDemoContext';
import { hasAnyRole } from '../../app/roles';
import type { RouteMeta } from '../../app/routeCatalog';
import { AppShell } from '../../components/layout';
import {
  Alert,
  Badge,
  Button,
  Checkbox,
  ConfirmDialog,
  EmptyState,
  Panel,
  Select,
  Tabs,
  TextArea,
  TextField,
  useToast,
} from '../../components/ui';
import { apiRequest, createTelemetryWebSocket, getAuthTokenOrNull } from '../../services/apiClient';
import {
  type CalibrationRecordDto,
  type DeviceIngestionSummaryDto,
  type DeviceLifecycleEventDto,
  type EnvironmentalAlertDto,
  type EnvironmentalDeviceDto,
  type MonitoringStationDto,
  type MqttWorkerStatusDto,
  type StoredMeasurementDto,
  getDisplayDeviceStatus,
  getOperationalBadgeTone,
  getOriginBadgeProps,
  getValidationBadgeTone,
} from './monitoringTypes';

type ProfileTab = 'overview' | 'measurements' | 'ingestion' | 'configuration' | 'integration' | 'history';

const PROFILE_TABS: Array<{ id: ProfileTab; label: string }> = [
  { id: 'overview', label: 'Overview' },
  { id: 'measurements', label: 'Measurements' },
  { id: 'ingestion', label: 'Ingestion' },
  { id: 'configuration', label: 'Settings' },
  { id: 'integration', label: 'Integration' },
  { id: 'history', label: 'History' },
];

export const DeviceDetailPage: React.FC<{ routeMeta: RouteMeta }> = ({ routeMeta }) => {
  const { deviceId } = useParams<{ deviceId: string }>();
  const { roles, isDemoMode, emailVerified } = useAuth();
  const { isShowcaseDemo } = useShowcaseDemo();
  const { pushToast } = useToast();

  const isAdmin = isShowcaseDemo || (!isDemoMode && emailVerified && hasAnyRole(roles, ['admin']));
  const canMutate = isShowcaseDemo || (!isDemoMode && emailVerified && hasAnyRole(roles, ['admin', 'researcher']));
  const canOperateAlerts = isShowcaseDemo || (!isDemoMode && emailVerified && hasAnyRole(roles, ['admin', 'researcher', 'reviewer']));

  const [activeTab, setActiveTab] = useState<ProfileTab>('overview');
  const [device, setDevice] = useState<EnvironmentalDeviceDto | null>(null);
  const [calibrations, setCalibrations] = useState<CalibrationRecordDto[]>([]);
  const [measurements, setMeasurements] = useState<StoredMeasurementDto[]>([]);
  const [alerts, setAlerts] = useState<EnvironmentalAlertDto[]>([]);
  const [stations, setStations] = useState<MonitoringStationDto[]>([]);
  const [mqttStatus, setMqttStatus] = useState<MqttWorkerStatusDto | null>(null);
  const [ingestion, setIngestion] = useState<DeviceIngestionSummaryDto | null>(null);
  const [offlineMessage, setOfflineMessage] = useState<string | null>(null);
  const [historyEvents, setHistoryEvents] = useState<DeviceLifecycleEventDto[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Config state
  const [cfgName, setCfgName] = useState('');
  const [cfgStationId, setCfgStationId] = useState('');
  const [cfgInterval, setCfgInterval] = useState('300');
  const [cfgDelayMult, setCfgDelayMult] = useState('2');
  const [cfgOfflineMult, setCfgOfflineMult] = useState('5');
  const [cfgQos, setCfgQos] = useState<'0' | '1' | '2'>('1');
  const [cfgFirmware, setCfgFirmware] = useState('');
  const [cfgParamMap, setCfgParamMap] = useState('{}');
  const [cfgUnitMap, setCfgUnitMap] = useState('{}');
  const [cfgBusy, setCfgBusy] = useState(false);

  // Calibration state
  const [calMethod, setCalMethod] = useState('Gravimetric NIST Reference Co-Location');
  const [calStandard, setCalStandard] = useState('ISO/IEC 17025 / EPA FEM');
  const [calEntity, setCalEntity] = useState('EcoSphere Field Calibration Lab');
  const [calResult, setCalResult] = useState<'PASSED' | 'ADJUSTED' | 'FAILED' | 'UNVERIFIED'>('PASSED');
  const [calValidDays, setCalValidDays] = useState('180');
  const [calNotes, setCalNotes] = useState('');
  const [calBusy, setCalBusy] = useState(false);

  // Maintenance state
  const [maintWorkType, setMaintWorkType] = useState('Routine inspection');
  const [maintSummary, setMaintSummary] = useState('');
  const [maintBusy, setMaintBusy] = useState(false);

  // Telemetry submit state
  const [telemParam, setTelemParam] = useState('pm25');
  const [telemUnit, setTelemUnit] = useState('ug/m3');
  const [telemValue, setTelemValue] = useState('16.2');
  const [telemIsNull, setTelemIsNull] = useState(false);
  const [telemId, setTelemId] = useState(() => `op-${Date.now()}`);
  const [telemBusy, setTelemBusy] = useState(false);

  // Confirm dialogs & rotated token
  const [confirmDisable, setConfirmDisable] = useState(false);
  const [confirmRetire, setConfirmRetire] = useState(false);
  const [confirmRotate, setConfirmRotate] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  const [rotatedToken, setRotatedToken] = useState<string | null>(null);
  const [copiedToken, setCopiedToken] = useState(false);

  const loadDevice = useCallback(async () => {
    if (!deviceId) return;
    setIsLoading(true);
    setError(null);
    const res = await apiRequest<{
      device: EnvironmentalDeviceDto;
      calibrations: CalibrationRecordDto[];
      measurements: StoredMeasurementDto[];
      alerts: EnvironmentalAlertDto[];
    }>(`/monitoring/devices/${deviceId}`);

    if (!res.ok || !res.data?.device) {
      setError(res.error?.message || `Device "${deviceId}" not found.`);
      setIsLoading(false);
      return;
    }

    const d = res.data.device;
    setDevice(d);
    setCalibrations(res.data.calibrations ?? []);
    setMeasurements(res.data.measurements ?? []);
    setAlerts(res.data.alerts ?? []);
    setCfgName(d.deviceName);
    setCfgStationId(d.stationId ?? '');
    setCfgInterval(String(d.expectedIntervalS));
    setCfgDelayMult(String(d.delayedMultiplier ?? 2));
    setCfgOfflineMult(String(d.offlineMultiplier ?? 5));
    setCfgQos(String(d.qos ?? 1) as '0' | '1' | '2');
    setCfgFirmware(d.firmwareVersion ?? '');
    setCfgParamMap(JSON.stringify(d.parameterMappings ?? {}, null, 2));
    setCfgUnitMap(JSON.stringify(d.unitMappings ?? {}, null, 2));

    const primary = d.supportedMeasurements?.[0];
    if (primary) {
      setTelemParam(primary.measurementType);
      setTelemUnit(primary.unit);
    }

    const [ingRes, histRes, stnRes, mqttRes] = await Promise.all([
      apiRequest<{ ingestion: DeviceIngestionSummaryDto; offlineMessage: string | null }>(`/monitoring/devices/${deviceId}/ingestion`),
      apiRequest<{ events: DeviceLifecycleEventDto[] }>(`/monitoring/devices/${deviceId}/history`),
      apiRequest<{ stations: MonitoringStationDto[] }>('/monitoring/stations'),
      apiRequest<{ mqtt: MqttWorkerStatusDto }>('/monitoring/mqtt/status'),
    ]);

    if (ingRes.ok && ingRes.data) {
      setIngestion(ingRes.data.ingestion);
      setOfflineMessage(ingRes.data.offlineMessage);
    }
    if (histRes.ok && histRes.data) setHistoryEvents(histRes.data.events);
    if (stnRes.ok && stnRes.data) setStations(stnRes.data.stations);
    if (mqttRes.ok && mqttRes.data?.mqtt) setMqttStatus(mqttRes.data.mqtt);
    setIsLoading(false);
  }, [deviceId]);

  useEffect(() => {
    void loadDevice();
  }, [loadDevice]);

  useEffect(() => {
    if (!deviceId) return;
    return createTelemetryWebSocket((event) => {
      if (event.type === 'telemetry:ingested') {
        const m = event.measurement as StoredMeasurementDto | undefined;
        if (m && m.deviceId === deviceId) {
          setMeasurements((prev) => [m, ...prev.filter((x) => x.id !== m.id)]);
          const created = event.createdAlerts as EnvironmentalAlertDto[] | undefined;
          if (Array.isArray(created) && created.length > 0) {
            setAlerts((prev) => [...created, ...prev]);
          }
        }
      } else if (event.type === 'alert:created' || event.type === 'alert:updated') {
        const a = event.alert as EnvironmentalAlertDto | undefined;
        if (a && a.deviceId === deviceId) {
          setAlerts((prev) => [a, ...prev.filter((x) => x.id !== a.id)]);
        }
      }
    });
  }, [deviceId]);

  const numericSeries = useMemo(
    () =>
      [...measurements]
        .filter((m) => m.rawValue !== null && Number.isFinite(m.rawValue))
        .reverse()
        .slice(-30),
    [measurements],
  );

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!device) return;
    let parsedParamMap: Record<string, string> = {};
    let parsedUnitMap: Record<string, string> = {};
    try {
      parsedParamMap = JSON.parse(cfgParamMap || '{}') as Record<string, string>;
      parsedUnitMap = JSON.parse(cfgUnitMap || '{}') as Record<string, string>;
    } catch {
      pushToast({ tone: 'error', message: 'Parameter and unit mappings must be valid JSON objects.' });
      return;
    }

    setCfgBusy(true);
    const res = await apiRequest<{ message?: string }>(`/monitoring/devices/${device.deviceId}`, {
      method: 'PATCH',
      requireAuth: true,
      body: {
        deviceName: cfgName.trim(),
        stationId: cfgStationId || null,
        expectedIntervalS: Number(cfgInterval),
        delayedMultiplier: Number(cfgDelayMult),
        offlineMultiplier: Number(cfgOfflineMult),
        qos: Number(cfgQos),
        firmwareVersion: cfgFirmware.trim() || null,
        parameterMappings: parsedParamMap,
        unitMappings: parsedUnitMap,
      },
    });
    setCfgBusy(false);
    if (!res.ok) {
      pushToast({ tone: 'error', message: res.error?.message || 'Failed to save configuration.' });
      return;
    }
    pushToast({ tone: 'success', message: res.data?.message || 'Configuration saved. Applies from the next message.' });
    void loadDevice();
  };

  const handleRecordCalibration = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!device) return;
    setCalBusy(true);
    const now = new Date();
    const validUntil = new Date(now.getTime() + (Number(calValidDays) || 180) * 86400 * 1000).toISOString();
    const res = await apiRequest('/monitoring/calibration', {
      method: 'POST',
      requireAuth: true,
      body: {
        deviceId: device.deviceId,
        calibrationDate: now.toISOString(),
        validUntil,
        method: calMethod.trim(),
        referenceStandard: calStandard.trim(),
        responsibleEntity: calEntity.trim(),
        result: calResult,
        notes: calNotes.trim() || undefined,
      },
    });
    setCalBusy(false);
    if (!res.ok) {
      pushToast({ tone: 'error', message: res.error?.message || 'Calibration recording failed.' });
      return;
    }
    setCalNotes('');
    pushToast({ tone: 'success', message: 'Calibration provenance record stored.' });
    void loadDevice();
  };

  const handleLogMaintenance = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!device || maintSummary.trim().length < 4) return;
    setMaintBusy(true);
    const res = await apiRequest(`/monitoring/devices/${device.deviceId}/maintenance`, {
      method: 'POST',
      requireAuth: true,
      body: { workType: maintWorkType.trim(), summary: maintSummary.trim() },
    });
    setMaintBusy(false);
    if (!res.ok) {
      pushToast({ tone: 'error', message: res.error?.message || 'Failed to log maintenance.' });
      return;
    }
    setMaintSummary('');
    pushToast({ tone: 'success', message: 'Maintenance log appended to device history and evidence ledger.' });
    void loadDevice();
  };

  const handleIngestTelemetry = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!device) return;
    setTelemBusy(true);
    const res = await apiRequest<{ deduplicated?: boolean; measurement?: StoredMeasurementDto }>(
      '/monitoring/telemetry',
      {
        method: 'POST',
        requireAuth: true,
        body: {
          deviceId: device.deviceId,
          measurementId: telemId.trim(),
          measuredAt: new Date().toISOString(),
          measurementType: telemParam.trim(),
          value: telemIsNull ? null : Number(telemValue),
          unit: telemUnit.trim(),
        },
      },
    );
    setTelemBusy(false);
    if (!res.ok) {
      pushToast({ tone: 'error', message: res.error?.message || 'Telemetry rejected (logged to dead-letter queue).' });
      return;
    }
    setTelemId(`op-${Date.now()}`);
    pushToast({
      tone: 'success',
      message: res.data?.deduplicated
        ? 'Duplicate measurementId deduplicated safely.'
        : `Measurement stored (${res.data?.measurement?.validationStatus ?? 'OK'}).`,
    });
    void loadDevice();
  };

  const handleAlertAction = async (alertId: string, action: 'acknowledge' | 'resolve') => {
    const res = await apiRequest<{ alert: EnvironmentalAlertDto }>(
      `/monitoring/alerts/${alertId}/${action}`,
      {
        method: 'POST',
        requireAuth: true,
        body: action === 'resolve' ? { resolutionNote: 'Resolved on device console.' } : {},
      },
    );
    if (!res.ok || !res.data?.alert) {
      pushToast({ tone: 'error', message: res.error?.message || 'Alert update failed.' });
      return;
    }
    setAlerts((prev) => prev.map((a) => (a.id === alertId ? res.data!.alert : a)));
    pushToast({ tone: 'success', message: `Alert ${action}d.` });
  };

  const handleRotateToken = async () => {
    if (!device) return;
    setActionBusy(true);
    const res = await apiRequest<{ oneTimeDeviceToken: string }>(
      `/monitoring/devices/${device.deviceId}/rotate-token`,
      { method: 'POST', requireAuth: true, body: { reason: 'Admin rotated credential from device profile.' } },
    );
    setActionBusy(false);
    setConfirmRotate(false);
    if (!res.ok || !res.data?.oneTimeDeviceToken) {
      pushToast({ tone: 'error', message: res.error?.message || 'Token rotation failed.' });
      return;
    }
    setRotatedToken(res.data.oneTimeDeviceToken);
    pushToast({ tone: 'success', message: 'Device credential rotated. Save the new token now.' });
    void loadDevice();
  };

  const handleDisable = async () => {
    if (!device) return;
    setActionBusy(true);
    const res = await apiRequest(`/monitoring/devices/${device.deviceId}/disable`, {
      method: 'POST',
      requireAuth: true,
      body: { reason: 'Admin disabled device from device profile.' },
    });
    setActionBusy(false);
    setConfirmDisable(false);
    if (!res.ok) {
      pushToast({ tone: 'error', message: res.error?.message || 'Failed to disable device.' });
      return;
    }
    pushToast({ tone: 'success', message: 'Device disabled and credentials revoked.' });
    void loadDevice();
  };

  const handleRetire = async () => {
    if (!device) return;
    setActionBusy(true);
    const res = await apiRequest(`/monitoring/devices/${device.deviceId}`, {
      method: 'DELETE',
      requireAuth: true,
      body: { reason: 'Admin retired device; historical measurements retained.' },
    });
    setActionBusy(false);
    setConfirmRetire(false);
    if (!res.ok) {
      pushToast({ tone: 'error', message: res.error?.message || 'Failed to retire device.' });
      return;
    }
    pushToast({ tone: 'success', message: 'Device retired. Historical records are preserved.' });
    void loadDevice();
  };

  const handleExport = async (format: 'csv' | 'json') => {
    if (!device) return;
    const token = await getAuthTokenOrNull();
    const resp = await demoAwareFetch(`/api/v1/monitoring/devices/${device.deviceId}/export?format=${format}`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (!resp.ok) {
      pushToast({ tone: 'error', message: 'Export failed.' });
      return;
    }
    const blob = await resp.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ecosphere-device-${device.deviceId}.${format}`;
    a.click();
    URL.revokeObjectURL(url);
    const sha = resp.headers.get('x-artifact-sha256');
    pushToast({ tone: 'success', message: `Exported ${format.toUpperCase()}${sha ? ` (SHA-256: ${sha.slice(0, 12)}…)` : ''}` });
  };

  const displayStatus = device ? getDisplayDeviceStatus(device) : '';
  const deviceMode = device?.mode ?? 'PHYSICAL';

  return (
    <AppShell routeMeta={routeMeta}>
      <div className="space-y-6 pb-12">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link to="/app/monitoring/sensors">
            <Button type="button" variant="tertiary" size="sm" leadingIcon={<ArrowLeft className="h-4 w-4" />}>
              Back to Sensors Registry
            </Button>
          </Link>
          <div className="flex flex-wrap gap-2">
            {device && (
              <>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  leadingIcon={<Download className="h-3.5 w-3.5" />}
                  onClick={() => void handleExport('csv')}
                >
                  Export CSV
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  leadingIcon={<Download className="h-3.5 w-3.5" />}
                  onClick={() => void handleExport('json')}
                >
                  Export JSON
                </Button>
              </>
            )}
            <Button
              type="button"
              variant="secondary"
              size="sm"
              leadingIcon={<RefreshCw className="h-3.5 w-3.5" />}
              onClick={() => void loadDevice()}
            >
              Refresh
            </Button>
          </div>
        </div>

        <Panel
          eyebrow={`Device Profile · ${deviceId}`}
          title={device?.deviceName || 'Loading device...'}
          isLoading={isLoading}
          error={error ?? undefined}
          onRetry={() => void loadDevice()}
          actions={
            device ? (
              <div className="flex flex-wrap items-center gap-2">
                <Badge
                  text={deviceMode === 'SIMULATED' ? 'Simulated' : 'Physical'}
                  tone={deviceMode === 'SIMULATED' ? 'simulated' : 'neutral'}
                  size="sm"
                />
                <Badge
                  text={displayStatus}
                  tone={getOperationalBadgeTone(displayStatus)}
                  size="sm"
                />
                <Badge
                  text={`Cal: ${device.calibrationStatus}`}
                  tone={device.calibrationStatus === 'VALIDATED' ? 'success' : 'warning'}
                  size="sm"
                />
              </div>
            ) : undefined
          }
        >
          {device && (
            <div className="space-y-4">
              {offlineMessage && (
                <Alert
                  tone={displayStatus === 'NEVER_CONNECTED' ? 'info' : 'warning'}
                  title={displayStatus === 'NEVER_CONNECTED' ? 'No message received yet.' : 'Communication delay'}
                  message={offlineMessage}
                />
              )}

              {/* Desktop Tabs (§12.10 exact 6 tabs) */}
              <div className="hidden md:block">
                <Tabs
                  items={PROFILE_TABS}
                  activeId={activeTab}
                  onChange={(id) => setActiveTab(id as ProfileTab)}
                  ariaLabel="Device profile sections"
                />
              </div>
              {/* Mobile select switcher (§12.10) */}
              <div className="md:hidden">
                <Select
                  label="Section"
                  value={activeTab}
                  onChange={(e) => setActiveTab(e.target.value as ProfileTab)}
                  options={PROFILE_TABS.map((t) => ({ value: t.id, label: t.label }))}
                />
              </div>
            </div>
          )}
        </Panel>

        {device && activeTab === 'overview' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-7 space-y-6">
              <Panel eyebrow="Identity & Hardware" title="Overview">
                <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4 type-body-s">
                  <div>
                    <dt className="text-[var(--color-text-muted)]">Type / Model</dt>
                    <dd className="font-medium text-[var(--color-text-primary)]">
                      {device.deviceType} · {device.manufacturer} {device.model}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[var(--color-text-muted)]">Station / Location</dt>
                    <dd className="font-medium text-[var(--color-text-primary)]">
                      {device.stationName || device.location.label} (±{device.location.precisionM}m)
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[var(--color-text-muted)]">Install date</dt>
                    <dd className="font-mono text-xs">{device.installedAt.slice(0, 10)}</dd>
                  </div>
                  <div>
                    <dt className="text-[var(--color-text-muted)]">Firmware</dt>
                    <dd className="font-mono text-xs">{device.firmwareVersion || 'Not reported'}</dd>
                  </div>
                  <div>
                    <dt className="text-[var(--color-text-muted)]">Battery / Signal</dt>
                    <dd className="font-mono text-xs">
                      {device.batteryPct !== undefined && device.batteryPct !== null ? `${device.batteryPct}%` : 'Not reported'}
                      {' / '}
                      {device.signalRssiDbm !== undefined && device.signalRssiDbm !== null ? `${device.signalRssiDbm} dBm` : 'Not reported'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[var(--color-text-muted)]">Last communication (UTC)</dt>
                    <dd className="font-mono text-xs">
                      {device.lastCommunicationAt
                        ? device.lastCommunicationAt.replace('T', ' ').slice(0, 19)
                        : 'No message received yet.'}
                    </dd>
                  </div>
                </dl>

                <div className="mt-5 pt-4 border-t border-[var(--color-border-subtle)]">
                  <p className="type-label text-[var(--color-text-primary)] mb-2">Measured parameters & units</p>
                  <div className="flex flex-wrap gap-2">
                    {device.supportedMeasurements.map((m) => (
                      <Badge
                        key={`${m.measurementType}-${m.unit}`}
                        text={`${m.measurementType.toUpperCase()} (${m.unit})`}
                        tone="neutral"
                        size="sm"
                      />
                    ))}
                  </div>
                </div>

                {isAdmin && !device.retiredAt && (
                  <div className="mt-5 pt-4 border-t border-[var(--color-border-subtle)] flex flex-wrap gap-2">
                    {device.operationalStatus !== 'DISABLED' && (
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        leadingIcon={<PowerOff className="h-3.5 w-3.5" />}
                        onClick={() => setConfirmDisable(true)}
                      >
                        Disable device
                      </Button>
                    )}
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      leadingIcon={<Trash2 className="h-3.5 w-3.5" />}
                      onClick={() => setConfirmRetire(true)}
                    >
                      Retire device
                    </Button>
                  </div>
                )}
              </Panel>
            </div>

            <div className="lg:col-span-5">
              <Panel
                eyebrow="Device Alert Log"
                title={`Alerts (${alerts.length})`}
                actions={<Activity className="h-4 w-4 text-[var(--color-action-primary)]" />}
              >
                {alerts.length === 0 ? (
                  <EmptyState
                    title="No alerts recorded for this device"
                    reason="Threshold exceedances, calibration expirations, and offline heartbeats will appear here."
                  />
                ) : (
                  <ul className="space-y-2.5">
                    {alerts.map((a) => (
                      <li key={a.id} className="p-3 rounded-[var(--radius-s)] border border-[var(--color-border-subtle)] space-y-2 type-body-s">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap gap-1.5">
                            <Badge text={a.severity} tone={a.severity === 'HIGH' ? 'error' : 'warning'} size="sm" />
                            <Badge text={a.status} tone={a.status === 'RESOLVED' ? 'success' : 'warning'} size="sm" />
                          </div>
                          <span className="text-[11px] font-mono text-[var(--color-text-muted)]">
                            {a.createdAt.slice(0, 19).replace('T', ' ')}
                          </span>
                        </div>
                        <p className="font-semibold text-[var(--color-text-primary)]">{a.title}</p>
                        <p className="text-[var(--color-text-secondary)]">{a.summary}</p>
                        {canOperateAlerts && a.status !== 'RESOLVED' && (
                          <div className="flex flex-wrap gap-2">
                            {a.status === 'OPEN' && (
                              <Button type="button" variant="secondary" size="sm" onClick={() => void handleAlertAction(a.id, 'acknowledge')}>
                                Acknowledge
                              </Button>
                            )}
                            <Button type="button" variant="primary" size="sm" leadingIcon={<Check className="h-3.5 w-3.5" />} onClick={() => void handleAlertAction(a.id, 'resolve')}>
                              Resolve
                            </Button>
                          </div>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </Panel>
            </div>
          </div>
        )}

        {device && activeTab === 'measurements' && (
          <div className="space-y-6">
            {numericSeries.length >= 2 && (
              <Panel eyebrow="Recent Series" title="Discrete Telemetry Chart">
                <div className="w-full overflow-x-auto">
                  {(() => {
                    const vals = numericSeries.map((p) => p.rawValue as number);
                    const minV = Math.min(...vals);
                    const maxV = Math.max(...vals);
                    const span = Math.max(0.001, maxV - minV);
                    const w = 680;
                    const h = 150;
                    const pts = numericSeries
                      .map((p, i) => {
                        const x = 30 + (i / Math.max(1, numericSeries.length - 1)) * (w - 50);
                        const y = h - 24 - (((p.rawValue as number) - minV) / span) * (h - 42);
                        return `${x},${y}`;
                      })
                      .join(' ');
                    return (
                      <svg viewBox={`0 0 ${w} ${h}`} className="w-full max-w-[680px] h-40">
                        <polyline fill="none" stroke="var(--color-action-primary)" strokeWidth="2" points={pts} />
                        {numericSeries.map((p, i) => {
                          const x = 30 + (i / Math.max(1, numericSeries.length - 1)) * (w - 50);
                          const y = h - 24 - (((p.rawValue as number) - minV) / span) * (h - 42);
                          return <circle key={p.id} cx={x} cy={y} r="3" fill="var(--color-action-primary)" />;
                        })}
                        <text x="4" y="20" fontSize="10" fill="var(--color-text-muted)">{maxV.toFixed(2)}</text>
                        <text x="4" y={h - 20} fontSize="10" fill="var(--color-text-muted)">{minV.toFixed(2)}</text>
                      </svg>
                    );
                  })()}
                </div>
              </Panel>
            )}

            <Panel
              eyebrow="QA/QC Telemetry Ledger"
              title={`Raw Measurements (${measurements.length})`}
              footer="Explicit null readings remain UNAVAILABLE (never coerced to 0)."
            >
              {measurements.length === 0 ? (
                <EmptyState
                  title="No message received yet."
                  reason="Send telemetry using X-Device-Token or the operator form below."
                />
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse type-body-s">
                    <thead>
                      <tr className="border-b border-[var(--color-border-strong)] text-[var(--color-text-muted)]">
                        <th className="py-2 pr-3 font-medium">Measured (UTC)</th>
                        <th className="py-2 pr-3 font-medium">Parameter</th>
                        <th className="py-2 pr-3 font-medium">Value</th>
                        <th className="py-2 pr-3 font-medium">QA/QC & Origin</th>
                        <th className="py-2 font-medium">Flags / Notes</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--color-border-subtle)]">
                      {measurements.map((m) => {
                        const ob = getOriginBadgeProps(m.dataOrigin);
                        return (
                          <tr key={m.id}>
                            <td className="py-2 pr-3 font-mono text-xs whitespace-nowrap">{m.measuredAt.replace('T', ' ').slice(0, 19)}</td>
                            <td className="py-2 pr-3 font-medium">{m.measurementType.toUpperCase()}</td>
                            <td className="py-2 pr-3 font-mono text-xs">
                              {m.rawValue === null ? 'UNAVAILABLE (null)' : `${m.rawValue} ${m.unit}`}
                            </td>
                            <td className="py-2 pr-3">
                              <div className="flex flex-wrap gap-1">
                                <Badge text={m.validationStatus} tone={getValidationBadgeTone(m.validationStatus)} size="sm" />
                                <Badge text={ob.text} tone={ob.tone} size="sm" />
                              </div>
                            </td>
                            <td className="py-2 text-xs text-[var(--color-text-muted)]">
                              {m.qualityFlags.join(', ')} {m.validationNotes.join(' ')}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </Panel>

            {canMutate && (
              <Panel eyebrow="Direct Operator Submission" title="Submit Telemetry Reading" actions={<Send className="h-4 w-4 text-[var(--color-action-primary)]" />}>
                <form onSubmit={(e) => void handleIngestTelemetry(e)} className="space-y-3 max-w-2xl">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <TextField label="Parameter" value={telemParam} onChange={(e) => setTelemParam(e.target.value)} />
                    <TextField label="Unit" value={telemUnit} onChange={(e) => setTelemUnit(e.target.value)} />
                    <TextField label="Numeric reading" value={telemIsNull ? '' : telemValue} disabled={telemIsNull} onChange={(e) => setTelemValue(e.target.value)} />
                    <TextField label="Idempotency measurementId" value={telemId} onChange={(e) => setTelemId(e.target.value)} />
                  </div>
                  <Checkbox label="Send explicit null (preserve UNAVAILABLE instead of 0)" checked={telemIsNull} onChange={setTelemIsNull} />
                  <Button type="submit" variant="primary" size="sm" isLoading={telemBusy}>
                    Ingest reading
                  </Button>
                </form>
              </Panel>
            )}
          </div>
        )}

        {device && activeTab === 'ingestion' && (
          <Panel eyebrow="Pipeline Health" title="Ingestion Diagnostics & Dead Letters">
            {!ingestion ? (
              <EmptyState title="No ingestion data yet." reason="No messages have been processed for this device." />
            ) : (
              <div className="space-y-5">
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                  <div className="p-3 rounded-[var(--radius-s)] border border-[var(--color-border-subtle)]">
                    <div className="text-[11px] uppercase text-[var(--color-text-muted)]">Accepted</div>
                    <div className="font-mono text-xl font-semibold">{ingestion.acceptedCount}</div>
                  </div>
                  <div className="p-3 rounded-[var(--radius-s)] border border-[var(--color-border-subtle)]">
                    <div className="text-[11px] uppercase text-[var(--color-text-muted)]">Rejected</div>
                    <div className="font-mono text-xl font-semibold">{ingestion.rejectedCount}</div>
                  </div>
                  <div className="p-3 rounded-[var(--radius-s)] border border-[var(--color-border-subtle)]">
                    <div className="text-[11px] uppercase text-[var(--color-text-muted)]">Last delay</div>
                    <div className="font-mono text-xl font-semibold">{ingestion.lastDelaySeconds !== null ? `${ingestion.lastDelaySeconds}s` : '—'}</div>
                  </div>
                  <div className="p-3 rounded-[var(--radius-s)] border border-[var(--color-border-subtle)]">
                    <div className="text-[11px] uppercase text-[var(--color-text-muted)]">Last received</div>
                    <div className="font-mono text-xs mt-1">{ingestion.lastReceivedAt ? ingestion.lastReceivedAt.slice(0, 19).replace('T', ' ') : 'No message received yet.'}</div>
                  </div>
                </div>

                {ingestion.rejectionReasons.length > 0 && (
                  <div className="space-y-2">
                    <p className="type-label">Rejection reasons</p>
                    <div className="flex flex-wrap gap-2">
                      {ingestion.rejectionReasons.map((r) => (
                        <Badge key={r.reason} text={`${r.reason} (${r.count})`} tone="error" size="sm" />
                      ))}
                    </div>
                  </div>
                )}

                {ingestion.latestAcceptedSample && (
                  <div className="space-y-1.5">
                    <p className="type-label">Latest accepted sample (secrets excluded)</p>
                    <pre className="p-3 rounded-[var(--radius-s)] bg-[var(--color-bg-sunken)] border border-[var(--color-border-subtle)] text-xs font-mono overflow-x-auto">
                      {JSON.stringify(ingestion.latestAcceptedSample, null, 2)}
                    </pre>
                  </div>
                )}

                {ingestion.recentRejectedSamples.length > 0 && (
                  <div className="space-y-2">
                    <p className="type-label">Rejected payloads (redacted)</p>
                    <div className="space-y-2">
                      {ingestion.recentRejectedSamples.map((rj) => (
                        <div key={rj.id} className="p-3 rounded-[var(--radius-s)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-sunken)]/50 space-y-1">
                          <div className="flex justify-between text-xs">
                            <span className="font-medium text-[var(--color-text-primary)]">{rj.reason}</span>
                            <span className="font-mono text-[var(--color-text-muted)]">{rj.createdAt.slice(0, 19).replace('T', ' ')}</span>
                          </div>
                          <pre className="text-[11px] font-mono overflow-x-auto text-[var(--color-text-secondary)]">{rj.redactedPayload}</pre>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </Panel>
        )}

        {device && activeTab === 'configuration' && (
          <Panel eyebrow="Thresholds & Mapping" title="Device Settings">
            {!isAdmin && (
              <Alert tone="info" title="Administrator required to save changes" message="You have read-only access to device settings." />
            )}
            <form onSubmit={(e) => void handleSaveConfig(e)} className="space-y-4 mt-4 max-w-3xl">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <TextField label="Device name" value={cfgName} disabled={!isAdmin} onChange={(e) => setCfgName(e.target.value)} />
                <Select
                  label="Assigned station"
                  value={cfgStationId}
                  disabled={!isAdmin}
                  onChange={(e) => setCfgStationId(e.target.value)}
                  options={[
                    { value: '', label: 'Unassigned' },
                    ...stations.map((s) => ({ value: s.id, label: `${s.name} (${s.code})` })),
                  ]}
                />
                <TextField label="Reporting interval (s)" value={cfgInterval} disabled={!isAdmin} onChange={(e) => setCfgInterval(e.target.value)} />
                <TextField label="Firmware version" value={cfgFirmware} disabled={!isAdmin} onChange={(e) => setCfgFirmware(e.target.value)} isOptional />
                <TextField label="Delayed multiplier (x interval)" value={cfgDelayMult} disabled={!isAdmin} onChange={(e) => setCfgDelayMult(e.target.value)} />
                <TextField label="Offline multiplier (x interval)" value={cfgOfflineMult} disabled={!isAdmin} onChange={(e) => setCfgOfflineMult(e.target.value)} />
                <Select
                  label="MQTT QoS"
                  value={cfgQos}
                  disabled={!isAdmin}
                  onChange={(e) => setCfgQos(e.target.value as '0' | '1' | '2')}
                  options={[
                    { value: '0', label: 'QoS 0' },
                    { value: '1', label: 'QoS 1' },
                    { value: '2', label: 'QoS 2' },
                  ]}
                />
              </div>
              <TextArea label="Parameter mappings (JSON)" value={cfgParamMap} disabled={!isAdmin} onChange={(e) => setCfgParamMap(e.target.value)} maxLength={1500} />
              <TextArea label="Unit mappings (JSON)" value={cfgUnitMap} disabled={!isAdmin} onChange={(e) => setCfgUnitMap(e.target.value)} maxLength={1500} />
              {isAdmin && (
                <Button type="submit" variant="primary" size="sm" isLoading={cfgBusy}>
                  Save settings
                </Button>
              )}
            </form>
          </Panel>
        )}

        {device && activeTab === 'integration' && (
          <Panel eyebrow="Protocol & Credentials" title="Integration Setup">
            <div className="space-y-4">
              <Alert
                tone="info"
                title="Credential configured on server"
                message="Tokens and broker passwords are never stored in browser code or exported. Only a salted scrypt hash is retained on the server."
              />

              {rotatedToken && (
                <div className="p-4 rounded-[var(--radius-s)] border border-[var(--color-border-strong)] bg-[var(--color-bg-sunken)] space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium text-sm">New One-Time X-Device-Token (shown once)</span>
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      leadingIcon={copiedToken ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                      onClick={() => {
                        void navigator.clipboard.writeText(rotatedToken);
                        setCopiedToken(true);
                        setTimeout(() => setCopiedToken(false), 2000);
                      }}
                    >
                      {copiedToken ? 'Copied' : 'Copy'}
                    </Button>
                  </div>
                  <code className="block break-all font-mono text-xs">{rotatedToken}</code>
                </div>
              )}

              <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4 type-body-s">
                <div>
                  <dt className="text-[var(--color-text-muted)]">Protocol</dt>
                  <dd className="font-medium">{device.protocol}</dd>
                </div>
                <div>
                  <dt className="text-[var(--color-text-muted)]">Credential reference</dt>
                  <dd className="font-mono text-xs">{device.credentialReference} (Credential configured on server)</dd>
                </div>
                <div>
                  <dt className="text-[var(--color-text-muted)]">MQTT topic pattern</dt>
                  <dd className="font-mono text-xs">{device.topicPattern || `ecosphere/devices/${device.deviceId}/telemetry`}</dd>
                </div>
                <div>
                  <dt className="text-[var(--color-text-muted)]">MQTT broker / QoS</dt>
                  <dd className="font-mono text-xs">
                    {mqttStatus?.brokerUrl || 'Not configured'} · QoS {device.qos ?? 1}
                  </dd>
                </div>
              </dl>

              {isAdmin && device.operationalStatus !== 'DISABLED' && (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  leadingIcon={<KeyRound className="h-3.5 w-3.5" />}
                  onClick={() => setConfirmRotate(true)}
                >
                  Rotate token
                </Button>
              )}

              <pre className="p-3.5 rounded-[var(--radius-s)] bg-[var(--color-bg-sunken)] border border-[var(--color-border-subtle)] type-mono-s overflow-x-auto text-[var(--color-text-secondary)]">
{`POST ${window.location.origin}/api/v1/monitoring/telemetry
X-Device-Token: <SERVER_CONFIGURED_TOKEN>
Content-Type: application/json

{
  "deviceId": "${device.deviceId}",
  "measurementId": "msg-0001",
  "measuredAt": "${new Date().toISOString()}",
  "measurementType": "${device.supportedMeasurements[0]?.measurementType || 'pm25'}",
  "value": 12.4,
  "unit": "${device.supportedMeasurements[0]?.unit || 'ug/m3'}"
}`}
              </pre>
            </div>
          </Panel>
        )}

        {device && activeTab === 'history' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <Panel eyebrow="Instrument Traceability" title="Calibration History" actions={<ShieldCheck className="h-4 w-4 text-[var(--color-action-primary)]" />}>
              <div className="space-y-4">
                {calibrations.length === 0 ? (
                  <EmptyState title="No calibration certificates recorded" reason="Telemetry remains UNCALIBRATED until logged." />
                ) : (
                  <ul className="space-y-2.5">
                    {calibrations.map((c) => (
                      <li key={c.id} className="p-3 rounded-[var(--radius-s)] border border-[var(--color-border-subtle)] type-body-s space-y-1">
                        <div className="flex justify-between gap-2">
                          <span className="font-semibold">{c.method}</span>
                          <Badge text={c.result} tone={c.result === 'PASSED' || c.result === 'ADJUSTED' ? 'success' : 'warning'} size="sm" />
                        </div>
                        <p className="text-[var(--color-text-secondary)]">{c.referenceStandard} · {c.responsibleEntity}</p>
                        <p className="text-[11px] font-mono text-[var(--color-text-muted)]">{c.calibrationDate.slice(0, 10)} → {c.validUntil?.slice(0, 10) || 'No expiry'}</p>
                      </li>
                    ))}
                  </ul>
                )}
                {canMutate && (
                  <form onSubmit={(e) => void handleRecordCalibration(e)} className="space-y-3 pt-3 border-t border-[var(--color-border-subtle)]">
                    <TextField label="Calibration method" value={calMethod} onChange={(e) => setCalMethod(e.target.value)} />
                    <div className="grid grid-cols-2 gap-3">
                      <TextField label="Reference standard" value={calStandard} onChange={(e) => setCalStandard(e.target.value)} />
                      <TextField label="Responsible entity" value={calEntity} onChange={(e) => setCalEntity(e.target.value)} />
                      <Select label="Result" value={calResult} onChange={(e) => setCalResult(e.target.value as 'PASSED' | 'ADJUSTED' | 'FAILED' | 'UNVERIFIED')} options={[{ value: 'PASSED', label: 'PASSED' }, { value: 'ADJUSTED', label: 'ADJUSTED' }, { value: 'FAILED', label: 'FAILED' }, { value: 'UNVERIFIED', label: 'UNVERIFIED' }]} />
                      <TextField label="Valid days" value={calValidDays} onChange={(e) => setCalValidDays(e.target.value)} />
                    </div>
                    <TextArea label="Notes" isOptional value={calNotes} onChange={(e) => setCalNotes(e.target.value)} maxLength={400} />
                    <Button type="submit" variant="primary" size="sm" isLoading={calBusy}>Record calibration</Button>
                  </form>
                )}
              </div>
            </Panel>

            <Panel eyebrow="Audit & Maintenance" title={`Lifecycle Events (${historyEvents.length})`}>
              <div className="space-y-4">
                {historyEvents.length === 0 ? (
                  <EmptyState title="No lifecycle events yet" reason="Config edits, token rotations, maintenance, and retirements are recorded here." />
                ) : (
                  <ul className="space-y-2.5">
                    {historyEvents.map((ev) => (
                      <li key={ev.id} className="p-3 rounded-[var(--radius-s)] border border-[var(--color-border-subtle)] type-body-s space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <Badge text={ev.eventType} tone="neutral" size="sm" />
                          <span className="font-mono text-[11px] text-[var(--color-text-muted)]">{ev.occurredAt.slice(0, 19).replace('T', ' ')}</span>
                        </div>
                        <p className="font-medium text-[var(--color-text-primary)]">{ev.summary}</p>
                        <p className="text-[11px] text-[var(--color-text-muted)]">By {ev.actorDisplay}</p>
                      </li>
                    ))}
                  </ul>
                )}
                {canMutate && (
                  <form onSubmit={(e) => void handleLogMaintenance(e)} className="space-y-3 pt-3 border-t border-[var(--color-border-subtle)]">
                    <TextField label="Work type" value={maintWorkType} onChange={(e) => setMaintWorkType(e.target.value)} />
                    <TextArea label="Maintenance summary" value={maintSummary} onChange={(e) => setMaintSummary(e.target.value)} placeholder="e.g., Cleaned optical chamber and checked gasket" maxLength={400} />
                    <Button type="submit" variant="primary" size="sm" isLoading={maintBusy}>Log maintenance</Button>
                  </form>
                )}
              </div>
            </Panel>
          </div>
        )}
      </div>

      <ConfirmDialog
        isOpen={confirmRotate}
        onClose={() => setConfirmRotate(false)}
        onConfirm={() => void handleRotateToken()}
        title="Rotate device credential?"
        consequence="The existing X-Device-Token will stop working immediately. You must save and deploy the new one-time token."
        confirmLabel="Rotate token"
        tone="primary"
        isBusy={actionBusy}
      />
      <ConfirmDialog
        isOpen={confirmDisable}
        onClose={() => setConfirmDisable(false)}
        onConfirm={() => void handleDisable()}
        title="Disable device?"
        consequence="Credentials will be revoked and incoming telemetry will be rejected. Historical measurements remain stored."
        confirmLabel="Disable device"
        isBusy={actionBusy}
      />
      <ConfirmDialog
        isOpen={confirmRetire}
        onClose={() => setConfirmRetire(false)}
        onConfirm={() => void handleRetire()}
        title="Retire device?"
        consequence="This device will be permanently marked RETIRED and its credentials revoked. Historical measurements remain permanently linked to this retired device ID."
        confirmLabel="Retire device"
        isBusy={actionBusy}
      />
    </AppShell>
  );
};
