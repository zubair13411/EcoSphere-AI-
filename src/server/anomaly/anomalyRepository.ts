import crypto from 'node:crypto';
import type { BackendDatabase } from '../db';
import type {
  AnomalyAnalysisRunRecord,
  AnomalyEventRecord,
  AnomalyFeedbackRecord,
  AnomalyModelProfile,
  AnomalyReviewPriority,
  AnomalyType,
  AnomalyEventStatus,
  AnomalyInterpretationStatus,
  ModelBaselineStatus,
} from './anomalyTypes';

export class AnomalyRepository {
  private db: BackendDatabase;

  constructor(db: BackendDatabase) {
    this.db = db;
    this.initAnomalySchema();
  }

  private initAnomalySchema(): void {
    const rawDb = this.db.db;
    rawDb.exec(`
      CREATE TABLE IF NOT EXISTS anomaly_model_profiles (
        id TEXT PRIMARY KEY,
        device_id TEXT NOT NULL,
        measurement_type TEXT NOT NULL,
        unit TEXT NOT NULL DEFAULT '',
        baseline_status TEXT NOT NULL DEFAULT 'NOT_INITIALIZED',
        baseline_median REAL NOT NULL DEFAULT 0,
        baseline_mad REAL NOT NULL DEFAULT 0,
        baseline_sample_count INTEGER NOT NULL DEFAULT 0,
        baseline_window_start TEXT NOT NULL DEFAULT '',
        baseline_window_end TEXT NOT NULL DEFAULT '',
        model_version TEXT NOT NULL DEFAULT '1.0.0',
        last_analysis_at TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        UNIQUE(device_id, measurement_type)
      );

      CREATE TABLE IF NOT EXISTS anomaly_analysis_runs (
        id TEXT PRIMARY KEY,
        requested_by_uid TEXT NOT NULL,
        device_id TEXT NOT NULL,
        measurement_type TEXT NOT NULL,
        analysis_mode TEXT NOT NULL,
        algorithms_json TEXT NOT NULL,
        parameters_json TEXT NOT NULL,
        input_sample_count INTEGER NOT NULL,
        eligible_sample_count INTEGER NOT NULL,
        excluded_sample_count INTEGER NOT NULL,
        baseline_status TEXT NOT NULL,
        result_summary_json TEXT NOT NULL,
        model_version TEXT NOT NULL,
        execution_status TEXT NOT NULL,
        started_at TEXT NOT NULL,
        completed_at TEXT NOT NULL,
        error_code TEXT
      );

      CREATE TABLE IF NOT EXISTS environmental_anomaly_events (
        id TEXT PRIMARY KEY,
        event_fingerprint TEXT NOT NULL,
        device_id TEXT NOT NULL,
        owner_uid TEXT NOT NULL,
        source_measurement_id TEXT NOT NULL,
        measurement_type TEXT NOT NULL,
        unit TEXT NOT NULL,
        anomaly_type TEXT NOT NULL,
        detection_method TEXT NOT NULL,
        anomaly_score REAL NOT NULL,
        review_priority TEXT NOT NULL,
        interpretation_status TEXT NOT NULL DEFAULT 'CANDIDATE',
        event_status TEXT NOT NULL DEFAULT 'OPEN',
        observed_value REAL NOT NULL,
        baseline_value REAL NOT NULL,
        deviation REAL NOT NULL,
        baseline_sample_count INTEGER NOT NULL,
        window_start TEXT NOT NULL,
        window_end TEXT NOT NULL,
        first_detected_at TEXT NOT NULL,
        last_detected_at TEXT NOT NULL,
        linked_alert_id TEXT,
        explanation TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_anomaly_fingerprint ON environmental_anomaly_events(event_fingerprint, event_status);
      CREATE INDEX IF NOT EXISTS idx_anomaly_device ON environmental_anomaly_events(device_id, measurement_type);
      CREATE INDEX IF NOT EXISTS idx_anomaly_priority ON environmental_anomaly_events(review_priority, event_status);

      CREATE TABLE IF NOT EXISTS anomaly_feedback (
        id TEXT PRIMARY KEY,
        event_id TEXT NOT NULL,
        actor_uid TEXT NOT NULL,
        actor_display TEXT NOT NULL,
        decision TEXT NOT NULL,
        explanation TEXT NOT NULL,
        supporting_measurement_ids_json TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
    `);
  }

  public computeEventFingerprint(deviceId: string, measurementType: string, anomalyType: AnomalyType): string {
    return crypto
      .createHash('sha256')
      .update(`${deviceId}:${measurementType}:${anomalyType}`)
      .digest('hex')
      .slice(0, 32);
  }

  public findActiveEventByFingerprint(fingerprint: string): AnomalyEventRecord | null {
    const row = this.db.db
      .prepare(
        `SELECT payload_json FROM environmental_anomaly_events
         WHERE event_fingerprint = ? AND event_status = 'OPEN'
         ORDER BY last_detected_at DESC LIMIT 1`,
      )
      .get(fingerprint) as { payload_json: string } | undefined;

    return row ? (JSON.parse(row.payload_json) as AnomalyEventRecord) : null;
  }

  public saveOrUpdateAnomalyEvent(event: AnomalyEventRecord): { event: AnomalyEventRecord; isNew: boolean } {
    const existing = this.findActiveEventByFingerprint(event.eventFingerprint);

    if (existing) {
      // Update existing open event with latest detection time and data
      const updated: AnomalyEventRecord = {
        ...existing,
        lastDetectedAt: event.lastDetectedAt,
        observedValue: event.observedValue,
        deviation: event.deviation,
        anomalyScore: Math.max(existing.anomalyScore, event.anomalyScore),
        linkedAlertId: existing.linkedAlertId ?? event.linkedAlertId ?? null,
        explanation: event.explanation,
        updatedAt: event.updatedAt,
        technicalDetails: {
          ...existing.technicalDetails,
          ...event.technicalDetails,
          recurrenceCount: ((existing.technicalDetails?.recurrenceCount as number) || 1) + 1,
        },
      };

      this.db.db
        .prepare(
          `UPDATE environmental_anomaly_events
           SET last_detected_at = ?, observed_value = ?, deviation = ?, anomaly_score = ?,
               linked_alert_id = ?, explanation = ?, payload_json = ?, updated_at = ?
           WHERE id = ?`,
        )
        .run(
          updated.lastDetectedAt,
          updated.observedValue,
          updated.deviation,
          updated.anomalyScore,
          updated.linkedAlertId || null,
          updated.explanation,
          JSON.stringify(updated),
          updated.updatedAt,
          existing.id,
        );

      return { event: updated, isNew: false };
    }

    // Insert new event
    this.db.db
      .prepare(
        `INSERT INTO environmental_anomaly_events (
           id, event_fingerprint, device_id, owner_uid, source_measurement_id, measurement_type,
           unit, anomaly_type, detection_method, anomaly_score, review_priority, interpretation_status,
           event_status, observed_value, baseline_value, deviation, baseline_sample_count, window_start,
           window_end, first_detected_at, last_detected_at, linked_alert_id, explanation, payload_json,
           created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        event.id,
        event.eventFingerprint,
        event.deviceId,
        event.ownerUid,
        event.sourceMeasurementId,
        event.measurementType,
        event.unit,
        event.anomalyType,
        event.detectionMethod,
        event.anomalyScore,
        event.reviewPriority,
        event.interpretationStatus,
        event.eventStatus,
        event.observedValue,
        event.baselineValue,
        event.deviation,
        event.baselineSampleCount,
        event.windowStart,
        event.windowEnd,
        event.firstDetectedAt,
        event.lastDetectedAt,
        event.linkedAlertId || null,
        event.explanation,
        JSON.stringify(event),
        event.createdAt,
        event.updatedAt,
      );

    return { event, isNew: true };
  }

  public listAnomalyEvents(filters?: {
    deviceId?: string;
    measurementType?: string;
    anomalyType?: string;
    eventStatus?: AnomalyEventStatus;
    reviewPriority?: AnomalyReviewPriority;
    from?: string;
    to?: string;
    limit?: number;
  }): AnomalyEventRecord[] {
    const clauses: string[] = [];
    const args: Array<string | number> = [];

    if (filters?.deviceId) {
      clauses.push('device_id = ?');
      args.push(filters.deviceId);
    }
    if (filters?.measurementType) {
      clauses.push('measurement_type = ?');
      args.push(filters.measurementType);
    }
    if (filters?.anomalyType) {
      clauses.push('anomaly_type = ?');
      args.push(filters.anomalyType);
    }
    if (filters?.eventStatus) {
      clauses.push('event_status = ?');
      args.push(filters.eventStatus);
    }
    if (filters?.reviewPriority) {
      clauses.push('review_priority = ?');
      args.push(filters.reviewPriority);
    }
    if (filters?.from) {
      clauses.push('last_detected_at >= ?');
      args.push(filters.from);
    }
    if (filters?.to) {
      clauses.push('last_detected_at <= ?');
      args.push(filters.to);
    }

    const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    const limit = Math.min(500, Math.max(1, filters?.limit ?? 100));

    const rows = this.db.db
      .prepare(
        `SELECT payload_json FROM environmental_anomaly_events
         ${where}
         ORDER BY last_detected_at DESC LIMIT ?`,
      )
      .all(...args, limit) as Array<{ payload_json: string }>;

    return rows.map((r) => JSON.parse(r.payload_json) as AnomalyEventRecord);
  }

  public getAnomalyEventById(id: string): AnomalyEventRecord | null {
    const row = this.db.db
      .prepare('SELECT payload_json FROM environmental_anomaly_events WHERE id = ?')
      .get(id) as { payload_json: string } | undefined;
    return row ? (JSON.parse(row.payload_json) as AnomalyEventRecord) : null;
  }

  public updateEventStatus(
    id: string,
    status: AnomalyEventStatus,
    nowIso = new Date().toISOString(),
  ): AnomalyEventRecord | null {
    const event = this.getAnomalyEventById(id);
    if (!event) return null;

    const updated: AnomalyEventRecord = {
      ...event,
      eventStatus: status,
      updatedAt: nowIso,
    };

    this.db.db
      .prepare('UPDATE environmental_anomaly_events SET event_status = ?, payload_json = ?, updated_at = ? WHERE id = ?')
      .run(status, JSON.stringify(updated), nowIso, id);

    return updated;
  }

  public linkAlert(id: string, alertId: string, nowIso = new Date().toISOString()): AnomalyEventRecord | null {
    const event = this.getAnomalyEventById(id);
    if (!event) return null;

    const updated: AnomalyEventRecord = {
      ...event,
      linkedAlertId: alertId,
      updatedAt: nowIso,
    };

    this.db.db
      .prepare('UPDATE environmental_anomaly_events SET linked_alert_id = ?, payload_json = ?, updated_at = ? WHERE id = ?')
      .run(alertId, JSON.stringify(updated), nowIso, id);

    return updated;
  }

  public recordFeedback(feedback: AnomalyFeedbackRecord): void {
    const event = this.getAnomalyEventById(feedback.eventId);
    if (!event) return;

    this.db.runTransaction(() => {
      this.db.db
        .prepare(
          `INSERT INTO anomaly_feedback (
             id, event_id, actor_uid, actor_display, decision, explanation, supporting_measurement_ids_json, created_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          feedback.id,
          feedback.eventId,
          feedback.actorUid,
          feedback.actorDisplay,
          feedback.decision,
          feedback.explanation,
          JSON.stringify(feedback.supportingMeasurementIds),
          feedback.createdAt,
        );

      const updatedEvent: AnomalyEventRecord = {
        ...event,
        interpretationStatus: feedback.decision,
        eventStatus: feedback.decision === 'RESOLVED' ? 'RESOLVED' : event.eventStatus,
        updatedAt: feedback.createdAt,
        technicalDetails: {
          ...event.technicalDetails,
          lastFeedbackDecision: feedback.decision,
          lastFeedbackBy: feedback.actorDisplay,
          lastFeedbackAt: feedback.createdAt,
        },
      };

      this.db.db
        .prepare(
          `UPDATE environmental_anomaly_events
           SET interpretation_status = ?, event_status = ?, payload_json = ?, updated_at = ?
           WHERE id = ?`,
        )
        .run(
          updatedEvent.interpretationStatus,
          updatedEvent.eventStatus,
          JSON.stringify(updatedEvent),
          feedback.createdAt,
          event.id,
        );
    });
  }

  public listFeedbackForEvent(eventId: string): AnomalyFeedbackRecord[] {
    const rows = this.db.db
      .prepare('SELECT * FROM anomaly_feedback WHERE event_id = ? ORDER BY created_at ASC')
      .all(eventId) as any[];
    return rows.map((r) => ({
      id: r.id,
      eventId: r.event_id,
      actorUid: r.actor_uid,
      actorDisplay: r.actor_display,
      decision: r.decision,
      explanation: r.explanation,
      supportingMeasurementIds: JSON.parse(r.supporting_measurement_ids_json || '[]'),
      createdAt: r.created_at,
    }));
  }

  public saveProfile(profile: AnomalyModelProfile): void {
    this.db.db
      .prepare(
        `INSERT OR REPLACE INTO anomaly_model_profiles (
           id, device_id, measurement_type, unit, baseline_status, baseline_median, baseline_mad,
           baseline_sample_count, baseline_window_start, baseline_window_end, model_version,
           last_analysis_at, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        profile.id,
        profile.deviceId,
        profile.measurementType,
        profile.unit,
        profile.baselineStatus,
        profile.baselineMedian,
        profile.baselineMad,
        profile.baselineSampleCount,
        profile.baselineWindowStart,
        profile.baselineWindowEnd,
        profile.modelVersion,
        profile.lastAnalysisAt,
        profile.createdAt,
        profile.updatedAt,
      );
  }

  public getProfile(deviceId: string, measurementType: string): AnomalyModelProfile | null {
    const row = this.db.db
      .prepare('SELECT * FROM anomaly_model_profiles WHERE device_id = ? AND measurement_type = ?')
      .get(deviceId, measurementType) as any;

    if (!row) return null;
    return {
      id: row.id,
      deviceId: row.device_id,
      measurementType: row.measurement_type,
      unit: row.unit,
      baselineStatus: row.baseline_status as ModelBaselineStatus,
      baselineMedian: row.baseline_median,
      baselineMad: row.baseline_mad,
      baselineSampleCount: row.baseline_sample_count,
      baselineWindowStart: row.baseline_window_start,
      baselineWindowEnd: row.baseline_window_end,
      modelVersion: row.model_version,
      lastAnalysisAt: row.last_analysis_at,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  public listProfiles(): AnomalyModelProfile[] {
    const rows = this.db.db.prepare('SELECT * FROM anomaly_model_profiles ORDER BY updated_at DESC').all() as any[];
    return rows.map((row) => ({
      id: row.id,
      deviceId: row.device_id,
      measurementType: row.measurement_type,
      unit: row.unit,
      baselineStatus: row.baseline_status as ModelBaselineStatus,
      baselineMedian: row.baseline_median,
      baselineMad: row.baseline_mad,
      baselineSampleCount: row.baseline_sample_count,
      baselineWindowStart: row.baseline_window_start,
      baselineWindowEnd: row.baseline_window_end,
      modelVersion: row.model_version,
      lastAnalysisAt: row.last_analysis_at,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    }));
  }

  public recordAnalysisRun(run: AnomalyAnalysisRunRecord): void {
    this.db.db
      .prepare(
        `INSERT INTO anomaly_analysis_runs (
           id, requested_by_uid, device_id, measurement_type, analysis_mode, algorithms_json,
           parameters_json, input_sample_count, eligible_sample_count, excluded_sample_count,
           baseline_status, result_summary_json, model_version, execution_status, started_at,
           completed_at, error_code
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        run.id,
        run.requestedByUid,
        run.deviceId,
        run.measurementType,
        run.analysisMode,
        run.algorithmsJson,
        run.parametersJson,
        run.inputSampleCount,
        run.eligibleSampleCount,
        run.excludedSampleCount,
        run.baselineStatus,
        run.resultSummaryJson,
        run.modelVersion,
        run.executionStatus,
        run.startedAt,
        run.completedAt,
        run.errorCode || null,
      );
  }

  public listAnalysisRuns(limit = 20): AnomalyAnalysisRunRecord[] {
    const rows = this.db.db
      .prepare('SELECT * FROM anomaly_analysis_runs ORDER BY completed_at DESC LIMIT ?')
      .all(limit) as any[];

    return rows.map((r) => ({
      id: r.id,
      requestedByUid: r.requested_by_uid,
      deviceId: r.device_id,
      measurementType: r.measurement_type,
      analysisMode: r.analysis_mode,
      algorithmsJson: r.algorithms_json,
      parametersJson: r.parameters_json,
      inputSampleCount: r.input_sample_count,
      eligibleSampleCount: r.eligible_sample_count,
      excludedSampleCount: r.excluded_sample_count,
      baselineStatus: r.baseline_status,
      resultSummaryJson: r.result_summary_json,
      modelVersion: r.model_version,
      executionStatus: r.execution_status,
      startedAt: r.started_at,
      completedAt: r.completed_at,
      errorCode: r.error_code,
    }));
  }

  public getExecutiveSummary(): {
    activeAnomaliesCount: number;
    highPriorityCount: number;
    sensorIssuesCount: number;
    readyBaselinesCount: number;
    insufficientDataCount: number;
    lastAnalysisTimestamp: string | null;
  } {
    const active = (this.db.db
      .prepare(`SELECT count(*) as count FROM environmental_anomaly_events WHERE event_status = 'OPEN'`)
      .get() as any)?.count || 0;

    const high = (this.db.db
      .prepare(
        `SELECT count(*) as count FROM environmental_anomaly_events WHERE event_status = 'OPEN' AND review_priority = 'HIGH'`,
      )
      .get() as any)?.count || 0;

    const sensorIssues = (this.db.db
      .prepare(
        `SELECT count(*) as count FROM environmental_anomaly_events
         WHERE event_status = 'OPEN' AND anomaly_type IN ('SENSOR_STUCK', 'SENSOR_DRIFT', 'SENSOR_SPIKE', 'SENSOR_NOISE')`,
      )
      .get() as any)?.count || 0;

    const readyBaselines = (this.db.db
      .prepare(`SELECT count(*) as count FROM anomaly_model_profiles WHERE baseline_status = 'READY'`)
      .get() as any)?.count || 0;

    const insufficientData = (this.db.db
      .prepare(
        `SELECT count(*) as count FROM anomaly_model_profiles WHERE baseline_status IN ('INSUFFICIENT_DATA', 'COLLECTING_HISTORY')`,
      )
      .get() as any)?.count || 0;

    const lastRun = (this.db.db
      .prepare(`SELECT completed_at FROM anomaly_analysis_runs ORDER BY completed_at DESC LIMIT 1`)
      .get() as any)?.completed_at || null;

    return {
      activeAnomaliesCount: active,
      highPriorityCount: high,
      sensorIssuesCount: sensorIssues,
      readyBaselinesCount: readyBaselines,
      insufficientDataCount: insufficientData,
      lastAnalysisTimestamp: lastRun,
    };
  }
}
