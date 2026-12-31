import type { DeadLetterTelemetryRecord } from '../db';
import type {
  EnvironmentalDeviceRecord,
  StoredMeasurementRecord,
} from '../types';
import type {
  CreateStationInput,
  DeviceIngestionSummary,
  FleetSummaryCounts,
  StationPrivacyMode,
  StationStatus,
} from './iotTypes';

const SECRET_KEY_PATTERN =
  /(device[_-]?token|access[_-]?token|refresh[_-]?token|auth[_-]?token|id[_-]?token|client[_-]?secret|private[_-]?key|api[_-]?key|token|password|passwd|pwd|secret|authorization|bearer|credential|cookie|set-cookie|signature)/i;

const PEM_BLOCK_PATTERN = /-----BEGIN [A-Z0-9 ]+-----[\s\S]*?(?:-----END [A-Z0-9 ]+-----|$)/gi;
const BEARER_VALUE_PATTERN = /(Bearer\s+)[A-Za-z0-9._~+/=-]+/gi;
const JSON_KV_SECRET_PATTERN =
  /("(?:[^"]*(?:token|password|passwd|pwd|secret|api[_-]?key|authorization|bearer|credential|private[_-]?key|cookie|signature)[^"]*)"\s*:\s*)(?:"(?:\\.|[^"\\])*"?|[^,}\]\s]+)/gi;
const RAW_KV_SECRET_PATTERN =
  /\b([a-zA-Z0-9_.-]*(?:token|password|passwd|pwd|secret|api[_-]?key|authorization|bearer|credential|private[_-]?key|cookie)[a-zA-Z0-9_.-]*)\s*([=:])\s*(?:"(?:\\.|[^"\\])*"?|'(?:\\.|[^'\\])*'?|[^\s,;&}\]]+)/gi;

function sanitizeSecretStringValue(raw: string): string {
  if (!raw) return raw;
  return raw
    .replace(PEM_BLOCK_PATTERN, '[REDACTED_PRIVATE_KEY]')
    .replace(BEARER_VALUE_PATTERN, '$1[REDACTED]');
}

export function redactSecrets(value: unknown, depth = 0): unknown {
  if (depth > 16) return '[TRUNCATED]';
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') return sanitizeSecretStringValue(value);
  if (Array.isArray(value)) return value.map((item) => redactSecrets(item, depth + 1));
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (SECRET_KEY_PATTERN.test(k)) {
        out[k] = '[REDACTED]';
      } else {
        out[k] = redactSecrets(v, depth + 1);
      }
    }
    return out;
  }
  return value;
}

export function redactSecretsFromJson(rawJson: string, maxLength = 2048): string {
  if (typeof rawJson !== 'string') return '{}';
  try {
    const parsed = JSON.parse(rawJson) as unknown;
    const redacted = JSON.stringify(redactSecrets(parsed));
    if (redacted.length <= maxLength) return redacted;
    return JSON.stringify({
      _redacted: true,
      _truncated: true,
      _originalLength: rawJson.length,
    });
  } catch {
    // Never risk persisting partial/unclosed secret values from malformed payloads.
    let scrubbed = sanitizeSecretStringValue(rawJson);
    scrubbed = scrubbed.replace(JSON_KV_SECRET_PATTERN, '$1"[REDACTED]"');
    scrubbed = scrubbed.replace(RAW_KV_SECRET_PATTERN, '$1$2[REDACTED]');
    if (SECRET_KEY_PATTERN.test(scrubbed) && !scrubbed.includes('[REDACTED]')) {
      return JSON.stringify({
        _malformedPayloadRedacted: true,
        _originalLength: rawJson.length,
      });
    }
    if (scrubbed.length > maxLength) {
      return `${scrubbed.slice(0, maxLength - 24)}...[TRUNCATED_REDACTED]`;
    }
    return scrubbed;
  }
}

export function stripSecretKeys(payload: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(payload)) {
    if (SECRET_KEY_PATTERN.test(k)) continue;
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      out[k] = stripSecretKeys(v as Record<string, unknown>);
    } else if (Array.isArray(v)) {
      out[k] = v.map((item) =>
        item && typeof item === 'object' && !Array.isArray(item)
          ? stripSecretKeys(item as Record<string, unknown>)
          : item,
      );
    } else {
      out[k] = v;
    }
  }
  return out;
}

export function formatDurationLabel(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  if (s < 60) return `${s}s`;
  if (s < 3600) return `${Math.round(s / 60)} min`;
  if (s < 86400) return `${(s / 3600).toFixed(1)} h`;
  return `${Math.round(s / 86400)} d`;
}

export function getDisplayStatus(device: EnvironmentalDeviceRecord): string {
  if (device.retiredAt) return 'RETIRED';
  if (device.operationalStatus === 'DISABLED') return 'DISABLED';
  if (device.mode === 'SIMULATED') return 'SIMULATING';
  return device.operationalStatus;
}

export function computeFleetSummaryCounts(
  devices: EnvironmentalDeviceRecord[],
  stationCount: number,
): FleetSummaryCounts {
  let physicalConnected = 0;
  let physicalNotConnected = 0;
  let simulatedCount = 0;
  let disabledOrRetired = 0;

  for (const d of devices) {
    if (d.retiredAt || d.operationalStatus === 'DISABLED') {
      disabledOrRetired += 1;
      continue;
    }
    if (d.mode === 'SIMULATED') {
      simulatedCount += 1;
      continue;
    }
    if (d.operationalStatus === 'ONLINE' || d.operationalStatus === 'MANUAL') {
      physicalConnected += 1;
    } else {
      physicalNotConnected += 1;
    }
  }

  return {
    physicalConnected,
    physicalNotConnected,
    simulatedCount,
    disabledOrRetired,
    totalDevices: devices.length,
    totalStations: stationCount,
  };
}

export function computeOfflineMessage(device: EnvironmentalDeviceRecord, nowMs = Date.now()): string | null {
  if (device.mode === 'SIMULATED' || device.operationalStatus === 'DISABLED' || device.retiredAt) {
    return null;
  }
  if (!device.lastCommunicationAt) {
    return 'No message received yet.';
  }
  const lastMs = Date.parse(device.lastCommunicationAt);
  if (Number.isNaN(lastMs)) return null;
  const elapsedSec = Math.max(0, (nowMs - lastMs) / 1000);
  const expectedSec = Math.max(30, device.expectedIntervalS || 300);
  if (device.operationalStatus === 'OFFLINE' || device.operationalStatus === 'DELAYED') {
    return `No message for ${formatDurationLabel(elapsedSec)}. Expected every ${formatDurationLabel(expectedSec)}.`;
  }
  return null;
}

export function computeIngestionSummary(
  deviceId: string,
  measurements: StoredMeasurementRecord[],
  deadLetters: DeadLetterTelemetryRecord[],
): DeviceIngestionSummary {
  const latest = measurements[0] ?? null;
  let lastDelaySeconds: number | null = null;
  if (latest) {
    const measuredMs = Date.parse(latest.measuredAt);
    const receivedMs = Date.parse(latest.receivedAt);
    if (!Number.isNaN(measuredMs) && !Number.isNaN(receivedMs)) {
      lastDelaySeconds = Math.max(0, Math.round((receivedMs - measuredMs) / 1000));
    }
  }

  const reasonCounts = new Map<string, number>();
  for (const dl of deadLetters) {
    const key = dl.reason.split(':')[0].trim() || 'REJECTED_PAYLOAD';
    reasonCounts.set(key, (reasonCounts.get(key) ?? 0) + 1);
  }

  return {
    deviceId,
    lastReceivedAt: latest?.receivedAt ?? deadLetters[0]?.createdAt ?? null,
    lastDelaySeconds,
    acceptedCount: measurements.length,
    rejectedCount: deadLetters.length,
    rejectionReasons: Array.from(reasonCounts.entries())
      .map(([reason, count]) => ({ reason, count }))
      .sort((a, b) => b.count - a.count),
    recentRejectedSamples: deadLetters.slice(0, 15).map((dl) => ({
      id: dl.id,
      measurementId: dl.measurementId,
      reason: dl.reason,
      redactedPayload: redactSecretsFromJson(dl.rawPayloadJson),
      createdAt: dl.createdAt,
    })),
    latestAcceptedSample: latest
      ? {
          measurementId: latest.measurementId,
          measuredAt: latest.measuredAt,
          receivedAt: latest.receivedAt,
          measurementType: latest.measurementType,
          rawValue: latest.rawValue,
          unit: latest.unit,
          validationStatus: latest.validationStatus,
          dataOrigin: latest.dataOrigin,
        }
      : null,
  };
}

export function validateStationInput(
  raw: Record<string, unknown>,
): { valid: boolean; errors: string[]; normalized?: CreateStationInput } {
  const errors: string[] = [];
  const name = typeof raw.name === 'string' ? raw.name.trim() : '';
  const code = typeof raw.code === 'string' ? raw.code.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '-') : '';
  const region = typeof raw.region === 'string' ? raw.region.trim() : '';
  const lat = Number(raw.lat);
  const lng = Number(raw.lng);
  const precisionM = raw.precisionM !== undefined ? Number(raw.precisionM) : 250;
  const privacyRaw = String(raw.privacyMode ?? 'public_approximate');
  const privacyMode: StationPrivacyMode =
    privacyRaw === 'public_exact' || privacyRaw === 'restricted_organization'
      ? privacyRaw
      : 'public_approximate';
  const statusRaw = String(raw.status ?? 'ACTIVE').toUpperCase();
  const status: StationStatus =
    statusRaw === 'MAINTENANCE' || statusRaw === 'RETIRED' ? statusRaw : 'ACTIVE';

  if (name.length < 3) errors.push('Station name must be at least 3 characters.');
  if (code.length < 2) errors.push('Station code must be at least 2 characters.');
  if (!region) errors.push('Region is required.');
  if (!Number.isFinite(lat) || lat < -90 || lat > 90) errors.push('Latitude must be between -90 and 90.');
  if (!Number.isFinite(lng) || lng < -180 || lng > 180) errors.push('Longitude must be between -180 and 180.');
  if (!Number.isFinite(precisionM) || precisionM < 0) errors.push('Precision must be a non-negative number.');

  if (errors.length > 0) return { valid: false, errors };
  return {
    valid: true,
    errors: [],
    normalized: {
      name,
      code,
      region,
      lat,
      lng,
      precisionM,
      privacyMode,
      organization:
        typeof raw.organization === 'string' && raw.organization.trim()
          ? raw.organization.trim()
          : 'Community Monitoring Network',
      description: typeof raw.description === 'string' ? raw.description.trim() : '',
      status,
    },
  };
}

export function validateDeviceConfigPatch(
  raw: Record<string, unknown>,
): {
  valid: boolean;
  errors: string[];
  patch?: Partial<
    Pick<
      EnvironmentalDeviceRecord,
      | 'deviceName'
      | 'stationId'
      | 'expectedIntervalS'
      | 'delayedMultiplier'
      | 'offlineMultiplier'
      | 'qos'
      | 'firmwareVersion'
      | 'parameterMappings'
      | 'unitMappings'
      | 'supportedMeasurements'
    >
  >;
} {
  const errors: string[] = [];
  const patch: Partial<EnvironmentalDeviceRecord> = {};

  if (raw.deviceName !== undefined) {
    const name = String(raw.deviceName).trim();
    if (name.length < 3) errors.push('Device name must be at least 3 characters.');
    else patch.deviceName = name;
  }

  if (raw.stationId !== undefined) {
    patch.stationId = raw.stationId === null || raw.stationId === '' ? null : String(raw.stationId).trim();
  }

  if (raw.expectedIntervalS !== undefined) {
    const iv = Number(raw.expectedIntervalS);
    if (!Number.isFinite(iv) || iv < 10 || iv > 86400 * 7) {
      errors.push('Reporting interval must be between 10 and 604800 seconds.');
    } else {
      patch.expectedIntervalS = Math.round(iv);
    }
  }

  if (raw.delayedMultiplier !== undefined) {
    const dm = Number(raw.delayedMultiplier);
    if (!Number.isFinite(dm) || dm < 1.2 || dm > 20) {
      errors.push('Delayed threshold multiplier must be between 1.2 and 20.');
    } else {
      patch.delayedMultiplier = dm;
    }
  }

  if (raw.offlineMultiplier !== undefined) {
    const om = Number(raw.offlineMultiplier);
    if (!Number.isFinite(om) || om < 2 || om > 50) {
      errors.push('Offline threshold multiplier must be between 2 and 50.');
    } else {
      patch.offlineMultiplier = om;
    }
  }

  if (
    patch.delayedMultiplier !== undefined &&
    patch.offlineMultiplier !== undefined &&
    patch.offlineMultiplier <= patch.delayedMultiplier
  ) {
    errors.push('Offline threshold multiplier must exceed delayed threshold multiplier.');
  }

  if (raw.qos !== undefined) {
    const q = Number(raw.qos);
    if (q !== 0 && q !== 1 && q !== 2) errors.push('MQTT QoS must be 0, 1, or 2.');
    else patch.qos = q as 0 | 1 | 2;
  }

  if (raw.firmwareVersion !== undefined) {
    patch.firmwareVersion = raw.firmwareVersion ? String(raw.firmwareVersion).trim().slice(0, 80) : null;
  }

  if (raw.parameterMappings !== undefined) {
    if (typeof raw.parameterMappings !== 'object' || raw.parameterMappings === null || Array.isArray(raw.parameterMappings)) {
      errors.push('parameterMappings must be a key-value JSON object.');
    } else {
      const cleaned: Record<string, string> = {};
      for (const [k, v] of Object.entries(raw.parameterMappings as Record<string, unknown>)) {
        if (k.trim() && typeof v === 'string' && v.trim()) {
          cleaned[k.trim()] = v.trim();
        }
      }
      patch.parameterMappings = cleaned;
    }
  }

  if (raw.unitMappings !== undefined) {
    if (typeof raw.unitMappings !== 'object' || raw.unitMappings === null || Array.isArray(raw.unitMappings)) {
      errors.push('unitMappings must be a key-value JSON object.');
    } else {
      const cleaned: Record<string, string> = {};
      for (const [k, v] of Object.entries(raw.unitMappings as Record<string, unknown>)) {
        if (k.trim() && typeof v === 'string' && v.trim()) {
          cleaned[k.trim()] = v.trim();
        }
      }
      patch.unitMappings = cleaned;
    }
  }

  if (raw.supportedMeasurements !== undefined) {
    if (!Array.isArray(raw.supportedMeasurements) || raw.supportedMeasurements.length === 0) {
      errors.push('At least one supported measurement parameter is required.');
    } else {
      patch.supportedMeasurements = raw.supportedMeasurements as EnvironmentalDeviceRecord['supportedMeasurements'];
    }
  }

  if (errors.length > 0) return { valid: false, errors };
  return { valid: true, errors: [], patch };
}

export function escapeCsvCell(raw: string | number | null | undefined): string {
  const s = raw === null || raw === undefined ? '' : String(raw);
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function formatMeasurementsCsv(
  device: EnvironmentalDeviceRecord,
  measurements: StoredMeasurementRecord[],
): string {
  const headers = [
    'device_id',
    'device_name',
    'device_mode',
    'measurement_id',
    'measured_at',
    'received_at',
    'parameter',
    'value',
    'unit',
    'data_origin',
    'validation_status',
    'calibration_status',
    'quality_flags',
    'validation_notes',
  ];
  const lines = [headers.join(',')];
  for (const m of measurements) {
    lines.push(
      [
        device.deviceId,
        device.deviceName,
        device.mode ?? 'PHYSICAL',
        m.measurementId,
        m.measuredAt,
        m.receivedAt,
        m.measurementType,
        m.rawValue === null ? '' : m.rawValue,
        m.unit,
        m.dataOrigin,
        m.validationStatus,
        m.calibrationStatus,
        m.qualityFlags.join(';'),
        m.validationNotes.join(' | '),
      ]
        .map(escapeCsvCell)
        .join(','),
    );
  }
  return lines.join('\n');
}
