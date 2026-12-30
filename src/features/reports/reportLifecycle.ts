/**
 * Pure Report Lifecycle State Machine, Authorization, Privacy Sanitization,
 * Duplicate Detection, Validation, Filtering, Sorting & Pagination.
 * Decoupled from DOM/React for comprehensive node:test unit testing.
 */

import { type PersonaKey, type Role, hasStrictAssignedRole } from '../../app/roles';
import type {
  CommunityReportRecord,
  EnvironmentalCategory,
  EvidenceItem,
  GeoLocation,
  ObservationFrequency,
  PotentialDuplicateCandidate,
  PublicLocationPrecisionMode,
  ReportLocationMethod,
  ReportMeasurementEntry,
  ReportStatus,
  ReviewState,
} from '../../data/types';
import { applyGeographicPrivacyMask } from '../dashboard/dashboardLogic';

/* ==========================================================================
   1. Lifecycle Status Normalization & Valid Transition State Machine
   ========================================================================== */

export type NormalizedReportStage =
  | 'DRAFT'
  | 'SUBMITTED'
  | 'UNDER_REVIEW'
  | 'ADDITIONAL_INFORMATION_REQUESTED'
  | 'RESUBMITTED'
  | 'VERIFIED'
  | 'REJECTED'
  | 'DUPLICATE'
  | 'WITHDRAWN';

export function normalizeReportStatus(status: ReportStatus): NormalizedReportStage {
  switch (status) {
    case 'NEEDS_INFORMATION':
    case 'ADDITIONAL_INFORMATION_REQUESTED':
      return 'ADDITIONAL_INFORMATION_REQUESTED';
    case 'COMMUNITY_VERIFIED':
    case 'VERIFIED':
      return 'VERIFIED';
    case 'NOT_VERIFIED':
    case 'REJECTED':
      return 'REJECTED';
    default:
      return status;
  }
}

export function isDraftStatus(status: ReportStatus): boolean {
  return normalizeReportStatus(status) === 'DRAFT';
}

export function isOpenReportStatus(status: ReportStatus): boolean {
  const norm = normalizeReportStatus(status);
  return (
    norm === 'SUBMITTED' ||
    norm === 'UNDER_REVIEW' ||
    norm === 'ADDITIONAL_INFORMATION_REQUESTED' ||
    norm === 'RESUBMITTED'
  );
}

export function isVerifiedReportStatus(status: ReportStatus): boolean {
  return normalizeReportStatus(status) === 'VERIFIED';
}

export function isNeedsMoreInfoStatus(status: ReportStatus): boolean {
  return normalizeReportStatus(status) === 'ADDITIONAL_INFORMATION_REQUESTED';
}

export function isRejectedReportStatus(status: ReportStatus): boolean {
  return normalizeReportStatus(status) === 'REJECTED';
}

export function isWithdrawnReportStatus(status: ReportStatus): boolean {
  return normalizeReportStatus(status) === 'WITHDRAWN';
}

export function mapStatusToReviewState(status: ReportStatus): ReviewState {
  switch (normalizeReportStatus(status)) {
    case 'DRAFT':
    case 'SUBMITTED':
      return 'NOT_REVIEWED';
    case 'UNDER_REVIEW':
      return 'UNDER_REVIEW';
    case 'ADDITIONAL_INFORMATION_REQUESTED':
      return 'ADDITIONAL_INFORMATION_REQUESTED';
    case 'RESUBMITTED':
      return 'RESUBMITTED';
    case 'VERIFIED':
      return 'COMMUNITY_VERIFIED';
    case 'REJECTED':
      return 'NOT_VERIFIED';
    case 'DUPLICATE':
      return 'DUPLICATE';
    case 'WITHDRAWN':
      return 'WITHDRAWN';
  }
}

export function getReportStatusDisplay(status: ReportStatus): {
  label: string;
  tone: 'neutral' | 'info' | 'warning' | 'success' | 'error';
  description: string;
} {
  switch (normalizeReportStatus(status)) {
    case 'DRAFT':
      return {
        label: 'Draft',
        tone: 'neutral',
        description: 'Saved locally on this browser; not submitted for review.',
      };
    case 'SUBMITTED':
      return {
        label: 'Submitted',
        tone: 'info',
        description: 'Submitted by contributor; awaiting initial reviewer triage.',
      };
    case 'UNDER_REVIEW':
      return {
        label: 'Under review',
        tone: 'info',
        description: 'Currently under assessment by a data reviewer.',
      };
    case 'ADDITIONAL_INFORMATION_REQUESTED':
      return {
        label: 'Additional info requested',
        tone: 'warning',
        description: 'A reviewer requested clarification or supporting evidence.',
      };
    case 'RESUBMITTED':
      return {
        label: 'Resubmitted',
        tone: 'info',
        description: 'Contributor updated the report and returned it to the review queue.',
      };
    case 'VERIFIED':
      return {
        label: 'Community-verified',
        tone: 'success',
        description: 'Passed community review criteria; not laboratory or scientific certification.',
      };
    case 'REJECTED':
      return {
        label: 'Rejected',
        tone: 'error',
        description: 'Not verified for publication due to stated explanation.',
      };
    case 'DUPLICATE':
      return {
        label: 'Duplicate',
        tone: 'neutral',
        description: 'Linked by a reviewer to an earlier observation record.',
      };
    case 'WITHDRAWN':
      return {
        label: 'Withdrawn',
        tone: 'neutral',
        description: 'Withdrawn by the contributor.',
      };
  }
}

const VALID_TRANSITIONS: Record<NormalizedReportStage, ReadonlyArray<NormalizedReportStage>> = {
  DRAFT: ['SUBMITTED', 'WITHDRAWN'],
  SUBMITTED: [
    'UNDER_REVIEW',
    'ADDITIONAL_INFORMATION_REQUESTED',
    'VERIFIED',
    'REJECTED',
    'DUPLICATE',
    'WITHDRAWN',
  ],
  UNDER_REVIEW: [
    'ADDITIONAL_INFORMATION_REQUESTED',
    'VERIFIED',
    'REJECTED',
    'DUPLICATE',
    'WITHDRAWN',
  ],
  ADDITIONAL_INFORMATION_REQUESTED: ['RESUBMITTED', 'WITHDRAWN', 'REJECTED'],
  RESUBMITTED: [
    'UNDER_REVIEW',
    'ADDITIONAL_INFORMATION_REQUESTED',
    'VERIFIED',
    'REJECTED',
    'DUPLICATE',
    'WITHDRAWN',
  ],
  VERIFIED: ['UNDER_REVIEW', 'REJECTED'],
  REJECTED: ['UNDER_REVIEW', 'VERIFIED'],
  DUPLICATE: ['UNDER_REVIEW'],
  WITHDRAWN: [],
};

export function canTransitionReportStatus(
  fromStatus: ReportStatus,
  toStatus: ReportStatus,
): boolean {
  const fromNorm = normalizeReportStatus(fromStatus);
  const toNorm = normalizeReportStatus(toStatus);
  return VALID_TRANSITIONS[fromNorm].includes(toNorm);
}

/* ==========================================================================
   2. Authoritative Role & Ownership Authorization
   ========================================================================== */

export interface ReportViewerContext {
  isAuthenticated: boolean;
  personaKey: PersonaKey;
  roles: readonly Role[];
  displayName: string;
}

export type ReportAction =
  | 'view_report'
  | 'edit_draft'
  | 'submit_draft'
  | 'resubmit_report'
  | 'withdraw_report'
  | 'view_private_coordinates'
  | 'view_internal_notes'
  | 'view_original_evidence'
  | 'review_transition';

export interface AuthorizationDecision {
  allowed: boolean;
  reason?: string;
}

export function isReportOwner(
  report: Pick<CommunityReportRecord, 'ownerPersonaKey'>,
  viewer: Pick<ReportViewerContext, 'isAuthenticated' | 'personaKey'>,
): boolean {
  return Boolean(viewer.isAuthenticated && report.ownerPersonaKey && report.ownerPersonaKey === viewer.personaKey);
}

export function isReviewerOrAdmin(roles: readonly Role[]): boolean {
  return hasStrictAssignedRole([...roles], ['reviewer', 'admin']);
}

export function authorizeReportAction(
  action: ReportAction,
  report: CommunityReportRecord,
  viewer: ReportViewerContext,
  targetStatus?: ReportStatus,
): AuthorizationDecision {
  if (!viewer.isAuthenticated) {
    return { allowed: false, reason: 'Authentication required to access citizen reporting actions.' };
  }

  const owner = isReportOwner(report, viewer);
  const reviewer = isReviewerOrAdmin(viewer.roles);
  const normStatus = normalizeReportStatus(report.status);

  switch (action) {
    case 'view_report': {
      if (normStatus === 'DRAFT') {
        return owner
          ? { allowed: true }
          : { allowed: false, reason: 'Unpublished report drafts are visible only to their owner.' };
      }
      return { allowed: true };
    }

    case 'edit_draft': {
      if (!owner) {
        return { allowed: false, reason: 'Only the report author can edit this draft.' };
      }
      if (normStatus !== 'DRAFT') {
        return { allowed: false, reason: 'Submitted reports cannot be edited directly as drafts.' };
      }
      return { allowed: true };
    }

    case 'submit_draft': {
      if (!owner) {
        return { allowed: false, reason: 'Only the draft owner can submit this report.' };
      }
      if (normStatus !== 'DRAFT') {
        return { allowed: false, reason: 'This report has already been submitted.' };
      }
      return { allowed: true };
    }

    case 'resubmit_report': {
      if (!owner) {
        return { allowed: false, reason: 'Only the report author can submit requested follow-up details.' };
      }
      if (normStatus !== 'ADDITIONAL_INFORMATION_REQUESTED') {
        return {
          allowed: false,
          reason: 'Additional details can only be resubmitted when requested by a reviewer.',
        };
      }
      return { allowed: true };
    }

    case 'withdraw_report': {
      if (!owner) {
        return { allowed: false, reason: 'Only the report owner may withdraw this submission.' };
      }
      if (!canTransitionReportStatus(report.status, 'WITHDRAWN')) {
        return {
          allowed: false,
          reason: `Reports in status "${getReportStatusDisplay(report.status).label}" cannot be withdrawn.`,
        };
      }
      return { allowed: true };
    }

    case 'view_private_coordinates': {
      return owner || reviewer
        ? { allowed: true }
        : { allowed: false, reason: 'Exact internal coordinates are restricted to the report owner and reviewers.' };
    }

    case 'view_internal_notes': {
      return reviewer
        ? { allowed: true }
        : { allowed: false, reason: 'Internal reviewer notes are restricted to reviewers and administrators.' };
    }

    case 'view_original_evidence': {
      return owner || reviewer
        ? { allowed: true }
        : { allowed: false, reason: 'Unstripped original evidence blobs are restricted to owner, reviewer, and admin roles.' };
    }

    case 'review_transition': {
      if (!reviewer) {
        return {
          allowed: false,
          reason: 'Only assigned reviewers or administrators may change review status.',
        };
      }
      // Enforce separation of duties: contributors cannot verify or decide their own report
      if (owner) {
        return {
          allowed: false,
          reason: 'Contributors cannot verify or adjudicate their own submitted reports.',
        };
      }
      if (targetStatus && !canTransitionReportStatus(report.status, targetStatus)) {
        return {
          allowed: false,
          reason: `Invalid status transition from ${report.status} to ${targetStatus}.`,
        };
      }
      return { allowed: true };
    }
  }
}

/* ==========================================================================
   3. Privacy-Safe Viewer Projection (Masking Coordinates & Internal Notes)
   ========================================================================== */

export function projectReportForViewer(
  report: CommunityReportRecord,
  viewer: ReportViewerContext,
  overridePrecision?: PublicLocationPrecisionMode,
): CommunityReportRecord {
  const canSeePrivateCoords = authorizeReportAction('view_private_coordinates', report, viewer).allowed;
  const canSeeInternalNotes = authorizeReportAction('view_internal_notes', report, viewer).allowed;
  const canSeeOrigEvidence = authorizeReportAction('view_original_evidence', report, viewer).allowed;

  const precisionMode: PublicLocationPrecisionMode =
    overridePrecision ?? report.publicLocationPrecision ?? 'approximate_500m';

  const maskedPublicLocation: GeoLocation = applyGeographicPrivacyMask(
    report.privateCoordinates ?? report.location,
    precisionMode,
    { isPublicStation: false },
  );

  return {
    ...report,
    location: maskedPublicLocation,
    publicPrecisionM: maskedPublicLocation.precisionM,
    privateCoordinates: canSeePrivateCoords ? report.privateCoordinates : undefined,
    internalReviewerNotes: canSeeInternalNotes ? report.internalReviewerNotes : undefined,
    reviews: report.reviews?.map((rev) => ({
      ...rev,
      internalNotes: canSeeInternalNotes ? rev.internalNotes : undefined,
    })),
    history: report.history
      .filter((entry) => !entry.internalOnly || canSeeInternalNotes)
      .map((entry) => ({
        ...entry,
      })),
    evidence: report.evidence.map((ev) => ({
      ...ev,
      originalBlobKey: canSeeOrigEvidence ? ev.originalBlobKey : undefined,
    })),
  };
}

/* ==========================================================================
   4. Validation & Composer Draft Shape
   ========================================================================== */

export interface ReportDraftInput {
  id?: string;
  category: EnvironmentalCategory;
  subcategory: string;
  title: string;
  description: string;
  observationDate: string;
  approximateTime: string;
  frequency: ObservationFrequency;
  observedImpact: string;
  contextNotes: string;
  areaCode: string;
  locationLabel: string;
  locationMethod: ReportLocationMethod;
  lat: number;
  lng: number;
  publicLocationPrecision: PublicLocationPrecisionMode;
  measurements: ReportMeasurementEntry[];
  evidence?: EvidenceItem[];
}

export interface ValidationIssue {
  field: string;
  message: string;
}

export function validateReportDraftStep(
  stepIndex: number,
  input: ReportDraftInput,
): ValidationIssue[] {
  const issues: ValidationIssue[] = [];

  if (stepIndex === 0) {
    if (!input.category) {
      issues.push({ field: 'category', message: 'Select an environmental observation category.' });
    }
    if (!input.subcategory?.trim()) {
      issues.push({ field: 'subcategory', message: 'Choose or enter an observation subcategory.' });
    }
  }

  if (stepIndex === 1) {
    if ((input.title?.trim() ?? '').length < 6) {
      issues.push({
        field: 'title',
        message: 'Provide a concise title of at least 6 characters.',
      });
    }
    if ((input.description?.trim() ?? '').length < 20) {
      issues.push({
        field: 'description',
        message: 'Describe what you observed in at least 20 characters so reviewers have enough context.',
      });
    }
    if (!input.observationDate?.trim()) {
      issues.push({ field: 'observationDate', message: 'Select the date of the observation.' });
    } else {
      const parsed = new Date(`${input.observationDate}T12:00:00Z`).getTime();
      if (Number.isNaN(parsed)) {
        issues.push({ field: 'observationDate', message: 'Enter a valid observation date.' });
      } else if (parsed > Date.now() + 24 * 3600 * 1000) {
        issues.push({
          field: 'observationDate',
          message: 'Observation date cannot be set in the future.',
        });
      }
    }
  }

  if (stepIndex === 2) {
    if (!input.areaCode?.trim()) {
      issues.push({ field: 'areaCode', message: 'Select an observation area.' });
    }
    if (!Number.isFinite(input.lat) || input.lat < -90 || input.lat > 90) {
      issues.push({ field: 'lat', message: 'Latitude must be between -90 and 90.' });
    }
    if (!Number.isFinite(input.lng) || input.lng < -180 || input.lng > 180) {
      issues.push({ field: 'lng', message: 'Longitude must be between -180 and 180.' });
    }
  }

  if (stepIndex === 3) {
    for (const m of (input.measurements ?? [])) {
      if (!m.parameter?.trim()) {
        issues.push({
          field: `measurement-${m.id}`,
          message: 'Each optional measurement row must specify a parameter name.',
        });
      }
      if (!m.isUnknown && (m.value === null || !Number.isFinite(m.value))) {
        issues.push({
          field: `measurement-${m.id}`,
          message: `Enter a numeric value for ${m.parameter || 'measurement'} or mark it Unknown.`,
        });
      }
      if (!m.isUnknown && !m.unit?.trim()) {
        issues.push({
          field: `measurement-${m.id}`,
          message: `Specify the unit for ${m.parameter || 'measurement'}.`,
        });
      }
    }
  }

  return issues;
}

export function validateFullReportForSubmission(input: ReportDraftInput): ValidationIssue[] {
  return [0, 1, 2, 3].flatMap((idx) => validateReportDraftStep(idx, input));
}

/* ==========================================================================
   5. Deterministic Potential Duplicate Detection (Non-Binding Suggestions)
   ========================================================================== */

function tokenizeForSimilarity(text: string): Set<string> {
  const STOPWORDS = new Set([
    'the',
    'and',
    'for',
    'with',
    'near',
    'from',
    'that',
    'this',
    'after',
    'along',
    'observed',
    'reported',
    'demo',
    'area',
    'sample',
  ]);
  const tokens = text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !STOPWORDS.has(w));
  return new Set(tokens);
}

function jaccardSimilarity(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let intersection = 0;
  for (const token of a) {
    if (b.has(token)) intersection += 1;
  }
  const union = a.size + b.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

function approxDistanceKm(a?: GeoLocation, b?: GeoLocation): number | null {
  if (!a || !b || !Number.isFinite(a.lat) || !Number.isFinite(b.lat)) return null;
  const dLat = (b.lat - a.lat) * 111;
  const dLng = (b.lng - a.lng) * 111 * Math.cos(((a.lat + b.lat) / 2) * (Math.PI / 180));
  return Math.sqrt(dLat * dLat + dLng * dLng);
}

export function detectPotentialDuplicates(
  target: {
    id?: string;
    category: EnvironmentalCategory;
    title: string;
    description: string;
    observedAt: string;
    location?: GeoLocation;
    evidenceHashes?: string[];
  },
  existingReports: readonly CommunityReportRecord[],
): PotentialDuplicateCandidate[] {
  const targetTokens = tokenizeForSimilarity(`${target.title} ${target.description}`);
  const targetHashes = new Set((target.evidenceHashes ?? []).filter(Boolean));
  const targetMs = new Date(target.observedAt).getTime();

  const matches: PotentialDuplicateCandidate[] = [];

  for (const candidate of existingReports) {
    if (candidate.id === target.id) continue;
    const norm = normalizeReportStatus(candidate.status);
    if (norm === 'DRAFT' || norm === 'WITHDRAWN' || norm === 'REJECTED') continue;

    let score = 0;
    const reasons: string[] = [];

    if (candidate.category === target.category) {
      score += 0.25;
      reasons.push(`Same environmental category (${candidate.category})`);
    }

    const sameArea =
      Boolean(target.location?.areaCode && candidate.location?.areaCode === target.location.areaCode);
    const distKm = approxDistanceKm(target.location, candidate.location);
    if (sameArea || (distKm !== null && distKm <= 1.2)) {
      score += 0.25;
      reasons.push(
        distKm !== null
          ? `Nearby area (~${distKm.toFixed(1)} km apart)`
          : `Same zone (${target.location?.areaCode})`,
      );
    }

    const candMs = new Date(candidate.observedAt).getTime();
    if (!Number.isNaN(targetMs) && !Number.isNaN(candMs)) {
      const daysApart = Math.abs(targetMs - candMs) / (24 * 3600 * 1000);
      if (daysApart <= 7) {
        score += 0.15;
        reasons.push(`Observed within ${Math.max(1, Math.round(daysApart))} day(s)`);
      }
    }

    const candTokens = tokenizeForSimilarity(`${candidate.title} ${candidate.description}`);
    const sim = jaccardSimilarity(targetTokens, candTokens);
    if (sim >= 0.25) {
      score += Math.min(0.35, sim * 0.6);
      reasons.push(`Similar description terms (${Math.round(sim * 100)}% overlap)`);
    }

    const candHashes = candidate.evidence.map((e) => e.sha256).filter((h): h is string => Boolean(h));
    if (candHashes.some((h) => targetHashes.has(h))) {
      score += 0.45;
      reasons.push('Matching evidence file SHA-256 checksum');
    }

    if (score >= 0.5 && reasons.length >= 2) {
      matches.push({
        candidateReportId: candidate.id,
        candidateTitle: candidate.title,
        candidateStatus: candidate.status,
        score: Number(Math.min(1, score).toFixed(2)),
        reasons,
      });
    }
  }

  return matches.sort((a, b) => b.score - a.score).slice(0, 5);
}

/* ==========================================================================
   6. Report Explorer Filtering, Sorting & Pagination
   ========================================================================== */

export type ReportScopeFilter = 'all_visible' | 'my_reports' | 'my_drafts' | 'needs_my_action';
export type ReportSortKey = 'newest' | 'oldest' | 'title_az' | 'status';

export interface ReportExplorerQuery {
  search: string;
  scope: ReportScopeFilter;
  category: 'all' | EnvironmentalCategory;
  status: 'all' | NormalizedReportStage;
  areaCode: string;
  dateFrom: string;
  dateTo: string;
  sortBy: ReportSortKey;
  page: number;
  pageSize: number;
}

export const DEFAULT_REPORT_EXPLORER_QUERY: ReportExplorerQuery = {
  search: '',
  scope: 'all_visible',
  category: 'all',
  status: 'all',
  areaCode: 'all',
  dateFrom: '',
  dateTo: '',
  sortBy: 'newest',
  page: 1,
  pageSize: 6,
};

export function filterAndSortReports(
  reports: readonly CommunityReportRecord[],
  query: ReportExplorerQuery,
  viewer: ReportViewerContext,
): CommunityReportRecord[] {
  const q = query.search.trim().toLowerCase();
  const fromMs = query.dateFrom ? new Date(`${query.dateFrom}T00:00:00Z`).getTime() : null;
  const toMs = query.dateTo ? new Date(`${query.dateTo}T23:59:59Z`).getTime() : null;

  const filtered = reports.filter((r) => {
    const auth = authorizeReportAction('view_report', r, viewer);
    if (!auth.allowed) return false;

    const owner = isReportOwner(r, viewer);
    const normStatus = normalizeReportStatus(r.status);

    if (query.scope === 'my_drafts') {
      if (!owner || normStatus !== 'DRAFT') return false;
    } else if (query.scope === 'my_reports') {
      if (!owner) return false;
    } else if (query.scope === 'needs_my_action') {
      if (!owner || normStatus !== 'ADDITIONAL_INFORMATION_REQUESTED') return false;
    } else {
      // 'all_visible' hides personal drafts unless explicitly filtered by status=DRAFT or scope=my_drafts
      if (normStatus === 'DRAFT' && query.status !== 'DRAFT') {
        return false;
      }
    }

    if (query.category !== 'all' && r.category !== query.category) {
      return false;
    }

    if (query.status !== 'all' && normStatus !== query.status) {
      return false;
    }

    if (query.areaCode !== 'all' && r.location?.areaCode !== query.areaCode) {
      return false;
    }

    const obsMs = new Date(r.observedAt).getTime();
    if (fromMs !== null && !Number.isNaN(fromMs) && (Number.isNaN(obsMs) || obsMs < fromMs)) {
      return false;
    }
    if (toMs !== null && !Number.isNaN(toMs) && (Number.isNaN(obsMs) || obsMs > toMs)) {
      return false;
    }

    if (q) {
      const haystack = [
        r.id,
        r.title,
        r.description,
        r.subcategory ?? '',
        r.category,
        r.location?.label ?? '',
        r.ownerDisplay,
      ]
        .join(' ')
        .toLowerCase();
      if (!haystack.includes(q)) return false;
    }

    return true;
  });

  return filtered.slice().sort((a, b) => {
    switch (query.sortBy) {
      case 'oldest':
        return new Date(a.observedAt).getTime() - new Date(b.observedAt).getTime();
      case 'title_az':
        return a.title.localeCompare(b.title);
      case 'status':
        return normalizeReportStatus(a.status).localeCompare(normalizeReportStatus(b.status));
      case 'newest':
      default: {
        const ta = new Date(a.updatedAt ?? a.receivedAt ?? a.observedAt).getTime();
        const tb = new Date(b.updatedAt ?? b.receivedAt ?? b.observedAt).getTime();
        return tb - ta;
      }
    }
  });
}

export function paginateReports<T>(
  items: readonly T[],
  page: number,
  pageSize: number,
): { items: T[]; page: number; totalPages: number; totalCount: number } {
  const safePageSize = Math.max(1, pageSize);
  const totalCount = items.length;
  const totalPages = Math.max(1, Math.ceil(totalCount / safePageSize));
  const safePage = Math.min(Math.max(1, page), totalPages);
  const start = (safePage - 1) * safePageSize;
  return {
    items: items.slice(start, start + safePageSize),
    page: safePage,
    totalPages,
    totalCount,
  };
}
