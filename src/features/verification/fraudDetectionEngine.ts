import type { CommunityReportRecord } from '../../data/types';
import type { AnomalyFlagRecord, VerificationReviewRecord } from './verificationTypes';

export function detectAnomalies(
  report: CommunityReportRecord,
  allReports: readonly CommunityReportRecord[],
  reviews: readonly VerificationReviewRecord[],
): AnomalyFlagRecord[] {
  const flags: AnomalyFlagRecord[] = [];
  const now = new Date().toISOString();

  // 1. Check repeated identical evidence hash
  const reportHashes = new Set((report.evidence || []).map((e) => e.sha256).filter(Boolean));
  if (reportHashes.size > 0) {
    const duplicates = allReports.filter(
      (r) => r.id !== report.id && (r.evidence || []).some((e) => reportHashes.has(e.sha256))
    );
    if (duplicates.length > 0) {
      flags.push({
        id: `flag-ev-${report.id}-${Date.now()}`,
        targetReportId: report.id,
        flagType: 'REPEATED_EVIDENCE',
        severity: 'MEDIUM',
        description: `Evidence file hash matches ${duplicates.length} other historical report(s). Potential duplicate or recurring site monitoring.`,
        flaggedAt: now,
        resolved: false,
      });
    }
  }

  // 2. Check submission frequency from same owner
  const userReports = allReports.filter((r) => r.ownerDisplay === report.ownerDisplay);
  if (userReports.length > 5) {
    flags.push({
      id: `flag-freq-${report.id}-${Date.now()}`,
      targetReportId: report.id,
      flagType: 'SUSPICIOUS_FREQUENCY',
      severity: 'LOW',
      description: `Submitter has generated ${userReports.length} reports in the repository. High submission frequency flagged for qualitative review.`,
      flaggedAt: now,
      resolved: false,
    });
  }

  // 3. Check conflict of interest (reviewer is owner)
  const selfReview = reviews.some((r) => r.reviewerId === report.ownerPersonaKey || r.reviewerId === report.ownerDisplay);
  if (selfReview) {
    flags.push({
      id: `flag-coi-${report.id}-${Date.now()}`,
      targetReportId: report.id,
      flagType: 'CONFLICT_OF_INTEREST',
      severity: 'HIGH',
      description: 'Conflict of interest detected: report author participated in review queue for this item.',
      flaggedAt: now,
      resolved: false,
    });
  }

  return flags;
}
