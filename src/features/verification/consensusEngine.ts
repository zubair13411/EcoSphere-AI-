import type { CommunityReportRecord, ReportStatus } from '../../data/types';
import type { VerificationReviewRecord } from './verificationTypes';

export interface ConsensusEvaluationResult {
  status: 'PENDING_REVIEWS' | 'VERIFIED' | 'REJECTED' | 'DISPUTED' | 'NEEDS_MORE_INFO' | 'DUPLICATE';
  recommendedReportStatus: 'UNDER_REVIEW' | 'ADDITIONAL_INFORMATION_REQUESTED' | 'VERIFIED' | 'REJECTED' | 'DUPLICATE';
  supportCount: number;
  opposeCount: number;
  needsInfoCount: number;
  duplicateCount: number;
  isDisputed: boolean;
  explanation: string;
}

export function evaluateReviewerConsensus(
  report: CommunityReportRecord,
  reviews: readonly VerificationReviewRecord[],
): ConsensusEvaluationResult {
  const totalReviews = reviews.length;
  const supportCount = reviews.filter((r) => r.decision === 'SUPPORT').length;
  const opposeCount = reviews.filter((r) => r.decision === 'DO_NOT_SUPPORT' || r.decision === 'MISLEADING').length;
  const needsInfoCount = reviews.filter((r) => r.decision === 'NEEDS_INFO' || r.decision === 'INSUFFICIENT_EVIDENCE').length;
  const duplicateCount = reviews.filter((r) => r.decision === 'DUPLICATE').length;

  const hasSelfReview = reviews.some(
    (r) =>
      r.reviewerId === report.ownerPersonaKey ||
      r.reviewerPersonaKey === report.ownerPersonaKey ||
      (Boolean(report.ownerDisplay) &&
        (r.reviewerId === report.ownerDisplay || r.reviewerDisplay === report.ownerDisplay)),
  );
  if (hasSelfReview) {
    return {
      status: 'DISPUTED',
      recommendedReportStatus: 'UNDER_REVIEW',
      supportCount,
      opposeCount,
      needsInfoCount,
      duplicateCount,
      isDisputed: true,
      explanation: 'Conflict of interest detected: author attempted self-review. Review invalidated.',
    };
  }

  const seenReviewers = new Set<string>();
  let hasDuplicateReviewer = false;
  for (const r of reviews) {
    const key = r.reviewerId || r.reviewerPersonaKey;
    if (seenReviewers.has(key)) {
      hasDuplicateReviewer = true;
      break;
    }
    seenReviewers.add(key);
  }
  if (hasDuplicateReviewer) {
    return {
      status: 'DISPUTED',
      recommendedReportStatus: 'UNDER_REVIEW',
      supportCount,
      opposeCount,
      needsInfoCount,
      duplicateCount,
      isDisputed: true,
      explanation: 'Reviewer independence check failed: duplicate review submission from the same reviewer detected.',
    };
  }

  if (totalReviews === 0) {
    return {
      status: 'PENDING_REVIEWS',
      recommendedReportStatus: 'UNDER_REVIEW',
      supportCount: 0,
      opposeCount: 0,
      needsInfoCount: 0,
      duplicateCount: 0,
      isDisputed: false,
      explanation: 'Awaiting independent reviewer evaluations.',
    };
  }

  const isDisputed = supportCount > 0 && (opposeCount > 0 || needsInfoCount > 0) && Math.abs(supportCount - opposeCount) <= 1;

  if (isDisputed) {
    return {
      status: 'DISPUTED',
      recommendedReportStatus: 'UNDER_REVIEW',
      supportCount,
      opposeCount,
      needsInfoCount,
      duplicateCount,
      isDisputed: true,
      explanation: `Reviewer consensus materially divided (${supportCount} supporting vs ${opposeCount} opposing/needs info). Escalated to disputed queue.`,
    };
  }

  if (duplicateCount > 0 && duplicateCount >= supportCount) {
    return {
      status: 'DUPLICATE',
      recommendedReportStatus: 'DUPLICATE',
      supportCount,
      opposeCount,
      needsInfoCount,
      duplicateCount,
      isDisputed: false,
      explanation: 'Reviewers determined this report is a duplicate of an existing observation record.',
    };
  }

  if (needsInfoCount > supportCount && needsInfoCount > opposeCount) {
    return {
      status: 'NEEDS_MORE_INFO',
      recommendedReportStatus: 'ADDITIONAL_INFORMATION_REQUESTED',
      supportCount,
      opposeCount,
      needsInfoCount,
      duplicateCount,
      isDisputed: false,
      explanation: 'Reviewers requested additional evidence or clarification from the reporter.',
    };
  }

  if (opposeCount > supportCount) {
    return {
      status: 'REJECTED',
      recommendedReportStatus: 'REJECTED',
      supportCount,
      opposeCount,
      needsInfoCount,
      duplicateCount,
      isDisputed: false,
      explanation: `Majority review consensus (${opposeCount} opposing) determined the evidence does not support the claim.`,
    };
  }

  if (supportCount >= 1 && supportCount > opposeCount) {
    return {
      status: 'VERIFIED',
      recommendedReportStatus: 'VERIFIED',
      supportCount,
      opposeCount,
      needsInfoCount,
      duplicateCount,
      isDisputed: false,
      explanation: `Independent review consensus reached (${supportCount} supporting evaluation(s) with no material disagreement).`,
    };
  }

  return {
    status: 'PENDING_REVIEWS',
    recommendedReportStatus: 'UNDER_REVIEW',
    supportCount,
    opposeCount,
    needsInfoCount,
    duplicateCount,
    isDisputed: false,
    explanation: 'Awaiting further independent reviews to establish definitive consensus.',
  };
}
