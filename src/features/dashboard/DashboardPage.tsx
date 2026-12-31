import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useAuth } from '../../app/authContext';
import type { RouteMeta } from '../../app/routeCatalog';
import { AppShell } from '../../components/layout';
import { Accordion } from '../../components/ui';
import { useShowcaseDemo } from '../../demo/ShowcaseDemoContext';
import { defaultReportService } from '../reports/reportService';
import {
  DEFAULT_DASHBOARD_FILTERS,
  type DashboardFilterState,
  type DashboardOverviewSummary,
  type TrendsChartBundle,
  buildSearchFromDashboardFilters,
  parseDashboardFiltersFromSearch,
} from './dashboardLogic';
import {
  type CoverageQualityPanelPayload,
  type GeographicPanelPayload,
  type OperationsPanelPayload,
  type PanelAsyncState,
  type PersistedDashboardView,
  deleteDashboardViewLocal,
  getSavedDashboardViews,
  loadCoverageQualityPanel,
  loadGeographicPanel,
  loadOperationsPanel,
  loadOverviewPanel,
  loadRiskPanel,
  loadTrendsPanel,
  markAllNotificationsReadLocal,
  markNotificationReadLocal,
  saveDashboardViewLocal,
} from './dashboardService';
import { ApiEcoSphereRepository, defaultApiRepository } from '../../data/api/apiRepository';
import type { RiskAssessmentRecord } from '../../data/types';
import { DashboardHeaderControls } from './DashboardHeaderControls';
import { IntelligenceSummaryPanel } from './IntelligenceSummaryPanel';
import { PersonalWorkspacePanel } from './PersonalWorkspacePanel';
import { EnvironmentalTrendsPanel } from './EnvironmentalTrendsPanel';
import { GeographicSummaryPanel } from './GeographicSummaryPanel';
import { RiskOverviewPanel } from './RiskOverviewPanel';
import { RoleOperationsRow } from './RoleOperationsRow';
import { CoverageQualityRow } from './CoverageQualityRow';
import { LiveProvidersAndStreamsPanel } from '../monitoring';

function createInitialLoadingState<T>(dataMode: 'DEMO' | 'REAL' = 'DEMO'): PanelAsyncState<T> {
  return {
    status: 'loading',
    data: null,
    dataMode,
  };
}

export const DashboardPage: React.FC<{ routeMeta: RouteMeta }> = ({ routeMeta }) => {
  const {
    personaKey,
    roles,
    profile,
    onboarding,
    settings,
    providerCapabilities,
    isDemoMode,
  } = useAuth();
  const { isShowcaseDemo, showcaseIdentity, setShowExplorerDrawer } = useShowcaseDemo();
  const [searchParams, setSearchParams] = useSearchParams();

  const filters = useMemo(
    () => parseDashboardFiltersFromSearch(searchParams.toString()),
    [searchParams],
  );

  const [savedViews, setSavedViews] = useState<PersistedDashboardView[]>(() =>
    getSavedDashboardViews(personaKey),
  );
  const [reportRevision, setReportRevision] = useState(0);

  useEffect(() => {
    setSavedViews(getSavedDashboardViews(personaKey));
  }, [personaKey]);

  useEffect(() => {
    const unsub = defaultReportService.subscribe(() => setReportRevision((r) => r + 1));
    return unsub;
  }, []);

  const initialMode = isDemoMode ? 'DEMO' : 'REAL';
  const [overviewState, setOverviewState] = useState<PanelAsyncState<DashboardOverviewSummary>>(() =>
    createInitialLoadingState(initialMode),
  );
  const [trendsState, setTrendsState] = useState<PanelAsyncState<TrendsChartBundle>>(() =>
    createInitialLoadingState(initialMode),
  );
  const [geoState, setGeoState] = useState<PanelAsyncState<GeographicPanelPayload>>(() =>
    createInitialLoadingState(initialMode),
  );
  const [riskState, setRiskState] = useState<PanelAsyncState<RiskAssessmentRecord[]>>(() =>
    createInitialLoadingState(initialMode),
  );
  const [opsState, setOpsState] = useState<PanelAsyncState<OperationsPanelPayload>>(() =>
    createInitialLoadingState(initialMode),
  );
  const [coverageState, setCoverageState] = useState<PanelAsyncState<CoverageQualityPanelPayload>>(() =>
    createInitialLoadingState(initialMode),
  );

  // Guard against stale overlapping async responses after filter/role changes
  const requestSeqRef = useRef(0);

  const updateFilters = useCallback(
    (patch: Partial<DashboardFilterState>) => {
      const merged: DashboardFilterState = { ...filters, ...patch };
      const nextSearch = buildSearchFromDashboardFilters(merged).replace(/^\?/, '');
      setSearchParams(nextSearch, { replace: true });
    },
    [filters, setSearchParams],
  );

  const resetFilters = useCallback(() => {
    setSearchParams('', { replace: true });
  }, [setSearchParams]);

  const activeRepository = isDemoMode ? undefined : defaultApiRepository;

  const invalidateLiveRepoCache = useCallback(() => {
    if (!isDemoMode && defaultApiRepository instanceof ApiEcoSphereRepository) {
      defaultApiRepository.invalidateCache();
    }
  }, [isDemoMode]);

  const fetchOverview = useCallback(async () => {
    const seq = requestSeqRef.current;
    invalidateLiveRepoCache();
    setOverviewState((prev) => ({ ...prev, status: 'loading' }));
    const res = await loadOverviewPanel({ repository: activeRepository, filters, isDemoMode });
    if (requestSeqRef.current === seq) setOverviewState(res);
  }, [activeRepository, filters, invalidateLiveRepoCache, isDemoMode]);

  const fetchTrends = useCallback(async () => {
    const seq = requestSeqRef.current;
    invalidateLiveRepoCache();
    setTrendsState((prev) => ({ ...prev, status: 'loading' }));
    const res = await loadTrendsPanel({ repository: activeRepository, filters, isDemoMode });
    if (requestSeqRef.current === seq) setTrendsState(res);
  }, [activeRepository, filters, invalidateLiveRepoCache, isDemoMode]);

  const fetchGeo = useCallback(async () => {
    const seq = requestSeqRef.current;
    invalidateLiveRepoCache();
    setGeoState((prev) => ({ ...prev, status: 'loading' }));
    const res = await loadGeographicPanel({ repository: activeRepository, filters, settings, isDemoMode });
    if (requestSeqRef.current === seq) setGeoState(res);
  }, [activeRepository, filters, invalidateLiveRepoCache, isDemoMode, settings]);

  const fetchRisk = useCallback(async () => {
    const seq = requestSeqRef.current;
    invalidateLiveRepoCache();
    setRiskState((prev) => ({ ...prev, status: 'loading' }));
    const res = await loadRiskPanel({ repository: activeRepository, filters, isDemoMode });
    if (requestSeqRef.current === seq) setRiskState(res);
  }, [activeRepository, filters, invalidateLiveRepoCache, isDemoMode]);

  const fetchOps = useCallback(async () => {
    const seq = requestSeqRef.current;
    invalidateLiveRepoCache();
    setOpsState((prev) => ({ ...prev, status: 'loading' }));
    const res = await loadOperationsPanel({
      repository: activeRepository,
      filters,
      isDemoMode,
      roles,
      profile,
      onboarding,
      settings,
      providerCapabilities,
    });
    if (requestSeqRef.current === seq) setOpsState(res);
  }, [activeRepository, filters, invalidateLiveRepoCache, isDemoMode, onboarding, profile, providerCapabilities, roles, settings]);

  const fetchCoverage = useCallback(async () => {
    const seq = requestSeqRef.current;
    invalidateLiveRepoCache();
    setCoverageState((prev) => ({ ...prev, status: 'loading' }));
    const res = await loadCoverageQualityPanel({
      repository: activeRepository,
      filters,
      isDemoMode,
      personaKey,
      roles,
    });
    if (requestSeqRef.current === seq) setCoverageState(res);
  }, [activeRepository, filters, invalidateLiveRepoCache, isDemoMode, personaKey, roles]);

  useEffect(() => {
    const seq = ++requestSeqRef.current;
    setOverviewState(createInitialLoadingState(initialMode));
    setTrendsState(createInitialLoadingState(initialMode));
    setGeoState(createInitialLoadingState(initialMode));
    setRiskState(createInitialLoadingState(initialMode));
    setOpsState(createInitialLoadingState(initialMode));
    setCoverageState(createInitialLoadingState(initialMode));

    void Promise.all([
      loadOverviewPanel({ repository: activeRepository, filters, isDemoMode }).then((r) => {
        if (requestSeqRef.current === seq) setOverviewState(r);
      }),
      loadTrendsPanel({ repository: activeRepository, filters, isDemoMode }).then((r) => {
        if (requestSeqRef.current === seq) setTrendsState(r);
      }),
      loadGeographicPanel({ repository: activeRepository, filters, settings, isDemoMode }).then((r) => {
        if (requestSeqRef.current === seq) setGeoState(r);
      }),
      loadRiskPanel({ repository: activeRepository, filters, isDemoMode }).then((r) => {
        if (requestSeqRef.current === seq) setRiskState(r);
      }),
      loadOperationsPanel({
        repository: activeRepository,
        filters,
        isDemoMode,
        roles,
        profile,
        onboarding,
        settings,
        providerCapabilities,
      }).then((r) => {
        if (requestSeqRef.current === seq) setOpsState(r);
      }),
      loadCoverageQualityPanel({
        repository: activeRepository,
        filters,
        isDemoMode,
        personaKey,
        roles,
      }).then((r) => {
        if (requestSeqRef.current === seq) setCoverageState(r);
      }),
    ]);
  }, [
    activeRepository,
    filters,
    initialMode,
    isDemoMode,
    onboarding,
    personaKey,
    profile,
    providerCapabilities,
    reportRevision,
    roles,
    settings,
  ]);

  const handleMarkNotificationRead = useCallback(
    (id: string) => {
      defaultReportService.markNotificationRead(id);
      markNotificationReadLocal(personaKey, id);
      setCoverageState((prev) => {
        if (!prev.data) return prev;
        return {
          ...prev,
          data: {
            ...prev.data,
            notifications: prev.data.notifications.map((n) =>
              n.id === id ? { ...n, isRead: true } : n,
            ),
          },
        };
      });
    },
    [personaKey],
  );

  const handleMarkAllNotificationsRead = useCallback(() => {
    defaultReportService.markAllNotificationsRead({
      isAuthenticated: true,
      personaKey,
      roles,
      displayName: profile.displayName,
    });
    setCoverageState((prev) => {
      if (!prev.data) return prev;
      markAllNotificationsReadLocal(
        personaKey,
        prev.data.notifications.map((n) => n.id),
      );
      return {
        ...prev,
        data: {
          ...prev.data,
          notifications: prev.data.notifications.map((n) => ({ ...n, isRead: true })),
        },
      };
    });
  }, [personaKey, profile.displayName, roles]);

  const handleSaveView = useCallback(
    (name: string) => {
      const next = saveDashboardViewLocal(personaKey, name, filters);
      setSavedViews(next);
    },
    [filters, personaKey],
  );

  const handleApplyView = useCallback(
    (viewFilters: DashboardFilterState) => {
      const merged = { ...DEFAULT_DASHBOARD_FILTERS, ...viewFilters };
      const nextSearch = buildSearchFromDashboardFilters(merged).replace(/^\?/, '');
      setSearchParams(nextSearch, { replace: true });
    },
    [setSearchParams],
  );

  const handleDeleteView = useCallback(
    (id: string) => {
      setSavedViews(deleteDashboardViewLocal(personaKey, id));
    },
    [personaKey],
  );

  const roleSlices = opsState.data?.roleSlices;
  const emphasizedLayout =
    roleSlices?.emphasizedLayout ??
    (roles.includes('admin')
      ? 'admin'
      : roles.includes('reviewer')
        ? 'reviewer'
        : roles.includes('researcher')
          ? 'researcher'
          : 'member');

  const overviewNode = (
    <IntelligenceSummaryPanel
      key="overview"
      state={overviewState}
      onRetry={fetchOverview}
      onResetFilters={resetFilters}
    />
  );

  const personalNode = roleSlices ? (
    <PersonalWorkspacePanel
      key="personal"
      workspace={roleSlices.personalWorkspace}
      quickActions={roleSlices.quickActions}
      filters={filters}
      savedViews={savedViews}
      onSaveView={handleSaveView}
      onApplyView={handleApplyView}
      onDeleteView={handleDeleteView}
    />
  ) : null;

  const trendsNode = (
    <EnvironmentalTrendsPanel
      key="trends"
      state={trendsState}
      filters={filters}
      surfaceTheme={settings.preferences.theme}
      onUpdateFilters={updateFilters}
      onRetry={fetchTrends}
    />
  );

  const geoNode = (
    <GeographicSummaryPanel
      key="geo"
      state={geoState}
      filters={filters}
      onSelectAreaFilter={(areaCode) => updateFilters({ areaCode })}
      onRetry={fetchGeo}
    />
  );

  const riskNode = (
    <RiskOverviewPanel key="risk" state={riskState} onRetry={fetchRisk} />
  );

  const opsNode = (
    <RoleOperationsRow key="ops" state={opsState} onRetry={fetchOps} />
  );

  const coverageNode = (
    <CoverageQualityRow
      key="coverage"
      state={coverageState}
      emphasizeDataQuality={emphasizedLayout === 'researcher' || emphasizedLayout === 'admin'}
      adminDiagnostics={roleSlices?.adminDiagnostics ?? null}
      onMarkNotificationRead={handleMarkNotificationRead}
      onMarkAllNotificationsRead={handleMarkAllNotificationsRead}
      onRetry={fetchCoverage}
    />
  );

  // Blueprint §11.3 / §11.4 role-prioritized panel sequencing
  const orderedSections: React.ReactNode[] = (() => {
    switch (emphasizedLayout) {
      case 'admin':
        return [overviewNode, opsNode, coverageNode, riskNode, geoNode, trendsNode, personalNode];
      case 'reviewer':
        return [opsNode, overviewNode, riskNode, geoNode, trendsNode, coverageNode, personalNode];
      case 'researcher':
        return [overviewNode, trendsNode, coverageNode, riskNode, geoNode, personalNode, opsNode];
      case 'member':
      default:
        return [overviewNode, personalNode, geoNode, trendsNode, riskNode, opsNode, coverageNode];
    }
  })();

  return (
    <AppShell routeMeta={routeMeta}>
      <div className="space-y-6">
        <DashboardHeaderControls
          displayName={isShowcaseDemo && showcaseIdentity ? showcaseIdentity.displayName : profile.displayName}
          roles={roles}
          filters={filters}
          dataMode={overviewState.dataMode}
          anchorTimestampUtc={overviewState.data?.anchorTimestampUtc}
          onUpdateFilters={updateFilters}
          onResetFilters={resetFilters}
        />

        {isShowcaseDemo && (
          <div className="rounded-[var(--radius-m)] border border-emerald-500/30 bg-gradient-to-r from-emerald-950/40 via-stone-900 to-stone-950 p-5 shadow-sm space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <span className="font-mono text-[10px] px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 font-bold border border-emerald-500/30">
                    ONE-CLICK SHOWCASE DEMO
                  </span>
                  <h2 className="type-heading-m text-white">Public Demonstration Workspace</h2>
                </div>
                <p className="type-body-s text-stone-300 mt-1 max-w-2xl">
                  Explore complete, real scientific workflows across 20 environmental intelligence modules (F01–F20). Changes are isolated in your in-memory sandbox and do not affect live data.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowExplorerDrawer(true)}
                className="px-3.5 py-2 rounded-[var(--radius-s)] bg-emerald-600 hover:bg-emerald-500 text-white font-medium type-body-s transition-colors shadow-sm flex items-center gap-2"
              >
                <span>Showcase Explorer Drawer</span>
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-2 border-t border-stone-800">
              <Link
                to="/app/monitoring/hydrology"
                className="p-3 rounded-[var(--radius-s)] bg-stone-900/80 hover:bg-stone-800/90 border border-stone-700/50 transition-colors block group"
              >
                <div className="flex items-center justify-between">
                  <span className="font-mono text-[11px] text-emerald-400 font-semibold">STORYLINE A</span>
                  <span className="text-[10px] text-stone-400">Verified</span>
                </div>
                <p className="font-medium text-stone-200 text-xs mt-1 group-hover:text-white">Sample Creek Basin (4.82 km²)</p>
                <p className="text-[11px] text-stone-400 mt-0.5">Hydrology • Water Probe • BACI • SWMM Bio-swale</p>
              </Link>

              <Link
                to="/app/monitoring/soil/soil-site-demo-ridge"
                className="p-3 rounded-[var(--radius-s)] bg-stone-900/80 hover:bg-stone-800/90 border border-stone-700/50 transition-colors block group"
              >
                <div className="flex items-center justify-between">
                  <span className="font-mono text-[11px] text-amber-400 font-semibold">STORYLINE B</span>
                  <span className="text-[10px] text-stone-400">Needs Info</span>
                </div>
                <p className="font-medium text-stone-200 text-xs mt-1 group-hover:text-white">Ridge Sample Plot (Forest)</p>
                <p className="text-[11px] text-stone-400 mt-0.5">Soil Moisture • White Oak • Forestry Dispute • Baseline</p>
              </Link>

              <Link
                to="/app/monitoring/air/DEMO_AIR_URBAN_01"
                className="p-3 rounded-[var(--radius-s)] bg-stone-900/80 hover:bg-stone-800/90 border border-stone-700/50 transition-colors block group"
              >
                <div className="flex items-center justify-between">
                  <span className="font-mono text-[11px] text-sky-400 font-semibold">STORYLINE C</span>
                  <span className="text-[10px] text-stone-400">Under Review</span>
                </div>
                <p className="font-medium text-stone-200 text-xs mt-1 group-hover:text-white">Urban Drainage Corridor</p>
                <p className="text-[11px] text-stone-400 mt-0.5">Air PM2.5 • Anomaly Spike • Hard Disqualifier • Bio-filter</p>
              </Link>
            </div>
          </div>
        )}

        {orderedSections}

        <LiveProvidersAndStreamsPanel focusCategory="all" />
      </div>
    </AppShell>
  );
};
