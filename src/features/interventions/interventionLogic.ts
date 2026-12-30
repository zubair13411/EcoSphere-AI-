import type { EnvironmentalCategory, InterventionStage, InterventionVerification } from '../../data/types';

export type LoopStepKey = 'evidence' | 'plan' | 'action' | 'outcome' | 'verification';
export type LoopStepState = 'done' | 'current' | 'upcoming';

export interface LoopStep {
  key: LoopStepKey;
  label: string;
  state: LoopStepState;
}

/**
 * Allowed lifecycle transitions per §12.16.
 * Draft -> Proposed -> Approved -> In progress <-> Paused -> Completed, or Cancelled.
 * Approval (PROPOSED -> APPROVED) requires Reviewer/Admin who is not a participant.
 */
export const ALLOWED_STAGE_TRANSITIONS: Record<InterventionStage, InterventionStage[]> = {
  DRAFT: ['PROPOSED', 'CANCELLED'],
  PROPOSED: ['APPROVED', 'DRAFT', 'CANCELLED'],
  APPROVED: ['IN_PROGRESS', 'CANCELLED'],
  IN_PROGRESS: ['PAUSED', 'COMPLETED', 'CANCELLED'],
  PAUSED: ['IN_PROGRESS', 'CANCELLED'],
  COMPLETED: [],
  CANCELLED: [],
};

export function canTransitionStage(from: InterventionStage, to: InterventionStage): boolean {
  return ALLOWED_STAGE_TRANSITIONS[from]?.includes(to) ?? false;
}

/**
 * Computes the 5-stage loop tracker (Evidence -> Plan -> Action -> Outcome -> Verification).
 * Never treats "Completed" as "Verified".
 */
export function computeLoopProgress(input: {
  linkedEvidenceCount: number;
  stage: InterventionStage;
  verificationState: InterventionVerification;
  hasAfterData: boolean;
}): LoopStep[] {
  const { linkedEvidenceCount, stage, verificationState, hasAfterData } = input;

  const evidenceDone = linkedEvidenceCount > 0 || stage !== 'DRAFT';
  const planDone = stage === 'APPROVED' || stage === 'IN_PROGRESS' || stage === 'PAUSED' || stage === 'COMPLETED';
  const actionDone = stage === 'COMPLETED';
  const actionCurrent = stage === 'IN_PROGRESS' || stage === 'PAUSED';
  const outcomeDone = hasAfterData && (stage === 'COMPLETED' || verificationState !== 'NOT_SUBMITTED');
  const outcomeCurrent = stage === 'COMPLETED' && !outcomeDone;
  const verificationDone = verificationState === 'COMMUNITY_VERIFIED';
  const verificationCurrent =
    verificationState === 'UNDER_REVIEW' ||
    verificationState === 'NEEDS_INFORMATION' ||
    (stage === 'COMPLETED' && verificationState === 'NOT_SUBMITTED');

  const states: Record<LoopStepKey, LoopStepState> = {
    evidence: evidenceDone ? 'done' : 'current',
    plan: planDone ? 'done' : evidenceDone ? 'current' : 'upcoming',
    action: actionDone ? 'done' : actionCurrent || planDone ? 'current' : 'upcoming',
    outcome: outcomeDone ? 'done' : outcomeCurrent ? 'current' : actionDone ? 'current' : 'upcoming',
    verification: verificationDone
      ? 'done'
      : verificationCurrent
        ? 'current'
        : 'upcoming',
  };

  if (stage === 'CANCELLED') {
    return [
      { key: 'evidence', label: 'Evidence', state: linkedEvidenceCount > 0 ? 'done' : 'upcoming' },
      { key: 'plan', label: 'Plan', state: 'upcoming' },
      { key: 'action', label: 'Action', state: 'upcoming' },
      { key: 'outcome', label: 'Outcome', state: 'upcoming' },
      { key: 'verification', label: 'Verification', state: 'upcoming' },
    ];
  }

  return [
    { key: 'evidence', label: 'Evidence', state: states.evidence },
    { key: 'plan', label: 'Plan', state: states.plan },
    { key: 'action', label: 'Action', state: states.action },
    { key: 'outcome', label: 'Outcome', state: states.outcome },
    { key: 'verification', label: 'Verification', state: states.verification },
  ];
}

export function computeOverdueDays(dueDateIso: string, completed: boolean, nowIso?: string): number {
  if (completed || !dueDateIso) return 0;
  const dueMs = new Date(`${dueDateIso.slice(0, 10)}T23:59:59Z`).getTime();
  const refMs = nowIso ? new Date(nowIso).getTime() : Date.now();
  if (!Number.isFinite(dueMs) || !Number.isFinite(refMs)) return 0;
  if (refMs <= dueMs) return 0;
  return Math.max(1, Math.floor((refMs - dueMs) / 86_400_000));
}

export function computeMilestoneProgress(
  milestones: ReadonlyArray<{ completed: boolean; dueDate: string }>,
  nowIso?: string,
): { completed: number; total: number; percent: number; overdueCount: number } {
  const total = milestones.length;
  const completed = milestones.filter((m) => m.completed).length;
  const overdueCount = milestones.filter((m) => computeOverdueDays(m.dueDate, m.completed, nowIso) > 0).length;
  const percent = total > 0 ? Math.round((completed / total) * 100) : 0;
  return { completed, total, percent, overdueCount };
}

/**
 * Computes numeric before->after change strictly returning null when either measurement is absent.
 * Missing observations are NEVER coerced to 0 (§2.4.7 / §12.16).
 */
export function computeIndicatorDelta(
  before: number | null,
  after: number | null,
): { absolute: number | null; percent: number | null; status: 'MEASURED' | 'MISSING_BASELINE' | 'NOT_MEASURED' | 'MISSING_BOTH' } {
  if (before === null && after === null) {
    return { absolute: null, percent: null, status: 'MISSING_BOTH' };
  }
  if (before === null) {
    return { absolute: null, percent: null, status: 'MISSING_BASELINE' };
  }
  if (after === null) {
    return { absolute: null, percent: null, status: 'NOT_MEASURED' };
  }
  const absolute = Number((after - before).toFixed(4));
  const percent = before !== 0 ? Number((((after - before) / Math.abs(before)) * 100).toFixed(2)) : null;
  return { absolute, percent, status: 'MEASURED' };
}

export function stageLabel(stage: InterventionStage): string {
  switch (stage) {
    case 'DRAFT':
      return 'Draft';
    case 'PROPOSED':
      return 'Proposed';
    case 'APPROVED':
      return 'Approved';
    case 'IN_PROGRESS':
      return 'In progress';
    case 'PAUSED':
      return 'Paused';
    case 'COMPLETED':
      return 'Completed';
    case 'CANCELLED':
      return 'Cancelled';
    default:
      return String(stage || 'Draft').replace(/_/g, ' ');
  }
}

export function verificationLabel(state: InterventionVerification): string {
  const normalized = String(state ?? 'NOT_SUBMITTED').toUpperCase();
  switch (normalized) {
    case 'NOT_SUBMITTED':
      return 'Not submitted';
    case 'UNDER_REVIEW':
      return 'Under review';
    case 'NEEDS_INFORMATION':
      return 'Needs information';
    case 'VERIFIED':
    case 'COMMUNITY_VERIFIED':
      return 'Community-verified';
    case 'NOT_VERIFIED':
      return 'Not verified';
    default:
      return normalized.replace(/_/g, ' ');
  }
}

export function categoryLabel(category: EnvironmentalCategory): string {
  const map: Record<EnvironmentalCategory, string> = {
    water: 'Water Quality',
    air: 'Air Quality',
    soil: 'Soil Health',
    waste: 'Waste & Dumping',
    land: 'Land & Runoff',
    trees: 'Trees & Canopy',
    biodiversity: 'Biodiversity',
    noise: 'Noise',
    other: 'Other',
  };
  return map[category] ?? category;
}

/**
 * Privacy-respecting participant summary per §9.4 & §12.16.
 * Never lists identifying emails or personal IDs; masks small groups when needed.
 */
export function formatParticipantPrivacySummary(count: number): string {
  if (count <= 0) return 'No participants recorded';
  if (count < 5) return 'Small group (< 5 contributors; individual names withheld for privacy)';
  return `${count} community contributors`;
}

/**
 * RFC 4180 CSV serializer with spreadsheet formula-injection guard.
 */
export function neutralizeCsvCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  let str = String(value);
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (str.includes(',') || str.includes('"') || str.includes('\n') || str.includes('\r')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function validateInterventionDraftStep(
  step: number,
  draft: {
    category?: string;
    title?: string;
    problem?: string;
    locationLabel?: string;
    action?: string;
    safetyPermissions?: string;
    leadDisplay?: string;
    start?: string;
    end?: string;
    milestones?: Array<{ title: string; dueDate: string }>;
    indicators?: Array<{ name: string; unit: string; method: string }>;
  },
): string[] {
  const errors: string[] = [];
  if (step === 1) {
    if (!draft.category?.trim()) errors.push('Choose an environmental category.');
    if (!draft.title || draft.title.trim().length < 4) errors.push('Enter a clear title (at least 4 characters).');
    if (!draft.problem || draft.problem.trim().length < 10) errors.push('Describe the problem (at least 10 characters).');
  } else if (step === 2) {
    if (!draft.locationLabel || draft.locationLabel.trim().length < 3) errors.push('Specify a target point or area name.');
  } else if (step === 3) {
    if (!draft.action || draft.action.trim().length < 10) errors.push('Describe the proposed action (at least 10 characters).');
    if (!draft.safetyPermissions || draft.safetyPermissions.trim().length < 5) {
      errors.push('Document required safety precautions and site permissions.');
    }
  } else if (step === 4) {
    if (!draft.leadDisplay || draft.leadDisplay.trim().length < 2) errors.push('Specify an intervention lead.');
  } else if (step === 5) {
    if (!draft.start) errors.push('Select a start date.');
    if (!draft.end) errors.push('Select an end date.');
    if (draft.start && draft.end && draft.end < draft.start) {
      errors.push('End date must be on or after the start date.');
    }
    const validMs = (draft.milestones ?? []).filter((m) => m.title.trim() && m.dueDate.trim());
    if (validMs.length === 0) errors.push('Add at least one milestone with a title and due date.');
  } else if (step === 6) {
    const validInd = (draft.indicators ?? []).filter((i) => i.name.trim() && i.unit.trim() && i.method.trim());
    if (validInd.length === 0) errors.push('Define at least one indicator with name, unit, and collection method.');
  }
  return errors;
}
