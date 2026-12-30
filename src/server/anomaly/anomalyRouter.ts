import crypto from 'node:crypto';
import type { Request, Response, Router } from 'express';
import { Router as createRouter } from 'express';
import type { BackendDatabase } from '../db';
import { AnomalyRepository } from './anomalyRepository';
import { AnomalyDetectionEngine } from './anomalyDetectionEngine';
import { calculateRobustStats } from './robustStatistics';
import type {
  AnomalyAnalysisRunRecord,
  AnomalyEventStatus,
  AnomalyFeedbackRecord,
  AnomalyInterpretationStatus,
  AnomalyReviewPriority,
} from './anomalyTypes';

export function createAnomalyApiRouter(db: BackendDatabase, authMiddleware: any): Router {
  const router = createRouter();
  const repo = new AnomalyRepository(db);
  const engine = new AnomalyDetectionEngine(db, repo);

  // 1. Engine Status & Discovery
  router.get('/status', (_req: Request, res: Response) => {
    try {
      const summary = repo.getExecutiveSummary();
      res.json({
        ok: true,
        service: 'ecosphere-anomaly-detection-engine',
        feature: 'F02_AI_ANOMALY_DETECTION',
        version: '1.0.0',
        operationalStatus: 'ACTIVE',
        executionEnvironment: 'IN_PROCESS_TYPESCRIPT',
        externalAiDependencies: 'NONE (100% Deterministic & Unsupervised In-Process)',
        minBaselineSamplesRequired: 15,
        idealBaselineSamples: 30,
        supportedAlgorithms: [
          {
            id: 'ROBUST_MAD',
            name: 'Median Absolute Deviation (MAD) & Modified Z-Score',
            purpose: 'Robust non-parametric outlier scoring resistant to extreme pollution spikes',
            minSamples: 15,
          },
          {
            id: 'EWMA',
            name: 'Exponentially Weighted Moving Average',
            purpose: 'Gradual trend and sudden deviation detection with time-varying control limits',
            minSamples: 15,
          },
          {
            id: 'CUSUM',
            name: 'Cumulative Sum Control Chart',
            purpose: 'Persistent small-to-moderate sustained mean shift identification',
            minSamples: 20,
          },
          {
            id: 'ISOLATION_FOREST',
            name: 'Unsupervised Isolation Forest',
            purpose: 'Multi-feature density isolation and structural anomaly scoring',
            minSamples: 30,
          },
          {
            id: 'MULTIVARIATE_ISOLATION_FOREST',
            name: 'Multivariate Aligned Isolation Forest',
            purpose: 'Cross-parameter co-anomaly discovery across physical atmospheric/water variables',
            minSamples: 30,
          },
          {
            id: 'SENSOR_HEALTH',
            name: 'Sensor Failure & Degradation Engine',
            purpose: 'Detects stuck sensors (>=8 identical), isolated spikes, monotonic drift, and excessive noise',
            minSamples: 8,
          },
        ],
        metrics: summary,
        timestamp: new Date().toISOString(),
      });
    } catch (err) {
      res.status(500).json({
        ok: false,
        error: { code: 'STATUS_ERROR', message: err instanceof Error ? err.message : String(err) },
      });
    }
  });

  // 2. Executive Summary
  router.get('/summary', (_req: Request, res: Response) => {
    try {
      const summary = repo.getExecutiveSummary();
      res.json({
        ok: true,
        summary,
      });
    } catch (err) {
      res.status(500).json({
        ok: false,
        error: { code: 'SUMMARY_ERROR', message: err instanceof Error ? err.message : String(err) },
      });
    }
  });

  // 3. Filterable Anomaly Events List
  router.get('/events', (req: Request, res: Response) => {
    try {
      const deviceId = req.query.deviceId as string | undefined;
      const measurementType = req.query.measurementType as string | undefined;
      const anomalyType = req.query.anomalyType as string | undefined;
      const eventStatus = req.query.eventStatus as AnomalyEventStatus | undefined;
      const reviewPriority = req.query.reviewPriority as AnomalyReviewPriority | undefined;
      const from = req.query.from as string | undefined;
      const to = req.query.to as string | undefined;
      const limit = req.query.limit ? Number(req.query.limit) : 100;

      const events = repo.listAnomalyEvents({
        deviceId,
        measurementType,
        anomalyType,
        eventStatus,
        reviewPriority,
        from,
        to,
        limit,
      });

      res.json({
        ok: true,
        count: events.length,
        events,
      });
    } catch (err) {
      res.status(500).json({
        ok: false,
        error: { code: 'EVENTS_QUERY_FAILED', message: err instanceof Error ? err.message : String(err) },
      });
    }
  });

  // 4. Single Event Details & Review Trail
  router.get('/events/:eventId', (req: Request, res: Response) => {
    try {
      const event = repo.getAnomalyEventById(req.params.eventId);
      if (!event) {
        res.status(404).json({
          ok: false,
          error: { code: 'NOT_FOUND', message: `Anomaly event ${req.params.eventId} not found.` },
        });
        return;
      }

      const feedback = repo.listFeedbackForEvent(event.id);
      const profile = repo.getProfile(event.deviceId, event.measurementType);
      const linkedAlert = event.linkedAlertId ? db.getAlert(event.linkedAlertId) : null;

      res.json({
        ok: true,
        event,
        feedback,
        profile,
        linkedAlert,
      });
    } catch (err) {
      res.status(500).json({
        ok: false,
        error: { code: 'EVENT_FETCH_FAILED', message: err instanceof Error ? err.message : String(err) },
      });
    }
  });

  // 5. Human Review & Feedback Submission
  router.post(
    '/events/:eventId/feedback',
    authMiddleware.authenticate,
    authMiddleware.requireRoles(['admin', 'researcher', 'reviewer']),
    (req: Request, res: Response) => {
      try {
        const event = repo.getAnomalyEventById(req.params.eventId);
        if (!event) {
          res.status(404).json({
            ok: false,
            error: { code: 'NOT_FOUND', message: `Anomaly event ${req.params.eventId} not found.` },
          });
          return;
        }

        const { decision, explanation, supportingMeasurementIds } = req.body || {};
        const validDecisions: AnomalyInterpretationStatus[] = [
          'LIKELY_ENVIRONMENTAL_SIGNAL',
          'LIKELY_SENSOR_ISSUE',
          'FALSE_POSITIVE',
          'UNDER_REVIEW',
          'INSUFFICIENT_EVIDENCE',
          'RESOLVED',
        ];

        if (!decision || !validDecisions.includes(decision)) {
          res.status(400).json({
            ok: false,
            error: {
              code: 'INVALID_DECISION',
              message: `Decision must be one of: ${validDecisions.join(', ')}`,
            },
          });
          return;
        }

        const p = req.principal!;
        const feedbackRecord: AnomalyFeedbackRecord = {
          id: `feed-${crypto.randomUUID().slice(0, 10)}`,
          eventId: event.id,
          actorUid: p.uid,
          actorDisplay: p.displayName || p.email || 'Authorized Reviewer',
          decision,
          explanation: typeof explanation === 'string' ? explanation.trim() : '',
          supportingMeasurementIds: Array.isArray(supportingMeasurementIds) ? supportingMeasurementIds : [],
          createdAt: new Date().toISOString(),
        };

        repo.recordFeedback(feedbackRecord);

        // Audit log
        db.appendAuditEvent({
          id: `audit-${crypto.randomUUID().slice(0, 10)}`,
          actorUid: p.uid,
          actorDisplay: p.displayName || p.email || p.uid,
          action: 'ANOMALY_REVIEW_FEEDBACK_RECORDED',
          targetType: 'anomaly_event',
          targetId: event.id,
          reason: `Reviewer designated anomaly as ${decision}.`,
          metadata: { decision, explanation: feedbackRecord.explanation },
          createdAt: new Date().toISOString(),
        });

        const updated = repo.getAnomalyEventById(event.id);
        res.json({
          ok: true,
          message: 'Review feedback successfully saved.',
          event: updated,
          feedback: feedbackRecord,
        });
      } catch (err) {
        res.status(500).json({
          ok: false,
          error: { code: 'FEEDBACK_SAVE_FAILED', message: err instanceof Error ? err.message : String(err) },
        });
      }
    },
  );

  // 5b. Update Event Lifecycle Status (OPEN / ACKNOWLEDGED / RESOLVED)
  router.patch(
    '/events/:eventId/status',
    authMiddleware.authenticate,
    authMiddleware.requireRoles(['admin', 'researcher', 'reviewer']),
    (req: Request, res: Response) => {
      try {
        const { eventStatus } = req.body || {};
        const validStatuses: AnomalyEventStatus[] = ['OPEN', 'ACKNOWLEDGED', 'RESOLVED'];
        if (!eventStatus || !validStatuses.includes(eventStatus)) {
          res.status(400).json({
            ok: false,
            error: {
              code: 'INVALID_STATUS',
              message: `eventStatus must be one of: ${validStatuses.join(', ')}`,
            },
          });
          return;
        }

        const updated = repo.updateEventStatus(req.params.eventId, eventStatus);
        if (!updated) {
          res.status(404).json({
            ok: false,
            error: { code: 'NOT_FOUND', message: `Anomaly event ${req.params.eventId} not found.` },
          });
          return;
        }

        const p = req.principal!;
        db.appendAuditEvent({
          id: `audit-${crypto.randomUUID().slice(0, 10)}`,
          actorUid: p.uid,
          actorDisplay: p.displayName || p.email || p.uid,
          action: 'ANOMALY_EVENT_STATUS_UPDATED',
          targetType: 'anomaly_event',
          targetId: updated.id,
          reason: `Status changed to ${eventStatus}.`,
          metadata: { eventStatus },
          createdAt: new Date().toISOString(),
        });

        res.json({ ok: true, event: updated });
      } catch (err) {
        res.status(500).json({
          ok: false,
          error: { code: 'STATUS_UPDATE_FAILED', message: err instanceof Error ? err.message : String(err) },
        });
      }
    },
  );

  // 6. Manual or Automated Historical Analysis Run
  router.post(
    '/analyze',
    authMiddleware.authenticate,
    authMiddleware.requireRoles(['admin', 'researcher', 'reviewer']),
    (req: Request, res: Response) => {
      try {
        const { deviceId, measurementType } = req.body || {};
        if (!deviceId || !measurementType) {
          res.status(400).json({
            ok: false,
            error: {
              code: 'MISSING_PARAM',
              message: 'Both deviceId and measurementType are required for analysis.',
            },
          });
          return;
        }

        const p = req.principal!;
        const runId = `run-${crypto.randomUUID().slice(0, 10)}`;
        const startedAt = new Date().toISOString();

        // Retrieve measurements
        const measurements = db.listMeasurements({
          deviceId,
          measurementType,
          limit: 500,
        });

        const eligible = measurements.filter((m) => m.rawValue !== null && m.validationStatus === 'VALIDATED');
        const excluded = measurements.length - eligible.length;
        const sampleCount = eligible.length;

        let baselineStatus: any = 'READY';
        if (sampleCount < 5) baselineStatus = 'COLLECTING_HISTORY';
        else if (sampleCount < 15) baselineStatus = 'INSUFFICIENT_DATA';

        let newlyFlaggedCount = 0;
        let evaluatedCount = 0;

        if (sampleCount >= 15) {
          // Re-run evaluation in chronological order
          const chrono = [...eligible].reverse();
          for (const m of chrono) {
            evaluatedCount++;
            const outcome = engine.evaluateIncomingMeasurement(m, m.measuredAt);
            if (outcome.hasAnomaly && outcome.isNewEvent) {
              newlyFlaggedCount++;
            }
          }
        }

        const completedAt = new Date().toISOString();
        const resultSummary = {
          totalEvaluated: evaluatedCount,
          newlyFlaggedAnomalies: newlyFlaggedCount,
          eligibleSamples: sampleCount,
          excludedSamples: excluded,
          baselineStatus,
        };

        const runRecord: AnomalyAnalysisRunRecord = {
          id: runId,
          requestedByUid: p.uid,
          deviceId,
          measurementType,
          analysisMode: 'HISTORICAL_BATCH',
          algorithmsJson: JSON.stringify(['ROBUST_MAD', 'EWMA', 'CUSUM', 'ISOLATION_FOREST', 'SENSOR_HEALTH']),
          parametersJson: JSON.stringify({ minSamples: 15, zScoreThreshold: 3.5 }),
          inputSampleCount: measurements.length,
          eligibleSampleCount: sampleCount,
          excludedSampleCount: excluded,
          baselineStatus,
          resultSummaryJson: JSON.stringify(resultSummary),
          modelVersion: '1.0.0',
          executionStatus: sampleCount < 15 ? 'INSUFFICIENT_DATA' : 'COMPLETED',
          startedAt,
          completedAt,
        };

        repo.recordAnalysisRun(runRecord);

        res.json({
          ok: true,
          run: runRecord,
          summary: resultSummary,
        });
      } catch (err) {
        res.status(500).json({
          ok: false,
          error: { code: 'ANALYSIS_FAILED', message: err instanceof Error ? err.message : String(err) },
        });
      }
    },
  );

  // 7. List Analysis Runs
  router.get('/runs', (_req: Request, res: Response) => {
    try {
      const runs = repo.listAnalysisRuns(50);
      res.json({
        ok: true,
        count: runs.length,
        runs,
      });
    } catch (err) {
      res.status(500).json({
        ok: false,
        error: { code: 'RUNS_FETCH_FAILED', message: err instanceof Error ? err.message : String(err) },
      });
    }
  });

  // 8. List Model Baseline Profiles
  router.get('/baselines', (_req: Request, res: Response) => {
    try {
      const profiles = repo.listProfiles();
      res.json({
        ok: true,
        count: profiles.length,
        profiles,
      });
    } catch (err) {
      res.status(500).json({
        ok: false,
        error: { code: 'BASELINES_FETCH_FAILED', message: err instanceof Error ? err.message : String(err) },
      });
    }
  });

  // 9. Rebuild Baselines across all active devices & parameters
  router.post(
    '/baselines/rebuild',
    authMiddleware.authenticate,
    authMiddleware.requireRoles(['admin', 'researcher', 'reviewer']),
    (_req: Request, res: Response) => {
      try {
      const devices = db.listDevices();
      const rebuiltProfiles: any[] = [];
      const nowIso = new Date().toISOString();

      for (const dev of devices) {
        for (const spec of dev.supportedMeasurements) {
          const type = spec.measurementType;
          const measurements = db.listMeasurements({
            deviceId: dev.deviceId,
            measurementType: type,
            limit: 200,
          });

          const eligibleValues = measurements
            .filter((m) => m.rawValue !== null && m.validationStatus === 'VALIDATED')
            .map((m) => m.rawValue as number);

          const sampleCount = eligibleValues.length;
          let baselineStatus: any = 'READY';
          let median = 0;
          let mad = 0;

          if (sampleCount < 5) {
            baselineStatus = 'COLLECTING_HISTORY';
            median = eligibleValues[0] ?? 0;
          } else if (sampleCount < 15) {
            baselineStatus = 'INSUFFICIENT_DATA';
            median = eligibleValues[0] ?? 0;
          } else {
            const stats = calculateRobustStats(eligibleValues);
            median = stats.median;
            mad = stats.mad;
          }

          const profile = {
            id: `profile-${dev.deviceId}-${type}`,
            deviceId: dev.deviceId,
            measurementType: type,
            unit: spec.unit,
            baselineStatus,
            baselineMedian: median,
            baselineMad: mad,
            baselineSampleCount: sampleCount,
            baselineWindowStart: measurements[measurements.length - 1]?.measuredAt || nowIso,
            baselineWindowEnd: measurements[0]?.measuredAt || nowIso,
            modelVersion: '1.0.0',
            lastAnalysisAt: nowIso,
            createdAt: nowIso,
            updatedAt: nowIso,
          };

          repo.saveProfile(profile);
          rebuiltProfiles.push(profile);
        }
      }

      res.json({
        ok: true,
        message: `Rebuilt baseline profiles for ${rebuiltProfiles.length} device-parameter pairs.`,
        count: rebuiltProfiles.length,
        profiles: rebuiltProfiles,
      });
    } catch (err) {
      res.status(500).json({
        ok: false,
        error: { code: 'REBUILD_FAILED', message: err instanceof Error ? err.message : String(err) },
      });
    }
  });

  return router;
}
