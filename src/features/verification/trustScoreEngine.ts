import type { CommunityReportRecord } from '../../data/types';
import type {
  EvidenceAssessmentRecord,
  TrustScoreBand,
  TrustScoreComponentScores,
  TrustScoreRecord,
  VerificationReviewRecord,
} from './verificationTypes';

export const TRUST_SCORE_WEIGHTS: Record<keyof TrustScoreComponentScores, number> = {
  evidenceCompleteness: 0.2,
  sourceTraceability: 0.15,
  measurementProvenance: 0.15,
  independentCorroboration: 0.2,
  temporalConsistency: 0.1,
  geographicConsistency: 0.1,
  reviewerQuality: 0.1,
};

export function getTrustScoreBand(score: number | null): TrustScoreBand {
  if (score === null || !Number.isFinite(score)) return 'Insufficient Data';
  if (score < 40) return 'Limited';
  if (score < 70) return 'Partial';
  return 'Strong';
}

function clampScore(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, Math.round(value)));
}

function getAssessmentDimScore(
  assessment: EvidenceAssessmentRecord | null | undefined,
  dimensionKey: string,
): number | null {
  const found = assessment?.dimensions.find((d) => d.dimensionKey === dimensionKey);
  return found ? clampScore(found.score) : null;
}

let trustScoreCounter = 0;

export function calculateEnvironmentalTrustScore(
  report: CommunityReportRecord,
  evidenceAssessment?: EvidenceAssessmentRecord | null,
  reviews: readonly VerificationReviewRecord[] = [],
): TrustScoreRecord {
  const evidence = report.evidence || [];
  const measurements = report.measurements || [];
  trustScoreCounter += 1;

  // Check data sufficiency
  const hasDescription = Boolean(report.description && report.description.trim().length > 10);
  const hasCategory = Boolean(report.category);
  if (!hasDescription || !hasCategory) {
    return {
      id: `ts-${report.id}-${Date.now()}-${trustScoreCounter}`,
      reportId: report.id,
      score: null,
      band: 'Insufficient Data',
      confidence: 'INSUFFICIENT_DATA',
      dataSufficiency: 'INSUFFICIENT',
      componentScores: {
        evidenceCompleteness: 0,
        sourceTraceability: 0,
        measurementProvenance: 0,
        independentCorroboration: 0,
        temporalConsistency: 0,
        geographicConsistency: 0,
        reviewerQuality: 0,
      },
      explanation: 'Insufficient report detail or missing core category data to compute a reliable TrustScore.',
      algorithmVersion: '1.0.0',
      calculatedAt: new Date().toISOString(),
      sourceRecordsCount: 0,
    };
  }

  // Filter to distinct non-author reviewers so duplicate/self reviews never inflate TrustScore
  const seenReviewers = new Set<string>();
  const distinctReviews = reviews.filter((r) => {
    const isSelf =
      r.reviewerId === report.ownerPersonaKey ||
      r.reviewerPersonaKey === report.ownerPersonaKey ||
      (Boolean(report.ownerDisplay) &&
        (r.reviewerId === report.ownerDisplay || r.reviewerDisplay === report.ownerDisplay));
    if (isSelf) return false;
    const key = r.reviewerId || r.reviewerPersonaKey;
    if (seenReviewers.has(key)) return false;
    seenReviewers.add(key);
    return true;
  });

  // 1. Evidence completeness (integrates dimensions: completeness, relevance, internalConsistency)
  const fallbackCompleteness = evidence.length >= 2 ? 90 : evidence.length === 1 ? 70 : 30;
  const fallbackRelevance = evidence.length > 0 || measurements.length > 0 ? 85 : 40;
  const fallbackInternal = report.description.trim().length > 50 ? 88 : 50;
  const dimCompleteness = getAssessmentDimScore(evidenceAssessment, 'completeness') ?? fallbackCompleteness;
  const dimRelevance = getAssessmentDimScore(evidenceAssessment, 'relevance') ?? fallbackRelevance;
  const dimInternal =
    getAssessmentDimScore(evidenceAssessment, 'internalConsistency') ?? fallbackInternal;
  const evidenceCompleteness = clampScore(
    0.55 * dimCompleteness + 0.25 * dimRelevance + 0.2 * dimInternal,
  );

  // 2. Source traceability (integrates dimensions: sourceAttribution, knownLimitations)
  // Fix vacuous truth: 0 evidence files => 30, never 90
  const hashedEvidenceCount = evidence.filter((e) => Boolean(e.sha256)).length;
  const fallbackAttribution =
    evidence.length === 0
      ? 30
      : hashedEvidenceCount === evidence.length
        ? 95
        : hashedEvidenceCount > 0
          ? 65
          : 45;
  const dimAttribution =
    getAssessmentDimScore(evidenceAssessment, 'sourceAttribution') ?? fallbackAttribution;
  const dimLimitations =
    getAssessmentDimScore(evidenceAssessment, 'knownLimitations') ??
    (report.contextNotes && report.contextNotes.trim().length > 0 ? 80 : 65);
  const sourceTraceability = clampScore(0.8 * dimAttribution + 0.2 * dimLimitations);

  // 3. Measurement provenance (integrates dimension: measurementProvenance)
  const knownMeasurements = measurements.filter(
    (m) => m.value !== null && m.value !== undefined && Number.isFinite(m.value) && !m.isUnknown,
  );
  const fallbackMeasurement =
    measurements.length === 0
      ? 55
      : knownMeasurements.length === measurements.length
        ? 90
        : knownMeasurements.length > 0
          ? 75
          : 60;
  const measurementProvenance = clampScore(
    getAssessmentDimScore(evidenceAssessment, 'measurementProvenance') ?? fallbackMeasurement,
  );

  // 4. Independent corroboration (integrates dimension: independentCorroboration + reviewer consensus)
  const supportReviews = distinctReviews.filter((r) => r.decision === 'SUPPORT');
  const opposeReviews = distinctReviews.filter(
    (r) => r.decision === 'DO_NOT_SUPPORT' || r.decision === 'MISLEADING',
  );
  const needsInfoReviews = distinctReviews.filter(
    (r) => r.decision === 'NEEDS_INFO' || r.decision === 'INSUFFICIENT_EVIDENCE',
  );
  const dimCorroboration = getAssessmentDimScore(evidenceAssessment, 'independentCorroboration');
  let independentCorroboration: number;
  if (distinctReviews.length === 0) {
    independentCorroboration = clampScore(dimCorroboration ?? 50);
  } else {
    const conflictPenalty =
      supportReviews.length > 0 && opposeReviews.length > 0
        ? Math.min(supportReviews.length, opposeReviews.length) * 15
        : 0;
    const rawCorroboration =
      50 +
      (supportReviews.length - opposeReviews.length) * 20 -
      needsInfoReviews.length * 10 -
      conflictPenalty;
    independentCorroboration = clampScore(Math.max(15, rawCorroboration));
  }

  // 5. Temporal consistency (integrates dimension: timestampAvailability)
  const fallbackTemporal =
    report.observationDate && report.approximateTime
      ? 90
      : report.observationDate || report.observedAt
        ? 75
        : 40;
  const temporalConsistency = clampScore(
    getAssessmentDimScore(evidenceAssessment, 'timestampAvailability') ?? fallbackTemporal,
  );

  // 6. Geographic consistency (integrates dimension: locationConsistency)
  const fallbackGeographic = report.location ? 88 : 40;
  const geographicConsistency = clampScore(
    getAssessmentDimScore(evidenceAssessment, 'locationConsistency') ?? fallbackGeographic,
  );

  // 7. Reviewer quality
  const hasConflict = supportReviews.length > 0 && opposeReviews.length > 0;
  const baseReviewerQuality =
    distinctReviews.length > 0
      ? distinctReviews.reduce(
          (acc, r) => acc + (r.reviewerRole === 'reviewer' || r.reviewerRole === 'admin' ? 95 : 75),
          0,
        ) / distinctReviews.length
      : 50;
  const reviewerQuality = clampScore(baseReviewerQuality - (hasConflict ? 10 : 0));

  const componentScores: TrustScoreComponentScores = {
    evidenceCompleteness,
    sourceTraceability,
    measurementProvenance,
    independentCorroboration,
    temporalConsistency,
    geographicConsistency,
    reviewerQuality,
  };

  const rawScore =
    componentScores.evidenceCompleteness * TRUST_SCORE_WEIGHTS.evidenceCompleteness +
    componentScores.sourceTraceability * TRUST_SCORE_WEIGHTS.sourceTraceability +
    componentScores.measurementProvenance * TRUST_SCORE_WEIGHTS.measurementProvenance +
    componentScores.independentCorroboration * TRUST_SCORE_WEIGHTS.independentCorroboration +
    componentScores.temporalConsistency * TRUST_SCORE_WEIGHTS.temporalConsistency +
    componentScores.geographicConsistency * TRUST_SCORE_WEIGHTS.geographicConsistency +
    componentScores.reviewerQuality * TRUST_SCORE_WEIGHTS.reviewerQuality;

  const score = clampScore(rawScore);
  const band = getTrustScoreBand(score);
  const confidence =
    distinctReviews.length >= 2 && supportReviews.length > opposeReviews.length && evidence.length > 0
      ? 'HIGH'
      : distinctReviews.length >= 1 && !hasConflict
        ? 'MEDIUM'
        : 'LOW';
  const dataSufficiency =
    evidence.length > 0 && knownMeasurements.length > 0
      ? 'SUFFICIENT'
      : evidence.length > 0 || measurements.length > 0
        ? 'PARTIAL'
        : 'PARTIAL';

  const explanation = `TrustScore of ${score}/100 (${band}) derived deterministically from ${evidence.length} evidence file(s), ${measurements.length} measurement(s), and ${distinctReviews.length} independent review(s). Note: This score describes how complete the supporting evidence is. It does not prove the observation is true, and community review is not scientific certification.`;

  return {
    id: `ts-${report.id}-${Date.now()}-${trustScoreCounter}`,
    reportId: report.id,
    score,
    band,
    confidence,
    dataSufficiency,
    componentScores,
    explanation,
    algorithmVersion: '1.0.0',
    calculatedAt: new Date().toISOString(),
    sourceRecordsCount: evidence.length + measurements.length + distinctReviews.length,
  };
}
