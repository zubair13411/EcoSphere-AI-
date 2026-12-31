import crypto from 'node:crypto';
import type { BackendDatabase } from './db';
import { AnomalyDetectionEngine } from './anomaly/anomalyDetectionEngine';
import { AnomalyRepository } from './anomaly/anomalyRepository';
import { redactSecretsFromJson } from './iot/iotEngine';
import type {
  AlertConditionType,
  AlertSeverity,
  CalibrationRecord,
  CalibrationRecordInput,
  CalibrationStatus,
  EnvironmentalAlertRecord,
  EnvironmentalDeviceRecord,
  MeasurementValidationStatus,
  StoredMeasurementRecord,
  TelemetryIngestPayload,
} from './types';

export interface ParameterStandardSpec {
  canonicalType: string;
  allowedUnits: string[];
  minPhysical: number;
  maxPhysical: number;
  defaultHighAlert?: number;
  defaultLowAlert?: number;
  standardReference: string;
}

export const MEASUREMENT_STANDARDS: Record<string, ParameterStandardSpec> = {
  pm25: {
    canonicalType: 'pm25',
    allowedUnits: ['ug/m3', 'µg/m³'],
    minPhysical: 0,
    maxPhysical: 2000,
    defaultHighAlert: 35.4,
    standardReference: 'WHO 2021 AQG (15 ug/m3 24h) / US EPA NAAQS (35.4 ug/m3)',
  },
  pm10: {
    canonicalType: 'pm10',
    allowedUnits: ['ug/m3', 'µg/m³'],
    minPhysical: 0,
    maxPhysical: 3000,
    defaultHighAlert: 150,
    standardReference: 'WHO 2021 AQG (45 ug/m3 24h) / US EPA NAAQS (150 ug/m3)',
  },
  ph: {
    canonicalType: 'ph',
    allowedUnits: ['pH', 'SU'],
    minPhysical: 0,
    maxPhysical: 14,
    defaultLowAlert: 6.5,
    defaultHighAlert: 8.5,
    standardReference: 'US EPA Freshwater Quality Criteria (6.5 - 8.5 pH)',
  },
  turbidity: {
    canonicalType: 'turbidity',
    allowedUnits: ['NTU', 'FNU'],
    minPhysical: 0,
    maxPhysical: 5000,
    defaultHighAlert: 5.0,
    standardReference: 'WHO Drinking/Surface Water Guideline (<= 5 NTU)',
  },
  dissolved_oxygen: {
    canonicalType: 'dissolved_oxygen',
    allowedUnits: ['mg/L'],
    minPhysical: 0,
    maxPhysical: 30,
    defaultLowAlert: 5.0,
    standardReference: 'US EPA Aquatic Life Ambient Water Criteria (>= 5.0 mg/L)',
  },
  temperature: {
    canonicalType: 'temperature',
    allowedUnits: ['C', '°C'],
    minPhysical: -60,
    maxPhysical: 80,
    standardReference: 'World Meteorological Organization Surface Sensor Bounds (-60..80 C)',
  },
  humidity: {
    canonicalType: 'humidity',
    allowedUnits: ['%'],
    minPhysical: 0,
    maxPhysical: 100,
    standardReference: 'WMO Relative Humidity Bounds (0 - 100%)',
  },
  soil_moisture: {
    canonicalType: 'soil_moisture',
    allowedUnits: ['%', 'm3/m3'],
    minPhysical: 0,
    maxPhysical: 100,
    standardReference: 'Volumetric Soil Moisture Bounds',
  },
  conductivity: {
    canonicalType: 'conductivity',
    allowedUnits: ['uS/cm', 'µS/cm'],
    minPhysical: 0,
    maxPhysical: 200000,
    defaultHighAlert: 2500,
    standardReference: 'EU Drinking Water / Freshwater Conductivity Indicator (<= 2500 uS/cm)',
  },
  aqi: {
    canonicalType: 'aqi',
    allowedUnits: ['index', 'AQI'],
    minPhysical: 0,
    maxPhysical: 500,
    defaultHighAlert: 100,
    standardReference: 'US EPA Air Quality Index (<= 100 Moderate)',
  },
};

function normalizeType(raw: string): string {
  return raw.trim().toLowerCase().replace(/[\s-]+/g, '_');
}

function normalizeUnit(raw: string): string {
  return raw.trim().replace('µg/m³', 'ug/m3').replace('°C', 'C').replace('µS/cm', 'uS/cm');
}

export interface TelemetryIngestResult {
  ok: boolean;
  deduplicated?: boolean;
  errorCode?: string;
  errorMessage?: string;
  measurement?: StoredMeasurementRecord;
  createdAlerts?: EnvironmentalAlertRecord[];
}

function recordDeadLetterAndFail(
  db: BackendDatabase,
  payload: unknown,
  deviceId: string | null,
  measurementId: string | null,
  errorCode: string,
  errorMessage: string,
): TelemetryIngestResult {
  db.recordDeadLetter({
    id: `dlq-${crypto.randomUUID().slice(0, 10)}`,
    deviceId,
    measurementId,
    reason: `${errorCode}: ${errorMessage}`,
    rawPayloadJson: redactSecretsFromJson(JSON.stringify(payload ?? {})),
    retryCount: 0,
    createdAt: new Date().toISOString(),
  });
  return {
    ok: false,
    errorCode,
    errorMessage,
  };
}

export function ingestTelemetry(
  db: BackendDatabase,
  payload: TelemetryIngestPayload,
  nowIso = new Date().toISOString(),
): TelemetryIngestResult {
  const deviceId = typeof payload?.deviceId === 'string' ? payload.deviceId.trim() : '';
  const measurementId = typeof payload?.measurementId === 'string' ? payload.measurementId.trim() : '';

  if (!deviceId || !measurementId || measurementId.length > 128) {
    return recordDeadLetterAndFail(
      db,
      payload,
      deviceId || null,
      measurementId || null,
      'INVALID_SCHEMA',
      'Telemetry payload must include valid deviceId and measurementId (<= 128 chars).',
    );
  }

  const device = db.getDevice(deviceId);
  if (!device) {
    return recordDeadLetterAndFail(
      db,
      payload,
      deviceId,
      measurementId,
      'UNKNOWN_DEVICE',
      `Device "${deviceId}" is not registered.`,
    );
  }

  if (device.operationalStatus === 'DISABLED') {
    return recordDeadLetterAndFail(
      db,
      payload,
      deviceId,
      measurementId,
      'DEVICE_DISABLED',
      `Device "${deviceId}" is disabled and cannot ingest telemetry.`,
    );
  }

  // Idempotency check by (deviceId, measurementId)
  const existing = db.getMeasurementByDeviceAndMeasurementId(deviceId, measurementId);
  if (existing) {
    return {
      ok: true,
      deduplicated: true,
      measurement: existing,
      createdAlerts: [],
    };
  }

  // Timestamp validation
  const measuredMs = Date.parse(payload.measuredAt);
  const nowMs = Date.parse(nowIso);
  if (!payload.measuredAt || Number.isNaN(measuredMs)) {
    return recordDeadLetterAndFail(
      db,
      payload,
      deviceId,
      measurementId,
      'INVALID_TIMESTAMP',
      'measuredAt must be a valid ISO-8601 timestamp.',
    );
  }
  if (measuredMs > nowMs + 15 * 60 * 1000) {
    return recordDeadLetterAndFail(
      db,
      payload,
      deviceId,
      measurementId,
      'FUTURE_TIMESTAMP',
      'measuredAt cannot be more than 15 minutes in the future.',
    );
  }
  if (measuredMs < nowMs - 10 * 365 * 24 * 60 * 60 * 1000) {
    return recordDeadLetterAndFail(
      db,
      payload,
      deviceId,
      measurementId,
      'STALE_TIMESTAMP',
      'measuredAt is older than the 10-year ingestion horizon.',
    );
  }

  const rawParamKey = (payload.measurementType || '').trim();
  const mappedParam =
    device.parameterMappings?.[rawParamKey] ??
    device.parameterMappings?.[rawParamKey.toLowerCase()] ??
    rawParamKey;
  const normType = normalizeType(mappedParam);
  if (!normType) {
    return recordDeadLetterAndFail(
      db,
      payload,
      deviceId,
      measurementId,
      'INVALID_MEASUREMENT_TYPE',
      'measurementType is required.',
    );
  }

  if (typeof payload.unit !== 'string' || !payload.unit.trim()) {
    return recordDeadLetterAndFail(
      db,
      payload,
      deviceId,
      measurementId,
      'MISSING_UNIT',
      'Measurement unit is required.',
    );
  }

  const rawIncomingUnit = payload.unit.trim();
  const mappedUnit =
    device.unitMappings?.[rawIncomingUnit] ??
    device.unitMappings?.[rawIncomingUnit.toLowerCase()] ??
    rawIncomingUnit;
  const effectivePayloadUnit = mappedUnit;

  // Check unit compatibility against device supportedMeasurements or global standards
  const normIncomingUnit = normalizeUnit(effectivePayloadUnit);
  const deviceSpec = device.supportedMeasurements.find(
    (s) => normalizeType(s.measurementType) === normType,
  );
  const stdSpec = MEASUREMENT_STANDARDS[normType];

  if (deviceSpec) {
    if (normalizeUnit(deviceSpec.unit) !== normIncomingUnit) {
      return recordDeadLetterAndFail(
        db,
        payload,
        deviceId,
        measurementId,
        'UNIT_MISMATCH',
        `Expected unit "${deviceSpec.unit}" for ${normType} on device ${deviceId}, got "${effectivePayloadUnit}".`,
      );
    }
  } else if (stdSpec) {
    const allowed = stdSpec.allowedUnits.map(normalizeUnit);
    if (!allowed.includes(normIncomingUnit)) {
      return recordDeadLetterAndFail(
        db,
        payload,
        deviceId,
        measurementId,
        'UNIT_MISMATCH',
        `Incompatible unit "${effectivePayloadUnit}" for parameter ${normType}. Allowed: ${stdSpec.allowedUnits.join(', ')}.`,
      );
    }
  }

  // Validate value type: allow explicit null (UNAVAILABLE), reject strings / NaN / Infinity
  if (
    payload.value !== null &&
    (typeof payload.value !== 'number' || !Number.isFinite(payload.value))
  ) {
    return recordDeadLetterAndFail(
      db,
      payload,
      deviceId,
      measurementId,
      'INVALID_VALUE_TYPE',
      'Measurement value must be a finite number or explicit null (never coerced to 0).',
    );
  }

  // Evaluate active calibration status at measuredAt
  const calRecords = db.listCalibrationRecords(deviceId);
  const latestCal = calRecords[0] ?? null;
  let effectiveCalibrationStatus: CalibrationStatus = device.calibrationStatus;
  let effectiveCalibrationRef: string | null =
    payload.calibrationReference ?? device.activeCalibrationId ?? latestCal?.id ?? null;

  if (latestCal) {
    if (latestCal.result === 'FAILED') {
      effectiveCalibrationStatus = 'UNCALIBRATED';
    } else if (latestCal.validUntil && Date.parse(latestCal.validUntil) < measuredMs) {
      effectiveCalibrationStatus = 'EXPIRED';
    } else if (latestCal.result === 'PASSED' || latestCal.result === 'ADJUSTED') {
      effectiveCalibrationStatus = 'VALIDATED';
    } else {
      effectiveCalibrationStatus = 'PENDING_VALIDATION';
    }
    effectiveCalibrationRef = payload.calibrationReference ?? latestCal.id;
  }

  const qualityFlags = new Set<string>(Array.isArray(payload.qualityFlags) ? payload.qualityFlags : []);
  const validationNotes: string[] = [];
  let validationStatus: MeasurementValidationStatus = 'VALIDATED';

  if (payload.value === null) {
    validationStatus = 'UNAVAILABLE';
    qualityFlags.add('MISSING_VALUE');
    validationNotes.push('Explicit null reading preserved without coercing to zero.');
  } else {
    const minBound = deviceSpec?.minValid ?? stdSpec?.minPhysical;
    const maxBound = deviceSpec?.maxValid ?? stdSpec?.maxPhysical;

    if (
      (typeof minBound === 'number' && payload.value < minBound) ||
      (typeof maxBound === 'number' && payload.value > maxBound)
    ) {
      validationStatus = 'INVALID';
      qualityFlags.add('OUT_OF_BOUNDS');
      validationNotes.push(
        `Reading ${payload.value} ${payload.unit} falls outside valid physical bounds [${minBound ?? '-inf'}, ${maxBound ?? '+inf'}].`,
      );
    } else if (effectiveCalibrationStatus === 'EXPIRED') {
      validationStatus = 'SUSPECT';
      qualityFlags.add('CALIBRATION_EXPIRED');
      validationNotes.push('Sensor calibration certificate expired prior to measurement timestamp.');
    } else if (effectiveCalibrationStatus === 'UNCALIBRATED') {
      validationStatus = 'UNCALIBRATED';
      qualityFlags.add('UNCALIBRATED_SENSOR');
      validationNotes.push('Device has no valid passed calibration record on file.');
    } else if (effectiveCalibrationStatus === 'PENDING_VALIDATION') {
      validationStatus = 'PENDING_VALIDATION';
      qualityFlags.add('CALIBRATION_UNVERIFIED');
      validationNotes.push('Calibration record is awaiting validation.');
    }
  }

  // Never allow simulated devices or MANUAL devices to elevate readings as REAL_SENSOR_DATA
  let dataOrigin = payload.dataOrigin ?? 'REAL_SENSOR_DATA';
  if (device.mode === 'SIMULATED') {
    dataOrigin = 'SIMULATED_DATA';
  } else if (device.protocol === 'MANUAL' && dataOrigin === 'REAL_SENSOR_DATA') {
    dataOrigin = 'MANUAL_OBSERVATION';
  }

  // Sudden change detection against previous non-null measurement of same device & parameter
  const previousMeasurements = db.listMeasurements({
    deviceId,
    measurementType: normType,
    limit: 5,
  });
  const previousValid = previousMeasurements.find((m) => m.rawValue !== null);
  let suddenChangeDetected = false;
  if (
    payload.value !== null &&
    validationStatus !== 'INVALID' &&
    previousValid &&
    previousValid.rawValue !== null
  ) {
    const absDelta = Math.abs(payload.value - previousValid.rawValue);
    const baseline = Math.max(1, Math.abs(previousValid.rawValue));
    const pctJump = absDelta / baseline;
    if (pctJump >= 0.75 && absDelta >= 5) {
      suddenChangeDetected = true;
      if (validationStatus === 'VALIDATED') {
        validationStatus = 'SUSPECT';
      }
      qualityFlags.add('SUDDEN_STEP_CHANGE');
      validationNotes.push(
        `Abrupt step change detected vs prior reading (${previousValid.rawValue} -> ${payload.value} ${payload.unit}).`,
      );
    }
  }

  const stored: StoredMeasurementRecord = {
    id: `meas-${crypto.randomUUID().slice(0, 12)}`,
    deviceId,
    measurementId,
    ownerUid: device.ownerUid,
    measuredAt: new Date(measuredMs).toISOString(),
    receivedAt: nowIso,
    measurementType: normType,
    rawValue: payload.value,
    unit: effectivePayloadUnit,
    calibrationStatus: effectiveCalibrationStatus,
    calibrationReference: effectiveCalibrationRef,
    validationStatus,
    qualityFlags: Array.from(qualityFlags),
    dataOrigin,
    sensorMetadata: payload.sensorMetadata ?? {},
    geographicReference: payload.geographicReference?.lat !== undefined && payload.geographicReference?.lng !== undefined
      ? {
          lat: Number(payload.geographicReference.lat),
          lng: Number(payload.geographicReference.lng),
          label: payload.geographicReference.label || device.location.label,
        }
      : {
          lat: device.location.lat,
          lng: device.location.lng,
          label: device.location.label,
        },
    validationNotes,
  };

  const createdAlerts: EnvironmentalAlertRecord[] = [];

  db.runTransaction(() => {
    db.insertMeasurement(stored);

    const nextOpStatus =
      device.mode === 'SIMULATED'
        ? 'SIMULATING'
        : device.protocol === 'MANUAL'
          ? 'MANUAL'
          : 'ONLINE';
    db.updateDeviceHealth(
      deviceId,
      nextOpStatus,
      effectiveCalibrationStatus,
      nowIso,
      validationStatus,
    );

    // 1. Calibration expired alert
    if (effectiveCalibrationStatus === 'EXPIRED') {
      const existingCalAlert = db
        .listAlerts({ deviceId })
        .find((a) => a.status !== 'RESOLVED' && a.conditionType === 'CALIBRATION_EXPIRED');
      if (!existingCalAlert) {
        const alert = buildAndSaveAlert(db, {
          deviceId,
          ownerUid: device.ownerUid,
          conditionType: 'CALIBRATION_EXPIRED',
          severity: 'WARNING',
          title: `Calibration expired on ${device.deviceName}`,
          summary: `Measurements from ${deviceId} are flagged SUSPECT until calibration is renewed.`,
          standardReference: 'ISO/IEC 17025 Instrument Calibration Interval',
          sourceMeasurementId: stored.id,
          nowIso,
        });
        createdAlerts.push(alert);
      }
    }

    // 2. Threshold exceedance alert (if valid or suspect numerical reading exceeds threshold)
    if (stored.rawValue !== null && validationStatus !== 'INVALID') {
      const highThresh = deviceSpec?.alertHighThreshold ?? stdSpec?.defaultHighAlert;
      const lowThresh = deviceSpec?.alertLowThreshold ?? stdSpec?.defaultLowAlert;
      const stdRef =
        deviceSpec?.standardReference ?? stdSpec?.standardReference ?? 'Configured Station Threshold';

      if (typeof highThresh === 'number' && stored.rawValue > highThresh) {
        const severity: AlertSeverity = stored.rawValue > highThresh * 1.5 ? 'HIGH' : 'WARNING';
        createdAlerts.push(
          buildAndSaveAlert(db, {
            deviceId,
            ownerUid: device.ownerUid,
            conditionType: 'THRESHOLD_EXCEEDANCE',
            severity,
            title: `${normType.toUpperCase()} threshold exceeded on ${device.deviceName}`,
            summary: `Observed ${stored.rawValue} ${stored.unit} exceeds threshold (> ${highThresh} ${stored.unit}). Advisory monitoring alert — not an official emergency notice.`,
            standardReference: stdRef,
            sourceMeasurementId: stored.id,
            nowIso,
          }),
        );
      } else if (typeof lowThresh === 'number' && stored.rawValue < lowThresh) {
        createdAlerts.push(
          buildAndSaveAlert(db, {
            deviceId,
            ownerUid: device.ownerUid,
            conditionType: 'THRESHOLD_EXCEEDANCE',
            severity: 'WARNING',
            title: `${normType.toUpperCase()} below minimum threshold on ${device.deviceName}`,
            summary: `Observed ${stored.rawValue} ${stored.unit} is below configured minimum (< ${lowThresh} ${stored.unit}). Advisory monitoring alert — not an official emergency notice.`,
            standardReference: stdRef,
            sourceMeasurementId: stored.id,
            nowIso,
          }),
        );
      }
    }

    // 3. Sudden step change alert
    if (suddenChangeDetected) {
      createdAlerts.push(
        buildAndSaveAlert(db, {
          deviceId,
          ownerUid: device.ownerUid,
          conditionType: 'SUDDEN_CHANGE',
          severity: 'WARNING',
          title: `Sudden ${normType} shift on ${device.deviceName}`,
          summary: validationNotes.join(' '),
          standardReference: 'QA/QC Step-Change Heuristic (> 75% delta)',
          sourceMeasurementId: stored.id,
          nowIso,
        }),
      );
    }

    // 4. Repeated abnormal readings (3+ consecutive INVALID/SUSPECT/UNAVAILABLE)
    if (validationStatus === 'INVALID' || validationStatus === 'UNAVAILABLE') {
      const recent3 = db.listMeasurements({ deviceId, limit: 3 });
      if (
        recent3.length >= 3 &&
        recent3.every((m) => m.validationStatus === 'INVALID' || m.validationStatus === 'UNAVAILABLE')
      ) {
        const existingQualityAlert = db
          .listAlerts({ deviceId })
          .find((a) => a.status !== 'RESOLVED' && a.conditionType === 'REPEATED_ABNORMAL');
        if (!existingQualityAlert) {
          createdAlerts.push(
            buildAndSaveAlert(db, {
              deviceId,
              ownerUid: device.ownerUid,
              conditionType: 'REPEATED_ABNORMAL',
              severity: 'HIGH',
              title: `Repeated abnormal/missing readings from ${device.deviceName}`,
              summary: 'Three consecutive readings failed QA/QC bounds or arrived as null.',
              standardReference: 'QA/QC Sensor Health Policy',
              sourceMeasurementId: stored.id,
              nowIso,
            }),
          );
        }
      }
    }
  });

  // Evaluate AI Environmental Anomaly Detection & Early Warning Engine (F02)
  try {
    const anomalyRepo = new AnomalyRepository(db);
    const anomalyEngine = new AnomalyDetectionEngine(db, anomalyRepo);
    const outcome = anomalyEngine.evaluateIncomingMeasurement(stored, nowIso);
    if (outcome.createdAlert) {
      createdAlerts.push(outcome.createdAlert);
    }
  } catch (err) {
    console.error('Anomaly evaluation error during ingest:', err);
  }

  return {
    ok: true,
    deduplicated: false,
    measurement: stored,
    createdAlerts,
  };
}

function buildAndSaveAlert(
  db: BackendDatabase,
  params: {
    deviceId: string;
    ownerUid: string;
    conditionType: AlertConditionType;
    severity: AlertSeverity;
    title: string;
    summary: string;
    standardReference: string;
    sourceMeasurementId: string | null;
    nowIso: string;
  },
): EnvironmentalAlertRecord {
  const alert: EnvironmentalAlertRecord = {
    id: `alert-${crypto.randomUUID().slice(0, 10)}`,
    deviceId: params.deviceId,
    ownerUid: params.ownerUid,
    conditionType: params.conditionType,
    severity: params.severity,
    status: 'OPEN',
    title: params.title,
    summary: params.summary,
    standardReference: params.standardReference,
    sourceMeasurementId: params.sourceMeasurementId,
    createdAt: params.nowIso,
    updatedAt: params.nowIso,
  };
  db.saveAlert(alert);

  db.addNotification({
    id: `notif-${crypto.randomUUID().slice(0, 10)}`,
    recipientUid: params.ownerUid,
    type: 'alert',
    title: alert.title,
    summary: alert.summary,
    link: `/app/monitoring/sensors/${params.deviceId}`,
    createdAt: params.nowIso,
    readAt: null,
  });

  return alert;
}

export function registerCalibrationRecord(
  db: BackendDatabase,
  input: CalibrationRecordInput,
  actorUid: string,
  actorDisplay: string,
  nowIso = new Date().toISOString(),
): { ok: boolean; error?: string; record?: CalibrationRecord; calibrationStatus?: CalibrationStatus } {
  const device = db.getDevice(input.deviceId);
  if (!device) {
    return { ok: false, error: `Device "${input.deviceId}" not found.` };
  }

  const calDateMs = Date.parse(input.calibrationDate);
  if (Number.isNaN(calDateMs)) {
    return { ok: false, error: 'calibrationDate must be a valid ISO timestamp.' };
  }
  if (input.validUntil) {
    const validMs = Date.parse(input.validUntil);
    if (Number.isNaN(validMs) || validMs < calDateMs) {
      return { ok: false, error: 'validUntil must be on or after calibrationDate.' };
    }
  }

  const rec: CalibrationRecord = {
    ...input,
    id: `cal-${crypto.randomUUID().slice(0, 10)}`,
    ownerUid: actorUid,
    createdAt: nowIso,
  };

  let nextCalStatus: CalibrationStatus = 'VALIDATED';
  if (input.result === 'FAILED') {
    nextCalStatus = 'UNCALIBRATED';
  } else if (input.result === 'UNVERIFIED') {
    nextCalStatus = 'PENDING_VALIDATION';
  } else if (input.validUntil && Date.parse(input.validUntil) < Date.parse(nowIso)) {
    nextCalStatus = 'EXPIRED';
  }

  db.runTransaction(() => {
    db.saveCalibrationRecord(rec);
    const updatedDevice: EnvironmentalDeviceRecord = {
      ...device,
      calibrationStatus: nextCalStatus,
      activeCalibrationId: rec.id,
      updatedAt: nowIso,
    };
    db.saveDevice(updatedDevice);
    db.appendAuditEvent({
      id: `aud-${crypto.randomUUID().slice(0, 10)}`,
      actorUid,
      actorDisplay,
      action: 'CALIBRATION_RECORDED',
      targetType: 'device',
      targetId: device.deviceId,
      reason: `Calibration result ${input.result} using ${input.method} (${input.referenceStandard}).`,
      metadata: { calibrationId: rec.id, nextCalStatus },
      createdAt: nowIso,
    });
  });

  return { ok: true, record: rec, calibrationStatus: nextCalStatus };
}

export function checkDeviceCommunicationWatchdog(
  db: BackendDatabase,
  nowMs = Date.now(),
): EnvironmentalAlertRecord[] {
  const created: EnvironmentalAlertRecord[] = [];
  const nowIso = new Date(nowMs).toISOString();
  const devices = db.listDevices();

  for (const device of devices) {
    if (device.mode === 'SIMULATED' || device.protocol === 'MANUAL' || device.operationalStatus === 'DISABLED') continue;
    if (!device.lastCommunicationAt) continue;

    const lastMs = Date.parse(device.lastCommunicationAt);
    if (Number.isNaN(lastMs)) continue;
    const elapsedSec = (nowMs - lastMs) / 1000;
    const expectedSec = Math.max(60, device.expectedIntervalS || 300);
    const delayMult = Math.max(1.2, device.delayedMultiplier ?? 2);
    const offlineMult = Math.max(delayMult + 0.5, device.offlineMultiplier ?? 5);

    if (elapsedSec > expectedSec * offlineMult && device.operationalStatus !== 'OFFLINE') {
      db.updateDeviceHealth(
        device.deviceId,
        'OFFLINE',
        device.calibrationStatus,
        device.lastCommunicationAt,
        device.dataQualityStatus,
      );
      const existingComm = db
        .listAlerts({ deviceId: device.deviceId })
        .find((a) => a.status !== 'RESOLVED' && a.conditionType === 'COMM_FAILURE');
      if (!existingComm) {
        created.push(
          buildAndSaveAlert(db, {
            deviceId: device.deviceId,
            ownerUid: device.ownerUid,
            conditionType: 'COMM_FAILURE',
            severity: 'HIGH',
            title: `Device communication offline: ${device.deviceName}`,
            summary: `No message for ${Math.round(elapsedSec / 60)} minutes. Expected every ${Math.round(expectedSec / 60)} min.`,
            standardReference: `Telemetry Heartbeat Watchdog (${offlineMult}x expected interval)`,
            sourceMeasurementId: null,
            nowIso,
          }),
        );
      }
    } else if (elapsedSec > expectedSec * delayMult && device.operationalStatus === 'ONLINE') {
      db.updateDeviceHealth(
        device.deviceId,
        'DELAYED',
        device.calibrationStatus,
        device.lastCommunicationAt,
        device.dataQualityStatus,
      );
    }
  }

  return created;
}
