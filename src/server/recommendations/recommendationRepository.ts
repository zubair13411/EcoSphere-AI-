import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type {
  RecommendationRecordServer,
  RecommendationRequestRecord,
  BudgetLevel,
  PeopleAvailable,
  Timeframe,
  RecommendationStatus,
} from './recommendationTypes';
import { generateRecommendationsForInput } from './recommendationEngine';

export class RecommendationRepository {
  constructor(private readonly db: DatabaseSync) {}

  createRequestAndGenerate(input: {
    userUid: string;
    locationName: string;
    issue: string;
    budgetLevel: BudgetLevel;
    peopleAvailable: PeopleAvailable;
    timeframe: Timeframe;
  }): { request: RecommendationRequestRecord; recommendations: RecommendationRecordServer[] } {
    const requestId = `req-${crypto.randomUUID()}`;
    const now = new Date().toISOString();

    this.db
      .prepare(
        `INSERT INTO recommendation_requests (id, user_uid, location_name, issue, budget_level, people_available, timeframe, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        requestId,
        input.userUid,
        input.locationName,
        input.issue,
        input.budgetLevel,
        input.peopleAvailable,
        input.timeframe,
        now,
      );

    const generated = generateRecommendationsForInput({
      requestId,
      locationName: input.locationName,
      issue: input.issue,
      budgetLevel: input.budgetLevel,
      peopleAvailable: input.peopleAvailable,
      timeframe: input.timeframe,
    });

    const recommendations: RecommendationRecordServer[] = [];

    for (const item of generated) {
      const recId = `rec-${crypto.randomUUID()}`;
      this.db
        .prepare(
          `INSERT INTO recommendations (
            id, request_id, title, evidence_class, priority, priority_reason,
            resources_json, expected_outcomes, limitations_risks, explanation_json,
            is_safety_warning, safety_message, status, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'ACTIVE', ?)`,
        )
        .run(
          recId,
          item.requestId,
          item.title,
          item.evidenceClass,
          item.priority,
          item.priorityReason,
          item.resourcesJson,
          item.expectedOutcomes,
          item.limitationsRisks,
          item.explanationJson,
          item.isSafetyWarning ? 1 : 0,
          item.safetyMessage || null,
          now,
        );

      recommendations.push({
        id: recId,
        ...item,
        status: 'ACTIVE',
        createdAt: now,
      });
    }

    const requestRow = this.db.prepare('SELECT * FROM recommendation_requests WHERE id = ?').get(requestId) as any;
    return {
      request: this.mapRequestRow(requestRow),
      recommendations,
    };
  }

  getRecommendationById(id: string): {
    recommendation: RecommendationRecordServer;
    request: RecommendationRequestRecord;
  } | null {
    const recRow = this.db.prepare('SELECT * FROM recommendations WHERE id = ?').get(id) as any;
    if (!recRow) return null;

    const reqRow = this.db.prepare('SELECT * FROM recommendation_requests WHERE id = ?').get(recRow.request_id) as any;
    if (!reqRow) return null;

    return {
      recommendation: this.mapRecRow(recRow),
      request: this.mapRequestRow(reqRow),
    };
  }

  listRequestsForUser(userUid: string, isAdminOrReviewer: boolean): Array<{
    request: RecommendationRequestRecord;
    recommendations: RecommendationRecordServer[];
  }> {
    let reqRows: any[];
    if (isAdminOrReviewer) {
      reqRows = this.db.prepare('SELECT * FROM recommendation_requests ORDER BY created_at DESC LIMIT 50').all() as any[];
    } else {
      reqRows = this.db
        .prepare('SELECT * FROM recommendation_requests WHERE user_uid = ? ORDER BY created_at DESC LIMIT 50')
        .all(userUid) as any[];
    }

    return reqRows.map((rRow) => {
      const recRows = this.db.prepare('SELECT * FROM recommendations WHERE request_id = ?').all(rRow.id) as any[];
      return {
        request: this.mapRequestRow(rRow),
        recommendations: recRows.map(this.mapRecRow),
      };
    });
  }

  updateStatus(id: string, status: RecommendationStatus): boolean {
    const res = this.db.prepare('UPDATE recommendations SET status = ? WHERE id = ?').run(status, id);
    return res.changes > 0;
  }

  addFeedback(id: string, userUid: string, isHelpful: boolean, reason: string): void {
    const feedbackId = `fb-${crypto.randomUUID()}`;
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO recommendation_feedback (id, recommendation_id, user_uid, is_helpful, reason, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(feedbackId, id, userUid, isHelpful ? 1 : 0, reason, now);
  }

  private mapRequestRow(r: any): RecommendationRequestRecord {
    return {
      id: r.id,
      userUid: r.user_uid,
      locationName: r.location_name,
      issue: r.issue,
      budgetLevel: r.budget_level,
      peopleAvailable: r.people_available,
      timeframe: r.timeframe,
      createdAt: r.created_at,
    };
  }

  private mapRecRow(r: any): RecommendationRecordServer {
    return {
      id: r.id,
      requestId: r.request_id,
      title: r.title,
      evidenceClass: r.evidence_class,
      priority: r.priority,
      priorityReason: r.priority_reason,
      resourcesJson: r.resources_json,
      expectedOutcomes: r.expected_outcomes,
      limitationsRisks: r.limitations_risks,
      explanationJson: r.explanation_json,
      isSafetyWarning: Boolean(r.is_safety_warning),
      safetyMessage: r.safety_message,
      status: r.status,
      createdAt: r.created_at,
    };
  }
}
