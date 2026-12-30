import type { CommunityReportRecord, ReportStatus, VerificationChecklistItem } from '../../data/types';
import type { PersonaKey, Role } from '../../app/roles';
import { defaultReportService, type ReportService } from '../reports/reportService';
import type {
  VerificationCaseRecord,
  VerificationReviewRecord,
  EvidenceAssessmentRecord,
  TrustScoreRecord,
  VerificationAuditEventRecord,
  DisputeRecord,
  AnomalyFlagRecord,
  ReviewDecisionChoice,
  VerificationCriterionResult,
} from './verificationTypes';
import { assessReportEvidence } from './evidenceAssessmentEngine';
import { calculateEnvironmentalTrustScore } from './trustScoreEngine';
import { evaluateReviewerConsensus } from './consensusEngine';

export const VERIFICATION_STORE_KEY = 'ecosphere_verification_store_v1';

const SYSTEM_VIEWER = {
  isAuthenticated: true,
  personaKey: 'reviewer' as const,
  roles: ['reviewer' as const, 'admin' as const],
  displayName: 'System Reviewer',
};

function computeReportFingerprint(report: CommunityReportRecord): string {
  const evPart = (report.evidence || []).map((e) => `${e.id}:${e.sha256 || 'none'}`).join(',');
  const measPart = (report.measurements || [])
    .map((m) => `${m.id}:${m.parameter}:${m.value ?? 'null'}`)
    .join(',');
  return `${evPart}|${measPart}|${report.description?.length || 0}`;
}

export class VerificationService {
  private readonly reportService: ReportService;
  private readonly storageKey: string;
  private cases: Map<string, VerificationCaseRecord> = new Map();
  private reviews: Map<string, VerificationReviewRecord[]> = new Map(); // reportId -> reviews
  private assessments: Map<string, EvidenceAssessmentRecord> = new Map(); // reportId -> assessment
  private trustScores: Map<string, TrustScoreRecord> = new Map(); // reportId -> latest trustScore
  private trustScoreHistory: Map<string, TrustScoreRecord[]> = new Map(); // reportId -> version history
  private reportFingerprints: Map<string, string> = new Map(); // reportId -> evidence/measurement fingerprint
  private auditEvents: VerificationAuditEventRecord[] = [];
  private disputes: Map<string, DisputeRecord[]> = new Map(); // reportId -> disputes
  private anomalyFlags: Map<string, AnomalyFlagRecord[]> = new Map(); // reportId -> flags
  private listeners: Set<() => void> = new Set();
  private pendingReviewLocks: Set<string> = new Set();
  private suppressReportSync = false;
  private idCounter = 0;

  constructor(reportService: ReportService = defaultReportService, storageKey: string = VERIFICATION_STORE_KEY) {
    this.reportService = reportService;
    this.storageKey = storageKey;
    this.loadFromStorage();
    this.initializeFromReports();
    // Synchronize whenever reports are created or updated across phases
    this.reportService.subscribe(() => {
      if (!this.suppressReportSync) {
        this.initializeFromReports();
      }
    });
  }

  private nextId(prefix: string): string {
    this.idCounter += 1;
    const rand =
      typeof globalThis.crypto?.randomUUID === 'function'
        ? globalThis.crypto.randomUUID().slice(0, 8)
        : this.idCounter.toString(36);
    return `${prefix}-${Date.now().toString(36)}-${rand}-${this.idCounter}`;
  }

  private hasLocalStorage(): boolean {
    try {
      return typeof globalThis !== 'undefined' && typeof globalThis.localStorage !== 'undefined';
    } catch {
      return false;
    }
  }

  private loadFromStorage() {
    if (!this.hasLocalStorage()) return;
    try {
      const raw = globalThis.localStorage.getItem(this.storageKey);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed.cases) this.cases = new Map(parsed.cases);
        if (parsed.reviews) this.reviews = new Map(parsed.reviews);
        if (parsed.assessments) this.assessments = new Map(parsed.assessments);
        if (parsed.trustScores) this.trustScores = new Map(parsed.trustScores);
        if (parsed.trustScoreHistory) {
          this.trustScoreHistory = new Map(parsed.trustScoreHistory);
        } else if (parsed.trustScores) {
          // Backfill single-entry history from legacy payload
          for (const [repId, ts] of this.trustScores.entries()) {
            this.trustScoreHistory.set(repId, [{ ...ts, versionNumber: ts.versionNumber ?? 1 }]);
          }
        }
        if (parsed.reportFingerprints) {
          this.reportFingerprints = new Map(parsed.reportFingerprints);
        }
        if (parsed.auditEvents) this.auditEvents = parsed.auditEvents;
        if (parsed.disputes) this.disputes = new Map(parsed.disputes);
        if (parsed.anomalyFlags) this.anomalyFlags = new Map(parsed.anomalyFlags);
      }
    } catch {
      // Non-fatal: start with empty in-memory verification state
    }
  }

  private saveToStorage() {
    if (this.hasLocalStorage()) {
      try {
        const payload = {
          cases: Array.from(this.cases.entries()),
          reviews: Array.from(this.reviews.entries()),
          assessments: Array.from(this.assessments.entries()),
          trustScores: Array.from(this.trustScores.entries()),
          trustScoreHistory: Array.from(this.trustScoreHistory.entries()),
          reportFingerprints: Array.from(this.reportFingerprints.entries()),
          auditEvents: this.auditEvents,
          disputes: Array.from(this.disputes.entries()),
          anomalyFlags: Array.from(this.anomalyFlags.entries()),
        };
        globalThis.localStorage.setItem(this.storageKey, JSON.stringify(payload));
      } catch {
        // Storage quota or restricted storage fallback: keep in-memory state intact
      }
    }
    this.notifyListeners();
  }

  private notifyListeners() {
    for (const l of this.listeners) {
      try {
        l();
      } catch {
        // ignore
      }
    }
  }

  public subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private appendTrustScoreVersion(reportId: string, candidate: TrustScoreRecord): TrustScoreRecord {
    const history = [...(this.trustScoreHistory.get(reportId) || [])];
    const latest = history[history.length - 1];
    const unchanged =
      latest &&
      latest.score === candidate.score &&
      latest.confidence === candidate.confidence &&
      latest.sourceRecordsCount === candidate.sourceRecordsCount &&
      JSON.stringify(latest.componentScores) === JSON.stringify(candidate.componentScores);

    if (unchanged && latest) {
      this.trustScores.set(reportId, latest);
      return latest;
    }

    const versioned: TrustScoreRecord = {
      ...candidate,
      versionNumber: history.length + 1,
    };
    history.push(versioned);
    this.trustScoreHistory.set(reportId, history);
    this.trustScores.set(reportId, versioned);
    return versioned;
  }

  public ensureCaseForReport(reportId: string): VerificationCaseRecord | undefined {
    if (this.cases.has(reportId)) {
      return this.cases.get(reportId);
    }
    const reportLookup = this.reportService.getReportById(reportId, SYSTEM_VIEWER);
    if (!reportLookup.ok) return undefined;
    const report = reportLookup.data;

    const caseRec: VerificationCaseRecord = {
      id: `case-${report.id}`,
      reportId: report.id,
      reportVersion: 1,
      status: report.status === 'VERIFIED' ? 'RESOLVED' : report.status === 'REJECTED' ? 'RESOLVED' : 'QUEUED',
      assignedReviewerIds: ['reviewer-1'],
      priority: report.category === 'water' || report.category === 'air' ? 'HIGH' : 'NORMAL',
      category: report.category,
      title: report.title,
      openedAt: report.submittedAt || report.updatedAt || new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    this.cases.set(report.id, caseRec);
    this.reportFingerprints.set(report.id, computeReportFingerprint(report));

    const revs = this.reviews.get(report.id) || [];
    if (!this.assessments.has(report.id)) {
      const assessment = assessReportEvidence(report, 'system-auto', 'System Automated Assessor', revs);
      this.assessments.set(report.id, assessment);
    }

    if (!this.trustScores.has(report.id)) {
      const assessment = this.assessments.get(report.id) || null;
      const ts = calculateEnvironmentalTrustScore(report, assessment, revs);
      this.appendTrustScoreVersion(report.id, ts);
    }

    this.saveToStorage();
    return caseRec;
  }

  public recalculateReportVerification(
    reportId: string,
    assessorId = 'system-auto',
    assessorDisplay = 'System Automated Assessor',
  ): TrustScoreRecord | undefined {
    const reportLookup = this.reportService.getReportById(reportId, SYSTEM_VIEWER);
    if (!reportLookup.ok) return undefined;
    const report = reportLookup.data;
    const revs = this.reviews.get(reportId) || [];
    const assessment = assessReportEvidence(report, assessorId, assessorDisplay, revs);
    this.assessments.set(reportId, assessment);
    this.reportFingerprints.set(reportId, computeReportFingerprint(report));

    const ts = calculateEnvironmentalTrustScore(report, assessment, revs);
    const versioned = this.appendTrustScoreVersion(reportId, ts);

    const caseRec = this.cases.get(reportId);
    if (caseRec) {
      caseRec.reportVersion += 1;
      caseRec.title = report.title;
      caseRec.updatedAt = new Date().toISOString();
      this.cases.set(reportId, caseRec);
    }

    this.saveToStorage();
    return versioned;
  }

  private initializeFromReports() {
    const allReports = this.reportService.listReports(SYSTEM_VIEWER).items;
    let mutated = false;
    for (const report of allReports) {
      const currentFingerprint = computeReportFingerprint(report);
      if (!this.cases.has(report.id)) {
        this.cases.set(report.id, {
          id: `case-${report.id}`,
          reportId: report.id,
          reportVersion: 1,
          status: report.status === 'VERIFIED' ? 'RESOLVED' : report.status === 'REJECTED' ? 'RESOLVED' : 'QUEUED',
          assignedReviewerIds: ['reviewer-1'],
          priority: report.category === 'water' || report.category === 'air' ? 'HIGH' : 'NORMAL',
          category: report.category,
          title: report.title,
          openedAt: report.submittedAt || report.updatedAt || new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        });
        this.reportFingerprints.set(report.id, currentFingerprint);
        mutated = true;
      }

      const prevFingerprint = this.reportFingerprints.get(report.id);
      const fingerprintChanged = prevFingerprint !== undefined && prevFingerprint !== currentFingerprint;
      const revs = this.reviews.get(report.id) || [];

      if (!this.assessments.has(report.id) || fingerprintChanged) {
        const assessment = assessReportEvidence(report, 'system-auto', 'System Automated Assessor', revs);
        this.assessments.set(report.id, assessment);
        this.reportFingerprints.set(report.id, currentFingerprint);
        mutated = true;
      }

      if (!this.trustScores.has(report.id) || fingerprintChanged) {
        const assessment = this.assessments.get(report.id) || null;
        const ts = calculateEnvironmentalTrustScore(report, assessment, revs);
        this.appendTrustScoreVersion(report.id, ts);
        mutated = true;
      }
    }
    if (mutated) {
      this.notifyListeners();
    }
  }

  public getCase(reportId: string): VerificationCaseRecord | undefined {
    return this.cases.get(reportId) ?? this.ensureCaseForReport(reportId);
  }

  public listCases(): VerificationCaseRecord[] {
    this.initializeFromReports();
    return Array.from(this.cases.values());
  }

  public getReviews(reportId: string): VerificationReviewRecord[] {
    return [...(this.reviews.get(reportId) || [])];
  }

  public getAssessment(reportId: string): EvidenceAssessmentRecord | undefined {
    if (!this.assessments.has(reportId)) {
      this.ensureCaseForReport(reportId);
    }
    return this.assessments.get(reportId);
  }

  public getTrustScore(reportId: string): TrustScoreRecord | undefined {
    if (!this.trustScores.has(reportId)) {
      this.ensureCaseForReport(reportId);
    }
    return this.trustScores.get(reportId);
  }

  public getTrustScoreHistory(reportId: string): TrustScoreRecord[] {
    if (!this.trustScoreHistory.has(reportId)) {
      this.ensureCaseForReport(reportId);
    }
    return [...(this.trustScoreHistory.get(reportId) || [])];
  }

  public getDisputes(reportId: string): DisputeRecord[] {
    return [...(this.disputes.get(reportId) || [])];
  }

  public listAllDisputes(): DisputeRecord[] {
    const all: DisputeRecord[] = [];
    for (const list of this.disputes.values()) {
      all.push(...list);
    }
    return all;
  }

  public getAnomalyFlags(reportId: string): AnomalyFlagRecord[] {
    return [...(this.anomalyFlags.get(reportId) || [])];
  }

  public listAuditEvents(): VerificationAuditEventRecord[] {
    return [...this.auditEvents];
  }

  public async submitReview(
    reportId: string,
    reviewerId: string,
    reviewerPersonaKey: PersonaKey,
    reviewerRole: Role,
    reviewerDisplay: string,
    decision: ReviewDecisionChoice,
    criteriaResults: VerificationCriterionResult[],
    explanation: string,
  ): Promise<{ success: boolean; error?: string }> {
    const reportLookup = this.reportService.getReportById(reportId, SYSTEM_VIEWER);
    if (!reportLookup.ok) {
      return { success: false, error: 'Report not found.' };
    }
    const report = reportLookup.data;

    if (
      reviewerId === report.ownerPersonaKey ||
      reviewerPersonaKey === report.ownerPersonaKey ||
      (Boolean(report.ownerDisplay) &&
        (reviewerId === report.ownerDisplay || reviewerDisplay === report.ownerDisplay))
    ) {
      return { success: false, error: 'Self-review prevention: Report author cannot review their own submission.' };
    }

    if (reviewerRole !== 'reviewer' && reviewerRole !== 'admin') {
      return {
        success: false,
        error: 'Authorization failed: Only an authorized reviewer or administrator may submit a verification decision.',
      };
    }

    if (!explanation || !explanation.trim()) {
      return {
        success: false,
        error: 'Validation failed: Please provide a structured explanation for your verification decision.',
      };
    }

    const lockKey = `${reportId}:${reviewerId || reviewerPersonaKey}`;
    if (this.pendingReviewLocks.has(lockKey)) {
      return {
        success: false,
        error: 'Review submission already in progress for this reviewer.',
      };
    }
    this.pendingReviewLocks.add(lockKey);

    try {
      const currentReviews = [...(this.reviews.get(reportId) || [])];
      const alreadyReviewed = currentReviews.some(
        (r) =>
          r.reviewerId === reviewerId ||
          (Boolean(reviewerPersonaKey) && r.reviewerPersonaKey === reviewerPersonaKey),
      );
      if (alreadyReviewed) {
        return {
          success: false,
          error: 'Duplicate review blocked: Each independent reviewer may record only one verification review per case.',
        };
      }

      const newReview: VerificationReviewRecord = {
        id: this.nextId(`rev-${reportId}`),
        verificationCaseId: `case-${reportId}`,
        reportId,
        reviewerId,
        reviewerPersonaKey,
        reviewerRole,
        reviewerDisplay,
        decision,
        criteriaResults,
        explanation,
        createdAt: new Date().toISOString(),
        isImmutable: true,
      };

      const nextReviews = [...currentReviews, newReview];
      const consensus = evaluateReviewerConsensus(report, nextReviews);
      const emptyChecklist: VerificationChecklistItem[] = [];

      if (report.status !== consensus.recommendedReportStatus) {
        this.suppressReportSync = true;
        let decisionResult;
        try {
          decisionResult = await this.reportService.applyReviewDecision({
            reportId,
            nextStatus: consensus.recommendedReportStatus,
            publicFeedback: explanation,
            internalNotes: `Verification decision recorded: ${decision}`,
            checklist: emptyChecklist,
            duplicateOf: consensus.recommendedReportStatus === 'DUPLICATE' ? 'canonical-record' : undefined,
            viewer: {
              isAuthenticated: true,
              personaKey: reviewerPersonaKey,
              roles: [reviewerRole],
              displayName: reviewerDisplay,
            },
          });
        } finally {
          this.suppressReportSync = false;
        }

        if (!decisionResult.ok) {
          return { success: false, error: decisionResult.error.message };
        }
      }

      this.reviews.set(reportId, nextReviews);

      const assessment = assessReportEvidence(report, reviewerId, reviewerDisplay, nextReviews);
      this.assessments.set(reportId, assessment);
      this.reportFingerprints.set(reportId, computeReportFingerprint(report));

      const ts = calculateEnvironmentalTrustScore(report, assessment, nextReviews);
      this.appendTrustScoreVersion(reportId, ts);

      const caseRec = this.cases.get(reportId) || {
        id: `case-${reportId}`,
        reportId,
        reportVersion: 1,
        status: 'QUEUED',
        assignedReviewerIds: [reviewerId],
        priority: 'NORMAL',
        category: report.category,
        title: report.title,
        openedAt: report.submittedAt || report.updatedAt || new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };

      caseRec.status = consensus.isDisputed
        ? 'DISPUTED'
        : consensus.status === 'VERIFIED' || consensus.status === 'REJECTED'
          ? 'RESOLVED'
          : 'UNDER_REVIEW';
      if (!caseRec.assignedReviewerIds.includes(reviewerId)) {
        caseRec.assignedReviewerIds = [...caseRec.assignedReviewerIds, reviewerId];
      }
      caseRec.updatedAt = new Date().toISOString();
      this.cases.set(reportId, caseRec);

      this.auditEvents.unshift({
        id: this.nextId('audit'),
        actorId: reviewerId,
        actorDisplay: reviewerDisplay,
        action: 'SUBMIT_REVIEW',
        targetId: reportId,
        previousState: report.status,
        newState: consensus.recommendedReportStatus,
        timestamp: new Date().toISOString(),
        reason: `Reviewer recorded decision: ${decision}`,
      });

      this.reportService.createCustomNotification({
        type: 'verification',
        title: `Verification Decision: ${decision}`,
        summary: `Reviewer ${reviewerDisplay} recorded verification decision on "${report.title}".`,
        link: `/app/verification/${report.id}`,
        recipientPersonaKey: report.ownerPersonaKey,
        reportId: report.id,
      });

      this.saveToStorage();
      return { success: true };
    } finally {
      this.pendingReviewLocks.delete(lockKey);
    }
  }

  public submitDispute(
    reportId: string,
    submittedBy: string,
    submittedByDisplay: string,
    reason: string,
    additionalEvidenceIds: string[],
  ): { success: boolean; error?: string } {
    const reportLookup = this.reportService.getReportById(reportId, SYSTEM_VIEWER);
    if (!reportLookup.ok) {
      return { success: false, error: 'Report not found.' };
    }
    const report = reportLookup.data;

    const list = [...(this.disputes.get(reportId) || [])];
    const newDispute: DisputeRecord = {
      id: this.nextId(`dispute-${reportId}`),
      reportId,
      submittedBy,
      submittedByDisplay,
      reason,
      additionalEvidenceIds,
      status: 'OPEN',
      createdAt: new Date().toISOString(),
    };

    list.push(newDispute);
    this.disputes.set(reportId, list);

    const caseRec = this.cases.get(reportId);
    if (caseRec) {
      caseRec.status = 'DISPUTED';
      caseRec.updatedAt = new Date().toISOString();
      this.cases.set(reportId, caseRec);
    }

    this.auditEvents.unshift({
      id: this.nextId('audit'),
      actorId: submittedBy,
      actorDisplay: submittedByDisplay,
      action: 'SUBMIT_DISPUTE',
      targetId: reportId,
      timestamp: new Date().toISOString(),
      reason: `Dispute filed: ${reason}`,
    });

    this.reportService.createCustomNotification({
      type: 'verification',
      title: 'Verification Dispute Filed',
      summary: `Contributor ${submittedByDisplay} filed a dispute on report "${report.title}".`,
      link: `/app/verification/disputes`,
      recipientPersonaKey: 'reviewer',
      reportId,
    });

    this.saveToStorage();
    return { success: true };
  }

  public async resolveDispute(
    reportId: string,
    disputeId: string,
    resolverId: string,
    resolverDisplay: string,
    resolution: string,
    newStatus: ReportStatus,
  ): Promise<{ success: boolean; error?: string }> {
    const list = [...(this.disputes.get(reportId) || [])];
    const dispute = list.find((d) => d.id === disputeId);
    if (!dispute) {
      return { success: false, error: 'Dispute record not found.' };
    }

    const reportLookup = this.reportService.getReportById(reportId, SYSTEM_VIEWER);
    if (reportLookup.ok) {
      const report = reportLookup.data;
      if (
        resolverId === report.ownerPersonaKey ||
        (Boolean(report.ownerDisplay) && resolverDisplay === report.ownerDisplay)
      ) {
        return {
          success: false,
          error: 'Self-resolution blocked: Report author cannot resolve disputes on their own submission.',
        };
      }

      const emptyChecklist: VerificationChecklistItem[] = [];
      this.suppressReportSync = true;
      let res;
      try {
        res = await this.reportService.applyReviewDecision({
          reportId,
          nextStatus: newStatus as
            | 'UNDER_REVIEW'
            | 'ADDITIONAL_INFORMATION_REQUESTED'
            | 'VERIFIED'
            | 'REJECTED'
            | 'DUPLICATE',
          publicFeedback: resolution,
          internalNotes: `Dispute resolved by ${resolverDisplay}`,
          checklist: emptyChecklist,
          viewer: {
            isAuthenticated: true,
            personaKey: resolverId === 'reviewer' ? 'reviewer' : 'admin',
            roles: ['admin', 'reviewer'],
            displayName: resolverDisplay,
          },
        });
      } finally {
        this.suppressReportSync = false;
      }

      if (!res.ok) {
        return { success: false, error: res.error.message };
      }

      this.reportService.createCustomNotification({
        type: 'verification',
        title: `Dispute Resolved: ${newStatus}`,
        summary: `Dispute for "${report.title}" was resolved by ${resolverDisplay}.`,
        link: `/app/reports/${reportId}`,
        recipientPersonaKey: report.ownerPersonaKey,
        reportId,
      });
    }

    dispute.status = 'RESOLVED_REOPENED';
    dispute.resolution = resolution;
    dispute.resolvedAt = new Date().toISOString();
    this.disputes.set(reportId, list);

    const caseRec = this.cases.get(reportId);
    if (caseRec) {
      caseRec.status = 'RESOLVED';
      caseRec.updatedAt = new Date().toISOString();
      this.cases.set(reportId, caseRec);
    }

    this.auditEvents.unshift({
      id: this.nextId('audit'),
      actorId: resolverId,
      actorDisplay: resolverDisplay,
      action: 'RESOLVE_DISPUTE',
      targetId: reportId,
      timestamp: new Date().toISOString(),
      reason: `Dispute resolved with status ${newStatus}: ${resolution}`,
    });

    this.saveToStorage();
    return { success: true };
  }

  public clearAllLocalData(): void {
    this.cases.clear();
    this.reviews.clear();
    this.assessments.clear();
    this.trustScores.clear();
    this.trustScoreHistory.clear();
    this.reportFingerprints.clear();
    this.auditEvents = [];
    this.disputes.clear();
    this.anomalyFlags.clear();
    if (this.hasLocalStorage()) {
      try {
        globalThis.localStorage.removeItem(this.storageKey);
      } catch {
        // Ignore storage errors
      }
    }
    this.initializeFromReports();
    this.notifyListeners();
  }
}

export const defaultVerificationService = new VerificationService();
