import crypto from 'node:crypto';
import type { Request, Response, Router } from 'express';
import { Router as createRouter } from 'express';
import type { Role } from '../../app/roles';
import type { BackendDatabase } from '../db';
import { LedgerService } from '../ledger/ledgerService';
import {
  canTransitionStage,
  computeIndicatorDelta,
  formatParticipantPrivacySummary,
  neutralizeCsvCell,
} from '../../features/interventions/interventionLogic';
import { InterventionRepository } from './interventionRepository';
import {
  VALID_F16_CATEGORIES,
  VALID_F16_STAGES,
  VALID_F16_VERIFICATION_STATES,
  type CreateInterventionInput,
  type F16Stage,
  type F16VerificationState,
} from './interventionTypes';
import type { EnvironmentalCategory, Origin } from '../../data/types';

type AuthMiddlewareBundle = {
  authenticate: (req: Request, res: Response, next: () => void) => Promise<void> | void;
  requireVerifiedEmail: (req: Request, res: Response, next: () => void) => void;
  requireRoles: (roles: Role[]) => (req: Request, res: Response, next: () => void) => void;
};

function isValidId(raw: string): boolean {
  return raw.length >= 1 && raw.length <= 128 && /^[a-zA-Z0-9._-]+$/.test(raw);
}

function canEditIntervention(
  detail: { ownerUid: string; leadUid: string },
  uid: string,
  roles: Role[],
): boolean {
  return roles.includes('admin') || detail.leadUid === uid || detail.ownerUid === uid;
}

export function createInterventionRouter(db: BackendDatabase, auth: AuthMiddlewareBundle): Router {
  const router = createRouter();
  const repo = new InterventionRepository(db);
  const ledgerService = new LedgerService(db);

  // Public status metadata
  router.get('/status', (_req: Request, res: Response) => {
    res.json({
      ok: true,
      service: 'ecosphere-intervention-tracker-f16',
      version: '1.0.0',
      stages: VALID_F16_STAGES,
      verificationStates: VALID_F16_VERIFICATION_STATES,
      categories: VALID_F16_CATEGORIES,
      timestamp: new Date().toISOString(),
    });
  });

  // Published impact records (consumed by Impact Tracker / F06)
  router.get('/impact-records', (req: Request, res: Response) => {
    const limit = Number(req.query.limit || 100);
    res.json({ ok: true, records: repo.listAllImpactRecords(limit) });
  });

  // All remaining endpoints require authenticated verified users
  router.use(auth.authenticate, auth.requireVerifiedEmail);

  router.get('/evidence-options', (_req: Request, res: Response) => {
    res.json({ ok: true, options: repo.listEvidenceLinkOptions() });
  });

  router.get('/', (req: Request, res: Response) => {
    const p = req.principal!;
    const result = repo.listInterventions(p.uid, {
      q: typeof req.query.q === 'string' ? req.query.q : undefined,
      stage: typeof req.query.stage === 'string' && req.query.stage ? req.query.stage : undefined,
      category: typeof req.query.category === 'string' && req.query.category ? req.query.category : undefined,
      area: typeof req.query.area === 'string' && req.query.area ? req.query.area : undefined,
      verification: typeof req.query.verification === 'string' && req.query.verification ? req.query.verification : undefined,
      involvedOnly: req.query.involvedOnly === 'true',
      includeDemo: req.query.includeDemo !== 'false',
      page: req.query.page ? Number(req.query.page) : 1,
      limit: req.query.limit ? Number(req.query.limit) : 50,
    });
    res.json({ ok: true, ...result });
  });

  router.post('/', (req: Request, res: Response) => {
    const p = req.principal!;
    const b = req.body ?? {};
    const title = typeof b.title === 'string' ? b.title.trim() : '';
    const category = String(b.category || '').toLowerCase() as EnvironmentalCategory;
    const problem = typeof b.problem === 'string' ? b.problem.trim() : '';
    const action = typeof b.action === 'string' ? b.action.trim() : '';
    const safetyPermissions = typeof b.safetyPermissions === 'string' ? b.safetyPermissions.trim() : '';
    const locationLabel = typeof b.locationLabel === 'string' ? b.locationLabel.trim() : '';
    const start = typeof b.start === 'string' ? b.start.trim() : '';
    const end = typeof b.end === 'string' ? b.end.trim() : '';
    const milestones = Array.isArray(b.milestones) ? b.milestones : [];
    const indicators = Array.isArray(b.indicators) ? b.indicators : [];

    if (!VALID_F16_CATEGORIES.includes(category)) {
      res.status(400).json({ ok: false, error: { code: 'INVALID_CATEGORY', message: 'Choose a valid environmental category.' } });
      return;
    }
    if (title.length < 4) {
      res.status(400).json({ ok: false, error: { code: 'INVALID_TITLE', message: 'Title must be at least 4 characters.' } });
      return;
    }
    if (problem.length < 10) {
      res.status(400).json({ ok: false, error: { code: 'INVALID_PROBLEM', message: 'Problem description must be at least 10 characters.' } });
      return;
    }
    if (action.length < 10) {
      res.status(400).json({ ok: false, error: { code: 'INVALID_ACTION', message: 'Proposed action must be at least 10 characters.' } });
      return;
    }
    if (safetyPermissions.length < 5) {
      res.status(400).json({ ok: false, error: { code: 'INVALID_SAFETY', message: 'Safety and permissions notes are required.' } });
      return;
    }
    if (locationLabel.length < 3) {
      res.status(400).json({ ok: false, error: { code: 'INVALID_LOCATION', message: 'Target location or area label is required.' } });
      return;
    }
    if (!start || !end || end < start) {
      res.status(400).json({ ok: false, error: { code: 'INVALID_TIMELINE', message: 'Valid start and end dates are required (end >= start).' } });
      return;
    }
    const validMilestones = milestones.filter((m: any) => m && typeof m.title === 'string' && m.title.trim() && typeof m.dueDate === 'string' && m.dueDate.trim());
    if (validMilestones.length === 0) {
      res.status(400).json({ ok: false, error: { code: 'MISSING_MILESTONE', message: 'At least one milestone with title and due date is required.' } });
      return;
    }
    const validIndicators = indicators.filter((i: any) => i && typeof i.name === 'string' && i.name.trim() && typeof i.unit === 'string' && i.unit.trim() && typeof i.method === 'string' && i.method.trim());
    if (validIndicators.length === 0) {
      res.status(400).json({ ok: false, error: { code: 'MISSING_INDICATOR', message: 'At least one indicator with name, unit, and method is required.' } });
      return;
    }

    const lat = b.lat !== undefined && b.lat !== null && b.lat !== '' ? Number(b.lat) : null;
    const lng = b.lng !== undefined && b.lng !== null && b.lng !== '' ? Number(b.lng) : null;
    if ((lat !== null && (!Number.isFinite(lat) || lat < -90 || lat > 90)) || (lng !== null && (!Number.isFinite(lng) || lng < -180 || lng > 180))) {
      res.status(400).json({ ok: false, error: { code: 'INVALID_COORDINATES', message: 'Latitude must be [-90, 90] and longitude [-180, 180].' } });
      return;
    }

    const input: CreateInterventionInput = {
      title,
      category,
      problem,
      action,
      expectedOutcome: typeof b.expectedOutcome === 'string' ? b.expectedOutcome : '',
      safetyPermissions,
      linkedEvidence: Array.isArray(b.linkedEvidence) ? b.linkedEvidence.map(String).filter(Boolean) : [],
      linkedRecommendationId: typeof b.linkedRecommendationId === 'string' && b.linkedRecommendationId.trim() ? b.linkedRecommendationId.trim() : null,
      f04WatershedId: typeof b.f04WatershedId === 'string' && b.f04WatershedId.trim() ? b.f04WatershedId.trim() : null,
      f04AnalysisRunId: typeof b.f04AnalysisRunId === 'string' && b.f04AnalysisRunId.trim() ? b.f04AnalysisRunId.trim() : null,
      f03AnalysisRunId: typeof b.f03AnalysisRunId === 'string' && b.f03AnalysisRunId.trim() ? b.f03AnalysisRunId.trim() : null,
      locationLabel,
      areaCode: typeof b.areaCode === 'string' && b.areaCode.trim() ? b.areaCode.trim() : null,
      lat,
      lng,
      precisionM: typeof b.precisionM === 'number' && Number.isFinite(b.precisionM) ? b.precisionM : null,
      isApproximate: Boolean(b.isApproximate),
      leadUid: typeof b.leadUid === 'string' && b.leadUid.trim() ? b.leadUid.trim() : p.uid,
      leadDisplay: typeof b.leadDisplay === 'string' && b.leadDisplay.trim() ? b.leadDisplay.trim() : p.displayName,
      participants: Array.isArray(b.participants) ? b.participants : [],
      resources: Array.isArray(b.resources) ? b.resources : [],
      start,
      end,
      milestones: validMilestones,
      indicators: validIndicators.map((i: any) => ({
        name: String(i.name).trim(),
        unit: String(i.unit).trim(),
        method: String(i.method).trim(),
        before: i.before !== undefined && i.before !== null && i.before !== '' && Number.isFinite(Number(i.before)) ? Number(i.before) : null,
        origin: (i.origin as Origin) || 'COMMUNITY_REPORTED',
        notes: typeof i.notes === 'string' ? i.notes : '',
      })),
      submitProposal: Boolean(b.submitProposal),
      limitationsNotes: typeof b.limitationsNotes === 'string' ? b.limitationsNotes : '',
    };

    let created!: ReturnType<InterventionRepository['createIntervention']>;
    db.runTransaction(() => {
      created = repo.createIntervention(input, { uid: p.uid, displayName: p.displayName });
      ledgerService.recordIntegrationEvent(
        {
          idempotencyKey: `intervention:${created.id}:v1:CREATED`,
          eventType: 'INTERVENTION_CREATED',
          sourceType: 'intervention',
          sourceRecordId: created.id,
          actorId: p.uid,
          actorRole: p.roles[0] || 'member',
          occurredAt: created.createdAt,
          payload: {
            interventionId: created.id,
            title: created.title,
            category: created.category,
            stage: created.stage,
            linkedEvidenceCount: created.linkedEvidence.length,
          },
        },
        { insideTransaction: true },
      );
      db.appendAuditEvent({
        id: `aud-${crypto.randomUUID().slice(0, 10)}`,
        actorUid: p.uid,
        actorDisplay: p.displayName,
        action: 'INTERVENTION_CREATED',
        targetType: 'intervention',
        targetId: created.id,
        reason: `Created intervention in stage ${created.stage}`,
        metadata: { category: created.category, linkedEvidence: created.linkedEvidence },
        createdAt: created.createdAt,
      });
    });

    res.status(201).json({
      ok: true,
      message: created.stage === 'PROPOSED' ? 'Proposal submitted.' : 'Intervention draft saved.',
      intervention: created,
    });
  });

  router.get('/:id', (req: Request, res: Response) => {
    const id = req.params.id;
    if (!isValidId(id)) {
      res.status(400).json({ ok: false, error: { code: 'INVALID_ID', message: 'Invalid intervention ID.' } });
      return;
    }
    const detail = repo.getInterventionDetail(id, req.principal!.uid);
    if (!detail) {
      res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'Intervention not found.' } });
      return;
    }
    res.json({ ok: true, intervention: detail });
  });

  router.patch('/:id', (req: Request, res: Response) => {
    const p = req.principal!;
    const detail = repo.getInterventionDetail(req.params.id, p.uid);
    if (!detail) {
      res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'Intervention not found.' } });
      return;
    }
    if (!canEditIntervention(detail, p.uid, p.roles)) {
      res.status(403).json({ ok: false, error: { code: 'FORBIDDEN', message: 'Only the intervention lead or an administrator can edit this record.' } });
      return;
    }
    const b = req.body ?? {};
    const lat = b.lat !== undefined ? (b.lat === null || b.lat === '' ? null : Number(b.lat)) : undefined;
    const lng = b.lng !== undefined ? (b.lng === null || b.lng === '' ? null : Number(b.lng)) : undefined;
    if ((typeof lat === 'number' && (!Number.isFinite(lat) || lat < -90 || lat > 90)) || (typeof lng === 'number' && (!Number.isFinite(lng) || lng < -180 || lng > 180))) {
      res.status(400).json({ ok: false, error: { code: 'INVALID_COORDINATES', message: 'Coordinates out of valid WGS84 bounds.' } });
      return;
    }

    repo.updateInterventionMeta(detail.id, {
      title: typeof b.title === 'string' ? b.title : undefined,
      problem: typeof b.problem === 'string' ? b.problem : undefined,
      action: typeof b.action === 'string' ? b.action : undefined,
      expectedOutcome: typeof b.expectedOutcome === 'string' ? b.expectedOutcome : undefined,
      safetyPermissions: typeof b.safetyPermissions === 'string' ? b.safetyPermissions : undefined,
      locationLabel: typeof b.locationLabel === 'string' ? b.locationLabel : undefined,
      areaCode: b.areaCode !== undefined ? (b.areaCode ? String(b.areaCode) : null) : undefined,
      lat,
      lng,
      start: typeof b.start === 'string' ? b.start : undefined,
      end: typeof b.end === 'string' ? b.end : undefined,
      leadUid: typeof b.leadUid === 'string' && b.leadUid.trim() ? b.leadUid.trim() : undefined,
      leadDisplay: typeof b.leadDisplay === 'string' && b.leadDisplay.trim() ? b.leadDisplay.trim() : undefined,
      lessonsLearned: typeof b.lessonsLearned === 'string' ? b.lessonsLearned : undefined,
      unmeasurableNotes: typeof b.unmeasurableNotes === 'string' ? b.unmeasurableNotes : undefined,
      limitationsNotes: typeof b.limitationsNotes === 'string' ? b.limitationsNotes : undefined,
      linkedEvidence: Array.isArray(b.linkedEvidence) ? b.linkedEvidence.map(String).filter(Boolean) : undefined,
    });
    res.json({ ok: true, intervention: repo.getInterventionDetail(detail.id, p.uid) });
  });

  // Lifecycle stage transitions (§12.16)
  router.post('/:id/stage', (req: Request, res: Response) => {
    const p = req.principal!;
    const detail = repo.getInterventionDetail(req.params.id, p.uid);
    if (!detail) {
      res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'Intervention not found.' } });
      return;
    }

    const nextStage = String(req.body?.stage || '').toUpperCase() as F16Stage;
    const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : '';

    if (!VALID_F16_STAGES.includes(nextStage)) {
      res.status(400).json({ ok: false, error: { code: 'INVALID_STAGE', message: 'Invalid lifecycle stage.' } });
      return;
    }
    if (!canTransitionStage(detail.stage, nextStage)) {
      res.status(409).json({
        ok: false,
        error: { code: 'INVALID_TRANSITION', message: `Cannot transition from ${detail.stage} to ${nextStage}.` },
      });
      return;
    }

    if (nextStage === 'APPROVED') {
      if (!p.roles.includes('reviewer') && !p.roles.includes('admin')) {
        res.status(403).json({
          ok: false,
          error: { code: 'FORBIDDEN_APPROVAL', message: 'Only a Reviewer or Administrator can approve an intervention proposal.' },
        });
        return;
      }
      if (repo.isParticipantOrLead(detail.id, p.uid)) {
        res.status(403).json({
          ok: false,
          error: { code: 'CONFLICT_OF_INTEREST', message: 'Participants and intervention leads cannot approve their own proposal.' },
        });
        return;
      }
    } else if (!canEditIntervention(detail, p.uid, p.roles)) {
      res.status(403).json({
        ok: false,
        error: { code: 'FORBIDDEN', message: 'Only the intervention lead or an administrator can change this stage.' },
      });
      return;
    }

    if (nextStage === 'CANCELLED' && reason.length < 5) {
      res.status(400).json({
        ok: false,
        error: { code: 'CANCEL_REASON_REQUIRED', message: 'Provide a cancellation reason (at least 5 characters). The record will be retained.' },
      });
      return;
    }

    const ledgerEventMap: Record<F16Stage, 'INTERVENTION_APPROVED' | 'INTERVENTION_STARTED' | 'INTERVENTION_COMPLETED' | 'INTERVENTION_CANCELLED' | 'INTERVENTION_UPDATED'> = {
      DRAFT: 'INTERVENTION_UPDATED',
      PROPOSED: 'INTERVENTION_UPDATED',
      APPROVED: 'INTERVENTION_APPROVED',
      IN_PROGRESS: 'INTERVENTION_STARTED',
      PAUSED: 'INTERVENTION_UPDATED',
      COMPLETED: 'INTERVENTION_COMPLETED',
      CANCELLED: 'INTERVENTION_CANCELLED',
    };

    const nowIso = new Date().toISOString();
    db.runTransaction(() => {
      repo.updateStage(detail.id, nextStage, nextStage === 'CANCELLED' ? reason : null);
      repo.addUpdate(
        detail.id,
        p.uid,
        p.displayName,
        nextStage === 'CANCELLED' ? 'CANCELLED' : 'STAGE_CHANGE',
        `Stage changed from ${detail.stage} to ${nextStage}.${reason ? ` Reason: ${reason}` : ''}`,
      );
      ledgerService.recordIntegrationEvent(
        {
          idempotencyKey: `intervention:${detail.id}:v${detail.version + 1}:${nextStage}`,
          eventType: ledgerEventMap[nextStage],
          sourceType: 'intervention',
          sourceRecordId: detail.id,
          actorId: p.uid,
          actorRole: p.roles[0] || 'member',
          occurredAt: nowIso,
          payload: {
            interventionId: detail.id,
            previousStage: detail.stage,
            nextStage,
            reason: reason || undefined,
          },
        },
        { insideTransaction: true },
      );
    });

    const msg =
      nextStage === 'PROPOSED'
        ? 'Proposal submitted.'
        : nextStage === 'APPROVED'
          ? 'Intervention proposal approved.'
          : nextStage === 'CANCELLED'
            ? 'Intervention cancelled and retained in history.'
            : `Stage updated to ${nextStage}.`;

    res.json({ ok: true, message: msg, intervention: repo.getInterventionDetail(detail.id, p.uid) });
  });

  // Milestones
  router.post('/:id/milestones', (req: Request, res: Response) => {
    const p = req.principal!;
    const detail = repo.getInterventionDetail(req.params.id, p.uid);
    if (!detail) {
      res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'Intervention not found.' } });
      return;
    }
    if (!canEditIntervention(detail, p.uid, p.roles)) {
      res.status(403).json({ ok: false, error: { code: 'FORBIDDEN', message: 'Only lead or admin can manage milestones.' } });
      return;
    }
    const title = String(req.body?.title || '').trim();
    const dueDate = String(req.body?.dueDate || '').trim();
    if (!title || !dueDate) {
      res.status(400).json({ ok: false, error: { code: 'INVALID_MILESTONE', message: 'Title and due date are required.' } });
      return;
    }
    const ms = repo.addMilestone(detail.id, {
      title,
      dueDate,
      ownerUid: typeof req.body?.ownerUid === 'string' ? req.body.ownerUid : p.uid,
      ownerDisplay: String(req.body?.ownerDisplay || detail.leadDisplay).trim(),
    });
    repo.addUpdate(detail.id, p.uid, p.displayName, 'MILESTONE', `Added milestone: "${ms.title}" (due ${ms.dueDate}).`);
    res.status(201).json({ ok: true, milestone: ms, intervention: repo.getInterventionDetail(detail.id, p.uid) });
  });

  router.patch('/:id/milestones/:msId', (req: Request, res: Response) => {
    const p = req.principal!;
    const detail = repo.getInterventionDetail(req.params.id, p.uid);
    if (!detail) {
      res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'Intervention not found.' } });
      return;
    }
    if (!canEditIntervention(detail, p.uid, p.roles)) {
      res.status(403).json({ ok: false, error: { code: 'FORBIDDEN', message: 'Only lead or admin can update milestones.' } });
      return;
    }
    const updated = repo.updateMilestone(detail.id, req.params.msId, {
      title: typeof req.body?.title === 'string' ? req.body.title : undefined,
      dueDate: typeof req.body?.dueDate === 'string' ? req.body.dueDate : undefined,
      ownerDisplay: typeof req.body?.ownerDisplay === 'string' ? req.body.ownerDisplay : undefined,
      completed: typeof req.body?.completed === 'boolean' ? req.body.completed : undefined,
    });
    if (!updated) {
      res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'Milestone not found.' } });
      return;
    }
    if (typeof req.body?.completed === 'boolean') {
      repo.addUpdate(
        detail.id,
        p.uid,
        p.displayName,
        'MILESTONE',
        `Milestone "${updated.title}" marked ${updated.completed ? 'completed' : 'open'}.`,
      );
    }
    res.json({ ok: true, milestone: updated, intervention: repo.getInterventionDetail(detail.id, p.uid) });
  });

  router.delete('/:id/milestones/:msId', (req: Request, res: Response) => {
    const p = req.principal!;
    const detail = repo.getInterventionDetail(req.params.id, p.uid);
    if (!detail) {
      res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'Intervention not found.' } });
      return;
    }
    if (!canEditIntervention(detail, p.uid, p.roles)) {
      res.status(403).json({ ok: false, error: { code: 'FORBIDDEN', message: 'Only lead or admin can delete milestones.' } });
      return;
    }
    repo.deleteMilestone(detail.id, req.params.msId);
    res.json({ ok: true, intervention: repo.getInterventionDetail(detail.id, p.uid) });
  });

  // Participants (join self OR lead/admin invites)
  router.post('/:id/participants', (req: Request, res: Response) => {
    const p = req.principal!;
    const detail = repo.getInterventionDetail(req.params.id, p.uid);
    if (!detail) {
      res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'Intervention not found.' } });
      return;
    }
    const isSelfJoin = !req.body?.userUid || req.body.userUid === p.uid;
    if (!isSelfJoin && !canEditIntervention(detail, p.uid, p.roles)) {
      res.status(403).json({ ok: false, error: { code: 'FORBIDDEN', message: 'Only lead or admin can invite other participants.' } });
      return;
    }
    const userUid = isSelfJoin ? p.uid : String(req.body.userUid).trim();
    const displayName = isSelfJoin ? p.displayName : String(req.body?.displayName || '').trim();
    if (!displayName) {
      res.status(400).json({ ok: false, error: { code: 'INVALID_NAME', message: 'Participant display name is required.' } });
      return;
    }
    const part = repo.addParticipant(detail.id, userUid, displayName, isSelfJoin ? 'PARTICIPANT' : 'INVITED');
    res.status(201).json({ ok: true, participant: part, intervention: repo.getInterventionDetail(detail.id, p.uid) });
  });

  router.delete('/:id/participants/:userUid', (req: Request, res: Response) => {
    const p = req.principal!;
    const detail = repo.getInterventionDetail(req.params.id, p.uid);
    if (!detail) {
      res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'Intervention not found.' } });
      return;
    }
    const targetUid = req.params.userUid;
    if (targetUid !== p.uid && !canEditIntervention(detail, p.uid, p.roles)) {
      res.status(403).json({ ok: false, error: { code: 'FORBIDDEN', message: 'Cannot remove another participant.' } });
      return;
    }
    repo.removeParticipant(detail.id, targetUid);
    res.json({ ok: true, intervention: repo.getInterventionDetail(detail.id, p.uid) });
  });

  // Resources
  router.post('/:id/resources', (req: Request, res: Response) => {
    const p = req.principal!;
    const detail = repo.getInterventionDetail(req.params.id, p.uid);
    if (!detail) {
      res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'Intervention not found.' } });
      return;
    }
    if (!canEditIntervention(detail, p.uid, p.roles)) {
      res.status(403).json({ ok: false, error: { code: 'FORBIDDEN', message: 'Only lead or admin can manage resources.' } });
      return;
    }
    const item = String(req.body?.item || '').trim();
    const quantityPlanned = String(req.body?.quantityPlanned || '').trim();
    if (!item || !quantityPlanned) {
      res.status(400).json({ ok: false, error: { code: 'INVALID_RESOURCE', message: 'Resource item and planned quantity are required.' } });
      return;
    }
    const r = repo.addResource(detail.id, {
      item,
      quantityPlanned,
      quantityUsed: req.body?.quantityUsed ? String(req.body.quantityUsed).trim() : null,
      status: req.body?.status === 'CONFIRMED' ? 'CONFIRMED' : 'ESTIMATED',
      notes: typeof req.body?.notes === 'string' ? req.body.notes : '',
    });
    res.status(201).json({ ok: true, resource: r, intervention: repo.getInterventionDetail(detail.id, p.uid) });
  });

  router.patch('/:id/resources/:resId', (req: Request, res: Response) => {
    const p = req.principal!;
    const detail = repo.getInterventionDetail(req.params.id, p.uid);
    if (!detail) {
      res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'Intervention not found.' } });
      return;
    }
    if (!canEditIntervention(detail, p.uid, p.roles)) {
      res.status(403).json({ ok: false, error: { code: 'FORBIDDEN', message: 'Only lead or admin can update resources.' } });
      return;
    }
    const updated = repo.updateResource(detail.id, req.params.resId, {
      item: typeof req.body?.item === 'string' ? req.body.item : undefined,
      quantityPlanned: typeof req.body?.quantityPlanned === 'string' ? req.body.quantityPlanned : undefined,
      quantityUsed: req.body?.quantityUsed !== undefined ? (req.body.quantityUsed ? String(req.body.quantityUsed).trim() : null) : undefined,
      status: req.body?.status === 'CONFIRMED' || req.body?.status === 'ESTIMATED' ? req.body.status : undefined,
      notes: typeof req.body?.notes === 'string' ? req.body.notes : undefined,
    });
    if (!updated) {
      res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'Resource not found.' } });
      return;
    }
    res.json({ ok: true, resource: updated, intervention: repo.getInterventionDetail(detail.id, p.uid) });
  });

  router.delete('/:id/resources/:resId', (req: Request, res: Response) => {
    const p = req.principal!;
    const detail = repo.getInterventionDetail(req.params.id, p.uid);
    if (!detail) {
      res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'Intervention not found.' } });
      return;
    }
    if (!canEditIntervention(detail, p.uid, p.roles)) {
      res.status(403).json({ ok: false, error: { code: 'FORBIDDEN', message: 'Only lead or admin can delete resources.' } });
      return;
    }
    repo.deleteResource(detail.id, req.params.resId);
    res.json({ ok: true, intervention: repo.getInterventionDetail(detail.id, p.uid) });
  });

  // Indicators (never coerces missing to 0)
  router.post('/:id/indicators', (req: Request, res: Response) => {
    const p = req.principal!;
    const detail = repo.getInterventionDetail(req.params.id, p.uid);
    if (!detail) {
      res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'Intervention not found.' } });
      return;
    }
    if (!canEditIntervention(detail, p.uid, p.roles)) {
      res.status(403).json({ ok: false, error: { code: 'FORBIDDEN', message: 'Only lead or admin can add indicators.' } });
      return;
    }
    const name = String(req.body?.name || '').trim();
    const unit = String(req.body?.unit || '').trim();
    const method = String(req.body?.method || '').trim();
    if (!name || !unit || !method) {
      res.status(400).json({ ok: false, error: { code: 'INVALID_INDICATOR', message: 'Name, unit, and collection method are required.' } });
      return;
    }
    const parseNullableNum = (v: unknown): number | null => {
      if (v === null || v === undefined || v === '') return null;
      const n = Number(v);
      return Number.isFinite(n) ? n : null;
    };
    const ind = repo.addIndicator(detail.id, {
      name,
      unit,
      method,
      before: parseNullableNum(req.body?.before),
      after: parseNullableNum(req.body?.after),
      origin: (req.body?.origin as Origin) || 'COMMUNITY_REPORTED',
      notes: typeof req.body?.notes === 'string' ? req.body.notes : '',
    });
    res.status(201).json({ ok: true, indicator: ind, intervention: repo.getInterventionDetail(detail.id, p.uid) });
  });

  router.patch('/:id/indicators/:indId', (req: Request, res: Response) => {
    const p = req.principal!;
    const detail = repo.getInterventionDetail(req.params.id, p.uid);
    if (!detail) {
      res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'Intervention not found.' } });
      return;
    }
    if (!canEditIntervention(detail, p.uid, p.roles)) {
      res.status(403).json({ ok: false, error: { code: 'FORBIDDEN', message: 'Only lead or admin can update indicator values.' } });
      return;
    }
    const parsePatchNum = (v: unknown): number | null | undefined => {
      if (v === undefined) return undefined;
      if (v === null || v === '') return null;
      const n = Number(v);
      if (!Number.isFinite(n)) return null;
      return n;
    };
    const updated = repo.updateIndicator(detail.id, req.params.indId, {
      name: typeof req.body?.name === 'string' ? req.body.name : undefined,
      unit: typeof req.body?.unit === 'string' ? req.body.unit : undefined,
      method: typeof req.body?.method === 'string' ? req.body.method : undefined,
      before: parsePatchNum(req.body?.before),
      after: parsePatchNum(req.body?.after),
      origin: typeof req.body?.origin === 'string' ? (req.body.origin as Origin) : undefined,
      notes: typeof req.body?.notes === 'string' ? req.body.notes : undefined,
    });
    if (!updated) {
      res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'Indicator not found.' } });
      return;
    }
    res.json({ ok: true, indicator: updated, intervention: repo.getInterventionDetail(detail.id, p.uid) });
  });

  router.delete('/:id/indicators/:indId', (req: Request, res: Response) => {
    const p = req.principal!;
    const detail = repo.getInterventionDetail(req.params.id, p.uid);
    if (!detail) {
      res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'Intervention not found.' } });
      return;
    }
    if (!canEditIntervention(detail, p.uid, p.roles)) {
      res.status(403).json({ ok: false, error: { code: 'FORBIDDEN', message: 'Only lead or admin can delete indicators.' } });
      return;
    }
    repo.deleteIndicator(detail.id, req.params.indId);
    res.json({ ok: true, intervention: repo.getInterventionDetail(detail.id, p.uid) });
  });

  // Progress updates (lead, admin, or participant)
  router.post('/:id/updates', (req: Request, res: Response) => {
    const p = req.principal!;
    const detail = repo.getInterventionDetail(req.params.id, p.uid);
    if (!detail) {
      res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'Intervention not found.' } });
      return;
    }
    if (!canEditIntervention(detail, p.uid, p.roles) && !repo.isParticipantOrLead(detail.id, p.uid)) {
      res.status(403).json({ ok: false, error: { code: 'FORBIDDEN', message: 'Join this intervention or act as lead/admin to post updates.' } });
      return;
    }
    const message = String(req.body?.message || '').trim();
    if (message.length < 3) {
      res.status(400).json({ ok: false, error: { code: 'INVALID_UPDATE', message: 'Update message must be at least 3 characters.' } });
      return;
    }
    const upd = repo.addUpdate(detail.id, p.uid, p.displayName, 'UPDATE', message);
    res.status(201).json({ ok: true, update: upd, intervention: repo.getInterventionDetail(detail.id, p.uid) });
  });

  // Evidence attachment (reusing canonical intervention_evidence table)
  router.post('/:id/evidence', (req: Request, res: Response) => {
    const p = req.principal!;
    const detail = repo.getInterventionDetail(req.params.id, p.uid);
    if (!detail) {
      res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'Intervention not found.' } });
      return;
    }
    if (!canEditIntervention(detail, p.uid, p.roles)) {
      res.status(403).json({ ok: false, error: { code: 'FORBIDDEN', message: 'Only lead or admin can attach evidence.' } });
      return;
    }
    const title = String(req.body?.title || '').trim();
    if (!title) {
      res.status(400).json({ ok: false, error: { code: 'INVALID_TITLE', message: 'Evidence title is required.' } });
      return;
    }
    const ev = repo.addEvidence(detail.id, p.uid, {
      evidenceType: String(req.body?.evidenceType || 'DOCUMENT'),
      title,
      description: String(req.body?.description || ''),
      sourceRef: req.body?.sourceRef ? String(req.body.sourceRef) : null,
      sha256: req.body?.sha256 ? String(req.body.sha256) : null,
      capturedAt: req.body?.capturedAt ? String(req.body.capturedAt) : null,
    });
    repo.addUpdate(detail.id, p.uid, p.displayName, 'EVIDENCE_ADDED', `Attached evidence: "${ev.title}" (${ev.evidenceType}).`);
    res.status(201).json({ ok: true, evidence: ev, intervention: repo.getInterventionDetail(detail.id, p.uid) });
  });

  // Submit outcome for verification (moves verification_state to UNDER_REVIEW)
  router.post('/:id/submit-outcome', (req: Request, res: Response) => {
    const p = req.principal!;
    const detail = repo.getInterventionDetail(req.params.id, p.uid);
    if (!detail) {
      res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'Intervention not found.' } });
      return;
    }
    if (!canEditIntervention(detail, p.uid, p.roles)) {
      res.status(403).json({ ok: false, error: { code: 'FORBIDDEN', message: 'Only the intervention lead or an admin can submit outcomes for verification.' } });
      return;
    }
    if (detail.stage === 'CANCELLED' || detail.stage === 'DRAFT') {
      res.status(409).json({
        ok: false,
        error: { code: 'INVALID_STAGE', message: 'Draft or cancelled interventions cannot be submitted for outcome verification.' },
      });
      return;
    }
    const lessons = typeof req.body?.lessonsLearned === 'string' ? req.body.lessonsLearned.trim() : detail.lessonsLearned;
    const unmeasurable = typeof req.body?.unmeasurableNotes === 'string' ? req.body.unmeasurableNotes.trim() : detail.unmeasurableNotes;
    const limitations = typeof req.body?.limitationsNotes === 'string' ? req.body.limitationsNotes.trim() : detail.limitationsNotes;

    if (!detail.hasAfterData && !unmeasurable) {
      res.status(400).json({
        ok: false,
        error: {
          code: 'AFTER_DATA_OR_EXPLANATION_REQUIRED',
          message: 'Record at least one after-value indicator measurement or explain what could not be measured before submitting.',
        },
      });
      return;
    }

    db.runTransaction(() => {
      repo.updateInterventionMeta(detail.id, {
        lessonsLearned: lessons,
        unmeasurableNotes: unmeasurable,
        limitationsNotes: limitations,
      });
      repo.updateVerificationState(detail.id, 'UNDER_REVIEW');
      repo.addUpdate(
        detail.id,
        p.uid,
        p.displayName,
        'OUTCOME_SUBMITTED',
        detail.hasAfterData
          ? 'Outcome submitted for independent verification.'
          : 'Outcome submitted for verification with explicit "Not measured" explanation.',
      );
      ledgerService.recordIntegrationEvent(
        {
          idempotencyKey: `intervention:${detail.id}:v${detail.version + 2}:OUTCOME_SUBMITTED`,
          eventType: 'INTERVENTION_UPDATED',
          sourceType: 'intervention',
          sourceRecordId: detail.id,
          actorId: p.uid,
          actorRole: p.roles[0] || 'member',
          occurredAt: new Date().toISOString(),
          payload: {
            interventionId: detail.id,
            action: 'OUTCOME_SUBMITTED',
            hasAfterData: detail.hasAfterData,
          },
        },
        { insideTransaction: true },
      );
    });

    res.json({
      ok: true,
      message: 'Outcome submitted for verification.',
      intervention: repo.getInterventionDetail(detail.id, p.uid),
    });
  });

  // Independent Verification Decision (Reviewer/Admin ONLY; never participant or lead)
  router.post('/:id/verify', (req: Request, res: Response) => {
    const p = req.principal!;
    if (!p.roles.includes('reviewer') && !p.roles.includes('admin')) {
      res.status(403).json({ ok: false, error: { code: 'FORBIDDEN_VERIFICATION', message: 'Only a Reviewer or Administrator can verify outcomes.' } });
      return;
    }
    const detail = repo.getInterventionDetail(req.params.id, p.uid);
    if (!detail) {
      res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'Intervention not found.' } });
      return;
    }
    if (repo.isParticipantOrLead(detail.id, p.uid)) {
      res.status(403).json({
        ok: false,
        error: { code: 'CONFLICT_OF_INTEREST', message: 'Participants, creators, and leads cannot verify their own intervention outcome.' },
      });
      return;
    }
    const decision = String(req.body?.decision || '').toUpperCase() as F16VerificationState;
    const notes = typeof req.body?.notes === 'string' ? req.body.notes.trim() : '';
    if (!['COMMUNITY_VERIFIED', 'NEEDS_INFORMATION', 'NOT_VERIFIED'].includes(decision)) {
      res.status(400).json({ ok: false, error: { code: 'INVALID_DECISION', message: 'Decision must be COMMUNITY_VERIFIED, NEEDS_INFORMATION, or NOT_VERIFIED.' } });
      return;
    }
    if (notes.length < 10) {
      res.status(400).json({ ok: false, error: { code: 'NOTES_REQUIRED', message: 'Verification rationale must be at least 10 characters.' } });
      return;
    }

    const nowIso = new Date().toISOString();
    db.runTransaction(() => {
      repo.addVerification(detail.id, p.uid, p.displayName, decision, notes);
      repo.updateVerificationState(detail.id, decision);
      repo.addUpdate(detail.id, p.uid, p.displayName, 'VERIFICATION', `Verification decision: ${decision}. ${notes}`);
      ledgerService.recordIntegrationEvent(
        {
          idempotencyKey: `intervention:${detail.id}:verify:${Date.now()}`,
          eventType: 'VERIFICATION_DECISION_RECORDED',
          sourceType: 'intervention',
          sourceRecordId: detail.id,
          actorId: p.uid,
          actorRole: p.roles[0] || 'reviewer',
          occurredAt: nowIso,
          payload: { interventionId: detail.id, decision, notes },
        },
        { insideTransaction: true },
      );
    });

    res.json({ ok: true, intervention: repo.getInterventionDetail(detail.id, p.uid) });
  });

  // Publish verified intervention to Impact Tracker (impact_records table)
  router.post('/:id/publish-impact', (req: Request, res: Response) => {
    const p = req.principal!;
    if (!p.roles.includes('reviewer') && !p.roles.includes('admin')) {
      res.status(403).json({ ok: false, error: { code: 'FORBIDDEN_PUBLISH', message: 'Only a Reviewer or Administrator can publish verified outcomes to the Impact Tracker.' } });
      return;
    }
    const detail = repo.getInterventionDetail(req.params.id, p.uid);
    if (!detail) {
      res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'Intervention not found.' } });
      return;
    }
    if (detail.verificationState !== 'COMMUNITY_VERIFIED') {
      res.status(409).json({
        ok: false,
        error: { code: 'NOT_VERIFIED', message: 'Intervention outcome must be COMMUNITY_VERIFIED before publishing to the Impact Tracker.' },
      });
      return;
    }
    if (detail.publishedImpactRecords.length > 0) {
      res.json({ ok: true, records: detail.publishedImpactRecords, alreadyPublished: true, intervention: detail });
      return;
    }

    let created: ReturnType<InterventionRepository['publishToImpactTracker']> = [];
    db.runTransaction(() => {
      created = repo.publishToImpactTracker(detail.id, p.uid);
      repo.addUpdate(
        detail.id,
        p.uid,
        p.displayName,
        'IMPACT_PUBLISHED',
        `Published ${created.length} indicator record(s) to Impact Tracker.`,
      );
      ledgerService.recordIntegrationEvent(
        {
          idempotencyKey: `intervention:${detail.id}:publish-impact`,
          eventType: 'INTERVENTION_EVALUATED',
          sourceType: 'intervention',
          sourceRecordId: detail.id,
          actorId: p.uid,
          actorRole: p.roles[0] || 'reviewer',
          occurredAt: new Date().toISOString(),
          payload: { interventionId: detail.id, impactRecordIds: created.map((c) => c.id) },
        },
        { insideTransaction: true },
      );
    });

    res.status(201).json({
      ok: true,
      records: created,
      intervention: repo.getInterventionDetail(detail.id, p.uid),
    });
  });

  // Final Impact Report Export (JSON or formula-safe RFC 4180 CSV)
  router.get('/:id/report', (req: Request, res: Response) => {
    const p = req.principal!;
    const detail = repo.getInterventionDetail(req.params.id, p.uid);
    if (!detail) {
      res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'Intervention not found.' } });
      return;
    }
    const format = String(req.query.format || 'json').toLowerCase();
    const indicatorsWithDelta = detail.indicators.map((ind) => ({
      ...ind,
      delta: computeIndicatorDelta(ind.before, ind.after),
    }));

    const reportPayload = {
      generatedAt: new Date().toISOString(),
      interventionId: detail.id,
      title: detail.title,
      category: detail.category,
      stage: detail.stage,
      verificationState: detail.verificationState,
      location: { label: detail.locationLabel, lat: detail.lat, lng: detail.lng, areaCode: detail.areaCode },
      timeline: { start: detail.start, end: detail.end },
      problem: detail.problem,
      linkedEvidence: detail.linkedEvidence,
      action: detail.action,
      safetyPermissions: detail.safetyPermissions,
      participantsSummary: formatParticipantPrivacySummary(detail.participantsCount),
      participantsCount: detail.participantsCount,
      resourcesPlannedVsUsed: detail.resources.map((r) => ({
        item: r.item,
        planned: r.quantityPlanned,
        used: r.quantityUsed ?? 'Not recorded',
        status: r.status,
      })),
      indicators: indicatorsWithDelta,
      whatCouldNotBeMeasured: detail.unmeasurableNotes || (detail.hasAfterData ? 'All listed indicators recorded.' : 'Post-intervention values not yet measured.'),
      limitationsAndOtherCauses: detail.limitationsNotes || 'Post-intervention change alone does not prove causality; concurrent factors may contribute.',
      lessonsLearned: detail.lessonsLearned || 'None recorded.',
      verificationHistory: detail.verifications,
      milestonesCompleted: `${detail.milestonesCompleted} / ${detail.milestonesTotal}`,
    };

    if (format === 'csv') {
      const headers = ['indicator', 'unit', 'method', 'origin', 'before_value', 'after_value', 'delta_abs', 'delta_pct', 'status', 'stage', 'verification_state', 'limitations'];
      const lines = [headers.map(neutralizeCsvCell).join(',')];
      for (const ind of indicatorsWithDelta) {
        lines.push(
          [
            ind.name,
            ind.unit,
            ind.method,
            ind.origin,
            ind.before === null ? 'Not measured' : ind.before,
            ind.after === null ? 'Not measured' : ind.after,
            ind.delta.absolute === null ? 'Not measured' : ind.delta.absolute,
            ind.delta.percent === null ? 'Not measured' : `${ind.delta.percent}%`,
            ind.delta.status,
            detail.stage,
            detail.verificationState,
            reportPayload.limitationsAndOtherCauses,
          ]
            .map(neutralizeCsvCell)
            .join(','),
        );
      }
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${detail.id}-impact-report.csv"`);
      res.status(200).send(lines.join('\r\n'));
      return;
    }

    res.setHeader('Content-Disposition', `attachment; filename="${detail.id}-impact-report.json"`);
    res.json({ ok: true, report: reportPayload });
  });

  return router;
}
