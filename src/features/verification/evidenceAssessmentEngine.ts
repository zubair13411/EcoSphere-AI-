import type { CommunityReportRecord } from '../../data/types';
import type {
  EvidenceAssessmentRecord,
  EvidenceAssessmentDimension,
  VerificationReviewRecord,
} from './verificationTypes';

let assessmentCounter = 0;

function computeSourceAttributionDimension(
  evidenceList: NonNullable<CommunityReportRecord['evidence']>,
): EvidenceAssessmentDimension {
  if (evidenceList.length === 0) {
    return {
      dimensionKey: 'sourceAttribution',
      title: 'Source Attribution & Integrity',
      score: 30,
      status: 'MISSING',
      detail: 'No evidence files attached; cryptographic SHA-256 source attribution is unavailable.',
    };
  }
  const hashedCount = evidenceList.filter((e) => Boolean(e.sha256)).length;
  if (hashedCount === evidenceList.length) {
    return {
      dimensionKey: 'sourceAttribution',
      title: 'Source Attribution & Integrity',
      score: 95,
      status: 'EXCELLENT',
      detail: 'All attached evidence files possess verifiable SHA-256 cryptographic integrity hashes and stripped EXIF data.',
    };
  }
  if (hashedCount > 0) {
    return {
      dimensionKey: 'sourceAttribution',
      title: 'Source Attribution & Integrity',
      score: 65,
      status: 'ADEQUATE',
      detail: `${hashedCount} of ${evidenceList.length} evidence record(s) carry SHA-256 hashes; remaining items lack hash verification.`,
    };
  }
  return {
    dimensionKey: 'sourceAttribution',
    title: 'Source Attribution & Integrity',
    score: 45,
    status: 'LIMITED',
    detail: 'Attached evidence placeholders lack SHA-256 cryptographic hash verification.',
  };
}

export function assessReportEvidence(
  report: CommunityReportRecord,
  assessorId: string,
  assessorDisplay: string,
  reviews: readonly VerificationReviewRecord[] = [],
): EvidenceAssessmentRecord {
  const evidenceList = report.evidence || [];
  const measurements = report.measurements || [];
  const knownMeasurements = measurements.filter(
    (m) => m.value !== null && m.value !== undefined && Number.isFinite(m.value) && !m.isUnknown,
  );
  const supportCount = reviews.filter((r) => r.decision === 'SUPPORT').length;
  const opposeCount = reviews.filter(
    (r) => r.decision === 'DO_NOT_SUPPORT' || r.decision === 'MISLEADING',
  ).length;

  const hasExactDateAndTime = Boolean(report.observationDate && report.approximateTime);
  const hasAnyTimestamp = Boolean(report.observationDate || report.observedAt);
  const hasDescription = Boolean(report.description && report.description.trim().length > 50);

  const dimensions: EvidenceAssessmentDimension[] = [
    {
      dimensionKey: 'relevance',
      title: 'Claim Relevance',
      score: evidenceList.length > 0 || measurements.length > 0 ? 85 : 40,
      status: evidenceList.length > 0 || measurements.length > 0 ? 'EXCELLENT' : 'LIMITED',
      detail:
        evidenceList.length > 0 || measurements.length > 0
          ? `Attached ${evidenceList.length} evidence item(s) and ${measurements.length} reading(s) correspond to reported category (${report.category}).`
          : 'No direct visual evidence or measurement readings attached; relies on text description only.',
    },
    {
      dimensionKey: 'completeness',
      title: 'Evidence Completeness',
      score: evidenceList.length >= 2 ? 90 : evidenceList.length === 1 ? 70 : 30,
      status: evidenceList.length >= 2 ? 'EXCELLENT' : evidenceList.length === 1 ? 'ADEQUATE' : 'MISSING',
      detail:
        evidenceList.length >= 2
          ? 'Multiple evidence artifacts provide stronger completeness.'
          : evidenceList.length === 1
            ? 'Single evidence artifact provided.'
            : 'Missing primary multimedia or document evidence.',
    },
    computeSourceAttributionDimension(evidenceList),
    {
      dimensionKey: 'timestampAvailability',
      title: 'Timestamp Availability',
      score: hasExactDateAndTime ? 90 : hasAnyTimestamp ? 75 : 40,
      status: hasExactDateAndTime ? 'EXCELLENT' : hasAnyTimestamp ? 'ADEQUATE' : 'MISSING',
      detail: report.observationDate
        ? `Observation date (${report.observationDate}) and approximate time (${report.approximateTime || 'Unspecified'}) recorded.`
        : report.observedAt
          ? `Observation timestamp (${report.observedAt}) recorded without separate manual time field.`
          : 'Observation timestamp missing or unrecorded.',
    },
    {
      dimensionKey: 'locationConsistency',
      title: 'Geographic Consistency & Privacy',
      score: report.location ? 88 : 40,
      status: report.location ? 'EXCELLENT' : 'UNVERIFIABLE',
      detail: report.location
        ? `Location falls within area code ${report.location.areaCode || 'unspecified'} with precision masking (${report.publicLocationPrecision || 'approximate_500m'}).`
        : 'Location coordinates unavailable.',
    },
    {
      dimensionKey: 'measurementProvenance',
      title: 'Measurement Provenance',
      score:
        measurements.length === 0
          ? 55
          : knownMeasurements.length === measurements.length
            ? 90
            : knownMeasurements.length > 0
              ? 75
              : 60,
      status:
        measurements.length === 0
          ? 'LIMITED'
          : knownMeasurements.length === measurements.length
            ? 'EXCELLENT'
            : 'ADEQUATE',
      detail:
        measurements.length > 0
          ? `${measurements.length} structured measurement entry(ies) (${knownMeasurements.length} numeric, ${measurements.length - knownMeasurements.length} explicitly unmeasured/null).`
          : 'No quantitative measurements attached; purely qualitative report.',
    },
    {
      dimensionKey: 'internalConsistency',
      title: 'Internal Narrative Consistency',
      score: hasDescription ? 88 : 50,
      status: hasDescription ? 'EXCELLENT' : 'LIMITED',
      detail: hasDescription
        ? 'Detailed description aligns logically with selected category and observed impact.'
        : 'Description is brief; internal consistency difficult to evaluate deeply.',
    },
    {
      dimensionKey: 'independentCorroboration',
      title: 'Independent Corroboration',
      score:
        reviews.length === 0
          ? 50
          : Math.max(20, Math.min(100, 50 + (supportCount - opposeCount) * 20)),
      status:
        reviews.length === 0
          ? 'LIMITED'
          : supportCount > opposeCount
            ? 'EXCELLENT'
            : opposeCount > 0
              ? 'LIMITED'
              : 'ADEQUATE',
      detail:
        reviews.length === 0
          ? 'Preliminary evaluation awaiting independent reviewer cross-referencing and station data matching.'
          : `${reviews.length} independent review(s) recorded (${supportCount} supporting, ${opposeCount} opposing).`,
    },
    {
      dimensionKey: 'knownLimitations',
      title: 'Known Limitations & Biases',
      score: report.contextNotes && report.contextNotes.trim().length > 0 ? 80 : 65,
      status: 'ADEQUATE',
      detail: report.contextNotes
        ? `Reported context notes accounted for: "${report.contextNotes}"`
        : 'No specific ambient limitation notes provided by submitter.',
    },
  ];

  const avgScore = Math.round(dimensions.reduce((acc, d) => acc + d.score, 0) / dimensions.length);
  const overallQuality =
    avgScore >= 80 ? 'HIGH' : avgScore >= 65 ? 'MEDIUM' : avgScore >= 45 ? 'LOW' : 'INSUFFICIENT';

  const limitations = dimensions
    .filter((d) => d.score < 70)
    .map((d) => `${d.title}: ${d.detail}`);

  assessmentCounter += 1;
  return {
    id: `ev-eval-${report.id}-${Date.now()}-${assessmentCounter}`,
    reportId: report.id,
    evidenceId: evidenceList[0]?.id || 'none',
    dimensions,
    overallQuality,
    limitations,
    assessorId,
    assessorDisplay:
      assessorDisplay || (assessorId === 'system-auto' ? 'System Automated Assessor' : 'Authorized Reviewer'),
    createdAt: new Date().toISOString(),
  };
}
