export type StationStatus = 'ACTIVE' | 'MAINTENANCE' | 'RETIRED';
export type StationPrivacyMode = 'public_exact' | 'public_approximate' | 'restricted_organization';

export interface MonitoringStationRecord {
  id: string;
  name: string;
  code: string;
  region: string;
  lat: number;
  lng: number;
  precisionM: number;
  privacyMode: StationPrivacyMode;
  organization: string;
  description: string;
  status: StationStatus;
  createdByUid: string;
  deviceCount?: number;
  createdAt: string;
  updatedAt: string;
}

export interface CreateStationInput {
  name: string;
  code: string;
  region: string;
  lat: number;
  lng: number;
  precisionM?: number;
  privacyMode?: StationPrivacyMode;
  organization?: string;
  description?: string;
  status?: StationStatus;
}

export type DeviceLifecycleEventType =
  | 'REGISTERED'
  | 'CONFIG_UPDATED'
  | 'MAINTENANCE'
  | 'CALIBRATION'
  | 'TOKEN_ROTATED'
  | 'DISABLED'
  | 'RETIRED'
  | 'STATION_LINKED';

export interface DeviceLifecycleEventRecord {
  id: string;
  deviceId: string;
  eventType: DeviceLifecycleEventType;
  actorUid: string;
  actorDisplay: string;
  summary: string;
  details: Record<string, unknown>;
  occurredAt: string;
  createdAt: string;
}

export interface DeviceIngestionSummary {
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

export interface FleetSummaryCounts {
  physicalConnected: number;
  physicalNotConnected: number;
  simulatedCount: number;
  disabledOrRetired: number;
  totalDevices: number;
  totalStations: number;
}

export const IOT_COPY = {
  emptyDevices: 'No devices registered.',
  neverConnected: 'No message received yet.',
  waitingForFirstMessage: 'Waiting for first message',
  ingestionAbsent: 'Live ingestion is not connected in this prototype.',
  configSavedServer: 'Configuration saved. Applies from the next message.',
  simulatorBanner: 'Generated browser-sandbox telemetry stream (SIMULATED_DATA provenance).',
  credentialServerNote: 'Credential configured on server',
} as const;
