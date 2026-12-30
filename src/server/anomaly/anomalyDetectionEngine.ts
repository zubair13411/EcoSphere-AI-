import crypto from 'node:crypto';
import type { BackendDatabase } from '../db';
import type { StoredMeasurementRecord, EnvironmentalAlertRecord, AlertSeverity } from '../types';
import type {
  AnomalyEventRecord,
  AnomalyReviewPriority,
  AnomalyType,
  AnomalyDetectionMethod,
  ModelBaselineStatus,
} from './anomalyTypes';
import { calculateRobustStats, calculateModifiedZScore } from './robustStatistics';
import { evaluateEwmaSeries } from './ewmaDetector';
import { evaluateCusumSeries } from './cusumDetector';
import { evaluateSensorHealth } from './sensorHealthEngine';
import { IsolationForestModel, extractAnomalyFeatures } from './isolationForest';
import { AnomalyRepository } from './anomalyRepository';

export interface EvaluationOutcome {
  hasAnomaly: boolean;
  event?: AnomalyEventRecord;
  isNewEvent?: boolean;
  createdAlert?: EnvironmentalAlertRecord;
  diagnostics: string[];
}

export class AnomalyDetectionEngine {
  private db: BackendDatabase;
  private repo: AnomalyRepository;

  constructor(db: BackendDatabase, repo: AnomalyRepository) {
    this.db = db;
    this.repo = repo;
  }

  public evaluateIncomingMeasurement(
    measurement: StoredMeasurementRecord,
    nowIso = new Date().toISOString(),
  ): EvaluationOutcome {
    const diagnostics: string[] = [];

    // 1. Data Eligibility Gating
    if (measurement.rawValue === null || typeof measurement.rawValue !== 'number' || Number.isNaN(measurement.rawValue)) {
      return {
        hasAnomaly: false,
        diagnostics: ['Measurement value is null or non-numeric; skipped numerical anomaly analysis'],
      };
    }

    if (measurement.validationStatus === 'INVALID') {
      return {
        hasAnomaly: false,
        diagnostics: ['Measurement failed QA/QC physical bounds (INVALID); excluded from baseline and anomaly scoring'],
      };
    }

    // 2. Fetch historical observations for this specific device and parameter
    const historicalRecords = this.db.listMeasurements({
      deviceId: measurement.deviceId,
      measurementType: measurement.measurementType,
      limit: 120,
    });

    // Exclude current measurement if already present and filter eligible baseline readings
    const eligibleHistory = historicalRecords
      .filter((m) => m.id !== measurement.id && m.rawValue !== null && m.validationStatus === 'VALIDATED')
      .map((m) => m.rawValue as number)
      .reverse(); // Chronological order

    const sampleCount = eligibleHistory.length;

    // Baseline readiness check: minimum 15 eligible observations required
    if (sampleCount < 15) {
      this.repo.saveProfile({
        id: `profile-${measurement.deviceId}-${measurement.measurementType}`,
        deviceId: measurement.deviceId,
        measurementType: measurement.measurementType,
        unit: measurement.unit,
        baselineStatus: sampleCount < 5 ? 'COLLECTING_HISTORY' : 'INSUFFICIENT_DATA',
        baselineMedian: sampleCount > 0 ? eligibleHistory[eligibleHistory.length - 1] : measurement.rawValue,
        baselineMad: 0,
        baselineSampleCount: sampleCount,
        baselineWindowStart: historicalRecords[historicalRecords.length - 1]?.measuredAt || measurement.measuredAt,
        baselineWindowEnd: historicalRecords[0]?.measuredAt || measurement.measuredAt,
        modelVersion: '1.0.0',
        lastAnalysisAt: nowIso,
        createdAt: nowIso,
        updatedAt: nowIso,
      });

      return {
        hasAnomaly: false,
        diagnostics: [`Insufficient baseline observations (${sampleCount} available, 15 minimum required)`],
      };
    }

    const currentVal = measurement.rawValue;

    // 3. Compute Robust Statistical Baseline (Median & MAD)
    const robustStats = calculateRobustStats(eligibleHistory);
    const zResult = calculateModifiedZScore(currentVal, robustStats);
    const absZ = Math.abs(zResult.modifiedZScore);

    // 4. Evaluate Sensor Health (Stuck, Spike, Drift, Noise)
    const health = evaluateSensorHealth(eligibleHistory, currentVal);

    // 5. Evaluate EWMA & CUSUM
    const ewmaResult = evaluateEwmaSeries(eligibleHistory, currentVal);
    const cusumResult = evaluateCusumSeries(eligibleHistory, currentVal);

    // 6. Evaluate Isolation Forest if sufficient samples exist (>= 30)
    let iForestAnomaly = false;
    let iForestScore = 0;
    if (eligibleHistory.length >= 30) {
      const trainingVectors: number[][] = [];
      const scale = robustStats.mad > 1e-4 ? robustStats.mad : robustStats.iqr > 1e-4 ? robustStats.iqr / 1.349 : 1.0;
      for (let i = 0; i < eligibleHistory.length; i++) {
        trainingVectors.push(extractAnomalyFeatures(eligibleHistory, i, robustStats.median, scale));
      }
      const model = new IsolationForestModel({
        nTrees: 60,
        subsampleSize: 64,
        minTrainingSamples: 25,
      });
      if (model.train(trainingVectors)) {
        const testVector = extractAnomalyFeatures([...eligibleHistory, currentVal], eligibleHistory.length, robustStats.median, scale);
        const scoreRes = model.score(testVector);
        iForestAnomaly = scoreRes.isAnomaly;
        iForestScore = scoreRes.anomalyScore;
      }
    }

    // 7. Update Model Profile
    this.repo.saveProfile({
      id: `profile-${measurement.deviceId}-${measurement.measurementType}`,
      deviceId: measurement.deviceId,
      measurementType: measurement.measurementType,
      unit: measurement.unit,
      baselineStatus: 'READY',
      baselineMedian: robustStats.median,
      baselineMad: robustStats.mad,
      baselineSampleCount: robustStats.sampleCount,
      baselineWindowStart: historicalRecords[historicalRecords.length - 1]?.measuredAt || measurement.measuredAt,
      baselineWindowEnd: measurement.measuredAt,
      modelVersion: '1.0.0',
      lastAnalysisAt: nowIso,
      createdAt: nowIso,
      updatedAt: nowIso,
    });

    // 8. Classification & Anomaly Decision Logic
    let detectedType: AnomalyType | null = null;
    let primaryMethod: AnomalyDetectionMethod = 'ROBUST_MAD';
    let reviewPriority: AnomalyReviewPriority = 'LOW';
    let explanation = '';

    if (health.isStuck) {
      detectedType = 'SENSOR_STUCK';
      primaryMethod = 'SENSOR_HEALTH';
      reviewPriority = 'MODERATE';
      explanation = `Sensor appears stuck at ${currentVal} ${measurement.unit} across ${health.stuckConsecutiveCount} consecutive readings.`;
    } else if (health.isExcessiveNoise) {
      detectedType = 'SENSOR_NOISE';
      primaryMethod = 'SENSOR_HEALTH';
      reviewPriority = 'LOW';
      explanation = `Unusual high-frequency noise variance (${health.noiseRatio}x baseline variability).`;
    } else if (health.isSpike && absZ >= 3.5) {
      detectedType = 'SENSOR_SPIKE';
      primaryMethod = 'SENSOR_HEALTH';
      reviewPriority = 'LOW';
      explanation = `Isolated reading spike of ${currentVal} ${measurement.unit} deviating from local baseline (${robustStats.median.toFixed(2)}).`;
    } else if (health.isDrift) {
      detectedType = 'SENSOR_DRIFT';
      primaryMethod = 'SENSOR_HEALTH';
      reviewPriority = 'MODERATE';
      explanation = `Persistent sensor drift detected in ${health.driftDirection.toLowerCase()} direction (magnitude ${health.driftMagnitude.toFixed(2)} ${measurement.unit}).`;
    } else if (cusumResult.isShiftDetected) {
      detectedType = 'COLLECTIVE_SHIFT';
      primaryMethod = 'CUSUM';
      reviewPriority = 'MODERATE';
      explanation = `Cumulative statistical shift (${cusumResult.shiftDirection.toLowerCase()}) over ${cusumResult.shiftObservationsCount} readings.`;
    } else if (absZ >= 3.5 || (absZ >= 3.0 && (ewmaResult.isAnomaly || iForestAnomaly))) {
      detectedType = 'ENVIRONMENTAL_SIGNAL_ANOMALY';
      primaryMethod = absZ >= 3.5 ? 'ROBUST_MAD' : ewmaResult.isAnomaly ? 'EWMA' : 'ISOLATION_FOREST';
      reviewPriority = absZ >= 5.0 || (ewmaResult.isAnomaly && iForestAnomaly) ? 'HIGH' : 'MODERATE';
      explanation = `Candidate environmental anomaly: observed ${currentVal} ${measurement.unit} deviates from historical median (${robustStats.median.toFixed(2)} ${measurement.unit}) with modified Z-score of ${zResult.modifiedZScore.toFixed(2)}.`;
    }

    if (!detectedType) {
      return {
        hasAnomaly: false,
        diagnostics: [`Measurement ${currentVal} ${measurement.unit} within normal baseline limits (modified Z-score ${zResult.modifiedZScore.toFixed(2)})`],
      };
    }

    // 9. Construct Event & Fingerprint for Deduplication
    const fingerprint = this.repo.computeEventFingerprint(measurement.deviceId, measurement.measurementType, detectedType);
    const eventId = `anomaly-${crypto.randomUUID().slice(0, 12)}`;

    const eventRecord: AnomalyEventRecord = {
      id: eventId,
      eventFingerprint: fingerprint,
      deviceId: measurement.deviceId,
      ownerUid: measurement.ownerUid,
      sourceMeasurementId: measurement.id,
      measurementType: measurement.measurementType,
      unit: measurement.unit,
      anomalyType: detectedType,
      detectionMethod: primaryMethod,
      anomalyScore: Number(Math.max(absZ / 5, iForestScore).toFixed(4)),
      reviewPriority,
      interpretationStatus: 'CANDIDATE',
      eventStatus: 'OPEN',
      observedValue: currentVal,
      baselineValue: robustStats.median,
      deviation: currentVal - robustStats.median,
      baselineSampleCount: robustStats.sampleCount,
      windowStart: historicalRecords[historicalRecords.length - 1]?.measuredAt || measurement.measuredAt,
      windowEnd: measurement.measuredAt,
      firstDetectedAt: nowIso,
      lastDetectedAt: nowIso,
      linkedAlertId: null,
      explanation,
      technicalDetails: {
        modifiedZScore: Number(zResult.modifiedZScore.toFixed(3)),
        baselineMedian: robustStats.median,
        baselineMad: robustStats.mad,
        baselineIqr: robustStats.iqr,
        ewmaShift: ewmaResult.isAnomaly,
        cusumShift: cusumResult.isShiftDetected,
        isolationForestScore: iForestScore,
        sensorHealth: health,
      },
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    const { event, isNew } = this.repo.saveOrUpdateAnomalyEvent(eventRecord);
    let createdAlert: EnvironmentalAlertRecord | undefined;

    // 10. If this is a newly opened anomaly event, generate deduplicated Alert & Notification
    if (isNew) {
      const alertId = `alert-anom-${crypto.randomUUID().slice(0, 10)}`;
      const alertSeverity: AlertSeverity = reviewPriority === 'HIGH' ? 'HIGH' : 'WARNING';
      const device = this.db.getDevice(measurement.deviceId);

      const alertRecord: EnvironmentalAlertRecord = {
        id: alertId,
        deviceId: measurement.deviceId,
        ownerUid: measurement.ownerUid,
        status: 'OPEN',
        severity: alertSeverity,
        conditionType: 'ANOMALY_DETECTED',
        sourceMeasurementId: measurement.id,
        title: `Anomaly Detected: ${measurement.measurementType.toUpperCase()} on ${device?.deviceName || measurement.deviceId}`,
        summary: `${explanation} Review priority: ${reviewPriority}.`,
        standardReference: `Robust Statistical Anomaly Engine (${primaryMethod})`,
        createdAt: nowIso,
        updatedAt: nowIso,
      };

      this.db.saveAlert(alertRecord);
      this.db.addNotification({
        id: `notif-${crypto.randomUUID().slice(0, 10)}`,
        recipientUid: measurement.ownerUid,
        type: 'alert',
        title: `Candidate Anomaly: ${measurement.measurementType}`,
        summary: explanation,
        link: `/app/intelligence/anomalies?eventId=${event.id}`,
        createdAt: nowIso,
        readAt: null,
      });

      createdAlert = alertRecord;
      event.linkedAlertId = alertId;
      this.repo.linkAlert(event.id, alertId);
    }

    return {
      hasAnomaly: true,
      event,
      isNewEvent: isNew,
      createdAlert,
      diagnostics: [explanation],
    };
  }
}
