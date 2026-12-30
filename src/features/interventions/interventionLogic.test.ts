import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  canTransitionStage,
  computeIndicatorDelta,
  computeLoopProgress,
  computeMilestoneProgress,
  computeOverdueDays,
  formatParticipantPrivacySummary,
  neutralizeCsvCell,
  validateInterventionDraftStep,
} from './interventionLogic';

describe('Feature 16 Intervention Logic (pure helpers)', () => {
  it('enforces allowed stage transitions strictly', () => {
    assert.equal(canTransitionStage('DRAFT', 'PROPOSED'), true);
    assert.equal(canTransitionStage('DRAFT', 'APPROVED'), false);
    assert.equal(canTransitionStage('PROPOSED', 'APPROVED'), true);
    assert.equal(canTransitionStage('APPROVED', 'IN_PROGRESS'), true);
    assert.equal(canTransitionStage('IN_PROGRESS', 'PAUSED'), true);
    assert.equal(canTransitionStage('PAUSED', 'IN_PROGRESS'), true);
    assert.equal(canTransitionStage('IN_PROGRESS', 'COMPLETED'), true);
    assert.equal(canTransitionStage('COMPLETED', 'IN_PROGRESS'), false);
    assert.equal(canTransitionStage('CANCELLED', 'PROPOSED'), false);
  });

  it('never treats COMPLETED as VERIFIED in loop progress', () => {
    const completedUnverified = computeLoopProgress({
      linkedEvidenceCount: 1,
      stage: 'COMPLETED',
      verificationState: 'NOT_SUBMITTED',
      hasAfterData: true,
    });
    const verificationStep = completedUnverified.find((s) => s.key === 'verification');
    assert.equal(verificationStep?.state, 'current');

    const completedVerified = computeLoopProgress({
      linkedEvidenceCount: 1,
      stage: 'COMPLETED',
      verificationState: 'COMMUNITY_VERIFIED',
      hasAfterData: true,
    });
    assert.equal(completedVerified.find((s) => s.key === 'verification')?.state, 'done');
  });

  it('computes overdue days and milestone progress deterministically', () => {
    assert.equal(computeOverdueDays('2026-01-10', false, '2026-01-15T12:00:00Z'), 4);
    assert.equal(computeOverdueDays('2026-01-10', true, '2026-01-15T12:00:00Z'), 0);
    assert.equal(computeOverdueDays('2026-01-20', false, '2026-01-15T12:00:00Z'), 0);

    const prog = computeMilestoneProgress(
      [
        { completed: true, dueDate: '2026-01-05' },
        { completed: false, dueDate: '2026-01-10' },
        { completed: false, dueDate: '2026-01-30' },
      ],
      '2026-01-15T12:00:00Z',
    );
    assert.equal(prog.completed, 1);
    assert.equal(prog.total, 3);
    assert.equal(prog.percent, 33);
    assert.equal(prog.overdueCount, 1);
  });

  it('never coerces missing indicator measurements to 0', () => {
    assert.deepEqual(computeIndicatorDelta(null, null), {
      absolute: null,
      percent: null,
      status: 'MISSING_BOTH',
    });
    assert.deepEqual(computeIndicatorDelta(null, 12), {
      absolute: null,
      percent: null,
      status: 'MISSING_BASELINE',
    });
    assert.deepEqual(computeIndicatorDelta(20, null), {
      absolute: null,
      percent: null,
      status: 'NOT_MEASURED',
    });
    assert.deepEqual(computeIndicatorDelta(20, 10), {
      absolute: -10,
      percent: -50,
      status: 'MEASURED',
    });
    assert.deepEqual(computeIndicatorDelta(0, 5), {
      absolute: 5,
      percent: null,
      status: 'MEASURED',
    });
  });

  it('masks small participant groups for privacy', () => {
    assert.match(formatParticipantPrivacySummary(0), /No participants/i);
    assert.match(formatParticipantPrivacySummary(3), /Small group/i);
    assert.equal(formatParticipantPrivacySummary(8), '8 community contributors');
  });

  it('neutralizes CSV spreadsheet formula injection payloads', () => {
    assert.equal(neutralizeCsvCell('=CMD|"/c calc"!A0'), '"\'=CMD|""/c calc""!A0"');
    assert.equal(neutralizeCsvCell('+1+1'), "'+1+1");
    assert.equal(neutralizeCsvCell('@SUM(A1)'), "'@SUM(A1)");
    assert.equal(neutralizeCsvCell('Safe, value'), '"Safe, value"');
    assert.equal(neutralizeCsvCell(null), '');
  });

  it('validates wizard steps accurately', () => {
    assert.ok(validateInterventionDraftStep(1, { category: 'water', title: 'Hi', problem: 'short' }).length >= 2);
    assert.equal(
      validateInterventionDraftStep(1, {
        category: 'water',
        title: 'Clean creek reach',
        problem: 'Elevated turbidity observed after storms.',
      }).length,
      0,
    );
    assert.ok(validateInterventionDraftStep(5, { start: '2026-05-10', end: '2026-05-01', milestones: [] }).length >= 2);
    assert.ok(validateInterventionDraftStep(6, { indicators: [] }).length === 1);
  });
});
