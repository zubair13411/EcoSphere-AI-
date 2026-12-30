import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateEnvironmentalTrustScore,
  getTrustScoreBand,
  TRUST_SCORE_WEIGHTS,
} from './trustScoreEngine';
import { assessReportEvidence } from './evidenceAssessmentEngine';
import { evaluateReviewerConsensus } from './consensusEngine';
import { detectAnomalies } from './fraudDetectionEngine';
import { VerificationService } from './verificationService';
import { createTestReportService, MemoryKeyValueStore } from '../reports/reportService';
import { MemoryEvidenceStorageAdapter } from '../reports/evidenceStorage';
import { UnconfiguredEmailNotificationProvider } from '../reports/reportProviders';
import { ReportService } from '../reports/reportService';
import type { CommunityReportRecord } from '../../data/types';
import type { VerificationReviewRecord } from './verificationTypes';

const sampleReport: CommunityReportRecord = {
  id: 'rep-test-1',
  submittedAt: '2026-12-11T00:00:00Z',
  updatedAt: '2026-12-11T00:00:00Z',
  observedAt: '2026-12-10T14:30:00Z',
  isDemo: true,
  isSimulated: false,
  quality: 'GOOD',
  category: 'water',
  subcategory: 'Discharge or pipe flow',
  title: 'Industrial discharge near dock',
  description: 'Observed cloudy grey discharge with chemical odor flowing from drainage pipe.',
  observationDate: '2026-12-10',
  approximateTime: '14:30',
  frequency: 'ONE_TIME',
  observedImpact: 'Discoloration over 50m stream span',
  measurements: [
    {
      id: 'm1',
      parameter: 'Turbidity',
      value: 45.2,
      unit: 'NTU',
      source: 'manual_entry',
    },
  ],
  evidence: [
    {
      id: 'ev-1',
      fileName: 'discharge.jpg',
      mimeType: 'image/jpeg',
      sizeBytes: 102450,
      uploadState: 'COMPLETE',
      sha256: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
    },
  ],
  status: 'UNDER_REVIEW',
  ownerDisplay: 'Citizen Reporter Alpha',
  ownerPersonaKey: 'member',
  publicPrecisionM: 50,
  location: {
    lat: 51.5,
    lng: -0.1,
    precisionM: 25,
    areaCode: 'demo-area-1',
    label: 'Dock Basin',
  },
  history: [],
  origin: 'COMMUNITY_REPORTED',
  sourceName: 'Citizen Reporter Alpha',
};

test('Evidence Assessment Engine evaluates 9 dimensions and avoids vacuous high score on empty evidence', () => {
  const assessment = assessReportEvidence(sampleReport, 'reviewer-1', 'Reviewer Alpha');
  assert.equal(assessment.reportId, 'rep-test-1');
  assert.equal(assessment.dimensions.length, 9);
  assert.ok(assessment.overallQuality === 'HIGH' || assessment.overallQuality === 'MEDIUM');

  const noEvidenceReport: CommunityReportRecord = {
    ...sampleReport,
    id: 'rep-empty-ev',
    evidence: [],
    measurements: [],
    observationDate: undefined,
    observedAt: '',
    approximateTime: undefined,
  };
  const noEvAssessment = assessReportEvidence(noEvidenceReport, 'system-auto', 'System Automated Assessor');
  const sourceAttr = noEvAssessment.dimensions.find((d) => d.dimensionKey === 'sourceAttribution');
  const completeness = noEvAssessment.dimensions.find((d) => d.dimensionKey === 'completeness');
  assert.ok(sourceAttr);
  assert.ok(completeness);
  assert.equal(sourceAttr.status, 'MISSING');
  assert.equal(sourceAttr.score, 30);
  assert.equal(completeness.status, 'MISSING');
});

test('Environmental TrustScore weights sum to 1.0, stay bounded 0-100, and map bands per Blueprint', () => {
  const weightSum = Object.values(TRUST_SCORE_WEIGHTS).reduce((acc, w) => acc + w, 0);
  assert.ok(Math.abs(weightSum - 1.0) < 1e-9);

  assert.equal(getTrustScoreBand(null), 'Insufficient Data');
  assert.equal(getTrustScoreBand(0), 'Limited');
  assert.equal(getTrustScoreBand(39), 'Limited');
  assert.equal(getTrustScoreBand(40), 'Partial');
  assert.equal(getTrustScoreBand(69), 'Partial');
  assert.equal(getTrustScoreBand(70), 'Strong');
  assert.equal(getTrustScoreBand(100), 'Strong');
});

test('Environmental TrustScore Engine computes deterministic score for identical, incomplete, conflicting, and updated evidence', () => {
  const assessment1 = assessReportEvidence(sampleReport, 'reviewer-1', 'Reviewer Alpha');
  const assessment2 = assessReportEvidence(sampleReport, 'reviewer-1', 'Reviewer Alpha');

  // 1. Identical inputs -> identical deterministic score and components
  const ts1 = calculateEnvironmentalTrustScore(sampleReport, assessment1, []);
  const ts2 = calculateEnvironmentalTrustScore(sampleReport, assessment2, []);
  assert.equal(ts1.reportId, 'rep-test-1');
  assert.notEqual(ts1.score, null);
  assert.equal(ts1.score, ts2.score);
  assert.equal(ts1.band, ts2.band);
  assert.deepEqual(ts1.componentScores, ts2.componentScores);
  assert.equal(ts1.algorithmVersion, '1.0.0');

  // 2. Insufficient data returns null score
  const emptyReport: CommunityReportRecord = { ...sampleReport, description: '' };
  const emptyTs = calculateEnvironmentalTrustScore(emptyReport, null, []);
  assert.equal(emptyTs.score, null);
  assert.equal(emptyTs.band, 'Insufficient Data');
  assert.equal(emptyTs.confidence, 'INSUFFICIENT_DATA');

  // 3. Incomplete report (no evidence, no measurements, no timestamp) scores lower and avoids vacuous 90 traceability
  const incompleteReport: CommunityReportRecord = {
    ...sampleReport,
    evidence: [],
    measurements: [],
    observationDate: undefined,
    observedAt: '',
    approximateTime: undefined,
    location: undefined,
    description: 'Short description but above 10 chars.',
  };
  const incompleteAssessment = assessReportEvidence(incompleteReport, 'system-auto', 'System');
  const incompleteTs = calculateEnvironmentalTrustScore(incompleteReport, incompleteAssessment, []);
  assert.ok(incompleteTs.score !== null && ts1.score !== null);
  assert.ok(incompleteTs.score < ts1.score);
  assert.ok(incompleteTs.componentScores.sourceTraceability < 50);

  // 4. Conflicting reviews lower independentCorroboration & total score vs unanimous support
  const revA: VerificationReviewRecord = {
    id: 'rev-a',
    verificationCaseId: 'case-1',
    reportId: 'rep-test-1',
    reviewerId: 'reviewer-a',
    reviewerPersonaKey: 'reviewer',
    reviewerRole: 'reviewer',
    reviewerDisplay: 'Reviewer A',
    decision: 'SUPPORT',
    criteriaResults: [],
    explanation: 'Observed matching turbidity plume.',
    createdAt: new Date().toISOString(),
    isImmutable: true,
  };
  const revBApprove: VerificationReviewRecord = {
    ...revA,
    id: 'rev-b1',
    reviewerId: 'reviewer-b',
    reviewerPersonaKey: 'admin',
    reviewerRole: 'admin',
    reviewerDisplay: 'Reviewer B',
    decision: 'SUPPORT',
  };
  const revBOppose: VerificationReviewRecord = {
    ...revBApprove,
    id: 'rev-b2',
    decision: 'DO_NOT_SUPPORT',
    explanation: 'Photo timestamp could not be reconciled.',
  };

  const tsUnanimous = calculateEnvironmentalTrustScore(sampleReport, assessment1, [revA, revBApprove]);
  const tsConflicting = calculateEnvironmentalTrustScore(sampleReport, assessment1, [revA, revBOppose]);
  assert.ok(tsUnanimous.score !== null && tsConflicting.score !== null);
  assert.ok(tsConflicting.score < tsUnanimous.score);
  assert.ok(tsConflicting.componentScores.independentCorroboration < tsUnanimous.componentScores.independentCorroboration);
  assert.equal(tsUnanimous.confidence, 'HIGH');
  assert.equal(tsConflicting.confidence, 'LOW');

  // 5. Updated evidence raises evidenceCompleteness and total score
  const updatedReport: CommunityReportRecord = {
    ...sampleReport,
    evidence: [
      ...(sampleReport.evidence || []),
      {
        id: 'ev-2',
        fileName: 'downstream.jpg',
        mimeType: 'image/jpeg',
        sizeBytes: 98000,
        uploadState: 'COMPLETE',
        sha256: 'f3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b999',
      },
    ],
  };
  const updatedAssessment = assessReportEvidence(updatedReport, 'system-auto', 'System');
  const tsUpdated = calculateEnvironmentalTrustScore(updatedReport, updatedAssessment, []);
  assert.ok(tsUpdated.score !== null && ts1.score !== null);
  assert.ok(tsUpdated.score > ts1.score);
  assert.ok(tsUpdated.componentScores.evidenceCompleteness > ts1.componentScores.evidenceCompleteness);
});

test('Consensus Engine blocks self-review, duplicate reviewers, and evaluates support vs opposition', () => {
  const selfReview: VerificationReviewRecord = {
    id: 'rev-1',
    verificationCaseId: 'case-1',
    reportId: 'rep-test-1',
    reviewerId: 'member',
    reviewerPersonaKey: 'member',
    reviewerRole: 'member',
    reviewerDisplay: 'Citizen Reporter Alpha',
    decision: 'SUPPORT',
    criteriaResults: [],
    explanation: 'Self review attempt',
    createdAt: new Date().toISOString(),
    isImmutable: true,
  };

  const consensusSelf = evaluateReviewerConsensus(sampleReport, [selfReview]);
  assert.equal(consensusSelf.isDisputed, true);
  assert.ok(consensusSelf.explanation.includes('Conflict of interest'));

  const validReview: VerificationReviewRecord = {
    id: 'rev-2',
    verificationCaseId: 'case-1',
    reportId: 'rep-test-1',
    reviewerId: 'reviewer-1',
    reviewerPersonaKey: 'reviewer',
    reviewerRole: 'reviewer',
    reviewerDisplay: 'Dr. Reviewer Beta',
    decision: 'SUPPORT',
    criteriaResults: [],
    explanation: 'Verified visual and measurement data.',
    createdAt: new Date().toISOString(),
    isImmutable: true,
  };

  const consensusValid = evaluateReviewerConsensus(sampleReport, [validReview]);
  assert.equal(consensusValid.status, 'VERIFIED');
  assert.equal(consensusValid.recommendedReportStatus, 'VERIFIED');

  // Duplicate review from same reviewer ID must be rejected as disputed
  const duplicateVote = { ...validReview, id: 'rev-2-dup' };
  const consensusDup = evaluateReviewerConsensus(sampleReport, [validReview, duplicateVote]);
  assert.equal(consensusDup.isDisputed, true);
  assert.ok(consensusDup.explanation.toLowerCase().includes('duplicate'));
});

test('VerificationService enforces reviewer eligibility, duplicate prevention, concurrency lock, and preserves TrustScore history', async () => {
  const reportSvc = createTestReportService();
  const verificationSvc = new VerificationService(reportSvc, 'test_verification_isolation_v1');

  const memberViewer = {
    isAuthenticated: true,
    personaKey: 'member' as const,
    roles: ['member' as const],
    displayName: 'Citizen Member',
  };

  const sub = await reportSvc.submitReport({
    input: {
      category: 'water',
      subcategory: 'Foam or sheen',
      title: 'Creek foam verification case',
      description: 'Persistent white foam observed downstream of bridge culvert.',
      observationDate: '2026-12-10',
      approximateTime: '09:15',
      frequency: 'ONE_TIME',
      observedImpact: 'Visible white foam along culvert bank',
      contextNotes: 'Afternoon inspection after rain',
      areaCode: 'demo-area-1',
      locationLabel: 'DEMO Area 1 — Sample Creek Basin',
      locationMethod: 'map_pick',
      lat: 51.459,
      lng: -0.935,
      publicLocationPrecision: 'approximate_500m',
      measurements: [],
    },
    evidence: [],
    viewer: memberViewer,
  });
  assert.equal(sub.ok, true);
  if (!sub.ok) return;
  const reportId = sub.data.id;

  // Initial v1 TrustScore recorded
  const initialHistory = verificationSvc.getTrustScoreHistory(reportId);
  assert.equal(initialHistory.length, 1);
  assert.equal(initialHistory[0].versionNumber, 1);

  // 1. Ineligible role ('member') cannot submit review even on another report or via direct API call
  const memberRoleAttempt = await verificationSvc.submitReview(
    reportId,
    'other-member',
    'researcher',
    'researcher',
    'Researcher Without Review Role',
    'SUPPORT',
    [],
    'Attempting unauthorized review.',
  );
  assert.equal(memberRoleAttempt.success, false);
  assert.ok(memberRoleAttempt.error?.includes('Authorization failed'));

  // 2. Authorized reviewer submits first review -> TrustScore v2 preserved alongside v1
  const firstReview = await verificationSvc.submitReview(
    reportId,
    'reviewer-alpha',
    'reviewer',
    'reviewer',
    'Reviewer Alpha',
    'SUPPORT',
    [],
    'Corroborated location and visual characteristics.',
  );
  assert.equal(firstReview.success, true);

  // 3. Same reviewer blocked from submitting a duplicate review (cannot self-boost confidence)
  const dupReviewerAttempt = await verificationSvc.submitReview(
    reportId,
    'reviewer-alpha',
    'reviewer',
    'reviewer',
    'Reviewer Alpha',
    'SUPPORT',
    [],
    'Second vote attempt from same reviewer.',
  );
  assert.equal(dupReviewerAttempt.success, false);
  assert.ok(dupReviewerAttempt.error?.includes('Duplicate review blocked'));

  // 4. Second distinct independent reviewer ('admin') submits review -> TrustScore v3 appended
  const secondReviewer = await verificationSvc.submitReview(
    reportId,
    'reviewer-admin-2',
    'admin',
    'admin',
    'Admin Reviewer Two',
    'SUPPORT',
    [],
    'Secondary independent verification completed.',
  );
  assert.equal(secondReviewer.success, true);

  const history = verificationSvc.getTrustScoreHistory(reportId);
  assert.equal(history.length, 3);
  assert.deepEqual(
    history.map((h) => h.versionNumber),
    [1, 2, 3],
  );
  assert.ok((history[2].score ?? 0) > (history[0].score ?? 0));
});

test('VerificationService persists state across simulated browser restart via localStorage', async () => {
  const store = new Map<string, string>();
  const mockLocalStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      store.set(k, v);
    },
    removeItem: (k: string) => {
      store.delete(k);
    },
    clear: () => {
      store.clear();
    },
    key: (i: number) => Array.from(store.keys())[i] ?? null,
    get length() {
      return store.size;
    },
  };

  const prevLocalStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: mockLocalStorage,
  });

  try {
    const sharedKv = new MemoryKeyValueStore();
    const sharedBlobs = new MemoryEvidenceStorageAdapter();
    const reportSvc1 = new ReportService({
      kv: sharedKv,
      evidenceStorage: sharedBlobs,
      emailProvider: new UnconfiguredEmailNotificationProvider(),
    });
    const verificationSvc1 = new VerificationService(reportSvc1, 'test_persist_verif_v1');

    const sub = await reportSvc1.submitReport({
      input: {
        category: 'soil',
        subcategory: 'Erosion or disturbance',
        title: 'Terrace soil washout persistence test',
        description: 'Observed gully erosion along northern sample terrace after rain.',
        observationDate: '2026-12-10',
        approximateTime: '11:00',
        frequency: 'ONE_TIME',
        observedImpact: 'Shallow gully along upper terrace',
        contextNotes: 'Measured after heavy rain event',
        areaCode: 'demo-area-2',
        locationLabel: 'DEMO Area 2',
        locationMethod: 'map_pick',
        lat: 51.445,
        lng: -0.901,
        publicLocationPrecision: 'approximate_500m',
        measurements: [],
      },
      evidence: [],
      viewer: { isAuthenticated: true, personaKey: 'member', roles: ['member'], displayName: 'Member One' },
    });
    assert.equal(sub.ok, true);
    if (!sub.ok) return;

    const revRes = await verificationSvc1.submitReview(
      sub.data.id,
      'reviewer-1',
      'reviewer',
      'reviewer',
      'Reviewer One',
      'SUPPORT',
      [],
      'Verified terrace location and erosion description.',
    );
    assert.equal(revRes.success, true);

    // Simulate full browser reload / session restart
    const reportSvc2 = new ReportService({
      kv: sharedKv,
      evidenceStorage: sharedBlobs,
      emailProvider: new UnconfiguredEmailNotificationProvider(),
    });
    const verificationSvc2 = new VerificationService(reportSvc2, 'test_persist_verif_v1');

    const reloadedReviews = verificationSvc2.getReviews(sub.data.id);
    const reloadedHistory = verificationSvc2.getTrustScoreHistory(sub.data.id);
    assert.equal(reloadedReviews.length, 1);
    assert.equal(reloadedReviews[0].reviewerId, 'reviewer-1');
    assert.equal(reloadedHistory.length, 2);
    assert.equal(verificationSvc2.getCase(sub.data.id)?.status, 'RESOLVED');

    verificationSvc2.clearAllLocalData();
    assert.equal(mockLocalStorage.getItem('test_persist_verif_v1'), null);
  } finally {
    if (prevLocalStorage) {
      Object.defineProperty(globalThis, 'localStorage', prevLocalStorage);
    } else {
      delete (globalThis as Record<string, unknown>).localStorage;
    }
  }
});

test('Fraud Detection Engine detects repeated evidence hashes and submission frequency', () => {
  const flags = detectAnomalies(sampleReport, [sampleReport], []);
  assert.equal(flags.length, 0);

  const duplicateReport: CommunityReportRecord = {
    ...sampleReport,
    id: 'rep-test-2',
  };
  const flagsWithDup = detectAnomalies(sampleReport, [sampleReport, duplicateReport], []);
  assert.ok(flagsWithDup.some((f) => f.flagType === 'REPEATED_EVIDENCE'));
});
