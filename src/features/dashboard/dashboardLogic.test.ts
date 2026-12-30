import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  createDefaultOnboardingState,
  createDefaultProfileForPersona,
  createDefaultSettings,
  detectFirebaseAuthConfig,
} from '../../app/auth/authLogic';
import {
  DEMO_AIR_MEASUREMENTS,
  DEMO_DEVICES,
  DEMO_FORECASTS,
  DEMO_INTERVENTIONS,
  DEMO_OBSERVATIONS,
  DEMO_REPORTS,
  DEMO_RESEARCH_ITEMS,
  DEMO_RISK_ASSESSMENTS,
  DEMO_SOIL_MEASUREMENTS,
  DEMO_STATIONS,
  DEMO_TREES,
  DEMO_WATER_MEASUREMENTS,
} from '../../data/demo/demoFixtures';
import { defaultDemoRepository } from '../../data/demo/demoRepository';
import type { MeasurementRecord } from '../../data/types';
import {
  DEFAULT_DASHBOARD_FILTERS,
  applyGeographicPrivacyMask,
  buildCoverageSummary,
  buildDataQualitySummary,
  buildGeographicAreaSummaries,
  buildOverviewIntelligence,
  buildRoleAwareDashboardSlices,
  buildSearchFromDashboardFilters,
  buildTrendsDataset,
  isRecordWithinTimeWindow,
  maskMapMarkersForPrivacy,
  parseDashboardFiltersFromSearch,
  parseTimestampMs,
  resolveGreeting,
  sanitizeFiniteNumber,
} from './dashboardLogic';
import {
  buildTrendsCsvContent,
  loadOverviewPanel,
  loadTrendsPanel,
} from './dashboardService';

describe('Dashboard pure aggregations & malformed record guards', () => {
  it('computes overview counts from real DEMO records and excludes missing values from physical count', () => {
    const allMeasurements = [
      ...DEMO_WATER_MEASUREMENTS,
      ...DEMO_AIR_MEASUREMENTS,
      ...DEMO_SOIL_MEASUREMENTS,
    ];
    const summary = buildOverviewIntelligence({
      measurements: allMeasurements,
      stations: DEMO_STATIONS,
      observations: DEMO_OBSERVATIONS,
      reports: DEMO_REPORTS,
      interventions: DEMO_INTERVENTIONS,
      riskAssessments: DEMO_RISK_ASSESSMENTS,
      anchorTimestampUtc: '2026-12-10T14:00:00Z',
      isDemoMode: true,
    });

    assert.equal(summary.dataMode, 'DEMO');
    // Physical measurements with finite values: pH (7.2), DO (6.8), Turbidity (28.4), Soil moist (24.6), Soil OC (2.1) = 5
    // Conductivity is MISSING/null (counted in missingValuesCount = 1)
    // Plus 2 physical observations (DEMO_OBS_01, DEMO_OBS_02) -> 5 + 2 = 7
    assert.equal(summary.observationsAndMeasurementsCount, 7);
    assert.equal(summary.missingValuesCount, 1);
    assert.equal(summary.simulatedReadingsCount, 3);
    // Physical stations: DEMO_STN_W1 (MANUAL), DEMO_STN_S1 (DELAYED) are reporting; DEMO_STN_W2 is OFFLINE; SIMULATED_STN_A1 is simulated
    assert.equal(summary.activeStationsReportingCount, 2);
    assert.equal(summary.totalPhysicalStationsCount, 3);
    assert.equal(summary.simulatedStationsCount, 1);
    assert.equal(summary.openReportsCount, 2); // DEMO_RPT_01 UNDER_REVIEW + DEMO_RPT_03 SUBMITTED
    assert.equal(summary.reportsTotalCount, 3);
    assert.equal(summary.reportsVerifiedCount, 1);
    assert.equal(summary.provenanceAvailabilityBadge, '7 of 8 available (88%)');
    assert.equal(summary.activeInterventionsCount, 1);
    assert.equal(summary.milestoneProgressLabel, '1 of 3 milestones completed');
  });

  it('never coerces null, NaN, or empty records into 0 metrics and flags INSUFFICIENT_DATA', () => {
    const summary = buildOverviewIntelligence({
      measurements: [],
      stations: [],
      observations: [],
      reports: [],
      interventions: [],
      riskAssessments: [],
      anchorTimestampUtc: '2026-12-10T14:00:00Z',
      isDemoMode: false,
    });

    assert.equal(summary.dataMode, 'INSUFFICIENT_DATA');
    assert.equal(summary.observationsAndMeasurementsCount, null);
    assert.equal(summary.activeStationsReportingCount, null);
    assert.equal(summary.openReportsCount, null);
    assert.equal(summary.activeInterventionsCount, null);
    assert.equal(sanitizeFiniteNumber(Number.NaN), null);
    assert.equal(sanitizeFiniteNumber(Number.POSITIVE_INFINITY), null);
  });

  it('handles malformed timestamps safely without crashing time-range filters', () => {
    assert.equal(parseTimestampMs('not-a-date'), null);
    assert.equal(parseTimestampMs(undefined), null);
    assert.equal(isRecordWithinTimeWindow('invalid-iso', 1000), false);

    const malformedMeasurement: MeasurementRecord = {
      ...DEMO_WATER_MEASUREMENTS[0],
      id: 'MALFORMED_1',
      value: Number.NaN,
      observedAt: 'bad-timestamp',
    };
    const qc = buildDataQualitySummary({
      measurements: [malformedMeasurement],
      stations: DEMO_STATIONS,
      reports: DEMO_REPORTS,
    });
    assert.equal(qc.incompleteOrMissingCount >= 1, true);
  });
});

describe('Station status & simulated vs physical boundaries', () => {
  it('never labels SIMULATED stations as Online and marks empty domains as UNAVAILABLE', () => {
    const coverage = buildCoverageSummary(DEMO_STATIONS);
    const airDomain = coverage.find((c) => c.domain === 'air');
    assert.ok(airDomain);
    assert.equal(airDomain.status, 'ready');
    assert.equal(airDomain.stations[0].status, 'ONLINE'); // raw fixture intentionally ONLINE
    assert.equal(airDomain.stations[0].displayLabel, 'Simulated'); // §20.6 enforced

    // Filter to water stations only -> air and soil must return UNAVAILABLE
    const waterOnlyCoverage = buildCoverageSummary(
      DEMO_STATIONS.filter((s) => s.domain === 'water'),
    );
    assert.equal(waterOnlyCoverage.find((c) => c.domain === 'air')?.status, 'unavailable');
    assert.equal(waterOnlyCoverage.find((c) => c.domain === 'soil')?.status, 'unavailable');
  });
});

describe('Role-aware payload sanitization & privilege boundaries', () => {
  const providerCapabilities = detectFirebaseAuthConfig({});
  const settings = createDefaultSettings();

  it('strips reviewerQueue and adminDiagnostics from member and researcher payloads', () => {
    const memberProfile = createDefaultProfileForPersona('member');
    const memberSlice = buildRoleAwareDashboardSlices({
      roles: ['member'],
      profile: memberProfile,
      onboarding: createDefaultOnboardingState('member'),
      settings,
      providerCapabilities,
      isDemoMode: true,
      reports: DEMO_REPORTS,
      interventions: DEMO_INTERVENTIONS,
      stations: DEMO_STATIONS,
      devices: DEMO_DEVICES,
      measurements: DEMO_WATER_MEASUREMENTS,
      trees: DEMO_TREES,
      researchItems: DEMO_RESEARCH_ITEMS,
      localUserReportsCount: 0,
    });

    assert.equal(memberSlice.emphasizedLayout, 'member');
    assert.equal(memberSlice.reviewerQueue, null);
    assert.equal(memberSlice.adminDiagnostics, null);
    assert.equal(memberSlice.personalWorkspace.personalReportsCount, 0);
    assert.equal(
      memberSlice.quickActions.some((q) => q.to.startsWith('/app/admin')),
      false,
    );

    const researcherProfile = createDefaultProfileForPersona('researcher');
    const researcherSlice = buildRoleAwareDashboardSlices({
      roles: ['researcher'],
      profile: researcherProfile,
      onboarding: createDefaultOnboardingState('researcher'),
      settings,
      providerCapabilities,
      isDemoMode: true,
      reports: DEMO_REPORTS,
      interventions: DEMO_INTERVENTIONS,
      stations: DEMO_STATIONS,
      devices: DEMO_DEVICES,
      measurements: [...DEMO_WATER_MEASUREMENTS, ...DEMO_SOIL_MEASUREMENTS],
      trees: DEMO_TREES,
      researchItems: DEMO_RESEARCH_ITEMS,
      localUserReportsCount: 0,
    });

    assert.equal(researcherSlice.emphasizedLayout, 'researcher');
    assert.equal(researcherSlice.reviewerQueue, null);
    assert.equal(researcherSlice.adminDiagnostics, null);
    assert.ok(researcherSlice.tasks.some((t) => t.id === 'task-research-qc'));
  });

  it('grants reviewerQueue to reviewer and full union to admin including SystemIntegrations', () => {
    const reviewerProfile = createDefaultProfileForPersona('reviewer');
    const reviewerSlice = buildRoleAwareDashboardSlices({
      roles: ['reviewer'],
      profile: reviewerProfile,
      onboarding: createDefaultOnboardingState('reviewer'),
      settings,
      providerCapabilities,
      isDemoMode: true,
      reports: DEMO_REPORTS,
      interventions: DEMO_INTERVENTIONS,
      stations: DEMO_STATIONS,
      devices: DEMO_DEVICES,
      measurements: DEMO_WATER_MEASUREMENTS,
      trees: DEMO_TREES,
      researchItems: DEMO_RESEARCH_ITEMS,
      localUserReportsCount: 0,
    });

    assert.ok(reviewerSlice.reviewerQueue);
    assert.equal(reviewerSlice.reviewerQueue.pendingReportsCount, 2);
    assert.equal(reviewerSlice.adminDiagnostics, null);

    const adminProfile = createDefaultProfileForPersona('admin');
    const adminSlice = buildRoleAwareDashboardSlices({
      roles: ['admin', 'reviewer'],
      profile: adminProfile,
      onboarding: createDefaultOnboardingState('admin'),
      settings,
      providerCapabilities,
      isDemoMode: true,
      reports: DEMO_REPORTS,
      interventions: DEMO_INTERVENTIONS,
      stations: DEMO_STATIONS,
      devices: DEMO_DEVICES,
      measurements: DEMO_WATER_MEASUREMENTS,
      trees: DEMO_TREES,
      researchItems: DEMO_RESEARCH_ITEMS,
      localUserReportsCount: 0,
    });

    assert.ok(adminSlice.reviewerQueue);
    assert.ok(adminSlice.adminDiagnostics);
    assert.equal(adminSlice.adminDiagnostics.offlineOrAlertStationsCount, 2); // DEMO_STN_W2 offline + DEMO_STN_S1 delayed
    assert.equal(adminSlice.adminDiagnostics.rejectedTelemetryPacketsCount, 2);
    assert.ok(
      adminSlice.adminDiagnostics.integrations.some(
        (i) => i.id === 'firebase-auth' && i.statusLabel === 'NOT CONNECTED',
      ),
    );
  });
});

describe('Geographic privacy masking & area breakdown', () => {
  it('masks exact coordinates based on user precision setting and scrubs street-like labels', () => {
    const exactLoc = {
      lat: 51.459123,
      lng: -0.935876,
      precisionM: 12,
      label: '14 Example Street Creek Culvert',
      areaCode: 'demo-area-1',
    };

    const maskedAreaOnly = applyGeographicPrivacyMask(exactLoc, 'area_only');
    assert.equal(maskedAreaOnly.isApproximate, true);
    assert.equal(maskedAreaOnly.precisionM >= 1000, true);
    assert.equal(maskedAreaOnly.label.includes('14 Example Street'), false);

    const masked500 = applyGeographicPrivacyMask(exactLoc, 'approximate_500m');
    assert.equal(masked500.precisionM >= 500, true);
    assert.equal(masked500.isApproximate, true);
    assert.notEqual(masked500.lat, exactLoc.lat);
    assert.equal(masked500.label.includes('14 Example Street'), false);
  });

  it('groups records cleanly by area distinguishing verified, unverified, and simulated', async () => {
    const markers = await defaultDemoRepository.getMapFeatures({});
    const maskedMarkers = maskMapMarkersForPrivacy(markers, 'area_only');
    const reportMarker = maskedMarkers.find((m) => m.layer === 'reports');
    assert.ok(reportMarker);
    assert.equal(reportMarker.location.precisionM >= 1000, true);

    const summaries = buildGeographicAreaSummaries({
      observations: DEMO_OBSERVATIONS,
      reports: DEMO_REPORTS,
      stations: DEMO_STATIONS,
      riskAssessments: DEMO_RISK_ASSESSMENTS,
    });
    const area1 = summaries.find((s) => s.areaCode === 'demo-area-1');
    const area2 = summaries.find((s) => s.areaCode === 'demo-area-2');
    assert.ok(area1);
    assert.ok(area2);
    assert.equal(area2.verifiedCount >= 2, true); // DEMO_OBS_02 + DEMO_RPT_02
    assert.equal(area1.simulatedCount >= 1, true);
  });
});

describe('Trends series, URL filters & independent panel fault isolation', () => {
  it('preserves null gaps in Dissolved Oxygen series and excludes forecast when simulated is off', () => {
    const withSim = buildTrendsDataset({
      datasetKey: 'water_do',
      filters: { ...DEFAULT_DASHBOARD_FILTERS, includeSimulated: true },
      measurements: DEMO_WATER_MEASUREMENTS,
      forecasts: DEMO_FORECASTS,
      reports: DEMO_REPORTS,
      observations: DEMO_OBSERVATIONS,
      cutoffMs: null,
      anchorTimestampUtc: '2026-12-10T14:00:00Z',
      isDemoMode: true,
    });

    assert.equal(withSim.status, 'ready');
    assert.equal(withSim.series.length, 2);
    assert.equal(withSim.series[0].points[2].value, null); // 06:00 UTC null gap preserved!

    const csv = buildTrendsCsvContent(withSim);
    assert.equal(csv.includes('UNAVAILABLE'), true);

    const withoutSim = buildTrendsDataset({
      datasetKey: 'air_readings',
      filters: { ...DEFAULT_DASHBOARD_FILTERS, dataset: 'air_readings', includeSimulated: false },
      measurements: DEMO_AIR_MEASUREMENTS,
      forecasts: DEMO_FORECASTS,
      reports: DEMO_REPORTS,
      observations: DEMO_OBSERVATIONS,
      cutoffMs: null,
      anchorTimestampUtc: '2026-12-10T14:00:00Z',
      isDemoMode: true,
    });

    assert.equal(withoutSim.status, 'empty');
    assert.equal(withoutSim.series.length, 0);
  });

  it('round-trips URL query filter state cleanly and isolates repository failures per panel', async () => {
    const customFilters = {
      ...DEFAULT_DASHBOARD_FILTERS,
      areaCode: 'demo-area-2',
      timeRange: '30d' as const,
      includeSimulated: false,
      dataset: 'soil_readings' as const,
      chartType: 'bar' as const,
    };
    const qs = buildSearchFromDashboardFilters(customFilters);
    const parsed = parseDashboardFiltersFromSearch(qs);
    assert.deepEqual(parsed, customFilters);

    const failedOverview = await loadOverviewPanel({
      filters: DEFAULT_DASHBOARD_FILTERS,
      fault: 'network',
    });
    assert.equal(failedOverview.status, 'error');

    const healthyTrends = await loadTrendsPanel({
      filters: DEFAULT_DASHBOARD_FILTERS,
    });
    assert.equal(healthyTrends.status, 'ready');
  });

  it('formats time-of-day greeting cleanly', () => {
    assert.equal(
      resolveGreeting('DEMO Community Member', new Date('2026-12-10T09:00:00')),
      'Good morning, DEMO Community Member',
    );
    assert.equal(
      resolveGreeting('DEMO Researcher', new Date('2026-12-10T15:00:00')),
      'Good afternoon, DEMO Researcher',
    );
    assert.equal(
      resolveGreeting('DEMO Admin', new Date('2026-12-10T21:00:00')),
      'Good evening, DEMO Admin',
    );
  });
});
