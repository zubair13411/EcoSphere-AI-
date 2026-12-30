import test from 'node:test';
import assert from 'node:assert';
import { defaultReportService } from '../reports/reportService';
import { defaultVerificationService } from './verificationService';
import { evaluateRouteAccess } from '../../app/guards';
import { ROUTE_CATALOG } from '../../app/routeCatalog';
import type { ReportDraftInput } from '../reports/reportLifecycle';

const TEST_MEMBER = {
  isAuthenticated: true,
  personaKey: 'member' as const,
  roles: ['member' as const],
  displayName: 'Audit Test Member',
};

const TEST_REVIEWER = {
  isAuthenticated: true,
  personaKey: 'reviewer' as const,
  roles: ['reviewer' as const],
  displayName: 'Audit Test Reviewer',
};

const TEST_ADMIN = {
  isAuthenticated: true,
  personaKey: 'admin' as const,
  roles: ['admin' as const],
  displayName: 'Audit Test Administrator',
};

function createDraftInput(overrides: Partial<ReportDraftInput> = {}): ReportDraftInput {
  return {
    category: 'water',
    subcategory: 'Discharge or pipe flow',
    title: 'Audit Stream Discoloration',
    description: 'Noticed persistent discoloration and oily film downstream of culvert.',
    observationDate: '2026-12-10',
    approximateTime: '10:00',
    frequency: 'ONGOING',
    observedImpact: 'Discoloration spreading across 30m',
    contextNotes: 'Initial observation during field audit',
    areaCode: 'demo-area-1',
    locationLabel: 'Culvert Outfall Basin',
    locationMethod: 'map_pick',
    lat: 51.52,
    lng: -0.12,
    publicLocationPrecision: 'approximate_500m',
    measurements: [],
    evidence: [],
    ...overrides,
  };
}

test('Workflow A: User creates draft, saves, restores, and submits report', async () => {
  const draftInput = createDraftInput({
    measurements: [
      {
        id: 'm-audit-1',
        parameter: 'pH (strip)',
        value: 6.8,
        unit: 'pH',
        source: 'manual_entry',
      },
    ],
  });

  // 1. Save draft
  const draftRes = defaultReportService.saveDraft({ input: draftInput, viewer: TEST_MEMBER });
  assert.strictEqual(draftRes.ok, true);
  if (!draftRes.ok) return;

  const reportId = draftRes.data.id;
  assert.strictEqual(draftRes.data.status, 'DRAFT');

  // 2. Read draft back
  const readRes = defaultReportService.getReportById(reportId, TEST_MEMBER);
  assert.strictEqual(readRes.ok, true);
  if (!readRes.ok) return;
  assert.strictEqual(readRes.data.title, 'Audit Stream Discoloration');

  // 3. Submit report
  const submitRes = await defaultReportService.submitReport({
    input: {
      ...draftInput,
      id: reportId,
    },
    viewer: TEST_MEMBER,
  });
  assert.strictEqual(submitRes.ok, true);
  if (!submitRes.ok) return;
  assert.strictEqual(submitRes.data.status, 'SUBMITTED');
});

test('Workflow B: Report submission to community verification and TrustScore persistence', async () => {
  const draftInput = createDraftInput({
    category: 'air',
    subcategory: 'Industrial emissions',
    title: 'Strong Odor Near Processing Facility',
    description: 'Sulfuric odor observed intermittently over a 4-hour window with visible smoke plume.',
    observationDate: '2026-12-10',
    approximateTime: '12:00',
    frequency: 'REPEATED',
    areaCode: 'demo-area-1',
    locationLabel: 'Processing Facility Perimeter',
    lat: 51.51,
    lng: -0.09,
  });

  const submitRes = await defaultReportService.submitReport({
    input: draftInput,
    viewer: TEST_MEMBER,
  });
  assert.strictEqual(submitRes.ok, true);
  if (!submitRes.ok) return;
  const reportId = submitRes.data.id;

  // Verify verification service recognizes the new report
  const vCase = defaultVerificationService.getCase(reportId);
  assert.ok(vCase !== undefined);
  assert.strictEqual(vCase?.reportId, reportId);

  // Submit independent review by authorized reviewer
  const reviewRes = await defaultVerificationService.submitReview(
    reportId,
    TEST_REVIEWER.personaKey,
    TEST_REVIEWER.personaKey,
    TEST_REVIEWER.roles[0],
    TEST_REVIEWER.displayName,
    'SUPPORT',
    [{ criterionKey: 'evidence_validity', criterionLabel: 'Evidence validity', passed: true }],
    'Verified with local station air readings.',
  );
  assert.strictEqual(reviewRes.success, true);

  // Check updated TrustScore
  const ts = defaultVerificationService.getTrustScore(reportId);
  assert.ok(ts !== undefined);
  assert.ok(ts?.score !== null && ts?.score !== undefined);

  // Check updated report status
  const updatedReport = defaultReportService.getReportById(reportId, TEST_MEMBER);
  assert.strictEqual(updatedReport.ok, true);
  if (updatedReport.ok) {
    assert.strictEqual(updatedReport.data.status, 'VERIFIED');
  }
});

test('Workflow C: Dispute filing, escalation and administrative resolution', async () => {
  const draftInput = createDraftInput({
    category: 'waste',
    subcategory: 'Illegal dumping',
    title: 'Illegal Fly-Tipping Site',
    description: 'Bulk construction debris dumped along agricultural access track.',
    observationDate: '2026-12-10',
    areaCode: 'demo-area-1',
    locationLabel: 'Access Track',
    lat: 51.49,
    lng: -0.11,
  });

  const submitRes = await defaultReportService.submitReport({
    input: draftInput,
    viewer: TEST_MEMBER,
  });
  assert.strictEqual(submitRes.ok, true);
  if (!submitRes.ok) return;
  const reportId = submitRes.data.id;

  // Reviewer initially marks DO_NOT_SUPPORT
  await defaultVerificationService.submitReview(
    reportId,
    TEST_REVIEWER.personaKey,
    TEST_REVIEWER.personaKey,
    TEST_REVIEWER.roles[0],
    TEST_REVIEWER.displayName,
    'DO_NOT_SUPPORT',
    [],
    'Insufficient initial photo evidence.',
  );

  // Submitter files dispute
  const disputeRes = defaultVerificationService.submitDispute(
    reportId,
    TEST_MEMBER.personaKey,
    TEST_MEMBER.displayName,
    'Debris site was re-photographed and location validated.',
    [],
  );
  assert.strictEqual(disputeRes.success, true);

  const disputes = defaultVerificationService.getDisputes(reportId);
  assert.strictEqual(disputes.length, 1);
  assert.strictEqual(disputes[0].status, 'OPEN');

  // Administrator resolves dispute
  const resolveRes = await defaultVerificationService.resolveDispute(
    reportId,
    disputes[0].id,
    TEST_ADMIN.personaKey,
    TEST_ADMIN.displayName,
    'Additional context accepted; re-verified.',
    'VERIFIED',
  );
  assert.strictEqual(resolveRes.success, true);

  const resolvedReport = defaultReportService.getReportById(reportId, TEST_MEMBER);
  assert.strictEqual(resolvedReport.ok, true);
  if (resolvedReport.ok) {
    assert.strictEqual(resolvedReport.data.status, 'VERIFIED');
  }
});

test('Workflow E: Role-based access control and self-review protection', async () => {
  const draftInput = createDraftInput({
    category: 'soil',
    subcategory: 'Soil degradation',
    title: 'Soil Compaction Assessment',
    description: 'Compaction tests performed along park path boundary with significant compaction.',
    observationDate: '2026-12-10',
    areaCode: 'demo-area-1',
    lat: 51.5,
    lng: -0.1,
  });

  const submitRes = await defaultReportService.submitReport({
    input: draftInput,
    viewer: TEST_MEMBER,
  });
  assert.strictEqual(submitRes.ok, true);
  if (!submitRes.ok) return;
  const reportId = submitRes.data.id;

  // Author attempts self-review
  const selfReviewRes = await defaultVerificationService.submitReview(
    reportId,
    TEST_MEMBER.personaKey,
    TEST_MEMBER.personaKey,
    TEST_MEMBER.roles[0],
    TEST_MEMBER.displayName,
    'SUPPORT',
    [],
    'I agree with my own report.',
  );
  assert.strictEqual(selfReviewRes.success, false);
  assert.ok(selfReviewRes.error?.includes('Self-review prevention'));

  // Route guard evaluation on verification queue
  const queueMeta = ROUTE_CATALOG.find((r) => r.path === '/app/verification/queue');
  assert.ok(queueMeta !== undefined);
  if (queueMeta) {
    // Unprivileged member must be denied access to reviewer queue
    const memberAccess = evaluateRouteAccess(queueMeta, true, ['member'], '/app/verification/queue');
    assert.strictEqual(memberAccess.status, 'redirect-denied');

    // Reviewer access is allowed
    const reviewerAccess = evaluateRouteAccess(queueMeta, true, ['reviewer'], '/app/verification/queue');
    assert.strictEqual(reviewerAccess.status, 'allow');
  }
});
