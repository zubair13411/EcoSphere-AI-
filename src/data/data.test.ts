import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildChartTextSummary,
  buildMeasurementAriaLabel,
  buildOrderedProvenanceTags,
  defaultDemoRepository,
  formatMeasurementValue,
  formatOriginLabel,
  formatReviewStateLabel,
  formatTimestampPair,
  RepositoryError,
  resolveStationStatusDisplay,
  summarizeAggregateOrigins,
} from './index';

test('provenance vocabulary formats labels cleanly with hyphens/spaces (§20.6)', () => {
  assert.equal(formatOriginLabel('COMMUNITY_REPORTED'), 'COMMUNITY-REPORTED');
  assert.equal(formatOriginLabel('MEASURED'), 'MEASURED');
  assert.equal(formatOriginLabel('UNAVAILABLE'), 'UNAVAILABLE');
  assert.equal(formatReviewStateLabel('UNDER_REVIEW'), 'UNDER REVIEW');
  assert.equal(formatReviewStateLabel('COMMUNITY_VERIFIED'), 'COMMUNITY-VERIFIED');
  assert.equal(formatReviewStateLabel('NOT_REVIEWED'), 'NOT REVIEWED');
});

test('missing or unavailable measurements never render as zero (§15.3, §20.6)', () => {
  const missing = formatMeasurementValue(null, 'µS/cm', 'UNAVAILABLE', 'MISSING');
  assert.equal(missing.isAvailable, false);
  assert.equal(missing.formattedNumber, '—');
  assert.equal(missing.displayText, 'Unavailable');

  const nullGood = formatMeasurementValue(null, 'mg/L', 'MEASURED', 'GOOD');
  assert.equal(nullGood.isAvailable, false);
  assert.equal(nullGood.formattedNumber, '—');

  // Actual numeric zero when measured and GOOD IS preserved as 0
  const genuineZero = formatMeasurementValue(0, 'NTU', 'MEASURED', 'GOOD');
  assert.equal(genuineZero.isAvailable, true);
  assert.equal(genuineZero.formattedNumber, '0');
  assert.equal(genuineZero.displayText, '0 NTU');
});

test('buildOrderedProvenanceTags preserves §15.3 display order: demo -> origin -> review -> quality -> confidence', () => {
  const tags = buildOrderedProvenanceTags({
    origin: 'INFERRED',
    sourceName: 'DEMO Spatial Model',
    observedAt: '2026-12-10T14:00:00Z',
    isDemo: true,
    isSimulated: true,
    reviewState: 'UNDER_REVIEW',
    quality: 'NOT_ASSESSED',
    confidence: 'MEDIUM',
    confidenceReason: 'Derived from 1 simulated station.',
    method: 'Spatial interpolation v0.4',
  });

  assert.deepEqual(
    tags.map((t) => `${t.category}:${t.label}`),
    [
      'demo:SIMULATED',
      'demo:DEMO',
      'origin:INFERRED',
      'review:UNDER REVIEW',
      'quality:NOT ASSESSED',
      'confidence:MEDIUM CONFIDENCE',
    ],
  );
  assert.ok(tags[3].tooltip.includes('Awaiting') || tags[3].tooltip.includes('assessment'));
  assert.ok(tags[5].tooltip.includes('not guaranteed accuracy'));
});

test('COMMUNITY-VERIFIED tooltip states community review is not scientific certification (§15.3)', () => {
  const tags = buildOrderedProvenanceTags({
    origin: 'COMMUNITY_REPORTED',
    sourceName: 'DEMO Community',
    observedAt: '2026-12-10T10:00:00Z',
    isDemo: true,
    isSimulated: false,
    reviewState: 'COMMUNITY_VERIFIED',
    quality: 'GOOD',
  });
  const reviewTag = tags.find((t) => t.category === 'review');
  assert.ok(reviewTag);
  assert.ok(reviewTag.tooltip.toLowerCase().includes('not scientific certification'));
});

test('SIMULATED devices never show Online even if raw StationStatus is ONLINE (§20.6)', () => {
  const simOnline = resolveStationStatusDisplay('ONLINE', 'SIMULATED');
  assert.equal(simOnline.label, 'Simulated');
  assert.equal(simOnline.tone, 'simulated');

  const physOnline = resolveStationStatusDisplay('ONLINE', 'PHYSICAL');
  assert.equal(physOnline.label, 'Online');
  assert.equal(physOnline.tone, 'success');
});

test('timestamp formatting preserves UTC and formats screen-reader sentence (§15.4)', () => {
  const ts = formatTimestampPair('2026-12-10T13:30:00Z');
  assert.equal(ts.utc, '2026-12-10 13:30 UTC');
  assert.ok(ts.shortDate.includes('10 December 13:30 UTC'));

  const sr = buildMeasurementAriaLabel({
    value: 7.2,
    unit: 'pH',
    context: {
      origin: 'MEASURED',
      sourceName: 'DEMO Station A',
      observedAt: '2026-12-10T13:30:00Z',
      isDemo: true,
      isSimulated: false,
      quality: 'GOOD',
    },
  });
  assert.equal(sr, 'Demo, 7.2 pH, measured, quality good, 10 December 13:30 UTC');
});

test('summarizeAggregateOrigins obeys §15.5 simulated propagation and completeness counts', () => {
  const agg = summarizeAggregateOrigins([
    { origin: 'MEASURED', isDemo: true, isSimulated: false, quality: 'GOOD' },
    { origin: 'IMPORTED', isDemo: true, isSimulated: false, quality: 'GOOD' },
    { origin: 'MEASURED', isDemo: true, isSimulated: true, quality: 'GOOD' },
    { origin: 'UNAVAILABLE', isDemo: true, isSimulated: false, quality: 'MISSING' },
  ]);

  assert.equal(agg.totalCount, 4);
  assert.equal(agg.availableCount, 3);
  assert.equal(agg.missingCount, 1);
  assert.equal(agg.completenessPct, 75);
  assert.equal(agg.isDemo, true);
  assert.equal(agg.isSimulated, true);
  assert.equal(agg.hasMixedSimulatedAndPhysical, true);
  assert.ok(agg.summaryText.includes('2 measured'));
  assert.ok(agg.summaryText.includes('1 imported'));
  assert.ok(agg.summaryText.includes('1 unavailable'));
});

test('buildChartTextSummary follows §15.1 template without interpretive claims', () => {
  const text = buildChartTextSummary({
    metric: 'Dissolved oxygen',
    location: 'DEMO Station A',
    from: '02:00 UTC',
    to: '14:00 UTC',
    values: [7.4, null, 6.8],
    unit: 'mg/L',
    source: 'DEMO Station A',
  });
  assert.equal(
    text,
    'Dissolved oxygen at DEMO Station A, 02:00 UTC to 14:00 UTC. 2 readings, ranging 6.8 to 7.4 mg/L. 1 gap. Source: DEMO Station A.',
  );
});

test('DemoRepository provides deterministic records across all 12+ domains and respects query controls', async () => {
  const [
    water,
    air,
    soil,
    observations,
    stations,
    devices,
    risks,
    forecasts,
    reports,
    verifications,
    trees,
    interventions,
    impacts,
    mapFeatures,
  ] = await Promise.all([
    defaultDemoRepository.getWaterMeasurements(),
    defaultDemoRepository.getAirMeasurements(),
    defaultDemoRepository.getSoilMeasurements(),
    defaultDemoRepository.getObservations(),
    defaultDemoRepository.getStations(),
    defaultDemoRepository.getDevices(),
    defaultDemoRepository.getRiskAssessments(),
    defaultDemoRepository.getForecasts(),
    defaultDemoRepository.getCommunityReports(),
    defaultDemoRepository.getVerificationRecords(),
    defaultDemoRepository.getTrees(),
    defaultDemoRepository.getInterventions(),
    defaultDemoRepository.getImpactRecords(),
    defaultDemoRepository.getMapFeatures(),
  ]);

  assert.ok(water.some((m) => m.value === null && m.origin === 'UNAVAILABLE'));
  assert.ok(air.some((m) => m.origin === 'INFERRED' && m.confidence === 'MEDIUM'));
  assert.ok(soil.some((m) => m.quality === 'POOR'));
  assert.ok(observations.length >= 3);
  assert.ok(stations.length >= 4);
  assert.ok(devices.some((d) => d.mode === 'SIMULATED'));
  assert.ok(risks.some((r) => r.level === 'INSUFFICIENT_DATA'));
  assert.ok(forecasts[0].points.some((p) => p.observed === null && p.predicted === null));
  assert.ok(
    reports.some((r) => r.status === 'SUBMITTED' && r.reviewState === 'NOT_REVIEWED'),
  );
  assert.ok(verifications.some((v) => v.decision === 'COMMUNITY_VERIFIED'));
  assert.ok(trees.some((t) => t.idCertainty === 'UNKNOWN'));
  assert.ok(interventions.some((i) => i.stage === 'IN_PROGRESS' && i.verificationState === 'NOT_SUBMITTED'));
  assert.ok(impacts.length >= 1);
  assert.ok(mapFeatures.length >= 10);

  // Force empty and failure hooks work deterministically
  const emptyWater = await defaultDemoRepository.getWaterMeasurements({ forceEmpty: true });
  assert.deepEqual(emptyWater, []);

  await assert.rejects(
    () => defaultDemoRepository.getStations({ simulateFailure: 'network' }),
    (err: unknown) => err instanceof RepositoryError && err.code === 'NETWORK',
  );
});
