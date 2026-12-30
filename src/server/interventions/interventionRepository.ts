import crypto from 'node:crypto';
import type { BackendDatabase } from '../db';
import type { EnvironmentalCategory, Origin, Quality } from '../../data/types';
import { computeOverdueDays } from '../../features/interventions/interventionLogic';
import {
  mapCategoryToF07Type,
  mapStageToF07Status,
  VALID_F16_STAGES,
  VALID_F16_VERIFICATION_STATES,
  type CreateInterventionInput,
  type F16InterventionDetail,
  type F16InterventionSummary,
  type F16Stage,
  type F16VerificationState,
  type InterventionEvidenceServer,
  type InterventionIndicatorServer,
  type InterventionMilestoneServer,
  type InterventionParticipantServer,
  type InterventionResourceServer,
  type InterventionUpdateEntryType,
  type InterventionUpdateServer,
  type InterventionVerificationEntry,
  type PublishedImpactRecord,
} from './interventionTypes';

function safeJsonParse<T>(raw: unknown, fallback: T): T {
  if (typeof raw !== 'string' || !raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export class InterventionRepository {
  constructor(readonly db: BackendDatabase) {}

  private normalizeStage(raw: unknown): F16Stage {
    const upper = String(raw || '').toUpperCase();
    return (VALID_F16_STAGES as readonly string[]).includes(upper) ? (upper as F16Stage) : 'DRAFT';
  }

  private normalizeVerificationState(raw: unknown): F16VerificationState {
    const upper = String(raw || 'NOT_SUBMITTED').toUpperCase();
    if (upper === 'VERIFIED') return 'COMMUNITY_VERIFIED';
    return (VALID_F16_VERIFICATION_STATES as readonly string[]).includes(upper)
      ? (upper as F16VerificationState)
      : 'NOT_SUBMITTED';
  }

  private mapMilestone(r: Record<string, unknown>): InterventionMilestoneServer {
    return {
      id: String(r.id),
      interventionId: String(r.intervention_id),
      title: String(r.title),
      dueDate: String(r.due_date),
      ownerUid: r.owner_uid ? String(r.owner_uid) : null,
      ownerDisplay: String(r.owner_display),
      completed: Boolean(r.completed),
      completedAt: r.completed_at ? String(r.completed_at) : null,
      sortOrder: Number(r.sort_order ?? 0),
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    };
  }

  private mapParticipant(r: Record<string, unknown>): InterventionParticipantServer {
    return {
      id: String(r.id),
      interventionId: String(r.intervention_id),
      userUid: String(r.user_uid),
      displayName: String(r.display_name),
      roleLabel: (String(r.role_label || 'PARTICIPANT').toUpperCase() as InterventionParticipantServer['roleLabel']),
      joinedAt: String(r.joined_at),
    };
  }

  private mapResource(r: Record<string, unknown>): InterventionResourceServer {
    return {
      id: String(r.id),
      interventionId: String(r.intervention_id),
      item: String(r.item),
      quantityPlanned: String(r.quantity_planned),
      quantityUsed: r.quantity_used === null || r.quantity_used === undefined ? null : String(r.quantity_used),
      status: r.status === 'CONFIRMED' ? 'CONFIRMED' : 'ESTIMATED',
      notes: String(r.notes || ''),
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    };
  }

  private mapIndicator(r: Record<string, unknown>): InterventionIndicatorServer {
    return {
      id: String(r.id),
      interventionId: String(r.intervention_id),
      name: String(r.name),
      unit: String(r.unit),
      method: String(r.method),
      before: r.before_value === null || r.before_value === undefined ? null : Number(r.before_value),
      after: r.after_value === null || r.after_value === undefined ? null : Number(r.after_value),
      measuredBeforeAt: r.measured_before_at ? String(r.measured_before_at) : null,
      measuredAfterAt: r.measured_after_at ? String(r.measured_after_at) : null,
      origin: (String(r.origin || 'COMMUNITY_REPORTED') as Origin),
      isDemo: Boolean(r.is_demo),
      isSimulated: Boolean(r.is_simulated),
      notes: String(r.notes || ''),
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    };
  }

  private mapUpdate(r: Record<string, unknown>): InterventionUpdateServer {
    return {
      id: String(r.id),
      interventionId: String(r.intervention_id),
      authorUid: String(r.author_uid),
      authorDisplay: String(r.author_display),
      entryType: (String(r.entry_type || 'UPDATE') as InterventionUpdateEntryType),
      message: String(r.message),
      origin: (String(r.origin || 'COMMUNITY_REPORTED') as Origin),
      createdAt: String(r.created_at),
    };
  }

  private mapVerification(r: Record<string, unknown>): InterventionVerificationEntry {
    return {
      id: String(r.id),
      interventionId: String(r.intervention_id),
      reviewerUid: String(r.reviewer_uid),
      reviewerDisplay: String(r.reviewer_display),
      decision: this.normalizeVerificationState(r.decision),
      notes: String(r.notes || ''),
      createdAt: String(r.created_at),
    };
  }

  private mapEvidence(r: Record<string, unknown>): InterventionEvidenceServer {
    return {
      id: String(r.id),
      interventionId: String(r.intervention_id),
      ownerUid: String(r.owner_uid),
      evidenceType: String(r.evidence_type || 'DOCUMENT'),
      title: String(r.title),
      description: String(r.description || ''),
      sourceRef: r.source_ref ? String(r.source_ref) : null,
      capturedAt: r.captured_at ? String(r.captured_at) : null,
      sha256: r.sha256 ? String(r.sha256) : null,
      metadata: safeJsonParse(r.metadata_json, {}),
      createdAt: String(r.created_at),
    };
  }

  private mapImpactRecord(r: Record<string, unknown>): PublishedImpactRecord {
    return {
      id: String(r.id),
      interventionId: r.intervention_id ? String(r.intervention_id) : null,
      title: String(r.title),
      category: String(r.category || 'other') as EnvironmentalCategory,
      indicator: String(r.indicator),
      unit: String(r.unit),
      evidenceType: (String(r.evidence_type || 'MEASURED') as PublishedImpactRecord['evidenceType']),
      before: r.before_value === null || r.before_value === undefined ? null : Number(r.before_value),
      after: r.after_value === null || r.after_value === undefined ? null : Number(r.after_value),
      period: String(r.period),
      contributorsCount: r.contributors_count === null || r.contributors_count === undefined ? null : Number(r.contributors_count),
      verificationState: this.normalizeVerificationState(r.verification_state),
      limitations: String(r.limitations || ''),
      origin: String(r.origin || 'COMMUNITY_REPORTED') as Origin,
      sourceName: r.source_name ? String(r.source_name) : null,
      observedAt: String(r.observed_at),
      lat: r.lat === null || r.lat === undefined ? null : Number(r.lat),
      lng: r.lng === null || r.lng === undefined ? null : Number(r.lng),
      areaCode: r.area_code ? String(r.area_code) : null,
      locationLabel: String(r.location_label || ''),
      isDemo: Boolean(r.is_demo),
      isSimulated: Boolean(r.is_simulated),
      quality: String(r.quality || 'NOT_ASSESSED') as Quality,
      publishedByUid: r.published_by_uid ? String(r.published_by_uid) : null,
      createdAt: String(r.created_at),
    };
  }

  private buildSummary(r: Record<string, unknown>, viewerUid: string | null): F16InterventionSummary {
    const id = String(r.id);
    const milestones = this.listMilestones(id);
    const participants = this.listParticipants(id);
    const indicators = this.listIndicators(id);
    const overdueCount = milestones.filter((m) => computeOverdueDays(m.dueDate, m.completed) > 0).length;
    const completedCount = milestones.filter((m) => m.completed).length;
    const hasMissingBaseline = indicators.length === 0 || indicators.some((ind) => ind.before === null);
    const hasAfterData = indicators.some((ind) => ind.after !== null);

    const ownerUid = String(r.owner_uid);
    const leadUid = r.lead_uid ? String(r.lead_uid) : ownerUid;
    const isInvolved = Boolean(
      viewerUid &&
        (ownerUid === viewerUid || leadUid === viewerUid || participants.some((p) => p.userUid === viewerUid)),
    );

    const validStage = this.normalizeStage(r.stage);
    const validVerification = this.normalizeVerificationState(r.verification_state);

    return {
      id,
      ownerUid,
      ownerDisplay: String(r.owner_display || ''),
      leadUid,
      leadDisplay: r.lead_display ? String(r.lead_display) : String(r.owner_display || ''),
      title: String(r.title),
      category: String(r.category || 'other') as EnvironmentalCategory,
      problem: String(r.problem || r.description || ''),
      action: String(r.action || ''),
      expectedOutcome: String(r.expected_outcome || ''),
      safetyPermissions: String(r.safety_permissions || ''),
      linkedEvidence: safeJsonParse<string[]>(r.linked_evidence_json, []),
      linkedRecommendationId: r.linked_recommendation_id ? String(r.linked_recommendation_id) : null,
      f04WatershedId: r.f04_watershed_id ? String(r.f04_watershed_id) : null,
      f04AnalysisRunId: r.f04_analysis_run_id ? String(r.f04_analysis_run_id) : null,
      f03AnalysisRunId: r.f03_analysis_run_id ? String(r.f03_analysis_run_id) : null,
      stage: validStage,
      verificationState: validVerification,
      cancelReason: r.cancel_reason ? String(r.cancel_reason) : null,
      lessonsLearned: String(r.lessons_learned || ''),
      unmeasurableNotes: String(r.unmeasurable_notes || ''),
      limitationsNotes: String(r.limitations_notes || ''),
      start: r.implementation_start_at ? String(r.implementation_start_at) : null,
      end: r.implementation_end_at ? String(r.implementation_end_at) : null,
      locationLabel: String(r.location_label || ''),
      areaCode: r.area_code ? String(r.area_code) : null,
      lat: r.lat === null || r.lat === undefined ? null : Number(r.lat),
      lng: r.lng === null || r.lng === undefined ? null : Number(r.lng),
      precisionM: r.location_precision_m === null || r.location_precision_m === undefined ? null : Number(r.location_precision_m),
      isApproximate: Boolean(r.location_is_approximate),
      origin: String(r.origin || 'COMMUNITY_REPORTED') as Origin,
      isDemo: Boolean(r.is_demo),
      isSimulated: Boolean(r.is_simulated),
      quality: String(r.quality || 'NOT_ASSESSED') as Quality,
      participantsCount: participants.length,
      milestonesTotal: milestones.length,
      milestonesCompleted: completedCount,
      milestonesOverdue: overdueCount,
      hasMissingBaseline,
      hasAfterData,
      publishedImpactRecordId: r.published_impact_record_id ? String(r.published_impact_record_id) : null,
      version: Number(r.version ?? 1),
      isInvolved,
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    };
  }

  listInterventions(
    viewerUid: string | null,
    filters?: {
      q?: string;
      stage?: string;
      category?: string;
      area?: string;
      verification?: string;
      involvedOnly?: boolean;
      includeDemo?: boolean;
      page?: number;
      limit?: number;
    },
  ): {
    items: F16InterventionSummary[];
    total: number;
    page: number;
    totalPages: number;
    facets: {
      stages: Record<string, number>;
      categories: Record<string, number>;
      areas: string[];
      verifications: Record<string, number>;
    };
  } {
    const rows = this.db.db
      .prepare(`SELECT * FROM interventions ORDER BY updated_at DESC`)
      .all() as Array<Record<string, unknown>>;

    const allSummaries = rows.map((r) => this.buildSummary(r, viewerUid));
    const nonDemoFiltered =
      filters?.includeDemo === false ? allSummaries.filter((i) => !i.isDemo) : allSummaries;

    const stages: Record<string, number> = {};
    const categories: Record<string, number> = {};
    const verifications: Record<string, number> = {};
    const areaSet = new Set<string>();

    for (const item of nonDemoFiltered) {
      stages[item.stage] = (stages[item.stage] ?? 0) + 1;
      categories[item.category] = (categories[item.category] ?? 0) + 1;
      verifications[item.verificationState] = (verifications[item.verificationState] ?? 0) + 1;
      if (item.locationLabel) areaSet.add(item.locationLabel);
    }

    const qLower = (filters?.q || '').trim().toLowerCase();
    const filtered = nonDemoFiltered.filter((item) => {
      if (filters?.stage && item.stage !== filters.stage.toUpperCase()) return false;
      if (filters?.category && item.category !== filters.category.toLowerCase()) return false;
      if (filters?.area && !item.locationLabel.toLowerCase().includes(filters.area.toLowerCase()) && item.areaCode !== filters.area) {
        return false;
      }
      if (filters?.verification && item.verificationState !== filters.verification.toUpperCase()) return false;
      if (filters?.involvedOnly && !item.isInvolved) return false;
      if (qLower) {
        const hay = `${item.title} ${item.problem} ${item.action} ${item.locationLabel} ${item.leadDisplay} ${item.category} ${item.linkedEvidence.join(' ')}`.toLowerCase();
        if (!hay.includes(qLower)) return false;
      }
      return true;
    });

    const page = Math.max(1, Number(filters?.page || 1));
    const limit = Math.min(100, Math.max(1, Number(filters?.limit || 50)));
    const total = filtered.length;
    const totalPages = Math.max(1, Math.ceil(total / limit));
    const start = (Math.min(page, totalPages) - 1) * limit;

    return {
      items: filtered.slice(start, start + limit),
      total,
      page: Math.min(page, totalPages),
      totalPages,
      facets: {
        stages,
        categories,
        areas: Array.from(areaSet).sort(),
        verifications,
      },
    };
  }

  getInterventionDetail(id: string, viewerUid: string | null): F16InterventionDetail | null {
    const row = this.db.db.prepare(`SELECT * FROM interventions WHERE id = ?`).get(id) as Record<string, unknown> | undefined;
    if (!row) return null;

    const summary = this.buildSummary(row, viewerUid);
    const evalRow = this.db.db
      .prepare(`SELECT COUNT(*) AS cnt FROM impact_evaluations WHERE intervention_id = ?`)
      .get(id) as { cnt?: number } | undefined;

    return {
      ...summary,
      milestones: this.listMilestones(id),
      participants: this.listParticipants(id),
      resources: this.listResources(id),
      indicators: this.listIndicators(id),
      updates: this.listUpdates(id),
      evidence: this.listEvidence(id),
      verifications: this.listVerifications(id),
      publishedImpactRecords: this.listImpactRecordsForIntervention(id),
      baciEvaluationCount: Number(evalRow?.cnt ?? 0),
    };
  }

  isParticipantOrLead(interventionId: string, userUid: string): boolean {
    const row = this.db.db
      .prepare(`SELECT owner_uid, lead_uid FROM interventions WHERE id = ?`)
      .get(interventionId) as { owner_uid?: string; lead_uid?: string | null } | undefined;
    if (!row) return false;
    if (row.owner_uid === userUid || row.lead_uid === userUid) return true;
    const p = this.db.db
      .prepare(`SELECT 1 FROM intervention_participants WHERE intervention_id = ? AND user_uid = ? LIMIT 1`)
      .get(interventionId, userUid);
    return Boolean(p);
  }

  createIntervention(
    input: CreateInterventionInput,
    creator: { uid: string; displayName: string },
  ): F16InterventionDetail {
    const id = `int-${crypto.randomUUID().slice(0, 10)}`;
    const nowIso = new Date().toISOString();
    const initialStage: F16Stage = input.submitProposal ? 'PROPOSED' : 'DRAFT';
    const f07Status = mapStageToF07Status(initialStage);
    const f07Type = mapCategoryToF07Type(input.category);
    const leadUid = input.leadUid || creator.uid;
    const leadDisplay = (input.leadDisplay || creator.displayName).trim();

    this.db.db
      .prepare(
        `INSERT INTO interventions (
          id, owner_uid, owner_display, workspace_id, title, description, intervention_type, status,
          implementation_start_at, implementation_end_at, location_label, lat, lng, crs_epsg,
          f04_watershed_id, f04_analysis_run_id, f03_analysis_run_id, target_parameters_json,
          expected_outcomes_json, evidence_metadata_json, version, is_archived, created_at, updated_at,
          category, problem, action, expected_outcome, safety_permissions, area_code, location_precision_m,
          location_is_approximate, stage, verification_state, lead_uid, lead_display, linked_evidence_json,
          linked_recommendation_id, limitations_notes, origin, is_demo, is_simulated, quality
        ) VALUES (?, ?, ?, 'default', ?, ?, ?, ?, ?, ?, ?, ?, ?, 4326, ?, ?, ?, ?, ?, '{}', 1, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'NOT_SUBMITTED', ?, ?, ?, ?, ?, 'COMMUNITY_REPORTED', 0, 0, 'NOT_ASSESSED')`,
      )
      .run(
        id,
        creator.uid,
        creator.displayName,
        input.title.trim(),
        input.problem.trim(),
        f07Type,
        f07Status,
        input.start || null,
        input.end || null,
        input.locationLabel.trim(),
        typeof input.lat === 'number' && Number.isFinite(input.lat) ? input.lat : null,
        typeof input.lng === 'number' && Number.isFinite(input.lng) ? input.lng : null,
        input.f04WatershedId || null,
        input.f04AnalysisRunId || null,
        input.f03AnalysisRunId || null,
        JSON.stringify(input.indicators.map((i) => i.name.toLowerCase())),
        JSON.stringify(input.expectedOutcome ? [input.expectedOutcome] : []),
        nowIso,
        nowIso,
        input.category,
        input.problem.trim(),
        input.action.trim(),
        (input.expectedOutcome || '').trim(),
        input.safetyPermissions.trim(),
        input.areaCode || null,
        input.precisionM ?? null,
        input.isApproximate ? 1 : 0,
        initialStage,
        leadUid,
        leadDisplay,
        JSON.stringify(Array.from(new Set(input.linkedEvidence ?? []))),
        input.linkedRecommendationId || null,
        (input.limitationsNotes || '').trim(),
      );

    // Creator/lead is always recorded as LEAD participant
    this.addParticipant(id, leadUid, leadDisplay, 'LEAD');
    if (creator.uid !== leadUid) {
      this.addParticipant(id, creator.uid, creator.displayName, 'PARTICIPANT');
    }
    for (const part of input.participants ?? []) {
      if (!part.displayName?.trim()) continue;
      const pUid = part.userUid?.trim() || `invited-${crypto.randomUUID().slice(0, 8)}`;
      this.addParticipant(id, pUid, part.displayName.trim(), part.roleLabel || 'INVITED');
    }

    (input.resources ?? []).forEach((res) => {
      if (!res.item?.trim() || !res.quantityPlanned?.trim()) return;
      this.addResource(id, {
        item: res.item.trim(),
        quantityPlanned: res.quantityPlanned.trim(),
        status: res.status === 'CONFIRMED' ? 'CONFIRMED' : 'ESTIMATED',
        notes: res.notes?.trim() || '',
      });
    });

    (input.milestones ?? []).forEach((ms, idx) => {
      if (!ms.title?.trim() || !ms.dueDate?.trim()) return;
      this.addMilestone(id, {
        title: ms.title.trim(),
        dueDate: ms.dueDate.trim(),
        ownerUid: ms.ownerUid || leadUid,
        ownerDisplay: ms.ownerDisplay?.trim() || leadDisplay,
        sortOrder: idx,
      });
    });

    (input.indicators ?? []).forEach((ind) => {
      if (!ind.name?.trim() || !ind.unit?.trim() || !ind.method?.trim()) return;
      this.addIndicator(id, {
        name: ind.name.trim(),
        unit: ind.unit.trim(),
        method: ind.method.trim(),
        before: typeof ind.before === 'number' && Number.isFinite(ind.before) ? ind.before : null,
        after: null,
        origin: ind.origin || 'COMMUNITY_REPORTED',
        notes: ind.notes?.trim() || '',
      });
    });

    this.addUpdate(
      id,
      creator.uid,
      creator.displayName,
      initialStage === 'PROPOSED' ? 'STAGE_CHANGE' : 'UPDATE',
      initialStage === 'PROPOSED' ? 'Proposal submitted for reviewer approval.' : 'Intervention draft created.',
    );

    return this.getInterventionDetail(id, creator.uid)!;
  }

  updateInterventionMeta(
    id: string,
    patch: {
      title?: string;
      problem?: string;
      action?: string;
      expectedOutcome?: string;
      safetyPermissions?: string;
      locationLabel?: string;
      areaCode?: string | null;
      lat?: number | null;
      lng?: number | null;
      start?: string | null;
      end?: string | null;
      leadUid?: string;
      leadDisplay?: string;
      lessonsLearned?: string;
      unmeasurableNotes?: string;
      limitationsNotes?: string;
      linkedEvidence?: string[];
    },
  ): void {
    const sets: string[] = [];
    const args: Array<string | number | null> = [];
    const push = (col: string, val: string | number | null) => {
      sets.push(`${col} = ?`);
      args.push(val);
    };

    if (patch.title !== undefined) push('title', patch.title.trim());
    if (patch.problem !== undefined) {
      push('problem', patch.problem.trim());
      push('description', patch.problem.trim());
    }
    if (patch.action !== undefined) push('action', patch.action.trim());
    if (patch.expectedOutcome !== undefined) push('expected_outcome', patch.expectedOutcome.trim());
    if (patch.safetyPermissions !== undefined) push('safety_permissions', patch.safetyPermissions.trim());
    if (patch.locationLabel !== undefined) push('location_label', patch.locationLabel.trim());
    if (patch.areaCode !== undefined) push('area_code', patch.areaCode);
    if (patch.lat !== undefined) push('lat', patch.lat);
    if (patch.lng !== undefined) push('lng', patch.lng);
    if (patch.start !== undefined) push('implementation_start_at', patch.start);
    if (patch.end !== undefined) push('implementation_end_at', patch.end);
    if (patch.leadUid !== undefined) push('lead_uid', patch.leadUid);
    if (patch.leadDisplay !== undefined) push('lead_display', patch.leadDisplay.trim());
    if (patch.lessonsLearned !== undefined) push('lessons_learned', patch.lessonsLearned.trim());
    if (patch.unmeasurableNotes !== undefined) push('unmeasurable_notes', patch.unmeasurableNotes.trim());
    if (patch.limitationsNotes !== undefined) push('limitations_notes', patch.limitationsNotes.trim());
    if (patch.linkedEvidence !== undefined) push('linked_evidence_json', JSON.stringify(Array.from(new Set(patch.linkedEvidence))));

    if (sets.length === 0) return;
    sets.push('version = version + 1');
    sets.push('updated_at = ?');
    args.push(new Date().toISOString());
    args.push(id);

    this.db.db.prepare(`UPDATE interventions SET ${sets.join(', ')} WHERE id = ?`).run(...args);
  }

  updateStage(id: string, nextStage: F16Stage, cancelReason?: string | null): void {
    const f07Status = mapStageToF07Status(nextStage);
    const nowIso = new Date().toISOString();
    this.db.db
      .prepare(
        `UPDATE interventions
         SET stage = ?, status = ?, is_archived = ?, cancel_reason = COALESCE(?, cancel_reason),
             version = version + 1, updated_at = ?
         WHERE id = ?`,
      )
      .run(nextStage, f07Status, nextStage === 'CANCELLED' ? 1 : 0, cancelReason ?? null, nowIso, id);
  }

  updateVerificationState(id: string, nextState: F16VerificationState): void {
    const nowIso = new Date().toISOString();
    const quality = nextState === 'COMMUNITY_VERIFIED' ? 'GOOD' : 'NOT_ASSESSED';
    this.db.db
      .prepare(
        `UPDATE interventions
         SET verification_state = ?, quality = ?, version = version + 1, updated_at = ?
         WHERE id = ?`,
      )
      .run(nextState, quality, nowIso, id);
  }

  listMilestones(interventionId: string): InterventionMilestoneServer[] {
    const rows = this.db.db
      .prepare(`SELECT * FROM intervention_milestones WHERE intervention_id = ? ORDER BY sort_order ASC, due_date ASC`)
      .all(interventionId) as Array<Record<string, unknown>>;
    return rows.map((r) => this.mapMilestone(r));
  }

  addMilestone(
    interventionId: string,
    input: { title: string; dueDate: string; ownerUid?: string | null; ownerDisplay: string; sortOrder?: number },
  ): InterventionMilestoneServer {
    const id = `ms-${crypto.randomUUID().slice(0, 10)}`;
    const nowIso = new Date().toISOString();
    const sortOrder = input.sortOrder ?? this.listMilestones(interventionId).length;
    this.db.db
      .prepare(
        `INSERT INTO intervention_milestones (id, intervention_id, title, due_date, owner_uid, owner_display, completed, completed_at, sort_order, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, 0, NULL, ?, ?, ?)`,
      )
      .run(id, interventionId, input.title.trim(), input.dueDate.trim(), input.ownerUid ?? null, input.ownerDisplay.trim(), sortOrder, nowIso, nowIso);
    this.touchIntervention(interventionId);
    const row = this.db.db.prepare(`SELECT * FROM intervention_milestones WHERE id = ?`).get(id) as Record<string, unknown>;
    return this.mapMilestone(row);
  }

  updateMilestone(
    interventionId: string,
    milestoneId: string,
    patch: { title?: string; dueDate?: string; ownerDisplay?: string; completed?: boolean },
  ): InterventionMilestoneServer | null {
    const existing = this.db.db
      .prepare(`SELECT * FROM intervention_milestones WHERE id = ? AND intervention_id = ?`)
      .get(milestoneId, interventionId) as Record<string, unknown> | undefined;
    if (!existing) return null;

    const nowIso = new Date().toISOString();
    const nextCompleted = patch.completed !== undefined ? patch.completed : Boolean(existing.completed);
    const completedAt = nextCompleted ? (existing.completed_at ? String(existing.completed_at) : nowIso) : null;

    this.db.db
      .prepare(
        `UPDATE intervention_milestones
         SET title = ?, due_date = ?, owner_display = ?, completed = ?, completed_at = ?, updated_at = ?
         WHERE id = ? AND intervention_id = ?`,
      )
      .run(
        patch.title !== undefined ? patch.title.trim() : String(existing.title),
        patch.dueDate !== undefined ? patch.dueDate.trim() : String(existing.due_date),
        patch.ownerDisplay !== undefined ? patch.ownerDisplay.trim() : String(existing.owner_display),
        nextCompleted ? 1 : 0,
        completedAt,
        nowIso,
        milestoneId,
        interventionId,
      );
    this.touchIntervention(interventionId);
    const updated = this.db.db.prepare(`SELECT * FROM intervention_milestones WHERE id = ?`).get(milestoneId) as Record<string, unknown>;
    return this.mapMilestone(updated);
  }

  deleteMilestone(interventionId: string, milestoneId: string): boolean {
    const res = this.db.db
      .prepare(`DELETE FROM intervention_milestones WHERE id = ? AND intervention_id = ?`)
      .run(milestoneId, interventionId);
    if (res.changes > 0) this.touchIntervention(interventionId);
    return res.changes > 0;
  }

  listParticipants(interventionId: string): InterventionParticipantServer[] {
    const rows = this.db.db
      .prepare(`SELECT * FROM intervention_participants WHERE intervention_id = ? ORDER BY joined_at ASC`)
      .all(interventionId) as Array<Record<string, unknown>>;
    return rows.map((r) => this.mapParticipant(r));
  }

  addParticipant(
    interventionId: string,
    userUid: string,
    displayName: string,
    roleLabel: InterventionParticipantServer['roleLabel'] = 'PARTICIPANT',
  ): InterventionParticipantServer {
    const id = `part-${crypto.randomUUID().slice(0, 10)}`;
    const nowIso = new Date().toISOString();
    this.db.db
      .prepare(
        `INSERT INTO intervention_participants (id, intervention_id, user_uid, display_name, role_label, joined_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(intervention_id, user_uid) DO UPDATE SET display_name = excluded.display_name, role_label = excluded.role_label`,
      )
      .run(id, interventionId, userUid, displayName.trim(), roleLabel, nowIso);
    this.touchIntervention(interventionId);
    const row = this.db.db
      .prepare(`SELECT * FROM intervention_participants WHERE intervention_id = ? AND user_uid = ?`)
      .get(interventionId, userUid) as Record<string, unknown>;
    return this.mapParticipant(row);
  }

  removeParticipant(interventionId: string, userUid: string): boolean {
    const res = this.db.db
      .prepare(`DELETE FROM intervention_participants WHERE intervention_id = ? AND user_uid = ? AND role_label != 'LEAD'`)
      .run(interventionId, userUid);
    if (res.changes > 0) this.touchIntervention(interventionId);
    return res.changes > 0;
  }

  listResources(interventionId: string): InterventionResourceServer[] {
    const rows = this.db.db
      .prepare(`SELECT * FROM intervention_resources WHERE intervention_id = ? ORDER BY created_at ASC`)
      .all(interventionId) as Array<Record<string, unknown>>;
    return rows.map((r) => this.mapResource(r));
  }

  addResource(
    interventionId: string,
    input: { item: string; quantityPlanned: string; quantityUsed?: string | null; status: 'ESTIMATED' | 'CONFIRMED'; notes?: string },
  ): InterventionResourceServer {
    const id = `res-${crypto.randomUUID().slice(0, 10)}`;
    const nowIso = new Date().toISOString();
    this.db.db
      .prepare(
        `INSERT INTO intervention_resources (id, intervention_id, item, quantity_planned, quantity_used, status, notes, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(id, interventionId, input.item.trim(), input.quantityPlanned.trim(), input.quantityUsed ?? null, input.status, input.notes ?? '', nowIso, nowIso);
    this.touchIntervention(interventionId);
    const row = this.db.db.prepare(`SELECT * FROM intervention_resources WHERE id = ?`).get(id) as Record<string, unknown>;
    return this.mapResource(row);
  }

  updateResource(
    interventionId: string,
    resourceId: string,
    patch: { item?: string; quantityPlanned?: string; quantityUsed?: string | null; status?: 'ESTIMATED' | 'CONFIRMED'; notes?: string },
  ): InterventionResourceServer | null {
    const existing = this.db.db
      .prepare(`SELECT * FROM intervention_resources WHERE id = ? AND intervention_id = ?`)
      .get(resourceId, interventionId) as Record<string, unknown> | undefined;
    if (!existing) return null;
    const nowIso = new Date().toISOString();
    this.db.db
      .prepare(
        `UPDATE intervention_resources
         SET item = ?, quantity_planned = ?, quantity_used = ?, status = ?, notes = ?, updated_at = ?
         WHERE id = ? AND intervention_id = ?`,
      )
      .run(
        patch.item !== undefined ? patch.item.trim() : String(existing.item),
        patch.quantityPlanned !== undefined ? patch.quantityPlanned.trim() : String(existing.quantity_planned),
        patch.quantityUsed !== undefined ? patch.quantityUsed : (existing.quantity_used === null ? null : String(existing.quantity_used)),
        patch.status !== undefined ? patch.status : String(existing.status),
        patch.notes !== undefined ? patch.notes.trim() : String(existing.notes || ''),
        nowIso,
        resourceId,
        interventionId,
      );
    this.touchIntervention(interventionId);
    const updated = this.db.db.prepare(`SELECT * FROM intervention_resources WHERE id = ?`).get(resourceId) as Record<string, unknown>;
    return this.mapResource(updated);
  }

  deleteResource(interventionId: string, resourceId: string): boolean {
    const res = this.db.db
      .prepare(`DELETE FROM intervention_resources WHERE id = ? AND intervention_id = ?`)
      .run(resourceId, interventionId);
    if (res.changes > 0) this.touchIntervention(interventionId);
    return res.changes > 0;
  }

  listIndicators(interventionId: string): InterventionIndicatorServer[] {
    const rows = this.db.db
      .prepare(`SELECT * FROM intervention_indicators WHERE intervention_id = ? ORDER BY created_at ASC`)
      .all(interventionId) as Array<Record<string, unknown>>;
    return rows.map((r) => this.mapIndicator(r));
  }

  addIndicator(
    interventionId: string,
    input: {
      name: string;
      unit: string;
      method: string;
      before: number | null;
      after: number | null;
      measuredBeforeAt?: string | null;
      measuredAfterAt?: string | null;
      origin?: Origin;
      notes?: string;
    },
  ): InterventionIndicatorServer {
    const id = `ind-${crypto.randomUUID().slice(0, 10)}`;
    const nowIso = new Date().toISOString();
    this.db.db
      .prepare(
        `INSERT INTO intervention_indicators (
          id, intervention_id, name, unit, method, before_value, after_value,
          measured_before_at, measured_after_at, origin, is_demo, is_simulated, notes, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?, ?, ?)`,
      )
      .run(
        id,
        interventionId,
        input.name.trim(),
        input.unit.trim(),
        input.method.trim(),
        input.before,
        input.after,
        input.measuredBeforeAt ?? (input.before !== null ? nowIso : null),
        input.measuredAfterAt ?? (input.after !== null ? nowIso : null),
        input.origin ?? 'COMMUNITY_REPORTED',
        input.notes ?? '',
        nowIso,
        nowIso,
      );
    this.touchIntervention(interventionId);
    const row = this.db.db.prepare(`SELECT * FROM intervention_indicators WHERE id = ?`).get(id) as Record<string, unknown>;
    return this.mapIndicator(row);
  }

  updateIndicator(
    interventionId: string,
    indicatorId: string,
    patch: {
      name?: string;
      unit?: string;
      method?: string;
      before?: number | null;
      after?: number | null;
      origin?: Origin;
      notes?: string;
    },
  ): InterventionIndicatorServer | null {
    const existing = this.db.db
      .prepare(`SELECT * FROM intervention_indicators WHERE id = ? AND intervention_id = ?`)
      .get(indicatorId, interventionId) as Record<string, unknown> | undefined;
    if (!existing) return null;
    const nowIso = new Date().toISOString();
    const nextBefore = patch.before !== undefined ? patch.before : (existing.before_value === null ? null : Number(existing.before_value));
    const nextAfter = patch.after !== undefined ? patch.after : (existing.after_value === null ? null : Number(existing.after_value));
    const beforeAt = patch.before !== undefined && patch.before !== null ? nowIso : (existing.measured_before_at ? String(existing.measured_before_at) : null);
    const afterAt = patch.after !== undefined && patch.after !== null ? nowIso : (existing.measured_after_at ? String(existing.measured_after_at) : null);

    this.db.db
      .prepare(
        `UPDATE intervention_indicators
         SET name = ?, unit = ?, method = ?, before_value = ?, after_value = ?,
             measured_before_at = ?, measured_after_at = ?, origin = ?, notes = ?, updated_at = ?
         WHERE id = ? AND intervention_id = ?`,
      )
      .run(
        patch.name !== undefined ? patch.name.trim() : String(existing.name),
        patch.unit !== undefined ? patch.unit.trim() : String(existing.unit),
        patch.method !== undefined ? patch.method.trim() : String(existing.method),
        nextBefore,
        nextAfter,
        nextBefore === null ? null : beforeAt,
        nextAfter === null ? null : afterAt,
        patch.origin !== undefined ? patch.origin : String(existing.origin || 'COMMUNITY_REPORTED'),
        patch.notes !== undefined ? patch.notes.trim() : String(existing.notes || ''),
        nowIso,
        indicatorId,
        interventionId,
      );
    this.touchIntervention(interventionId);
    const updated = this.db.db.prepare(`SELECT * FROM intervention_indicators WHERE id = ?`).get(indicatorId) as Record<string, unknown>;
    return this.mapIndicator(updated);
  }

  deleteIndicator(interventionId: string, indicatorId: string): boolean {
    const res = this.db.db
      .prepare(`DELETE FROM intervention_indicators WHERE id = ? AND intervention_id = ?`)
      .run(indicatorId, interventionId);
    if (res.changes > 0) this.touchIntervention(interventionId);
    return res.changes > 0;
  }

  listUpdates(interventionId: string): InterventionUpdateServer[] {
    const rows = this.db.db
      .prepare(`SELECT * FROM intervention_updates WHERE intervention_id = ? ORDER BY created_at DESC`)
      .all(interventionId) as Array<Record<string, unknown>>;
    return rows.map((r) => this.mapUpdate(r));
  }

  addUpdate(
    interventionId: string,
    authorUid: string,
    authorDisplay: string,
    entryType: InterventionUpdateEntryType,
    message: string,
  ): InterventionUpdateServer {
    const id = `upd-${crypto.randomUUID().slice(0, 10)}`;
    const nowIso = new Date().toISOString();
    this.db.db
      .prepare(
        `INSERT INTO intervention_updates (id, intervention_id, author_uid, author_display, entry_type, message, origin, created_at)
         VALUES (?, ?, ?, ?, ?, ?, 'COMMUNITY_REPORTED', ?)`,
      )
      .run(id, interventionId, authorUid, authorDisplay.trim(), entryType, message.trim(), nowIso);
    this.touchIntervention(interventionId);
    const row = this.db.db.prepare(`SELECT * FROM intervention_updates WHERE id = ?`).get(id) as Record<string, unknown>;
    return this.mapUpdate(row);
  }

  listEvidence(interventionId: string): InterventionEvidenceServer[] {
    const rows = this.db.db
      .prepare(`SELECT * FROM intervention_evidence WHERE intervention_id = ? ORDER BY created_at DESC`)
      .all(interventionId) as Array<Record<string, unknown>>;
    return rows.map((r) => this.mapEvidence(r));
  }

  addEvidence(
    interventionId: string,
    ownerUid: string,
    input: {
      evidenceType: string;
      title: string;
      description?: string;
      sourceRef?: string | null;
      capturedAt?: string | null;
      sha256?: string | null;
      metadata?: Record<string, unknown>;
    },
  ): InterventionEvidenceServer {
    const id = `ivev-${crypto.randomUUID().slice(0, 10)}`;
    const nowIso = new Date().toISOString();
    this.db.db
      .prepare(
        `INSERT INTO intervention_evidence (id, intervention_id, owner_uid, evidence_type, title, description, source_ref, captured_at, sha256, metadata_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        interventionId,
        ownerUid,
        input.evidenceType || 'DOCUMENT',
        input.title.trim(),
        (input.description || '').trim(),
        input.sourceRef || null,
        input.capturedAt || nowIso,
        input.sha256 || null,
        JSON.stringify(input.metadata ?? {}),
        nowIso,
      );
    this.touchIntervention(interventionId);
    const row = this.db.db.prepare(`SELECT * FROM intervention_evidence WHERE id = ?`).get(id) as Record<string, unknown>;
    return this.mapEvidence(row);
  }

  listVerifications(interventionId: string): InterventionVerificationEntry[] {
    const rows = this.db.db
      .prepare(`SELECT * FROM intervention_verifications WHERE intervention_id = ? ORDER BY created_at DESC`)
      .all(interventionId) as Array<Record<string, unknown>>;
    return rows.map((r) => this.mapVerification(r));
  }

  addVerification(
    interventionId: string,
    reviewerUid: string,
    reviewerDisplay: string,
    decision: F16VerificationState,
    notes: string,
  ): InterventionVerificationEntry {
    const id = `iver-${crypto.randomUUID().slice(0, 10)}`;
    const nowIso = new Date().toISOString();
    this.db.db
      .prepare(
        `INSERT INTO intervention_verifications (id, intervention_id, reviewer_uid, reviewer_display, decision, notes, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(id, interventionId, reviewerUid, reviewerDisplay.trim(), decision, notes.trim(), nowIso);
    this.touchIntervention(interventionId);
    const row = this.db.db.prepare(`SELECT * FROM intervention_verifications WHERE id = ?`).get(id) as Record<string, unknown>;
    return this.mapVerification(row);
  }

  listImpactRecordsForIntervention(interventionId: string): PublishedImpactRecord[] {
    const rows = this.db.db
      .prepare(`SELECT * FROM impact_records WHERE intervention_id = ? ORDER BY created_at DESC`)
      .all(interventionId) as Array<Record<string, unknown>>;
    return rows.map((r) => this.mapImpactRecord(r));
  }

  listAllImpactRecords(limit = 100): PublishedImpactRecord[] {
    const rows = this.db.db
      .prepare(`SELECT * FROM impact_records ORDER BY created_at DESC LIMIT ?`)
      .all(Math.min(500, Math.max(1, limit))) as Array<Record<string, unknown>>;
    return rows.map((r) => this.mapImpactRecord(r));
  }

  publishToImpactTracker(interventionId: string, publisherUid: string): PublishedImpactRecord[] {
    const detail = this.getInterventionDetail(interventionId, publisherUid);
    if (!detail) return [];

    const nowIso = new Date().toISOString();
    const period = `${detail.start || detail.createdAt.slice(0, 10)} to ${detail.end || nowIso.slice(0, 10)}`;
    const created: PublishedImpactRecord[] = [];

    for (const ind of detail.indicators) {
      const recId = `imp-${crypto.randomUUID().slice(0, 10)}`;
      const evidenceType =
        ind.origin === 'CALCULATED'
          ? 'CALCULATED'
          : ind.origin === 'INFERRED'
            ? 'ESTIMATED'
            : 'MEASURED';
      this.db.db
        .prepare(
          `INSERT INTO impact_records (
            id, intervention_id, title, category, indicator, unit, evidence_type,
            before_value, after_value, period, contributors_count, verification_state,
            limitations, origin, source_name, observed_at, lat, lng, area_code, location_label,
            is_demo, is_simulated, quality, published_by_uid, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          recId,
          detail.id,
          `${detail.title} — ${ind.name}`,
          detail.category,
          `${ind.name} (${ind.method})`,
          ind.unit,
          evidenceType,
          ind.before,
          ind.after,
          period,
          detail.participantsCount,
          detail.verificationState,
          detail.limitationsNotes || 'Post-intervention change alone does not prove causality; inspect BACI evaluation and confounders.',
          ind.origin,
          'Intervention Tracker (F16)',
          ind.measuredAfterAt || nowIso,
          detail.lat,
          detail.lng,
          detail.areaCode,
          detail.locationLabel,
          detail.isDemo || ind.isDemo ? 1 : 0,
          detail.isSimulated || ind.isSimulated ? 1 : 0,
          detail.verificationState === 'COMMUNITY_VERIFIED' ? 'GOOD' : 'NOT_ASSESSED',
          publisherUid,
          nowIso,
        );
      const row = this.db.db.prepare(`SELECT * FROM impact_records WHERE id = ?`).get(recId) as Record<string, unknown>;
      created.push(this.mapImpactRecord(row));
    }

    if (created.length > 0) {
      this.db.db
        .prepare(`UPDATE interventions SET published_impact_record_id = ?, updated_at = ? WHERE id = ?`)
        .run(created[0].id, nowIso, interventionId);
    }

    return created;
  }

  listEvidenceLinkOptions(): {
    reports: Array<{ id: string; title: string; category: string; status: string }>;
    recommendations: Array<{ id: string; title: string; priority: string }>;
    watersheds: Array<{ id: string; label: string }>;
    satelliteRuns: Array<{ id: string; status: string }>;
  } {
    const reports = this.db.listReportRows().slice(0, 50).map((r) => ({
      id: r.report.id,
      title: r.report.title,
      category: r.report.category,
      status: r.report.status,
    }));

    let recommendations: Array<{ id: string; title: string; priority: string }> = [];
    try {
      const recRows = this.db.db
        .prepare(`SELECT id, title, priority FROM recommendations ORDER BY created_at DESC LIMIT 30`)
        .all() as Array<Record<string, unknown>>;
      recommendations = recRows.map((r) => ({
        id: String(r.id),
        title: String(r.title),
        priority: String(r.priority || 'MEDIUM'),
      }));
    } catch {
      recommendations = [];
    }

    let watersheds: Array<{ id: string; label: string }> = [];
    try {
      const wsRows = this.db.db
        .prepare(`SELECT watershed_id, label FROM hydrology_watersheds ORDER BY rowid DESC LIMIT 30`)
        .all() as Array<Record<string, unknown>>;
      watersheds = wsRows.map((r) => ({ id: String(r.watershed_id), label: String(r.label || r.watershed_id) }));
    } catch {
      watersheds = [];
    }

    let satelliteRuns: Array<{ id: string; status: string }> = [];
    try {
      const satRows = this.db.db
        .prepare(`SELECT id, status FROM satellite_analysis_runs ORDER BY created_at DESC LIMIT 30`)
        .all() as Array<Record<string, unknown>>;
      satelliteRuns = satRows.map((r) => ({ id: String(r.id), status: String(r.status || 'COMPLETED') }));
    } catch {
      satelliteRuns = [];
    }

    return { reports, recommendations, watersheds, satelliteRuns };
  }

  private touchIntervention(id: string): void {
    this.db.db.prepare(`UPDATE interventions SET updated_at = ? WHERE id = ?`).run(new Date().toISOString(), id);
  }
}
