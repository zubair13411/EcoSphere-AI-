export type AuthoritativeDataOrigin =
  | 'REAL_SENSOR_DATA'
  | 'OFFICIAL_EXTERNAL_DATA'
  | 'COMMUNITY_REPORTED_DATA'
  | 'MANUAL_OBSERVATION'
  | 'CALCULATED_DATA'
  | 'SIMULATED_DATA'
  | 'DEMO_DATA'
  | 'UNAVAILABLE_DATA';

export type DeviceMode = 'PHYSICAL' | 'SIMULATED';

export type DeviceOperationalStatus =
  | 'ONLINE'
  | 'DELAYED'
  | 'OFFLINE'
  | 'NEVER_CONNECTED'
  | 'DISABLED'
  | 'MANUAL'
  | 'SIMULATING';

export interface EnvironmentalDeviceDto {
  deviceId: string;
  deviceName: string;
  deviceType: string;
  manufacturer: string;
  model: string;
  ownerUid: string;
  ownerDisplay: string;
  deploymentOrganization: string;
  category: string;
  mode?: DeviceMode;
  stationId?: string | null;
  stationName?: string | null;
  location: {
    lat: number;
    lng: number;
    precisionM: number;
    label: string;
    isApproximate: boolean;
  };
  privacyMode: 'public_approximate' | 'restricted_organization';
  installedAt: string;
  operationalStatus: DeviceOperationalStatus;
  lastCommunicationAt: string | null;
  firmwareVersion: string | null;
  batteryPct?: number | null;
  signalRssiDbm?: number | null;
  supportedMeasurements: Array<{
    measurementType: string;
    unit: string;
    minValid?: number;
    maxValid?: number;
    alertHighThreshold?: number;
    alertLowThreshold?: number;
    standardReference?: string;
  }>;
  parameterMappings?: Record<string, string>;
  unitMappings?: Record<string, string>;
  calibrationStatus: 'VALIDATED' | 'EXPIRED' | 'UNCALIBRATED' | 'PENDING_VALIDATION';
  activeCalibrationId: string | null;
  dataQualityStatus:
    | 'VALIDATED'
    | 'PENDING_VALIDATION'
    | 'SUSPECT'
    | 'INVALID'
    | 'UNCALIBRATED'
    | 'UNAVAILABLE';
  protocol: 'HTTPS_REST' | 'MQTT' | 'MANUAL' | 'PROVIDER_ADAPTER';
  topicPattern: string | null;
  qos?: 0 | 1 | 2;
  credentialReference: string;
  expectedIntervalS: number;
  delayedMultiplier?: number;
  offlineMultiplier?: number;
  retiredAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface MonitoringStationDto {
  id: string;
  name: string;
  code: string;
  region: string;
  lat: number;
  lng: number;
  precisionM: number;
  privacyMode: 'public_exact' | 'public_approximate' | 'restricted_organization';
  organization: string;
  description: string;
  status: 'ACTIVE' | 'MAINTENANCE' | 'RETIRED';
  createdByUid: string;
  deviceCount?: number;
  createdAt: string;
  updatedAt: string;
}

export interface FleetSummaryCountsDto {
  physicalConnected: number;
  physicalNotConnected: number;
  simulatedCount: number;
  disabledOrRetired: number;
  totalDevices: number;
  totalStations: number;
}

export interface DeviceLifecycleEventDto {
  id: string;
  deviceId: string;
  eventType:
    | 'REGISTERED'
    | 'CONFIG_UPDATED'
    | 'MAINTENANCE'
    | 'CALIBRATION'
    | 'TOKEN_ROTATED'
    | 'DISABLED'
    | 'RETIRED'
    | 'STATION_LINKED';
  actorUid: string;
  actorDisplay: string;
  summary: string;
  details: Record<string, unknown>;
  occurredAt: string;
  createdAt: string;
}

export interface DeviceIngestionSummaryDto {
  deviceId: string;
  lastReceivedAt: string | null;
  lastDelaySeconds: number | null;
  acceptedCount: number;
  rejectedCount: number;
  rejectionReasons: Array<{ reason: string; count: number }>;
  recentRejectedSamples: Array<{
    id: string;
    measurementId: string | null;
    reason: string;
    redactedPayload: string;
    createdAt: string;
  }>;
  latestAcceptedSample: {
    measurementId: string;
    measuredAt: string;
    receivedAt: string;
    measurementType: string;
    rawValue: number | null;
    unit: string;
    validationStatus: string;
    dataOrigin: string;
  } | null;
}

export interface CalibrationRecordDto {
  id: string;
  deviceId: string;
  ownerUid: string;
  calibrationDate: string;
  validUntil: string | null;
  method: string;
  referenceStandard: string;
  responsibleEntity: string;
  result: 'PASSED' | 'ADJUSTED' | 'FAILED' | 'UNVERIFIED';
  notes?: string;
  supportingDocumentRef?: string;
  createdAt: string;
}

export interface StoredMeasurementDto {
  id: string;
  deviceId: string;
  measurementId: string;
  ownerUid: string;
  measuredAt: string;
  receivedAt: string;
  measurementType: string;
  rawValue: number | null;
  unit: string;
  calibrationStatus: 'VALIDATED' | 'EXPIRED' | 'UNCALIBRATED' | 'PENDING_VALIDATION';
  calibrationReference: string | null;
  validationStatus:
    | 'VALIDATED'
    | 'PENDING_VALIDATION'
    | 'SUSPECT'
    | 'INVALID'
    | 'UNCALIBRATED'
    | 'UNAVAILABLE';
  qualityFlags: string[];
  dataOrigin: AuthoritativeDataOrigin;
  sensorMetadata: Record<string, string | number | boolean | null>;
  geographicReference: {
    lat: number;
    lng: number;
    label: string;
  } | null;
  validationNotes: string[];
}

export interface EnvironmentalAlertDto {
  id: string;
  deviceId: string;
  ownerUid: string;
  conditionType: string;
  severity: 'INFO' | 'WARNING' | 'HIGH';
  status: 'OPEN' | 'ACKNOWLEDGED' | 'RESOLVED';
  title: string;
  summary: string;
  standardReference: string;
  sourceMeasurementId: string | null;
  createdAt: string;
  updatedAt: string;
  acknowledgedByUid?: string;
  acknowledgedAt?: string;
  resolvedByUid?: string;
  resolvedAt?: string;
  resolutionNote?: string;
}

export interface ExternalProviderReadingDto {
  id: string;
  providerId: string;
  providerName: string;
  attribution: string;
  dataOrigin: 'OFFICIAL_EXTERNAL_DATA' | 'UNAVAILABLE_DATA';
  siteId: string;
  siteName: string;
  lat: number;
  lng: number;
  parameter: string;
  value: number | null;
  unit: string;
  observedAt: string;
  fetchedAt: string;
  validationStatus: 'VALIDATED' | 'UNAVAILABLE';
}

export interface ExternalProviderResultDto {
  providerId: string;
  providerName: string;
  status: 'LIVE_CONNECTED' | 'CONFIGURATION_REQUIRED' | 'UNAVAILABLE';
  statusCode?: string;
  message: string;
  attribution: string;
  fetchedAt: string;
  readings: ExternalProviderReadingDto[];
}

export interface MqttWorkerStatusDto {
  configured: boolean;
  status: 'MQTT_PROVIDER_NOT_CONFIGURED' | 'CONNECTING' | 'CONNECTED' | 'DISCONNECTED' | 'ERROR';
  brokerUrl: string | null;
  topicPattern: string | null;
  messagesProcessed: number;
  deadLetters: number;
  lastError: string | null;
  lastMessageAt: string | null;
}

export function formatMqttStatusDisplay(
  status: MqttWorkerStatusDto['status'],
): {
  text: string;
  tone: 'success' | 'info' | 'warning' | 'error' | 'neutral';
} {
  switch (status) {
    case 'CONNECTED':
      return { text: 'MQTT Broker Live', tone: 'success' };
    case 'CONNECTING':
      return { text: 'MQTT Connecting', tone: 'info' };
    case 'DISCONNECTED':
      return { text: 'MQTT Reconnecting', tone: 'warning' };
    case 'ERROR':
      return { text: 'MQTT Connection Error', tone: 'error' };
    case 'MQTT_PROVIDER_NOT_CONFIGURED':
    default:
      return { text: 'HTTPS REST Active', tone: 'neutral' };
  }
}


export interface DeadLetterDto {
  id: string;
  deviceId: string | null;
  measurementId: string | null;
  reason: string;
  rawPayloadJson: string;
  retryCount: number;
  createdAt: string;
}

export function getDisplayDeviceStatus(device: EnvironmentalDeviceDto): string {
  if (device.retiredAt) return 'RETIRED';
  if (device.operationalStatus === 'DISABLED') return 'DISABLED';
  if (device.mode === 'SIMULATED') return 'SIMULATING';
  return device.operationalStatus;
}

export function getOperationalBadgeTone(
  status: string,
): 'success' | 'warning' | 'error' | 'info' | 'simulated' | 'neutral' {
  switch (status) {
    case 'ONLINE':
      return 'success';
    case 'SIMULATING':
      return 'simulated';
    case 'DELAYED':
      return 'warning';
    case 'OFFLINE':
    case 'DISABLED':
    case 'RETIRED':
      return 'error';
    case 'MANUAL':
      return 'info';
    case 'NEVER_CONNECTED':
    default:
      return 'neutral';
  }
}

export function getOriginBadgeProps(origin: AuthoritativeDataOrigin): {
  text: string;
  tone: 'success' | 'info' | 'warning' | 'error' | 'inferred' | 'simulated' | 'neutral';
} {
  switch (origin) {
    case 'REAL_SENSOR_DATA':
      return { text: 'REAL SENSOR DATA', tone: 'success' };
    case 'OFFICIAL_EXTERNAL_DATA':
      return { text: 'OFFICIAL EXTERNAL DATA', tone: 'info' };
    case 'COMMUNITY_REPORTED_DATA':
      return { text: 'COMMUNITY REPORTED', tone: 'neutral' };
    case 'MANUAL_OBSERVATION':
      return { text: 'MANUAL OBSERVATION', tone: 'neutral' };
    case 'CALCULATED_DATA':
      return { text: 'CALCULATED DATA', tone: 'inferred' };
    case 'SIMULATED_DATA':
      return { text: 'SIMULATED DATA', tone: 'simulated' };
    case 'DEMO_DATA':
      return { text: 'SAMPLE DATA', tone: 'simulated' };
    case 'UNAVAILABLE_DATA':
    default:
      return { text: 'UNAVAILABLE', tone: 'warning' };
  }
}

export function getValidationBadgeTone(
  status: StoredMeasurementDto['validationStatus'],
): 'success' | 'warning' | 'error' | 'neutral' | 'info' {
  switch (status) {
    case 'VALIDATED':
      return 'success';
    case 'SUSPECT':
    case 'UNCALIBRATED':
    case 'PENDING_VALIDATION':
      return 'warning';
    case 'INVALID':
      return 'error';
    case 'UNAVAILABLE':
    default:
      return 'neutral';
  }
}
