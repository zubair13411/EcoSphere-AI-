import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, ArrowRight, Check, Copy, KeyRound, ShieldAlert } from 'lucide-react';
import { useAuth } from '../../app/authContext';
import type { RouteMeta } from '../../app/routeCatalog';
import { AppShell } from '../../components/layout';
import {
  Alert,
  Badge,
  Button,
  Panel,
  Select,
  TextField,
  useToast,
} from '../../components/ui';
import { apiRequest } from '../../services/apiClient';
import type { EnvironmentalDeviceDto, MonitoringStationDto } from './monitoringTypes';

const STEPS = [
  'Identity',
  'Type & Parameters',
  'Station & Location',
  'Protocol',
  'Review',
] as const;

export const DeviceRegisterPage: React.FC<{ routeMeta: RouteMeta }> = ({ routeMeta }) => {
  const { isDemoMode, emailVerified } = useAuth();
  const { pushToast } = useToast();

  const [step, setStep] = useState(0);
  const [stations, setStations] = useState<MonitoringStationDto[]>([]);

  const [deviceName, setDeviceName] = useState('');
  const [mode, setMode] = useState<'PHYSICAL' | 'SIMULATED'>('PHYSICAL');
  const [deviceType, setDeviceType] = useState('Air Quality Optical Particulate Node');
  const [category, setCategory] = useState<'air' | 'water' | 'soil' | 'weather'>('air');
  const [manufacturer, setManufacturer] = useState('Sensirion / EcoNode');
  const [model, setModel] = useState('SPS30-LoRa');
  const [deploymentOrganization, setDeploymentOrganization] = useState('Community Environmental Network');

  const [measurementType, setMeasurementType] = useState('pm25');
  const [unit, setUnit] = useState('ug/m3');
  const [alertHighThreshold, setAlertHighThreshold] = useState('35.4');

  const [stationId, setStationId] = useState('');
  const [locationLabel, setLocationLabel] = useState('Monitoring Pier');
  const [lat, setLat] = useState('23.8103');
  const [lng, setLng] = useState('90.4125');
  const [privacyMode, setPrivacyMode] = useState<'public_approximate' | 'restricted_organization'>('public_approximate');

  const [protocol, setProtocol] = useState<'HTTPS_REST' | 'MQTT' | 'MANUAL'>('HTTPS_REST');
  const [expectedIntervalS, setExpectedIntervalS] = useState('300');
  const [qos, setQos] = useState<'0' | '1' | '2'>('1');

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [createdResult, setCreatedResult] = useState<{
    device: EnvironmentalDeviceDto;
    oneTimeDeviceToken: string;
    tokenWarning: string;
  } | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    void apiRequest<{ stations: MonitoringStationDto[] }>('/monitoring/stations').then((res) => {
      if (res.ok && res.data?.stations) {
        setStations(res.data.stations);
      }
    });
  }, []);

  const handleStationChange = (id: string) => {
    setStationId(id);
    const stn = stations.find((s) => s.id === id);
    if (stn) {
      setLocationLabel(stn.name);
      setLat(String(stn.lat));
      setLng(String(stn.lng));
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (deviceName.trim().length < 3) {
      setError('Device name must be at least 3 characters.');
      setStep(0);
      return;
    }

    setIsSubmitting(true);
    const res = await apiRequest<{
      device: EnvironmentalDeviceDto;
      oneTimeDeviceToken: string;
      tokenWarning: string;
    }>('/monitoring/devices', {
      method: 'POST',
      requireAuth: true,
      body: {
        deviceName: deviceName.trim(),
        deviceType: deviceType.trim(),
        mode,
        category,
        protocol,
        qos: Number(qos),
        stationId: stationId || null,
        manufacturer: manufacturer.trim(),
        model: model.trim(),
        deploymentOrganization: deploymentOrganization.trim(),
        privacyMode,
        expectedIntervalS: Number(expectedIntervalS) || 300,
        location: {
          lat: Number(lat) || 0,
          lng: Number(lng) || 0,
          precisionM: privacyMode === 'public_approximate' ? 250 : 25,
          label: locationLabel.trim() || 'Monitoring Station',
          isApproximate: privacyMode === 'public_approximate',
        },
        supportedMeasurements: [
          {
            measurementType: measurementType.trim(),
            unit: unit.trim(),
            alertHighThreshold: alertHighThreshold.trim() ? Number(alertHighThreshold) : undefined,
          },
        ],
      },
    });
    setIsSubmitting(false);

    if (!res.ok || !res.data?.device) {
      setError(res.error?.message || 'Failed to register device.');
      return;
    }

    setCreatedResult({
      device: res.data.device,
      oneTimeDeviceToken: res.data.oneTimeDeviceToken,
      tokenWarning: res.data.tokenWarning,
    });
    pushToast({
      tone: 'success',
      message: `Waiting for first message (${res.data.device.deviceId}).`,
    });
  };

  const handleCopyToken = async () => {
    if (!createdResult) return;
    try {
      await navigator.clipboard.writeText(createdResult.oneTimeDeviceToken);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      // ignore clipboard errors
    }
  };

  const nextStep = () => {
    setError(null);
    if (step === 0 && deviceName.trim().length < 3) {
      setError('Device name must be at least 3 characters.');
      return;
    }
    setStep((s) => Math.min(STEPS.length - 1, s + 1));
  };

  return (
    <AppShell routeMeta={routeMeta}>
      <div className="space-y-6 max-w-4xl pb-12">
        <div className="flex items-center justify-between gap-3">
          <Link to="/app/monitoring/sensors">
            <Button type="button" variant="tertiary" size="sm" leadingIcon={<ArrowLeft className="h-4 w-4" />}>
              Back to Sensors Registry
            </Button>
          </Link>
        </div>

        {(isDemoMode || !emailVerified) && (
          <Alert
            tone="warning"
            title="Verified Administrator Firebase session required"
            message="Device provisioning creates a hashed server credential and logs an immutable evidence ledger event. Sign in with a verified Administrator account to register a device."
          />
        )}

        {createdResult ? (
          <Panel
            eyebrow="Waiting for first message"
            title={createdResult.device.deviceName}
            actions={
              <Badge
                text={createdResult.device.mode === 'SIMULATED' ? 'SIMULATING' : 'Waiting for first message'}
                tone={createdResult.device.mode === 'SIMULATED' ? 'simulated' : 'info'}
                size="sm"
              />
            }
          >
            <div className="space-y-5">
              <Alert
                tone="info"
                title={
                  createdResult.device.mode === 'SIMULATED'
                    ? 'Simulated device created'
                    : 'Waiting for first message'
                }
                message={
                  createdResult.device.mode === 'SIMULATED'
                    ? 'This device is flagged SIMULATED and will never display Online or store REAL_SENSOR_DATA.'
                    : 'No message received yet. Send the first authenticated telemetry payload below to verify connectivity.'
                }
              />

              <Alert
                tone="warning"
                title="Save this one-time device token now"
                message={createdResult.tokenWarning}
              />

              <div className="p-4 rounded-[var(--radius-s)] border border-[var(--color-border-strong)] bg-[var(--color-bg-sunken)] space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 type-label text-[var(--color-text-primary)]">
                    <KeyRound className="h-4 w-4" />
                    X-Device-Token ({createdResult.device.credentialReference})
                  </span>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    leadingIcon={copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                    onClick={() => void handleCopyToken()}
                  >
                    {copied ? 'Copied' : 'Copy token'}
                  </Button>
                </div>
                <code className="block break-all type-mono-s p-2.5 rounded bg-[var(--color-bg-surface)] border border-[var(--color-border-subtle)] text-[var(--color-text-primary)]">
                  {createdResult.oneTimeDeviceToken}
                </code>
              </div>

              <div className="space-y-2">
                <p className="type-label text-[var(--color-text-primary)]">
                  First HTTPS Telemetry Message Example
                </p>
                <pre className="p-3.5 rounded-[var(--radius-s)] bg-[var(--color-bg-sunken)] border border-[var(--color-border-subtle)] type-mono-s overflow-x-auto text-[var(--color-text-secondary)]">
{`curl -X POST ${window.location.origin}/api/v1/monitoring/telemetry \\
  -H "Content-Type: application/json" \\
  -H "X-Device-Token: <YOUR_ONE_TIME_TOKEN>" \\
  -d '{
    "deviceId": "${createdResult.device.deviceId}",
    "measurementId": "meas-001",
    "measuredAt": "${new Date().toISOString()}",
    "measurementType": "${measurementType}",
    "value": 18.4,
    "unit": "${unit}"
  }'`}
                </pre>
              </div>

              <div className="flex flex-wrap gap-3">
                <Link to={`/app/monitoring/sensors/${createdResult.device.deviceId}`}>
                  <Button type="button" variant="primary">
                    Open Device Profile
                  </Button>
                </Link>
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => {
                    setCreatedResult(null);
                    setDeviceName('');
                    setStep(0);
                  }}
                >
                  Register another device
                </Button>
              </div>
            </div>
          </Panel>
        ) : (
          <Panel
            eyebrow={`Step ${step + 1} of ${STEPS.length} · ${STEPS[step]}`}
            title="Register Monitoring Device"
            actions={<Badge text="Admin Only" tone="neutral" size="sm" icon={<ShieldAlert className="h-3 w-3" />} />}
          >
            {/* Wizard Step Bar */}
            <ol className="flex flex-wrap gap-2 pb-5 mb-5 border-b border-[var(--color-border-subtle)]">
              {STEPS.map((label, idx) => (
                <li key={label}>
                  <button
                    type="button"
                    onClick={() => idx <= step && setStep(idx)}
                    className={`px-2.5 py-1 rounded-[var(--radius-s)] text-xs font-medium border transition-colors ${
                      idx === step
                        ? 'border-[var(--color-action-primary)] bg-[var(--color-action-primary)] text-white'
                        : idx < step
                          ? 'border-[var(--color-border-strong)] text-[var(--color-text-primary)] bg-[var(--color-bg-sunken)]'
                          : 'border-[var(--color-border-subtle)] text-[var(--color-text-muted)]'
                    }`}
                  >
                    {idx + 1}. {label}
                  </button>
                </li>
              ))}
            </ol>

            <form onSubmit={(e) => void handleSubmit(e)} className="space-y-5" noValidate>
              {error && <Alert tone="error" title="Validation error" message={error} isUrgent />}

              {step === 0 && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <TextField
                    label="Device name"
                    value={deviceName}
                    onChange={(e) => setDeviceName(e.target.value)}
                    placeholder="e.g., Lea Valley PM2.5 Node North"
                    required
                  />
                  <Select
                    label="Device mode"
                    value={mode}
                    onChange={(e) => setMode(e.target.value as 'PHYSICAL' | 'SIMULATED')}
                    options={[
                      { value: 'PHYSICAL', label: 'Physical (real hardware sensor)' },
                      { value: 'SIMULATED', label: 'Simulated (shows Simulating, never Online)' },
                    ]}
                  />
                  <TextField
                    label="Manufacturer"
                    value={manufacturer}
                    onChange={(e) => setManufacturer(e.target.value)}
                  />
                  <TextField
                    label="Model"
                    value={model}
                    onChange={(e) => setModel(e.target.value)}
                  />
                  <TextField
                    label="Deployment organization"
                    value={deploymentOrganization}
                    onChange={(e) => setDeploymentOrganization(e.target.value)}
                    className="md:col-span-2"
                  />
                </div>
              )}

              {step === 1 && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <Select
                    label="Environmental domain"
                    value={category}
                    onChange={(e) => {
                      const next = e.target.value as 'air' | 'water' | 'soil' | 'weather';
                      setCategory(next);
                      if (next === 'water') {
                        setMeasurementType('ph');
                        setUnit('pH');
                        setAlertHighThreshold('8.5');
                      } else if (next === 'soil') {
                        setMeasurementType('soil_moisture');
                        setUnit('%');
                        setAlertHighThreshold('85');
                      } else {
                        setMeasurementType('pm25');
                        setUnit('ug/m3');
                        setAlertHighThreshold('35.4');
                      }
                    }}
                    options={[
                      { value: 'air', label: 'Air Quality' },
                      { value: 'water', label: 'Surface Water' },
                      { value: 'soil', label: 'Soil Health' },
                      { value: 'weather', label: 'Microclimate / Temperature' },
                    ]}
                  />
                  <TextField
                    label="Instrument type"
                    value={deviceType}
                    onChange={(e) => setDeviceType(e.target.value)}
                    required
                  />
                  <TextField
                    label="Primary parameter"
                    value={measurementType}
                    onChange={(e) => setMeasurementType(e.target.value)}
                    hint="e.g., pm25, ph, turbidity, dissolved_oxygen, soil_moisture"
                  />
                  <TextField
                    label="Unit"
                    value={unit}
                    onChange={(e) => setUnit(e.target.value)}
                    hint="e.g., ug/m3, pH, NTU, mg/L, %"
                  />
                  <TextField
                    label="High alert threshold"
                    value={alertHighThreshold}
                    onChange={(e) => setAlertHighThreshold(e.target.value)}
                    isOptional
                  />
                </div>
              )}

              {step === 2 && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <Select
                    label="Monitoring station (optional)"
                    value={stationId}
                    onChange={(e) => handleStationChange(e.target.value)}
                    options={[
                      { value: '', label: 'Unassigned / standalone location' },
                      ...stations.map((s) => ({ value: s.id, label: `${s.name} (${s.code})` })),
                    ]}
                  />
                  <Select
                    label="Coordinate privacy mode"
                    value={privacyMode}
                    onChange={(e) =>
                      setPrivacyMode(e.target.value as 'public_approximate' | 'restricted_organization')
                    }
                    options={[
                      { value: 'public_approximate', label: 'Public approximate (~250m)' },
                      { value: 'restricted_organization', label: 'Restricted organization coordinates' },
                    ]}
                  />
                  <TextField
                    label="Site label"
                    value={locationLabel}
                    onChange={(e) => setLocationLabel(e.target.value)}
                    className="md:col-span-2"
                  />
                  <TextField label="Latitude" value={lat} onChange={(e) => setLat(e.target.value)} />
                  <TextField label="Longitude" value={lng} onChange={(e) => setLng(e.target.value)} />
                </div>
              )}

              {step === 3 && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <Select
                    label="Protocol"
                    value={protocol}
                    onChange={(e) => setProtocol(e.target.value as 'HTTPS_REST' | 'MQTT' | 'MANUAL')}
                    options={[
                      { value: 'HTTPS_REST', label: 'HTTPS REST (/api/v1/monitoring/telemetry)' },
                      { value: 'MQTT', label: 'MQTT Broker Topic' },
                      { value: 'MANUAL', label: 'MANUAL Field Instrument' },
                    ]}
                  />
                  <TextField
                    label="Expected reporting interval (seconds)"
                    value={expectedIntervalS}
                    onChange={(e) => setExpectedIntervalS(e.target.value)}
                  />
                  {protocol === 'MQTT' && (
                    <Select
                      label="MQTT QoS"
                      value={qos}
                      onChange={(e) => setQos(e.target.value as '0' | '1' | '2')}
                      options={[
                        { value: '0', label: 'QoS 0 — At most once' },
                        { value: '1', label: 'QoS 1 — At least once' },
                        { value: '2', label: 'QoS 2 — Exactly once' },
                      ]}
                    />
                  )}
                </div>
              )}

              {step === 4 && (
                <div className="rounded-[var(--radius-s)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-sunken)]/50 p-4 space-y-3 type-body-s">
                  <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <dt className="text-[var(--color-text-muted)]">Name / Mode</dt>
                      <dd className="font-medium text-[var(--color-text-primary)]">
                        {deviceName || '—'} ({mode})
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[var(--color-text-muted)]">Domain / Type</dt>
                      <dd className="font-medium text-[var(--color-text-primary)]">
                        {category} · {deviceType}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[var(--color-text-muted)]">Primary Parameter</dt>
                      <dd className="font-medium text-[var(--color-text-primary)]">
                        {measurementType} ({unit})
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[var(--color-text-muted)]">Protocol / Interval</dt>
                      <dd className="font-medium text-[var(--color-text-primary)]">
                        {protocol} · every {expectedIntervalS}s
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[var(--color-text-muted)]">Location</dt>
                      <dd className="font-medium text-[var(--color-text-primary)]">
                        {locationLabel} ({lat}, {lng})
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[var(--color-text-muted)]">Initial Status</dt>
                      <dd className="font-medium text-[var(--color-text-primary)]">
                        {mode === 'SIMULATED' ? 'SIMULATING' : protocol === 'MANUAL' ? 'MANUAL' : 'Waiting for first message'}
                      </dd>
                    </div>
                  </dl>
                </div>
              )}

              <div className="flex flex-wrap justify-between gap-3 pt-2 border-t border-[var(--color-border-subtle)]">
                <div>
                  {step > 0 ? (
                    <Button
                      type="button"
                      variant="secondary"
                      leadingIcon={<ArrowLeft className="h-3.5 w-3.5" />}
                      onClick={() => setStep((s) => Math.max(0, s - 1))}
                    >
                      Previous
                    </Button>
                  ) : (
                    <Link to="/app/monitoring/sensors">
                      <Button type="button" variant="secondary">
                        Cancel
                      </Button>
                    </Link>
                  )}
                </div>

                {step < STEPS.length - 1 ? (
                  <Button
                    type="button"
                    variant="primary"
                    trailingIcon={<ArrowRight className="h-3.5 w-3.5" />}
                    onClick={nextStep}
                  >
                    Next
                  </Button>
                ) : (
                  <Button
                    type="submit"
                    variant="primary"
                    isLoading={isSubmitting}
                    disabled={isDemoMode || !emailVerified}
                  >
                    Create device
                  </Button>
                )}
              </div>
            </form>
          </Panel>
        )}
      </div>
    </AppShell>
  );
};
